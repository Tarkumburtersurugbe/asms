// Standardised Ushongo Local Government Area (Benue State, Nigeria) wards, communities & reference data

export const USHONGO_WARDS = [
  {
    code: "USH-W01",
    name: "Lessel",
    communities: ["Lessel", "Tse-Agberagba Junction", "Gbe", "Mbaav"],
    lat: 7.058,
    lng: 9.218,
  },
  {
    code: "USH-W02",
    name: "Atikyese",
    communities: ["Ushongo Town", "Atikyese", "Mbaadiga", "Agbough"],
    lat: 7.124,
    lng: 9.261,
  },
  {
    code: "USH-W03",
    name: "Ikov",
    communities: ["Ikov", "Kartyo", "Mbayem", "Agera"],
    lat: 7.145,
    lng: 9.335,
  },
  {
    code: "USH-W04",
    name: "Mbaaka",
    communities: ["Mbaaka", "Alabar", "Gungul", "Tyogbenda"],
    lat: 7.082,
    lng: 9.182,
  },
  {
    code: "USH-W05",
    name: "Mbagba",
    communities: ["Mbagba", "Wajir", "Tsar", "Igyorov"],
    lat: 7.018,
    lng: 9.245,
  },
  {
    code: "USH-W06",
    name: "Mbagwaza",
    communities: ["Mbagwaza", "Adi", "Tse-Iorpuu", "Gbajimba-Ushongo"],
    lat: 7.105,
    lng: 9.298,
  },
  {
    code: "USH-W07",
    name: "Mbaikyase",
    communities: ["Mbaikyase", "Kough", "Abuku", "Mbaakaa"],
    lat: 7.039,
    lng: 9.312,
  },
  {
    code: "USH-W08",
    name: "Mbakuha",
    communities: ["Mbakuha", "Tse-Kucha", "Aondoana-Ushongo", "Ugbema Road"],
    lat: 7.168,
    lng: 9.235,
  },
  {
    code: "USH-W09",
    name: "Mbawev",
    communities: ["Mbawev", "Tse-Gba", "Mbaduku Border", "Nyambuan"],
    lat: 6.995,
    lng: 9.288,
  },
  {
    code: "USH-W10",
    name: "Mbayegh",
    communities: ["Mbayegh", "Mbatyough", "Tse-Amadu", "Iorkyaa"],
    lat: 7.072,
    lng: 9.354,
  },
  {
    code: "USH-W11",
    name: "Utange",
    communities: ["Utange", "Mbaasor", "Anshungu", "Gbaange"],
    lat: 7.192,
    lng: 9.292,
  },
];

export const REGISTRATION_SOURCES = [
  "self-registration",
  "assisted",
  "field_officer",
  "cooperative_referral",
];

export const VERIFICATION_STATUSES = [
  "Not verified",
  "Pending verification",
  "Partially verified",
  "Verified",
  "Rejected",
  "Suspended",
];

export const MARKETPLACE_CATEGORIES = [
  "Grains & Cereals",
  "Tubers & Roots",
  "Vegetables",
  "Fruits",
  "Legumes",
  "Livestock",
  "Poultry",
  "Fish & Aquaculture",
  "Cash Crops",
  "Processed Foods",
  "Seeds & Seedlings",
];

export function findWardByCommunityOrName(wardName, communityName) {
  if (wardName) {
    const exact = USHONGO_WARDS.find((w) => w.name.toLowerCase() === String(wardName).trim().toLowerCase());
    if (exact) return exact;
  }
  if (communityName) {
    const clean = String(communityName).trim().toLowerCase();
    const matched = USHONGO_WARDS.find(
      (w) => w.name.toLowerCase() === clean || w.communities.some((c) => c.toLowerCase() === clean),
    );
    if (matched) return matched;
  }
  return null;
}
