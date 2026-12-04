import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import Database from "better-sqlite3";

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const defaultDbPath = isVercel ? "/tmp/asms-data/asms.sqlite" : "server/data/asms.sqlite";
const databasePath = path.resolve(process.env.ASMS_DB_PATH || defaultDbPath);
export const uploadDirectory = path.resolve(path.dirname(databasePath), "uploads");
fs.mkdirSync(path.dirname(databasePath), { recursive: true, mode: 0o700 });
fs.mkdirSync(uploadDirectory, { recursive: true, mode: 0o700 });
export const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('admin', 'staff', 'farmer')),
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    phone_normalized TEXT UNIQUE,
    farmer_id TEXT UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS farmers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    phone_normalized TEXT NOT NULL UNIQUE,
    community TEXT NOT NULL,
    farm_location TEXT NOT NULL,
    farm_size REAL NOT NULL,
    farming_type TEXT NOT NULL,
    crops_json TEXT NOT NULL,
    verification TEXT NOT NULL DEFAULT 'Not verified',
    joined TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS farmer_verifications (
    id TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    verification_type TEXT NOT NULL DEFAULT 'Manual review',
    status TEXT NOT NULL,
    note TEXT,
    officer_id TEXT,
    officer_email TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS farmer_verifications_farmer_idx ON farmer_verifications(farmer_id);
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
  CREATE TABLE IF NOT EXISTS programmes (
    name TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    period TEXT NOT NULL DEFAULT 'Coming soon',
    status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Pending Authorization','Published','Active','Closing soon','Closed','Suspended','Completed')),
    budget REAL,
    beneficiary_limit INTEGER,
    description TEXT,
    eligibility_rules TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS applications (
    reference TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    programme TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN ('Draft','Submitted','Under Review','Recommended','Returned for Correction','Approved','Rejected','Waitlisted','Withdrawn','Officer review','Awaiting decision','Returned')),
    submitted TEXT NOT NULL,
    decision_reason TEXT,
    reviewed_by TEXT,
    reviewed_at TEXT,
    decided_by TEXT,
    decided_at TEXT,
    requested_item TEXT,
    requested_quantity TEXT,
    notes TEXT
  );
  CREATE INDEX IF NOT EXISTS applications_farmer_idx ON applications(farmer_id);
  CREATE TABLE IF NOT EXISTS beneficiaries (
    id TEXT PRIMARY KEY,
    application_reference TEXT UNIQUE REFERENCES applications(reference) ON DELETE CASCADE,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    programme TEXT NOT NULL,
    approved TEXT NOT NULL,
    entitlement TEXT NOT NULL DEFAULT 'Programme entitlement',
    distribution TEXT NOT NULL DEFAULT 'Awaiting distribution' CHECK (distribution IN ('Awaiting distribution','Scheduled','Received','Disputed')),
    farmer_confirmed INTEGER NOT NULL DEFAULT 0,
    farmer_note TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS beneficiaries_farmer_idx ON beneficiaries(farmer_id);
  CREATE TABLE IF NOT EXISTS distribution_batches (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    programme TEXT NOT NULL,
    location TEXT NOT NULL,
    beneficiaries INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned','In progress','Completed','Cancelled')),
    date TEXT,
    officer TEXT,
    notes TEXT,
    evidence_hash TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    programme TEXT NOT NULL,
    authorized_amount REAL NOT NULL,
    proposed_allocation REAL NOT NULL DEFAULT 0,
    approved_allocation REAL NOT NULL DEFAULT 0,
    committed REAL NOT NULL DEFAULT 0,
    disbursed REAL NOT NULL DEFAULT 0,
    remaining REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Proposed','Approved','Active','Closed')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS complaints (
    id TEXT PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    farmer_id TEXT REFERENCES farmers(id) ON DELETE SET NULL,
    complainant TEXT NOT NULL,
    subject TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL CHECK (category IN ('Application decision','Distribution','Officer conduct','Programme rules','Fraud','Other')),
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Critical')),
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Assigned','Under Investigation','Resolved','Escalated','Closed')),
    assigned_to TEXT,
    resolution TEXT,
    submitted TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS farmer_notifications (
    id TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS farmer_notifications_farmer_idx ON farmer_notifications(farmer_id);
  CREATE TABLE IF NOT EXISTS staff_notifications (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    link TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    resource TEXT NOT NULL,
    resource_id TEXT,
    detail TEXT,
    ip_address TEXT,
    timestamp TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Announcement','Programme guide','Distribution schedule','Eligibility circular','Form / Template','Other')),
    programme TEXT,
    description TEXT,
    file_name TEXT,
    stored_name TEXT,
    mime_type TEXT,
    size_bytes INTEGER,
    sha256_hash TEXT,
    visible_to_farmers INTEGER NOT NULL DEFAULT 1,
    uploaded_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blockchain_anchors (
    id TEXT PRIMARY KEY,
    reference_type TEXT NOT NULL CHECK (reference_type IN ('Programme','Allocation','Beneficiary','DistributionBatch')),
    reference_id TEXT NOT NULL,
    programme TEXT,
    ref_hash TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    canonical_payload TEXT NOT NULL,
    encoded_calldata TEXT NOT NULL,
    record_version INTEGER NOT NULL DEFAULT 1,
    network TEXT NOT NULL,
    chain_id INTEGER NOT NULL,
    contract_address TEXT,
    tx_hash TEXT,
    block_number INTEGER,
    status TEXT NOT NULL DEFAULT 'PENDING',
    failure_reason TEXT,
    anchored_by TEXT NOT NULL,
    verified_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(reference_type, reference_id, record_version)
  );
  CREATE INDEX IF NOT EXISTS blockchain_anchors_ref_idx ON blockchain_anchors(reference_type, reference_id);
  CREATE TABLE IF NOT EXISTS blockchain_verification_checks (
    id TEXT PRIMARY KEY,
    anchor_id TEXT REFERENCES blockchain_anchors(id) ON DELETE CASCADE,
    reference_type TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    result TEXT NOT NULL,
    expected_hash TEXT,
    stored_hash TEXT,
    details TEXT,
    checked_by TEXT NOT NULL,
    checked_at TEXT NOT NULL
  );
`);

try {
  fs.chmodSync(databasePath, 0o600);
} catch (error) {
  db.close();
  throw new Error(`Unable to secure the ASMS database file at ${databasePath}.`, { cause: error });
}

// Safe additive migrations for pre-existing SQLite databases
const applicationMigrations = [
  "ALTER TABLE applications ADD COLUMN decision_reason TEXT",
  "ALTER TABLE applications ADD COLUMN reviewed_by TEXT",
  "ALTER TABLE applications ADD COLUMN reviewed_at TEXT",
  "ALTER TABLE applications ADD COLUMN decided_by TEXT",
  "ALTER TABLE applications ADD COLUMN decided_at TEXT",
  "ALTER TABLE applications ADD COLUMN requested_item TEXT",
  "ALTER TABLE applications ADD COLUMN requested_quantity TEXT",
  "ALTER TABLE applications ADD COLUMN notes TEXT",
];
for (const stmt of applicationMigrations) {
  try {
    db.exec(stmt);
  } catch {
    // Column already exists
  }
}

// Migrate applications table CHECK constraint if older schema lacked 'Recommended'
try {
  const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'applications'").get();
  if (tableInfo?.sql && !tableInfo.sql.includes("'Recommended'")) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE applications_v2 (
        reference TEXT PRIMARY KEY,
        farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
        programme TEXT NOT NULL,
        stage TEXT NOT NULL CHECK (stage IN ('Draft','Submitted','Under Review','Recommended','Returned for Correction','Approved','Rejected','Waitlisted','Withdrawn','Officer review','Awaiting decision','Returned')),
        submitted TEXT NOT NULL,
        decision_reason TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        decided_by TEXT,
        decided_at TEXT,
        requested_item TEXT,
        requested_quantity TEXT,
        notes TEXT
      );
      INSERT INTO applications_v2 (reference, farmer_id, programme, stage, submitted, decision_reason, reviewed_by, reviewed_at, decided_by, decided_at, requested_item, requested_quantity, notes)
      SELECT reference, farmer_id, programme, stage, submitted, decision_reason, reviewed_by, reviewed_at, decided_by, decided_at, requested_item, requested_quantity, notes FROM applications;
      DROP TABLE applications;
      ALTER TABLE applications_v2 RENAME TO applications;
      CREATE INDEX IF NOT EXISTS applications_farmer_idx ON applications(farmer_id);
      PRAGMA foreign_keys = ON;
    `);
  }
} catch {
  // Already migrated
}

// Seed default programmes once if table is empty
const programmeCount = db.prepare("SELECT COUNT(*) AS count FROM programmes").get().count;
if (programmeCount === 0) {
  const now = new Date().toISOString();
  const insertProg = db.prepare(`
    INSERT INTO programmes (name, category, period, status, budget, beneficiary_limit, description, eligibility_rules, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'system', ?)
  `);
  insertProg.run(
    "2026 Wet Season Fertilizer Support",
    "Fertilizer",
    "Jun 01 – Dec 15, 2026",
    "Active",
    45000000,
    1500,
    "Subsidized NPK and urea fertilizer allocation for registered smallholder farmers in Ushongo LGA.",
    "Registered Ushongo LGA farmer with an active crop farm record; verified status required before final approval.",
    now,
  );
  insertProg.run(
    "Improved Maize Seed Initiative",
    "Improved seeds",
    "Aug 10 – Nov 30, 2026",
    "Closing soon",
    18500000,
    1000,
    "Drought-tolerant improved maize seed packs distributed through ward collection centres.",
    "Verified crop or mixed farmer cultivating maize or cereal crops within Ushongo LGA.",
    now,
  );
  insertProg.run(
    "Smallholder Equipment Access",
    "Equipment",
    "Coming soon",
    "Draft",
    32000000,
    400,
    "Shared planter, sprayer, and post-harvest processing equipment support for farming cooperatives.",
    "Minimum 1.0 hectare farm size and verified farmer status.",
    now,
  );
}

// Ensure any existing Approved applications have matching beneficiary rows
const unlinkedApproved = db.prepare(`
  SELECT a.reference, a.farmer_id, a.programme, a.submitted
  FROM applications a
  LEFT JOIN beneficiaries b ON b.application_reference = a.reference
  WHERE a.stage = 'Approved' AND b.id IS NULL
`).all();
for (const row of unlinkedApproved) {
  db.prepare(`
    INSERT OR IGNORE INTO beneficiaries (id, application_reference, farmer_id, programme, approved, entitlement, distribution, updated_at)
    VALUES (?, ?, ?, ?, ?, 'Programme entitlement', 'Awaiting distribution', ?)
  `).run(`BEN-${row.reference}`, row.reference, row.farmer_id, row.programme, row.submitted, new Date().toISOString());
}

export function formatShortDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function formatDateTime(iso) {
  return new Date(iso).toLocaleString("en-NG", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ── Persistent tables for all runtime data ────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS programmes (
    name TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    period TEXT NOT NULL DEFAULT 'Coming soon',
    applicants INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Draft',
    budget REAL,
    beneficiary_limit INTEGER,
    description TEXT,
    eligibility_rules TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS distribution_batches (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    programme TEXT NOT NULL,
    location TEXT NOT NULL,
    beneficiaries INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Planned',
    officer TEXT,
    batch_date TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    programme TEXT NOT NULL,
    authorized_amount REAL NOT NULL DEFAULT 0,
    proposed_allocation REAL NOT NULL DEFAULT 0,
    approved_allocation REAL NOT NULL DEFAULT 0,
    committed REAL NOT NULL DEFAULT 0,
    disbursed REAL NOT NULL DEFAULT 0,
    remaining REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Draft',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS complaints (
    id TEXT PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    complainant TEXT NOT NULL DEFAULT 'Anonymous',
    subject TEXT NOT NULL,
    category TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'Medium',
    status TEXT NOT NULL DEFAULT 'Open',
    assigned_to TEXT,
    resolution TEXT,
    submitted TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS admin_notifications (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    resource TEXT NOT NULL,
    resource_id TEXT,
    detail TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS farmer_notifications (
    id TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

// Seed default programmes if the table is empty
const progCount = db.prepare("SELECT COUNT(*) as count FROM programmes").get();
if (progCount.count === 0) {
  const insertProg = db.prepare("INSERT OR IGNORE INTO programmes (name, category, period, applicants, status, description) VALUES (?, ?, ?, ?, ?, ?)");
  insertProg.run("2026 Wet Season Fertilizer Support", "Fertilizer", "Jun 01 – Dec 15, 2026", 1248, "Active", "Provides NPK and urea fertilizer to smallholder crop farmers in Ushongo LGA.");
  insertProg.run("Improved Maize Seed Initiative", "Improved seeds", "Aug 10 – Nov 30, 2026", 842, "Closing soon", "Distribution of improved maize seed varieties to registered farmers.");
  insertProg.run("Smallholder Equipment Access", "Equipment", "Coming soon", 0, "Draft", "Access to small-scale farming equipment through supervised hire schemes.");
}

export function mapProgramme(row) {
  return {
    name: row.name,
    category: row.category,
    period: row.period,
    applicants: row.applicants,
    status: row.status,
    budget: row.budget ?? undefined,
    beneficiaryLimit: row.beneficiary_limit ?? undefined,
    description: row.description ?? undefined,
    eligibilityRules: row.eligibility_rules ?? undefined,
  };
}

export function mapBatch(row) {
  return {
    id: row.id,
    name: row.name,
    programme: row.programme,
    location: row.location,
    beneficiaries: row.beneficiaries,
    status: row.status,
    officer: row.officer ?? undefined,
    date: row.batch_date ?? undefined,
  };
}

export function mapBudget(row) {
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
    createdAt: new Date(row.created_at).toLocaleDateString("en-NG", { day: "2-digit", month: "short", year: "numeric" }),
  };
}

export function mapComplaint(row) {
  return {
    id: row.id,
    reference: row.reference,
    complainant: row.complainant,
    subject: row.subject,
    category: row.category,
    priority: row.priority,
    status: row.status,
    assignedTo: row.assigned_to ?? undefined,
    resolution: row.resolution ?? undefined,
    submitted: row.submitted,
  };
}

export function addAuditEntry(actor, actorRole, action, resource, resourceId, detail, ipAddress) {
  try {
    db.prepare("INSERT INTO audit_log (id, actor, actor_role, action, resource, resource_id, detail, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(`AUD-${Date.now()}-${Math.random().toString(36).slice(2,6)}`, actor, actorRole, action, resource, resourceId ?? null, detail ?? null, ipAddress ?? null);
  } catch {}
}

export function getFarmer(farmerId) {
  const row = db.prepare(`
    SELECT f.id, f.name, u.email, f.phone, f.community, f.farm_location, f.farm_size, f.farming_type, f.crops_json, f.verification, f.joined
    FROM farmers f JOIN users u ON u.id = f.user_id WHERE f.id = ?
  `).get(farmerId);
  return row ? mapFarmer(row) : null;
}

export function mapFarmer(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    community: row.community,
    farmLocation: row.farm_location,
    farmSize: row.farm_size,
    farmingType: row.farming_type,
    crops: JSON.parse(row.crops_json),
    farms: 1,
    verification: row.verification,
    joined: row.joined,
  };
}

export function listFarmers() {
  return db.prepare(`
    SELECT f.id, f.name, u.email, f.phone, f.community, f.farm_location, f.farm_size, f.farming_type, f.crops_json, f.verification, f.joined
    FROM farmers f JOIN users u ON u.id = f.user_id ORDER BY f.rowid DESC
  `).all().map(mapFarmer);
}

export function listProgrammes() {
  return db.prepare(`
    SELECT p.name, p.category, p.period, p.status, p.budget, p.beneficiary_limit, p.description, p.eligibility_rules,
      (SELECT COUNT(*) FROM applications a WHERE a.programme = p.name AND a.stage != 'Withdrawn') AS applicants
    FROM programmes p
    ORDER BY p.rowid ASC
  `).all().map((row) => ({
    name: row.name,
    category: row.category,
    period: row.period,
    applicants: row.applicants,
    status: row.status,
    ...(row.budget !== null ? { budget: row.budget } : {}),
    ...(row.beneficiary_limit !== null ? { beneficiaryLimit: row.beneficiary_limit } : {}),
    ...(row.description ? { description: row.description } : {}),
    ...(row.eligibility_rules ? { eligibilityRules: row.eligibility_rules } : {}),
  }));
}

export function ensureBeneficiaryForApplication(reference) {
  const app = db.prepare("SELECT reference, farmer_id, programme, submitted FROM applications WHERE reference = ?").get(reference);
  if (!app) return null;
  const existing = db.prepare("SELECT * FROM beneficiaries WHERE application_reference = ?").get(reference);
  if (existing) return existing;
  const id = `BEN-${reference}`;
  const prog = db.prepare("SELECT category FROM programmes WHERE name = ?").get(app.programme);
  const entitlement = prog?.category ? `${prog.category} support entitlement` : "Programme entitlement";
  db.prepare(`
    INSERT INTO beneficiaries (id, application_reference, farmer_id, programme, approved, entitlement, distribution, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'Awaiting distribution', ?)
  `).run(id, reference, app.farmer_id, app.programme, formatShortDate(), entitlement, new Date().toISOString());
  return db.prepare("SELECT * FROM beneficiaries WHERE id = ?").get(id);
}

export function pushFarmerNotification(farmerId, type, title, message) {
  db.prepare(`
    INSERT INTO farmer_notifications (id, farmer_id, type, title, message, read, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(`NTF-${randomUUID().slice(0, 8).toUpperCase()}`, farmerId, type, title, message, new Date().toISOString());
}

export function pushStaffNotification(type, title, message, link = null) {
  db.prepare(`
    INSERT INTO staff_notifications (id, type, title, message, read, link, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(`SNTF-${randomUUID().slice(0, 8).toUpperCase()}`, type, title, message, link, new Date().toISOString());
}

export function recordAudit({ actor, actorRole, action, resource, resourceId = null, detail = null, ipAddress = null }) {
  db.prepare(`
    INSERT INTO audit_logs (id, actor, actor_role, action, resource, resource_id, detail, ip_address, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `AUD-${randomUUID().slice(0, 8).toUpperCase()}`,
    actor || "system",
    actorRole || "system",
    action,
    resource,
    resourceId,
    detail,
    ipAddress,
    new Date().toISOString(),
  );
}

export function computeEvidenceHash(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
