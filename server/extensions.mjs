import { randomUUID } from "node:crypto";
import { db, formatDateTime, formatShortDate, getFarmer, pushFarmerNotification, pushStaffNotification, recordAudit } from "./database.mjs";
import { dispatchChannelNotification } from "./notifications.mjs";
import { hashFarmerPassword } from "./passwords.mjs";
import {
  MARKETPLACE_CATEGORIES,
  REGISTRATION_SOURCES,
  USHONGO_WARDS,
  VERIFICATION_STATUSES,
  findWardByCommunityOrName,
} from "./ushongoData.mjs";

function cleanText(value, maxLength = 140) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function requiredText(value, label, maxLength = 140) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw Object.assign(new Error(`${label} is required and must be at most ${maxLength} characters.`), { status: 400 });
  }
  return value.trim();
}

function optionalText(value, maxLength = 600) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw Object.assign(new Error(`Text must be at most ${maxLength} characters.`), { status: 400 });
  }
  return trimmed;
}

function normalizePhone(phone) {
  return String(phone || "").replace(/\D/g, "");
}

function isValidNigerianOrIntlPhone(digits) {
  return digits.length >= 10 && digits.length <= 15;
}

export function getOfficerScope(auth) {
  if (!auth || auth.role === "admin") return { restricted: false, officer: null, wards: [] };
  const officer = db.prepare(`
    SELECT * FROM field_officers
    WHERE (user_id = ? OR email = ? COLLATE NOCASE) AND status = 'Active'
  `).get(auth.user_id, auth.email || "");
  if (!officer) return { restricted: false, officer: null, wards: [] };
  const wards = JSON.parse(officer.assigned_wards_json || "[]");
  return { restricted: wards.length > 0, officer, wards };
}

export function assertWardAccess(auth, ward) {
  const scope = getOfficerScope(auth);
  if (!scope.restricted) return;
  if (!ward || !scope.wards.some((w) => w.toLowerCase() === String(ward).toLowerCase())) {
    throw Object.assign(
      new Error(`Access restricted: your field-officer assignment covers ${scope.wards.join(", ")} only.`),
      { status: 403 },
    );
  }
}

export function scanDuplicateCandidatesForFarmer(farmerId) {
  const target = db.prepare("SELECT * FROM farmers WHERE id = ?").get(farmerId);
  if (!target) return [];
  const others = db.prepare("SELECT * FROM farmers WHERE id != ? AND verification != 'Suspended'").all(farmerId);
  const flagged = [];
  const targetFirst = target.name.trim().toLowerCase().split(/\s+/)[0] || "";
  const targetLast = target.name.trim().toLowerCase().split(/\s+/).pop() || "";

  for (const other of others) {
    const reasons = [];
    let confidence = "Medium";
    if (other.name.trim().toLowerCase() === target.name.trim().toLowerCase()) {
      reasons.push("Exact full name match");
      confidence = "High";
    } else if (
      targetFirst &&
      targetLast &&
      other.name.trim().toLowerCase().includes(targetFirst) &&
      other.name.trim().toLowerCase().includes(targetLast) &&
      (other.ward || "").toLowerCase() === (target.ward || "").toLowerCase()
    ) {
      reasons.push("Similar name in same ward");
    }
    if (
      target.phone_normalized &&
      other.phone_normalized &&
      target.phone_normalized.slice(-9) === other.phone_normalized.slice(-9)
    ) {
      reasons.push("Matching trailing phone digits");
      confidence = "High";
    }
    if (reasons.length === 0) continue;

    const existing = db.prepare(`
      SELECT id FROM duplicate_candidates
      WHERE (farmer_id = ? AND matched_farmer_id = ?) OR (farmer_id = ? AND matched_farmer_id = ?)
    `).get(farmerId, other.id, other.id, farmerId);
    if (existing) continue;

    const dupId = `DUP-${randomUUID().slice(0, 8).toUpperCase()}`;
    db.prepare(`
      INSERT INTO duplicate_candidates (id, farmer_id, matched_farmer_id, match_reason, confidence, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'Pending Review', ?)
    `).run(dupId, farmerId, other.id, reasons.join(" · "), confidence, new Date().toISOString());
    flagged.push(dupId);
  }
  return flagged;
}

export function registerExtensionRoutes(app, { requestUser, requireRole, enforceLimit }) {
  // ── Standardised Location Metadata ─────────────────────────────────────────
  app.get("/api/meta/locations", (_req, res) => {
    const wards = db.prepare("SELECT code, name, lga, state, lat, lng FROM wards ORDER BY code ASC").all();
    const communities = db.prepare("SELECT id, ward_name AS ward, name FROM communities ORDER BY ward_name ASC, name ASC").all();
    const cooperatives = db.prepare("SELECT id, code, name, ward, community, status FROM cooperatives WHERE status = 'Active' ORDER BY name ASC").all();
    res.json({
      wards: wards.length > 0 ? wards : USHONGO_WARDS.map((w) => ({ code: w.code, name: w.name, lga: "Ushongo", state: "Benue", lat: w.lat, lng: w.lng })),
      communities,
      cooperatives,
      registrationSources: REGISTRATION_SOURCES,
      verificationStatuses: VERIFICATION_STATUSES,
      marketplaceCategories: MARKETPLACE_CATEGORIES,
    });
  });

  // ── Public Gateway Endpoints (Strictly Zero PII, No Test Data) ─────────────
  app.get("/api/public/overview", (_req, res) => {
    const realFarmerWhere = "COALESCE(is_test_record, 0) = 0";
    const totalFarmers = db.prepare(`SELECT COUNT(*) AS c FROM farmers WHERE ${realFarmerWhere}`).get().c;
    const verifiedFarmers = db.prepare(`SELECT COUNT(*) AS c FROM farmers WHERE ${realFarmerWhere} AND verification = 'Verified'`).get().c;
    const totalHectares = db.prepare(`
      SELECT COALESCE(SUM(fm.size_hectares), 0) AS total
      FROM farms fm JOIN farmers f ON f.id = fm.farmer_id
      WHERE COALESCE(f.is_test_record, 0) = 0
    `).get().total;
    const wardsCovered = db.prepare(`
      SELECT COUNT(DISTINCT COALESCE(ward, community)) AS c FROM farmers WHERE ${realFarmerWhere}
    `).get().c;
    const activeProgrammes = db.prepare("SELECT COUNT(*) AS c FROM programmes WHERE status IN ('Active','Closing soon','Published')").get().c;
    const completedCollections = db.prepare("SELECT COUNT(*) AS c FROM collection_records WHERE status IN ('Collected','Corrected')").get().c;
    const approvedListings = db.prepare("SELECT COUNT(*) AS c FROM marketplace_listings WHERE moderation_status = 'Approved'").get().c;
    const incompleteRecords = db.prepare(`
      SELECT COUNT(*) AS c FROM farmers
      WHERE ${realFarmerWhere} AND (ward IS NULL OR ward = '' OR verification IN ('Not verified','Pending verification'))
    `).get().c;
    const programmes = db.prepare(`
      SELECT name, category, period, status, beneficiary_limit
      FROM programmes
      WHERE status IN ('Published','Active','Closing soon','Completed')
      ORDER BY rowid DESC LIMIT 6
    `).all();
    const wardBreakdown = db.prepare(`
      SELECT COALESCE(ward, 'Unspecified') AS ward,
             COUNT(*) AS farmers,
             SUM(CASE WHEN verification = 'Verified' THEN 1 ELSE 0 END) AS verified
      FROM farmers
      WHERE ${realFarmerWhere}
      GROUP BY COALESCE(ward, 'Unspecified')
      ORDER BY farmers DESC
    `).all();

    res.json({
      totals: {
        totalFarmers,
        verifiedFarmers,
        totalHectares: Number(Number(totalHectares || 0).toFixed(2)),
        wardsCovered,
        totalWards: USHONGO_WARDS.length,
        activeProgrammes,
        completedCollections,
        approvedListings,
        incompleteRecords,
      },
      programmes: programmes.map((p) => ({
        name: p.name,
        category: p.category,
        period: p.period,
        status: p.status,
        beneficiaryLimit: p.beneficiary_limit ?? null,
      })),
      wardBreakdown,
      refreshedAt: new Date().toISOString(),
    });
  });

  app.get("/api/public/marketplace", (req, res) => {
    const category = cleanText(req.query.category, 80);
    const ward = cleanText(req.query.ward, 80);
    const search = cleanText(req.query.q, 80).toLowerCase();

    const rows = db.prepare(`
      SELECT id, seller_display_name, ward, community, category, title, description,
             quantity_available, unit, price_ngn, availability_status, image_key, created_at
      FROM marketplace_listings
      WHERE moderation_status = 'Approved'
      ORDER BY updated_at DESC
    `).all();

    const filtered = rows.filter((r) => {
      if (category && category !== "All Categories" && r.category !== category) return false;
      if (ward && ward !== "All Wards" && r.ward !== ward) return false;
      if (search && !`${r.title} ${r.description} ${r.category} ${r.ward} ${r.community}`.toLowerCase().includes(search)) return false;
      return true;
    });

    const categoryCounts = Object.fromEntries(
      MARKETPLACE_CATEGORIES.map((cat) => [cat, rows.filter((r) => r.category === cat).length]),
    );

    res.json({
      listings: filtered.map((r) => ({
        id: r.id,
        sellerDisplayName: r.seller_display_name,
        ward: r.ward,
        community: r.community,
        category: r.category,
        title: r.title,
        description: r.description,
        quantityAvailable: r.quantity_available,
        unit: r.unit,
        priceNgn: r.price_ngn,
        availabilityStatus: r.availability_status,
        imageKey: r.image_key || "yam",
        createdAt: formatShortDate(new Date(r.created_at)),
      })),
      categoryCounts,
    });
  });

  app.post("/api/public/marketplace/:id/inquiries", (req, res) => {
    if (!enforceLimit(req, res, "market-inquiry", 10, 60 * 60 * 1000)) return;
    const listing = db.prepare("SELECT id, title, farmer_id FROM marketplace_listings WHERE id = ? AND moderation_status = 'Approved'").get(req.params.id);
    if (!listing) return res.status(404).json({ error: "Approved marketplace listing not found." });

    const buyerName = requiredText(req.body?.buyerName, "Your name", 120);
    const buyerContact = requiredText(req.body?.buyerContact, "Phone or email", 120);
    const requestedQuantity = requiredText(req.body?.requestedQuantity, "Requested quantity", 80);
    const message = optionalText(req.body?.message, 500);
    const id = `INQ-${randomUUID().slice(0, 8).toUpperCase()}`;

    db.prepare(`
      INSERT INTO marketplace_inquiries (id, listing_id, buyer_name, buyer_contact, requested_quantity, message, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'Open', ?)
    `).run(id, listing.id, buyerName, buyerContact, requestedQuantity, message, new Date().toISOString());

    pushStaffNotification("action", "Marketplace buyer inquiry", `${buyerName} requested ${requestedQuantity} for "${listing.title}".`, "Marketplace");
    pushFarmerNotification(listing.farmer_id, "info", "Marketplace buyer inquiry", `A moderated buyer inquiry (${id}) was logged for "${listing.title}" (${requestedQuantity}). An administrator will coordinate contact.`);
    recordAudit({ actor: buyerName, actorRole: "public", action: "MARKETPLACE_INQUIRY", resource: "MarketplaceListing", resourceId: listing.id, detail: `${requestedQuantity} · ${buyerName}`, ipAddress: req.ip });

    res.status(201).json({ ok: true, id });
  });

  app.post("/api/public/contact", (req, res) => {
    if (!enforceLimit(req, res, "public-contact", 8, 60 * 60 * 1000)) return;
    const name = requiredText(req.body?.name, "Name", 120);
    const email = requiredText(req.body?.email, "Email", 180);
    const subject = requiredText(req.body?.subject, "Subject", 160);
    const message = requiredText(req.body?.message, "Message", 1000);
    pushStaffNotification("info", `Public inquiry: ${subject}`, `From ${name} (${email}): ${message.slice(0, 220)}`, "Notifications");
    recordAudit({ actor: email, actorRole: "public", action: "PUBLIC_CONTACT", resource: "Contact", resourceId: subject, detail: `${name}: ${message.slice(0, 120)}`, ipAddress: req.ip });
    res.status(201).json({ ok: true });
  });

  // ── Phase 1: Farmer Detail, Profile Editing, Duplicates & Import ───────────
  app.get("/api/admin/farmers/:id/detail", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const farmer = getFarmer(req.params.id);
      if (!farmer) return res.status(404).json({ error: "Farmer record was not found." });
      assertWardAccess(req.auth, farmer.ward);

      const verifications = db.prepare(`
        SELECT * FROM farmer_verifications WHERE farmer_id = ? ORDER BY created_at DESC
      `).all(farmer.id).map((v) => ({
        id: v.id,
        verificationType: v.verification_type,
        status: v.status,
        note: v.note,
        evidenceRef: v.evidence_ref,
        cooperativeConfirmation: v.cooperative_confirmation,
        officerEmail: v.officer_email,
        createdAt: formatDateTime(v.created_at),
      }));

      const farms = db.prepare("SELECT * FROM farms WHERE farmer_id = ? ORDER BY created_at DESC").all(farmer.id).map((f) => ({
        id: f.id,
        farmerId: f.farmer_id,
        name: f.name,
        ward: f.ward,
        community: f.community,
        sizeHectares: f.size_hectares,
        farmingType: f.farming_type,
        crops: JSON.parse(f.crops_json || "[]"),
        season: f.season,
        latitude: f.latitude,
        longitude: f.longitude,
        landOwnership: f.land_ownership,
        verificationStatus: f.verification_status,
        notes: f.notes,
        createdAt: formatDateTime(f.created_at),
      }));

      const cropRecords = db.prepare("SELECT * FROM crop_livestock_records WHERE farmer_id = ? ORDER BY created_at DESC").all(farmer.id);
      const applications = db.prepare("SELECT * FROM applications WHERE farmer_id = ? ORDER BY rowid DESC").all(farmer.id);
      const beneficiaries = db.prepare("SELECT * FROM beneficiaries WHERE farmer_id = ? ORDER BY rowid DESC").all(farmer.id);
      const allocations = db.prepare("SELECT * FROM allocations WHERE farmer_id = ? ORDER BY created_at DESC").all(farmer.id);
      const collections = db.prepare("SELECT * FROM collection_records WHERE farmer_id = ? ORDER BY created_at DESC").all(farmer.id);
      const fieldVisits = db.prepare(`
        SELECT fv.*, fo.name AS officer_name
        FROM field_visits fv LEFT JOIN field_officers fo ON fo.id = fv.officer_id
        WHERE fv.farmer_id = ? ORDER BY fv.visited_at DESC
      `).all(farmer.id);
      const duplicates = db.prepare(`
        SELECT * FROM duplicate_candidates WHERE farmer_id = ? OR matched_farmer_id = ? ORDER BY created_at DESC
      `).all(farmer.id, farmer.id);

      res.json({
        farmer,
        verifications,
        farms,
        cropRecords,
        applications,
        beneficiaries,
        allocations,
        collections,
        fieldVisits,
        duplicates,
      });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/admin/farmers/:id", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const existing = getFarmer(req.params.id);
      if (!existing) return res.status(404).json({ error: "Farmer record was not found." });
      assertWardAccess(req.auth, existing.ward);

      const nextName = req.body?.name ? requiredText(req.body.name, "Full name", 120) : existing.name;
      const nextPhone = req.body?.phone ? requiredText(req.body.phone, "Phone", 32) : existing.phone;
      const nextPhoneNorm = normalizePhone(nextPhone);
      if (!isValidNigerianOrIntlPhone(nextPhoneNorm)) {
        return res.status(400).json({ error: "Phone number must contain 10 to 15 digits." });
      }
      const nextWard = req.body?.ward ? requiredText(req.body.ward, "Ward", 80) : existing.ward;
      const nextCommunity = req.body?.community ? requiredText(req.body.community, "Community", 100) : existing.community;
      const nextFarmLocation = req.body?.farmLocation ? requiredText(req.body.farmLocation, "Farm location", 120) : (existing.farmLocation || nextCommunity);
      const nextFarmSize = req.body?.farmSize !== undefined ? Number(req.body.farmSize) : existing.farmSize;
      if (!Number.isFinite(nextFarmSize) || nextFarmSize <= 0) {
        return res.status(400).json({ error: "Farm size must be greater than zero." });
      }
      const nextFarmingType = req.body?.farmingType ? requiredText(req.body.farmingType, "Farming type", 80) : existing.farmingType;
      const rawCrops = req.body?.crops !== undefined
        ? (Array.isArray(req.body.crops) ? req.body.crops : String(req.body.crops).split(","))
        : (existing.crops || []);
      const nextCrops = [...new Set(rawCrops.map((c) => String(c).trim()).filter(Boolean))];
      const nextSource = REGISTRATION_SOURCES.includes(req.body?.registrationSource)
        ? req.body.registrationSource
        : existing.registrationSource;
      const nextGender = req.body?.gender !== undefined ? optionalText(req.body.gender, 30) : existing.gender;
      const nextCoopId = req.body?.cooperativeId !== undefined ? optionalText(req.body.cooperativeId, 64) : existing.cooperativeId;
      const coopRow = nextCoopId ? db.prepare("SELECT name FROM cooperatives WHERE id = ?").get(nextCoopId) : null;
      const nextCoopName = nextCoopId ? (coopRow?.name || existing.cooperativeName) : null;
      const nextIsTest = req.body?.isTestRecord !== undefined ? (req.body.isTestRecord ? 1 : 0) : (existing.isTestRecord ? 1 : 0);

      const userRow = db.prepare("SELECT user_id FROM farmers WHERE id = ?").get(existing.id);
      const dupPhone = db.prepare("SELECT 1 FROM users WHERE phone_normalized = ? AND id != ?").get(nextPhoneNorm, userRow.user_id);
      if (dupPhone) return res.status(409).json({ error: "Another account already uses that phone number." });

      const now = new Date().toISOString();
      db.transaction(() => {
        db.prepare("UPDATE users SET phone = ?, phone_normalized = ? WHERE id = ?").run(nextPhone, nextPhoneNorm, userRow.user_id);
        db.prepare(`
          UPDATE farmers
          SET name = ?, phone = ?, phone_normalized = ?, ward = ?, community = ?, farm_location = ?,
              farm_size = ?, farming_type = ?, crops_json = ?, registration_source = ?,
              cooperative_id = ?, cooperative_name = ?, gender = ?, is_test_record = ?,
              updated_at = ?, updated_by = ?
          WHERE id = ?
        `).run(
          nextName, nextPhone, nextPhoneNorm, nextWard, nextCommunity, nextFarmLocation,
          nextFarmSize, nextFarmingType, JSON.stringify(nextCrops), nextSource,
          nextCoopId, nextCoopName, nextGender, nextIsTest,
          now, req.auth.email, existing.id,
        );
      })();

      scanDuplicateCandidatesForFarmer(existing.id);
      recordAudit({
        actor: req.auth.email,
        actorRole: req.auth.role,
        action: "UPDATE_FARMER_PROFILE",
        resource: "Farmer",
        resourceId: existing.id,
        detail: `${nextName} · Ward: ${nextWard} · Community: ${nextCommunity}`,
        ipAddress: req.ip,
      });

      res.json({ farmer: getFarmer(existing.id) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/duplicates", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const rows = db.prepare(`
      SELECT dc.*,
             f1.name AS farmer_name, f1.phone AS farmer_phone, f1.ward AS farmer_ward, f1.community AS farmer_community, f1.verification AS farmer_verification,
             f2.name AS matched_name, f2.phone AS matched_phone, f2.ward AS matched_ward, f2.community AS matched_community, f2.verification AS matched_verification
      FROM duplicate_candidates dc
      JOIN farmers f1 ON f1.id = dc.farmer_id
      JOIN farmers f2 ON f2.id = dc.matched_farmer_id
      ORDER BY CASE WHEN dc.status = 'Pending Review' THEN 0 ELSE 1 END, dc.created_at DESC
    `).all();
    res.json({
      duplicates: rows.map((r) => ({
        id: r.id,
        farmerId: r.farmer_id,
        farmerName: r.farmer_name,
        farmerPhone: r.farmer_phone,
        farmerWard: r.farmer_ward,
        farmerCommunity: r.farmer_community,
        farmerVerification: r.farmer_verification,
        matchedFarmerId: r.matched_farmer_id,
        matchedName: r.matched_name,
        matchedPhone: r.matched_phone,
        matchedWard: r.matched_ward,
        matchedCommunity: r.matched_community,
        matchedVerification: r.matched_verification,
        matchReason: r.match_reason,
        confidence: r.confidence,
        status: r.status,
        reviewedBy: r.reviewed_by,
        reviewNote: r.review_note,
        createdAt: formatDateTime(r.created_at),
      })),
    });
  });

  app.patch("/api/admin/duplicates/:id", requestUser, requireRole("admin", "staff"), (req, res) => {
    const allowed = ["Confirmed Separate", "Merged", "Dismissed"];
    const nextStatus = req.body?.status;
    if (!allowed.includes(nextStatus)) {
      return res.status(400).json({ error: "Choose Confirmed Separate, Merged, or Dismissed." });
    }
    if (nextStatus === "Merged" && req.auth.role !== "admin") {
      return res.status(403).json({ error: "Only an LGA Administrator can mark duplicate profiles as merged." });
    }
    const existing = db.prepare("SELECT * FROM duplicate_candidates WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Duplicate candidate record not found." });

    const note = optionalText(req.body?.note, 400);
    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`
        UPDATE duplicate_candidates
        SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ?
        WHERE id = ?
      `).run(nextStatus, req.auth.email, note, now, existing.id);

      // Preserve history rather than deleting records when merged: suspend secondary record with audit note
      if (nextStatus === "Merged") {
        db.prepare("UPDATE farmers SET verification = 'Suspended', updated_at = ?, updated_by = ? WHERE id = ?")
          .run(now, req.auth.email, existing.matched_farmer_id);
        db.prepare(`
          INSERT INTO farmer_verifications (id, farmer_id, verification_type, status, note, officer_id, officer_email, created_at)
          VALUES (?, ?, 'Duplicate merge review', 'Suspended', ?, ?, ?, ?)
        `).run(
          `VER-${randomUUID().slice(0, 8).toUpperCase()}`,
          existing.matched_farmer_id,
          `Merged into primary profile ${existing.farmer_id}.${note ? ` ${note}` : ""}`,
          req.auth.user_id,
          req.auth.email,
          now,
        );
      }
    })();

    recordAudit({
      actor: req.auth.email,
      actorRole: req.auth.role,
      action: "RESOLVE_DUPLICATE_CANDIDATE",
      resource: "DuplicateCandidate",
      resourceId: existing.id,
      detail: `${existing.farmer_id} / ${existing.matched_farmer_id} -> ${nextStatus}`,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  app.post("/api/admin/farmers/import/preview", requestUser, requireRole("admin", "staff"), (req, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
    if (rows.length === 0) return res.status(400).json({ error: "Upload at least one row to preview." });

    const existingPhones = new Set(db.prepare("SELECT phone_normalized FROM users WHERE phone_normalized IS NOT NULL").all().map((r) => r.phone_normalized));
    const existingNames = new Set(db.prepare("SELECT LOWER(name) AS n FROM farmers").all().map((r) => r.n));
    const seenPhones = new Set();

    const preview = rows.map((raw, idx) => {
      const name = cleanText(raw.name, 120);
      const phone = cleanText(raw.phone, 32);
      const phoneNorm = normalizePhone(phone);
      const email = cleanText(raw.email, 180).toLowerCase();
      const wardInput = cleanText(raw.ward, 80);
      const community = cleanText(raw.community, 100);
      const resolvedWard = findWardByCommunityOrName(wardInput, community)?.name || wardInput;
      const farmSize = Number(raw.farmSize);
      const farmingType = cleanText(raw.farmingType, 80) || "Crop farming";
      const crops = String(raw.crops || "").split(",").map((c) => c.trim()).filter(Boolean);
      const registrationSource = REGISTRATION_SOURCES.includes(raw.registrationSource) ? raw.registrationSource : "assisted";

      const errors = [];
      const warnings = [];
      if (!name) errors.push("Missing name");
      if (!isValidNigerianOrIntlPhone(phoneNorm)) errors.push("Invalid phone (10–15 digits required)");
      if (!community) errors.push("Missing community");
      if (!resolvedWard) errors.push("Missing ward");
      if (!Number.isFinite(farmSize) || farmSize <= 0) errors.push("Farm size must be > 0");
      if (crops.length === 0) errors.push("At least one crop required");
      if (existingPhones.has(phoneNorm) || seenPhones.has(phoneNorm)) errors.push("Phone already exists");
      if (name && existingNames.has(name.toLowerCase())) warnings.push("Possible name duplicate (will flag for review)");
      if (phoneNorm) seenPhones.add(phoneNorm);

      return {
        rowNumber: idx + 1,
        name,
        phone,
        email,
        ward: resolvedWard,
        community,
        farmSize: Number.isFinite(farmSize) ? farmSize : 0,
        farmingType,
        crops,
        registrationSource,
        valid: errors.length === 0,
        errors,
        warnings,
      };
    });

    res.json({
      totalRows: preview.length,
      validCount: preview.filter((p) => p.valid).length,
      invalidCount: preview.filter((p) => !p.valid).length,
      warningCount: preview.filter((p) => p.warnings.length > 0).length,
      preview,
    });
  });

  app.post("/api/admin/farmers/import/commit", requestUser, requireRole("admin"), async (req, res, next) => {
    try {
      const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
      const temporaryPassword = typeof req.body?.initialPassword === "string" ? req.body.initialPassword : "";
      if (temporaryPassword.length < 6 || temporaryPassword.length > 8) {
        return res.status(400).json({ error: "Choose a 6–8 character temporary password for imported farmer accounts (must be changed on first sign-in)." });
      }
      const credentials = await hashFarmerPassword(temporaryPassword);
      let highest = db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id, 10) AS INTEGER)), 0) AS m FROM farmers WHERE id LIKE 'ASMS-USH-%'").get().m || 0;

      const createdIds = [];
      const skipped = [];
      const nowIso = new Date().toISOString();
      const joined = formatShortDate();

      for (const raw of rows) {
        const name = cleanText(raw.name, 120);
        const phone = cleanText(raw.phone, 32);
        const phoneNorm = normalizePhone(phone);
        const ward = findWardByCommunityOrName(cleanText(raw.ward, 80), cleanText(raw.community, 100))?.name || cleanText(raw.ward, 80);
        const community = cleanText(raw.community, 100);
        const farmSize = Number(raw.farmSize);
        const farmingType = cleanText(raw.farmingType, 80) || "Crop farming";
        const crops = Array.isArray(raw.crops) ? raw.crops : String(raw.crops || "").split(",").map((c) => c.trim()).filter(Boolean);
        const email = cleanText(raw.email, 180).toLowerCase() || null;
        const source = REGISTRATION_SOURCES.includes(raw.registrationSource) ? raw.registrationSource : "assisted";

        if (!name || !isValidNigerianOrIntlPhone(phoneNorm) || !ward || !community || !Number.isFinite(farmSize) || farmSize <= 0 || crops.length === 0) {
          skipped.push({ name: name || "Unnamed", reason: "Validation failed" });
          continue;
        }
        if (db.prepare("SELECT 1 FROM users WHERE phone_normalized = ?").get(phoneNorm)) {
          skipped.push({ name, reason: "Duplicate phone" });
          continue;
        }
        if (email && db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE").get(email)) {
          skipped.push({ name, reason: "Duplicate email" });
          continue;
        }

        highest += 1;
        const farmerId = `ASMS-USH-${String(highest).padStart(6, "0")}`;
        const userId = randomUUID();
        const wardMeta = findWardByCommunityOrName(ward, community);

        db.transaction(() => {
          db.prepare(`
            INSERT INTO users (id, role, email, phone, phone_normalized, farmer_id, password_salt, password_hash, must_change_password)
            VALUES (?, 'farmer', ?, ?, ?, ?, ?, ?, 1)
          `).run(userId, email, phone, phoneNorm, farmerId, credentials.salt, credentials.hash);
          db.prepare(`
            INSERT INTO farmers (id, user_id, name, phone, phone_normalized, ward, community, farm_location, farm_size, farming_type, crops_json, registration_source, verification, joined, updated_at, updated_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending verification', ?, ?, ?)
          `).run(farmerId, userId, name, phone, phoneNorm, ward, community, community, farmSize, farmingType, JSON.stringify(crops), source, joined, nowIso, req.auth.email);
          db.prepare(`
            INSERT INTO farms (id, farmer_id, name, ward, community, size_hectares, farming_type, crops_json, season, latitude, longitude, verification_status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026 Wet Season', ?, ?, 'Pending verification', ?)
          `).run(`FRM-${farmerId.slice(-6)}-01`, farmerId, `${community} Farm`, ward, community, farmSize, farmingType, JSON.stringify(crops), wardMeta?.lat ?? 7.082, wardMeta?.lng ?? 9.261, nowIso);
        })();
        scanDuplicateCandidatesForFarmer(farmerId);
        createdIds.push(farmerId);
      }

      recordAudit({
        actor: req.auth.email,
        actorRole: req.auth.role,
        action: "IMPORT_FARMERS_BATCH",
        resource: "Farmer",
        resourceId: `${createdIds.length} imported`,
        detail: `Imported ${createdIds.length}, skipped ${skipped.length}`,
        ipAddress: req.ip,
      });

      res.status(201).json({ importedCount: createdIds.length, skippedCount: skipped.length, createdIds, skipped });
    } catch (error) {
      next(error);
    }
  });

  // ── Phase 3: Multi-Farm & Crop/Livestock Management (Admin & Farmer) ──────
  app.get("/api/admin/farms", requestUser, requireRole("admin", "staff"), (req, res) => {
    const scope = getOfficerScope(req.auth);
    const rows = db.prepare(`
      SELECT fm.*, f.name AS farmer_name, f.verification AS farmer_verification, f.is_test_record
      FROM farms fm
      JOIN farmers f ON f.id = fm.farmer_id
      ORDER BY fm.created_at DESC
    `).all().filter((r) => !scope.restricted || scope.wards.some((w) => w.toLowerCase() === String(r.ward).toLowerCase()));

    const crops = db.prepare("SELECT * FROM crop_livestock_records ORDER BY created_at DESC").all();
    res.json({
      farms: rows.map((r) => ({
        id: r.id,
        farmerId: r.farmer_id,
        farmerName: r.farmer_name,
        farmerVerification: r.farmer_verification,
        isTestRecord: Boolean(r.is_test_record),
        name: r.name,
        ward: r.ward,
        community: r.community,
        sizeHectares: r.size_hectares,
        farmingType: r.farming_type,
        crops: JSON.parse(r.crops_json || "[]"),
        season: r.season,
        latitude: r.latitude,
        longitude: r.longitude,
        landOwnership: r.land_ownership,
        verificationStatus: r.verification_status,
        notes: r.notes,
        createdAt: formatDateTime(r.created_at),
        records: crops.filter((c) => c.farm_id === r.id),
      })),
    });
  });

  app.post("/api/admin/farms", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const farmerId = requiredText(req.body?.farmerId, "Farmer ID", 64);
      const farmer = getFarmer(farmerId);
      if (!farmer) return res.status(404).json({ error: "Farmer not found." });
      const ward = requiredText(req.body?.ward || farmer.ward, "Ward", 80);
      assertWardAccess(req.auth, ward);
      const community = requiredText(req.body?.community || farmer.community, "Community", 100);
      const name = requiredText(req.body?.name, "Farm name", 120);
      const sizeHectares = Number(req.body?.sizeHectares);
      if (!Number.isFinite(sizeHectares) || sizeHectares <= 0) return res.status(400).json({ error: "Farm size must be > 0 hectares." });
      const farmingType = requiredText(req.body?.farmingType, "Farming type", 80);
      const crops = Array.isArray(req.body?.crops) ? req.body.crops : String(req.body?.crops || "").split(",").map((c) => c.trim()).filter(Boolean);
      const season = optionalText(req.body?.season, 60) || "2026 Wet Season";
      const wardMeta = findWardByCommunityOrName(ward, community);
      const lat = req.body?.latitude !== undefined && req.body?.latitude !== "" ? Number(req.body.latitude) : (wardMeta?.lat ?? 7.082);
      const lng = req.body?.longitude !== undefined && req.body?.longitude !== "" ? Number(req.body.longitude) : (wardMeta?.lng ?? 9.261);
      const id = `FRM-${randomUUID().slice(0, 8).toUpperCase()}`;

      db.prepare(`
        INSERT INTO farms (id, farmer_id, name, ward, community, size_hectares, farming_type, crops_json, season, latitude, longitude, land_ownership, verification_status, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, farmer.id, name, ward, community, sizeHectares, farmingType,
        JSON.stringify(crops), season, Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null,
        optionalText(req.body?.landOwnership, 80) || "Family / Community land",
        farmer.verification, optionalText(req.body?.notes, 400), new Date().toISOString(),
      );

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "ADD_FARM_RECORD", resource: "Farm", resourceId: id, detail: `${farmer.id} · ${name} (${sizeHectares} ha)`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/farms/:id/crops", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const farm = db.prepare("SELECT * FROM farms WHERE id = ?").get(req.params.id);
      if (!farm) return res.status(404).json({ error: "Farm record not found." });
      assertWardAccess(req.auth, farm.ward);
      const recordType = req.body?.recordType === "Livestock" ? "Livestock" : "Crop";
      const itemName = requiredText(req.body?.itemName, "Crop or livestock name", 80);
      const season = optionalText(req.body?.season, 60) || farm.season;
      const quantityValue = Number(req.body?.quantityValue || 0);
      const unit = optionalText(req.body?.unit, 40) || (recordType === "Livestock" ? "head" : "hectares");
      const id = `AG-${randomUUID().slice(0, 8).toUpperCase()}`;

      db.prepare(`
        INSERT INTO crop_livestock_records (id, farm_id, farmer_id, record_type, item_name, season, quantity_value, unit, expected_yield, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, farm.id, farm.farmer_id, recordType, itemName, season, Number.isFinite(quantityValue) ? quantityValue : 0, unit, optionalText(req.body?.expectedYield, 80), optionalText(req.body?.notes, 300), new Date().toISOString());

      res.status(201).json({ ok: true, id });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/farmer/farms", requestUser, requireRole("farmer"), (req, res) => {
    const farms = db.prepare("SELECT * FROM farms WHERE farmer_id = ? ORDER BY created_at DESC").all(req.auth.farmer_id);
    const records = db.prepare("SELECT * FROM crop_livestock_records WHERE farmer_id = ? ORDER BY created_at DESC").all(req.auth.farmer_id);
    res.json({
      farms: farms.map((r) => ({
        id: r.id,
        name: r.name,
        ward: r.ward,
        community: r.community,
        sizeHectares: r.size_hectares,
        farmingType: r.farming_type,
        crops: JSON.parse(r.crops_json || "[]"),
        season: r.season,
        latitude: r.latitude,
        longitude: r.longitude,
        verificationStatus: r.verification_status,
        records: records.filter((c) => c.farm_id === r.id),
      })),
    });
  });

  app.post("/api/farmer/farms", requestUser, requireRole("farmer"), (req, res) => {
    const farmer = getFarmer(req.auth.farmer_id);
    if (!farmer) return res.status(404).json({ error: "Farmer profile not found." });
    const name = requiredText(req.body?.name, "Farm name", 120);
    const ward = requiredText(req.body?.ward || farmer.ward, "Ward", 80);
    const community = requiredText(req.body?.community || farmer.community, "Community", 100);
    const sizeHectares = Number(req.body?.sizeHectares);
    if (!Number.isFinite(sizeHectares) || sizeHectares <= 0) return res.status(400).json({ error: "Farm size must be > 0 hectares." });
    const farmingType = requiredText(req.body?.farmingType || farmer.farmingType, "Farming type", 80);
    const crops = Array.isArray(req.body?.crops) ? req.body.crops : String(req.body?.crops || "").split(",").map((c) => c.trim()).filter(Boolean);
    const season = optionalText(req.body?.season, 60) || "2026 Wet Season";
    const wardMeta = findWardByCommunityOrName(ward, community);
    const id = `FRM-${randomUUID().slice(0, 8).toUpperCase()}`;

    db.prepare(`
      INSERT INTO farms (id, farmer_id, name, ward, community, size_hectares, farming_type, crops_json, season, latitude, longitude, verification_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Not verified', ?)
    `).run(id, farmer.id, name, ward, community, sizeHectares, farmingType, JSON.stringify(crops), season, wardMeta?.lat ?? 7.082, wardMeta?.lng ?? 9.261, new Date().toISOString());

    recordAudit({ actor: req.auth.email || farmer.id, actorRole: "farmer", action: "FARMER_ADD_FARM", resource: "Farm", resourceId: id, detail: `${name} (${sizeHectares} ha)`, ipAddress: req.ip });
    res.status(201).json({ ok: true, id });
  });

  // ── Phase 3: Cooperatives, Field Officers & Field Visits ──────────────────
  app.get("/api/admin/cooperatives", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const rows = db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM farmers f WHERE f.cooperative_id = c.id) AS linked_farmers
      FROM cooperatives c ORDER BY c.created_at DESC
    `).all();
    res.json({
      cooperatives: rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        ward: r.ward,
        community: r.community,
        leaderName: r.leader_name,
        leaderPhone: r.leader_phone,
        memberCount: Math.max(r.member_count || 0, r.linked_farmers || 0),
        status: r.status,
        notes: r.notes,
        createdAt: formatShortDate(new Date(r.created_at)),
      })),
    });
  });

  app.post("/api/admin/cooperatives", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const name = requiredText(req.body?.name, "Cooperative name", 140);
      const ward = requiredText(req.body?.ward, "Ward", 80);
      const community = requiredText(req.body?.community, "Community", 100);
      const leaderName = requiredText(req.body?.leaderName, "Leader / representative name", 120);
      const leaderPhone = optionalText(req.body?.leaderPhone, 32);
      const memberCount = Number(req.body?.memberCount || 0);

      const existingByName = db.prepare("SELECT id, name, code FROM cooperatives WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))").get(name);
      if (existingByName) {
        return res.status(409).json({
          error: `Cooperative "${existingByName.name}" (${existingByName.code}) is already registered in the directory.`,
        });
      }

      const id = `COOP-${randomUUID().slice(0, 8).toUpperCase()}`;
      const maxSeqRow = db.prepare(`
        SELECT COALESCE(MAX(CAST(SUBSTR(code, 10) AS INTEGER)), 0) AS max_seq
        FROM cooperatives
        WHERE code LIKE 'USH-COOP-%'
      `).get();
      let seq = (maxSeqRow?.max_seq || 0) + 1;
      let code = `USH-COOP-${String(seq).padStart(3, "0")}`;
      while (db.prepare("SELECT 1 FROM cooperatives WHERE code = ?").get(code)) {
        seq += 1;
        code = `USH-COOP-${String(seq).padStart(3, "0")}`;
      }

      db.prepare(`
        INSERT INTO cooperatives (id, code, name, ward, community, leader_name, leader_phone, member_count, status, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)
      `).run(id, code, name, ward, community, leaderName, leaderPhone, Number.isFinite(memberCount) ? memberCount : 0, optionalText(req.body?.notes, 400), new Date().toISOString());

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_COOPERATIVE", resource: "Cooperative", resourceId: code, detail: `${name} · ${ward}`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id, code });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/admin/cooperatives/:id", requestUser, requireRole("admin"), (req, res) => {
    const existing = db.prepare("SELECT * FROM cooperatives WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Cooperative not found." });
    const nextStatus = ["Active", "Pending Review", "Suspended"].includes(req.body?.status) ? req.body.status : existing.status;
    db.prepare("UPDATE cooperatives SET status = ? WHERE id = ?").run(nextStatus, existing.id);
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_COOPERATIVE", resource: "Cooperative", resourceId: existing.code, detail: `${existing.status} -> ${nextStatus}`, ipAddress: req.ip });
    res.json({ ok: true });
  });

  app.get("/api/admin/field-officers", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const rows = db.prepare("SELECT * FROM field_officers ORDER BY created_at DESC").all();
    res.json({
      officers: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        assignedWards: JSON.parse(r.assigned_wards_json || "[]"),
        assignedCommunities: JSON.parse(r.assigned_communities_json || "[]"),
        status: r.status,
        createdAt: formatShortDate(new Date(r.created_at)),
      })),
    });
  });

  app.post("/api/admin/field-officers", requestUser, requireRole("admin"), (req, res, next) => {
    try {
      const name = requiredText(req.body?.name, "Officer name", 120);
      const email = requiredText(req.body?.email, "Officer email", 180).toLowerCase();
      if (db.prepare("SELECT 1 FROM field_officers WHERE LOWER(email) = LOWER(?)").get(email)) {
        return res.status(409).json({ error: `A field officer profile for ${email} already exists.` });
      }
      const phone = optionalText(req.body?.phone, 32);
      const assignedWards = Array.isArray(req.body?.assignedWards) ? req.body.assignedWards : [];
      const assignedCommunities = Array.isArray(req.body?.assignedCommunities) ? req.body.assignedCommunities : [];
      const matchedUser = db.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE AND role IN ('admin','staff')").get(email);
      const id = `OFC-${randomUUID().slice(0, 8).toUpperCase()}`;

      db.prepare(`
        INSERT INTO field_officers (id, user_id, name, email, phone, assigned_wards_json, assigned_communities_json, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?)
      `).run(id, matchedUser?.id || null, name, email, phone, JSON.stringify(assignedWards), JSON.stringify(assignedCommunities), new Date().toISOString());

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_FIELD_OFFICER", resource: "FieldOfficer", resourceId: id, detail: `${name} · Wards: ${assignedWards.join(", ") || "All"}`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/admin/field-officers/:id", requestUser, requireRole("admin"), (req, res) => {
    const existing = db.prepare("SELECT * FROM field_officers WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Field officer profile not found." });
    const status = ["Active", "Inactive"].includes(req.body?.status) ? req.body.status : existing.status;
    const assignedWards = Array.isArray(req.body?.assignedWards) ? JSON.stringify(req.body.assignedWards) : existing.assigned_wards_json;
    db.prepare("UPDATE field_officers SET status = ?, assigned_wards_json = ? WHERE id = ?").run(status, assignedWards, existing.id);
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_FIELD_OFFICER", resource: "FieldOfficer", resourceId: existing.id, detail: `Status: ${status}`, ipAddress: req.ip });
    res.json({ ok: true });
  });

  app.get("/api/admin/field-visits", requestUser, requireRole("admin", "staff"), (req, res) => {
    const scope = getOfficerScope(req.auth);
    const rows = db.prepare(`
      SELECT fv.*, f.name AS farmer_name, f.ward AS farmer_ward, fo.name AS officer_name
      FROM field_visits fv
      JOIN farmers f ON f.id = fv.farmer_id
      JOIN field_officers fo ON fo.id = fv.officer_id
      ORDER BY fv.visited_at DESC
    `).all().filter((r) => !scope.restricted || scope.wards.some((w) => w.toLowerCase() === String(r.farmer_ward).toLowerCase()));
    res.json({ visits: rows });
  });

  app.post("/api/admin/field-visits", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const officerId = requiredText(req.body?.officerId, "Field officer", 64);
      const farmerId = requiredText(req.body?.farmerId, "Farmer", 64);
      const farmer = getFarmer(farmerId);
      if (!farmer) return res.status(404).json({ error: "Farmer not found." });
      assertWardAccess(req.auth, farmer.ward);
      const visitType = optionalText(req.body?.visitType, 80) || "Verification inspection";
      const outcome = requiredText(req.body?.outcome, "Outcome", 200);
      const followUpAction = optionalText(req.body?.followUpAction, 200);
      const notes = optionalText(req.body?.notes, 500);
      const visitedAt = optionalText(req.body?.visitedAt, 40) || new Date().toISOString().slice(0, 10);
      const id = `VST-${randomUUID().slice(0, 8).toUpperCase()}`;

      db.prepare(`
        INSERT INTO field_visits (id, officer_id, farmer_id, farm_id, visit_type, outcome, follow_up_action, notes, visited_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, officerId, farmer.id, optionalText(req.body?.farmId, 64), visitType, outcome, followUpAction, notes, visitedAt, new Date().toISOString());

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "RECORD_FIELD_VISIT", resource: "FieldVisit", resourceId: id, detail: `${farmer.id} · ${outcome}`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id });
    } catch (error) {
      next(error);
    }
  });

  // ── Phase 2: Suppliers, Inventory, Stock Movements, Allocations & Collections
  app.get("/api/admin/suppliers", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const rows = db.prepare("SELECT * FROM suppliers ORDER BY created_at DESC").all();
    res.json({
      suppliers: rows.map((r) => ({
        id: r.id,
        name: r.name,
        contactName: r.contact_name,
        phone: r.phone,
        email: r.email,
        ward: r.ward,
        categories: JSON.parse(r.categories_json || "[]"),
        verificationStatus: r.verification_status,
        notes: r.notes,
        createdAt: formatShortDate(new Date(r.created_at)),
      })),
    });
  });

  app.post("/api/admin/suppliers", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const name = requiredText(req.body?.name, "Supplier name", 140);
      if (db.prepare("SELECT id, name FROM suppliers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))").get(name)) {
        return res.status(409).json({ error: `Supplier "${name}" is already registered.` });
      }
      const contactName = requiredText(req.body?.contactName, "Contact person", 120);
      const phone = requiredText(req.body?.phone, "Phone", 32);
      const ward = requiredText(req.body?.ward, "Ward", 80);
      const categories = Array.isArray(req.body?.categories) ? req.body.categories : String(req.body?.categories || "").split(",").map((c) => c.trim()).filter(Boolean);
      const id = `SUP-${randomUUID().slice(0, 8).toUpperCase()}`;

      db.prepare(`
        INSERT INTO suppliers (id, name, contact_name, phone, email, ward, categories_json, verification_status, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Verification', ?, ?)
      `).run(id, name, contactName, phone, optionalText(req.body?.email, 180), ward, JSON.stringify(categories), optionalText(req.body?.notes, 400), new Date().toISOString());

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_SUPPLIER", resource: "Supplier", resourceId: id, detail: `${name} (${ward})`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/admin/suppliers/:id", requestUser, requireRole("admin"), (req, res) => {
    const existing = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Supplier not found." });
    const status = ["Pending Verification", "Verified", "Suspended"].includes(req.body?.verificationStatus) ? req.body.verificationStatus : existing.verification_status;
    db.prepare("UPDATE suppliers SET verification_status = ? WHERE id = ?").run(status, existing.id);
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "UPDATE_SUPPLIER_STATUS", resource: "Supplier", resourceId: existing.id, detail: `${existing.verification_status} -> ${status}`, ipAddress: req.ip });
    res.json({ ok: true });
  });

  app.get("/api/admin/inventory", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const items = db.prepare(`
      SELECT i.*, s.name AS supplier_name
      FROM inventory_items i LEFT JOIN suppliers s ON s.id = i.supplier_id
      ORDER BY i.updated_at DESC
    `).all();
    const movements = db.prepare(`
      SELECT m.*, i.name AS item_name, i.unit
      FROM inventory_movements m JOIN inventory_items i ON i.id = m.inventory_id
      ORDER BY m.created_at DESC LIMIT 120
    `).all();
    res.json({
      items: items.map((i) => ({
        id: i.id,
        sku: i.sku,
        name: i.name,
        category: i.category,
        unit: i.unit,
        warehouseLocation: i.warehouse_location,
        programme: i.programme,
        supplierId: i.supplier_id,
        supplierName: i.supplier_name,
        quantityReceived: i.quantity_received,
        quantityAllocated: i.quantity_allocated,
        quantityIssued: i.quantity_issued,
        currentBalance: i.current_balance,
        reorderLevel: i.reorder_level,
        lowStock: i.current_balance <= i.reorder_level,
        updatedAt: formatDateTime(i.updated_at),
      })),
      movements: movements.map((m) => ({
        id: m.id,
        inventoryId: m.inventory_id,
        itemName: m.item_name,
        unit: m.unit,
        movementType: m.movement_type,
        quantity: m.quantity,
        sourceOrDestination: m.source_or_destination,
        reference: m.reference,
        reason: m.reason,
        recordedBy: m.recorded_by,
        createdAt: formatDateTime(m.created_at),
      })),
    });
  });

  app.post("/api/admin/inventory", requestUser, requireRole("admin", "staff"), (req, res, next) => {
    try {
      const name = requiredText(req.body?.name, "Input name", 140);
      const category = requiredText(req.body?.category, "Category", 80);
      const unit = requiredText(req.body?.unit, "Unit", 40);
      const warehouseLocation = requiredText(req.body?.warehouseLocation, "Warehouse / store location", 120);
      const initialQty = Number(req.body?.quantityReceived || 0);
      const reorderLevel = Number(req.body?.reorderLevel ?? 25);
      if (!Number.isFinite(initialQty) || initialQty < 0) return res.status(400).json({ error: "Initial stock must be >= 0." });

      const id = `INV-${randomUUID().slice(0, 8).toUpperCase()}`;
      const maxSkuRow = db.prepare(`
        SELECT COALESCE(MAX(CAST(SUBSTR(sku, 9) AS INTEGER)), 0) AS max_seq
        FROM inventory_items
        WHERE sku LIKE 'SKU-USH-%'
      `).get();
      let seq = (maxSkuRow?.max_seq || 0) + 1;
      let sku = `SKU-USH-${String(seq).padStart(4, "0")}`;
      while (db.prepare("SELECT 1 FROM inventory_items WHERE sku = ?").get(sku)) {
        seq += 1;
        sku = `SKU-USH-${String(seq).padStart(4, "0")}`;
      }
      const now = new Date().toISOString();

      db.transaction(() => {
        db.prepare(`
          INSERT INTO inventory_items (id, sku, name, category, unit, warehouse_location, programme, supplier_id, quantity_received, quantity_allocated, quantity_issued, current_balance, reorder_level, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
        `).run(id, sku, name, category, unit, warehouseLocation, optionalText(req.body?.programme, 140), optionalText(req.body?.supplierId, 64), initialQty, initialQty, Number.isFinite(reorderLevel) ? reorderLevel : 25, now);

        if (initialQty > 0) {
          db.prepare(`
            INSERT INTO inventory_movements (id, inventory_id, movement_type, quantity, source_or_destination, reference, reason, recorded_by, created_at)
            VALUES (?, ?, 'Stock Received', ?, ?, ?, 'Initial stock entry', ?, ?)
          `).run(`MOV-${randomUUID().slice(0, 8).toUpperCase()}`, id, initialQty, warehouseLocation, sku, req.auth.email, now);
        }
      })();

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_INVENTORY_ITEM", resource: "Inventory", resourceId: sku, detail: `${name} · ${initialQty} ${unit}`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id, sku });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/inventory/:id/movements", requestUser, requireRole("admin", "staff"), (req, res) => {
    const item = db.prepare("SELECT * FROM inventory_items WHERE id = ?").get(req.params.id);
    if (!item) return res.status(404).json({ error: "Inventory item not found." });
    const allowed = ["Stock Received", "Programme Allocation", "Issued / Distributed", "Adjustment", "Returned"];
    const movementType = req.body?.movementType;
    if (!allowed.includes(movementType)) return res.status(400).json({ error: "Unsupported movement type." });
    const qty = Number(req.body?.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: "Quantity must be greater than zero." });
    const sourceOrDest = requiredText(req.body?.sourceOrDestination, "Source or destination", 120);
    const reason = optionalText(req.body?.reason, 300);

    const deductsStock = movementType === "Issued / Distributed" || movementType === "Programme Allocation";
    if (deductsStock && qty > item.current_balance) {
      return res.status(409).json({ error: `Cannot issue ${qty} ${item.unit}: only ${item.current_balance} ${item.unit} available in stock.` });
    }
    if (movementType === "Adjustment" && req.auth.role !== "admin") {
      return res.status(403).json({ error: "Inventory adjustments require an LGA Administrator account." });
    }

    const now = new Date().toISOString();
    const deltaBalance = movementType === "Stock Received" || movementType === "Returned"
      ? qty
      : movementType === "Adjustment"
        ? (req.body?.direction === "decrease" ? -qty : qty)
        : -qty;

    if (item.current_balance + deltaBalance < 0) {
      return res.status(409).json({ error: "Stock balance cannot fall below zero." });
    }

    db.transaction(() => {
      db.prepare(`
        UPDATE inventory_items
        SET quantity_received = quantity_received + ?,
            quantity_allocated = quantity_allocated + ?,
            quantity_issued = quantity_issued + ?,
            current_balance = current_balance + ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        movementType === "Stock Received" ? qty : 0,
        movementType === "Programme Allocation" ? qty : 0,
        movementType === "Issued / Distributed" ? qty : 0,
        deltaBalance,
        now,
        item.id,
      );
      db.prepare(`
        INSERT INTO inventory_movements (id, inventory_id, movement_type, quantity, source_or_destination, reference, reason, recorded_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(`MOV-${randomUUID().slice(0, 8).toUpperCase()}`, item.id, movementType, qty, sourceOrDest, optionalText(req.body?.reference, 80), reason, req.auth.email, now);
    })();

    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "RECORD_STOCK_MOVEMENT", resource: "Inventory", resourceId: item.sku, detail: `${movementType} · ${qty} ${item.unit}`, ipAddress: req.ip });
    res.status(201).json({ ok: true });
  });

  app.get("/api/admin/allocations", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const allocations = db.prepare(`
      SELECT a.*, f.name AS farmer_name, f.ward AS farmer_ward, f.community AS farmer_community
      FROM allocations a JOIN farmers f ON f.id = a.farmer_id
      ORDER BY a.created_at DESC
    `).all();
    const collections = db.prepare("SELECT * FROM collection_records ORDER BY created_at DESC").all();
    res.json({
      allocations: allocations.map((a) => ({
        id: a.id,
        beneficiaryId: a.beneficiary_id,
        farmerId: a.farmer_id,
        farmerName: a.farmer_name,
        ward: a.farmer_ward,
        community: a.farmer_community,
        programme: a.programme,
        inventoryId: a.inventory_id,
        itemName: a.item_name,
        allocatedQuantity: a.allocated_quantity,
        unit: a.unit,
        distributionPoint: a.distribution_point,
        supplierOrOfficer: a.supplier_or_officer,
        expectedDate: a.expected_date,
        status: a.status,
        overrideReason: a.override_reason,
        createdBy: a.created_by,
        createdAt: formatDateTime(a.created_at),
        collections: collections.filter((c) => c.allocation_id === a.id),
      })),
    });
  });

  app.post("/api/admin/allocations", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
    try {
      const beneficiaryId = requiredText(req.body?.beneficiaryId, "Beneficiary ID", 80);
      const ben = db.prepare("SELECT * FROM beneficiaries WHERE id = ?").get(beneficiaryId);
      if (!ben) return res.status(404).json({ error: "Approved beneficiary record not found." });

      const inventoryId = optionalText(req.body?.inventoryId, 64);
      const inv = inventoryId ? db.prepare("SELECT * FROM inventory_items WHERE id = ?").get(inventoryId) : null;
      const allocatedQuantity = Number(req.body?.allocatedQuantity);
      if (!Number.isFinite(allocatedQuantity) || allocatedQuantity <= 0) {
        return res.status(400).json({ error: "Allocated quantity must be greater than zero." });
      }
      const overrideReason = optionalText(req.body?.overrideReason, 300);
      if (inv && allocatedQuantity > inv.current_balance) {
        if (req.auth.role !== "admin" || !overrideReason) {
          return res.status(409).json({ error: `Allocation exceeds available stock (${inv.current_balance} ${inv.unit}). An administrator must record an explicit override reason to proceed.` });
        }
      }

      const itemName = inv?.name || requiredText(req.body?.itemName, "Input item", 120);
      const unit = inv?.unit || requiredText(req.body?.unit, "Unit", 40);
      const distributionPoint = requiredText(req.body?.distributionPoint, "Distribution point", 120);
      const supplierOrOfficer = requiredText(req.body?.supplierOrOfficer, "Supplier or officer", 120);
      const expectedDate = optionalText(req.body?.expectedDate, 40) || formatShortDate();
      const id = `ALC-${randomUUID().slice(0, 8).toUpperCase()}`;
      const now = new Date().toISOString();

      db.transaction(() => {
        db.prepare(`
          INSERT INTO allocations (id, beneficiary_id, farmer_id, programme, inventory_id, item_name, allocated_quantity, unit, distribution_point, supplier_or_officer, expected_date, status, override_reason, created_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?)
        `).run(id, ben.id, ben.farmer_id, ben.programme, inv?.id || null, itemName, allocatedQuantity, unit, distributionPoint, supplierOrOfficer, expectedDate, overrideReason, req.auth.email, now, now);

        if (inv) {
          const nextBalance = Math.max(0, inv.current_balance - allocatedQuantity);
          db.prepare("UPDATE inventory_items SET quantity_allocated = quantity_allocated + ?, current_balance = ?, updated_at = ? WHERE id = ?")
            .run(allocatedQuantity, nextBalance, now, inv.id);
          db.prepare(`
            INSERT INTO inventory_movements (id, inventory_id, movement_type, quantity, source_or_destination, reference, reason, recorded_by, created_at)
            VALUES (?, ?, 'Programme Allocation', ?, ?, ?, ?, ?, ?)
          `).run(`MOV-${randomUUID().slice(0, 8).toUpperCase()}`, inv.id, allocatedQuantity, distributionPoint, id, overrideReason || `Allocated to ${ben.farmer_id}`, req.auth.email, now);
        }

        db.prepare("UPDATE beneficiaries SET distribution = 'Scheduled', updated_at = ? WHERE id = ?").run(now, ben.id);
      })();

      pushFarmerNotification(ben.farmer_id, "info", "Support allocation scheduled", `Allocation ${id}: ${allocatedQuantity} ${unit} of ${itemName} scheduled at ${distributionPoint}. Physical collection will be confirmed upon handover.`);
      const targetFarmer = getFarmer(ben.farmer_id);
      if (targetFarmer?.phone && !targetFarmer.isTestRecord) {
        await dispatchChannelNotification({
          farmerId: targetFarmer.id,
          channel: "sms",
          recipient: targetFarmer.phone,
          templateType: "distribution_update",
          subject: `${itemName} pickup scheduled at ${distributionPoint}`,
          body: "",
        }).catch(() => {});
      }
      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "CREATE_ALLOCATION", resource: "Allocation", resourceId: id, detail: `${ben.farmer_id} · ${allocatedQuantity} ${unit} ${itemName}`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/allocations/:id/collections", requestUser, requireRole("admin", "staff"), async (req, res, next) => {
    try {
      const alloc = db.prepare("SELECT * FROM allocations WHERE id = ?").get(req.params.id);
      if (!alloc) return res.status(404).json({ error: "Allocation record not found." });

      const allowedStates = ["Collected", "Partial", "Disputed", "Corrected"];
      const status = allowedStates.includes(req.body?.status) ? req.body.status : "Collected";
      const collectedQuantity = Number(req.body?.collectedQuantity);
      if (!Number.isFinite(collectedQuantity) || collectedQuantity < 0) {
        return res.status(400).json({ error: "Collected quantity must be zero or greater." });
      }
      const allowedMethods = ["Farmer Portal", "Officer Sign-off", "Paper Receipt", "Cooperative Representative"];
      const method = allowedMethods.includes(req.body?.confirmationMethod) ? req.body.confirmationMethod : "Officer Sign-off";
      const notes = optionalText(req.body?.notes, 400);
      const now = new Date().toISOString();
      const colId = `COL-${randomUUID().slice(0, 8).toUpperCase()}`;
      const receiptRef = `RCP-USH-${randomUUID().slice(0, 6).toUpperCase()}`;

      const nextAllocStatus = status === "Collected"
        ? "Collected"
        : status === "Partial"
          ? "Partially Collected"
          : status === "Disputed"
            ? "Disputed"
            : "Collected";
      const nextBenDist = nextAllocStatus === "Collected" ? "Received" : nextAllocStatus === "Disputed" ? "Disputed" : "Scheduled";

      db.transaction(() => {
        db.prepare(`
          INSERT INTO collection_records (id, allocation_id, beneficiary_id, farmer_id, collected_quantity, unit, confirmation_method, receipt_reference, collected_at, status, notes, recorded_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(colId, alloc.id, alloc.beneficiary_id, alloc.farmer_id, collectedQuantity, alloc.unit, method, receiptRef, now, status, notes, req.auth.email, now);

        db.prepare("UPDATE allocations SET status = ?, updated_at = ? WHERE id = ?").run(nextAllocStatus, now, alloc.id);
        db.prepare("UPDATE beneficiaries SET distribution = ?, updated_at = ? WHERE id = ?").run(nextBenDist, now, alloc.beneficiary_id);

        if (alloc.inventory_id && collectedQuantity > 0 && status !== "Disputed") {
          db.prepare("UPDATE inventory_items SET quantity_issued = quantity_issued + ?, updated_at = ? WHERE id = ?")
            .run(collectedQuantity, now, alloc.inventory_id);
        }
      })();

      const farmer = getFarmer(alloc.farmer_id);
      pushFarmerNotification(alloc.farmer_id, status === "Disputed" ? "warning" : "success", `Collection ${nextAllocStatus}`, `Receipt ${receiptRef}: ${collectedQuantity} ${alloc.unit} of ${alloc.item_name} recorded (${method}).`);
      if (farmer?.phone) {
        await dispatchChannelNotification({
          farmerId: farmer.id,
          channel: "sms",
          recipient: farmer.phone,
          templateType: "distribution_update",
          subject: `Collection receipt ${receiptRef} (${nextAllocStatus})`,
          body: "",
        }).catch(() => {});
      }

      recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "RECORD_COLLECTION", resource: "CollectionRecord", resourceId: receiptRef, detail: `${alloc.id} · ${collectedQuantity} ${alloc.unit} · ${status}`, ipAddress: req.ip });
      res.status(201).json({ ok: true, id: colId, receiptReference: receiptRef });
    } catch (error) {
      next(error);
    }
  });

  // ── Phase 3: Real DB Analytics & Reports ───────────────────────────────────
  app.get("/api/admin/analytics", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const realWhere = "COALESCE(is_test_record, 0) = 0";
    const verificationCounts = db.prepare(`
      SELECT verification AS status, COUNT(*) AS count
      FROM farmers WHERE ${realWhere}
      GROUP BY verification
    `).all();
    const wardCoverage = db.prepare(`
      SELECT COALESCE(f.ward, 'Unspecified') AS ward,
             COUNT(DISTINCT f.id) AS farmers,
             SUM(CASE WHEN f.verification = 'Verified' THEN 1 ELSE 0 END) AS verified,
             COALESCE(SUM(fm.size_hectares), 0) AS hectares
      FROM farmers f
      LEFT JOIN farms fm ON fm.farmer_id = f.id
      WHERE COALESCE(f.is_test_record, 0) = 0
      GROUP BY COALESCE(f.ward, 'Unspecified')
      ORDER BY farmers DESC
    `).all();

    const cropMap = new Map();
    const realFarmers = db.prepare(`SELECT crops_json, farming_type, joined FROM farmers WHERE ${realWhere}`).all();
    const farmingTypeMap = new Map();
    const trendMap = new Map();
    for (const f of realFarmers) {
      farmingTypeMap.set(f.farming_type, (farmingTypeMap.get(f.farming_type) || 0) + 1);
      const monthKey = String(f.joined || "").replace(/^\d{2}\s+/, "") || "Current";
      trendMap.set(monthKey, (trendMap.get(monthKey) || 0) + 1);
      for (const c of JSON.parse(f.crops_json || "[]")) {
        const key = String(c).trim().toLowerCase();
        if (key) cropMap.set(key, (cropMap.get(key) || 0) + 1);
      }
    }

    const programmeDelivery = db.prepare(`
      SELECT p.name AS programme,
             COUNT(DISTINCT a.reference) AS applications,
             COUNT(DISTINCT CASE WHEN a.stage = 'Approved' THEN a.reference END) AS approved,
             COALESCE(SUM(al.allocated_quantity), 0) AS allocatedQty,
             COALESCE((SELECT SUM(cr.collected_quantity) FROM collection_records cr JOIN allocations al2 ON al2.id = cr.allocation_id WHERE al2.programme = p.name), 0) AS collectedQty
      FROM programmes p
      LEFT JOIN applications a ON a.programme = p.name
      LEFT JOIN allocations al ON al.programme = p.name
      GROUP BY p.name
    `).all();

    const inventoryTotals = db.prepare(`
      SELECT COALESCE(SUM(quantity_received), 0) AS received,
             COALESCE(SUM(quantity_allocated), 0) AS allocated,
             COALESCE(SUM(quantity_issued), 0) AS issued,
             COALESCE(SUM(current_balance), 0) AS balance,
             SUM(CASE WHEN current_balance <= reorder_level THEN 1 ELSE 0 END) AS lowStockItems
      FROM inventory_items
    `).get();

    const testRecordsCount = db.prepare("SELECT COUNT(*) AS c FROM farmers WHERE COALESCE(is_test_record, 0) = 1").get().c;
    const incompleteCount = db.prepare(`
      SELECT COUNT(*) AS c FROM farmers
      WHERE ${realWhere} AND (ward IS NULL OR ward = '' OR verification IN ('Not verified','Pending verification'))
    `).get().c;

    res.json({
      refreshedAt: new Date().toISOString(),
      testRecordsExcluded: testRecordsCount,
      incompleteRecords: incompleteCount,
      verificationCounts,
      wardCoverage: wardCoverage.map((w) => ({ ...w, hectares: Number(Number(w.hectares || 0).toFixed(2)) })),
      cropDistribution: [...cropMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([crop, count]) => ({ crop, count })),
      farmingTypes: [...farmingTypeMap.entries()].map(([type, count]) => ({ type, count })),
      registrationTrends: [...trendMap.entries()].map(([period, count]) => ({ period, count })),
      programmeDelivery,
      inventoryTotals,
    });
  });

  // ── Phase 4: Moderated Marketplace (Farmer Submit + Admin Moderation) ───────
  app.get("/api/farmer/marketplace", requestUser, requireRole("farmer"), (req, res) => {
    const rows = db.prepare("SELECT * FROM marketplace_listings WHERE farmer_id = ? ORDER BY updated_at DESC").all(req.auth.farmer_id);
    res.json({
      listings: rows.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        description: r.description,
        quantityAvailable: r.quantity_available,
        unit: r.unit,
        priceNgn: r.price_ngn,
        ward: r.ward,
        community: r.community,
        availabilityStatus: r.availability_status,
        moderationStatus: r.moderation_status,
        moderationNote: r.moderation_note,
        createdAt: formatDateTime(r.created_at),
      })),
    });
  });

  app.post("/api/farmer/marketplace", requestUser, requireRole("farmer"), (req, res) => {
    const farmer = getFarmer(req.auth.farmer_id);
    if (!farmer) return res.status(404).json({ error: "Farmer profile not found." });
    if (farmer.verification !== "Verified") {
      return res.status(403).json({ error: "Only Verified farmers can publish marketplace produce listings." });
    }
    const title = requiredText(req.body?.title, "Produce title", 120);
    const category = MARKETPLACE_CATEGORIES.includes(req.body?.category) ? req.body.category : "Grains & Cereals";
    const description = requiredText(req.body?.description, "Description", 500);
    const quantityAvailable = Number(req.body?.quantityAvailable);
    const priceNgn = Number(req.body?.priceNgn);
    if (!Number.isFinite(quantityAvailable) || quantityAvailable <= 0) return res.status(400).json({ error: "Available quantity must be greater than zero." });
    if (!Number.isFinite(priceNgn) || priceNgn <= 0) return res.status(400).json({ error: "Unit price must be greater than zero." });
    const unit = requiredText(req.body?.unit, "Unit", 40);
    const imageKey = ["yam", "grains", "field"].includes(req.body?.imageKey) ? req.body.imageKey : (category.includes("Tuber") ? "yam" : "grains");

    const id = `MKT-${randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    const displaySeller = farmer.cooperativeName || `${farmer.name.split(" ")[0]} · ${farmer.ward} Farmer`;

    db.prepare(`
      INSERT INTO marketplace_listings (id, farmer_id, cooperative_id, seller_display_name, ward, community, category, title, description, quantity_available, unit, price_ngn, availability_status, moderation_status, image_key, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Available', 'Pending Review', ?, ?, ?)
    `).run(id, farmer.id, farmer.cooperativeId || null, displaySeller, farmer.ward, farmer.community, category, title, description, quantityAvailable, unit, priceNgn, imageKey, now, now);

    pushStaffNotification("action", "New marketplace listing", `${farmer.id} submitted "${title}" (${category}) for moderation.`, "Marketplace");
    recordAudit({ actor: req.auth.email || farmer.id, actorRole: "farmer", action: "SUBMIT_MARKETPLACE_LISTING", resource: "MarketplaceListing", resourceId: id, detail: `${title} · ₦${priceNgn}/${unit}`, ipAddress: req.ip });
    res.status(201).json({ ok: true, id });
  });

  app.get("/api/admin/marketplace", requestUser, requireRole("admin", "staff"), (_req, res) => {
    const listings = db.prepare(`
      SELECT m.*, f.name AS farmer_name
      FROM marketplace_listings m JOIN farmers f ON f.id = m.farmer_id
      ORDER BY CASE WHEN m.moderation_status = 'Pending Review' THEN 0 ELSE 1 END, m.updated_at DESC
    `).all();
    const inquiries = db.prepare(`
      SELECT q.*, m.title AS listing_title
      FROM marketplace_inquiries q JOIN marketplace_listings m ON m.id = q.listing_id
      ORDER BY q.created_at DESC
    `).all();
    res.json({ listings, inquiries });
  });

  app.patch("/api/admin/marketplace/:id", requestUser, requireRole("admin", "staff"), (req, res) => {
    const existing = db.prepare("SELECT * FROM marketplace_listings WHERE id = ?").get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Listing not found." });
    const allowed = ["Pending Review", "Approved", "Rejected", "Flagged"];
    const status = allowed.includes(req.body?.moderationStatus) ? req.body.moderationStatus : existing.moderation_status;
    const note = optionalText(req.body?.moderationNote, 400);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE marketplace_listings
      SET moderation_status = ?, moderation_note = ?, moderated_by = ?, updated_at = ?
      WHERE id = ?
    `).run(status, note, req.auth.email, now, existing.id);

    pushFarmerNotification(existing.farmer_id, status === "Approved" ? "success" : "warning", `Marketplace listing ${status}`, `Your listing "${existing.title}" is now ${status}.${note ? ` Note: ${note}` : ""}`);
    recordAudit({ actor: req.auth.email, actorRole: req.auth.role, action: "MODERATE_MARKETPLACE_LISTING", resource: "MarketplaceListing", resourceId: existing.id, detail: `${existing.moderation_status} -> ${status}`, ipAddress: req.ip });
    res.json({ ok: true });
  });
}
