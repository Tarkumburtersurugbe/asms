import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { db } from "./database.mjs";
import { isMailerConfigured, sendNotificationEmail } from "./mailer.mjs";

const now = () => new Date().toISOString();
const simulatorEnabled = process.env.ASMS_NOTIFICATION_SIMULATOR === "true" && process.env.NODE_ENV !== "production";

function audit(notificationId, deliveryId, action, actor, detail = null) {
  db.prepare(`
    INSERT INTO notification_audit (id, notification_id, delivery_id, action, actor, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), notificationId, deliveryId, action, actor, detail, now());
}

function toNigerianE164(phone) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  const local = digits.startsWith("234") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
  if (!/^[789]\d{9}$/.test(local)) return null;
  return `+234${local}`;
}

export function hasNotificationChannel(farmerId) {
  const farmer = db.prepare(`
    SELECT f.phone, u.email
    FROM farmers f JOIN users u ON u.id = f.user_id
    WHERE f.id = ?
  `).get(farmerId);
  if (!farmer) return false;
  return Boolean(toNigerianE164(farmer.phone) || (
    typeof farmer.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(farmer.email)
  ));
}

function smsConfigured() {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    (process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_MESSAGING_SERVICE_SID),
  );
}

async function sendSms(to, body, idempotencyKey) {
  if (simulatorEnabled || (process.env.NODE_ENV !== "production" && !smsConfigured())) {
    console.info(`[ASMS SMS SIMULATED] event=${idempotencyKey} destination=${to}`);
    return { status: "simulated", providerMessageId: null };
  }
  if (!smsConfigured()) throw new Error("SMS provider is not configured.");

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const parameters = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) {
    parameters.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
  } else {
    parameters.set("From", process.env.TWILIO_FROM_NUMBER);
  }
  const statusBase = process.env.ASMS_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (statusBase) parameters.set("StatusCallback", `${statusBase}/api/notifications/providers/twilio/status`);

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey,
    },
    body: parameters,
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof result.message === "string" ? result.message.slice(0, 300) : `SMS provider returned HTTP ${response.status}.`);
  }
  return { status: "accepted", providerMessageId: typeof result.sid === "string" ? result.sid : null };
}

function emailHtml(subject, message) {
  const escape = (value) => value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  return `<div style="font-family:Arial,sans-serif;background:#f4f7f3;padding:28px;color:#24352a"><div style="max-width:560px;margin:auto;background:#fff;border:1px solid #e1e9df;border-radius:12px;overflow:hidden"><div style="padding:22px 26px;background:#17613d;color:#fff"><strong style="font-size:20px">ASMS</strong><div style="font-size:11px;margin-top:4px;color:#d9ebdc">Agricultural Subsidy Management System</div></div><div style="padding:26px"><h1 style="font-size:19px;color:#24352a">${escape(subject)}</h1><p style="font-size:14px;line-height:1.65;white-space:pre-line">${escape(message)}</p><p style="font-size:11px;color:#778378;margin-top:28px">Ushongo Local Government Area · Benue State, Nigeria</p></div></div></div>`;
}

async function dispatch(delivery, notification, message, actor = "system") {
  const stamp = now();
  db.prepare("UPDATE notification_deliveries SET status = 'pending', attempts = attempts + 1, last_error = NULL, updated_at = ? WHERE id = ?")
    .run(stamp, delivery.id);
  audit(notification.id, delivery.id, delivery.attempts ? "retry_started" : "send_started", actor);
  try {
    const result = delivery.channel === "sms"
      ? await sendSms(delivery.destination, message, delivery.id)
      : await sendNotificationEmail({
          to: delivery.destination,
          subject: notification.subject,
          text: message,
          html: emailHtml(notification.subject, message),
        });
    const updatedAt = now();
    db.prepare(`
      UPDATE notification_deliveries
      SET status = ?, provider_message_id = ?, last_error = NULL, updated_at = ?
      WHERE id = ?
    `).run(result.status, result.providerMessageId, updatedAt, delivery.id);
    audit(notification.id, delivery.id, result.status, actor);
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 300) : "Provider request failed.";
    db.prepare("UPDATE notification_deliveries SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?")
      .run(detail, now(), delivery.id);
    audit(notification.id, delivery.id, "failed", actor, detail);
  }
}

export async function notifyFarmer({
  farmerId,
  eventType,
  subject,
  body,
  idempotencyKey,
  referenceId = null,
  smsBody = body,
  emailBody = body,
}) {
  const farmer = db.prepare(`
    SELECT f.id, f.phone, u.email
    FROM farmers f JOIN users u ON u.id = f.user_id
    WHERE f.id = ?
  `).get(farmerId);
  if (!farmer) throw new Error(`Cannot notify missing farmer ${farmerId}.`);

  const notificationId = randomUUID();
  const inserted = db.prepare(`
    INSERT INTO notification_events (id, farmer_id, event_type, reference_id, subject, body, idempotency_key, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(idempotency_key) DO NOTHING
  `).run(notificationId, farmerId, eventType, referenceId, subject, body, idempotencyKey, now());
  const event = inserted.changes
    ? { id: notificationId, farmer_id: farmerId, event_type: eventType, subject, body }
    : db.prepare("SELECT id, farmer_id, event_type, reference_id, subject, body FROM notification_events WHERE idempotency_key = ?").get(idempotencyKey);
  if (!inserted.changes) return event.id;

  const phone = toNigerianE164(farmer.phone);
  const email = typeof farmer.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(farmer.email)
    ? farmer.email.trim().toLowerCase()
    : null;
  const deliveries = [];
  if (phone) deliveries.push({ channel: "sms", destination: phone, message: smsBody });
  if (email) {
    const limitation = phone ? "" : "\nSMS delivery is unavailable for this account. Contact your LGA office to add a phone number before voucher delivery.";
    deliveries.push({ channel: "email", destination: email, message: `${emailBody}${limitation}` });
  }
  if (!deliveries.length) deliveries.push({ channel: "assisted", destination: null, message: body });

  for (const item of deliveries) {
    const deliveryId = randomUUID();
    db.prepare(`
      INSERT INTO notification_deliveries (id, notification_id, channel, destination, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(deliveryId, event.id, item.channel, item.destination, item.channel === "assisted" ? "blocked" : "pending", now(), now());
    const delivery = db.prepare("SELECT * FROM notification_deliveries WHERE id = ?").get(deliveryId);
    if (item.channel === "assisted") {
      audit(event.id, deliveryId, "assisted_contact_required", "system", "No usable phone number or email address.");
      continue;
    }
    await dispatch(delivery, event, item.message);
  }
  return event.id;
}

function voucherKey() {
  const configured = process.env.ASMS_VOUCHER_ENCRYPTION_KEY ?? "";
  if (!/^(?:[a-fA-F0-9]{64}|[A-Za-z0-9+/]{43}=)$/.test(configured)) {
    throw new Error("Set ASMS_VOUCHER_ENCRYPTION_KEY to a randomly generated 32-byte key before approving voucher-based subsidies.");
  }
  const key = /^[a-fA-F0-9]{64}$/.test(configured) ? Buffer.from(configured, "hex") : Buffer.from(configured, "base64");
  if (key.length !== 32) throw new Error("ASMS_VOUCHER_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

export function issueVoucher(applicationReference, farmerId) {
  const existing = db.prepare("SELECT * FROM subsidy_vouchers WHERE application_reference = ?").get(applicationReference);
  if (existing) {
    const [iv, tag, ciphertext] = existing.code_ciphertext.split(".");
    const decryptor = createDecipheriv("aes-256-gcm", voucherKey(), Buffer.from(iv, "hex"));
    decryptor.setAuthTag(Buffer.from(tag, "hex"));
    const code = Buffer.concat([decryptor.update(Buffer.from(ciphertext, "hex")), decryptor.final()]).toString("utf8");
    return { id: existing.id, code, expiresAt: existing.expires_at };
  }

  const key = voucherKey();
  const code = randomBytes(9).toString("base64url").toUpperCase();
  const id = `VCH-${randomUUID().slice(0, 8).toUpperCase()}`;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  const codeCiphertext = `${iv.toString("hex")}.${cipher.getAuthTag().toString("hex")}.${encrypted.toString("hex")}`;
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO subsidy_vouchers (id, application_reference, farmer_id, code_hash, code_ciphertext, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, applicationReference, farmerId, createHash("sha256").update(code).digest("hex"), codeCiphertext, expiresAt, now());
  return { id, code, expiresAt };
}

export function redeemVoucher(code, redeemedBy) {
  const cleanCode = typeof code === "string" ? code.trim().toUpperCase() : "";
  if (!/^[A-Z0-9_-]{10,40}$/.test(cleanCode)) return null;
  const voucher = db.prepare("SELECT * FROM subsidy_vouchers WHERE code_hash = ?").get(createHash("sha256").update(cleanCode).digest("hex"));
  if (!voucher) return null;
  const transaction = db.transaction(() => {
    const result = db.prepare(`
      UPDATE subsidy_vouchers SET redeemed_at = ?, redeemed_by = ?
      WHERE id = ? AND redeemed_at IS NULL AND expires_at > ?
    `).run(now(), redeemedBy, voucher.id, now());
    if (!result.changes) return false;
    db.prepare("UPDATE beneficiaries SET distribution = 'Received', farmer_confirmed = 1, updated_at = ? WHERE application_reference = ?")
      .run(now(), voucher.application_reference);
    return true;
  });
  return transaction() ? voucher : null;
}

export async function retryNotificationDelivery(deliveryId, actor) {
  const delivery = db.prepare("SELECT * FROM notification_deliveries WHERE id = ?").get(deliveryId);
  if (!delivery) return { error: "not_found" };
  if (delivery.status !== "failed") return { error: "not_failed" };
  const notification = db.prepare("SELECT * FROM notification_events WHERE id = ?").get(delivery.notification_id);
  if (!notification) return { error: "not_found" };

  let message = notification.body;
  if (notification.event_type === "voucher_issued" && notification.reference_id) {
    const voucher = db.prepare("SELECT * FROM subsidy_vouchers WHERE application_reference = ?").get(notification.reference_id);
    if (!voucher || voucher.redeemed_at || voucher.expires_at <= now()) return { error: "voucher_unavailable" };
    const [iv, tag, ciphertext] = voucher.code_ciphertext.split(".");
    const decryptor = createDecipheriv("aes-256-gcm", voucherKey(), Buffer.from(iv, "hex"));
    decryptor.setAuthTag(Buffer.from(tag, "hex"));
    const code = Buffer.concat([decryptor.update(Buffer.from(ciphertext, "hex")), decryptor.final()]).toString("utf8");
    message = `${notification.body}\nVoucher code: ${code}\nValid until: ${new Date(voucher.expires_at).toLocaleDateString("en-NG")}.`;
  }
  await dispatch(delivery, notification, message, actor);
  return { ok: true };
}

export function getNotificationMetrics() {
  const rows = db.prepare(`
    SELECT channel, status, COUNT(*) AS count
    FROM notification_deliveries
    GROUP BY channel, status
  `).all();
  const totals = { sms: 0, email: 0, delivered: 0, failed: 0, pending: 0, simulated: 0, blocked: 0, accepted: 0 };
  for (const row of rows) {
    if (row.channel === "sms") totals.sms += row.count;
    if (row.channel === "email") totals.email += row.count;
    if (row.status in totals) totals[row.status] += row.count;
  }
  const rate = (channel) => {
    const channelRows = rows.filter((row) => row.channel === channel);
    const total = channelRows.reduce((sum, row) => sum + row.count, 0);
    const delivered = channelRows.filter((row) => row.status === "delivered").reduce((sum, row) => sum + row.count, 0);
    return total ? Math.round((delivered / total) * 100) : 0;
  };
  return { ...totals, smsDeliveryRate: rate("sms"), emailDeliveryRate: rate("email") };
}

export function listNotificationDeliveries(farmerId = null, limit = 100) {
  const query = `
    SELECT d.id, d.notification_id, d.channel, d.destination, d.status, d.provider_message_id,
           d.attempts, d.last_error, d.created_at, d.updated_at,
           n.farmer_id, n.event_type, n.subject, n.body,
           f.name AS farmer_name, f.id AS farmer_code
    FROM notification_deliveries d
    JOIN notification_events n ON n.id = d.notification_id
    JOIN farmers f ON f.id = n.farmer_id
    ${farmerId ? "WHERE n.farmer_id = ?" : ""}
    ORDER BY d.created_at DESC LIMIT ?
  `;
  return farmerId
    ? db.prepare(query).all(farmerId, limit)
    : db.prepare(query).all(limit);
}

export function updateTwilioDelivery(messageSid, status, errorCode = null) {
  const mappedStatus = status === "delivered" ? "delivered"
    : status === "undelivered" || status === "failed" ? "failed"
      : "accepted";
  const delivery = db.prepare(`
    SELECT d.id, d.notification_id FROM notification_deliveries d
    WHERE d.provider_message_id = ? AND d.channel = 'sms'
  `).get(messageSid);
  if (!delivery) return false;
  db.prepare("UPDATE notification_deliveries SET status = ?, last_error = ?, updated_at = ? WHERE id = ?")
    .run(mappedStatus, errorCode ? `Twilio error ${String(errorCode).slice(0, 30)}` : null, now(), delivery.id);
  audit(delivery.notification_id, delivery.id, `provider_${mappedStatus}`, "twilio");
  return true;
}

export function validateTwilioSignature(req) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const signature = req.get("x-twilio-signature");
  const baseUrl = process.env.ASMS_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (!authToken || !signature || !baseUrl) return false;
  const requestUrl = new URL(req.originalUrl, baseUrl).toString();
  const params = req.body && typeof req.body === "object" ? req.body : {};
  const canonical = Object.keys(params).sort().reduce((value, key) => `${value}${key}${params[key]}`, requestUrl);
  const expected = createHmac("sha1", authToken).update(canonical).digest("base64");
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}

export function createVoucherCodeHash(code) {
  return createHash("sha256").update(code).digest("hex");
}
