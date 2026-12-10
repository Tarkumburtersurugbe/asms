import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Leaf,
  MapPin,
  Menu,
  PackageCheck,
  Search,
  ShieldCheck,
  ShoppingBasket,
  Sprout,
  Users,
  X,
} from "lucide-react";
import { apiRequest } from "./auth";
import type { MarketplaceListing } from "./data";
import heroImg from "./assets/images/hero_benue_harvest_1796892821770.jpg";
import pillarImg from "./assets/images/pillar_field_verification_1796892821497.jpg";
import yamImg from "./assets/images/market_yam_tubers_1796892821374.jpg";
import grainsImg from "./assets/images/market_cassava_grains_1796892821095.jpg";

type PublicPage = "home" | "about" | "transparency" | "marketplace";

type PublicOverview = {
  totals: {
    totalFarmers: number;
    verifiedFarmers: number;
    totalHectares: number;
    wardsCovered: number;
    totalWards: number;
    activeProgrammes: number;
    completedCollections: number;
    approvedListings: number;
    incompleteRecords: number;
  };
  programmes: { name: string; category: string; period: string; status: string; beneficiaryLimit: number | null }[];
  wardBreakdown: { ward: string; farmers: number; verified: number }[];
  refreshedAt: string;
};

const MARKET_CATEGORIES = [
  "All Categories",
  "Grains & Cereals",
  "Tubers & Roots",
  "Yams & Tubers",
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

const STRATEGY_PILLARS = [
  {
    index: "01",
    domain: "Farmer Registry",
    title: "Verified Farmer & Multi-Farm Registry",
    description:
      "Unique ASMS Farmer IDs across all 11 wards with cooperative referrals, assisted officer intake, and human duplicate checks.",
    actionLabel: "Register or Verify Profile",
    target: "farmer-portal" as const,
  },
  {
    index: "02",
    domain: "Geospatial Mapping",
    title: "Geospatial Asset & Crop Mapping",
    description:
      "Multiple farm parcels per farmer plotted with OpenStreetMap ward coverage while keeping private home locations restricted.",
    actionLabel: "View Ward Participation",
    target: "transparency" as const,
  },
  {
    index: "03",
    domain: "Input Accountability",
    title: "Stock-Controlled Subsidy Delivery",
    description:
      "Programme budgets and inventory balances reconciled with physical farmer collection receipts, never assuming approval equals handover.",
    actionLabel: "Inspect Programme Ledger",
    target: "transparency" as const,
  },
  {
    index: "04",
    domain: "Market Access",
    title: "Moderated Cooperative Marketplace",
    description:
      "Connects buyers to approved Ushongo yam, cassava, maize, and soybean producers while protecting private farmer data.",
    actionLabel: "Browse Approved Produce",
    target: "marketplace" as const,
  },
];

function resolveListingImage(key?: string): string {
  if (key === "yam") return yamImg;
  if (key === "field") return pillarImg;
  return grainsImg;
}

export default function PublicGateway({
  initialPage = "home",
  onOpenFarmerPortal,
}: {
  initialPage?: PublicPage;
  onOpenFarmerPortal: () => void;
}) {
  const [page, setPage] = useState<PublicPage>(initialPage);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [overview, setOverview] = useState<PublicOverview | null>(null);
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [selectedCategory, setSelectedCategory] = useState("All Categories");
  const [selectedWard, setSelectedWard] = useState("All Wards");
  const [marketQuery, setMarketQuery] = useState("");
  const [loadingMarket, setLoadingMarket] = useState(false);

  const [inquiryTarget, setInquiryTarget] = useState<MarketplaceListing | null>(null);
  const [inquiryForm, setInquiryForm] = useState({ buyerName: "", buyerContact: "", requestedQuantity: "", message: "" });
  const [inquiryNotice, setInquiryNotice] = useState("");
  const [inquiryError, setInquiryError] = useState("");
  const [inquiryBusy, setInquiryBusy] = useState(false);

  const navigate = (next: PublicPage, path: string) => {
    setPage(next);
    setMobileMenuOpen(false);
    if (window.location.pathname !== path) {
      window.history.pushState(null, "", path);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handlePillarAction = (target: "farmer-portal" | "transparency" | "marketplace") => {
    if (target === "farmer-portal") {
      onOpenFarmerPortal();
      return;
    }
    if (target === "transparency") {
      navigate("transparency", "/transparency");
      return;
    }
    navigate("marketplace", "/marketplace");
  };

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<PublicOverview>("/api/public/overview");
      setOverview(res);
    } catch {
      // Keep public gateway graceful if overview is temporarily unreachable
    }
  }, []);

  const loadMarketplace = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const params = new URLSearchParams();
      if (page === "marketplace") {
        if (selectedCategory !== "All Categories") params.set("category", selectedCategory);
        if (selectedWard !== "All Wards") params.set("ward", selectedWard);
        if (marketQuery.trim()) params.set("q", marketQuery.trim());
      }
      const res = await apiRequest<{ listings: MarketplaceListing[]; categoryCounts: Record<string, number> }>(
        `/api/public/marketplace?${params.toString()}`,
      );
      setListings(res.listings);
      setCategoryCounts(res.categoryCounts);
    } catch {
      setListings([]);
    } finally {
      setLoadingMarket(false);
    }
  }, [page, selectedCategory, selectedWard, marketQuery]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (page === "home" || page === "marketplace") {
      void loadMarketplace();
    }
  }, [page, loadMarketplace]);

  const submitInquiry = async (event: FormEvent) => {
    event.preventDefault();
    if (!inquiryTarget) return;
    setInquiryError("");
    setInquiryBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; id: string }>(`/api/public/marketplace/${encodeURIComponent(inquiryTarget.id)}/inquiries`, {
        method: "POST",
        body: JSON.stringify(inquiryForm),
      });
      setInquiryNotice(`Inquiry ${res.id} submitted. An Ushongo ASMS coordinator will connect you with the seller without exposing private registry details.`);
      setInquiryForm({ buyerName: "", buyerContact: "", requestedQuantity: "", message: "" });
      setInquiryTarget(null);
    } catch (error) {
      setInquiryError(error instanceof Error ? error.message : "Could not send inquiry.");
    } finally {
      setInquiryBusy(false);
    }
  };

  const wardsList = ["All Wards", "Lessel", "Atikyese", "Ikov", "Mbaaka", "Mbagba", "Mbagwaza", "Mbaikyase", "Mbakuha", "Mbawev", "Mbayegh", "Utange"];
  const featuredListings = listings.slice(0, 3);
  const topWards = (overview?.wardBreakdown ?? []).slice(0, 6);
  const maxWardFarmers = Math.max(1, ...topWards.map((w) => w.farmers));

  return (
    <div className="gw-shell">
      {/* Strict 3-Zone Top Bar */}
      <header className="gw-topbar">
        <div className="gw-topbar-inner">
          <a
            href="/"
            className="gw-wordmark"
            onClick={(e) => { e.preventDefault(); navigate("home", "/"); }}
          >
            <span className="gw-wordmark-badge" aria-hidden="true">
              <Leaf size={17} />
            </span>
            <span className="gw-wordmark-text">
              <strong>ASMS Ushongo</strong>
              <small>Benue State LGA Portal</small>
            </span>
          </a>

          <nav className="gw-nav" aria-label="Public navigation">
            <button type="button" className={page === "home" ? "gw-nav-link active" : "gw-nav-link"} onClick={() => navigate("home", "/")}>Home</button>
            <button type="button" className={page === "about" ? "gw-nav-link active" : "gw-nav-link"} onClick={() => navigate("about", "/about")}>About</button>
            <button type="button" className={page === "transparency" ? "gw-nav-link active" : "gw-nav-link"} onClick={() => navigate("transparency", "/transparency")}>Transparency Hub</button>
            <button type="button" className={page === "marketplace" ? "gw-nav-link active" : "gw-nav-link"} onClick={() => navigate("marketplace", "/marketplace")}>Marketplace</button>
          </nav>

          <div className="gw-top-cta">
            <button type="button" className="gw-primary-btn" onClick={onOpenFarmerPortal}>
              Farmer Portal <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="gw-mobile-menu-btn"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="gw-mobile-drawer">
            <button type="button" className={page === "home" ? "gw-mobile-link active" : "gw-mobile-link"} onClick={() => navigate("home", "/")}>Home</button>
            <button type="button" className={page === "about" ? "gw-mobile-link active" : "gw-mobile-link"} onClick={() => navigate("about", "/about")}>About</button>
            <button type="button" className={page === "transparency" ? "gw-mobile-link active" : "gw-mobile-link"} onClick={() => navigate("transparency", "/transparency")}>Transparency Hub</button>
            <button type="button" className={page === "marketplace" ? "gw-mobile-link active" : "gw-mobile-link"} onClick={() => navigate("marketplace", "/marketplace")}>Marketplace</button>
            <div className="gw-mobile-actions">
              <button type="button" className="gw-primary-btn" onClick={() => { setMobileMenuOpen(false); onOpenFarmerPortal(); }}>
                Farmer Portal <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}
      </header>

      {page === "home" && (
        <main>
          {/* 1. Full-Bleed Benue Harvest Hero */}
          <section className="gw-hero">
            <img
              src={heroImg}
              alt="Smallholder maize and yam ridges across Ushongo LGA in Benue State"
              className="gw-hero-media"
              referrerPolicy="no-referrer"
            />
            <div className="gw-hero-scrim" />
            <div className="gw-hero-content">
              <p className="gw-kicker">Agricultural Support Management System · Ushongo LGA, Benue State</p>
              <h1>Your Farm. Your Support. All in One Place.</h1>
              <p className="gw-hero-sub">
                Find agricultural support programmes in Ushongo LGA, follow your verification, allocations, and receipt history, and publish verified produce listings to the LGA Marketplace—with direct GSM SMS alerts for farmers without smartphones or internet.
              </p>
              <div className="gw-hero-actions">
                <button type="button" className="gw-gold-btn" onClick={onOpenFarmerPortal}>
                  Open Farmer Portal <ArrowRight size={16} />
                </button>
                <button type="button" className="gw-outline-light-btn" onClick={() => navigate("marketplace", "/marketplace")}>
                  Explore Marketplace
                </button>
              </div>
            </div>
          </section>

          {/* 2. Live Database Transparency Summary */}
          <section className="gw-band gw-band-cream">
            <div className="gw-container">
              <div className="gw-section-head gw-section-head-split">
                <div>
                  <p className="gw-kicker-dark">Intervention Transparency Hub</p>
                  <h2>Verifiable Data: The New Foundation of Trust</h2>
                </div>
                <div className="gw-section-head-aside">
                  <span className="gw-muted-meta">
                    {overview
                      ? `Live database figures · Updated ${new Date(overview.refreshedAt).toLocaleString("en-NG")}`
                      : "Connecting to registry database..."}
                  </span>
                  <button type="button" className="gw-inline-action" onClick={() => navigate("transparency", "/transparency")}>
                    View Full Ledger <ArrowRight size={14} />
                  </button>
                </div>
              </div>

              <div className="gw-kpi-grid">
                <div className="gw-kpi-card">
                  <span>Registered farmers</span>
                  <strong className="tabular-nums">{overview ? overview.totals.totalFarmers.toLocaleString() : "—"}</strong>
                  <small>Excludes test &amp; demo entries</small>
                </div>
                <div className="gw-kpi-card">
                  <span>Verified profiles</span>
                  <strong className="tabular-nums">{overview ? overview.totals.verifiedFarmers.toLocaleString() : "—"}</strong>
                  <small>Officer or cooperative reviewed</small>
                </div>
                <div className="gw-kpi-card">
                  <span>Mapped farm area</span>
                  <strong className="tabular-nums">{overview ? `${overview.totals.totalHectares} ha` : "—"}</strong>
                  <small>{overview ? `${overview.totals.wardsCovered} of ${overview.totals.totalWards} Ushongo wards active` : "Standardised ward registry"}</small>
                </div>
                <div className="gw-kpi-card">
                  <span>Verified collections</span>
                  <strong className="tabular-nums">{overview ? overview.totals.completedCollections.toLocaleString() : "—"}</strong>
                  <small>{overview ? `${overview.totals.activeProgrammes} open support programmes` : "Physical receipts tracked separately"}</small>
                </div>
              </div>

              {overview && overview.totals.incompleteRecords > 0 && (
                <p className="gw-data-note">
                  Data completeness notice: <strong className="tabular-nums">{overview.totals.incompleteRecords}</strong> registered profile(s) are currently pending ward verification or awaiting field officer review.
                </p>
              )}
            </div>
          </section>

          {/* 3. Restructured Pillars of Ushongo Agri-Strategy */}
          <section className="gw-band">
            <div className="gw-container">
              <div className="gw-strategy-intro">
                <div className="gw-strategy-copy">
                  <p className="gw-kicker-dark">The Pillars of Ushongo Agri-Strategy</p>
                  <h2>Empowering Data-Driven Agricultural Policy</h2>
                  <p className="gw-lead">
                    Moving beyond paper estimates to verified ward registries, stock-linked input allocations, and traceable last-mile delivery across Lessel and all surrounding wards.
                  </p>
                  <div className="gw-assurance-row">
                    <div>
                      <strong className="tabular-nums">{overview ? overview.totals.totalWards : 11} Wards</strong>
                      <span>Standardised LGA coverage</span>
                    </div>
                    <div>
                      <strong>Zero Public PII</strong>
                      <span>Private phone &amp; farm coordinates protected</span>
                    </div>
                    <div>
                      <strong>Separate Handover</strong>
                      <span>Approval never assumed as collection</span>
                    </div>
                  </div>
                </div>
                <div className="gw-strategy-media">
                  <img
                    src={pillarImg}
                    alt="Agricultural extension officer reviewing crop records with a smallholder farmer in Ushongo"
                    referrerPolicy="no-referrer"
                  />
                </div>
              </div>

              <div className="gw-pillars-grid" aria-label="Four Pillars of Ushongo Agri-Strategy">
                {STRATEGY_PILLARS.map((pillar) => (
                  <article key={pillar.index} className="gw-pillar-card">
                    <div className="gw-pillar-head">
                      <span className="gw-pillar-num tabular-nums">{pillar.index}</span>
                      <span className="gw-pillar-domain">{pillar.domain}</span>
                    </div>
                    <h3>{pillar.title}</h3>
                    <p>{pillar.description}</p>
                    <button
                      type="button"
                      className="gw-inline-action"
                      onClick={() => handlePillarAction(pillar.target)}
                    >
                      {pillar.actionLabel} <ArrowRight size={14} />
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* 4. Live Programmes & Ward Coverage Snapshot */}
          <section className="gw-band gw-band-cream">
            <div className="gw-container">
              <div className="gw-section-head gw-section-head-split">
                <div>
                  <p className="gw-kicker-dark">Active Governance &amp; Coverage</p>
                  <h2>Published Support Programmes &amp; Ward Activity</h2>
                </div>
                <button type="button" className="gw-secondary-btn" onClick={() => navigate("transparency", "/transparency")}>
                  Open Transparency Hub
                </button>
              </div>

              <div className="gw-two-col-info">
                <div className="gw-info-box gw-surface-white">
                  <div className="gw-box-head">
                    <h3>Published Support Programmes</h3>
                    <span className="gw-muted-meta tabular-nums">{overview?.programmes.length ?? 0} listed</span>
                  </div>
                  {!overview?.programmes.length ? (
                    <div className="gw-empty-inline">
                      <p>No agricultural support programmes have been published for public viewing yet. Eligible farmers can still complete registration to be notified when new windows open.</p>
                      <button type="button" className="gw-inline-action" onClick={onOpenFarmerPortal}>
                        Complete Farmer Registration <ArrowRight size={14} />
                      </button>
                    </div>
                  ) : (
                    <ul className="gw-ledger-list">
                      {overview.programmes.slice(0, 4).map((p) => (
                        <li key={p.name}>
                          <div>
                            <strong>{p.name}</strong>
                            <small>{p.category} · {p.period}</small>
                          </div>
                          <span className="gw-status-text">{p.status}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="gw-info-box gw-surface-white">
                  <div className="gw-box-head">
                    <h3>Ward Participation Coverage</h3>
                    <span className="gw-muted-meta tabular-nums">{overview ? `${overview.totals.wardsCovered}/${overview.totals.totalWards} wards` : "11 wards"}</span>
                  </div>
                  {topWards.length === 0 ? (
                    <div className="gw-empty-inline">
                      <p>Ward totals update automatically as smallholder farmer profiles are captured across Lessel, Atikyese, Ikov, Mbaaka, Mbagba, Mbagwaza, Mbaikyase, Mbakuha, Mbawev, Mbayegh, and Utange.</p>
                      <button type="button" className="gw-inline-action" onClick={() => navigate("about", "/about")}>
                        How Verification Works <ArrowRight size={14} />
                      </button>
                    </div>
                  ) : (
                    <div className="gw-ward-bars">
                      {topWards.map((w) => {
                        const totalWidth = Math.max(8, Math.round((w.farmers / maxWardFarmers) * 100));
                        const verifiedWidth = w.farmers > 0 ? Math.round((w.verified / w.farmers) * 100) : 0;
                        return (
                          <div key={w.ward} className="gw-ward-row">
                            <div className="gw-ward-label">
                              <strong>{w.ward} Ward</strong>
                              <span className="tabular-nums">{w.verified} verified / {w.farmers} total</span>
                            </div>
                            <div className="gw-ward-track">
                              <div className="gw-ward-fill" style={{ width: `${totalWidth}%` }}>
                                <div className="gw-ward-verified" style={{ width: `${verifiedWidth}%` }} />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 5. Stakeholder Pathways */}
          <section className="gw-band">
            <div className="gw-container">
              <div className="gw-section-head">
                <p className="gw-kicker-dark">Who ASMS Serves</p>
                <h2>Clear Entry Points for Every Stakeholder</h2>
                <p>Whether registering online with email verification or assisted by a ward field officer, every workflow connects to one accountable LGA record.</p>
              </div>

              <div className="gw-pathways-grid">
                <article className="gw-pathway-card">
                  <div className="gw-pathway-icon"><Sprout size={20} /></div>
                  <h3>Smallholder Farmers</h3>
                  <p>Explore support opportunities in Ushongo LGA, track verification, allocations, and receipt history, and publish verified produce listings—online or via ward officer intake with GSM SMS updates.</p>
                  <button type="button" className="gw-inline-action" onClick={onOpenFarmerPortal}>
                    Open Farmer Portal <ArrowRight size={14} />
                  </button>
                </article>

                <article className="gw-pathway-card">
                  <div className="gw-pathway-icon"><Users size={20} /></div>
                  <h3>Field Officers &amp; Cooperatives</h3>
                  <p>Register farmers who have no smartphone or email, verify profiles in assigned Ushongo wards, send GSM SMS alerts to basic phones, and confirm stock handovers.</p>
                </article>

                <article className="gw-pathway-card">
                  <div className="gw-pathway-icon"><PackageCheck size={20} /></div>
                  <h3>Bulk Buyers &amp; Off-Takers</h3>
                  <p>Browse administrator-moderated yam, cassava, rice, maize, and soybean lots across all 11 wards and route buyer inquiries safely through ASMS coordinators.</p>
                  <button type="button" className="gw-inline-action" onClick={() => navigate("marketplace", "/marketplace")}>
                    Explore Marketplace <ArrowRight size={14} />
                  </button>
                </article>
              </div>
            </div>
          </section>

          {/* 6. Featured Moderated Marketplace Strip */}
          <section className="gw-band gw-band-cream">
            <div className="gw-container">
              <div className="gw-section-head gw-section-head-split">
                <div>
                  <p className="gw-kicker-dark">Direct Produce Linkage</p>
                  <h2>Moderated Ushongo Cooperative Marketplace</h2>
                  <p>Only administrator-approved produce lots from verified farmers and cooperatives appear publicly, with private registry details masked.</p>
                </div>
                <button type="button" className="gw-primary-btn" onClick={() => navigate("marketplace", "/marketplace")}>
                  All Produce Listings <ArrowRight size={15} />
                </button>
              </div>

              {inquiryNotice && (
                <div className="gw-alert-success" role="status" style={{ marginBottom: 18 }}>
                  <CheckCircle2 size={16} /> <span>{inquiryNotice}</span>
                </div>
              )}

              {featuredListings.length > 0 ? (
                <div className="gw-market-grid">
                  {featuredListings.map((item) => (
                    <article key={item.id} className="gw-market-card">
                      <img
                        src={resolveListingImage(item.imageKey)}
                        alt={item.title}
                        className="gw-market-thumb"
                        referrerPolicy="no-referrer"
                      />
                      <div className="gw-market-body">
                        <div className="gw-meta-line">
                          <span>{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.ward} Ward</span>
                        </div>
                        <h3>{item.title}</h3>
                        <p>{item.description}</p>
                        <div className="gw-market-price-row">
                          <div>
                            <strong className="tabular-nums">₦{Number(item.priceNgn ?? 0).toLocaleString()}</strong>
                            <small> / {item.unit}</small>
                          </div>
                          <span className="tabular-nums">{item.quantityAvailable} {item.unit} {item.availabilityStatus}</span>
                        </div>
                        <div className="gw-market-seller">
                          <span><MapPin size={13} /> {item.sellerDisplayName} ({item.community})</span>
                          <button type="button" className="gw-primary-btn" onClick={() => { setInquiryTarget(item); setInquiryError(""); }}>
                            Send Inquiry
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="gw-market-showcase">
                  <div className="gw-market-showcase-copy">
                    <h3>Verified Farm-Gate Produce Coming Soon</h3>
                    <p>
                      Produce listings in the Ushongo Marketplace go through officer moderation before appearing publicly so off-takers can source authentic Benue yams, cassava, maize, and soybeans directly from verified growers.
                    </p>
                    <div className="gw-showcase-actions">
                      <button type="button" className="gw-primary-btn" onClick={onOpenFarmerPortal}>
                        Verified Farmers: Submit Lot
                      </button>
                      <button type="button" className="gw-secondary-btn" onClick={() => navigate("marketplace", "/marketplace")}>
                        Open Full Marketplace
                      </button>
                    </div>
                  </div>
                  <div className="gw-market-showcase-photos">
                    <img src={yamImg} alt="Fresh white yam tubers harvested in Benue State" referrerPolicy="no-referrer" />
                    <img src={grainsImg} alt="Cassava, maize, and soybean produce from Ushongo farms" referrerPolicy="no-referrer" />
                  </div>
                </div>
              )}
            </div>
          </section>
        </main>
      )}

      {page === "about" && (
        <main className="gw-band">
          <div className="gw-container gw-prose">
            <p className="gw-kicker-dark">About ASMS Ushongo</p>
            <h1>Agricultural Subsidy Management System for Ushongo LGA</h1>
            <p className="gw-lead">
              Built in alignment with the Benue State agricultural digital transformation vision, ASMS gives agricultural officers, cooperative leaders, and LGA administrators dependable records to plan interventions and protect smallholder farmers.
            </p>
            <div className="gw-two-col-info">
              <div className="gw-info-box">
                <h3><ShieldCheck size={16} /> Privacy &amp; Responsible Data</h3>
                <p>Personal farmer phone numbers, review notes, and precise farm coordinates are restricted to authorised staff and never published on public pages or blockchain ledgers.</p>
              </div>
              <div className="gw-info-box">
                <h3><ClipboardCheck size={16} /> Dual Digital &amp; Assisted Access</h3>
                <p>Farmers with smartphones can self-register via email OTP and track applications online, while ward field officers and cooperatives assist farmers with limited connectivity and reach them via SMS.</p>
              </div>
            </div>
          </div>
        </main>
      )}

      {page === "transparency" && (
        <main className="gw-band">
          <div className="gw-container">
            <div className="gw-section-head gw-section-head-split">
              <div>
                <p className="gw-kicker-dark">Public Accountability</p>
                <h1>Ushongo LGA Intervention Transparency Hub</h1>
              </div>
              <span className="gw-muted-meta">Aggregated non-PII records only</span>
            </div>

            <div className="gw-kpi-grid" style={{ marginBottom: 28 }}>
              <div className="gw-kpi-card"><span>Registered farmers</span><strong className="tabular-nums">{overview?.totals.totalFarmers ?? 0}</strong></div>
              <div className="gw-kpi-card"><span>Verified farmers</span><strong className="tabular-nums">{overview?.totals.verifiedFarmers ?? 0}</strong></div>
              <div className="gw-kpi-card"><span>Active programmes</span><strong className="tabular-nums">{overview?.totals.activeProgrammes ?? 0}</strong></div>
              <div className="gw-kpi-card"><span>Approved marketplace lots</span><strong className="tabular-nums">{overview?.totals.approvedListings ?? 0}</strong></div>
            </div>

            <div className="gw-two-col-info">
              <div className="gw-info-box">
                <h3>Published Support Programmes</h3>
                {!overview?.programmes.length ? (
                  <p>No public programmes published yet.</p>
                ) : (
                  <ul className="gw-ledger-list">
                    {overview.programmes.map((p) => (
                      <li key={p.name}>
                        <div><strong>{p.name}</strong><small>{p.category} · {p.period}</small></div>
                        <span className="gw-status-text">{p.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="gw-info-box">
                <h3>Ward Participation Summary</h3>
                {!overview?.wardBreakdown.length ? (
                  <p>Ward totals update automatically as verified farmer records are added.</p>
                ) : (
                  <ul className="gw-ledger-list">
                    {overview.wardBreakdown.map((w) => (
                      <li key={w.ward}>
                        <div><strong>{w.ward} Ward</strong><small className="tabular-nums">{w.verified} verified</small></div>
                        <span className="tabular-nums">{w.farmers} registered</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </main>
      )}

      {page === "marketplace" && (
        <main className="gw-band">
          <div className="gw-container">
            <div className="gw-section-head gw-section-head-split">
              <div>
                <p className="gw-kicker-dark">Direct Market Linkage</p>
                <h1>Ushongo Agricultural Marketplace</h1>
              </div>
              <button type="button" className="gw-secondary-btn" onClick={onOpenFarmerPortal}>
                Verified Farmers: Submit Listing
              </button>
            </div>

            {inquiryNotice && (
              <div className="gw-alert-success" role="status" style={{ marginBottom: 16 }}>
                <CheckCircle2 size={16} /> <span>{inquiryNotice}</span>
              </div>
            )}

            <div className="gw-market-layout">
              <aside className="gw-market-sidebar">
                <h3>Categories</h3>
                <div className="gw-cat-list">
                  {MARKET_CATEGORIES.map((cat) => {
                    const count = cat === "All Categories"
                      ? Object.values(categoryCounts).reduce((s, n) => s + n, 0)
                      : (categoryCounts[cat] ?? 0);
                    return (
                      <button
                        key={cat}
                        type="button"
                        className={selectedCategory === cat ? "gw-cat-btn active" : "gw-cat-btn"}
                        onClick={() => setSelectedCategory(cat)}
                      >
                        <span>{cat}</span>
                        <span className="tabular-nums">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </aside>

              <div className="gw-market-main">
                <div className="gw-market-toolbar">
                  <div className="gw-search-input">
                    <Search size={15} />
                    <input
                      value={marketQuery}
                      onChange={(e) => setMarketQuery(e.target.value)}
                      placeholder="Search yam, cassava, maize, soybeans, ward..."
                    />
                  </div>
                  <select value={selectedWard} onChange={(e) => setSelectedWard(e.target.value)}>
                    {wardsList.map((w) => <option key={w} value={w}>{w}</option>)}
                  </select>
                </div>

                {loadingMarket ? (
                  <div className="gw-empty-card">Loading moderated marketplace listings...</div>
                ) : listings.length === 0 ? (
                  <div className="gw-empty-card">
                    <ShoppingBasket size={26} />
                    <h3>No approved produce listings match this filter yet</h3>
                    <p>Only administrator-moderated produce from verified Ushongo farmers and cooperatives appears here. Sign in via the Farmer Portal once verified to submit produce lots.</p>
                  </div>
                ) : (
                  <div className="gw-market-grid">
                    {listings.map((item) => (
                      <article key={item.id} className="gw-market-card">
                        <img
                          src={resolveListingImage(item.imageKey)}
                          alt={item.title}
                          className="gw-market-thumb"
                          referrerPolicy="no-referrer"
                        />
                        <div className="gw-market-body">
                          <div className="gw-meta-line">
                            <span>{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.ward} Ward</span>
                          </div>
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                          <div className="gw-market-price-row">
                            <div>
                              <strong className="tabular-nums">₦{Number(item.priceNgn ?? 0).toLocaleString()}</strong>
                              <small> / {item.unit}</small>
                            </div>
                            <span className="tabular-nums">{item.quantityAvailable} {item.unit} {item.availabilityStatus}</span>
                          </div>
                          <div className="gw-market-seller">
                            <span><MapPin size={13} /> {item.sellerDisplayName} ({item.community})</span>
                            <button type="button" className="gw-primary-btn" onClick={() => { setInquiryTarget(item); setInquiryError(""); }}>
                              Send Buyer Inquiry
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>
      )}

      {inquiryTarget && (
        <div className="modal-backdrop" onClick={() => setInquiryTarget(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <div className="modal-icon"><Sprout size={18} /></div>
                <h2>Buyer Inquiry · {inquiryTarget.title}</h2>
                <p>{inquiryTarget.sellerDisplayName} · {inquiryTarget.ward} Ward</p>
              </div>
              <button type="button" className="icon-button" onClick={() => setInquiryTarget(null)}>×</button>
            </div>
            <form className="modal-form" onSubmit={submitInquiry}>
              <label>Your Name / Organization<input required value={inquiryForm.buyerName} onChange={(e) => setInquiryForm({ ...inquiryForm, buyerName: e.target.value })} placeholder="e.g. Benue Agro Traders Ltd" /></label>
              <label>Phone or Email<input required value={inquiryForm.buyerContact} onChange={(e) => setInquiryForm({ ...inquiryForm, buyerContact: e.target.value })} placeholder="080... or buyer@company.ng" /></label>
              <label>Requested Quantity<input required value={inquiryForm.requestedQuantity} onChange={(e) => setInquiryForm({ ...inquiryForm, requestedQuantity: e.target.value })} placeholder={`e.g. 20 ${inquiryTarget.unit}`} /></label>
              <label>Message<textarea rows={3} value={inquiryForm.message} onChange={(e) => setInquiryForm({ ...inquiryForm, message: e.target.value })} placeholder="Preferred pickup date or grading notes" /></label>
              {inquiryError && <div className="auth-error" role="alert">{inquiryError}</div>}
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setInquiryTarget(null)}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={inquiryBusy}>{inquiryBusy ? "Submitting..." : "Send Inquiry"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <footer className="gw-footer">
        <div className="gw-container gw-footer-grid">
          <div className="gw-footer-brand">
            <strong><Leaf size={15} /> ASMS Ushongo</strong>
            <p>Agricultural Support Management System for Ushongo Local Government Area, Benue State, Nigeria. Agricultural Department Secretariat, Lessel.</p>
          </div>
          <div className="gw-footer-col">
            <h4>Public Gateway</h4>
            <button type="button" onClick={() => navigate("home", "/")}>Home</button>
            <button type="button" onClick={() => navigate("about", "/about")}>About ASMS</button>
            <button type="button" onClick={() => navigate("transparency", "/transparency")}>Transparency Hub</button>
            <button type="button" onClick={() => navigate("marketplace", "/marketplace")}>Marketplace</button>
          </div>
          <div className="gw-footer-col">
            <h4>Farmer Access</h4>
            <button type="button" onClick={onOpenFarmerPortal}>Farmer Portal</button>
            <span className="gw-footer-note">Includes GSM SMS outreach for basic phones without internet · Zero Public Farmer PII</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
