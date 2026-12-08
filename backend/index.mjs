import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  computeEvidenceHash,
  db,
  ensureBeneficiaryForApplication,
  formatDateTime,
  formatShortDate,
  getFarmer,
  listFarmers,
  listProgrammes,
  pushFarmerNotification,
  pushStaffNotification,
  recordAudit,
  uploadDirectory,
} from "./database.mjs";
import {
  anchorBusinessRecord,
  getBlockchainOverview,
  verifyRecordIntegrity,
} from "./blockchain.mjs";
import {
  hashFarmerPassword,
  hashPassword,
  validateFarmerPassword,
  validatePassword,
  verifyPassword,
} from "./passwords.mjs";
import { isMailerConfigured, isEmailDomainReceivable, sendVerificationEmail } from "./mailer.mjs";
import { isSmsConfigured, toNigerianE164, sendPhoneVerificationSms } from "./sms.mjs";
import {
  getNotificationMetrics,
  hasNotificationChannel,
  issueVoucher,
  listNotificationDeliveries,
  notifyFarmer,
  redeemVoucher,
  retryNotificationDelivery,
  updateTwilioDelivery,
  validateTwilioSignature,
} from "./notifications.mjs";

const app = express();
app.set("trust proxy", 1);
const cookieName = "asms_session";
const sessionLifetimeSeconds = 12 * 60 * 60;
const loginAttempts = new Map();

const webOrigins = new Set(
  (process.env.ASMS_WEB_ORIGINS || "http://127.0.0.1:3000,http://localhost:3000,http://127.0.0.1:5173,http://localhost:5173")
    .split(",").map((origin) => origin.trim()).filter(Boolean),
);

app.disable("x-powered-by");
app.use((req, res, next) => {
  if (req.path === "/api/admin/uploads" && req.method === "POST") {
    return express.json({ limit: "8mb" })(req, res, next);
  }
  return express.json({ limit: "32kb" })(req, res, next);
});

const mobileOrigins = process.env.NODE_ENV === "production"
  ? new Set((process.env.ASMS_MOBILE_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean))
  : new Set(["http://localhost:8081", "http://127.0.0.1:8081", ...(process.env.ASMS_MOBILE_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean)]);

app.use("/api", (req, res, next) => {
  const origin = req.get("origin");
  if (origin && mobileOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && origin) {
    try {
      const requestHost = (req.get("x-forwarded-host") || req.get("host") || "").split(",")[0].trim();
      if (requestHost && new URL(origin).host !== requestHost && !mobileOrigins.has(origin) && !webOrigins.has(origin)) {
        return res.status(403).json({ error: "Cross-origin requests are not allowed." });
      }
    } catch {
      return res.status(403).json({ error: "Invalid request origin." });
    }
  }
  next();
});

const userById = db.prepare("SELECT id, role, email, phone, farmer_id, must_change_password FROM users WHERE id = ?");
const sessionByToken = db.prepare(`
  SELECT u.id AS id, s.user_id, u.role, u.email, u.farmer_id, u.must_change_password
  FROM sessions s JOIN users u ON u.id = s.user_id
  WHERE s.token_hash = ? AND s.expires_at > ?
`);
const insertSession = db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)");

const getAdminApplicationRows = db.prepare(`
  SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted,
         a.decision_reason, a.reviewed_by, a.decided_by, a.requested_item, a.requested_quantity
  FROM applications a JOIN farmers f ON f.id = a.farmer_id
  ORDER BY a.rowid DESC
`);

const staffRows = db.prepare(`
  SELECT id, role, email, must_change_password, created_at
  FROM users WHERE role IN ('admin', 'staff')
  ORDER BY created_at DESC, email COLLATE NOCASE
`);

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function readCookie(req) {
  const cookie = req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`));
  return cookie ? decodeURIComponent(cookie.slice(cookieName.length + 1)) : null;
}

function readSessionToken(req) {
  const authorization = req.get("authorization");
  const bearer = authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  return bearer?.[1] ?? readCookie(req);
}

function isHttpsRequest(req) {
  return Boolean(req?.secure || req?.get?.("x-forwarded-proto") === "https");
}

function setSessionCookie(res, token, req) {
  const cookieAttrs = isHttpsRequest(req) ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax";
  res.setHeader("Set-Cookie", `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; ${cookieAttrs}; Max-Age=${sessionLifetimeSeconds}`);
}

function clearSessionCookie(res, req) {
  const cookieAttrs = isHttpsRequest(req) ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax";
  res.setHeader("Set-Cookie", `${cookieName}=; Path=/; HttpOnly; ${cookieAttrs}; Max-Age=0`);
}

function mapApplication(row) {
  return {
    reference: row.reference,
    farmer: row.farmer ?? getFarmer(row.farmer_id)?.name ?? "Unknown farmer",
    farmerId: row.farmer_id,
    programme: row.programme,
    submitted: row.submitted,
    stage: row.stage,
    ...(row.decision_reason ? { decisionReason: row.decision_reason } : {}),
    ...(row.reviewed_by ? { reviewNote: `Reviewed by ${row.reviewed_by}` } : {}),
    ...(row.requested_item ? { requestedItem: row.requested_item } : {}),
    ...(row.requested_quantity ? { requestedQuantity: row.requested_quantity } : {}),
  };
}

function mapBeneficiary(row) {
  const anchor = db.prepare(`
    SELECT payload_hash, tx_hash, status
    FROM blockchain_anchors
    WHERE reference_type = 'Beneficiary' AND reference_id = ?
    ORDER BY record_version DESC LIMIT 1
  `).get(row.id);
  return {
    id: row.id,
    farmer: row.farmer_name ?? getFarmer(row.farmer_id)?.name ?? "Unknown farmer",
    farmerId: row.farmer_id,
    programme: row.programme,
    approved: row.approved,
    entitlement: row.entitlement,
    distribution: row.distribution,
    farmerConfirmed: Boolean(row.farmer_confirmed),
    ...(row.farmer_note ? { farmerNote: row.farmer_note } : {}),
    ...(anchor ? { anchorHash: anchor.payload_hash, anchorStatus: anchor.status, ...(anchor.tx_hash ? { txHash: anchor.tx_hash } : {}) } : {}),
  };
}

function mapUpload(row) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    ...(row.programme ? { programme: row.programme } : {}),
    ...(row.description ? { description: row.description } : {}),
    ...(row.file_name ? { fileName: row.file_name } : {}),
    ...(row.mime_type ? { mimeType: row.mime_type } : {}),
    ...(row.size_bytes !== null && row.size_bytes !== undefined ? { sizeBytes: row.size_bytes } : {}),
    ...(row.sha256_hash ? { sha256Hash: row.sha256_hash } : {}),
    visibleToFarmers: Boolean(row.visible_to_farmers),
    uploadedBy: row.uploaded_by,
    createdAt: formatDateTime(row.created_at),
  };
}

function mapBatch(row) {
  return {
    id: row.id,
    name: row.name,
    programme: row.programme,
    location: row.location,
    beneficiaries: row.beneficiaries,
    status: row.status,
    ...(row.date ? { date: row.date } : {}),
    ...(row.officer ? { officer: row.officer } : {}),
    ...(row.evidence_hash ? { evidenceHash: row.evidence_hash } : {}),
  };
}

function mapBudget(row) {
  return {
    id: row.id,
    programme: row.programme,
    authorizedAmount: row.authorized_amount,
    proposedAllocation: row.proposed_allocation,
    approvedAllocation: row.approved_allocation,
    committed: row.committed,
    disbursed: row.disbursed,
    remaining: row.remaining,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapComplaint(row) {
  return {
    id: row.id,
    reference: row.reference,
    ...(row.farmer_id ? { farmerId: row.farmer_id } : {}),
    complainant: row.complainant,
    subject: row.subject,
    ...(row.description ? { description: row.description } : {}),
    category: row.category,
    status: row.status,
    priority: row.priority,
    submitted: row.submitted,
    ...(row.assigned_to ? { assignedTo: row.assigned_to } : {}),
    ...(row.resolution ? { resolution: row.resolution } : {}),
  };
}

function mapStaff(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
  };
}

function publicUser(user) {
  return {
    id: user.id ?? user.user_id,
    role: user.role,
    email: user.email,
    farmerId: user.farmer_id,
    mustChangePassword: Boolean(user.must_change_password),
    farmer: user.farmer_id ? getFarmer(user.farmer_id) : null,
  };
}

function requestUser(req, res, next) {
  const token = readSessionToken(req);
  if (!token) return res.status(401).json({ error: "Sign in is required." });
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  const user = sessionByToken.get(hashToken(token), Date.now());
  if (!user) return res.status(401).json({ error: "Your session has expired. Sign in again." });
  req.sessionToken = token;
  req.auth = user;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ error: "Sign in is required." });
    if (req.auth.must_change_password) return res.status(403).json({ error: "Change your password before continuing." });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ error: "Your account cannot access this resource." });
    next();
  };
}

function enforceLimit(req, res, key, limit, windowMs) {
  const now = Date.now();
  const record = loginAttempts.get(`${key}:${req.ip}`);
  if (record && record.resetAt > now && record.count >= limit) {
    res.setHeader("Retry-After", String(Math.ceil((record.resetAt - now) / 1000)));
    res.status(429).json({ error: "Too many attempts. Please wait before trying again." });
    return false;
  }
  if (!record || record.resetAt <= now) loginAttempts.set(`${key}:${req.ip}`, { count: 1, resetAt: now + windowMs });
  else record.count += 1;
  return true;
}

function normalizePhone(phone) {
  return phone.replace(/\D/g, "");
}

function requiredText(value, label, maxLength = 120) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw Object.assign(new Error(`${label} is required and must be at most ${maxLength} characters.`), { status: 400 });
  }
  return value.trim();
}

function optionalText(value, maxLength = 500) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw Object.assign(new Error(`Text must be at most ${maxLength} characters.`), { status: 400 });
  }
  return trimmed;
}

function requiredEmail(value) {
  const email = requiredText(value, "Email address", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error("Enter a valid email address."), { status: 400 });
  }
  return email;
}

function optionalEmail(value) {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) return null;
  const email = requiredText(value, "Email address", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error("Enter a valid email address."), { status: 400 });
  }
  return email;
}

function normalizeFarmerInput(body) {
  const name = requiredText(body.name, "Full name", 120);
  const phone = requiredText(body.phone, "Phone number", 32);
  const phoneNormalized = normalizePhone(phone);
  if (phoneNormalized.length < 10 || phoneNormalized.length > 15) {
    throw Object.assign(new Error("Phone number must contain 10 to 15 digits."), { status: 400 });
  }
  const community = requiredText(body.community, "Community", 100);
  const farmLocation = requiredText(body.farmLocation, "Farm location", 120);
  const farmSize = Number(body.farmSize);
  if (!Number.isFinite(farmSize) || farmSize <= 0 || farmSize > 100000) {
    throw Object.assign(new Error("Farm size must be greater than zero and no more than 100,000 hectares."), { status: 400 });
  }
  const farmingType = requiredText(body.farmingType, "Farming type", 80);
  const crops = Array.isArray(body.crops) ? body.crops : typeof body.crops === "string" ? body.crops.split(",") : [];
  const normalizedCrops = [...new Set(crops.map((crop) => typeof crop === "string" ? crop.trim() : "").filter(Boolean))];
  if (normalizedCrops.length === 0 || normalizedCrops.length > 15 || normalizedCrops.some((crop) => crop.length > 50)) {
    throw Object.assign(new Error("Enter between 1 and 15 crop names, each no longer than 50 characters."), { status: 400 });
  }
  return { name, phone, phoneNormalized, community, farmLocation, farmSize, farmingType, crops: normalizedCrops };
}

async function createFarmerAccount(body, mustChangePassword = false) {
  const profile = normalizeFarmerInput(body);
  const email = optionalEmail(body.email);
  if (!validateFarmerPassword(body.password)) {
    throw Object.assign(new Error("Farmer password must be between 6 and 8 characters."), { status: 400 });
  }
  if (email && db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE").get(email)) {
    throw Object.assign(new Error("An account already uses that email address."), { status: 409 });
  }
  if (db.prepare("SELECT 1 FROM users WHERE phone_normalized = ?").get(profile.phoneNormalized)) {
    throw Object.assign(new Error("An account already uses that phone number."), { status: 409 });
  }
  if (db.prepare("SELECT 1 FROM farmers WHERE name = ? COLLATE NOCASE").get(profile.name)) {
    throw Object.assign(new Error("A farmer with that name already exists. Ask an administrator to review possible duplicates."), { status: 409 });
  }
  const credentials = await hashFarmerPassword(body.password);
  const userId = randomUUID();
  const highestId = listFarmers().reduce((largest, farmer) => Math.max(largest, Number(farmer.id.split("-").pop()) || 0), 0);
  const farmerId = `ASMS-USH-${String(highestId + 1).padStart(6, "0")}`;
  const joined = formatShortDate();
  const transaction = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, role, email, phone, phone_normalized, farmer_id, password_salt, password_hash, must_change_password)
      VALUES (?, 'farmer', ?, ?, ?, ?, ?, ?, ?)
    `).run(userId, email, profile.phone, profile.phoneNormalized, farmerId, credentials.salt, credentials.hash, mustChangePassword ? 1 : 0);
    db.prepare(`
      INSERT INTO farmers (id, user_id, name, phone, phone_normalized, community, farm_location, farm_size, farming_type, crops_json, joined)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(farmerId, userId, profile.name, profile.phone, profile.phoneNormalized, profile.community, profile.farmLocation, profile.farmSize, profile.farmingType, JSON.stringify(profile.crops), joined);
  });
  transaction();
  return { user: userById.get(userId), farmer: getFarmer(farmerId) };
}

async function startSession(user, res, req) {
  const token = randomBytes(32).toString("base64url");
  insertSession.run(hashToken(token), user.id, Date.now() + sessionLifetimeSeconds * 1000);
  setSessionCookie(res, token, req);
  return token;
}

async function authenticateFarmer(identifier, password) {
  const user = db.prepare(`
    SELECT * FROM users
    WHERE role = 'farmer' AND (farmer_id = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)
  `).get(identifier.trim(), identifier.trim().toLowerCase());
  const valid = user
    ? await verifyPassword(password, user.password_salt, user.password_hash)
    : await verifyPassword(password, "00112233445566778899aabbccddeeff", "00".repeat(64));
  return user && valid ? user : null;
}

function nextApplicationReference() {
  const nextNumber = db.prepare(`
    SELECT COALESCE(MAX(CAST(SUBSTR(reference, 10) AS INTEGER)), 0) + 1 AS next_number
    FROM applications WHERE reference LIKE ?
  `).get(`APP-${new Date().getFullYear()}-%`).next_number;
  return `APP-${new Date().getFullYear()}-${String(nextNumber).padStart(4, "0")}`;
}

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/auth/session", (req, res) => {
  const needsAdminSetup = !db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get();
  const token = readCookie(req);
  if (!token) return res.json({ user: null, needsAdminSetup });
  const user = sessionByToken.get(hashToken(token), Date.now());
  if (!user) {
    clearSessionCookie(res, req);
    return res.json({ user: null, needsAdminSetup });
  }
  res.json({ user: publicUser(user), needsAdminSetup });
});

app.post("/api/auth/setup-admin", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "setup-admin", 8, 15 * 60 * 1000)) return;
    if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
      return res.status(409).json({ error: "An administrator account already exists. Sign in instead." });
    }
    const email = requiredEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!validatePassword(password)) {
      return res.status(400).json({ error: "Administrator password must be between 12 and 128 characters." });
    }
    if (db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE").get(email)) {
      return res.status(409).json({ error: "An account already uses that email address." });
    }
    const credentials = await hashPassword(password);
    const id = randomUUID();
    const createInitialAdmin = db.transaction(() => {
      if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
        throw Object.assign(new Error("An administrator account already exists."), { status: 409 });
      }
      db.prepare(`
        INSERT INTO users (id, role, email, password_salt, password_hash, must_change_password)
        VALUES (?, 'admin', ?, ?, ?, 0)
      `).run(id, email, credentials.salt, credentials.hash);
    });
    createInitialAdmin();
    const user = userById.get(id);
    await startSession(user, res, req);
    recordAudit({
      actor: email,
      actorRole: "admin",
      action: "SETUP_INITIAL_ADMIN",
      resource: "User",
      resourceId: id,
      detail: "Initial administrator account claimed",
      ipAddress: req.ip,
    });
    res.status(201).json({ user: publicUser(user), needsAdminSetup: false });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "login", 8, 15 * 60 * 1000)) return;
    const accountType = req.body?.accountType;
    const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!["staff", "farmer"].includes(accountType) || !identifier || !password) {
      return res.status(400).json({ error: "Choose an account type and enter your sign-in details." });
    }
    const user = accountType === "farmer"
      ? await authenticateFarmer(identifier, password)
      : db.prepare("SELECT * FROM users WHERE role IN ('admin', 'staff') AND email = ? COLLATE NOCASE").get(identifier);
    const valid = accountType === "farmer"
      ? Boolean(user)
      : user
        ? await verifyPassword(password, user.password_salt, user.password_hash)
        : await verifyPassword(password, "00112233445566778899aabbccddeeff", "00".repeat(64));
    if (!user || !valid) return res.status(401).json({ error: "The sign-in details were not recognized." });
    loginAttempts.delete(`login:${req.ip}`);
    await startSession(user, res, req);
    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/mobile/auth/login", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "login", 8, 15 * 60 * 1000)) return;
    const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!identifier || !password) return res.status(400).json({ error: "Enter your email or Farmer ID and password." });
    const user = await authenticateFarmer(identifier, password);
    if (!user) return res.status(401).json({ error: "The sign-in details were not recognized." });
    loginAttempts.delete(`login:${req.ip}`);
    const token = await startSession(user, res, req);
    res.json({ user: publicUser(user), token });
  } catch (error) {
    next(error);
  }
});

app.post("/api/mobile/auth/register", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "register", 5, 60 * 60 * 1000)) return;
    const { user, farmer } = await createFarmerAccount(req.body);
    const token = await startSession(user, res, req);
    pushFarmerNotification(farmer.id, "info", "Welcome to ASMS", `Your Farmer ID is ${farmer.id}. Your profile starts as Not verified until reviewed by an authorized officer.`);
    await notifyFarmer({
      farmerId: farmer.id,
      eventType: "registration",
      subject: "Welcome to ASMS",
      body: `Your ASMS farmer profile is registered. Your Farmer ID is ${farmer.id}. Keep it safe for sign-in and follow-up.`,
      idempotencyKey: `registration:${farmer.id}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
    pushStaffNotification("info", "New farmer registered", `${farmer.name} (${farmer.id}) from ${farmer.community} registered via mobile.`, "Farmers");
    recordAudit({ actor: user.email || farmer.id, actorRole: "farmer", action: "REGISTER_FARMER", resource: "Farmer", resourceId: farmer.id, detail: `Self-registered (${farmer.community})`, ipAddress: req.ip });
    res.status(201).json({ user: publicUser(user), farmer, token });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/logout", (req, res) => {
  const token = readSessionToken(req);
  if (token) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.post("/api/auth/change-password", requestUser, async (req, res, next) => {
  try {
    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.auth.user_id);
    if (!user || !await verifyPassword(currentPassword, user.password_salt, user.password_hash)) {
      return res.status(401).json({ error: "The current password is incorrect." });
    }
    const validNewPassword = user.role === "farmer"
      ? validateFarmerPassword(newPassword)
      : validatePassword(newPassword);
    if (!validNewPassword) {
      const lengthRule = user.role === "farmer" ? "6 and 8" : "12 and 128";
      return res.status(400).json({ error: `New password must be between ${lengthRule} characters.` });
    }
    const credentials = user.role === "farmer"
      ? await hashFarmerPassword(newPassword)
      : await hashPassword(newPassword);
    db.prepare("UPDATE users SET password_salt = ?, password_hash = ?, must_change_password = 0 WHERE id = ?")
      .run(credentials.salt, credentials.hash, req.auth.user_id);
    const updatedUser = userById.get(req.auth.user_id);
    recordAudit({ actor: updatedUser.email || updatedUser.farmer_id || updatedUser.id, actorRole: updatedUser.role, action: "CHANGE_PASSWORD", resource: "User", resourceId: updatedUser.id, detail: "Updated password", ipAddress: req.ip });
    res.json({ user: publicUser(updatedUser) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/mobile/auth/session", requestUser, requireRole("farmer"), (req, res) => {
  res.json({ user: publicUser(userById.get(req.auth.user_id)) });
});

app.post("/api/verify/email/send", async (req, res, next) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }

    // Email service must be configured — no fake-email bypass
    if (!isMailerConfigured()) {
      return res.status(503).json({ error: "Email verification is temporarily unavailable. The administrator has not configured the email service yet. Please try again later." });
    }

    if (!enforceLimit(req, res, "otp-send", 5, 15 * 60 * 1000)) return;

    // Domain must have real mail servers — rejects fake/typo/disposable domains
    const domainCheck = await isEmailDomainReceivable(email);
    if (!domainCheck.receivable) {
      return res.status(400).json({ error: domainCheck.reason });
    }

    db.prepare("DELETE FROM email_verifications WHERE expires_at <= ?").run(Date.now());

    const existing = db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND role = 'farmer'").get(email);
    if (existing) {
      return res.status(409).json({ error: "An account already uses that email address. Sign in instead." });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = createHash("sha256").update(code).digest("hex");
    const id = randomUUID();
    const expiresAt = Date.now() + 15 * 60 * 1000;

    db.prepare("DELETE FROM email_verifications WHERE email = ? AND purpose = 'registration'").run(email);
    db.prepare("INSERT INTO email_verifications (id, email, code_hash, purpose, expires_at) VALUES (?, ?, ?, 'registration', ?)")
      .run(id, email, codeHash, expiresAt);

    // Actually deliver the code to the email — this is what proves it's real
    await sendVerificationEmail(email, code, "registration");

    res.json({ ok: true, verificationId: id });
  } catch (error) {
    next(error);
  }
});

app.post("/api/verify/email/confirm", (req, res) => {
  const { verificationId, code } = req.body ?? {};
  if (!verificationId || !code) {
    return res.status(400).json({ error: "Verification ID and code are required." });
  }

  db.prepare("DELETE FROM email_verifications WHERE expires_at <= ?").run(Date.now());

  const record = db.prepare("SELECT * FROM email_verifications WHERE id = ? AND purpose = 'registration'").get(verificationId);
  if (!record) {
    return res.status(404).json({ error: "Verification session not found or expired. Request a new code." });
  }
  if (record.verified) {
    return res.json({ ok: true, email: record.email, alreadyVerified: true });
  }
  if (record.attempts >= 5) {
    db.prepare("DELETE FROM email_verifications WHERE id = ?").run(verificationId);
    return res.status(429).json({ error: "Too many incorrect attempts. Request a new code." });
  }

  const codeHash = createHash("sha256").update(String(code).trim()).digest("hex");
  if (codeHash !== record.code_hash) {
    db.prepare("UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ?").run(verificationId);
    const remaining = 4 - record.attempts;
    return res.status(400).json({ error: `Incorrect code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.` });
  }

  db.prepare("UPDATE email_verifications SET verified = 1 WHERE id = ?").run(verificationId);
  res.json({ ok: true, email: record.email });
});

// ── Phone verification (SMS OTP) ─────────────────────────────────────────────
app.post("/api/verify/phone/send", async (req, res, next) => {
  try {
    const { phone } = req.body ?? {};
    const e164 = toNigerianE164(phone);
    if (!e164) {
      return res.status(400).json({ error: "Enter a valid Nigerian phone number (e.g. +234 803 555 0123)." });
    }
    if (!isSmsConfigured()) {
      return res.status(503).json({ error: "Phone verification is temporarily unavailable. The administrator has not configured the SMS service yet. Please try again later." });
    }
    if (!enforceLimit(req, res, "sms-send", 5, 15 * 60 * 1000)) return;

    db.prepare("DELETE FROM phone_verifications WHERE expires_at <= ?").run(Date.now());

    const existing = db.prepare("SELECT 1 FROM users WHERE phone_normalized = ? AND role = 'farmer'").get(e164.replace("+", ""));
    if (existing) {
      return res.status(409).json({ error: "An account already uses that phone number. Sign in instead." });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = createHash("sha256").update(code).digest("hex");
    const id = randomUUID();
    const expiresAt = Date.now() + 15 * 60 * 1000;

    db.prepare("DELETE FROM phone_verifications WHERE phone = ? AND purpose = 'registration'").run(e164);
    db.prepare("INSERT INTO phone_verifications (id, phone, code_hash, purpose, expires_at) VALUES (?, ?, ?, 'registration', ?)")
      .run(id, e164, codeHash, expiresAt);

    await sendPhoneVerificationSms(e164, code);

    res.json({ ok: true, verificationId: id, phone: e164 });
  } catch (error) {
    next(error);
  }
});

app.post("/api/verify/phone/confirm", (req, res) => {
  const { verificationId, code } = req.body ?? {};
  if (!verificationId || !code) {
    return res.status(400).json({ error: "Verification ID and code are required." });
  }
  db.prepare("DELETE FROM phone_verifications WHERE expires_at <= ?").run(Date.now());

  const record = db.prepare("SELECT * FROM phone_verifications WHERE id = ? AND purpose = 'registration'").get(verificationId);
  if (!record) {
    return res.status(404).json({ error: "Verification session not found or expired. Request a new code." });
  }
  if (record.verified) {
    return res.json({ ok: true, phone: record.phone, alreadyVerified: true });
  }
  if (record.attempts >= 5) {
    db.prepare("DELETE FROM phone_verifications WHERE id = ?").run(verificationId);
    return res.status(429).json({ error: "Too many incorrect attempts. Request a new code." });
  }

  const codeHash = createHash("sha256").update(String(code).trim()).digest("hex");
  if (codeHash !== record.code_hash) {
    db.prepare("UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = ?").run(verificationId);
    const remaining = 4 - record.attempts;
    return res.status(400).json({ error: `Incorrect code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.` });
  }

  db.prepare("UPDATE phone_verifications SET verified = 1 WHERE id = ?").run(verificationId);
  res.json({ ok: true, phone: record.phone });
});

app.post("/api/farmers/register", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "register", 5, 60 * 60 * 1000)) return;

    // Email verification is MANDATORY
    const { emailVerificationId, phoneVerificationId } = req.body ?? {};
    if (!emailVerificationId) {
      return res.status(400).json({ error: "Email verification is required. Verify your email first." });
    }
    const emailVer = db.prepare("SELECT * FROM email_verifications WHERE id = ? AND purpose = 'registration' AND verified = 1").get(emailVerificationId);
    if (!emailVer || emailVer.expires_at <= Date.now()) {
      return res.status(400).json({ error: "Email verification expired. Request a new code." });
    }
    const submittedEmail = optionalEmail(req.body?.email);
    if (!submittedEmail || submittedEmail !== emailVer.email) {
      return res.status(400).json({ error: "The email address does not match the verified email. Start over." });
    }

    // Phone verification is MANDATORY
    if (!phoneVerificationId) {
      return res.status(400).json({ error: "Phone verification is required. Verify your phone number first." });
    }
    const phoneVer = db.prepare("SELECT * FROM phone_verifications WHERE id = ? AND purpose = 'registration' AND verified = 1").get(phoneVerificationId);
    if (!phoneVer || phoneVer.expires_at <= Date.now()) {
      return res.status(400).json({ error: "Phone verification expired. Request a new code." });
    }
    const submittedPhone = toNigerianE164(req.body?.phone);
    if (!submittedPhone || submittedPhone !== phoneVer.phone) {
      return res.status(400).json({ error: "The phone number does not match the verified number. Start over." });
    }

    const { user, farmer } = await createFarmerAccount(req.body);

    // Consume both verification tokens
    db.prepare("DELETE FROM email_verifications WHERE id = ?").run(emailVerificationId);
    db.prepare("DELETE FROM phone_verifications WHERE id = ?").run(phoneVerificationId);

    await startSession(user, res, req);
    pushFarmerNotification(farmer.id, "info", "Welcome to ASMS", `Your Farmer ID is ${farmer.id}. Complete your farm profile and wait for officer verification before applying.`);
    await notifyFarmer({
      farmerId: farmer.id,
      eventType: "registration",
      subject: "Welcome to ASMS",
      body: `Your ASMS farmer profile is registered. Your Farmer ID is ${farmer.id}. Keep it safe for sign-in and follow-up.`,
      idempotencyKey: `registration:${farmer.id}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
    pushStaffNotification("info", "New farmer registered", `${farmer.name} (${farmer.id}) from ${farmer.community} registered on the farmer portal.`, "Farmers");
    recordAudit({ actor: user.email || farmer.id, actorRole: "farmer", action: "REGISTER_FARMER", resource: "Farmer", resourceId: farmer.id, detail: `Self-registered (${farmer.community})`, ipAddress: req.ip });
    res.status(201).json({ user: publicUser(user), farmer });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/farmers", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ farmers: listFarmers() });
});

app.post("/api/admin/farmers", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
    const initialPassword = req.body?.initialPassword;
    const { farmer } = await createFarmerAccount({ ...req.body, password: initialPassword }, true);
    pushFarmerNotification(farmer.id, "info", "Farmer profile created", `An authorized officer created your ASMS profile (${farmer.id}).`);
    await notifyFarmer({
      farmerId: farmer.id,
      eventType: "registration",
      subject: "Farmer profile created",
      body: `An authorized officer created your ASMS farmer profile. Your Farmer ID is ${farmer.id}.`,
      idempotencyKey: `registration:${farmer.id}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "ASSISTED_REGISTER_FARMER", resource: "Farmer", resourceId: farmer.id, detail: `${farmer.name} (${farmer.community})`, ipAddress: req.ip });
    res.status(201).json({ farmer });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/farmers/:id/verification", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
  const allowedStatuses = ["Not verified", "Pending verification", "Partially verified", "Verified", "Rejected"];
  const status = req.body?.verification;
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ error: "Unsupported verification status." });
  }
  const verificationType = optionalText(req.body?.verificationType, 80) || "Manual officer review";
  const note = optionalText(req.body?.note, 400);
  const farmer = getFarmer(req.params.id);
  if (!farmer) return res.status(404).json({ error: "Farmer record was not found." });
  const changed = farmer.verification !== status;

  const tx = db.transaction(() => {
    db.prepare("UPDATE farmers SET verification = ? WHERE id = ?").run(status, farmer.id);
    db.prepare(`
      INSERT INTO farmer_verifications (id, farmer_id, verification_type, status, note, officer_id, officer_email, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(`VER-${randomUUID().slice(0, 8).toUpperCase()}`, farmer.id, verificationType, status, note, req.auth.user_id, req.auth.email, new Date().toISOString());
  });
  tx();

  const notifType = status === "Verified" ? "success" : status === "Rejected" ? "warning" : "info";
  pushFarmerNotification(
    farmer.id,
    notifType,
    `Verification: ${status}`,
    `Your farmer verification status was updated to "${status}" (${verificationType}).${note ? ` Note: ${note}` : ""}`,
  );
  if (changed) {
    await notifyFarmer({
      farmerId: farmer.id,
      eventType: "verification",
      subject: `Verification: ${status}`,
      body: `Your farmer verification status was updated to "${status}" (${verificationType}).${note ? ` Note: ${note}` : ""}`,
      idempotencyKey: `verification:${farmer.id}:${status}:${new Date().toISOString()}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
  }
  recordAudit({
    actor: req.auth.email,
    actorRole: req.auth.role,
    action: "UPDATE_VERIFICATION",
    resource: "Farmer",
    resourceId: farmer.id,
    detail: `${farmer.verification} -> ${status} (${verificationType})${note ? ` · ${note}` : ""}`,
    ipAddress: req.ip,
  });

  res.json({ farmer: getFarmer(farmer.id) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/staff", requestUser, requireRole("admin"), (_req, res) => {
  res.json({ staff: staffRows.all().map(mapStaff) });
});

app.post("/api/admin/staff", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const email = requiredEmail(req.body?.email);
    const role = req.body?.role;
    if (!["admin", "staff"].includes(role)) {
      return res.status(400).json({ error: "Choose a staff or administrator role." });
    }
    const initialPassword = typeof req.body?.initialPassword === "string" ? req.body.initialPassword : "";
    if (!validatePassword(initialPassword)) {
      return res.status(400).json({ error: "Temporary password must be between 12 and 128 characters." });
    }
    if (db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE").get(email)) {
      return res.status(409).json({ error: "An account already uses that email address." });
    }
    const credentials = await hashPassword(initialPassword);
    const id = randomUUID();
    db.prepare(`
      INSERT INTO users (id, role, email, password_salt, password_hash, must_change_password)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(id, role, email, credentials.salt, credentials.hash);
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_STAFF", resource: "User", resourceId: id, detail: `${email} (${role})`, ipAddress: req.ip });
    res.status(201).json({ staff: mapStaff(db.prepare("SELECT id, role, email, must_change_password, created_at FROM users WHERE id = ?").get(id)) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/programmes", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ programmes: listProgrammes() });
});

app.post("/api/admin/programmes", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const name = requiredText(req.body?.name, "Programme name", 140);
    const category = requiredText(req.body?.category, "Category", 60);
    const period = optionalText(req.body?.period, 100) || "Coming soon";
    const status = req.body?.status || "Draft";
    const allowed = ["Draft", "Pending Authorization", "Published", "Active", "Closing soon", "Closed", "Suspended", "Completed"];
    if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid programme status." });
    const existing = db.prepare("SELECT 1 FROM programmes WHERE name = ? COLLATE NOCASE").get(name);
    if (existing) return res.status(409).json({ error: "A programme with this name already exists." });

    const budget = req.body?.budget !== undefined && req.body?.budget !== "" ? Number(req.body.budget) : null;
    if (budget !== null && (!Number.isFinite(budget) || budget < 0)) return res.status(400).json({ error: "Budget must be zero or greater." });
    const beneficiaryLimit = req.body?.beneficiaryLimit !== undefined && req.body?.beneficiaryLimit !== "" ? Number(req.body.beneficiaryLimit) : null;
    if (beneficiaryLimit !== null && (!Number.isInteger(beneficiaryLimit) || beneficiaryLimit < 1)) return res.status(400).json({ error: "Beneficiary limit must be at least 1." });

    const description = optionalText(req.body?.description, 600);
    const eligibilityRules = optionalText(req.body?.eligibilityRules, 600);

    db.prepare(`
      INSERT INTO programmes (name, category, period, status, budget, beneficiary_limit, description, eligibility_rules, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, category, period, status, budget, beneficiaryLimit, description, eligibilityRules, req.auth.email, new Date().toISOString());

    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_PROGRAMME", resource: "Programme", resourceId: name, detail: `${category} · ${status}`, ipAddress: req.ip });
    if (["Active", "Published"].includes(status)) {
      await anchorBusinessRecord({ referenceType: "Programme", referenceId: name, actor: req.auth.email, actorRole: req.auth.role }).catch(() => {});
    }
    const programme = listProgrammes().find((p) => p.name === name);
    res.status(201).json({ programme });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/programmes/:name", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const name = decodeURIComponent(req.params.name);
    const existing = db.prepare("SELECT * FROM programmes WHERE name = ?").get(name);
    if (!existing) return res.status(404).json({ error: "Programme not found." });
    const allowed = ["Draft", "Pending Authorization", "Published", "Active", "Closing soon", "Closed", "Suspended", "Completed"];
    const nextStatus = req.body?.status ?? existing.status;
    if (!allowed.includes(nextStatus)) return res.status(400).json({ error: "Invalid programme status." });

    const nextCategory = req.body?.category ? requiredText(req.body.category, "Category", 60) : existing.category;
    const nextPeriod = req.body?.period ? requiredText(req.body.period, "Period", 100) : existing.period;
    const nextDescription = req.body?.description !== undefined ? optionalText(req.body.description, 600) : existing.description;
    const nextEligibility = req.body?.eligibilityRules !== undefined ? optionalText(req.body.eligibilityRules, 600) : existing.eligibility_rules;

    db.prepare(`
      UPDATE programmes SET category = ?, period = ?, status = ?, description = ?, eligibility_rules = ?
      WHERE name = ?
    `).run(nextCategory, nextPeriod, nextStatus, nextDescription, nextEligibility, name);

    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_PROGRAMME", resource: "Programme", resourceId: name, detail: `${existing.status} -> ${nextStatus}`, ipAddress: req.ip });
    if (["Active", "Published", "Completed"].includes(nextStatus)) {
      await anchorBusinessRecord({ referenceType: "Programme", referenceId: name, actor: req.auth.email, actorRole: req.auth.role }).catch(() => {});
    }
    res.json({ programme: listProgrammes().find((p) => p.name === name) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/admin/programmes/:name", requestUser, requireRole("admin"), (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const existing = db.prepare("SELECT 1 FROM programmes WHERE name = ?").get(name);
  if (!existing) return res.status(404).json({ error: "Programme not found." });
  const activeApps = db.prepare(
    "SELECT COUNT(*) as count FROM applications WHERE programme = ? AND stage NOT IN ('Rejected','Withdrawn','Returned','Returned for Correction')",
  ).get(name);
  if (activeApps.count > 0) {
    return res.status(409).json({ error: `Cannot delete this programme — it has ${activeApps.count} active application(s). Close or reject all applications first, or set the programme status to Closed.` });
  }
  db.prepare("DELETE FROM programmes WHERE name = ?").run(name);
  recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "DELETE_PROGRAMME", resource: "Programme", resourceId: name, detail: "Deleted programme", ipAddress: req.ip });
  res.json({ ok: true, deleted: name });
});

app.get("/api/admin/applications", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ applications: getAdminApplicationRows.all().map(mapApplication) });
});

app.post("/api/admin/applications", requestUser, requireRole("admin", "staff"), (req, res) => {
  const farmerId = requiredText(req.body?.farmerId, "Farmer ID", 64);
  const programmeName = requiredText(req.body?.programme, "Programme", 140);
  const farmer = getFarmer(farmerId);
  if (!farmer) return res.status(404).json({ error: "Selected farmer was not found." });

  const programme = db.prepare("SELECT * FROM programmes WHERE name = ? AND status IN ('Active','Closing soon','Published')").get(programmeName);
  if (!programme) return res.status(400).json({ error: "Choose an open programme (Published, Active, or Closing soon)." });

  const duplicate = db.prepare("SELECT 1 FROM applications WHERE farmer_id = ? AND programme = ? AND stage NOT IN ('Returned','Returned for Correction','Withdrawn')").get(farmerId, programme.name);
  if (duplicate) return res.status(409).json({ error: "This farmer already has an active application for this programme." });

  const reference = nextApplicationReference();
  const submitted = formatShortDate();
  const requestedItem = optionalText(req.body?.requestedItem, 120);
  const requestedQuantity = optionalText(req.body?.requestedQuantity, 60);

  db.prepare(`
    INSERT INTO applications (reference, farmer_id, programme, stage, submitted, requested_item, requested_quantity)
    VALUES (?, ?, ?, 'Submitted', ?, ?, ?)
  `).run(reference, farmerId, programme.name, submitted, requestedItem, requestedQuantity);

  pushFarmerNotification(farmerId, "info", "Application submitted", `An application (${reference}) for ${programme.name} has been submitted on your behalf.`);
  recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_APPLICATION", resource: "Application", resourceId: reference, detail: `${farmer.name} · ${programme.name}`, ipAddress: req.ip });

  const created = db.prepare("SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted, a.decision_reason, a.reviewed_by, a.requested_item, a.requested_quantity FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.reference = ?").get(reference);
  res.status(201).json({ application: mapApplication(created) });
});

app.patch("/api/admin/applications/:reference", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
    const allowedStages = [
      "Submitted", "Under Review", "Recommended", "Returned for Correction", "Approved", "Rejected", "Waitlisted", "Withdrawn",
      "Officer review", "Awaiting decision", "Returned",
    ];
    const nextStage = req.body?.stage;
    if (!allowedStages.includes(nextStage)) return res.status(400).json({ error: "Unsupported application status." });

    if (req.auth.role === "staff" && ["Approved", "Rejected", "Waitlisted"].includes(nextStage)) {
      return res.status(403).json({ error: "Final approval, rejection, or waitlisting requires an LGA Administrator account. Recommend the application for decision instead." });
    }

    const existing = db.prepare("SELECT a.reference, a.farmer_id, a.programme, a.stage, f.name AS farmer_name FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.reference = ?").get(req.params.reference);
    if (!existing) return res.status(404).json({ error: "Application was not found." });

    if (nextStage === "Approved" && existing.stage !== "Approved") {
      if (!hasNotificationChannel(existing.farmer_id)) {
        return res.status(409).json({ error: "This farmer has no usable phone number or email. Collect contact details or complete an authorized offline notification before issuing a digital subsidy voucher." });
      }
      const programme = db.prepare("SELECT beneficiary_limit FROM programmes WHERE name = ?").get(existing.programme);
      if (programme?.beneficiary_limit) {
        const approvedCount = db.prepare("SELECT COUNT(*) AS count FROM applications WHERE programme = ? AND stage = 'Approved'").get(existing.programme).count;
        if (approvedCount >= programme.beneficiary_limit) {
          return res.status(409).json({ error: `Cannot approve: "${existing.programme}" has reached its beneficiary capacity (${programme.beneficiary_limit}).` });
        }
      }
    }

    const reason = optionalText(req.body?.reason, 500);
    const now = new Date().toISOString();
    const isReviewAction = ["Under Review", "Recommended", "Officer review", "Awaiting decision"].includes(nextStage);
    const isFinalAction = ["Approved", "Rejected", "Waitlisted", "Returned for Correction", "Returned"].includes(nextStage);

    let beneficiary = null;
    let voucher = null;
    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE applications
        SET stage = ?,
            decision_reason = COALESCE(?, decision_reason),
            reviewed_by = CASE WHEN ? THEN ? ELSE reviewed_by END,
            reviewed_at = CASE WHEN ? THEN ? ELSE reviewed_at END,
            decided_by = CASE WHEN ? THEN ? ELSE decided_by END,
            decided_at = CASE WHEN ? THEN ? ELSE decided_at END
        WHERE reference = ?
      `).run(
        nextStage,
        reason,
        isReviewAction ? 1 : 0, req.auth.email,
        isReviewAction ? 1 : 0, now,
        isFinalAction ? 1 : 0, req.auth.email,
        isFinalAction ? 1 : 0, now,
        req.params.reference,
      );

      if (nextStage === "Approved") {
        beneficiary = ensureBeneficiaryForApplication(req.params.reference);
        if (existing.stage !== "Approved") voucher = issueVoucher(existing.reference, existing.farmer_id);
      }
    });
    tx();

    if (beneficiary) {
      await anchorBusinessRecord({ referenceType: "Beneficiary", referenceId: beneficiary.id, actor: req.auth.email, actorRole: req.auth.role }).catch(() => {});
    }

    const notifType = nextStage === "Approved" ? "success" : nextStage === "Rejected" ? "warning" : "info";
    const notifTitle = nextStage === "Approved"
      ? "Application approved"
      : nextStage === "Rejected"
        ? "Application not approved"
        : nextStage === "Returned for Correction"
          ? "Application returned"
          : nextStage === "Recommended" || nextStage === "Awaiting decision"
            ? "Application recommended for approval"
            : "Application status updated";
    const notifMessage = nextStage === "Approved"
      ? `Your application ${existing.reference} for ${existing.programme} has been approved.${reason ? ` Note: ${reason}` : ""}`
      : nextStage === "Rejected"
        ? `Your application ${existing.reference} for ${existing.programme} was not approved.${reason ? ` Reason: ${reason}` : ""}`
        : nextStage === "Returned for Correction"
          ? `Your application ${existing.reference} has been returned for correction.${reason ? ` Note: ${reason}` : ""}`
          : `Your application ${existing.reference} status is now: ${nextStage}.${reason ? ` Note: ${reason}` : ""}`;

    pushFarmerNotification(existing.farmer_id, notifType, notifTitle, notifMessage);
    if (existing.stage !== nextStage && ["Approved", "Rejected"].includes(nextStage)) {
      const voucherText = voucher
        ? ` Voucher code: ${voucher.code}. Redeem once with an authorized agro-dealer before ${new Date(voucher.expiresAt).toLocaleDateString("en-NG")}.`
        : "";
      const decisionText = `${notifMessage}${voucherText}`;
      await notifyFarmer({
        farmerId: existing.farmer_id,
        eventType: voucher ? "voucher_issued" : `application_${nextStage.toLowerCase()}`,
        referenceId: existing.reference,
        subject: notifTitle,
        body: notifMessage,
        smsBody: decisionText,
        emailBody: decisionText,
        idempotencyKey: `application_decision:${existing.reference}:${nextStage}`,
      }).catch((e) => {
        // Delivery failure must never crash the approval — it is logged to notification_deliveries
        console.error(`[ASMS] notifyFarmer failed for ${existing.reference}:`, e?.message ?? e);
      })
      .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
    }

    if (nextStage === "Recommended" || nextStage === "Awaiting decision") {
      pushStaffNotification("action", "Application awaiting final decision", `${existing.reference} (${existing.farmer_name}) was recommended by ${req.auth.email}.`, "Applications");
    }

    const auditAction = nextStage === "Approved"
      ? "APPROVE_APPLICATION"
      : nextStage === "Rejected"
        ? "REJECT_APPLICATION"
        : nextStage === "Recommended" || nextStage === "Awaiting decision"
          ? "RECOMMEND_APPLICATION"
          : "UPDATE_APPLICATION";

    recordAudit({
      actor: req.auth.email,
      actorRole: req.auth.role,
      action: auditAction,
      resource: "Application",
      resourceId: existing.reference,
      detail: `${existing.stage} -> ${nextStage}${reason ? ` · ${reason}` : ""}`,
      ipAddress: req.ip,
    });

    const updated = db.prepare("SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted, a.decision_reason, a.reviewed_by, a.requested_item, a.requested_quantity FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.reference = ?").get(req.params.reference);
    res.json({ application: mapApplication(updated), beneficiary: beneficiary ? mapBeneficiary(beneficiary) : null });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/beneficiaries", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare(`
    SELECT b.*, f.name AS farmer_name
    FROM beneficiaries b
    JOIN farmers f ON f.id = b.farmer_id
    ORDER BY b.rowid DESC
  `).all();
  res.json({ beneficiaries: rows.map(mapBeneficiary) });
});

app.patch("/api/admin/beneficiaries/:id", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
  const allowed = ["Awaiting distribution", "Scheduled", "Received", "Disputed"];
  const existing = db.prepare("SELECT b.*, f.name AS farmer_name FROM beneficiaries b JOIN farmers f ON f.id = b.farmer_id WHERE b.id = ?").get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Beneficiary record was not found." });

  const nextDist = req.body?.distribution ?? existing.distribution;
  if (!allowed.includes(nextDist)) return res.status(400).json({ error: "Unsupported distribution status." });
  const nextEntitlement = req.body?.entitlement ? requiredText(req.body.entitlement, "Entitlement", 140) : existing.entitlement;

  db.prepare(`
    UPDATE beneficiaries SET distribution = ?, entitlement = ?, updated_at = ?
    WHERE id = ?
  `).run(nextDist, nextEntitlement, new Date().toISOString(), existing.id);

  pushFarmerNotification(
    existing.farmer_id,
    nextDist === "Received" ? "success" : nextDist === "Disputed" ? "warning" : "info",
    `Distribution update: ${nextDist}`,
    `Your benefit record (${existing.id}) for ${existing.programme} is now marked as ${nextDist}.`,
  );
  if (nextDist === "Received" && existing.distribution !== "Received") {
    await notifyFarmer({
      farmerId: existing.farmer_id,
      eventType: "distribution_completed",
      referenceId: existing.id,
      subject: "Subsidy distribution completed",
      body: `Your ${existing.programme} benefit (${existing.id}) has been marked as received.`,
      idempotencyKey: `distribution_completed:${existing.id}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
  }
  recordAudit({
    actor: req.auth.email,
    actorRole: req.auth.role,
    action: "UPDATE_BENEFICIARY_DISTRIBUTION",
    resource: "Beneficiary",
    resourceId: existing.id,
    detail: `${existing.distribution} -> ${nextDist}`,
    ipAddress: req.ip,
  });

  const updated = db.prepare("SELECT b.*, f.name AS farmer_name FROM beneficiaries b JOIN farmers f ON f.id = b.farmer_id WHERE b.id = ?").get(existing.id);
  res.json({ beneficiary: mapBeneficiary(updated) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/vouchers/redeem", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "voucher-redeem", 20, 60 * 60 * 1000)) return;
    const code = requiredText(req.body?.code, "Voucher code", 40);
    const voucher = redeemVoucher(code, req.auth.email || req.auth.user_id);
    if (!voucher) return res.status(404).json({ error: "Voucher is invalid, expired, or has already been redeemed." });

    await notifyFarmer({
      farmerId: voucher.farmer_id,
      eventType: "voucher_redeemed",
      referenceId: voucher.application_reference,
      subject: "Voucher redemption successful",
      body: `Your subsidy voucher for application ${voucher.application_reference} has been redeemed successfully.`,
      idempotencyKey: `voucher_redeemed:${voucher.id}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
    pushFarmerNotification(voucher.farmer_id, "success", "Voucher redeemed", `Your subsidy voucher for application ${voucher.application_reference} has been redeemed.`);
    recordAudit({
      actor: req.auth.email,
      actorRole: req.auth.role,
      action: "REDEEM_SUBSIDY_VOUCHER",
      resource: "SubsidyVoucher",
      resourceId: voucher.id,
      detail: `Redeemed voucher for ${voucher.application_reference}`,
      ipAddress: req.ip,
    });
    res.json({ ok: true, redeemedAt: new Date().toISOString() });
  } catch (error) {
    next(error);
  }
});

app.post("/api/notifications/providers/twilio/status", express.urlencoded({ extended: false }), (req, res) => {
  if (!validateTwilioSignature(req)) return res.status(403).send("Invalid provider signature.");
  const messageSid = typeof req.body?.MessageSid === "string" ? req.body.MessageSid : "";
  const status = typeof req.body?.MessageStatus === "string" ? req.body.MessageStatus : "";
  const errorCode = typeof req.body?.ErrorCode === "string" ? req.body.ErrorCode : null;
  if (!messageSid || !["queued", "sending", "sent", "delivered", "undelivered", "failed"].includes(status)) {
    return res.status(400).send("Invalid provider status.");
  }
  updateTwilioDelivery(messageSid, status, errorCode);
  res.sendStatus(204);
});

app.get("/api/admin/distribution-batches", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM distribution_batches ORDER BY rowid DESC").all();
  res.json({ batches: rows.map(mapBatch) });
});

app.post("/api/admin/distribution-batches", requestUser, requireRole("admin", "staff"), (req, res) => {
  const name = requiredText(req.body?.name, "Batch name", 140);
  const programme = requiredText(req.body?.programme, "Programme", 140);
  const location = requiredText(req.body?.location, "Location", 120);
  const beneficiariesCount = Number(req.body?.beneficiaries);
  if (!Number.isInteger(beneficiariesCount) || beneficiariesCount < 1) {
    return res.status(400).json({ error: "Beneficiaries count must be a positive whole number." });
  }
  const year = new Date().getFullYear();
  const count = db.prepare("SELECT COUNT(*) AS count FROM distribution_batches").get().count;
  const id = `DST-${year}-${String(count + 1).padStart(3, "0")}`;
  const now = new Date().toISOString();
  const date = formatShortDate();
  const evidenceHash = computeEvidenceHash({ id, name, programme, location, beneficiaries: beneficiariesCount, status: "Planned" });

  db.prepare(`
    INSERT INTO distribution_batches (id, name, programme, location, beneficiaries, status, date, officer, evidence_hash, created_at)
    VALUES (?, ?, ?, ?, ?, 'Planned', ?, ?, ?, ?)
  `).run(id, name, programme, location, beneficiariesCount, date, req.auth.email, evidenceHash, now);

  recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_DISTRIBUTION_BATCH", resource: "DistributionBatch", resourceId: id, detail: `${name} · ${location} (${beneficiariesCount})`, ipAddress: req.ip });
  res.status(201).json({ batch: mapBatch(db.prepare("SELECT * FROM distribution_batches WHERE id = ?").get(id)) });
});

app.patch("/api/admin/distribution-batches/:id", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
    const allowed = ["Planned", "In progress", "Completed", "Cancelled"];
    const existing = db.prepare("SELECT * FROM distribution_batches WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Distribution batch not found." });
    const nextStatus = req.body?.status ?? existing.status;
    if (!allowed.includes(nextStatus)) return res.status(400).json({ error: "Invalid distribution batch status." });

    const evidenceHash = computeEvidenceHash({
      id: existing.id,
      name: existing.name,
      programme: existing.programme,
      location: existing.location,
      beneficiaries: existing.beneficiaries,
      status: nextStatus,
    });

    db.prepare("UPDATE distribution_batches SET status = ?, evidence_hash = ? WHERE id = ?").run(nextStatus, evidenceHash, existing.id);
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_DISTRIBUTION_BATCH", resource: "DistributionBatch", resourceId: existing.id, detail: `${existing.status} -> ${nextStatus}`, ipAddress: req.ip });
    if (nextStatus === "Completed") {
      await anchorBusinessRecord({ referenceType: "DistributionBatch", referenceId: existing.id, actor: req.auth.email, actorRole: req.auth.role }).catch(() => {});
      if (existing.status !== "Completed") {
        const farmerIds = db.prepare(`
          SELECT DISTINCT f.id
          FROM beneficiaries b JOIN farmers f ON f.id = b.farmer_id
          WHERE b.programme = ? AND f.community = ? AND b.distribution != 'Received'
        `).all(existing.programme, existing.location);
        for (const { id: farmerId } of farmerIds) {
          await notifyFarmer({
            farmerId,
            eventType: "distribution_completed",
            referenceId: existing.id,
            subject: "Subsidy distribution completed",
            body: `The ${existing.programme} distribution batch for ${existing.location} is complete. Follow your ASMS portal for your individual benefit status.`,
            idempotencyKey: `distribution_batch_completed:${existing.id}:${farmerId}`,
          })
          .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
        }
      }
    }
    res.json({ batch: mapBatch(db.prepare("SELECT * FROM distribution_batches WHERE id = ?").get(existing.id)) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/budgets", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM budgets ORDER BY rowid DESC").all();
  res.json({ budgets: rows.map(mapBudget) });
});

app.post("/api/admin/budgets", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const programme = requiredText(req.body?.programme, "Programme", 140);
    const authorizedAmount = Number(req.body?.authorizedAmount);
    if (!Number.isFinite(authorizedAmount) || authorizedAmount <= 0) {
      return res.status(400).json({ error: "Authorized amount must be greater than zero." });
    }
    const proposedAllocation = Number(req.body?.proposedAllocation || 0);
    const approvedAllocation = Number(req.body?.approvedAllocation || 0);
    if (!Number.isFinite(proposedAllocation) || proposedAllocation < 0 || !Number.isFinite(approvedAllocation) || approvedAllocation < 0) {
      return res.status(400).json({ error: "Allocation amounts must be zero or greater." });
    }
    if (approvedAllocation > authorizedAmount) {
      return res.status(400).json({ error: "Approved allocation cannot exceed authorized amount." });
    }
    const allowedStatuses = ["Draft", "Proposed", "Approved", "Active", "Closed"];
    const status = allowedStatuses.includes(req.body?.status) ? req.body.status : "Draft";

    const year = new Date().getFullYear();
    const count = db.prepare("SELECT COUNT(*) AS count FROM budgets").get().count;
    const id = `BDG-${year}-${String(count + 1).padStart(3, "0")}`;
    const createdAt = formatShortDate();
    const remaining = authorizedAmount;

    db.prepare(`
      INSERT INTO budgets (id, programme, authorized_amount, proposed_allocation, approved_allocation, committed, disbursed, remaining, status, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
    `).run(id, programme, authorizedAmount, proposedAllocation, approvedAllocation, remaining, status, createdAt);

    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_BUDGET", resource: "Budget", resourceId: id, detail: `${programme} · ₦${authorizedAmount.toLocaleString()}`, ipAddress: req.ip });
    if (["Approved", "Active"].includes(status)) {
      await anchorBusinessRecord({ referenceType: "Allocation", referenceId: id, actor: req.auth.email, actorRole: req.auth.role }).catch(() => {});
    }
    res.status(201).json({ budget: mapBudget(db.prepare("SELECT * FROM budgets WHERE id = ?").get(id)) });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/budgets/:id", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const existing = db.prepare("SELECT * FROM budgets WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Budget record not found." });

    const allowedStatuses = ["Draft", "Proposed", "Approved", "Active", "Closed"];
    const nextStatus = req.body?.status ?? existing.status;
    if (!allowedStatuses.includes(nextStatus)) return res.status(400).json({ error: "Invalid budget status." });

    const nextProposed = req.body?.proposedAllocation !== undefined ? Number(req.body.proposedAllocation) : existing.proposed_allocation;
    const nextApproved = req.body?.approvedAllocation !== undefined ? Number(req.body.approvedAllocation) : existing.approved_allocation;
    const nextCommitted = req.body?.committed !== undefined ? Number(req.body.committed) : existing.committed;
    const nextDisbursed = req.body?.disbursed !== undefined ? Number(req.body.disbursed) : existing.disbursed;

    for (const val of [nextProposed, nextApproved, nextCommitted, nextDisbursed]) {
      if (!Number.isFinite(val) || val < 0) return res.status(400).json({ error: "Budget amounts must be non-negative numbers." });
    }
    if (nextApproved > existing.authorized_amount) {
      return res.status(400).json({ error: "Approved allocation cannot exceed authorized budget." });
    }
    if (nextDisbursed > existing.authorized_amount) {
      return res.status(400).json({ error: "Disbursed amount cannot exceed authorized budget." });
    }
    const nextRemaining = Math.max(0, existing.authorized_amount - nextDisbursed);

    db.prepare(`
      UPDATE budgets SET proposed_allocation = ?, approved_allocation = ?, committed = ?, disbursed = ?, remaining = ?, status = ?
      WHERE id = ?
    `).run(nextProposed, nextApproved, nextCommitted, nextDisbursed, nextRemaining, nextStatus, existing.id);

    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_BUDGET", resource: "Budget", resourceId: existing.id, detail: `${existing.programme} · ${nextStatus} · Disbursed ₦${nextDisbursed.toLocaleString()}`, ipAddress: req.ip });
    if (["Approved", "Active"].includes(nextStatus)) {
      await anchorBusinessRecord({ referenceType: "Allocation", referenceId: existing.id, actor: req.auth.email, actorRole: req.auth.role }).catch(() => {});
    }
    res.json({ budget: mapBudget(db.prepare("SELECT * FROM budgets WHERE id = ?").get(existing.id)) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/complaints", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM complaints ORDER BY rowid DESC").all();
  res.json({ complaints: rows.map(mapComplaint) });
});

app.post("/api/admin/complaints", requestUser, requireRole("admin", "staff"), (req, res) => {
  const subject = requiredText(req.body?.subject, "Subject", 160);
  const allowedCategories = ["Application decision", "Distribution", "Officer conduct", "Programme rules", "Fraud", "Other"];
  const category = allowedCategories.includes(req.body?.category) ? req.body.category : "Other";
  const allowedPriorities = ["Low", "Medium", "High", "Critical"];
  const priority = allowedPriorities.includes(req.body?.priority) ? req.body.priority : "Medium";
  const complainant = optionalText(req.body?.complainant, 120) || "Anonymous";
  const description = optionalText(req.body?.description, 800);
  const rawFarmerId = optionalText(req.body?.farmerId, 64);
  let farmerId = null;
  if (rawFarmerId) {
    const matchedFarmer = getFarmer(rawFarmerId);
    if (!matchedFarmer) return res.status(404).json({ error: "Referenced farmer record was not found." });
    farmerId = matchedFarmer.id;
  }

  const year = new Date().getFullYear();
  const count = db.prepare("SELECT COUNT(*) AS count FROM complaints").get().count;
  const id = `CMP-${randomUUID().slice(0, 8).toUpperCase()}`;
  const reference = `CMP-${year}-${String(count + 1).padStart(4, "0")}`;
  const submitted = formatShortDate();

  db.prepare(`
    INSERT INTO complaints (id, reference, farmer_id, complainant, subject, description, category, priority, status, submitted, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?)
  `).run(id, reference, farmerId, complainant, subject, description, category, priority, submitted, new Date().toISOString());

  recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_COMPLAINT", resource: "Complaint", resourceId: reference, detail: `${category} (${priority}) · ${subject}`, ipAddress: req.ip });
  res.status(201).json({ complaint: mapComplaint(db.prepare("SELECT * FROM complaints WHERE id = ?").get(id)) });
});

app.patch("/api/admin/complaints/:id", requestUser, requireRole("admin", "staff"), (req, res) => {
  const allowedStatuses = ["Open", "Assigned", "Under Investigation", "Resolved", "Escalated", "Closed"];
  const existing = db.prepare("SELECT * FROM complaints WHERE id = ?").get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Complaint not found." });

  const nextStatus = req.body?.status ?? existing.status;
  if (!allowedStatuses.includes(nextStatus)) return res.status(400).json({ error: "Invalid complaint status." });

  const nextAssignedTo = req.body?.assignedTo !== undefined ? optionalText(req.body.assignedTo, 120) : existing.assigned_to;
  const nextResolution = req.body?.resolution !== undefined ? optionalText(req.body.resolution, 500) : existing.resolution;

  db.prepare("UPDATE complaints SET status = ?, assigned_to = ?, resolution = ? WHERE id = ?")
    .run(nextStatus, nextAssignedTo, nextResolution, existing.id);

  if (existing.farmer_id) {
    pushFarmerNotification(
      existing.farmer_id,
      nextStatus === "Resolved" || nextStatus === "Closed" ? "success" : nextStatus === "Escalated" ? "warning" : "info",
      `Complaint ${existing.reference}: ${nextStatus}`,
      `Your complaint "${existing.subject}" is now ${nextStatus}.${nextResolution ? ` Resolution: ${nextResolution}` : ""}`,
    );
  }

  recordAudit({
    actor: req.auth.email,
    actorRole: req.auth.role,
    action: nextStatus === "Escalated" ? "ESCALATE_COMPLAINT" : nextStatus === "Resolved" ? "RESOLVE_COMPLAINT" : "UPDATE_COMPLAINT",
    resource: "Complaint",
    resourceId: existing.reference,
    detail: `${existing.status} -> ${nextStatus}${nextResolution ? ` · ${nextResolution}` : ""}`,
    ipAddress: req.ip,
  });

  res.json({ complaint: mapComplaint(db.prepare("SELECT * FROM complaints WHERE id = ?").get(existing.id)) });
});

app.get("/api/admin/notifications", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM staff_notifications ORDER BY created_at DESC LIMIT 50").all();
  res.json({
    notifications: rows.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      read: Boolean(n.read),
      createdAt: formatDateTime(n.created_at),
      ...(n.link ? { link: n.link } : {}),
    })),
  });
});

app.patch("/api/admin/notifications/read-all", requestUser, requireRole("admin", "staff"), (_req, res) => {
  db.prepare("UPDATE staff_notifications SET read = 1 WHERE read = 0").run();
  res.json({ ok: true });
});

app.patch("/api/admin/notifications/:id/read", requestUser, requireRole("admin", "staff"), (req, res) => {
  const existing = db.prepare("SELECT * FROM staff_notifications WHERE id = ?").get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Notification not found." });
  db.prepare("UPDATE staff_notifications SET read = 1 WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.get("/api/admin/notification-deliveries", requestUser, requireRole("admin"), (_req, res) => {
  const deliveries = listNotificationDeliveries(null, 200);
  const audit = db.prepare(`
    SELECT a.id, a.action, a.actor, a.detail, a.created_at, n.subject, f.name AS farmer_name, d.channel
    FROM notification_audit a
    JOIN notification_events n ON n.id = a.notification_id
    JOIN farmers f ON f.id = n.farmer_id
    LEFT JOIN notification_deliveries d ON d.id = a.delivery_id
    ORDER BY a.created_at DESC LIMIT 200
  `).all();
  res.json({
    metrics: getNotificationMetrics(),
    deliveries: deliveries.map((item) => ({
      id: item.id,
      farmer: item.farmer_name,
      farmerId: item.farmer_code,
      channel: item.channel,
      destination: item.destination,
      status: item.status,
      subject: item.subject,
      eventType: item.event_type,
      createdAt: formatDateTime(item.created_at),
      attempts: item.attempts,
      ...(item.last_error ? { error: item.last_error } : {}),
    })),
    audit: audit.map((item) => ({
      id: item.id,
      action: item.action,
      actor: item.actor,
      farmer: item.farmer_name,
      channel: item.channel || "assisted",
      subject: item.subject,
      ...(item.detail ? { detail: item.detail } : {}),
      createdAt: formatDateTime(item.created_at),
    })),
  });
});

app.post("/api/admin/notification-deliveries/:id/retry", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "notification-retry", 20, 60 * 60 * 1000)) return;
    const result = await retryNotificationDelivery(req.params.id, req.auth.email || req.auth.user_id);
    if (result.error === "not_found") return res.status(404).json({ error: "Notification delivery was not found." });
    if (result.error === "not_failed") return res.status(409).json({ error: "Only failed deliveries can be retried." });
    if (result.error === "voucher_unavailable") return res.status(409).json({ error: "This voucher has expired or was already redeemed; its notification cannot be retried." });
    recordAudit({
      actor: req.auth.email,
      actorRole: req.auth.role,
      action: "RETRY_NOTIFICATION_DELIVERY",
      resource: "NotificationDelivery",
      resourceId: req.params.id,
      detail: "Administrator retried a failed notification delivery",
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/audit", requestUser, requireRole("admin"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 200").all();
  res.json({
    entries: rows.map((row) => ({
      id: row.id,
      actor: row.actor,
      actorRole: row.actor_role,
      action: row.action,
      resource: row.resource,
      ...(row.resource_id ? { resourceId: row.resource_id } : {}),
      ...(row.detail ? { detail: row.detail } : {}),
      ...(row.ip_address ? { ipAddress: row.ip_address } : {}),
      timestamp: formatDateTime(row.timestamp),
    })),
  });
});

app.get("/api/admin/summary", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const totalFarmers = db.prepare("SELECT COUNT(*) as count FROM farmers").get().count;
  const verifiedFarmers = db.prepare("SELECT COUNT(*) as count FROM farmers WHERE verification = 'Verified'").get().count;
  const totalApplications = db.prepare("SELECT COUNT(*) as count FROM applications").get().count;
  const pendingApplications = db.prepare("SELECT COUNT(*) as count FROM applications WHERE stage IN ('Submitted','Under Review','Recommended','Officer review','Awaiting decision')").get().count;
  const approvedApplications = db.prepare("SELECT COUNT(*) as count FROM applications WHERE stage = 'Approved'").get().count;
  const activeProgrammes = db.prepare("SELECT COUNT(*) as count FROM programmes WHERE status IN ('Active','Closing soon','Published')").get().count;
  res.json({ totalFarmers, verifiedFarmers, totalApplications, pendingApplications, approvedApplications, activeProgrammes });
});

const allowedUploadMimeTypes = new Map([
  ["application/pdf", ".pdf"],
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"],
  ["text/plain", ".txt"],
  ["text/csv", ".csv"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
]);

app.get("/api/admin/uploads", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM uploads ORDER BY created_at DESC").all();
  res.json({ uploads: rows.map(mapUpload) });
});

app.post("/api/admin/uploads", requestUser, requireRole("admin", "staff"), (req, res) => {
  const title = requiredText(req.body?.title, "Title", 160);
  const allowedCategories = ["Announcement", "Programme guide", "Distribution schedule", "Eligibility circular", "Form / Template", "Other"];
  const category = allowedCategories.includes(req.body?.category) ? req.body.category : "Announcement";
  const programme = optionalText(req.body?.programme, 140);
  const description = optionalText(req.body?.description, 1000);
  const visibleToFarmers = req.body?.visibleToFarmers === false ? 0 : 1;

  const id = `UPL-${randomUUID().slice(0, 8).toUpperCase()}`;
  let fileName = null;
  let storedName = null;
  let mimeType = null;
  let sizeBytes = null;
  let sha256Hash = null;

  if (req.body?.file) {
    const rawName = requiredText(req.body.file.name, "File name", 180);
    const rawMime = String(req.body.file.mimeType || "").trim().toLowerCase();
    const lowerName = rawName.toLowerCase();
    const normalizedMime = rawMime === "application/vnd.ms-excel" && lowerName.endsWith(".csv")
      ? "text/csv"
      : rawMime;
    const ext = allowedUploadMimeTypes.get(normalizedMime);
    if (!ext) {
      return res.status(400).json({ error: "Unsupported file format. Upload PDF, PNG, JPG, WEBP, TXT, CSV, or DOCX." });
    }
    const base64 = String(req.body.file.dataBase64 || "");
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: "File size must be between 1 byte and 5 MB." });
    }
    fileName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, "_");
    storedName = `${id}${ext}`;
    mimeType = normalizedMime;
    sizeBytes = buffer.length;
    sha256Hash = createHash("sha256").update(buffer).digest("hex");
    fs.writeFileSync(path.join(uploadDirectory, storedName), buffer, { mode: 0o600 });
  } else if (!description) {
    return res.status(400).json({ error: "Provide a notice description or attach a file." });
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO uploads (id, title, category, programme, description, file_name, stored_name, mime_type, size_bytes, sha256_hash, visible_to_farmers, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, title, category, programme, description, fileName, storedName, mimeType, sizeBytes, sha256Hash, visibleToFarmers, req.auth.email, now);

  if (visibleToFarmers) {
    const farmerRows = db.prepare("SELECT id FROM farmers").all();
    const summary = `${title}${programme ? ` (${programme})` : ""}${fileName ? ` · Attachment: ${fileName}` : ""}`;
    for (const f of farmerRows) {
      pushFarmerNotification(f.id, "info", `New ${category}`, summary);
    }
  }

  recordAudit({
    actor: req.auth.email,
    actorRole: req.auth.role,
    action: "CREATE_UPLOAD",
    resource: "Upload",
    resourceId: id,
    detail: `${category} · ${title}${fileName ? ` (${fileName})` : ""}`,
    ipAddress: req.ip,
  });

  res.status(201).json({ upload: mapUpload(db.prepare("SELECT * FROM uploads WHERE id = ?").get(id)) });
});

app.patch("/api/admin/uploads/:id", requestUser, requireRole("admin", "staff"), (req, res) => {
  const existing = db.prepare("SELECT * FROM uploads WHERE id = ?").get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Upload not found." });
  const nextVisible = req.body?.visibleToFarmers !== undefined ? (req.body.visibleToFarmers ? 1 : 0) : existing.visible_to_farmers;
  const nextTitle = req.body?.title ? requiredText(req.body.title, "Title", 160) : existing.title;
  const nextDesc = req.body?.description !== undefined ? optionalText(req.body.description, 1000) : existing.description;

  db.prepare("UPDATE uploads SET visible_to_farmers = ?, title = ?, description = ? WHERE id = ?")
    .run(nextVisible, nextTitle, nextDesc, existing.id);
  recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_UPLOAD", resource: "Upload", resourceId: existing.id, detail: `Visible to farmers: ${Boolean(nextVisible)}`, ipAddress: req.ip });
  res.json({ upload: mapUpload(db.prepare("SELECT * FROM uploads WHERE id = ?").get(existing.id)) });
});

app.delete("/api/admin/uploads/:id", requestUser, requireRole("admin"), (req, res) => {
  const existing = db.prepare("SELECT * FROM uploads WHERE id = ?").get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Upload not found." });
  if (existing.stored_name) {
    const target = path.resolve(uploadDirectory, path.basename(existing.stored_name));
    if (target.startsWith(`${uploadDirectory}${path.sep}`) && fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
  db.prepare("DELETE FROM uploads WHERE id = ?").run(existing.id);
  recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "DELETE_UPLOAD", resource: "Upload", resourceId: existing.id, detail: existing.title, ipAddress: req.ip });
  res.json({ ok: true });
});

app.get("/api/uploads/:id/download", requestUser, requireRole("admin", "staff", "farmer"), (req, res) => {
  const existing = db.prepare("SELECT * FROM uploads WHERE id = ?").get(req.params.id);
  if (!existing || !existing.stored_name) return res.status(404).json({ error: "Attached file was not found." });
  if (req.auth.role === "farmer" && !existing.visible_to_farmers) {
    return res.status(403).json({ error: "This file is not published for farmer access." });
  }
  const filePath = path.resolve(uploadDirectory, path.basename(existing.stored_name));
  if (!filePath.startsWith(`${uploadDirectory}${path.sep}`) || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: "File is missing from storage." });
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", existing.mime_type || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${existing.file_name || existing.stored_name}"`);
  res.sendFile(filePath);
});

app.get("/api/admin/blockchain", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json(getBlockchainOverview());
});

app.post("/api/admin/blockchain/anchor", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const allowedTypes = ["Programme", "Allocation", "Beneficiary", "DistributionBatch"];
    const referenceType = req.body?.referenceType;
    const referenceId = requiredText(req.body?.referenceId, "Reference ID", 160);
    if (!allowedTypes.includes(referenceType)) {
      return res.status(400).json({ error: "Unsupported blockchain record type." });
    }
    const anchor = await anchorBusinessRecord({
      referenceType,
      referenceId,
      actor: req.auth.email,
      actorRole: req.auth.role,
    });
    res.status(201).json({ anchor });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/blockchain/verify", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
  try {
    const allowedTypes = ["Programme", "Allocation", "Beneficiary", "DistributionBatch"];
    const referenceType = req.body?.referenceType;
    const referenceId = requiredText(req.body?.referenceId, "Reference ID", 160);
    if (!allowedTypes.includes(referenceType)) {
      return res.status(400).json({ error: "Unsupported blockchain record type." });
    }
    const verification = await verifyRecordIntegrity({
      referenceType,
      referenceId,
      actor: req.auth.email,
    });
    res.json({ verification });
  } catch (error) {
    next(error);
  }
});

app.get("/api/farmer/dashboard", requestUser, requireRole("farmer"), (req, res) => {
  const farmer = getFarmer(req.auth.farmer_id);
  if (!farmer) return res.status(404).json({ error: "Farmer profile was not found." });

  const appRows = db.prepare(`
    SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted,
           a.decision_reason, a.reviewed_by, a.requested_item, a.requested_quantity
    FROM applications a JOIN farmers f ON f.id = a.farmer_id
    WHERE a.farmer_id = ?
    ORDER BY a.rowid DESC
  `).all(req.auth.farmer_id);
  const applications = appRows.map(mapApplication);

  const beneficiaries = db.prepare(`
    SELECT b.*, f.name AS farmer_name
    FROM beneficiaries b JOIN farmers f ON f.id = b.farmer_id
    WHERE b.farmer_id = ?
    ORDER BY b.rowid DESC
  `).all(req.auth.farmer_id).map(mapBeneficiary);

  const complaints = db.prepare(`
    SELECT * FROM complaints
    WHERE farmer_id = ?
    ORDER BY rowid DESC
  `).all(req.auth.farmer_id).map(mapComplaint);

  const notifications = db.prepare(`
    SELECT * FROM farmer_notifications
    WHERE farmer_id = ?
    ORDER BY created_at DESC LIMIT 30
  `).all(req.auth.farmer_id).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    message: n.message,
    read: Boolean(n.read),
    createdAt: formatDateTime(n.created_at),
  }));

  const uploads = db.prepare(`
    SELECT * FROM uploads
    WHERE visible_to_farmers = 1
    ORDER BY created_at DESC LIMIT 50
  `).all().map(mapUpload);

  const programmes = listProgrammes();

  res.json({
    farmer: { ...farmer, email: req.auth.email },
    applications,
    programmes,
    beneficiaries,
    complaints,
    notifications,
    uploads,
  });
});

app.put("/api/farmer/profile", requestUser, requireRole("farmer"), (req, res) => {
  const profile = normalizeFarmerInput({ ...req.body, phone: req.body?.phone ?? "" });
  const email = optionalEmail(req.body?.email);
  const currentUser = db.prepare("SELECT id FROM users WHERE id = ?").get(req.auth.user_id);
  const duplicateEmail = db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id != ?").get(email, currentUser.id);
  if (duplicateEmail) return res.status(409).json({ error: "That email address belongs to another account." });
  const duplicatePhone = db.prepare("SELECT 1 FROM users WHERE phone_normalized = ? AND id != ?").get(profile.phoneNormalized, currentUser.id);
  if (duplicatePhone) return res.status(409).json({ error: "That phone number belongs to another account." });
  const duplicateName = db.prepare("SELECT 1 FROM farmers WHERE name = ? COLLATE NOCASE AND id != ?").get(profile.name, req.auth.farmer_id);
  if (duplicateName) return res.status(409).json({ error: "A farmer with that name already exists. Ask an administrator to review possible duplicates." });
  const update = db.transaction(() => {
    db.prepare("UPDATE users SET email = ?, phone = ?, phone_normalized = ? WHERE id = ?").run(email, profile.phone, profile.phoneNormalized, currentUser.id);
    db.prepare(`
      UPDATE farmers SET name = ?, phone = ?, phone_normalized = ?, community = ?, farm_location = ?, farm_size = ?, farming_type = ?, crops_json = ?
      WHERE id = ?
    `).run(profile.name, profile.phone, profile.phoneNormalized, profile.community, profile.farmLocation, profile.farmSize, profile.farmingType, JSON.stringify(profile.crops), req.auth.farmer_id);
  });
  update();
  recordAudit({ actor: email, actorRole: "farmer", action: "UPDATE_FARMER_PROFILE", resource: "Farmer", resourceId: req.auth.farmer_id, detail: `${profile.name} (${profile.community})`, ipAddress: req.ip });
  res.json({ farmer: { ...getFarmer(req.auth.farmer_id), email } });
});

app.patch("/api/farmer/notifications/read-all", requestUser, requireRole("farmer"), (req, res) => {
  db.prepare("UPDATE farmer_notifications SET read = 1 WHERE farmer_id = ? AND read = 0").run(req.auth.farmer_id);
  res.json({ ok: true });
});

app.get("/api/farmer/notification-history", requestUser, requireRole("farmer"), (req, res) => {
  const deliveries = listNotificationDeliveries(req.auth.farmer_id, 100);
  res.json({
    history: deliveries.map((item) => ({
      id: item.id,
      type: item.event_type,
      channel: item.channel,
      status: item.status,
      subject: item.subject,
      createdAt: formatDateTime(item.created_at),
    })),
  });
});

app.patch("/api/farmer/notifications/:id/read", requestUser, requireRole("farmer"), (req, res) => {
  db.prepare("UPDATE farmer_notifications SET read = 1 WHERE id = ? AND farmer_id = ?").run(req.params.id, req.auth.farmer_id);
  res.json({ ok: true });
});

app.post("/api/farmer/applications", requestUser, requireRole("farmer"), (req, res) => {
  const programme = db.prepare("SELECT * FROM programmes WHERE name = ? AND status IN ('Active','Closing soon','Published')").get(req.body?.programme ?? "");
  if (!programme) return res.status(400).json({ error: "Choose an open programme." });

  const duplicate = db.prepare("SELECT 1 FROM applications WHERE farmer_id = ? AND programme = ? AND stage NOT IN ('Returned','Returned for Correction','Withdrawn')").get(req.auth.farmer_id, programme.name);
  if (duplicate) return res.status(409).json({ error: "You already have an active application for this programme." });

  if (programme.beneficiary_limit) {
    const approvedCount = db.prepare("SELECT COUNT(*) AS count FROM applications WHERE programme = ? AND stage = 'Approved'").get(programme.name).count;
    if (approvedCount >= programme.beneficiary_limit) {
      return res.status(409).json({ error: "This programme has reached its approved beneficiary capacity." });
    }
  }

  const reference = nextApplicationReference();
  const submitted = formatShortDate();
  const requestedItem = optionalText(req.body?.requestedItem, 120);
  const requestedQuantity = optionalText(req.body?.requestedQuantity, 60);
  const notes = optionalText(req.body?.notes, 400);

  db.prepare(`
    INSERT INTO applications (reference, farmer_id, programme, stage, submitted, requested_item, requested_quantity, notes)
    VALUES (?, ?, ?, 'Submitted', ?, ?, ?, ?)
  `).run(reference, req.auth.farmer_id, programme.name, submitted, requestedItem, requestedQuantity, notes);

  const farmerName = getFarmer(req.auth.farmer_id)?.name ?? "Farmer";
  pushFarmerNotification(req.auth.farmer_id, "info", "Application received", `Your application ${reference} for ${programme.name} has been submitted for review.`);
  pushStaffNotification("action", "New subsidy application", `${farmerName} (${req.auth.farmer_id}) applied for ${programme.name} (${reference}).`, "Applications");
  recordAudit({ actor: req.auth.email || req.auth.farmer_id, actorRole: "farmer", action: "SUBMIT_APPLICATION", resource: "Application", resourceId: reference, detail: programme.name, ipAddress: req.ip });

  res.status(201).json({
    application: {
      reference,
      farmer: farmerName,
      farmerId: req.auth.farmer_id,
      programme: programme.name,
      stage: "Submitted",
      submitted,
      ...(requestedItem ? { requestedItem } : {}),
      ...(requestedQuantity ? { requestedQuantity } : {}),
    },
  });
});

app.post("/api/farmer/applications/:reference/withdraw", requestUser, requireRole("farmer"), (req, res) => {
  const existing = db.prepare("SELECT * FROM applications WHERE reference = ? AND farmer_id = ?").get(req.params.reference, req.auth.farmer_id);
  if (!existing) return res.status(404).json({ error: "Application was not found." });
  if (!["Submitted", "Under Review", "Returned for Correction", "Returned"].includes(existing.stage)) {
    return res.status(409).json({ error: `Applications in stage "${existing.stage}" cannot be withdrawn.` });
  }
  db.prepare("UPDATE applications SET stage = 'Withdrawn' WHERE reference = ?").run(existing.reference);
  pushStaffNotification("info", "Application withdrawn", `Farmer ${req.auth.farmer_id} withdrew application ${existing.reference} (${existing.programme}).`, "Applications");
  recordAudit({ actor: req.auth.email || req.auth.farmer_id, actorRole: "farmer", action: "WITHDRAW_APPLICATION", resource: "Application", resourceId: existing.reference, detail: existing.programme, ipAddress: req.ip });
  res.json({ application: mapApplication(db.prepare("SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted, a.decision_reason FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.reference = ?").get(existing.reference)) });
});

app.post("/api/farmer/beneficiaries/:id/confirm", requestUser, requireRole("farmer"), (req, res) => {
  const existing = db.prepare("SELECT b.*, f.name AS farmer_name FROM beneficiaries b JOIN farmers f ON f.id = b.farmer_id WHERE b.id = ? AND b.farmer_id = ?").get(req.params.id, req.auth.farmer_id);
  if (!existing) return res.status(404).json({ error: "Beneficiary record was not found." });

  const outcome = req.body?.outcome;
  if (!["Received", "Disputed"].includes(outcome)) {
    return res.status(400).json({ error: "Choose either Received or Disputed." });
  }
  const note = optionalText(req.body?.note, 400);
  if (outcome === "Disputed" && !note) {
    return res.status(400).json({ error: "Describe the issue when disputing a distribution record." });
  }

  db.prepare(`
    UPDATE beneficiaries
    SET distribution = ?, farmer_confirmed = ?, farmer_note = ?, updated_at = ?
    WHERE id = ?
  `).run(outcome, outcome === "Received" ? 1 : 0, note, new Date().toISOString(), existing.id);

  pushStaffNotification(
    outcome === "Disputed" ? "warning" : "success",
    outcome === "Disputed" ? "Distribution disputed by farmer" : "Distribution confirmed by farmer",
    `${existing.farmer_name} (${existing.farmer_id}) marked ${existing.id} (${existing.programme}) as ${outcome}.${note ? ` Note: ${note}` : ""}`,
    "Beneficiaries",
  );
  recordAudit({
    actor: req.auth.email || req.auth.farmer_id,
    actorRole: "farmer",
    action: outcome === "Disputed" ? "DISPUTE_DISTRIBUTION" : "CONFIRM_DISTRIBUTION",
    resource: "Beneficiary",
    resourceId: existing.id,
    detail: `${outcome}${note ? ` · ${note}` : ""}`,
    ipAddress: req.ip,
  });

  const updated = db.prepare("SELECT b.*, f.name AS farmer_name FROM beneficiaries b JOIN farmers f ON f.id = b.farmer_id WHERE b.id = ?").get(existing.id);
  res.json({ beneficiary: mapBeneficiary(updated) });
});

app.post("/api/farmer/complaints", requestUser, requireRole("farmer"), (req, res) => {
  const subject = requiredText(req.body?.subject, "Subject", 160);
  const allowedCategories = ["Application decision", "Distribution", "Officer conduct", "Programme rules", "Fraud", "Other"];
  const category = allowedCategories.includes(req.body?.category) ? req.body.category : "Other";
  const allowedPriorities = ["Low", "Medium", "High", "Critical"];
  const priority = allowedPriorities.includes(req.body?.priority) ? req.body.priority : "Medium";
  const description = optionalText(req.body?.description, 800);

  const farmer = getFarmer(req.auth.farmer_id);
  const complainant = farmer ? `${farmer.name} (${farmer.id})` : req.auth.farmer_id;
  const year = new Date().getFullYear();
  const count = db.prepare("SELECT COUNT(*) AS count FROM complaints").get().count;
  const id = `CMP-${randomUUID().slice(0, 8).toUpperCase()}`;
  const reference = `CMP-${year}-${String(count + 1).padStart(4, "0")}`;
  const submitted = formatShortDate();

  db.prepare(`
    INSERT INTO complaints (id, reference, farmer_id, complainant, subject, description, category, priority, status, submitted, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?)
  `).run(id, reference, req.auth.farmer_id, complainant, subject, description, category, priority, submitted, new Date().toISOString());

  pushFarmerNotification(req.auth.farmer_id, "info", "Complaint submitted", `Your complaint ${reference} ("${subject}") has been logged for review.`);
  pushStaffNotification(priority === "Critical" || priority === "High" ? "warning" : "action", `New farmer complaint (${priority})`, `${complainant} submitted ${reference}: ${subject}`, "Complaints");
  recordAudit({ actor: req.auth.email || req.auth.farmer_id, actorRole: "farmer", action: "SUBMIT_COMPLAINT", resource: "Complaint", resourceId: reference, detail: `${category} (${priority}) · ${subject}`, ipAddress: req.ip });

  res.status(201).json({ complaint: mapComplaint(db.prepare("SELECT * FROM complaints WHERE id = ?").get(id)) });
});

app.use("/api", (error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error?.type === "entity.too.large") return res.status(413).json({ error: "Request body is too large." });
  if (error?.status) return res.status(error.status).json({ error: error.message });
  if (error?.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "A matching record already exists." });
  console.error("ASMS API request failed.", error);
  res.status(500).json({ error: "The request could not be completed." });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API route not found." });
});

app.get("/favicon.ico", (_req, res) => res.status(204).end());

async function notifyExpiringVouchers() {
  const start = new Date().toISOString();
  const end = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const expiring = db.prepare(`
    SELECT id, farmer_id, application_reference, expires_at
    FROM subsidy_vouchers
    WHERE redeemed_at IS NULL AND expires_at > ? AND expires_at <= ?
  `).all(start, end);
  for (const voucher of expiring) {
    await notifyFarmer({
      farmerId: voucher.farmer_id,
      eventType: "voucher_expiring",
      referenceId: voucher.application_reference,
      subject: "Subsidy voucher approaching expiry",
      body: `Your subsidy voucher for application ${voucher.application_reference} expires on ${new Date(voucher.expires_at).toLocaleDateString("en-NG")}. Redeem it with an authorized agro-dealer before then.`,
      idempotencyKey: `voucher_expiring:${voucher.id}`,
    })
    .catch((e) => { console.error("[ASMS] notifyFarmer failed:", e?.message ?? e); });
  }
}

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const isDirectRun = Boolean(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));

let viteServer = null;
const distDir = path.resolve("dist");

if (isDirectRun && !isVercel) {
  if (process.env.NODE_ENV === "production") {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) return next();
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(async (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      if (req.path === "/@vite/client") {
        try {
          const result = await viteServer.transformRequest("/@vite/client");
          if (result?.code) {
            const code = result.code.replace(
              "transport.connect(createHMRHandler(handleMessage));",
              "/* HMR WebSocket disabled */",
            );
            res.setHeader("Content-Type", "application/javascript; charset=utf-8");
            res.setHeader("Cache-Control", "no-cache");
            return res.send(code);
          }
        } catch {}
      }
      return viteServer.middlewares(req, res, next);
    });
  }

  const port = Number(process.env.PORT || process.env.ASMS_API_PORT || 3001);
  const host = process.env.NODE_ENV === "production"
    ? "0.0.0.0"
    : process.env.ASMS_API_HOST || "0.0.0.0";
  const server = app.listen(port, host, () => console.log(`ASMS server listening on http://${host}:${port}`));
  void notifyExpiringVouchers().catch((error) => console.error("Unable to process expiring subsidy vouchers.", error));
  const voucherReminderTimer = setInterval(() => {
    void notifyExpiringVouchers().catch((error) => console.error("Unable to process expiring subsidy vouchers.", error));
  }, 6 * 60 * 60 * 1000);
  voucherReminderTimer.unref();

  async function shutdown() {
    clearInterval(voucherReminderTimer);
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
    server.close(() => {
      db.close();
      process.exit(0);
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

export { app };
export default app;
