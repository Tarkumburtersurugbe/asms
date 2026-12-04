import "dotenv/config";
import express from "express";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { db, getFarmer, listFarmers, mapFarmer, mapProgramme, mapBatch, mapBudget, mapComplaint, addAuditEntry } from "./database.mjs";
import { hashFarmerPassword, hashPassword, validateFarmerPassword, validatePassword, verifyPassword } from "./passwords.mjs";

const app = express();
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const webDistPath = resolve(projectRoot, "dist");
const cookieName = process.env.NODE_ENV === "production" ? "__Host-asms_session" : "asms_session";
const sessionLifetimeSeconds = 12 * 60 * 60;
const loginAttempts = new Map();

const webOrigins = new Set(
  (process.env.ASMS_WEB_ORIGINS || "http://127.0.0.1:5173,http://localhost:5173")
    .split(",").map((origin) => origin.trim()).filter(Boolean),
);

app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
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
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && origin && process.env.NODE_ENV === "production") {
    try {
      if (new URL(origin).host !== req.get("host") && !mobileOrigins.has(origin) && !webOrigins.has(origin)) {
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
  SELECT s.user_id, u.role, u.email, u.farmer_id, u.must_change_password
  FROM sessions s JOIN users u ON u.id = s.user_id
  WHERE s.token_hash = ? AND s.expires_at > ?
`);
const insertSession = db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)");
const getApplicationRows = db.prepare(`
  SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted
  FROM applications a JOIN farmers f ON f.id = a.farmer_id
  WHERE a.farmer_id = ? ORDER BY a.rowid DESC
`);
const getAdminApplicationRows = db.prepare(`
  SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted
  FROM applications a JOIN farmers f ON f.id = a.farmer_id
  ORDER BY a.rowid DESC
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

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionLifetimeSeconds}${secure}`);
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

function mapApplication(row) {
  return { reference: row.reference, farmer: row.farmer ?? getFarmer(row.farmer_id)?.name ?? "Unknown farmer", farmerId: row.farmer_id, programme: row.programme, submitted: row.submitted, stage: row.stage };
}

function publicUser(user) {
  return {
    id: user.id,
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

function requiredEmail(value) {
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
  const email = requiredEmail(body.email);
  if (!validateFarmerPassword(body.password)) {
    throw Object.assign(new Error("Farmer password must be between 6 and 8 characters."), { status: 400 });
  }
  if (db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE").get(email)) {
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
  const joined = new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "short", year: "numeric" }).format(new Date());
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

async function startSession(user, res) {
  const token = randomBytes(32).toString("base64url");
  insertSession.run(hashToken(token), user.id, Date.now() + sessionLifetimeSeconds * 1000);
  setSessionCookie(res, token);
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

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/auth/session", (req, res) => {
  const token = readCookie(req);
  if (!token) return res.json({ user: null });
  const user = sessionByToken.get(hashToken(token), Date.now());
  if (!user) return res.json({ user: null });
  res.json({ user: publicUser(user) });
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
    await startSession(user, res);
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
    const token = await startSession(user, res);
    res.json({ user: publicUser(user), token });
  } catch (error) {
    next(error);
  }
});

app.post("/api/mobile/auth/register", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "register", 5, 60 * 60 * 1000)) return;
    const { user, farmer } = await createFarmerAccount(req.body);
    const token = await startSession(user, res);
    res.status(201).json({ user: publicUser(user), farmer, token });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/logout", requestUser, (req, res) => {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(req.sessionToken));
  clearSessionCookie(res);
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
    res.json({ user: publicUser(updatedUser) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/mobile/auth/session", requestUser, requireRole("farmer"), (req, res) => {
  res.json({ user: publicUser(userById.get(req.auth.user_id)) });
});

app.post("/api/farmers/register", async (req, res, next) => {
  try {
    if (!enforceLimit(req, res, "register", 5, 60 * 60 * 1000)) return;
    const { user, farmer } = await createFarmerAccount(req.body);
    await startSession(user, res);
    res.status(201).json({ user: publicUser(user), farmer });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/farmers", requestUser, requireRole("admin"), (_req, res) => {
  res.json({ farmers: listFarmers() });
});

const staffRows = db.prepare(`
  SELECT id, role, email, must_change_password, created_at
  FROM users WHERE role IN ('admin', 'staff')
  ORDER BY created_at DESC, email COLLATE NOCASE
`);

function mapStaff(row) {
  return { id: row.id, email: row.email, role: row.role, mustChangePassword: Boolean(row.must_change_password), createdAt: row.created_at };
}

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
    res.status(201).json({ staff: mapStaff(db.prepare("SELECT id, role, email, must_change_password, created_at FROM users WHERE id = ?").get(id)) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/farmers", requestUser, requireRole("admin"), async (req, res, next) => {
  try {
    const initialPassword = req.body?.initialPassword;
    const { farmer } = await createFarmerAccount({ ...req.body, password: initialPassword }, true);
    res.status(201).json({ farmer });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/applications", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ applications: getAdminApplicationRows.all().map(mapApplication) });
});

app.patch("/api/admin/applications/:reference", requestUser, requireRole("admin", "staff"), (req, res) => {
  const allowedStages = ["Submitted", "Under Review", "Returned for Correction", "Approved", "Rejected", "Waitlisted", "Withdrawn",
    "Officer review", "Awaiting decision", "Returned"];
  if (!allowedStages.includes(req.body?.stage)) return res.status(400).json({ error: "Unsupported application status." });
  const result = db.prepare("UPDATE applications SET stage = ? WHERE reference = ?").run(req.body.stage, req.params.reference);
  if (result.changes === 0) return res.status(404).json({ error: "Application was not found." });

  // Store decision reason if provided
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : null;
  if (reason) {
    try {
      db.exec(`ALTER TABLE applications ADD COLUMN decision_reason TEXT`);
    } catch { /* column already exists */ }
    db.prepare("UPDATE applications SET decision_reason = ? WHERE reference = ?").run(reason, req.params.reference);
  }

  // Push a notification to the farmer
  const app = db.prepare("SELECT a.reference, a.farmer_id, a.programme, a.stage, f.name as farmer_name FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.reference = ?").get(req.params.reference);
  if (app) {
    const stage = req.body.stage;
    const notifType = stage === "Approved" ? "success" : stage === "Rejected" ? "warning" : "info";
    const notifTitle = stage === "Approved" ? "Application approved" : stage === "Rejected" ? "Application not approved" : stage === "Returned for Correction" ? "Application returned" : `Application status updated`;
    const notifMessage = stage === "Approved"
      ? `Your application ${app.reference} for ${app.programme} has been approved.${reason ? ` Note: ${reason}` : ""}`
      : stage === "Rejected"
        ? `Your application ${app.reference} for ${app.programme} was not approved.${reason ? ` Reason: ${reason}` : ""}`
        : stage === "Returned for Correction"
          ? `Your application ${app.reference} has been returned for correction.${reason ? ` Note: ${reason}` : ""}`
          : `Your application ${app.reference} status is now: ${stage}.`;

    // Ensure farmer_notifications table exists
    db.exec(`CREATE TABLE IF NOT EXISTS farmer_notifications (
      id TEXT PRIMARY KEY,
      farmer_id TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`);
    db.prepare("INSERT INTO farmer_notifications (id, farmer_id, type, title, message, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(`NTF-${Date.now()}`, app.farmer_id, notifType, notifTitle, notifMessage, new Date().toISOString());
  }

  const updated = db.prepare("SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.reference = ?").get(req.params.reference);

  // Write audit log for significant decisions
  if (["Approved","Rejected","Returned for Correction"].includes(req.body.stage)) {
    addAuditEntry(req.auth?.email, req.auth?.role,
      req.body.stage === "Approved" ? "APPROVE_APPLICATION" : req.body.stage === "Rejected" ? "REJECT_APPLICATION" : "RETURN_APPLICATION",
      "Application", req.params.reference,
      `${req.body.stage}: ${updated?.farmer ?? ""}${reason ? ` — ${reason}` : ""}`
    );
  }

  res.json({ application: mapApplication(updated) });
});

// ── Programmes ────────────────────────────────────────────────────────────────
app.get("/api/admin/programmes", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ programmes: db.prepare("SELECT * FROM programmes ORDER BY created_at DESC").all().map(mapProgramme) });
});

app.get("/api/admin/programmes", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ programmes: db.prepare("SELECT * FROM programmes ORDER BY created_at DESC").all().map(mapProgramme) });
});

app.patch("/api/admin/programmes/:name", requestUser, requireRole("admin"), (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const prog = db.prepare("SELECT * FROM programmes WHERE name = ?").get(name);
  if (!prog) return res.status(404).json({ error: "Programme not found." });
  const allowed = ["Draft","Pending Authorization","Published","Active","Closing soon","Closed","Suspended","Completed"];
  if (req.body?.status && !allowed.includes(req.body.status)) return res.status(400).json({ error: "Invalid programme status." });
  if (req.body?.status) db.prepare("UPDATE programmes SET status = ? WHERE name = ?").run(req.body.status, name);
  if (req.body?.description) db.prepare("UPDATE programmes SET description = ? WHERE name = ?").run(req.body.description, name);
  if (req.body?.period) db.prepare("UPDATE programmes SET period = ? WHERE name = ?").run(req.body.period, name);
  res.json({ programme: mapProgramme(db.prepare("SELECT * FROM programmes WHERE name = ?").get(name)) });
});

app.post("/api/admin/programmes", requestUser, requireRole("admin"), (req, res) => {
  const { name, category, period, status, budget, beneficiaryLimit, description, eligibilityRules } = req.body ?? {};
  if (!name?.trim() || !category) return res.status(400).json({ error: "Programme name and category are required." });
  const existing = db.prepare("SELECT 1 FROM programmes WHERE name = ? COLLATE NOCASE").get(name.trim());
  if (existing) return res.status(409).json({ error: "A programme with this name already exists." });
  db.prepare("INSERT INTO programmes (name, category, period, applicants, status, budget, beneficiary_limit, description, eligibility_rules) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)")
    .run(name.trim(), category, period ?? "Coming soon", status ?? "Draft", budget ?? null, beneficiaryLimit ?? null, description ?? null, eligibilityRules ?? null);
  addAuditEntry(req.auth?.email, req.auth?.role, "CREATE_PROGRAMME", "Programme", name.trim(), `Programme "${name.trim()}" created`);
  res.status(201).json({ programme: mapProgramme(db.prepare("SELECT * FROM programmes WHERE name = ?").get(name.trim())) });
});

app.delete("/api/admin/programmes/:name", requestUser, requireRole("admin"), (req, res) => {
  const name = decodeURIComponent(req.params.name);
  if (!db.prepare("SELECT 1 FROM programmes WHERE name = ?").get(name)) return res.status(404).json({ error: "Programme not found." });
  const activeApps = db.prepare("SELECT COUNT(*) as count FROM applications WHERE programme = ? AND stage NOT IN ('Rejected','Withdrawn','Returned','Returned for Correction')").get(name);
  if (activeApps.count > 0) return res.status(409).json({ error: `Cannot delete — ${activeApps.count} active application(s) exist. Reject or withdraw them first.` });
  db.prepare("DELETE FROM programmes WHERE name = ?").run(name);
  addAuditEntry(req.auth?.email, req.auth?.role, "DELETE_PROGRAMME", "Programme", name, `Programme "${name}" deleted`);
  res.json({ ok: true, deleted: name });
});

// ── Beneficiaries ─────────────────────────────────────────────────────────────
app.get("/api/admin/beneficiaries", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare(`
    SELECT a.reference, a.farmer_id, f.name as farmer_name, a.programme, a.submitted
    FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.stage = 'Approved'
  `).all().map((row) => ({
    id: `BEN-${row.reference}`, farmer: row.farmer_name, farmerId: row.farmer_id,
    programme: row.programme, approved: row.submitted, entitlement: "Programme entitlement", distribution: "Awaiting distribution",
  }));
  res.json({ beneficiaries: rows });
});

// ── Distribution batches ──────────────────────────────────────────────────────
app.get("/api/admin/distribution-batches", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ batches: db.prepare("SELECT * FROM distribution_batches ORDER BY created_at DESC").all().map(mapBatch) });
});

app.post("/api/admin/distribution-batches", requestUser, requireRole("admin", "staff"), (req, res) => {
  const { name, programme, location, beneficiaries: count } = req.body ?? {};
  if (!name?.trim() || !programme || !location || !count) return res.status(400).json({ error: "All batch fields are required." });
  const year = new Date().getFullYear();
  const existing = db.prepare("SELECT COUNT(*) as cnt FROM distribution_batches").get().cnt;
  const id = `DST-${year}-${String(existing + 1).padStart(3, "0")}`;
  db.prepare("INSERT INTO distribution_batches (id, name, programme, location, beneficiaries, status, officer) VALUES (?, ?, ?, ?, ?, 'Planned', ?)")
    .run(id, name.trim(), programme, location, Number(count), req.auth?.email ?? null);
  res.status(201).json({ batch: mapBatch(db.prepare("SELECT * FROM distribution_batches WHERE id = ?").get(id)) });
});

app.patch("/api/admin/distribution-batches/:id", requestUser, requireRole("admin", "staff"), (req, res) => {
  if (!db.prepare("SELECT 1 FROM distribution_batches WHERE id = ?").get(req.params.id)) return res.status(404).json({ error: "Batch not found." });
  if (req.body?.status) db.prepare("UPDATE distribution_batches SET status = ? WHERE id = ?").run(req.body.status, req.params.id);
  res.json({ batch: mapBatch(db.prepare("SELECT * FROM distribution_batches WHERE id = ?").get(req.params.id)) });
});

// ── Budgets ───────────────────────────────────────────────────────────────────
app.get("/api/admin/budgets", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ budgets: db.prepare("SELECT * FROM budgets ORDER BY created_at DESC").all().map(mapBudget) });
});

app.post("/api/admin/budgets", requestUser, requireRole("admin"), (req, res) => {
  const { programme, authorizedAmount } = req.body ?? {};
  if (!programme || !authorizedAmount) return res.status(400).json({ error: "Programme and authorized amount are required." });
  const year = new Date().getFullYear();
  const existing = db.prepare("SELECT COUNT(*) as cnt FROM budgets").get().cnt;
  const id = `BDG-${year}-${String(existing + 1).padStart(3, "0")}`;
  const amt = Number(authorizedAmount);
  db.prepare("INSERT INTO budgets (id, programme, authorized_amount, remaining) VALUES (?, ?, ?, ?)")
    .run(id, programme, amt, amt);
  res.status(201).json({ budget: mapBudget(db.prepare("SELECT * FROM budgets WHERE id = ?").get(id)) });
});

// ── Complaints ────────────────────────────────────────────────────────────────
app.get("/api/admin/complaints", requestUser, requireRole("admin", "staff"), (_req, res) => {
  res.json({ complaints: db.prepare("SELECT * FROM complaints ORDER BY created_at DESC").all().map(mapComplaint) });
});

app.post("/api/admin/complaints", requestUser, requireRole("admin", "staff"), (req, res) => {
  const { complainant, subject, category, priority } = req.body ?? {};
  if (!subject?.trim() || !category) return res.status(400).json({ error: "Subject and category are required." });
  const year = new Date().getFullYear();
  const existing = db.prepare("SELECT COUNT(*) as cnt FROM complaints").get().cnt;
  const id = `CMP-${Date.now()}`;
  const ref = `CMP-${year}-${String(existing + 1).padStart(4, "0")}`;
  const submitted = new Date().toLocaleDateString("en-NG", { day: "2-digit", month: "short", year: "numeric" });
  db.prepare("INSERT INTO complaints (id, reference, complainant, subject, category, priority, status, submitted) VALUES (?, ?, ?, ?, ?, ?, 'Open', ?)")
    .run(id, ref, complainant ?? "Anonymous", subject.trim(), category, priority ?? "Medium", submitted);
  res.status(201).json({ complaint: mapComplaint(db.prepare("SELECT * FROM complaints WHERE id = ?").get(id)) });
});

app.patch("/api/admin/complaints/:id", requestUser, requireRole("admin", "staff"), (req, res) => {
  if (!db.prepare("SELECT 1 FROM complaints WHERE id = ?").get(req.params.id)) return res.status(404).json({ error: "Complaint not found." });
  if (req.body?.status) db.prepare("UPDATE complaints SET status = ? WHERE id = ?").run(req.body.status, req.params.id);
  if (req.body?.assignedTo) db.prepare("UPDATE complaints SET assigned_to = ? WHERE id = ?").run(req.body.assignedTo, req.params.id);
  res.json({ complaint: mapComplaint(db.prepare("SELECT * FROM complaints WHERE id = ?").get(req.params.id)) });
});

// ── Admin notifications ───────────────────────────────────────────────────────
app.get("/api/admin/notifications", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM admin_notifications ORDER BY created_at DESC LIMIT 50").all().map((n) => ({
    id: n.id, type: n.type, title: n.title, message: n.message, read: Boolean(n.read),
    createdAt: new Date(n.created_at).toLocaleString("en-NG", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" }),
  }));
  res.json({ notifications: rows });
});

app.patch("/api/admin/notifications/:id/read", requestUser, requireRole("admin", "staff"), (req, res) => {
  db.prepare("UPDATE admin_notifications SET read = 1 WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// ── Audit log ─────────────────────────────────────────────────────────────────
app.get("/api/admin/audit", requestUser, requireRole("admin"), (_req, res) => {
  const rows = db.prepare("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100").all().map((e) => ({
    id: e.id, actor: e.actor, actorRole: e.actor_role, action: e.action,
    resource: e.resource, resourceId: e.resource_id ?? undefined, detail: e.detail ?? undefined,
    timestamp: new Date(e.created_at).toLocaleString("en-NG", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" }),
  }));
  res.json({ entries: rows });
});

// ── Dashboard summary ─────────────────────────────────────────────────────────
app.get("/api/admin/summary", requestUser, requireRole("admin", "staff"), (_req, res) => {
  const totalFarmers = db.prepare("SELECT COUNT(*) as count FROM farmers").get().count;
  const verifiedFarmers = db.prepare("SELECT COUNT(*) as count FROM farmers WHERE verification = 'Verified'").get().count;
  const totalApplications = db.prepare("SELECT COUNT(*) as count FROM applications").get().count;
  const pendingApplications = db.prepare("SELECT COUNT(*) as count FROM applications WHERE stage IN ('Submitted','Under Review','Officer review','Awaiting decision')").get().count;
  const approvedApplications = db.prepare("SELECT COUNT(*) as count FROM applications WHERE stage = 'Approved'").get().count;
  const activeProgrammes = db.prepare("SELECT COUNT(*) as count FROM programmes WHERE status IN ('Active','Closing soon')").get().count;
  res.json({ totalFarmers, verifiedFarmers, totalApplications, pendingApplications, approvedApplications, activeProgrammes });
});

app.get("/api/farmer/dashboard", requestUser, requireRole("farmer"), (req, res) => {
  const farmer = getFarmer(req.auth.farmer_id);
  if (!farmer) return res.status(404).json({ error: "Farmer profile was not found." });

  // Fetch real applications from DB with decision reasons
  let appRows;
  try {
    appRows = db.prepare(`
      SELECT a.reference, a.farmer_id, f.name AS farmer, a.programme, a.stage, a.submitted, a.decision_reason
      FROM applications a JOIN farmers f ON f.id = a.farmer_id WHERE a.farmer_id = ? ORDER BY a.rowid DESC
    `).all(req.auth.farmer_id);
  } catch {
    appRows = getApplicationRows.all(req.auth.farmer_id);
  }
  const applications = appRows.map((row) => ({
    reference: row.reference,
    farmer: row.farmer ?? farmer.name,
    farmerId: row.farmer_id,
    programme: row.programme,
    submitted: row.submitted,
    stage: row.stage,
    decisionReason: row.decision_reason ?? null,
  }));

  // Beneficiaries = approved applications
  const beneficiaries = applications.filter((a) => a.stage === "Approved").map((a) => ({
    id: `BEN-${a.reference}`,
    farmer: farmer.name,
    farmerId: farmer.id,
    programme: a.programme,
    approved: a.submitted,
    entitlement: "Programme entitlement",
    distribution: "Awaiting distribution",
  }));

  // Farmer notifications from DB
  let notifications = [];
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS farmer_notifications (
      id TEXT PRIMARY KEY,
      farmer_id TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`);
    notifications = db.prepare("SELECT * FROM farmer_notifications WHERE farmer_id = ? ORDER BY created_at DESC LIMIT 20").all(req.auth.farmer_id).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      read: Boolean(n.read),
      createdAt: new Date(n.created_at).toLocaleString("en-NG", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    }));
  } catch {}

  res.json({ farmer: { ...farmer, email: req.auth.email }, applications, programmes: db.prepare("SELECT * FROM programmes WHERE status IN ('Active','Closing soon','Published') ORDER BY created_at DESC").all().map(mapProgramme), beneficiaries, notifications });
});

app.put("/api/farmer/profile", requestUser, requireRole("farmer"), (req, res) => {
  const profile = normalizeFarmerInput({ ...req.body, phone: req.body?.phone ?? "" });
  const email = requiredEmail(req.body?.email);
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
  res.json({ farmer: { ...getFarmer(req.auth.farmer_id), email } });
});

app.patch("/api/farmer/notifications/:id/read", requestUser, requireRole("farmer"), (req, res) => {
  try {
    db.prepare("UPDATE farmer_notifications SET read = 1 WHERE id = ? AND farmer_id = ?").run(req.params.id, req.auth.farmer_id);
  } catch {}
  res.json({ ok: true });
});

app.post("/api/farmer/applications", requestUser, requireRole("farmer"), (req, res) => {
  const programme = db.prepare("SELECT * FROM programmes WHERE name = ? AND status IN ('Active','Closing soon')").get(req.body?.programme);
  if (!programme) return res.status(400).json({ error: "Choose an open programme." });
  const duplicate = db.prepare("SELECT 1 FROM applications WHERE farmer_id = ? AND programme = ? AND stage NOT IN ('Returned','Returned for Correction','Withdrawn','Rejected')").get(req.auth.farmer_id, programme.name);
  if (duplicate) return res.status(409).json({ error: "You already have an application for this programme." });
  const nextNumber = db.prepare(`
    SELECT COALESCE(MAX(CAST(SUBSTR(reference, 10) AS INTEGER)), 0) + 1 AS next_number
    FROM applications WHERE reference LIKE ?
  `).get(`APP-${new Date().getFullYear()}-%`).next_number;
  const reference = `APP-${new Date().getFullYear()}-${String(nextNumber).padStart(4, "0")}`;
  const submitted = new Intl.DateTimeFormat("en-NG", { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date());
  db.prepare("INSERT INTO applications (reference, farmer_id, programme, stage, submitted) VALUES (?, ?, ?, 'Submitted', ?)")
    .run(reference, req.auth.farmer_id, programme.name, submitted);
  res.status(201).json({ application: { reference, farmer: getFarmer(req.auth.farmer_id)?.name ?? "Farmer", farmerId: req.auth.farmer_id, programme: programme.name, stage: "Submitted", submitted, decisionReason: null } });
});

if (process.env.NODE_ENV === "production") {
  if (!existsSync(resolve(webDistPath, "index.html"))) {
    throw new Error("The production frontend build is missing. Run `npm run build` before starting ASMS.");
  }
  app.use(express.static(webDistPath));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path === "/api" || req.path.startsWith("/api/") || !req.accepts("html")) {
      return next();
    }
    res.sendFile(resolve(webDistPath, "index.html"), (error) => {
      if (error) next(error);
    });
  });
}

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error?.type === "entity.too.large") return res.status(413).json({ error: "Request body is too large." });
  if (error?.status) return res.status(error.status).json({ error: error.message });
  if (error?.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "A matching account already exists." });
  console.error("ASMS API request failed.", error);
  res.status(500).json({ error: "The request could not be completed." });
});

const port = Number(process.env.NODE_ENV === "production"
  ? process.env.PORT || process.env.ASMS_API_PORT || 3001
  : process.env.ASMS_API_PORT || 3001);
const host = process.env.ASMS_API_HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const server = app.listen(port, host, () => console.log(`ASMS API listening on http://${host}:${port}`));

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
