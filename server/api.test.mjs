import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import test, { after, before } from "node:test";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "asms-api-test-"));
process.env.ASMS_DB_PATH = path.join(tempDir, "asms-test.sqlite");
process.env.NODE_ENV = "test";
process.env.ASMS_DISABLE_EMAIL_OTP = "false";

const legacyDb = new Database(process.env.ASMS_DB_PATH);
legacyDb.exec(`
  CREATE TABLE notification_events (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TABLE notification_deliveries (
    id TEXT PRIMARY KEY,
    notification_id TEXT NOT NULL REFERENCES notification_events(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('sms','email','assisted')),
    destination TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending','simulated','accepted','delivered','failed','blocked')),
    provider_message_id TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(notification_id, channel)
  );
  INSERT INTO notification_events (id, subject, body) VALUES ('EVT-1', 'Existing subject', 'Existing body');
  INSERT INTO notification_deliveries
    (id, notification_id, channel, destination, status, provider_message_id, attempts, created_at, updated_at)
  VALUES ('DLV-1', 'EVT-1', 'email', 'farmer@example.test', 'delivered', 'provider-1', 2, '2026-01-01', '2026-01-02');
`);
legacyDb.close();

const { app } = await import("./app.mjs");

let server;
let baseUrl;

function extractSessionCookie(res) {
  const cookies = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie")].filter(Boolean);
  for (const header of cookies) {
    const match = header.match(/asms_session=([^;]+)/);
    if (match) return `asms_session=${match[1]}`;
  }
  return "";
}

async function api(route, { method = "GET", cookie = "", body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data, cookie: extractSessionCookie(res) };
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("migrates existing notification deliveries to the current schema", () => {
  const migratedDb = new Database(process.env.ASMS_DB_PATH, { readonly: true });
  try {
    const delivery = migratedDb.prepare("SELECT * FROM notification_deliveries WHERE id = 'DLV-1'").get();
    assert.equal(delivery.recipient, "farmer@example.test");
    assert.equal(delivery.channel, "email");
    assert.equal(delivery.status, "sent");
    assert.equal(delivery.provider_ref, "provider-1");
    assert.equal(delivery.subject, "Existing subject");
    assert.equal(delivery.body, "Existing body");
    assert.equal(delivery.attempts, 2);
    assert.equal(
      migratedDb.prepare("PRAGMA table_info(notification_deliveries)").all().some((column) => column.name === "notification_id"),
      false,
    );
  } finally {
    migratedDb.close();
  }
});

test("ASMS end-to-end acceptance workflows (registration, verification, RBAC, inventory, allocations, collections, analytics & marketplace)", async () => {
  // 1. Setup initial LGA Administrator
  const setupRes = await api("/api/auth/setup-admin", {
    method: "POST",
    body: {
      email: "admin.ushongo@asms.test",
      password: "UshongoAdmin#2026Strong",
    },
  });
  assert.equal(setupRes.status, 201);
  assert.equal(setupRes.data.user.role, "admin");
  const adminCookie = setupRes.cookie;
  assert.ok(adminCookie, "Admin session cookie should be set");

  // 2. Farmer self-registration with Email OTP -> missing/wrong OTP fails, valid OTP returns unique Farmer ID
  const missingOtpReg = await api("/api/farmers/register", {
    method: "POST",
    body: {
      name: "Terseer Bem",
      email: "terseer.bem@asms.test",
      phone: "08031234567",
      ward: "Lessel",
      community: "Lessel Town",
      farmSize: 2.5,
      farmingType: "Crop farming",
      crops: ["Yam", "Cassava"],
      registrationSource: "self-registration",
      password: "farm26",
    },
  });
  assert.equal(missingOtpReg.status, 400);

  const otp1Req = await api("/api/farmers/register/request-otp", {
    method: "POST",
    body: { name: "Terseer Bem", email: "terseer.bem@asms.test", phone: "08031234567" },
  });
  assert.equal(otp1Req.status, 200);
  assert.match(otp1Req.data.devOtp, /^\d{6}$/);

  const wrongOtpReg = await api("/api/farmers/register", {
    method: "POST",
    body: {
      name: "Terseer Bem",
      email: "terseer.bem@asms.test",
      otpCode: "000000",
      phone: "08031234567",
      ward: "Lessel",
      community: "Lessel Town",
      farmSize: 2.5,
      farmingType: "Crop farming",
      crops: ["Yam", "Cassava"],
      registrationSource: "self-registration",
      password: "farm26",
    },
  });
  assert.equal(wrongOtpReg.status, 400);

  const farmer1Reg = await api("/api/farmers/register", {
    method: "POST",
    body: {
      name: "Terseer Bem",
      email: "terseer.bem@asms.test",
      otpCode: otp1Req.data.devOtp,
      phone: "08031234567",
      ward: "Lessel",
      community: "Lessel Town",
      farmSize: 2.5,
      farmingType: "Crop farming",
      crops: ["Yam", "Cassava"],
      registrationSource: "self-registration",
      password: "farm26",
    },
  });
  assert.equal(farmer1Reg.status, 201);
  const farmer1 = farmer1Reg.data.farmer;
  assert.match(farmer1.id, /^ASMS-USH-\d{6}$/);
  assert.equal(farmer1.verification, "Not verified");
  const farmer1Cookie = farmer1Reg.cookie;

  const otp2Req = await api("/api/farmers/register/request-otp", {
    method: "POST",
    body: { name: "Dooshima Akaahan", email: "dooshima@asms.test", phone: "08059876543" },
  });
  assert.equal(otp2Req.status, 200);

  const farmer2Reg = await api("/api/farmers/register", {
    method: "POST",
    body: {
      name: "Dooshima Akaahan",
      email: "dooshima@asms.test",
      otpCode: otp2Req.data.devOtp,
      phone: "08059876543",
      ward: "Ikov",
      community: "Ikov",
      farmSize: 3.0,
      farmingType: "Mixed farming",
      crops: ["Rice", "Soyabeans"],
      registrationSource: "self-registration",
      password: "farm27",
    },
  });
  assert.equal(farmer2Reg.status, 201);
  const farmer2 = farmer2Reg.data.farmer;
  const farmer2Cookie = farmer2Reg.cookie;

  // 3. Farmer privacy & RBAC enforcement: farmers cannot access admin registry or other farmer endpoints
  const forbiddenAdmin = await api("/api/admin/farmers", { cookie: farmer1Cookie });
  assert.equal(forbiddenAdmin.status, 403);

  // Farmer 1 owns only their farm parcel; check /api/farmer/farms
  const f1Farms = await api("/api/farmer/farms", { cookie: farmer1Cookie });
  assert.equal(f1Farms.status, 200);
  assert.equal(f1Farms.data.farms.length, 1);
  assert.equal(f1Farms.data.farms[0].ward, "Lessel");

  // 4. Duplicate candidate detection without deleting records (assisted registration with same name)
  const dupFarmerRes = await api("/api/admin/farmers", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Terseer Bem",
      phone: "08061112222",
      ward: "Lessel",
      community: "Wannune",
      farmSize: 1.5,
      farmingType: "Crop farming",
      crops: ["Yam"],
      registrationSource: "assisted",
      initialPassword: "temp26",
    },
  });
  assert.equal(dupFarmerRes.status, 201);
  const dupListRes = await api("/api/admin/duplicates", { cookie: adminCookie });
  assert.equal(dupListRes.status, 200);
  assert.ok(dupListRes.data.duplicates.length >= 1, "Duplicate name candidate should be flagged for review");
  assert.equal(dupListRes.data.duplicates[0].status, "Pending Review");

  // 5. Create ward-restricted field officer (assigned ONLY to Lessel ward)
  const createStaffRes = await api("/api/admin/staff", {
    method: "POST",
    cookie: adminCookie,
    body: {
      email: "officer.lessel@asms.test",
      role: "staff",
      initialPassword: "OfficerTemp#2026!",
    },
  });
  assert.equal(createStaffRes.status, 201);

  const assignOfficerRes = await api("/api/admin/field-officers", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Aondohemba Lessel Officer",
      email: "officer.lessel@asms.test",
      phone: "08030001111",
      assignedWards: ["Lessel"],
    },
  });
  assert.equal(assignOfficerRes.status, 201);

  const staffLogin = await api("/api/auth/login", {
    method: "POST",
    body: {
      accountType: "staff",
      identifier: "officer.lessel@asms.test",
      password: "OfficerTemp#2026!",
    },
  });
  assert.equal(staffLogin.status, 200);
  const staffCookie = staffLogin.cookie;
  const changeStaffPw = await api("/api/auth/change-password", {
    method: "POST",
    cookie: staffCookie,
    body: {
      currentPassword: "OfficerTemp#2026!",
      newPassword: "OfficerActive#2026!",
    },
  });
  assert.equal(changeStaffPw.status, 200);

  // Officer CAN view Lessel farmers but gets 403 verifying Ikov farmer
  const officerFarmers = await api("/api/admin/farmers", { cookie: staffCookie });
  assert.equal(officerFarmers.status, 200);
  assert.ok(officerFarmers.data.farmers.every((f) => f.ward === "Lessel"));

  const crossWardVerify = await api(`/api/admin/farmers/${farmer2.id}/verification`, {
    method: "PATCH",
    cookie: staffCookie,
    body: { verification: "Verified", verificationType: "Field inspection" },
  });
  assert.equal(crossWardVerify.status, 403);

  // Officer CAN verify Farmer 1 (Lessel ward), and history records verifier & timestamp
  const verifyF1 = await api(`/api/admin/farmers/${farmer1.id}/verification`, {
    method: "PATCH",
    cookie: staffCookie,
    body: {
      verification: "Verified",
      verificationType: "Cooperative confirmation",
      cooperativeConfirmation: "Lessel Farmers Multi-Purpose",
      evidenceRef: "COOP-2026-01",
      note: "Confirmed active yam plots in Lessel.",
    },
  });
  assert.equal(verifyF1.status, 200);
  assert.equal(verifyF1.data.farmer.verification, "Verified");

  const f1Detail = await api(`/api/admin/farmers/${farmer1.id}/detail`, { cookie: adminCookie });
  assert.equal(f1Detail.status, 200);
  assert.equal(f1Detail.data.verifications.length, 1);
  assert.equal(f1Detail.data.verifications[0].officerEmail, "officer.lessel@asms.test");
  assert.equal(f1Detail.data.verifications[0].status, "Verified");

  // 6. Test/Demo record excluded from official totals
  const testFarmerRes = await api("/api/admin/farmers", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Demo Test Account",
      phone: "08090009999",
      ward: "Mbakuha",
      community: "Mbakuha",
      farmSize: 100,
      farmingType: "Crop farming",
      crops: ["Maize"],
      isTestRecord: true,
      initialPassword: "demo26",
    },
  });
  assert.equal(testFarmerRes.status, 201);

  const analyticsRes = await api("/api/admin/analytics", { cookie: adminCookie });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.data.testRecordsExcluded, 1);

  // Public overview exposes zero PII and excludes test record (totalFarmers = 3 real farmers, not 4)
  const publicOverview = await api("/api/public/overview");
  assert.equal(publicOverview.status, 200);
  assert.equal(publicOverview.data.totals.totalFarmers, 3);
  assert.equal(publicOverview.data.totals.verifiedFarmers, 1);
  const publicJson = JSON.stringify(publicOverview.data);
  assert.ok(!publicJson.includes("08031234567"), "Public overview must never expose farmer phone numbers");
  assert.ok(!publicJson.includes("terseer.bem@asms.test"), "Public overview must never expose farmer emails");

  // 7. Programme creation, application workflow, separation of approval vs collection
  const progRes = await api("/api/admin/programmes", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Ushongo NPK 2026 Wet Season",
      category: "Fertiliser",
      period: "2026 Wet Season",
      status: "Active",
      budget: 15000000,
      beneficiaryLimit: 50,
    },
  });
  assert.equal(progRes.status, 201);

  const applyRes = await api("/api/farmer/applications", {
    method: "POST",
    cookie: farmer1Cookie,
    body: {
      programme: "Ushongo NPK 2026 Wet Season",
      requestedItem: "NPK 15-15-15 (50kg)",
      requestedQuantity: "5 bags",
    },
  });
  assert.equal(applyRes.status, 201);
  const appRef = applyRes.data.application.reference;

  // Staff officer cannot perform final approval (separation of duties)
  const staffApproveAttempt = await api(`/api/admin/applications/${appRef}`, {
    method: "PATCH",
    cookie: staffCookie,
    body: { stage: "Approved" },
  });
  assert.equal(staffApproveAttempt.status, 403);

  // Admin approves application -> beneficiary created, NOT marked physically collected
  const adminApprove = await api(`/api/admin/applications/${appRef}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { stage: "Approved", reason: "Verified Lessel yam producer" },
  });
  assert.equal(adminApprove.status, 200);
  assert.ok(adminApprove.data.beneficiary, "Approval should generate beneficiary entitlement");
  assert.notEqual(adminApprove.data.beneficiary.distribution, "Received");
  const beneficiaryId = adminApprove.data.beneficiary.id;

  // 8. Inventory control, stock-overage check, allocation, and separate collection receipt
  const invRes = await api("/api/admin/inventory", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "NPK 15-15-15 Fertiliser (50kg)",
      category: "Fertiliser",
      unit: "bags",
      warehouseLocation: "Lessel LGA Central Store",
      programme: "Ushongo NPK 2026 Wet Season",
      quantityReceived: 10,
      reorderLevel: 3,
    },
  });
  assert.equal(invRes.status, 201);
  const inventoryId = invRes.data.id;

  // Allocation exceeding stock without override fails with 409
  const overAlloc = await api("/api/admin/allocations", {
    method: "POST",
    cookie: adminCookie,
    body: {
      beneficiaryId,
      inventoryId,
      allocatedQuantity: 25,
      distributionPoint: "Lessel Primary School Hub",
      supplierOrOfficer: "Officer Lessel",
    },
  });
  assert.equal(overAlloc.status, 409);

  // Valid allocation within stock succeeds and starts in Pending collection state
  const validAlloc = await api("/api/admin/allocations", {
    method: "POST",
    cookie: adminCookie,
    body: {
      beneficiaryId,
      inventoryId,
      allocatedQuantity: 5,
      distributionPoint: "Lessel Primary School Hub",
      supplierOrOfficer: "Officer Lessel",
    },
  });
  assert.equal(validAlloc.status, 201);
  const allocationId = validAlloc.data.id;

  // Record partial collection first, then final collection with receipt reference
  const partialCol = await api(`/api/admin/allocations/${allocationId}/collections`, {
    method: "POST",
    cookie: adminCookie,
    body: {
      collectedQuantity: 3,
      status: "Partial",
      confirmationMethod: "Officer Sign-off",
      notes: "First batch collected at hub",
    },
  });
  assert.equal(partialCol.status, 201);
  assert.match(partialCol.data.receiptReference, /^RCP-USH-/);

  const allocListAfterPartial = await api("/api/admin/allocations", { cookie: adminCookie });
  assert.equal(allocListAfterPartial.data.allocations[0].status, "Partially Collected");

  const finalCol = await api(`/api/admin/allocations/${allocationId}/collections`, {
    method: "POST",
    cookie: adminCookie,
    body: {
      collectedQuantity: 2,
      status: "Collected",
      confirmationMethod: "Farmer Portal",
      notes: "Balance collected",
    },
  });
  assert.equal(finalCol.status, 201);

  // 9. Moderated Marketplace & Zero-PII Public Visibility
  // Unverified farmer 2 cannot submit marketplace listing
  const unverifiedMarket = await api("/api/farmer/marketplace", {
    method: "POST",
    cookie: farmer2Cookie,
    body: {
      title: "Upland Rice Paddy",
      category: "Grains & Cereals",
      description: "Clean harvested rice",
      quantityAvailable: 20,
      unit: "bags (50kg)",
      priceNgn: 48000,
    },
  });
  assert.equal(unverifiedMarket.status, 403);

  // Verified farmer 1 submits listing -> starts Pending Review, hidden from public endpoint
  const f1Listing = await api("/api/farmer/marketplace", {
    method: "POST",
    cookie: farmer1Cookie,
    body: {
      title: "Fresh White Yam Tubers (Lessel)",
      category: "Yams & Tubers",
      description: "Grade A harvested white yams",
      quantityAvailable: 100,
      unit: "tubers",
      priceNgn: 1800,
    },
  });
  assert.equal(f1Listing.status, 201);
  const listingId = f1Listing.data.id;

  const publicBeforeModeration = await api("/api/public/marketplace");
  assert.equal(publicBeforeModeration.status, 200);
  assert.equal(publicBeforeModeration.data.listings.length, 0);

  const approveListing = await api(`/api/admin/marketplace/${listingId}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { moderationStatus: "Approved", moderationNote: "Verified Lessel harvest" },
  });
  assert.equal(approveListing.status, 200);

  const publicAfterModeration = await api("/api/public/marketplace");
  assert.equal(publicAfterModeration.status, 200);
  assert.equal(publicAfterModeration.data.listings.length, 1);
  const marketText = JSON.stringify(publicAfterModeration.data.listings[0]);
  assert.ok(!marketText.includes("08031234567"), "Public marketplace listing must not expose private phone");
  assert.ok(!marketText.includes("terseer.bem@asms.test"), "Public marketplace listing must not expose private email");

  // 10. Batch import preview & commit (with duplicate flag check)
  const importPreview = await api("/api/admin/farmers/import/preview", {
    method: "POST",
    cookie: adminCookie,
    body: {
      rows: [
        {
          name: "Iorwuese Kper",
          phone: "08037778888",
          ward: "Utange",
          community: "Utange",
          farmSize: 3.2,
          farmingType: "Crop farming",
          crops: "Yam, Groundnut",
        },
        {
          name: "Bad Row",
          phone: "123",
          ward: "Utange",
          community: "Utange",
          farmSize: 0,
          crops: "",
        },
      ],
    },
  });
  assert.equal(importPreview.status, 200);
  assert.equal(importPreview.data.validCount, 1);
  assert.equal(importPreview.data.invalidCount, 1);

  const importCommit = await api("/api/admin/farmers/import/commit", {
    method: "POST",
    cookie: adminCookie,
    body: {
      initialPassword: "temp99",
      rows: importPreview.data.preview.filter((r) => r.valid),
    },
  });
  assert.equal(importCommit.status, 201);
  assert.equal(importCommit.data.importedCount, 1);

  // Public buyer inquiry on approved listing
  const buyerInquiry = await api(`/api/public/marketplace/${listingId}/inquiries`, {
    method: "POST",
    body: {
      buyerName: "Makurdi Agro Buyers Ltd",
      buyerContact: "buyers@makurdi-agro.test",
      requestedQuantity: "50 tubers",
      message: "Pickup request from Lessel.",
    },
  });
  assert.equal(buyerInquiry.status, 201);

  // 11. Admin & Ward-Scoped SMS Dispatch to Farmers (with privacy filter & audit logging)
  // Sensitive BVN/ID strings blocked from SMS body
  const sensitiveSmsAttempt = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: adminCookie,
    body: {
      targetMode: "farmer",
      farmerId: farmer1.id,
      templateType: "general_notice",
      subject: "Update your BVN 12345678901 today",
    },
  });
  assert.equal(sensitiveSmsAttempt.status, 400);

  // Ward-restricted field officer (Lessel only) cannot broadcast LGA-wide or to Ikov farmer
  const officerAllSmsDenied = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: staffCookie,
    body: {
      targetMode: "all",
      templateType: "general_notice",
      subject: "LGA Wide Notice",
    },
  });
  assert.equal(officerAllSmsDenied.status, 403);

  const officerCrossWardSmsDenied = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: staffCookie,
    body: {
      targetMode: "farmer",
      farmerId: farmer2.id,
      templateType: "general_notice",
      subject: "Ikov verification check",
    },
  });
  assert.equal(officerCrossWardSmsDenied.status, 403);

  // Admin sends SMS to Lessel ward farmers (excludes test records)
  const adminWardSms = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: adminCookie,
    body: {
      targetMode: "ward",
      ward: "Lessel",
      templateType: "distribution_update",
      subject: "NPK Fertiliser Pickup Window",
      message: "Report to Lessel Store Hub with your Farmer ID",
      alsoInApp: true,
    },
  });
  assert.equal(adminWardSms.status, 200);
  assert.equal(adminWardSms.data.targetedCount, 2);
  assert.equal(adminWardSms.data.simulatedCount, 2);
  assert.match(adminWardSms.data.smsPreview, /^ASMS Ushongo: NPK Fertiliser Pickup Window/);

  // Target ONLY farmers without email / internet (dupFarmer & batch-imported farmer have no email)
  const offlineSms = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: adminCookie,
    body: {
      targetMode: "no_email",
      templateType: "general_notice",
      subject: "Ward Office Biometric Check",
    },
  });
  assert.equal(offlineSms.status, 200);
  assert.equal(offlineSms.data.targetedCount, 2);

  // Admin test phone SMS works; staff test_phone is rejected with 403
  const staffTestPhoneDenied = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: staffCookie,
    body: {
      targetMode: "test_phone",
      testPhone: "08031234567",
      templateType: "general_notice",
      subject: "Gateway Ping",
    },
  });
  assert.equal(staffTestPhoneDenied.status, 403);

  const adminTestPhone = await api("/api/admin/notifications/send-sms", {
    method: "POST",
    cookie: adminCookie,
    body: {
      targetMode: "test_phone",
      testPhone: "08031234567",
      templateType: "general_notice",
      subject: "Gateway Ping",
    },
  });
  assert.equal(adminTestPhone.status, 200);
  assert.equal(adminTestPhone.data.targetedCount, 1);

  const deliveriesRes = await api("/api/admin/notification-deliveries", { cookie: adminCookie });
  assert.equal(deliveriesRes.status, 200);
  assert.ok(deliveriesRes.data.deliveries.some((d) => d.channel === "sms" && d.subject === "NPK Fertiliser Pickup Window"));
  assert.ok(deliveriesRes.data.deliveries.some((d) => d.channel === "sms" && d.subject.includes("Profile registered")));
  assert.ok(deliveriesRes.data.deliveries.some((d) => d.channel === "sms" && d.subject.includes("NPK 15-15-15 Fertiliser")));

  // 12. Real Email Domain Validation on OTP Request & Cooperative Sequential Code / 409 Fix
  const fakeEmailOtp = await api("/api/farmers/register/request-otp", {
    method: "POST",
    body: { name: "Fake Domain Farmer", email: "farmer@mailinator.com", phone: "08039990001" },
  });
  assert.equal(fakeEmailOtp.status, 400);

  const exampleEmailOtp = await api("/api/farmers/register/request-otp", {
    method: "POST",
    body: { name: "Example Farmer", email: "farmer@example.com", phone: "08039990002" },
  });
  assert.equal(exampleEmailOtp.status, 400);

  const coop1 = await api("/api/admin/cooperatives", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Lessel Yam Growers Cooperative",
      ward: "Lessel",
      community: "Lessel Town",
      leaderName: "Terzungwe Akaa",
      leaderPhone: "08035551111",
      memberCount: 42,
    },
  });
  assert.equal(coop1.status, 201);
  assert.match(coop1.data.code, /^USH-COOP-\d{3}$/);

  const coopDup = await api("/api/admin/cooperatives", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "  lessel yam growers cooperative  ",
      ward: "Lessel",
      community: "Lessel Town",
      leaderName: "Terzungwe Akaa",
    },
  });
  assert.equal(coopDup.status, 409);
  assert.match(coopDup.data.error, /already registered/i);

  const coop2 = await api("/api/admin/cooperatives", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Mbagba Cassava Multi-Purpose Coop",
      ward: "Mbagba",
      community: "Mbagba",
      leaderName: "Dooshima Or",
      memberCount: 28,
    },
  });
  assert.equal(coop2.status, 201);
  assert.notEqual(coop2.data.code, coop1.data.code);

  // Audit logs exist for major administrative actions
  const auditRes = await api("/api/admin/audit", { cookie: adminCookie });
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.entries.some((l) => l.action === "UPDATE_VERIFICATION"));
  assert.ok(auditRes.data.entries.some((l) => l.action === "CREATE_ALLOCATION"));
  assert.ok(auditRes.data.entries.some((l) => l.action === "RECORD_COLLECTION"));
  assert.ok(auditRes.data.entries.some((l) => l.action === "IMPORT_FARMERS_BATCH"));
  assert.ok(auditRes.data.entries.some((l) => l.action === "SEND_FARMER_SMS"));
  assert.ok(auditRes.data.entries.some((l) => l.action === "CREATE_COOPERATIVE"));
});

test("local farmer registration can complete without requesting or submitting an OTP", async () => {
  const previousSetting = process.env.ASMS_DISABLE_EMAIL_OTP;
  process.env.ASMS_DISABLE_EMAIL_OTP = "true";
  try {
    const otpRequest = await api("/api/farmers/register/request-otp", {
      method: "POST",
      body: { name: "Local Farmer", email: "local.farmer@asms.test", phone: "08075550001" },
    });
    assert.equal(otpRequest.status, 200);
    assert.equal(otpRequest.data.emailOtpRequired, false);

    const registration = await api("/api/farmers/register", {
      method: "POST",
      body: {
        name: "Local Farmer",
        email: "local.farmer@asms.test",
        phone: "08075550001",
        ward: "Lessel",
        community: "Lessel Town",
        farmLocation: "Local farm",
        farmSize: 1,
        farmingType: "Crop farming",
        crops: ["Yam"],
        password: "local26",
      },
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.data.user.role, "farmer");
  } finally {
    if (previousSetting === undefined) delete process.env.ASMS_DISABLE_EMAIL_OTP;
    else process.env.ASMS_DISABLE_EMAIL_OTP = previousSetting;
  }
});
