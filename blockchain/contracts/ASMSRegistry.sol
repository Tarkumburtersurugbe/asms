// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ASMSRegistry
 * @notice Tamper-evident registry for Ushongo LGA Agricultural Subsidy Management System (ASMS).
 *         Stores only pseudonymous references and Keccak-256 evidence hashes — never farmer PII.
 */
contract ASMSRegistry {
    bytes32 public constant DEFAULT_ADMIN_ROLE = 0x00;
    bytes32 public constant LGA_ADMIN_ROLE = keccak256("LGA_ADMIN_ROLE");
    bytes32 public constant OFFICER_ROLE = keccak256("OFFICER_ROLE");
    bytes32 public constant AUDITOR_ROLE = keccak256("AUDITOR_ROLE");

    uint8 public constant TYPE_PROGRAMME = 1;
    uint8 public constant TYPE_ALLOCATION = 2;
    uint8 public constant TYPE_BENEFICIARY_APPROVAL = 3;
    uint8 public constant TYPE_DISTRIBUTION_BATCH = 4;

    struct AnchorRecord {
        bytes32 evidenceHash;
        bytes32 programmeRef;
        uint256 timestamp;
        address recordedBy;
        uint32 version;
        uint8 recordType;
        bool exists;
    }

    struct AllocationRecord {
        bytes32 evidenceHash;
        bytes32 programmeRef;
        uint256 amountMinorUnits;
        string currency;
        uint256 timestamp;
        address recordedBy;
        bool exists;
    }

    struct DistributionRecord {
        bytes32 evidenceHash;
        bytes32 programmeRef;
        uint32 beneficiaryCount;
        uint32 correctionCount;
        uint256 timestamp;
        address recordedBy;
        bool exists;
    }

    mapping(bytes32 => mapping(address => bool)) private _roles;
    mapping(bytes32 => AnchorRecord) private _anchors;
    mapping(bytes32 => AllocationRecord) private _allocations;
    mapping(bytes32 => DistributionRecord) private _distributions;
    mapping(bytes32 => uint32) public latestVersion;

    bool public paused;
    uint256 public totalAnchors;

    error Unauthorized(bytes32 requiredRole, address caller);
    error ContractPaused();
    error ZeroAddress();
    error InvalidHash();
    error InvalidVersion();
    error DuplicateAnchor(bytes32 anchorKey);
    error AnchorNotFound(bytes32 refHash);

    event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender);
    event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender);
    event PausedStateChanged(bool paused, address indexed actor);

    event ProgrammeAnchored(
        bytes32 indexed programmeRef,
        bytes32 indexed evidenceHash,
        uint32 version,
        string metadataCid,
        address indexed recordedBy,
        uint256 timestamp
    );

    event AllocationAnchored(
        bytes32 indexed allocationRef,
        bytes32 indexed programmeRef,
        bytes32 evidenceHash,
        uint256 amountMinorUnits,
        string currency,
        address indexed recordedBy,
        uint256 timestamp
    );

    event BeneficiaryApprovalAnchored(
        bytes32 indexed applicationRefHash,
        bytes32 indexed programmeRef,
        bytes32 approvalEvidenceHash,
        address indexed recordedBy,
        uint256 timestamp
    );

    event DistributionAnchored(
        bytes32 indexed batchRef,
        bytes32 indexed programmeRef,
        bytes32 evidenceHash,
        uint32 beneficiaryCount,
        address indexed recordedBy,
        uint256 timestamp
    );

    event DistributionCorrected(
        bytes32 indexed batchRef,
        bytes32 previousHash,
        bytes32 correctedHash,
        uint32 correctionIndex,
        string reasonCode,
        address indexed recordedBy,
        uint256 timestamp
    );

    modifier onlyRole(bytes32 role) {
        if (!_roles[role][msg.sender] && !_roles[DEFAULT_ADMIN_ROLE][msg.sender]) {
            revert Unauthorized(role, msg.sender);
        }
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert ContractPaused();
        _;
    }

    constructor(address initialAdmin) {
        if (initialAdmin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, initialAdmin);
        _grantRole(LGA_ADMIN_ROLE, initialAdmin);
        _grantRole(OFFICER_ROLE, initialAdmin);
        _grantRole(AUDITOR_ROLE, initialAdmin);
    }

    function hasRole(bytes32 role, address account) public view returns (bool) {
        return _roles[role][account];
    }

    function grantRole(bytes32 role, address account) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (account == address(0)) revert ZeroAddress();
        _grantRole(role, account);
    }

    function revokeRole(bytes32 role, address account) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (_roles[role][account]) {
            _roles[role][account] = false;
            emit RoleRevoked(role, account, msg.sender);
        }
    }

    function setPaused(bool nextPaused) external onlyRole(DEFAULT_ADMIN_ROLE) {
        paused = nextPaused;
        emit PausedStateChanged(nextPaused, msg.sender);
    }

    function computeAnchorKey(uint8 recordType, bytes32 refHash, uint32 version) public pure returns (bytes32) {
        return keccak256(abi.encode(recordType, refHash, version));
    }

    function anchorProgramme(
        bytes32 programmeRef,
        bytes32 evidenceHash,
        uint32 version,
        string calldata metadataCid
    ) external onlyRole(LGA_ADMIN_ROLE) whenNotPaused returns (bytes32 anchorKey) {
        if (programmeRef == bytes32(0) || evidenceHash == bytes32(0)) revert InvalidHash();
        if (version == 0) revert InvalidVersion();

        anchorKey = computeAnchorKey(TYPE_PROGRAMME, programmeRef, version);
        if (_anchors[anchorKey].exists) revert DuplicateAnchor(anchorKey);

        _anchors[anchorKey] = AnchorRecord({
            evidenceHash: evidenceHash,
            programmeRef: programmeRef,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            version: version,
            recordType: TYPE_PROGRAMME,
            exists: true
        });
        bytes32 latestKey = keccak256(abi.encode(TYPE_PROGRAMME, programmeRef));
        if (version > latestVersion[latestKey]) {
            latestVersion[latestKey] = version;
        }
        totalAnchors += 1;

        emit ProgrammeAnchored(programmeRef, evidenceHash, version, metadataCid, msg.sender, block.timestamp);
    }

    function anchorAllocation(
        bytes32 allocationRef,
        bytes32 programmeRef,
        bytes32 evidenceHash,
        uint256 amountMinorUnits,
        string calldata currency
    ) external onlyRole(LGA_ADMIN_ROLE) whenNotPaused returns (bytes32 anchorKey) {
        if (allocationRef == bytes32(0) || programmeRef == bytes32(0) || evidenceHash == bytes32(0)) {
            revert InvalidHash();
        }
        if (_allocations[allocationRef].exists) revert DuplicateAnchor(allocationRef);

        anchorKey = computeAnchorKey(TYPE_ALLOCATION, allocationRef, 1);
        _allocations[allocationRef] = AllocationRecord({
            evidenceHash: evidenceHash,
            programmeRef: programmeRef,
            amountMinorUnits: amountMinorUnits,
            currency: currency,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            exists: true
        });
        _anchors[anchorKey] = AnchorRecord({
            evidenceHash: evidenceHash,
            programmeRef: programmeRef,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            version: 1,
            recordType: TYPE_ALLOCATION,
            exists: true
        });
        latestVersion[keccak256(abi.encode(TYPE_ALLOCATION, allocationRef))] = 1;
        totalAnchors += 1;

        emit AllocationAnchored(
            allocationRef,
            programmeRef,
            evidenceHash,
            amountMinorUnits,
            currency,
            msg.sender,
            block.timestamp
        );
    }

    /**
     * @notice Anchors an approved beneficiary decision using pseudonymous references only (zero PII).
     */
    function anchorBeneficiaryApproval(
        bytes32 applicationRefHash,
        bytes32 programmeRef,
        bytes32 approvalEvidenceHash
    ) external onlyRole(LGA_ADMIN_ROLE) whenNotPaused returns (bytes32 anchorKey) {
        if (applicationRefHash == bytes32(0) || programmeRef == bytes32(0) || approvalEvidenceHash == bytes32(0)) {
            revert InvalidHash();
        }

        anchorKey = computeAnchorKey(TYPE_BENEFICIARY_APPROVAL, applicationRefHash, 1);
        if (_anchors[anchorKey].exists) revert DuplicateAnchor(anchorKey);

        _anchors[anchorKey] = AnchorRecord({
            evidenceHash: approvalEvidenceHash,
            programmeRef: programmeRef,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            version: 1,
            recordType: TYPE_BENEFICIARY_APPROVAL,
            exists: true
        });
        latestVersion[keccak256(abi.encode(TYPE_BENEFICIARY_APPROVAL, applicationRefHash))] = 1;
        totalAnchors += 1;

        emit BeneficiaryApprovalAnchored(
            applicationRefHash,
            programmeRef,
            approvalEvidenceHash,
            msg.sender,
            block.timestamp
        );
    }

    function anchorDistributionBatch(
        bytes32 batchRef,
        bytes32 programmeRef,
        bytes32 evidenceHash,
        uint32 beneficiaryCount
    ) external onlyRole(OFFICER_ROLE) whenNotPaused returns (bytes32 anchorKey) {
        if (batchRef == bytes32(0) || programmeRef == bytes32(0) || evidenceHash == bytes32(0)) {
            revert InvalidHash();
        }
        if (_distributions[batchRef].exists) revert DuplicateAnchor(batchRef);

        anchorKey = computeAnchorKey(TYPE_DISTRIBUTION_BATCH, batchRef, 1);
        _distributions[batchRef] = DistributionRecord({
            evidenceHash: evidenceHash,
            programmeRef: programmeRef,
            beneficiaryCount: beneficiaryCount,
            correctionCount: 0,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            exists: true
        });
        _anchors[anchorKey] = AnchorRecord({
            evidenceHash: evidenceHash,
            programmeRef: programmeRef,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            version: 1,
            recordType: TYPE_DISTRIBUTION_BATCH,
            exists: true
        });
        latestVersion[keccak256(abi.encode(TYPE_DISTRIBUTION_BATCH, batchRef))] = 1;
        totalAnchors += 1;

        emit DistributionAnchored(batchRef, programmeRef, evidenceHash, beneficiaryCount, msg.sender, block.timestamp);
    }

    /**
     * @notice Appends an auditable correction without deleting the original batch anchor.
     */
    function recordDistributionCorrection(
        bytes32 batchRef,
        bytes32 correctedHash,
        string calldata reasonCode
    ) external onlyRole(LGA_ADMIN_ROLE) whenNotPaused returns (bytes32 anchorKey) {
        DistributionRecord storage dist = _distributions[batchRef];
        if (!dist.exists) revert AnchorNotFound(batchRef);
        if (correctedHash == bytes32(0)) revert InvalidHash();

        bytes32 previousHash = dist.evidenceHash;
        dist.correctionCount += 1;
        dist.evidenceHash = correctedHash;
        dist.timestamp = block.timestamp;
        dist.recordedBy = msg.sender;

        uint32 nextVersion = dist.correctionCount + 1;
        anchorKey = computeAnchorKey(TYPE_DISTRIBUTION_BATCH, batchRef, nextVersion);
        _anchors[anchorKey] = AnchorRecord({
            evidenceHash: correctedHash,
            programmeRef: dist.programmeRef,
            timestamp: block.timestamp,
            recordedBy: msg.sender,
            version: nextVersion,
            recordType: TYPE_DISTRIBUTION_BATCH,
            exists: true
        });
        latestVersion[keccak256(abi.encode(TYPE_DISTRIBUTION_BATCH, batchRef))] = nextVersion;
        totalAnchors += 1;

        emit DistributionCorrected(
            batchRef,
            previousHash,
            correctedHash,
            dist.correctionCount,
            reasonCode,
            msg.sender,
            block.timestamp
        );
    }

    function verifyAnchor(
        uint8 recordType,
        bytes32 refHash,
        uint32 version,
        bytes32 expectedHash
    ) external view returns (bool matches, bytes32 storedHash, uint256 timestamp, address recordedBy, uint32 resolvedVersion) {
        resolvedVersion = version == 0 ? latestVersion[keccak256(abi.encode(recordType, refHash))] : version;
        if (resolvedVersion == 0) {
            return (false, bytes32(0), 0, address(0), 0);
        }
        AnchorRecord storage rec = _anchors[computeAnchorKey(recordType, refHash, resolvedVersion)];
        if (!rec.exists) {
            return (false, bytes32(0), 0, address(0), resolvedVersion);
        }
        return (rec.evidenceHash == expectedHash, rec.evidenceHash, rec.timestamp, rec.recordedBy, rec.version);
    }

    function getAnchor(uint8 recordType, bytes32 refHash, uint32 version) external view returns (AnchorRecord memory) {
        return _anchors[computeAnchorKey(recordType, refHash, version)];
    }

    function _grantRole(bytes32 role, address account) private {
        if (!_roles[role][account]) {
            _roles[role][account] = true;
            emit RoleGranted(role, account, msg.sender);
        }
    }
}
