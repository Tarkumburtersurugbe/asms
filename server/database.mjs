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
