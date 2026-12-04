// Types only — all data is loaded from the API

export type Section =
  | "Overview"
  | "Farmers"
  | "Staff"
  | "Programmes"
  | "Applications"
  | "Beneficiaries"
  | "Distribution"
  | "Budgets"
  | "Uploads & Notices"
  | "Complaints"
  | "Notifications"
  | "Blockchain"
  | "Audit log"
  | "Reports";

export type VerificationStatus =
  | "Not verified"
  | "Pending verification"
  | "Partially verified"
  | "Verified"
  | "Rejected";

export type Farmer = {
  id: string;
  name: string;
  email?: string | null;
  community: string;
  phone: string;
  farms: number;
  farmLocation?: string;
  farmSize?: number;
  farmingType?: string;
  crops?: string[];
  nin?: string | null;
  verification: VerificationStatus;
  joined: string;
};

export type StaffAccount = {
  id: string;
  email: string;
  role: "admin" | "staff";
  mustChangePassword: boolean;
  createdAt: string;
};

export type StaffDraft = {
  staffRole: "admin" | "staff";
  email: string;
};

export type ProgrammeStatus =
  | "Draft"
  | "Pending Authorization"
  | "Published"
  | "Active"
  | "Closing soon"
  | "Closed"
  | "Suspended"
  | "Completed";

export type ProgrammeCategory =
  | "Fertilizer"
  | "Improved seeds"
  | "Equipment"
  | "Financial support";

export type Programme = {
  name: string;
  category: ProgrammeCategory;
  period: string;
  applicants: number;
  status: ProgrammeStatus;
  budget?: number;
  beneficiaryLimit?: number;
  eligibilityRules?: string;
  description?: string;
};

export type ApplicationStatus =
  | "Draft"
  | "Submitted"
  | "Under Review"
  | "Recommended"
  | "Returned for Correction"
  | "Approved"
  | "Rejected"
  | "Waitlisted"
  | "Withdrawn"
  | "Officer review"
  | "Awaiting decision"
  | "Returned";

export type Application = {
  reference: string;
  farmer: string;
  farmerId?: string;
  programme: string;
  submitted: string;
  stage: ApplicationStatus;
  reviewNote?: string;
  decisionReason?: string;
  requestedItem?: string;
  requestedQuantity?: string;
};

export type Beneficiary = {
  id: string;
  farmer: string;
  farmerId: string;
  programme: string;
  approved: string;
  entitlement: string;
  distribution: "Awaiting distribution" | "Scheduled" | "Received" | "Disputed";
  farmerConfirmed?: boolean;
  farmerNote?: string;
  anchorHash?: string;
  anchorStatus?: string;
  txHash?: string;
};

export type DistributionBatch = {
  id: string;
  name: string;
  programme: string;
  location: string;
  beneficiaries: number;
  status: "Planned" | "In progress" | "Completed" | "Cancelled";
  date?: string;
  officer?: string;
  evidenceHash?: string;
};

export type Budget = {
  id: string;
  programme: string;
  authorizedAmount: number;
  proposedAllocation: number;
  approvedAllocation: number;
  committed: number;
  disbursed: number;
  remaining: number;
  status: "Draft" | "Proposed" | "Approved" | "Active" | "Closed";
  createdAt: string;
};

export type UploadCategory =
  | "Announcement"
  | "Programme guide"
  | "Distribution schedule"
  | "Eligibility circular"
  | "Form / Template"
  | "Other";

export type UploadItem = {
  id: string;
  title: string;
  category: UploadCategory;
  programme?: string;
  description?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  sha256Hash?: string;
  visibleToFarmers: boolean;
  uploadedBy: string;
  createdAt: string;
};

export type BlockchainAnchor = {
  id: string;
  referenceType: "Programme" | "Allocation" | "Beneficiary" | "DistributionBatch";
  referenceId: string;
  programme?: string | null;
  refHash: string;
  payloadHash: string;
  encodedCalldata: string;
  version: number;
  network: string;
  chainId: number;
  contractAddress?: string | null;
  txHash?: string | null;
  blockNumber?: number | null;
  status: "CONFIRMED" | "ANCHORED_LOCAL" | "FAILED";
  failureReason?: string | null;
  anchoredBy: string;
  verifiedAt?: string | null;
  createdAt: string;
};

export type BlockchainVerificationCheck = {
  id: string;
  referenceType: string;
  referenceId: string;
  result: string;
  details: string;
  checkedBy: string;
  checkedAt: string;
};

export type BlockchainOverview = {
  contract: {
    name: string;
    solidityVersion: string;
    bytecodeHash: string;
    bytecodeSize: number;
    functions: string[];
    events: string[];
  };
  network: {
    name: string;
    chainId: number;
    contractAddress: string | null;
    liveRpcConfigured: boolean;
  };
  anchors: BlockchainAnchor[];
  checks: BlockchainVerificationCheck[];
};

export type Complaint = {
  id: string;
  reference: string;
  farmerId?: string;
  complainant: string;
  subject: string;
  description?: string;
  category: "Application decision" | "Distribution" | "Officer conduct" | "Programme rules" | "Fraud" | "Other";
  status: "Open" | "Assigned" | "Under Investigation" | "Resolved" | "Escalated" | "Closed";
  priority: "Low" | "Medium" | "High" | "Critical";
  submitted: string;
  assignedTo?: string;
  resolution?: string;
};

export type Notification = {
  id: string;
  type: "info" | "success" | "warning" | "action";
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
  link?: string;
};

export type AuditEntry = {
  id: string;
  actor: string;
  actorRole: string;
  action: string;
  resource: string;
  resourceId?: string;
  detail?: string;
  ipAddress?: string;
  timestamp: string;
};

export type DashboardSummary = {
  totalFarmers: number;
  verifiedFarmers: number;
  totalApplications: number;
  pendingApplications: number;
  approvedApplications: number;
  activeProgrammes: number;
};

export const sectionDescriptions: Record<Section, string> = {
  Overview: "Operational command centre across Ushongo Local Government Area.",
  Farmers: "Manage farmer records, farm profiles, and officer verification status.",
  Staff: "Provision agricultural officer and LGA administrator accounts.",
  Programmes: "Create, publish, and monitor agricultural subsidy programmes.",
  Applications: "Review farmer applications and record officer or administrator decisions.",
  Beneficiaries: "Track approved beneficiaries, distribution progress, and receipt hashes.",
  Distribution: "Record and monitor subsidy batch delivery across wards and communities.",
  Budgets: "Manage authorized programme budgets, allocations, and disbursements.",
  "Uploads & Notices": "Publish circulars, guides, schedules, and documents visible in the Farmer Portal.",
  Complaints: "Handle complaints, fraud reports, and compliance investigations.",
  Notifications: "Review system alerts and operational activity updates.",
  Blockchain: "Anchor zero-PII subsidy approvals and distribution batches to the Ethereum ASMSRegistry.",
  "Audit log": "Append-only record of sensitive staff and farmer actions.",
  Reports: "Review programme metrics and export operational CSV reports.",
};
