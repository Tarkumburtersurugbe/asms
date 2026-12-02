export type Section =
  | "Overview"
  | "Farmers"
  | "Staff"
  | "Programmes"
  | "Applications"
  | "Beneficiaries"
  | "Distribution"
  | "Reports";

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
  verification: "Verified" | "Pending" | "Not verified";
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

export type Programme = {
  name: string;
  category: string;
  period: string;
  applicants: number;
  status: "Active" | "Draft" | "Closing soon";
};

export type Application = {
  reference: string;
  farmer: string;
  farmerId?: string;
  programme: string;
  submitted: string;
  stage: "Officer review" | "Awaiting decision" | "Approved" | "Returned";
};

export type Beneficiary = {
  id: string;
  farmer: string;
  farmerId: string;
  programme: string;
  approved: string;
  entitlement: string;
  distribution: "Awaiting distribution" | "Received";
};

export type DistributionBatch = {
  id: string;
  name: string;
  programme: string;
  location: string;
  beneficiaries: number;
  status: "Planned" | "In progress" | "Completed";
};

export const initialFarmers: Farmer[] = [
  { id: "ASMS-USH-001284", name: "Aondoakaa Iorfa", community: "Lessel", phone: "+234 803 555 0142", farms: 2, verification: "Verified", joined: "12 Nov 2026" },
  { id: "ASMS-USH-001283", name: "Terver Terkimbi", community: "Ushongo", phone: "+234 806 555 0198", farms: 1, verification: "Pending", joined: "12 Nov 2026" },
  { id: "ASMS-USH-001282", name: "Mnena Aondohemba", community: "Atikyongo", phone: "+234 809 555 0167", farms: 3, farmLocation: "Atikyongo", farmSize: 2.5, farmingType: "Mixed cropping", crops: ["Maize", "Cassava"], verification: "Verified", joined: "11 Nov 2026" },
  { id: "ASMS-USH-001281", name: "Iorwuese Agera", community: "Lessel", phone: "+234 701 555 0109", farms: 1, verification: "Not verified", joined: "10 Nov 2026" },
  { id: "ASMS-USH-001280", name: "Terwase Ushahemba", community: "Mbaaka", phone: "+234 805 555 0123", farms: 2, verification: "Verified", joined: "10 Nov 2026" },
  { id: "ASMS-USH-001279", name: "Aondoaver Torkuma", community: "Ushongo", phone: "+234 802 555 0114", farms: 1, verification: "Pending", joined: "09 Nov 2026" },
];

export const programmes: Programme[] = [
  { name: "2026 Wet Season Fertilizer Support", category: "Fertilizer", period: "Jun 01 – Dec 15, 2026", applicants: 1248, status: "Active" },
  { name: "Improved Maize Seed Initiative", category: "Improved seeds", period: "Aug 10 – Nov 30, 2026", applicants: 842, status: "Closing soon" },
  { name: "Smallholder Equipment Access", category: "Equipment", period: "Coming soon", applicants: 0, status: "Draft" },
];

export const applications: Application[] = [
  { reference: "APP-2026-0842", farmer: "Terver Terkimbi", programme: "Wet Season Fertilizer Support", submitted: "Today, 09:42", stage: "Officer review" },
  { reference: "APP-2026-0841", farmer: "Mnena Aondohemba", programme: "Improved Maize Seed Initiative", submitted: "Today, 09:18", stage: "Awaiting decision" },
  { reference: "APP-2026-0840", farmer: "Iorwuese Agera", programme: "Wet Season Fertilizer Support", submitted: "Yesterday", stage: "Officer review" },
  { reference: "APP-2026-0839", farmer: "Terwase Ushahemba", programme: "Improved Maize Seed Initiative", submitted: "Yesterday", stage: "Approved" },
  { reference: "APP-2026-0838", farmer: "Aondoaver Torkuma", programme: "Wet Season Fertilizer Support", submitted: "10 Nov 2026", stage: "Returned" },
];

export const initialBeneficiaries: Beneficiary[] = [
  { id: "BEN-2026-001", farmer: "Terwase Ushahemba", farmerId: "ASMS-USH-001280", programme: "Improved Maize Seed Initiative", approved: "12 Nov 2026", entitlement: "25 kg maize seed", distribution: "Received" },
  { id: "BEN-2026-002", farmer: "Aondoakaa Iorfa", farmerId: "ASMS-USH-001284", programme: "Wet Season Fertilizer Support", approved: "14 Nov 2026", entitlement: "2 bags NPK fertilizer", distribution: "Received" },
  { id: "BEN-2026-003", farmer: "Mnena Aondohemba", farmerId: "ASMS-USH-001282", programme: "Improved Maize Seed Initiative", approved: "14 Nov 2026", entitlement: "25 kg maize seed", distribution: "Awaiting distribution" },
];

export const initialDistributionBatches: DistributionBatch[] = [
  { id: "DST-2026-001", name: "Ushongo Central collection point", programme: "Wet Season Fertilizer Support", location: "Ushongo", beneficiaries: 186, status: "Completed" },
  { id: "DST-2026-002", name: "Lessel community distribution", programme: "Wet Season Fertilizer Support", location: "Lessel", beneficiaries: 142, status: "Completed" },
  { id: "DST-2026-003", name: "Atikyongo ward collection", programme: "Wet Season Fertilizer Support", location: "Atikyongo", beneficiaries: 98, status: "Completed" },
  { id: "DST-2026-004", name: "Mbaaka input distribution", programme: "Wet Season Fertilizer Support", location: "Mbaaka", beneficiaries: 76, status: "In progress" },
];

export const sectionDescriptions: Record<Section, string> = {
  Overview: "Here’s what’s happening across your local government area.",
  Farmers: "Manage farmer records and verification status.",
  Staff: "Provision staff and administrator accounts.",
  Programmes: "Create and monitor agricultural support programmes.",
  Applications: "Review farmer applications and track decisions.",
  Beneficiaries: "View farmers approved to receive programme support.",
  Distribution: "Record and monitor subsidy distribution activity.",
  Reports: "Review programme performance and local activity.",
};
