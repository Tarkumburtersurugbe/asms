import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { ethers } from "ethers";
import solc from "solc";
import { db, formatDateTime, recordAudit } from "./database.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contractPath = path.resolve(__dirname, "../blockchain/contracts/ASMSRegistry.sol");

let cachedCompilation = null;

export function getCompiledContract() {
  if (cachedCompilation) return cachedCompilation;
  const source = fs.readFileSync(contractPath, "utf8");
  const input = {
    language: "Solidity",
    sources: {
      "ASMSRegistry.sol": { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": {
          "*": ["abi", "evm.bytecode.object"],
        },
      },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter((err) => err.severity === "error");
  if (errors.length > 0) {
    throw new Error(`ASMSRegistry.sol compilation failed: ${errors.map((e) => e.formattedMessage).join("; ")}`);
  }
  const artifact = output.contracts["ASMSRegistry.sol"].ASMSRegistry;
  cachedCompilation = {
    contractName: "ASMSRegistry",
    solidityVersion: "0.8.24",
    abi: artifact.abi,
    bytecodeHash: ethers.keccak256(`0x${artifact.evm.bytecode.object}`),
    bytecodeSize: artifact.evm.bytecode.object.length / 2,
    iface: new ethers.Interface(artifact.abi),
    source,
  };
  return cachedCompilation;
}

export function getEthereumConfig() {
  const rpcUrl = process.env.ASMS_ETH_RPC_URL?.trim() || "";
  const contractAddress = process.env.ASMS_ETH_CONTRACT_ADDRESS?.trim() || "";
  const relayerKey = process.env.ASMS_ETH_RELAYER_KEY?.trim() || "";
  const chainId = Number(process.env.ASMS_ETH_CHAIN_ID || (rpcUrl ? 11155111 : 31337));
  const network = process.env.ASMS_ETH_NETWORK?.trim() || (chainId === 11155111 ? "Ethereum Sepolia" : chainId === 80002 ? "Polygon Amoy" : chainId === 137 ? "Polygon PoS" : "Local EVM Ledger");
  const liveRpcConfigured = Boolean(rpcUrl && contractAddress && relayerKey);
  return { rpcUrl, contractAddress, relayerKey, chainId, network, liveRpcConfigured };
}

function stableJson(obj) {
  return JSON.stringify(obj, Object.keys(obj).sort());
}

/**
 * Builds canonical, zero-PII payloads for Ethereum anchoring.
 */
export function buildCanonicalPayload(referenceType, referenceId) {
  if (referenceType === "Programme") {
    const row = db.prepare("SELECT name, category, period, status, beneficiary_limit FROM programmes WHERE name = ?").get(referenceId);
    if (!row) return null;
    const payload = {
      type: "PROGRAMME",
      name: row.name,
      category: row.category,
      period: row.period,
      status: row.status,
      beneficiaryLimit: row.beneficiary_limit ?? 0,
    };
    return {
      programme: row.name,
      recordTypeCode: 1,
      refHash: ethers.keccak256(ethers.toUtf8Bytes(`PROGRAMME:${row.name}`)),
      canonicalPayload: stableJson(payload),
      raw: payload,
    };
  }

  if (referenceType === "Allocation") {
    const row = db.prepare("SELECT id, programme, authorized_amount, approved_allocation, status FROM budgets WHERE id = ?").get(referenceId);
    if (!row) return null;
    const payload = {
      type: "ALLOCATION",
      id: row.id,
      programme: row.programme,
      authorizedAmountMinor: Math.round(Number(row.authorized_amount) * 100),
      approvedAllocationMinor: Math.round(Number(row.approved_allocation) * 100),
      currency: "NGN",
      status: row.status,
    };
    return {
      programme: row.programme,
      recordTypeCode: 2,
      refHash: ethers.keccak256(ethers.toUtf8Bytes(`ALLOCATION:${row.id}`)),
      canonicalPayload: stableJson(payload),
      raw: payload,
    };
  }

  if (referenceType === "Beneficiary") {
    const row = db.prepare("SELECT id, application_reference, programme, approved, entitlement FROM beneficiaries WHERE id = ?").get(referenceId);
    if (!row) return null;
    // Strictly zero PII — application reference hashed before hashing approval evidence
    const appRefHash = ethers.keccak256(ethers.toUtf8Bytes(`APP:${row.application_reference || row.id}`));
    const payload = {
      type: "BENEFICIARY_APPROVAL",
      beneficiaryId: row.id,
      applicationRefHash: appRefHash,
      programme: row.programme,
      approvedDate: row.approved,
      entitlement: row.entitlement,
    };
    return {
      programme: row.programme,
      recordTypeCode: 3,
      refHash: appRefHash,
      canonicalPayload: stableJson(payload),
      raw: payload,
    };
  }

  if (referenceType === "DistributionBatch") {
    const row = db.prepare("SELECT id, name, programme, location, beneficiaries, status FROM distribution_batches WHERE id = ?").get(referenceId);
    if (!row) return null;
    const payload = {
      type: "DISTRIBUTION_BATCH",
      id: row.id,
      name: row.name,
      programme: row.programme,
      location: row.location,
      beneficiaries: row.beneficiaries,
      status: row.status,
    };
    return {
      programme: row.programme,
      recordTypeCode: 4,
      refHash: ethers.keccak256(ethers.toUtf8Bytes(`BATCH:${row.id}`)),
      canonicalPayload: stableJson(payload),
      raw: payload,
    };
  }

  return null;
}

function encodeContractCall(referenceType, built, payloadHash, version) {
  const { iface } = getCompiledContract();
  const progHash = ethers.keccak256(ethers.toUtf8Bytes(`PROGRAMME:${built.programme || ""}`));

  if (referenceType === "Programme") {
    return iface.encodeFunctionData("anchorProgramme", [built.refHash, payloadHash, version, `asms://programme/${version}`]);
  }
  if (referenceType === "Allocation") {
    return iface.encodeFunctionData("anchorAllocation", [
      built.refHash,
      progHash,
      payloadHash,
      BigInt(built.raw.approvedAllocationMinor || built.raw.authorizedAmountMinor || 0),
      "NGN",
    ]);
  }
  if (referenceType === "Beneficiary") {
    return iface.encodeFunctionData("anchorBeneficiaryApproval", [built.refHash, progHash, payloadHash]);
  }
  if (referenceType === "DistributionBatch") {
    if (version > 1) {
      return iface.encodeFunctionData("recordDistributionCorrection", [built.refHash, payloadHash, "BATCH_UPDATE"]);
    }
    return iface.encodeFunctionData("anchorDistributionBatch", [
      built.refHash,
      progHash,
      payloadHash,
      Number(built.raw.beneficiaries || 0),
    ]);
  }
  return "0x";
}

export async function anchorBusinessRecord({ referenceType, referenceId, actor = "system", actorRole = "admin" }) {
  const built = buildCanonicalPayload(referenceType, referenceId);
  if (!built) throw Object.assign(new Error(`${referenceType} record "${referenceId}" was not found.`), { status: 404 });

  const payloadHash = ethers.keccak256(ethers.toUtf8Bytes(built.canonicalPayload));
  const latest = db.prepare(`
    SELECT * FROM blockchain_anchors
    WHERE reference_type = ? AND reference_id = ?
    ORDER BY record_version DESC LIMIT 1
  `).get(referenceType, referenceId);

  if (latest && latest.payload_hash === payloadHash && latest.status !== "FAILED") {
    return mapAnchorRow(latest);
  }

  const version = latest ? latest.record_version + 1 : 1;
  const encodedCalldata = encodeContractCall(referenceType, built, payloadHash, version);
  const cfg = getEthereumConfig();
  const id = `ANC-${randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();

  let status = "ANCHORED_LOCAL";
  let txHash = null;
  let blockNumber = null;
  let failureReason = null;

  if (cfg.liveRpcConfigured) {
    try {
      const provider = new ethers.JsonRpcProvider(cfg.rpcUrl, cfg.chainId);
      const wallet = new ethers.Wallet(cfg.relayerKey, provider);
      const { abi } = getCompiledContract();
      const contract = new ethers.Contract(cfg.contractAddress, abi, wallet);
      const progHash = ethers.keccak256(ethers.toUtf8Bytes(`PROGRAMME:${built.programme || ""}`));

      let tx;
      if (referenceType === "Programme") {
        tx = await contract.anchorProgramme(built.refHash, payloadHash, version, `asms://programme/${version}`);
      } else if (referenceType === "Allocation") {
        tx = await contract.anchorAllocation(
          built.refHash,
          progHash,
          payloadHash,
          BigInt(built.raw.approvedAllocationMinor || built.raw.authorizedAmountMinor || 0),
          "NGN",
        );
      } else if (referenceType === "Beneficiary") {
        tx = await contract.anchorBeneficiaryApproval(built.refHash, progHash, payloadHash);
      } else if (referenceType === "DistributionBatch") {
        tx = version > 1
          ? await contract.recordDistributionCorrection(built.refHash, payloadHash, "BATCH_UPDATE")
          : await contract.anchorDistributionBatch(built.refHash, progHash, payloadHash, Number(built.raw.beneficiaries || 0));
      }

      txHash = tx.hash;
      const receipt = await Promise.race([
        tx.wait(1),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Confirmation timeout")), 15000)),
      ]);
      blockNumber = receipt?.blockNumber ?? null;
      status = receipt?.status === 1 ? "CONFIRMED" : "FAILED";
    } catch (err) {
      status = "FAILED";
      failureReason = err instanceof Error ? err.message.slice(0, 240) : "RPC submission failed";
    }
  }

  db.prepare(`
    INSERT INTO blockchain_anchors (
      id, reference_type, reference_id, programme, ref_hash, payload_hash,
      canonical_payload, encoded_calldata, record_version, network, chain_id,
      contract_address, tx_hash, block_number, status, failure_reason,
      anchored_by, verified_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    referenceType,
    referenceId,
    built.programme,
    built.refHash,
    payloadHash,
    built.canonicalPayload,
    encodedCalldata,
    version,
    cfg.network,
    cfg.chainId,
    cfg.contractAddress || null,
    txHash,
    blockNumber,
    status,
    failureReason,
    actor,
    status === "CONFIRMED" || status === "ANCHORED_LOCAL" ? now : null,
    now,
    now,
  );

  recordAudit({
    actor,
    actorRole,
    action: "ANCHOR_ETHEREUM",
    resource: referenceType,
    resourceId: referenceId,
    detail: `${status} · v${version} · ${payloadHash.slice(0, 14)}...`,
  });

  return mapAnchorRow(db.prepare("SELECT * FROM blockchain_anchors WHERE id = ?").get(id));
}

export async function verifyRecordIntegrity({ referenceType, referenceId, actor = "system" }) {
  const latest = db.prepare(`
    SELECT * FROM blockchain_anchors
    WHERE reference_type = ? AND reference_id = ?
    ORDER BY record_version DESC LIMIT 1
  `).get(referenceType, referenceId);

  if (!latest) {
    const checkId = `CHK-${randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO blockchain_verification_checks (id, anchor_id, reference_type, reference_id, result, details, checked_by, checked_at)
      VALUES (?, NULL, ?, ?, 'ANCHOR_NOT_FOUND', 'No anchor exists for this record yet.', ?, ?)
    `).run(checkId, referenceType, referenceId, actor, now);
    return { result: "ANCHOR_NOT_FOUND", referenceType, referenceId, checkedAt: formatDateTime(now) };
  }

  const built = buildCanonicalPayload(referenceType, referenceId);
  if (!built) {
    return { result: "MISMATCH", details: "Underlying business record no longer exists.", anchor: mapAnchorRow(latest) };
  }

  const liveHash = ethers.keccak256(ethers.toUtf8Bytes(built.canonicalPayload));
  let result = "VERIFIED";
  let details = "Current database record Keccak-256 digest matches anchored evidence hash.";

  if (latest.status === "FAILED") {
    result = "TX_FAILED";
    details = latest.failure_reason || "Transaction failed.";
  } else if (liveHash !== latest.payload_hash) {
    result = "MISMATCH";
    details = "Record changed after anchoring; computed Keccak-256 hash differs from stored anchor.";
  } else {
    const cfg = getEthereumConfig();
    if (cfg.liveRpcConfigured && latest.contract_address) {
      try {
        const provider = new ethers.JsonRpcProvider(cfg.rpcUrl, cfg.chainId);
        const { abi } = getCompiledContract();
        const contract = new ethers.Contract(latest.contract_address, abi, provider);
        const [matches] = await contract.verifyAnchor(built.recordTypeCode, latest.ref_hash, latest.record_version, liveHash);
        if (!matches) {
          result = "MISMATCH";
          details = "On-chain verifyAnchor() returned false.";
        } else {
          details = "Matched both local record hash and on-chain ASMSRegistry.verifyAnchor().";
        }
      } catch {
        result = "VERIFICATION_UNAVAILABLE";
        details = "Local Keccak-256 hash matched, but RPC check failed.";
      }
    }
  }

  const now = new Date().toISOString();
  const checkId = `CHK-${randomUUID().slice(0, 8).toUpperCase()}`;
  db.prepare(`
    INSERT INTO blockchain_verification_checks (id, anchor_id, reference_type, reference_id, result, expected_hash, stored_hash, details, checked_by, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(checkId, latest.id, referenceType, referenceId, result, liveHash, latest.payload_hash, details, actor, now);

  if (result === "VERIFIED") {
    db.prepare("UPDATE blockchain_anchors SET verified_at = ?, updated_at = ? WHERE id = ?").run(now, now, latest.id);
  }

  return {
    result,
    referenceType,
    referenceId,
    expectedHash: liveHash,
    storedHash: latest.payload_hash,
    details,
    checkedAt: formatDateTime(now),
    anchor: mapAnchorRow(db.prepare("SELECT * FROM blockchain_anchors WHERE id = ?").get(latest.id)),
  };
}

export function listAnchors() {
  return db.prepare("SELECT * FROM blockchain_anchors ORDER BY created_at DESC").all().map(mapAnchorRow);
}

export function getBlockchainOverview() {
  const compiled = getCompiledContract();
  const cfg = getEthereumConfig();
  const anchors = listAnchors();
  const checks = db.prepare("SELECT * FROM blockchain_verification_checks ORDER BY checked_at DESC LIMIT 20").all().map((c) => ({
    id: c.id,
    referenceType: c.reference_type,
    referenceId: c.reference_id,
    result: c.result,
    details: c.details,
    checkedBy: c.checked_by,
    checkedAt: formatDateTime(c.checked_at),
  }));

  return {
    contract: {
      name: compiled.contractName,
      solidityVersion: compiled.solidityVersion,
      bytecodeHash: compiled.bytecodeHash,
      bytecodeSize: compiled.bytecodeSize,
      functions: compiled.abi.filter((item) => item.type === "function").map((item) => item.name),
      events: compiled.abi.filter((item) => item.type === "event").map((item) => item.name),
    },
    network: {
      name: cfg.network,
      chainId: cfg.chainId,
      contractAddress: cfg.contractAddress || null,
      liveRpcConfigured: cfg.liveRpcConfigured,
    },
    anchors,
    checks,
  };
}

function mapAnchorRow(row) {
  return {
    id: row.id,
    referenceType: row.reference_type,
    referenceId: row.reference_id,
    programme: row.programme,
    refHash: row.ref_hash,
    payloadHash: row.payload_hash,
    encodedCalldata: row.encoded_calldata,
    version: row.record_version,
    network: row.network,
    chainId: row.chain_id,
    contractAddress: row.contract_address,
    txHash: row.tx_hash,
    blockNumber: row.block_number,
    status: row.status,
    failureReason: row.failure_reason,
    anchoredBy: row.anchored_by,
    verifiedAt: row.verified_at ? formatDateTime(row.verified_at) : null,
    createdAt: formatDateTime(row.created_at),
  };
}
