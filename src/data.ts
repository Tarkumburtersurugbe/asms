// Types only — all data is loaded from the API

export type Section =
  | "Overview"
  | "Farmers"
  | "Farms & Map"
  | "Cooperatives & Officers"
  | "Staff"
  | "Programmes"
  | "Applications"
  | "Beneficiaries"
  | "Inventory & Suppliers"
  | "Distribution"
  | "Budgets"
  | "Marketplace"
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
  | "Rejected"
  | "Suspended";

export type RegistrationSource =
  | "self-registration"
  | "assisted"
  | "field_officer"
  | "cooperative_referral";

export type Farmer = {
  id: string;
  name: string;
  email?: string | null;
  community: string;
  ward?: string;
  phone: string;
  farms: number;
  farmLocation?: string;
  farmSize?: number;
  farmingType?: string;
  crops?: string[];
  registrationSource?: RegistrationSource;
  cooperativeId?: string | null;
  cooperativeName?: string | null;
  gender?: string | null;
  isTestRecord?: boolean;
  nin?: string | null;
  verification: VerificationStatus;
  joined: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

export type WardMeta = {
  code: string;
  name: string;
  lga: string;
  state: string;
  lat: number;
  lng: number;
};

export type CommunityMeta = {
  id: string;
  ward: string;
  name: string;
};

export type FarmRecord = {
  id: string;
  farmerId: string;
  farmerName?: string;
  farmerVerification?: string;
  isTestRecord?: boolean;
  name: string;
  ward: string;
  community: string;
  sizeHectares: number;
  farmingType: string;
  crops: string[];
  season: string;
  latitude?: number | null;
  longitude?: number | null;
  landOwnership?: string | null;
  verificationStatus: string;
  notes?: string | null;
  createdAt?: string;
  records?: CropLivestockRecord[];
};

export type CropLivestockRecord = {
  id: string;
  farm_id: string;
  farmer_id: string;
  record_type: "Crop" | "Livestock";
  item_name: string;
  season: string;
  quantity_value: number;
  unit: string;
  expected_yield?: string | null;
  notes?: string | null;
  created_at: string;
};

export type DuplicateCandidate = {
  id: string;
  farmerId: string;
  farmerName: string;
  farmerPhone: string;
  farmerWard?: string;
  farmerCommunity: string;
  farmerVerification: string;
  matchedFarmerId: string;
  matchedName: string;
  matchedPhone: string;
  matchedWard?: string;
  matchedCommunity: string;
  matchedVerification: string;
  matchReason: string;
  confidence: "High" | "Medium" | "Low";
  status: "Pending Review" | "Confirmed Separate" | "Merged" | "Dismissed";
  reviewedBy?: string | null;
  reviewNote?: string | null;
  createdAt: string;
};

export type Cooperative = {
  id: string;
  code: string;
  name: string;
  ward: string;
  community: string;
  leaderName: string;
  leaderPhone?: string | null;
  memberCount: number;
  status: "Active" | "Pending Review" | "Suspended";
  notes?: string | null;
  createdAt: string;
};

export type FieldOfficer = {
  id: string;
  userId?: string | null;
  name: string;
  email: string;
  phone?: string | null;
  assignedWards: string[];
  assignedCommunities: string[];
  status: "Active" | "Inactive";
  createdAt: string;
};

export type FieldVisit = {
  id: string;
  officer_id: string;
  officer_name?: string;
  farmer_id: string;
  farmer_name?: string;
  farmer_ward?: string;
  farm_id?: string | null;
  visit_type: string;
  outcome: string;
  follow_up_action?: string | null;
  notes?: string | null;
  visited_at: string;
};

export type Supplier = {
  id: string;
  name: string;
  contactName: string;
  phone: string;
  email?: string | null;
  ward: string;
  categories: string[];
  verificationStatus: "Pending Verification" | "Verified" | "Suspended";
  notes?: string | null;
  createdAt: string;
};

export type InventoryItem = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  warehouseLocation: string;
  programme?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  quantityReceived: number;
  quantityAllocated: number;
  quantityIssued: number;
  currentBalance: number;
  reorderLevel: number;
  lowStock: boolean;
  updatedAt: string;
};

export type InventoryMovement = {
  id: string;
  inventoryId: string;
  itemName: string;
  unit: string;
  movementType: "Stock Received" | "Programme Allocation" | "Issued / Distributed" | "Adjustment" | "Returned";
  quantity: number;
  sourceOrDestination: string;
  reference?: string | null;
  reason?: string | null;
  recordedBy: string;
  createdAt: string;
};

export type CollectionRecord = {
  id: string;
  allocation_id: string;
  beneficiary_id: string;
  farmer_id: string;
  collected_quantity: number;
  unit: string;
  confirmation_method: string;
  receipt_reference: string;
  collected_at: string;
  status: "Collected" | "Partial" | "Disputed" | "Corrected";
  notes?: string | null;
  recorded_by: string;
};

export type AllocationRecord = {
  id: string;
  beneficiaryId: string;
  farmerId: string;
  farmerName: string;
  ward?: string;
  community?: string;
  programme: string;
  inventoryId?: string | null;
  itemName: string;
  allocatedQuantity: number;
  unit: string;
  distributionPoint: string;
  supplierOrOfficer: string;
  expectedDate?: string | null;
  status: "Pending" | "Partially Collected" | "Collected" | "Uncollected" | "Cancelled" | "Disputed";
  overrideReason?: string | null;
  createdBy: string;
  createdAt: string;
  collections: CollectionRecord[];
};

export type AnalyticsData = {
  refreshedAt: string;
  testRecordsExcluded: number;
  incompleteRecords: number;
  verificationCounts: { status: string; count: number }[];
  wardCoverage: { ward: string; farmers: number; verified: number; hectares: number }[];
  cropDistribution: { crop: string; count: number }[];
  farmingTypes: { type: string; count: number }[];
  registrationTrends: { period: string; count: number }[];
  programmeDelivery: { programme: string; applications: number; approved: number; allocatedQty: number; collectedQty: number }[];
  inventoryTotals: { received: number; allocated: number; issued: number; balance: number; lowStockItems: number };
};

export type MarketplaceListing = {
  id: string;
  farmer_id?: string;
  farmer_name?: string;
  seller_display_name?: string;
  sellerDisplayName?: string;
  ward: string;
  community: string;
  category: string;
  title: string;
  description: string;
  quantity_available?: number;
  quantityAvailable?: number;
  unit: string;
  price_ngn?: number;
  priceNgn?: number;
  availability_status?: string;
  availabilityStatus?: string;
  moderation_status?: "Pending Review" | "Approved" | "Rejected" | "Flagged";
  moderationStatus?: "Pending Review" | "Approved" | "Rejected" | "Flagged";
  moderation_note?: string | null;
  moderationNote?: string | null;
  image_key?: string;
  imageKey?: string;
  created_at?: string;
  createdAt?: string;
};

export type MarketplaceInquiry = {
  id: string;
  listing_id: string;
  listing_title: string;
  buyer_name: string;
  buyer_contact: string;
  requested_quantity: string;
  message?: string | null;
  status: string;
  created_at: string;
};

export type NotificationDelivery = {
  id: string;
  farmerId?: string | null;
  farmerName?: string | null;
  recipient: string;
  channel: "in-app" | "email" | "sms";
  templateType: string;
  subject: string;
  body?: string | null;
  status: "sent" | "accepted" | "simulated" | "failed";
  providerRef?: string | null;
  errorMessage?: string | null;
  attempts: number;
  createdAt: string;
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
  Overview: "Operational command centre and real-time analytics across Ushongo Local Government Area.",
  Farmers: "Manage farmer profiles, ward/community filters, verification history, duplicate review, and CSV/Excel import.",
  "Farms & Map": "Multi-farm parcels, seasonal crops and livestock, and interactive OpenStreetMap geospatial view.",
  "Cooperatives & Officers": "Register farmer cooperatives, assign field officers to wards, and record field inspection visits.",
  Staff: "Provision agricultural officer and LGA administrator accounts.",
  Programmes: "Create, publish, and monitor agricultural subsidy programmes.",
  Applications: "Review farmer applications and record officer or administrator decisions.",
  Beneficiaries: "Track approved beneficiaries, distribution progress, and receipt hashes.",
  "Inventory & Suppliers": "Manage verified input suppliers, warehouse balances, and stock movement ledgers.",
  Distribution: "Allocate inputs from available stock and record physical farmer collections separately from approvals.",
  Budgets: "Manage authorized programme budgets, allocations, and disbursements.",
  Marketplace: "Review, approve, or flag farmer produce listings and buyer inquiries before public visibility.",
  "Uploads & Notices": "Publish circulars, guides, schedules, and documents visible in the Farmer Portal.",
  Complaints: "Handle complaints, fraud reports, and compliance investigations.",
  Notifications: "Review system alerts and SMS/email delivery attempts.",
  Blockchain: "Anchor zero-PII subsidy approvals and distribution batches to the ASMSRegistry evidence contract.",
  "Audit log": "Append-only record of sensitive staff and farmer actions.",
  Reports: "Review ward and programme metrics and export filtered CSV, Excel (.xlsx), and PDF reports.",
};
