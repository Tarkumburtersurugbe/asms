import nodemailer from "nodemailer";
import dns from "node:dns/promises";
import { randomUUID } from "node:crypto";
import { db, formatDateTime, pushFarmerNotification, recordAudit } from "./database.mjs";

export function formatNigerianE164(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("234") && digits.length === 13) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

const DISPOSABLE_OR_FAKE_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "invalid",
  "localhost",
  "mailinator.com",
  "guerrillamail.com",
  "tempmail.com",
  "10minutemail.com",
  "yopmail.com",
  "trashmail.com",
  "throwawaymail.com",
  "fakeinbox.com",
  "getnada.com",
  "sharklasers.com",
]);

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" })), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export async function verifyEmailDomainHasMx(email) {
  const domain = String(email || "").trim().toLowerCase().split("@")[1] || "";
  if (!domain || !domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) {
    throw Object.assign(new Error("Enter a valid email address with a real domain."), { status: 400 });
  }
  if (process.env.NODE_ENV === "test" && domain.endsWith(".test")) {
    return;
  }
  if (
    DISPOSABLE_OR_FAKE_DOMAINS.has(domain) ||
    domain.endsWith(".test") ||
    domain.endsWith(".invalid") ||
    domain.endsWith(".local") ||
    domain.endsWith(".example")
  ) {
    throw Object.assign(
      new Error("Disposable, test, or placeholder email addresses cannot be used. Enter your real, active email address."),
      { status: 400 },
    );
  }

  try {
    const mx = await withTimeout(dns.resolveMx(domain), 3500);
    if (Array.isArray(mx) && mx.some((record) => record && record.exchange)) {
      return;
    }
    throw Object.assign(new Error("No mail exchange records"), { code: "ENODATA" });
  } catch (mxErr) {
    const code = mxErr?.code;
    if (code === "ETIMEOUT" || code === "EAI_AGAIN") {
      return;
    }
    try {
      const a4 = await withTimeout(dns.resolve4(domain), 2500);
      if (Array.isArray(a4) && a4.length > 0) return;
    } catch {
      // fall through to IPv6 check
    }
    try {
      const a6 = await withTimeout(dns.resolve6(domain), 2500);
      if (Array.isArray(a6) && a6.length > 0) return;
    } catch (aErr) {
      if (aErr?.code === "ETIMEOUT" || aErr?.code === "EAI_AGAIN") {
        return;
      }
    }
    throw Object.assign(
      new Error(`The domain "${domain}" does not appear to have an active email server. Enter a real email address (e.g. Gmail, Yahoo, or Outlook).`),
      { status: 400 },
    );
  }
}

export function isSmtpConfigured() {
  const hasExplicitSmtp = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const hasGmailSmtp = Boolean(
    process.env.SMTP_USER &&
      /@(gmail|googlemail)\.com$/i.test(process.env.SMTP_USER.trim()) &&
      process.env.SMTP_PASS,
  );
  return hasExplicitSmtp || hasGmailSmtp;
}

export function getActiveEmailProvider() {
  if (process.env.RESEND_API_KEY) return "Resend";
  if (process.env.BREVO_API_KEY) return "Brevo";
  if (isSmtpConfigured()) return "SMTP";
  return null;
}

export function isEmailConfigured() {
  return Boolean(getActiveEmailProvider());
}

export function getActiveSmsProvider() {
  if (process.env.TERMII_API_KEY) return "Termii (Nigeria GSM)";
  if (process.env.AFRICASTALKING_API_KEY && process.env.AFRICASTALKING_USERNAME) return "Africa's Talking (GSM)";
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) return "Twilio";
  return null;
}

export function isSmsConfigured() {
  return Boolean(getActiveSmsProvider());
}

function createSmtpTransport() {
  if (!isSmtpConfigured()) return null;
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

async function sendEmailViaActiveProvider({ to, subject, text, html }) {
  if (process.env.RESEND_API_KEY) {
    const from = process.env.RESEND_FROM || process.env.SMTP_FROM || "ASMS Ushongo <onboarding@resend.dev>";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text,
        ...(html ? { html } : {}),
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const rawMsg = String(payload?.message || payload?.error || `Resend API returned HTTP ${response.status}`);
      if (response.status === 403 && /testing emails to your own email address/i.test(rawMsg)) {
        throw new Error(
          `${rawMsg} (Verify a sending domain in Resend and set RESEND_FROM to deliver OTPs to other farmers' email addresses.)`,
        );
      }
      throw new Error(rawMsg);
    }
    return payload?.id || null;
  }

  if (process.env.BREVO_API_KEY) {
    const senderEmail = process.env.BREVO_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || "noreply@ushongo.benuestate.gov.ng";
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: "ASMS Ushongo LGA", email: senderEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
        ...(html ? { htmlContent: html } : {}),
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.message || `Brevo API returned HTTP ${response.status}`);
    }
    return payload?.messageId || null;
  }

  const transport = createSmtpTransport();
  if (!transport) {
    throw new Error("Email provider is not configured.");
  }
  const info = await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });
  return info.messageId || null;
}

// Sanitize SMS messages so private PII or subsidy values are never exposed on shared phones
export function buildSafeSmsBody(subject, templateType) {
  if (templateType === "application_update") {
    return `ASMS Ushongo: ${subject}. Sign in at the ASMS Farmer Portal or visit your ward office for details.`;
  }
  if (templateType === "distribution_update") {
    return `ASMS Ushongo: ${subject}. Check your Farmer Portal schedule or contact your ward field officer.`;
  }
  return `ASMS Ushongo: ${subject}. Sign in to your ASMS Farmer Portal for details.`;
}

const SENSITIVE_SMS_PATTERN = /\b(bvn|nin|bank\s*account|account\s*number|password|pin\s*code|passcode)\b/i;

export function buildCustomAdminSmsBody(templateType, subject, shortNote = "") {
  const cleanSubject = String(subject || "").replace(/\s+/g, " ").trim();
  const cleanNote = String(shortNote || "").replace(/\s+/g, " ").trim();
  if (!cleanSubject || cleanSubject.length < 3 || cleanSubject.length > 80) {
    throw Object.assign(new Error("SMS subject must be between 3 and 80 characters."), { status: 400 });
  }
  if (cleanNote.length > 160) {
    throw Object.assign(new Error("SMS short message must be 160 characters or fewer."), { status: 400 });
  }
  const combined = `${cleanSubject} ${cleanNote}`;
  if (SENSITIVE_SMS_PATTERN.test(combined) || /\b\d{10,}\b/.test(combined)) {
    throw Object.assign(
      new Error("Do not include BVN, NIN, bank account numbers, passwords, or long ID numbers in SMS messages."),
      { status: 400 },
    );
  }
  const noteSuffix = cleanNote ? ` ${cleanNote.replace(/[.!?]+$/, "")}.` : "";
  if (templateType === "programme_alert") {
    return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Visit your ward office or Farmer Portal for details.`;
  }
  if (templateType === "verification_update") {
    return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Contact your ward field officer or check the Farmer Portal.`;
  }
  if (templateType === "distribution_update") {
    return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Bring your Farmer ID to your ward collection hub.`;
  }
  return `ASMS Ushongo: ${cleanSubject}.${noteSuffix} Contact your ward agricultural officer or open the Farmer Portal.`;
}

function getOfficerWardScope(auth) {
  if (!auth || auth.role === "admin") return { restricted: false, wards: [] };
  const officer = db.prepare(`
    SELECT assigned_wards_json FROM field_officers
    WHERE (user_id = ? OR email = ? COLLATE NOCASE) AND status = 'Active'
  `).get(auth.user_id, auth.email || "");
  if (!officer) return { restricted: false, wards: [] };
  let wards = [];
  try {
    wards = JSON.parse(officer.assigned_wards_json || "[]");
  } catch {
    wards = [];
  }
  return { restricted: Array.isArray(wards) && wards.length > 0, wards: Array.isArray(wards) ? wards : [] };
}

async function sendViaConfiguredSmsProvider(e164, smsText) {
  // 1. Termii Nigeria GSM (works across MTN, Airtel, Glo, 9mobile basic feature phones)
  if (process.env.TERMII_API_KEY) {
    const recipient = e164.replace(/^\+/, "");
    const response = await fetch("https://api.ng.termii.com/api/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: process.env.TERMII_API_KEY,
        to: recipient,
        from: process.env.TERMII_SENDER_ID || "ASMSUshongo",
        sms: smsText,
        type: "plain",
        channel: process.env.TERMII_CHANNEL || "generic",
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { status: "failed", providerRef: null, errorMessage: payload.message || `Termii returned HTTP ${response.status}` };
    }
    return { status: "accepted", providerRef: payload.message_id || payload.message_id_str || null, errorMessage: null };
  }

  // 2. Africa's Talking Nigeria GSM
  if (process.env.AFRICASTALKING_API_KEY && process.env.AFRICASTALKING_USERNAME) {
    const params = new URLSearchParams({
      username: process.env.AFRICASTALKING_USERNAME,
      to: e164,
      message: smsText,
    });
    if (process.env.AFRICASTALKING_SENDER_ID) {
      params.set("from", process.env.AFRICASTALKING_SENDER_ID);
    }
    const response = await fetch("https://api.africastalking.com/version1/messaging", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
        apiKey: process.env.AFRICASTALKING_API_KEY,
      },
      body: params.toString(),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { status: "failed", providerRef: null, errorMessage: payload.message || `Africa's Talking returned HTTP ${response.status}` };
    }
    const firstRecipient = payload?.SMSMessageData?.Recipients?.[0];
    return { status: "accepted", providerRef: firstRecipient?.messageId || null, errorMessage: null };
  }

  // 3. Twilio GSM
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const authHeader = Buffer.from(`${sid}:${token}`).toString("base64");
  const params = new URLSearchParams({ To: e164, From: from, Body: smsText });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { status: "failed", providerRef: null, errorMessage: payload.message || `Twilio returned HTTP ${response.status}` };
  }
  return { status: "accepted", providerRef: payload.sid || null, errorMessage: null };
}

export async function dispatchChannelNotification({
  farmerId,
  channel,
  recipient,
  templateType = "general",
  subject,
  body,
  customSmsBody,
}) {
  const id = `DLV-${randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();

  let status = "simulated";
  let providerRef = null;
  let errorMessage = null;
  const smsText = customSmsBody || buildSafeSmsBody(subject, templateType);

  if (channel === "email") {
    const isTestAddress = process.env.NODE_ENV === "test" && String(recipient || "").toLowerCase().endsWith(".test");
    if (!recipient) {
      status = "failed";
      errorMessage = "Farmer email address is not on file.";
    } else if (isTestAddress || !isEmailConfigured()) {
      status = "simulated";
      errorMessage = isTestAddress
        ? "Test domain (.test) skipped external email delivery."
        : "Email credentials are not configured; recorded locally without sending.";
    } else {
      try {
        providerRef = await sendEmailViaActiveProvider({
          to: recipient,
          subject: `[ASMS Ushongo] ${subject}`,
          text: body,
        });
        status = "sent";
      } catch (error) {
        status = "failed";
        errorMessage = error instanceof Error ? error.message.slice(0, 240) : "Email delivery failed.";
      }
    }
  } else if (channel === "sms") {
    const e164 = formatNigerianE164(recipient);
    if (!e164) {
      status = "failed";
      errorMessage = "Valid Nigerian phone number is missing.";
    } else if (!isSmsConfigured()) {
      status = "simulated";
      errorMessage = "SMS gateway not configured (set TERMII_API_KEY, AFRICASTALKING_API_KEY, or TWILIO_* env vars).";
    } else {
      try {
        const result = await sendViaConfiguredSmsProvider(e164, smsText);
        status = result.status;
        providerRef = result.providerRef;
        errorMessage = result.errorMessage;
      } catch (error) {
        status = "failed";
        errorMessage = error instanceof Error ? error.message.slice(0, 240) : "SMS dispatch failed.";
      }
    }
  }

  db.prepare(`
    INSERT INTO notification_deliveries (id, farmer_id, recipient, channel, template_type, subject, body, status, provider_ref, error_message, attempts, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    farmerId || null,
    recipient || "",
    channel,
    templateType,
    subject,
    channel === "sms" ? smsText : body,
    status,
    providerRef,
    errorMessage,
    now,
    now,
  );

  return { id, status, providerRef, errorMessage };
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendRegistrationOtpEmail({ email, code, name }) {
  const id = `DLV-${randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const safeName = (name && String(name).trim()) || "Farmer";
  const subject = "Your ASMS Farmer Registration Verification Code";
  const textBody = [
    `Hello ${safeName},`,
    "",
    `Your ASMS Ushongo LGA registration verification code (OTP) is: ${code}`,
    "",
    "This code expires in 10 minutes. Enter it on the Farmer Portal registration form to verify that your email address is active and complete your account.",
    "If you did not request this registration, please ignore this email.",
  ].join("\n");

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #f8faf7; border: 1px solid #d5e3cf; border-radius: 12px; color: #1d2b22;">
      <p style="margin: 0 0 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #246b45;">ASMS · Ushongo LGA, Benue State</p>
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #153c28;">Verify your email address</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.55;">Hello ${escapeHtml(safeName)},</p>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.55;">Use the 6-digit verification code below to confirm your email address and finish creating your ASMS Farmer Profile:</p>
      <div style="margin: 18px 0; padding: 16px; background: #ffffff; border: 2px solid #246b45; border-radius: 10px; text-align: center;">
        <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 30px; font-weight: 800; letter-spacing: 8px; color: #153c28;">${escapeHtml(code)}</span>
      </div>
      <p style="margin: 0 0 10px; font-size: 13px; color: #4a5d50;">This code expires in <strong>10 minutes</strong>.</p>
      <p style="margin: 0; font-size: 12px; color: #6a7b6f;">If you did not try to register on the ASMS Farmer Portal, you can safely ignore this email.</p>
    </div>
  `.trim();

  let status = "simulated";
  let providerRef = null;
  let errorMessage = null;

  const isTestAddress = process.env.NODE_ENV === "test" && String(email || "").toLowerCase().endsWith(".test");
  if (isTestAddress || !isEmailConfigured()) {
    status = "simulated";
    errorMessage = isTestAddress
      ? "Test domain (.test) skipped external email delivery."
      : "Email credentials are not configured; OTP delivery simulated in test mode.";
  } else {
    try {
      providerRef = await sendEmailViaActiveProvider({
        to: email,
        subject: `[ASMS Ushongo] ${subject}`,
        text: textBody,
        html: htmlBody,
      });
      status = "sent";
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message.slice(0, 240) : "OTP email delivery failed.";
    }
  }

  db.prepare(`
    INSERT INTO notification_deliveries (id, farmer_id, recipient, channel, template_type, subject, body, status, provider_ref, error_message, attempts, created_at, updated_at)
    VALUES (?, NULL, ?, 'email', 'registration_otp', ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(id, email, subject, "6-digit registration OTP dispatched (code redacted in log).", status, providerRef, errorMessage, now, now);

  return { id, status, providerRef, errorMessage };
}

export function registerNotificationRoutes(app, { requestUser, requireRole }) {
  app.get("/api/admin/notification-deliveries", requestUser, requireRole("admin", "staff"), (req, res) => {
    const scope = getOfficerWardScope(req.auth);
    const rows = db.prepare(`
      SELECT d.*, f.name AS farmer_name, f.ward AS farmer_ward
      FROM notification_deliveries d
      LEFT JOIN farmers f ON f.id = d.farmer_id
      ORDER BY d.created_at DESC
      LIMIT 150
    `).all();
    const scopedRows = scope.restricted
      ? rows.filter((row) => !row.farmer_id || (row.farmer_ward && scope.wards.some((w) => w.toLowerCase() === String(row.farmer_ward).toLowerCase())))
      : rows;
    res.json({
      providerStatus: {
        emailConfigured: isEmailConfigured(),
        emailProvider: getActiveEmailProvider(),
        smsConfigured: isSmsConfigured(),
        smsProvider: getActiveSmsProvider(),
      },
      deliveries: scopedRows.map((row) => ({
        id: row.id,
        farmerId: row.farmer_id,
        farmerName: row.farmer_name || null,
        recipient: row.recipient,
        channel: row.channel,
        templateType: row.template_type,
        subject: row.subject,
        body: row.body,
        status: row.status,
        providerRef: row.provider_ref,
        errorMessage: row.error_message,
        attempts: row.attempts,
        createdAt: formatDateTime(row.created_at),
      })),
    });
  });

  app.post("/api/admin/notifications/send-sms", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
    try {
      const targetMode = String(req.body?.targetMode || "").trim();
      const farmerId = String(req.body?.farmerId || "").trim();
      const ward = String(req.body?.ward || "").trim();
      const testPhone = String(req.body?.testPhone || "").trim();
      const templateType = String(req.body?.templateType || "general_notice").trim();
      const subject = String(req.body?.subject || "").trim();
      const message = String(req.body?.message || "").trim();
      const alsoInApp = req.body?.alsoInApp !== false;

      if (!["farmer", "ward", "no_email", "verified", "all", "test_phone"].includes(targetMode)) {
        return res.status(400).json({ error: "Invalid targetMode. Choose farmer, ward, no_email, verified, all, or test_phone." });
      }
      if (!["programme_alert", "verification_update", "distribution_update", "general_notice"].includes(templateType)) {
        return res.status(400).json({ error: "Invalid SMS templateType." });
      }

      const smsBody = buildCustomAdminSmsBody(templateType, subject, message);
      const scope = getOfficerWardScope(req.auth);

      if (targetMode === "test_phone") {
        if (req.auth.role !== "admin") {
          return res.status(403).json({ error: "Only administrators can dispatch direct test SMS numbers." });
        }
        const e164 = formatNigerianE164(testPhone);
        if (!e164) {
          return res.status(400).json({ error: "Enter a valid Nigerian phone number (e.g. 08031234567 or +2348031234567)." });
        }
        const delivery = await dispatchChannelNotification({
          farmerId: null,
          channel: "sms",
          recipient: e164,
          templateType,
          subject,
          body: smsBody,
          customSmsBody: smsBody,
        });
        recordAudit({
          actor: req.auth.email,
          actorRole: req.auth.role,
          action: "SEND_FARMER_SMS",
          resource: "NotificationDelivery",
          resourceId: "TEST_PHONE",
          detail: `${templateType} -> ${delivery.status}`,
          ipAddress: req.ip,
        });
        return res.json({
          ok: true,
          targetMode,
          targetedCount: 1,
          sentCount: delivery.status === "accepted" ? 1 : 0,
          simulatedCount: delivery.status === "simulated" ? 1 : 0,
          failedCount: delivery.status === "failed" ? 1 : 0,
          skippedCount: 0,
          providerConfigured: isSmsConfigured(),
          smsProvider: getActiveSmsProvider(),
          smsPreview: smsBody,
        });
      }

      if (scope.restricted && (targetMode === "all" || targetMode === "verified")) {
        return res.status(403).json({
          error: "Only LGA administrators can broadcast LGA-wide SMS. Select a farmer or ward within your assignment.",
        });
      }

      let recipients = [];
      if (targetMode === "farmer") {
        if (!farmerId) return res.status(400).json({ error: "Select a farmer to send an SMS." });
        const farmer = db.prepare(`
          SELECT id, name, ward, phone, verification
          FROM farmers
          WHERE id = ? AND COALESCE(is_test_record, 0) = 0
        `).get(farmerId);
        if (!farmer) return res.status(404).json({ error: "Farmer record not found." });
        if (scope.restricted && !scope.wards.some((w) => w.toLowerCase() === String(farmer.ward || "").toLowerCase())) {
          return res.status(403).json({
            error: `Access restricted: your field-officer assignment covers ${scope.wards.join(", ")} only.`,
          });
        }
        recipients = [farmer];
      } else if (targetMode === "ward") {
        if (!ward) return res.status(400).json({ error: "Select an Ushongo ward for this broadcast." });
        if (scope.restricted && !scope.wards.some((w) => w.toLowerCase() === ward.toLowerCase())) {
          return res.status(403).json({
            error: `Access restricted: your field-officer assignment covers ${scope.wards.join(", ")} only.`,
          });
        }
        recipients = db.prepare(`
          SELECT id, name, ward, phone, verification
          FROM farmers
          WHERE LOWER(COALESCE(ward, '')) = LOWER(?)
            AND COALESCE(is_test_record, 0) = 0
            AND verification != 'Suspended'
          ORDER BY name ASC
          LIMIT 250
        `).all(ward);
      } else if (targetMode === "no_email") {
        const offlineRows = db.prepare(`
          SELECT f.id, f.name, f.ward, f.phone, f.verification
          FROM farmers f
          LEFT JOIN users u ON u.farmer_id = f.id
          WHERE COALESCE(f.is_test_record, 0) = 0
            AND f.verification != 'Suspended'
            AND (u.email IS NULL OR TRIM(u.email) = '')
          ORDER BY f.name ASC
          LIMIT 250
        `).all();
        recipients = scope.restricted
          ? offlineRows.filter((row) => scope.wards.some((w) => w.toLowerCase() === String(row.ward || "").toLowerCase()))
          : offlineRows;
      } else if (targetMode === "verified") {
        recipients = db.prepare(`
          SELECT id, name, ward, phone, verification
          FROM farmers
          WHERE verification = 'Verified'
            AND COALESCE(is_test_record, 0) = 0
          ORDER BY name ASC
          LIMIT 250
        `).all();
      } else {
        recipients = db.prepare(`
          SELECT id, name, ward, phone, verification
          FROM farmers
          WHERE COALESCE(is_test_record, 0) = 0
            AND verification != 'Suspended'
          ORDER BY name ASC
          LIMIT 250
        `).all();
      }

      if (recipients.length === 0) {
        return res.status(400).json({ error: "No matching active farmers found for this SMS target." });
      }

      let sentCount = 0;
      let simulatedCount = 0;
      let failedCount = 0;
      let skippedCount = 0;

      for (const farmer of recipients) {
        if (!formatNigerianE164(farmer.phone)) {
          skippedCount += 1;
        } else {
          const delivery = await dispatchChannelNotification({
            farmerId: farmer.id,
            channel: "sms",
            recipient: farmer.phone,
            templateType,
            subject,
            body: smsBody,
            customSmsBody: smsBody,
          });
          if (delivery.status === "accepted") sentCount += 1;
          else if (delivery.status === "simulated") simulatedCount += 1;
          else failedCount += 1;
        }

        if (alsoInApp) {
          pushFarmerNotification(farmer.id, "info", subject, message || smsBody);
        }
      }

      recordAudit({
        actor: req.auth.email,
        actorRole: req.auth.role,
        action: "SEND_FARMER_SMS",
        resource: "NotificationDelivery",
        resourceId: targetMode === "farmer" ? farmerId : targetMode === "ward" ? ward : targetMode.toUpperCase(),
        detail: `${templateType} · targeted=${recipients.length}, accepted=${sentCount}, simulated=${simulatedCount}, failed=${failedCount}, skipped=${skippedCount}`,
        ipAddress: req.ip,
      });

      res.json({
        ok: true,
        targetMode,
        targetedCount: recipients.length,
        sentCount,
        simulatedCount,
        failedCount,
        skippedCount,
        providerConfigured: isSmsConfigured(),
        smsProvider: getActiveSmsProvider(),
        smsPreview: smsBody,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/notification-deliveries/:id/retry", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
    try {
      const existing = db.prepare("SELECT * FROM notification_deliveries WHERE id = ?").get(req.params.id);
      if (!existing) return res.status(404).json({ error: "Delivery log entry not found." });

      const retry = await dispatchChannelNotification({
        farmerId: existing.farmer_id,
        channel: existing.channel,
        recipient: existing.recipient,
        templateType: existing.template_type,
        subject: existing.subject,
        body: existing.body,
        customSmsBody: existing.channel === "sms" ? existing.body : undefined,
      });

      db.prepare("UPDATE notification_deliveries SET attempts = attempts + 1, updated_at = ? WHERE id = ?")
        .run(new Date().toISOString(), existing.id);

      recordAudit({
        actor: req.auth.email,
        actorRole: req.auth.role,
        action: "RETRY_NOTIFICATION_DELIVERY",
        resource: "NotificationDelivery",
        resourceId: existing.id,
        detail: `${existing.channel} -> ${retry.status}`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, delivery: retry });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/farmer/notification-history", requestUser, requireRole("farmer"), (req, res) => {
    const rows = db.prepare(`
      SELECT id, template_type, channel, status, subject, created_at
      FROM notification_deliveries
      WHERE farmer_id = ?
      ORDER BY created_at DESC
      LIMIT 40
    `).all(req.auth.farmer_id);

    res.json({
      history: rows.map((row) => ({
        id: row.id,
        type: row.template_type,
        channel: row.channel,
        status: row.status,
        subject: row.subject,
        createdAt: formatDateTime(row.created_at),
      })),
    });
  });
}
