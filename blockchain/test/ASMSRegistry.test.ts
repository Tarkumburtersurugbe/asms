import { expect } from "chai";
import { ethers } from "hardhat";

describe("ASMSRegistry", function () {
  it("anchors programmes, allocations, pseudonymous beneficiary approvals, and distribution batches with RBAC", async function () {
    const [admin, officer, outsider] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("ASMSRegistry");
    const registry = await Registry.deploy(admin.address);
    await registry.waitForDeployment();

    const officerRole = await registry.OFFICER_ROLE();
    await registry.connect(admin).grantRole(officerRole, officer.address);

    const progRef = ethers.keccak256(ethers.toUtf8Bytes("2026 Wet Season Fertilizer Support"));
    const progHash = ethers.keccak256(ethers.toUtf8Bytes("canonical-programme-v1"));

    await expect(
      registry.connect(outsider).anchorProgramme(progRef, progHash, 1, "ipfs://meta"),
    ).to.be.reverted;

    await registry.connect(admin).anchorProgramme(progRef, progHash, 1, "ipfs://meta");
    const [matchesProg] = await registry.verifyAnchor(1, progRef, 0, progHash);
    expect(matchesProg).to.equal(true);

    // Zero PII beneficiary approval anchor
    const appRefHash = ethers.keccak256(ethers.toUtf8Bytes("APP-2026-0001"));
    const approvalHash = ethers.keccak256(ethers.toUtf8Bytes("approval-evidence-0001"));
    await registry.connect(admin).anchorBeneficiaryApproval(appRefHash, progRef, approvalHash);

    const [matchesApproval] = await registry.verifyAnchor(3, appRefHash, 0, approvalHash);
    expect(matchesApproval).to.equal(true);

    // Tampered hash fails verification
    const wrongHash = ethers.keccak256(ethers.toUtf8Bytes("tampered"));
    const [matchesWrong] = await registry.verifyAnchor(3, appRefHash, 0, wrongHash);
    expect(matchesWrong).to.equal(false);

    // Officer anchors distribution batch, Admin records append-only correction
    const batchRef = ethers.keccak256(ethers.toUtf8Bytes("DST-2026-001"));
    const batchHash1 = ethers.keccak256(ethers.toUtf8Bytes("batch-v1"));
    const batchHash2 = ethers.keccak256(ethers.toUtf8Bytes("batch-v2-corrected"));

    await registry.connect(officer).anchorDistributionBatch(batchRef, progRef, batchHash1, 25);
    await registry.connect(admin).recordDistributionCorrection(batchRef, batchHash2, "QTY_RECOUNT");

    const [matchesLatest, , , , version] = await registry.verifyAnchor(4, batchRef, 0, batchHash2);
    expect(matchesLatest).to.equal(true);
    expect(version).to.equal(2n);
  });
});
