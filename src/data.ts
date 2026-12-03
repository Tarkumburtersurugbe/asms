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
  | "Complaints"
  | "Notifications"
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
};

export type Beneficiary = {
  id: string;
  farmer: string;
  farmerId: string;
  programme: string;
  approved: string;
  entitlement: string;
  distribution: "Awaiting distribution" | "Scheduled" | "Received" | "Disputed";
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

export type Complaint = {
  id: string;
  reference: string;
  complainant: string;
  subject: string;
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
  Overview: "Here's what's happening across your local government area.",
  Farmers: "Manage farmer records and verification status.",
  Staff: "Provision staff and administrator accounts.",
  Programmes: "Create and monitor agricultural support programmes.",
  Applications: "Review farmer applications and track decisions.",
  Beneficiaries: "View farmers approved to receive programme support.",
  Distribution: "Record and monitor subsidy distribution activity.",
  Budgets: "Manage programme budgets and LGA allocations.",
  Complaints: "Handle complaints, fraud reports and investigations.",
  Notifications: "Review system alerts and activity notifications.",
  "Audit log": "Traceable record of all sensitive system actions.",
  Reports: "Review programme performance and local activity.",
};
