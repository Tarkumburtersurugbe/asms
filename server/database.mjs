import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { USHONGO_WARDS, findWardByCommunityOrName } from "./ushongoData.mjs";

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const defaultDbPath = isVercel ? "/tmp/asms-data/asms.sqlite" : "server/data/asms.sqlite";
const databasePath = path.resolve(process.env.ASMS_DB_PATH || defaultDbPath);
export const uploadDirectory = path.resolve(path.dirname(databasePath), "uploads");
fs.mkdirSync(path.dirname(databasePath), { recursive: true, mode: 0o700 });
fs.mkdirSync(uploadDirectory, { recursive: true, mode: 0o700 });

function normalizeBindParam(value) {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

function normalizeSqlError(error) {
  if (
    error &&
    typeof error === "object" &&
    (error.errcode === 2067 || /UNIQUE constraint failed/i.test(String(error.message || "")))
  ) {
    error.code = "SQLITE_CONSTRAINT_UNIQUE";
  }
  return error;
}

function wrapNodeSqlite(rawDb) {
  const exec = (sql) => {
    try {
      return rawDb.exec(sql);
    } catch (error) {
      throw normalizeSqlError(error);
    }
  };
  return {
    pragma(setting) {
      return exec(`PRAGMA ${setting};`);
    },
    exec,
    prepare(sql) {
      const stmt = rawDb.prepare(sql);
      return {
        get(...params) {
          try {
            return stmt.get(...params.map(normalizeBindParam));
          } catch (error) {
            throw normalizeSqlError(error);
          }
        },
        all(...params) {
          try {
            return stmt.all(...params.map(normalizeBindParam));
          } catch (error) {
            throw normalizeSqlError(error);
          }
        },
        run(...params) {
          try {
            return stmt.run(...params.map(normalizeBindParam));
          } catch (error) {
            throw normalizeSqlError(error);
          }
        },
      };
    },
    transaction(fn) {
      return (...args) => {
        exec("BEGIN IMMEDIATE");
        try {
          const result = fn(...args);
          exec("COMMIT");
          return result;
        } catch (error) {
          try {
            exec("ROLLBACK");
          } catch {
            // Ignore rollback errors after failed statement
          }
          throw normalizeSqlError(error);
        }
      };
    },
    close() {
      rawDb.close();
    },
  };
}

async function openSqlJsDatabase(filePath) {
  const require = createRequire(import.meta.url);
  const initSqlJs = require("sql.js/dist/sql-wasm-inline.js");
  const SQL = await initSqlJs();
  const initialData = fs.existsSync(filePath) ? fs.readFileSync(filePath) : undefined;
  const rawDb = initialData ? new SQL.Database(initialData) : new SQL.Database();
  let txDepth = 0;

  const persist = () => {
    if (txDepth > 0) return;
    const data = rawDb.export();
    fs.writeFileSync(filePath, Buffer.from(data), { mode: 0o600 });
  };

  const exec = (sql) => {
    try {
      rawDb.exec(sql);
      persist();
    } catch (error) {
      throw normalizeSqlError(error);
    }
  };

  return {
    pragma(setting) {
      return exec(`PRAGMA ${setting};`);
    },
    exec,
    prepare(sql) {
      return {
        get(...params) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = params.map(normalizeBindParam);
            if (bound.length > 0) stmt.bind(bound);
            return stmt.step() ? stmt.getAsObject() : undefined;
          } catch (error) {
            throw normalizeSqlError(error);
          } finally {
            stmt.free();
          }
        },
        all(...params) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = params.map(normalizeBindParam);
            if (bound.length > 0) stmt.bind(bound);
            const rows = [];
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
          } catch (error) {
            throw normalizeSqlError(error);
          } finally {
            stmt.free();
          }
        },
        run(...params) {
          const stmt = rawDb.prepare(sql);
          try {
            const bound = params.map(normalizeBindParam);
            if (bound.length > 0) stmt.bind(bound);
            stmt.step();
            const changes = rawDb.getRowsModified();
            persist();
            return { changes };
          } catch (error) {
            throw normalizeSqlError(error);
          } finally {
            stmt.free();
          }
        },
      };
    },
    transaction(fn) {
      return (...args) => {
        const outer = txDepth === 0;
        if (outer) rawDb.exec("BEGIN");
        txDepth += 1;
        try {
          const result = fn(...args);
          txDepth -= 1;
          if (outer) {
            rawDb.exec("COMMIT");
            persist();
          }
          return result;
        } catch (error) {
          txDepth -= 1;
          if (outer) {
            try {
              rawDb.exec("ROLLBACK");
            } catch {
              // Ignore rollback failure
            }
          }
          throw normalizeSqlError(error);
        }
      };
    },
    close() {
      persist();
      rawDb.close();
    },
  };
}

async function createSqliteConnection(filePath) {
  const forced = process.env.ASMS_SQLITE_DRIVER;

  if (!forced || forced === "better-sqlite3") {
    try {
      const { default: BetterSqlite3 } = await import("better-sqlite3");
      return new BetterSqlite3(filePath);
    } catch (error) {
      if (forced === "better-sqlite3") throw error;
      // Native better-sqlite3 binary unavailable (e.g., serverless runtime / bun install); fall back cleanly.
    }
  }

  if (!forced || forced === "node:sqlite") {
    try {
      const { DatabaseSync } = await import("node:sqlite");
      return wrapNodeSqlite(new DatabaseSync(filePath));
    } catch (error) {
      if (forced === "node:sqlite") throw error;
      // node:sqlite unavailable on older Node runtimes; fall back to pure WASM sql.js.
    }
  }

  return openSqlJsDatabase(filePath);
}

export const db = await createSqliteConnection(databasePath);
try {
  db.pragma("journal_mode = WAL");
} catch {
  // Ignore WAL errors on memory/WASM SQLite drivers
}
db.pragma("foreign_keys = ON");
try {
  db.pragma("busy_timeout = 5000");
} catch {
  // Ignore busy_timeout errors on drivers that do not require it
}

// Upgrade legacy notification delivery rows before indexes are created from the
// current schema.
const notificationDeliveryColumns = [
  "ALTER TABLE notification_deliveries ADD COLUMN farmer_id TEXT REFERENCES farmers(id) ON DELETE SET NULL",
  "ALTER TABLE notification_deliveries ADD COLUMN recipient TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE notification_deliveries ADD COLUMN channel TEXT NOT NULL DEFAULT 'in-app'",
  "ALTER TABLE notification_deliveries ADD COLUMN template_type TEXT NOT NULL DEFAULT 'general'",
  "ALTER TABLE notification_deliveries ADD COLUMN subject TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE notification_deliveries ADD COLUMN body TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE notification_deliveries ADD COLUMN status TEXT NOT NULL DEFAULT 'simulated'",
  "ALTER TABLE notification_deliveries ADD COLUMN provider_ref TEXT",
  "ALTER TABLE notification_deliveries ADD COLUMN error_message TEXT",
  "ALTER TABLE notification_deliveries ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1",
];
for (const stmt of notificationDeliveryColumns) {
  try {
    db.exec(stmt);
  } catch {
    // Column already exists.
  }
}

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
  CREATE TABLE IF NOT EXISTS wards (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    lga TEXT NOT NULL DEFAULT 'Ushongo',
    state TEXT NOT NULL DEFAULT 'Benue',
    lat REAL NOT NULL,
    lng REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS communities (
    id TEXT PRIMARY KEY,
    ward_name TEXT NOT NULL REFERENCES wards(name) ON DELETE CASCADE,
    name TEXT NOT NULL,
    UNIQUE(ward_name, name)
  );
  CREATE TABLE IF NOT EXISTS cooperatives (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    ward TEXT NOT NULL,
    community TEXT NOT NULL,
    leader_name TEXT NOT NULL,
    leader_phone TEXT,
    member_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Pending Review','Suspended')),
    notes TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS field_officers (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT,
    assigned_wards_json TEXT NOT NULL DEFAULT '[]',
    assigned_communities_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS field_visits (
    id TEXT PRIMARY KEY,
    officer_id TEXT NOT NULL REFERENCES field_officers(id) ON DELETE CASCADE,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    farm_id TEXT,
    visit_type TEXT NOT NULL DEFAULT 'Verification inspection',
    outcome TEXT NOT NULL,
    follow_up_action TEXT,
    notes TEXT,
    visited_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS field_visits_farmer_idx ON field_visits(farmer_id);
  CREATE TABLE IF NOT EXISTS duplicate_candidates (
    id TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    matched_farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    match_reason TEXT NOT NULL,
    confidence TEXT NOT NULL DEFAULT 'Medium' CHECK (confidence IN ('High','Medium','Low')),
    status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (status IN ('Pending Review','Confirmed Separate','Merged','Dismissed')),
    reviewed_by TEXT,
    review_note TEXT,
    created_at TEXT NOT NULL,
    reviewed_at TEXT,
    UNIQUE(farmer_id, matched_farmer_id)
  );
  CREATE TABLE IF NOT EXISTS farms (
    id TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    ward TEXT NOT NULL,
    community TEXT NOT NULL,
    size_hectares REAL NOT NULL,
    farming_type TEXT NOT NULL,
    crops_json TEXT NOT NULL DEFAULT '[]',
    season TEXT NOT NULL DEFAULT '2026 Wet Season',
    latitude REAL,
    longitude REAL,
    land_ownership TEXT DEFAULT 'Family / Community land',
    verification_status TEXT NOT NULL DEFAULT 'Not verified',
    notes TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS farms_farmer_idx ON farms(farmer_id);
  CREATE TABLE IF NOT EXISTS crop_livestock_records (
    id TEXT PRIMARY KEY,
    farm_id TEXT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    record_type TEXT NOT NULL CHECK (record_type IN ('Crop','Livestock')),
    item_name TEXT NOT NULL,
    season TEXT NOT NULL DEFAULT '2026 Wet Season',
    quantity_value REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'hectares',
    expected_yield TEXT,
    notes TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS crop_livestock_farm_idx ON crop_livestock_records(farm_id);
  CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    contact_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    ward TEXT NOT NULL,
    categories_json TEXT NOT NULL DEFAULT '[]',
    verification_status TEXT NOT NULL DEFAULT 'Pending Verification' CHECK (verification_status IN ('Pending Verification','Verified','Suspended')),
    notes TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inventory_items (
    id TEXT PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    unit TEXT NOT NULL,
    warehouse_location TEXT NOT NULL,
    programme TEXT,
    supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
    quantity_received REAL NOT NULL DEFAULT 0,
    quantity_allocated REAL NOT NULL DEFAULT 0,
    quantity_issued REAL NOT NULL DEFAULT 0,
    current_balance REAL NOT NULL DEFAULT 0,
    reorder_level REAL NOT NULL DEFAULT 25,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inventory_movements (
    id TEXT PRIMARY KEY,
    inventory_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('Stock Received','Programme Allocation','Issued / Distributed','Adjustment','Returned')),
    quantity REAL NOT NULL,
    source_or_destination TEXT NOT NULL,
    reference TEXT,
    reason TEXT,
    recorded_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS inventory_movements_item_idx ON inventory_movements(inventory_id);
  CREATE TABLE IF NOT EXISTS allocations (
    id TEXT PRIMARY KEY,
    beneficiary_id TEXT NOT NULL REFERENCES beneficiaries(id) ON DELETE CASCADE,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    programme TEXT NOT NULL,
    inventory_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    item_name TEXT NOT NULL,
    allocated_quantity REAL NOT NULL,
    unit TEXT NOT NULL,
    distribution_point TEXT NOT NULL,
    supplier_or_officer TEXT NOT NULL,
    expected_date TEXT,
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Partially Collected','Collected','Uncollected','Cancelled','Disputed')),
    override_reason TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS allocations_farmer_idx ON allocations(farmer_id);
  CREATE TABLE IF NOT EXISTS collection_records (
    id TEXT PRIMARY KEY,
    allocation_id TEXT NOT NULL REFERENCES allocations(id) ON DELETE CASCADE,
    beneficiary_id TEXT NOT NULL REFERENCES beneficiaries(id) ON DELETE CASCADE,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    collected_quantity REAL NOT NULL,
    unit TEXT NOT NULL,
    confirmation_method TEXT NOT NULL CHECK (confirmation_method IN ('Farmer Portal','Officer Sign-off','Paper Receipt','Cooperative Representative')),
    receipt_reference TEXT NOT NULL UNIQUE,
    collected_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Collected' CHECK (status IN ('Collected','Partial','Disputed','Corrected')),
    notes TEXT,
    recorded_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS collection_records_alloc_idx ON collection_records(allocation_id);
  CREATE TABLE IF NOT EXISTS notification_deliveries (
    id TEXT PRIMARY KEY,
    farmer_id TEXT REFERENCES farmers(id) ON DELETE SET NULL,
    recipient TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('in-app','email','sms')),
    template_type TEXT NOT NULL DEFAULT 'general',
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('sent','accepted','simulated','failed')),
    provider_ref TEXT,
    error_message TEXT,
    attempts INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS notification_deliveries_farmer_idx ON notification_deliveries(farmer_id);
  CREATE TABLE IF NOT EXISTS marketplace_listings (
    id TEXT PRIMARY KEY,
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    cooperative_id TEXT REFERENCES cooperatives(id) ON DELETE SET NULL,
    seller_display_name TEXT NOT NULL,
    ward TEXT NOT NULL,
    community TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    quantity_available REAL NOT NULL,
    unit TEXT NOT NULL,
    price_ngn REAL NOT NULL,
    availability_status TEXT NOT NULL DEFAULT 'Available' CHECK (availability_status IN ('Available','Limited','Sold Out')),
    moderation_status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (moderation_status IN ('Pending Review','Approved','Rejected','Flagged')),
    moderation_note TEXT,
    moderated_by TEXT,
    image_key TEXT DEFAULT 'yam',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS marketplace_moderation_idx ON marketplace_listings(moderation_status);
  CREATE TABLE IF NOT EXISTS marketplace_inquiries (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES marketplace_listings(id) ON DELETE CASCADE,
    buyer_name TEXT NOT NULL,
    buyer_contact TEXT NOT NULL,
    requested_quantity TEXT NOT NULL,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Forwarded','Closed')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS email_otps (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'farmer_registration',
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    consumed_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS email_otps_email_idx ON email_otps(email, purpose);
`);

const deliveryTableInfo = db.prepare("PRAGMA table_info(notification_deliveries)").all();
const legacyNotificationId = deliveryTableInfo.find((column) => column.name === "notification_id");
if (legacyNotificationId?.notnull) {
  const hasNotificationEvents = Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notification_events'").get(),
  );
  const eventJoin = hasNotificationEvents
    ? "LEFT JOIN notification_events e ON e.id = d.notification_id"
    : "";
  const eventSubject = hasNotificationEvents
    ? "COALESCE(NULLIF(d.subject, ''), e.subject, '')"
    : "COALESCE(d.subject, '')";
  const eventBody = hasNotificationEvents
    ? "COALESCE(NULLIF(d.body, ''), e.body, '')"
    : "COALESCE(d.body, '')";

  db.pragma("foreign_keys = OFF");
  try {
    db.exec(`
      CREATE TABLE notification_deliveries_v2 (
        id TEXT PRIMARY KEY,
        farmer_id TEXT REFERENCES farmers(id) ON DELETE SET NULL,
        recipient TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('in-app','email','sms')),
        template_type TEXT NOT NULL DEFAULT 'general',
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('sent','accepted','simulated','failed')),
        provider_ref TEXT,
        error_message TEXT,
        attempts INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO notification_deliveries_v2
        (id, farmer_id, recipient, channel, template_type, subject, body, status, provider_ref, error_message, attempts, created_at, updated_at)
      SELECT d.id, d.farmer_id,
             COALESCE(NULLIF(d.recipient, ''), d.destination, ''),
             CASE WHEN d.channel = 'assisted' THEN 'in-app' ELSE d.channel END,
             d.template_type, ${eventSubject}, ${eventBody},
             CASE
               WHEN d.status IN ('sent','accepted','simulated','failed') THEN d.status
               WHEN d.status = 'delivered' THEN 'sent'
               ELSE 'failed'
             END,
             COALESCE(d.provider_ref, d.provider_message_id),
             COALESCE(d.error_message, d.last_error),
             d.attempts, d.created_at, d.updated_at
      FROM notification_deliveries d
      ${eventJoin};
      DROP TABLE notification_deliveries;
      ALTER TABLE notification_deliveries_v2 RENAME TO notification_deliveries;
      CREATE INDEX notification_deliveries_farmer_idx ON notification_deliveries(farmer_id);
    `);
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

if (fs.existsSync(databasePath)) {
  try {
    fs.chmodSync(databasePath, 0o600);
  } catch {
    // Ignore permission changes on platforms where chmod is restricted
  }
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
  "ALTER TABLE farmers ADD COLUMN ward TEXT",
  "ALTER TABLE farmers ADD COLUMN registration_source TEXT DEFAULT 'self-registration'",
  "ALTER TABLE farmers ADD COLUMN cooperative_id TEXT",
  "ALTER TABLE farmers ADD COLUMN cooperative_name TEXT",
  "ALTER TABLE farmers ADD COLUMN gender TEXT",
  "ALTER TABLE farmers ADD COLUMN is_test_record INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE farmers ADD COLUMN updated_at TEXT",
  "ALTER TABLE farmers ADD COLUMN updated_by TEXT",
  "ALTER TABLE farmer_verifications ADD COLUMN evidence_ref TEXT",
  "ALTER TABLE farmer_verifications ADD COLUMN cooperative_confirmation TEXT",
];
for (const stmt of applicationMigrations) {
  try {
    db.exec(stmt);
  } catch {
    // Column already exists
  }
}

// Allow nullable user emails for rural/assisted farmer profiles when needed
try {
  const usersInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (usersInfo?.sql && usersInfo.sql.includes("email TEXT UNIQUE")) {
    // Already nullable by default in SQLite unless NOT NULL is present
  }
} catch {
  // Ignore schema introspection issues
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

// Seed standardised Ushongo LGA wards and communities (reference master data, zero fabricated farmer records)
const wardCount = db.prepare("SELECT COUNT(*) AS count FROM wards").get().count;
if (wardCount === 0) {
  const insertWard = db.prepare("INSERT OR IGNORE INTO wards (code, name, lga, state, lat, lng) VALUES (?, ?, 'Ushongo', 'Benue', ?, ?)");
  const insertCommunity = db.prepare("INSERT OR IGNORE INTO communities (id, ward_name, name) VALUES (?, ?, ?)");
  for (const w of USHONGO_WARDS) {
    insertWard.run(w.code, w.name, w.lat, w.lng);
    for (const c of w.communities) {
      insertCommunity.run(`${w.code}-${c.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, w.name, c);
    }
  }
}

// Backfill ward and initial farm row for any pre-existing farmer lacking a farm record
const existingFarmersWithoutFarms = db.prepare(`
  SELECT f.* FROM farmers f
  WHERE NOT EXISTS (SELECT 1 FROM farms fm WHERE fm.farmer_id = f.id)
`).all();
for (const row of existingFarmersWithoutFarms) {
  const inferredWard = row.ward || findWardByCommunityOrName(null, row.community)?.name || findWardByCommunityOrName(null, row.farm_location)?.name || "Lessel";
  const wardMeta = findWardByCommunityOrName(inferredWard, row.community);
  if (!row.ward) {
    db.prepare("UPDATE farmers SET ward = ? WHERE id = ?").run(inferredWard, row.id);
  }
  const farmId = `FRM-${row.id.replace(/[^A-Z0-9]/gi, "").slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`;
  db.prepare(`
    INSERT INTO farms (id, farmer_id, name, ward, community, size_hectares, farming_type, crops_json, season, latitude, longitude, verification_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026 Wet Season', ?, ?, ?, ?)
  `).run(
    farmId,
    row.id,
    `${row.community} Primary Farm`,
    inferredWard,
    row.community,
    row.farm_size,
    row.farming_type,
    row.crops_json,
    wardMeta?.lat ?? 7.082,
    wardMeta?.lng ?? 9.261,
    row.verification,
    new Date().toISOString(),
  );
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

export function getFarmer(farmerId) {
  const row = db.prepare(`
    SELECT f.*, u.email,
      (SELECT COUNT(*) FROM farms fm WHERE fm.farmer_id = f.id) AS farm_count
    FROM farmers f JOIN users u ON u.id = f.user_id WHERE f.id = ?
  `).get(farmerId);
  return row ? mapFarmer(row) : null;
}

export function mapFarmer(row) {
  const ward = row.ward || findWardByCommunityOrName(null, row.community)?.name || "Lessel";
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    ward,
    community: row.community,
    farmLocation: row.farm_location,
    farmSize: row.farm_size,
    farmingType: row.farming_type,
    crops: JSON.parse(row.crops_json || "[]"),
    farms: Number(row.farm_count ?? 1),
    registrationSource: row.registration_source || "self-registration",
    cooperativeId: row.cooperative_id || null,
    cooperativeName: row.cooperative_name || null,
    gender: row.gender || null,
    isTestRecord: Boolean(row.is_test_record),
    verification: row.verification,
    joined: row.joined,
    updatedAt: row.updated_at || null,
    updatedBy: row.updated_by || null,
  };
}

export function listFarmers() {
  return db.prepare(`
    SELECT f.*, u.email,
      (SELECT COUNT(*) FROM farms fm WHERE fm.farmer_id = f.id) AS farm_count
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
