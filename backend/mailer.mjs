import nodemailer from "nodemailer";
import { resolveMx } from "node:dns/promises";

// ── SMTP configuration ───────────────────────────────────────────────────────
// Production requires SMTP_HOST, SMTP_USER, and SMTP_PASS. Development can
// simulate verification email delivery and return the code to the local UI.
const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;

// Known disposable/inbox services that exist solely to bypass verification
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "tempmail.com", "temp-mail.org", "10minutemail.com",
  "guerrillamail.com", "yopmail.com", "trashmail.com", "sharklasers.com",
  "getnada.com", "dispostable.com", "throwawaymail.com", "maildrop.cc",
  "fakeinbox.com", "mytemp.email", "mohmal.com", "emailondeck.com",
]);

export function isMailerConfigured() {
  return smtpConfigured;
}

// Verify the email's domain actually has mail servers (MX records).
// Catches fake domains like "test@gmai.con" or "user@fakedomain.xyz".
export async function isEmailDomainReceivable(email) {
  const domain = String(email).split("@")[1]?.toLowerCase().trim();
  if (!domain) return { receivable: false, reason: "Invalid email address." };
  if (DISPOSABLE_DOMAINS.has(domain)) {
    return { receivable: false, reason: "Disposable email addresses are not accepted. Use your real email." };
  }
  try {
    const mx = await resolveMx(domain);
    if (!mx || mx.length === 0) {
      return { receivable: false, reason: "This email domain cannot receive mail. Check the spelling of your email address." };
    }
    return { receivable: true, reason: "" };
  } catch {
    return { receivable: false, reason: "This email domain could not be verified. Check the spelling and try again." };
  }
}

export async function sendNotificationEmail({ to, subject, text, html }) {
  if (!smtpConfigured) {
    if (process.env.NODE_ENV === "production") throw new Error("Email provider is not configured.");
    console.info(`[ASMS EMAIL SIMULATED] to=${to} subject=${subject}`);
    return { status: "simulated", providerMessageId: null };
  }
  const result = await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to, subject, text, html,
  });
  return { status: "accepted", providerMessageId: result.messageId || null };
}

export async function sendVerificationEmail(toEmail, code, purpose = "registration") {
  const subject = "ASMS — verify your email";
  const text = `Your ASMS verification code is: ${code}\n\nThis code expires in 15 minutes. If you did not request it, ignore this email.`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5e9df;border-radius:10px">
      <h2 style="color:#17613d;margin:0 0 8px">ASMS Farmer Portal</h2>
      <p style="color:#4a5548;margin:0 0 20px">Use this code to verify your email address:</p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#17613d;background:#edf5e9;padding:16px;text-align:center;border-radius:8px;margin:0 0 20px">${code}</div>
      <p style="color:#8a948b;font-size:12px;margin:0">This code expires in 15 minutes. If you did not request it, ignore this email.</p>
    </div>`;

  if (!smtpConfigured) {
    if (process.env.NODE_ENV === "production") {
      throw Object.assign(new Error("Email service is not configured. Contact the administrator."), { status: 503 });
    }
    console.info(`[ASMS EMAIL SIMULATED] Verification code for ${toEmail} (${purpose}): ${code}`);
    return { delivered: false, devMode: true };
  }

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: toEmail,
    subject,
    text,
    html,
  });
  return { delivered: true };
}
