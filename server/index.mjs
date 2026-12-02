import "dotenv/config";
import express from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db, getFarmer, listFarmers, mapFarmer } from "./database.mjs";
import { hashFarmerPassword, hashPassword, validateFarmerPassword, validatePassword, verifyPassword } from "./passwords.mjs";

const app = express();
const cookieName = process.env.NODE_ENV === "production" ? "__Host-asms_session" : "asms_session";
const sessionLifetimeSeconds = 12 * 60 * 60;
const loginAttempts = new Map();
const programmes = [
  { name: "2026 Wet Season Fertilizer Support", category: "Fertilizer", period: "Jun 01 – Dec 15, 2026", applicants: 1248, status: "Active" },
  { name: "Improved Maize Seed Initiative", category: "Improved seeds", period: "Aug 10 – Nov 30, 2026", applicants: 842, status: "Closing soon" },
  { name: "Smallholder Equipment Access", category: "Equipment", period: "Coming soon", applicants: 0, status: "Draft" },
];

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
  const allowedStages = ["Officer review", "Awaiting decision", "Approved", "Returned"];
  if (!allowedStages.includes(req.body?.stage)) return res.status(400).json({ error: "Unsupported application decision." });
  const result = db.prepare("UPDATE applications SET stage = ? WHERE reference = ?").run(req.body.stage, req.params.reference);
  if (result.changes === 0) return res.status(404).json({ error: "Application was not found." });
  res.json({ application: mapApplication(db.prepare("SELECT reference, farmer_id, programme, stage, submitted FROM applications WHERE reference = ?").get(req.params.reference)) });
});

app.get("/api/farmer/dashboard", requestUser, requireRole("farmer"), (req, res) => {
  const farmer = getFarmer(req.auth.farmer_id);
  if (!farmer) return res.status(404).json({ error: "Farmer profile was not found." });
  const applications = getApplicationRows.all(farmer.id).map(mapApplication);
  const beneficiaries = applications.filter((application) => application.stage === "Approved").map((application) => ({
    id: `BEN-${application.reference}`,
    farmer: farmer.name,
    farmerId: farmer.id,
    programme: application.programme,
    approved: application.submitted,
    entitlement: "Programme entitlement",
    distribution: "Awaiting distribution",
  }));
  res.json({ farmer: { ...farmer, email: req.auth.email }, applications, programmes, beneficiaries });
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

app.post("/api/farmer/applications", requestUser, requireRole("farmer"), (req, res) => {
  const programme = programmes.find((item) => item.name === req.body?.programme && (item.status === "Active" || item.status === "Closing soon"));
  if (!programme) return res.status(400).json({ error: "Choose an open programme." });
  const duplicate = db.prepare("SELECT 1 FROM applications WHERE farmer_id = ? AND programme = ? AND stage != 'Returned'").get(req.auth.farmer_id, programme.name);
  if (duplicate) return res.status(409).json({ error: "You already have an application for this programme." });
  const nextNumber = db.prepare(`
    SELECT COALESCE(MAX(CAST(SUBSTR(reference, 10) AS INTEGER)), 0) + 1 AS next_number
    FROM applications WHERE reference LIKE ?
  `).get(`APP-${new Date().getFullYear()}-%`).next_number;
  const reference = `APP-${new Date().getFullYear()}-${String(nextNumber).padStart(4, "0")}`;
  const submitted = new Intl.DateTimeFormat("en-NG", { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date());
  db.prepare("INSERT INTO applications (reference, farmer_id, programme, stage, submitted) VALUES (?, ?, ?, 'Officer review', ?)")
    .run(reference, req.auth.farmer_id, programme.name, submitted);
  res.status(201).json({ application: mapApplication({ reference, farmer_id: req.auth.farmer_id, farmer: getFarmer(req.auth.farmer_id)?.name, programme: programme.name, stage: "Officer review", submitted }) });
});

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error?.type === "entity.too.large") return res.status(413).json({ error: "Request body is too large." });
  if (error?.status) return res.status(error.status).json({ error: error.message });
  if (error?.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "A matching account already exists." });
  console.error("ASMS API request failed.", error);
  res.status(500).json({ error: "The request could not be completed." });
});

const port = Number(process.env.ASMS_API_PORT || 3001);
const host = process.env.ASMS_API_HOST || "127.0.0.1";
const server = app.listen(port, host, () => console.log(`ASMS API listening on http://${host}:${port}`));

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
