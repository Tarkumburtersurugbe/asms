import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const databasePath = path.resolve(process.env.ASMS_DB_PATH || "server/data/asms.sqlite");
fs.mkdirSync(path.dirname(databasePath), { recursive: true, mode: 0o700 });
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
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
  CREATE TABLE IF NOT EXISTS applications (
    reference TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    programme TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN ('Draft','Submitted','Under Review','Returned for Correction','Approved','Rejected','Waitlisted','Withdrawn','Officer review','Awaiting decision','Returned')),
    submitted TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS applications_farmer_idx ON applications(farmer_id);
`);

try {
  fs.chmodSync(databasePath, 0o600);
} catch (error) {
  db.close();
  throw new Error(`Unable to secure the ASMS database file at ${databasePath}.`, { cause: error });
}

// Migrate applications stage column to support new PRD statuses
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS applications_new (
      reference TEXT PRIMARY KEY,
      farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
      programme TEXT NOT NULL,
      stage TEXT NOT NULL CHECK (stage IN ('Draft','Submitted','Under Review','Returned for Correction','Approved','Rejected','Waitlisted','Withdrawn','Officer review','Awaiting decision','Returned')),
      submitted TEXT NOT NULL
    );
    INSERT OR IGNORE INTO applications_new SELECT * FROM applications;
    DROP TABLE IF EXISTS applications;
    ALTER TABLE applications_new RENAME TO applications;
    CREATE INDEX IF NOT EXISTS applications_farmer_idx ON applications(farmer_id);
  `);
} catch (_e) { /* table already migrated */ }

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
    FROM farmers f JOIN users u ON u.id = f.user_id ORDER BY f.joined DESC, f.name COLLATE NOCASE
  `).all().map(mapFarmer);
}
