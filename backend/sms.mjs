// ── SMS provider (Termii — Nigerian SMS gateway) ────────────────────────────
// Configure via .env:
//   TERMII_API_KEY=your-key       (from https://termii.com — free tier available)
//   TERMII_SENDER_ID=ASMS
// Without the key, phone OTP cannot be delivered (no bypass).

const API_BASE = "https://api.ng.termii.com/api";

export function isSmsConfigured() {
  return Boolean(process.env.TERMII_API_KEY && process.env.TERMII_SENDER_ID);
}

export function toNigerianE164(phone) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  const local = digits.startsWith("234") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
  if (!/^[789]\d{9}$/.test(local)) return null;
  return `+234${local}`;
}

export async function sendSms(toPhone, message) {
  const to = toNigerianE164(toPhone);
  if (!to) throw Object.assign(new Error("Invalid Nigerian phone number."), { status: 400 });
  if (!isSmsConfigured()) {
    throw Object.assign(new Error("SMS service is not configured. Contact the administrator."), { status: 503 });
  }
  const response = await fetch(`${API_BASE}/sms/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      to: to.replace("+", ""),
      from: process.env.TERMII_SENDER_ID,
      sms: message,
      type: "plain",
      channel: "generic",
      api_key: process.env.TERMII_API_KEY,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.status === "error") {
    throw Object.assign(new Error(`SMS delivery failed: ${result?.message ?? response.statusText}`), { status: 502 });
  }
  return { delivered: true, messageId: result?.message_id ?? null };
}

export async function sendPhoneVerificationSms(toPhone, code) {
  const message = `ASMS verification code: ${code}. Valid for 15 minutes. Do not share this code.`;
  return sendSms(toPhone, message);
}
