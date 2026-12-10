import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  CircleHelp,
  ClipboardList,
  Download,
  FileText,
  FolderDown,
  Leaf,
  Link2,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessageSquareWarning,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  UserRound,
  X,
} from "lucide-react";
import type {
  Application,
  Beneficiary,
  Complaint,
  Cooperative,
  FarmRecord,
  Farmer,
  MarketplaceListing,
  Notification,
  Programme,
  UploadItem,
  WardMeta,
} from "./data";
import type { AuthUser } from "./auth";
import { apiRequest, isAuthUser } from "./auth";
import { PasswordInput } from "./PasswordInput";

type PortalPage =
  | "Dashboard"
  | "Programmes"
  | "My applications"
  | "Benefits"
  | "Notices & Files"
  | "Marketplace"
  | "Complaints"
  | "My farm"
  | "Notifications";
type EntryMode = "welcome" | "sign-in" | "register";

type FarmerFormData = {
  name: string;
  email: string;
  phone: string;
  ward: string;
  community: string;
  cooperativeId: string;
  farmLocation: string;
  farmSize: string;
  farmingType: string;
  crops: string;
  password: string;
  confirmPassword: string;
};

const blankFarmer: FarmerFormData = {
  name: "",
  email: "",
  phone: "",
  ward: "Lessel",
  community: "",
  cooperativeId: "",
  farmLocation: "",
  farmSize: "",
  farmingType: "",
  crops: "",
  password: "",
  confirmPassword: "",
};

const MARKET_CATEGORIES = [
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

const portalNavGroups: { label: string; items: { page: PortalPage; label: string; icon: typeof Leaf }[] }[] = [
  {
    label: "OVERVIEW & SUPPORT",
    items: [
      { page: "Dashboard", label: "Dashboard", icon: Sprout },
      { page: "Programmes", label: "Programmes", icon: ClipboardList },
      { page: "My applications", label: "My applications", icon: FileText },
      { page: "Benefits", label: "Benefits & allocations", icon: ShieldCheck },
    ],
  },
  {
    label: "FARM & MARKETPLACE",
    items: [
      { page: "My farm", label: "My farm & plots", icon: MapPin },
      { page: "Marketplace", label: "Produce marketplace", icon: ShoppingBag },
    ],
  },
  {
    label: "UPDATES & HELP",
    items: [
      { page: "Notices & Files", label: "Notices & files", icon: FolderDown },
      { page: "Notifications", label: "Notifications", icon: Bell },
      { page: "Complaints", label: "Complaints", icon: MessageSquareWarning },
    ],
  },
];

type FarmerAllocationItem = {
  id: string;
  beneficiaryId: string;
  programme: string;
  itemName: string;
  allocatedQuantity: number;
  unit: string;
  distributionPoint: string;
  supplierOrOfficer: string;
  expectedDate?: string | null;
  status: string;
};

type FarmerDashboardData = {
  farmer: Farmer;
  applications: Application[];
  programmes: Programme[];
  beneficiaries: Beneficiary[];
  allocations?: FarmerAllocationItem[];
  farms?: FarmRecord[];
  complaints: Complaint[];
  notifications: Notification[];
  uploads?: UploadItem[];
};

const pendingStages = new Set(["Submitted", "Under Review", "Recommended", "Officer review", "Awaiting decision"]);

function validatePhoneInput(raw: string): string | null {
  const digits = normalizePhone(raw);
  if (/^0(70|80|81|90|91)\d{8}$/.test(digits)) return null;
  if (/^234(70|80|81|90|91)\d{8}$/.test(digits)) return null;
  if (digits.length >= 10 && digits.length <= 15) return null;
  return "Enter a valid Nigerian phone number (e.g. 08031234567 or +2348031234567).";
}

export default function FarmerPortal({
  user,
  onSignedIn,
  onSignedOut,
  onOpenPublicSite,
}: {
  user: AuthUser | null;
  onSignedIn: (user: AuthUser) => void;
  onSignedOut: () => void;
  onOpenPublicSite?: () => void;
}) {
  const [entryMode, setEntryMode] = useState<EntryMode>("welcome");
  const [page, setPage] = useState<PortalPage>("Dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorNotice, setErrorNotice] = useState("");
  const [dashboard, setDashboard] = useState<FarmerDashboardData | null>(null);
  const [wards, setWards] = useState<WardMeta[]>([]);
  const [cooperatives, setCooperatives] = useState<Cooperative[]>([]);
  const [loading, setLoading] = useState(Boolean(user));
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    void apiRequest<{ wards: WardMeta[]; cooperatives: Cooperative[] }>("/api/meta/locations")
      .then((res) => {
        setWards(res.wards || []);
        setCooperatives(res.cooperatives || []);
      })
      .catch(() => {});
  }, []);

  const loadDashboard = async () => {
    setLoading(true);
    setLoadError("");
    try {
      setDashboard(await apiRequest<FarmerDashboardData>("/api/farmer/dashboard"));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Unable to load your farmer dashboard.";
      if (/sign in|expired/i.test(msg)) {
        setDashboard(null);
        onSignedOut();
        return;
      }
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) void loadDashboard();
  }, [user?.id]);

  const completeSignIn = (signedInUser: AuthUser) => {
    setEntryMode("welcome");
    setPage("Dashboard");
    setNotice("");
    setErrorNotice("");
    onSignedIn(signedInUser);
  };

  const handleSignOut = async () => {
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local state even if server session already expired
    } finally {
      setDashboard(null);
      setEntryMode("welcome");
      onSignedOut();
    }
  };

  const updateFarmer = async (updatedFarmer: Farmer) => {
    const result = await apiRequest<{ farmer: Farmer }>("/api/farmer/profile", {
      method: "PUT",
      body: JSON.stringify(updatedFarmer),
    });
    setDashboard((current) => current ? { ...current, farmer: result.farmer } : current);
    setNotice("Your farmer and farm profile details have been saved.");
  };

  const apply = async (programme: string) => {
    setNotice("");
    setErrorNotice("");
    try {
      const result = await apiRequest<{ application: Application }>("/api/farmer/applications", {
        method: "POST",
        body: JSON.stringify({ programme }),
      });
      setDashboard((current) => current ? { ...current, applications: [result.application, ...current.applications] } : current);
      setNotice(`Your application ${result.application.reference} for ${programme} has been submitted.`);
      setPage("My applications");
    } catch (error) {
      setErrorNotice(error instanceof Error ? error.message : "Unable to submit your application.");
    }
  };

  const withdrawApplication = async (reference: string) => {
    setNotice("");
    setErrorNotice("");
    try {
      const result = await apiRequest<{ application: Application }>(`/api/farmer/applications/${encodeURIComponent(reference)}/withdraw`, {
        method: "POST",
      });
      setDashboard((current) => current
        ? { ...current, applications: current.applications.map((a) => a.reference === reference ? result.application : a) }
        : current);
      setNotice(`Application ${reference} has been withdrawn.`);
    } catch (error) {
      setErrorNotice(error instanceof Error ? error.message : "Unable to withdraw application.");
    }
  };

  const confirmBenefit = async (id: string, outcome: "Received" | "Disputed", note?: string) => {
    setNotice("");
    setErrorNotice("");
    try {
      const result = await apiRequest<{ beneficiary: Beneficiary }>(`/api/farmer/beneficiaries/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
        body: JSON.stringify({ outcome, note }),
      });
      setDashboard((current) => current
        ? { ...current, beneficiaries: current.beneficiaries.map((b) => b.id === id ? result.beneficiary : b) }
        : current);
      setNotice(outcome === "Received"
        ? `Confirmed receipt for benefit ${id}.`
        : `Dispute logged for benefit ${id}. ASMS staff have been notified.`);
    } catch (error) {
      setErrorNotice(error instanceof Error ? error.message : "Unable to update benefit confirmation.");
    }
  };

  const submitComplaint = async (payload: { subject: string; category: Complaint["category"]; priority: Complaint["priority"]; description: string }) => {
    setNotice("");
    setErrorNotice("");
    const result = await apiRequest<{ complaint: Complaint }>("/api/farmer/complaints", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setDashboard((current) => current ? { ...current, complaints: [result.complaint, ...current.complaints] } : current);
    setNotice(`Complaint ${result.complaint.reference} submitted.`);
  };

  if (!user) {
    return (
      <PortalAccess
        mode={entryMode}
        wards={wards}
        cooperatives={cooperatives}
        onModeChange={setEntryMode}
        onSignedIn={completeSignIn}
        onOpenPublicSite={onOpenPublicSite}
      />
    );
  }

  if (loading) return <div className="portal-loading" role="status">Loading your secure farmer dashboard...</div>;
  if (loadError || !dashboard) {
    return (
      <div className="portal-loading portal-load-error" role="alert">
        <strong>Dashboard unavailable</strong>
        <span>{loadError || "Your farmer profile could not be loaded."}</span>
        <button onClick={() => void loadDashboard()}>Try again</button>
      </div>
    );
  }

  const { farmer, applications, programmes, beneficiaries, allocations = [], farms = [], complaints = [], notifications = [], uploads = [] } = dashboard;
  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const pendingAppCount = applications.filter((a) => pendingStages.has(a.stage)).length;
  const awaitingBenefitCount = beneficiaries.filter((b) => b.distribution === "Awaiting distribution" || b.distribution === "Scheduled").length;

  const markNotifRead = async (id: string) => {
    try {
      await apiRequest(`/api/farmer/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
      setDashboard((d) => d ? { ...d, notifications: d.notifications.map((n) => n.id === id ? { ...n, read: true } : n) } : d);
    } catch { /* ignore */ }
  };

  const markAllNotifsRead = async () => {
    try {
      await apiRequest("/api/farmer/notifications/read-all", { method: "PATCH" });
      setDashboard((d) => d ? { ...d, notifications: d.notifications.map((n) => ({ ...n, read: true })) } : d);
    } catch { /* ignore */ }
  };

  const openPage = (next: PortalPage) => {
    setPage(next);
    setMobileNavOpen(false);
    setNotice("");
    setErrorNotice("");
  };

  const downloadAttachment = async (upload: UploadItem) => {
    setErrorNotice("");
    try {
      const response = await fetch(`/api/uploads/${encodeURIComponent(upload.id)}/download`, { credentials: "same-origin" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({ error: "File download failed." }));
        throw new Error(body.error || "File download failed.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = upload.fileName || upload.id;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : "Could not download attachment.");
    }
  };

  return (
    <div className="farmer-portal farmer-portal-shell">
      {mobileNavOpen && (
        <button
          type="button"
          className="farmer-mobile-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside className={`farmer-portal-sidebar ${mobileNavOpen ? "open" : ""}`} aria-label="Farmer portal menu">
        <div className="farmer-sidebar-head">
          <a
            className="portal-brand"
            href="/farmer"
            onClick={(e) => {
              e.preventDefault();
              openPage("Dashboard");
            }}
            aria-label="ASMS farmer portal home"
          >
            <span className="portal-brand-mark"><Leaf size={20} /></span>
            <span><strong>ASMS</strong><small>FARMER PORTAL · USHONGO</small></span>
          </a>
          <button
            type="button"
            className="farmer-sidebar-close"
            aria-label="Close sidebar menu"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={17} />
          </button>
        </div>

        <div className="farmer-sidebar-card">
          <span className="portal-avatar">{initials(farmer.name)}</span>
          <div className="farmer-sidebar-card-copy">
            <strong>{farmer.name}</strong>
            <span>{farmer.id}</span>
            <small>{farmer.ward || "Lessel"} Ward · {farmer.verification}</small>
          </div>
        </div>

        <nav className="farmer-sidebar-menu" aria-label="Farmer navigation">
          {portalNavGroups.map((group) => (
            <div key={group.label} className="farmer-sidebar-group">
              <div className="farmer-sidebar-caption">{group.label}</div>
              <div className="farmer-sidebar-links">
                {group.items.map(({ page: target, label, icon: Icon }) => {
                  const badge =
                    target === "My applications" && pendingAppCount > 0 ? pendingAppCount
                      : target === "Benefits" && awaitingBenefitCount > 0 ? awaitingBenefitCount
                        : target === "Notices & Files" && uploads.length > 0 ? uploads.length
                          : target === "Notifications" && unreadNotifCount > 0 ? unreadNotifCount
                            : 0;
                  return (
                    <button
                      key={target}
                      type="button"
                      className={page === target ? "farmer-sidebar-item active" : "farmer-sidebar-item"}
                      onClick={() => openPage(target)}
                    >
                      <Icon size={16} />
                      <span>{label}</span>
                      {badge > 0 && <span className="portal-nav-count">{badge}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="farmer-sidebar-footer">
          {onOpenPublicSite && (
            <div className="farmer-sidebar-quicklinks">
              <button type="button" onClick={onOpenPublicSite}>Public gateway</button>
            </div>
          )}
          <button type="button" className="farmer-sidebar-logout" onClick={() => void handleSignOut()}>
            <LogOut size={15} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <div className="farmer-portal-workspace">
        <header className="farmer-portal-topbar">
          <div className="farmer-topbar-left">
            <button
              type="button"
              className="portal-menu-toggle"
              aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="farmer-topbar-breadcrumb">
              <span>Farmer Portal</span>
              <span>/</span>
              <strong>{page}</strong>
            </div>
          </div>
          <div className="portal-account">
            <button type="button" className="portal-icon-btn" title="Refresh data" onClick={() => void loadDashboard()} aria-label="Refresh portal data">
              <RefreshCw size={15} />
            </button>
            <button type="button" className="portal-icon-btn" title="Notifications" onClick={() => openPage("Notifications")} aria-label="Open notifications">
              <Bell size={15} />
              {unreadNotifCount > 0 && <i className="portal-bell-dot" />}
            </button>
            <span className="portal-online"><span className="portal-avatar">{initials(farmer.name)}</span> {farmer.name.split(" ")[0]}</span>
            <button type="button" className="portal-signout-button" onClick={() => void handleSignOut()}>
              <LogOut size={14} /> Log out
            </button>
          </div>
        </header>

        <main className="portal-main farmer-portal-main">
          {notice && <div className="portal-feedback" role="status"><CheckCircle2 size={17} />{notice}</div>}
          {errorNotice && <div className="portal-form-error" style={{ marginTop: 15 }} role="alert">{errorNotice}</div>}
          {page === "Dashboard" && <FarmerOverview farmer={farmer} applications={applications} programmes={programmes} benefits={beneficiaries} uploads={uploads} onNavigate={openPage} onApply={apply} onDownload={downloadAttachment} />}
          {page === "Programmes" && <ProgrammePage farmer={farmer} programmes={programmes} applications={applications} onApply={apply} />}
          {page === "My applications" && <ApplicationsPage applications={applications} onRefresh={() => void loadDashboard()} onWithdraw={withdrawApplication} />}
          {page === "Benefits" && <BenefitsPage beneficiaries={beneficiaries} allocations={allocations} onConfirm={confirmBenefit} onRefresh={() => void loadDashboard()} />}
          {page === "Notices & Files" && <NoticesPage uploads={uploads} onDownload={downloadAttachment} onRefresh={() => void loadDashboard()} />}
          {page === "Marketplace" && <FarmerMarketplacePage farmer={farmer} />}
          {page === "Complaints" && <ComplaintsPage complaints={complaints} onSubmit={submitComplaint} />}
          {page === "My farm" && <FarmPage farmer={farmer} wards={wards} initialFarms={farms} onSave={updateFarmer} onRefreshDashboard={() => void loadDashboard()} />}
          {page === "Notifications" && <NotificationsPage notifications={notifications} onRead={markNotifRead} onReadAll={markAllNotifsRead} />}
        </main>

        <footer className="portal-footer farmer-portal-footer">
          <span>ASMS Farmer Portal · Ushongo Local Government Area</span>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {onOpenPublicSite && <button type="button" onClick={onOpenPublicSite}>Public gateway</button>}
          </div>
        </footer>
      </div>
    </div>
  );
}

function PortalAccess({
  mode,
  wards,
  cooperatives,
  onModeChange,
  onSignedIn,
  onOpenPublicSite,
}: {
  mode: EntryMode;
  wards: WardMeta[];
  cooperatives: Cooperative[];
  onModeChange: (mode: EntryMode) => void;
  onSignedIn: (user: AuthUser) => void;
  onOpenPublicSite?: () => void;
}) {
  return (
    <div className="farmer-portal portal-access">
      <header className="portal-header access-header">
        <a className="portal-brand" href="/farmer" onClick={(e) => { e.preventDefault(); onModeChange("welcome"); }} aria-label="ASMS farmer portal home">
          <span className="portal-brand-mark"><Leaf size={22} /></span>
          <span><strong>ASMS</strong><small>FARMER PORTAL · USHONGO</small></span>
        </a>
        <div className="portal-access-actions">
          {onOpenPublicSite && (
            <button type="button" className="portal-text-button" onClick={onOpenPublicSite}>Back to Home</button>
          )}
          <span>Already registered?</span>
          <button className="portal-text-button" onClick={() => onModeChange(mode === "sign-in" ? "welcome" : "sign-in")}>Sign in <ArrowRight size={15} /></button>
        </div>
      </header>
      <main className="portal-access-main">
        <section className="portal-access-card">
          {mode === "welcome" && <WelcomePanel onModeChange={onModeChange} />}
          {mode === "sign-in" && <SignInForm onSignedIn={onSignedIn} onModeChange={onModeChange} />}
          {mode === "register" && <RegistrationForm wards={wards} cooperatives={cooperatives} onSignedIn={onSignedIn} onModeChange={onModeChange} />}
        </section>
      </main>
      <footer className="portal-footer access-footer">
        <span>ASMS Farmer Portal · Ushongo Local Government Area</span>
      </footer>
    </div>
  );
}

function WelcomePanel({ onModeChange }: { onModeChange: (mode: EntryMode) => void }) {
  return (
    <>
      <div className="portal-card-heading">
        <span className="portal-card-icon"><UserRound size={19} /></span>
        <span className="portal-eyebrow">FARMER PORTAL ACCESS</span>
        <h2>Sign in or register</h2>
        <p>Access your farmer profile, applications, and allocations—or create a new account with email verification.</p>
      </div>
      <div className="portal-access-options">
        <button className="portal-primary-action" onClick={() => onModeChange("sign-in")}><span><strong>Sign in</strong><small>Use your email or Farmer ID and password</small></span><ArrowRight size={18} /></button>
        <button className="portal-secondary-action" onClick={() => onModeChange("register")}><span><strong>Create a farmer profile</strong><small>Register your details and farm information</small></span><ArrowRight size={18} /></button>
      </div>
      <div className="portal-form-note" style={{ marginTop: 14 }}>
        <CircleHelp size={15} />
        <span>No smartphone or email address? Visit your ward agricultural field officer or cooperative leader to be registered directly for basic-phone SMS alerts.</span>
      </div>
    </>
  );
}

function SignInForm({ onSignedIn, onModeChange }: {
  onSignedIn: (user: AuthUser) => void;
  onModeChange: (mode: EntryMode) => void;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ accountType: "farmer", identifier, password }),
      });
      if (!isAuthUser(result.user) || result.user.role !== "farmer") throw new Error("This sign-in is for farmer accounts.");
      onSignedIn(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Farmer sign-in failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="portal-card-heading"><span className="portal-card-icon"><LogIn size={19} /></span><span className="portal-eyebrow">FARMER ACCOUNT</span><h2>Sign in</h2><p>Enter your email or Farmer ID and password.</p></div>
      <form className="portal-form" onSubmit={submit} noValidate>
        <label>Email or Farmer ID<input autoComplete="username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="you@example.com or ASMS-USH-000001" /></label>
        <label>Password<PasswordInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></label>
        {error && <div className="portal-form-error" role="alert">{error}</div>}
        <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Signing in..." : "Continue to my portal"} <ArrowRight size={16} /></button>
      </form>
      <p className="portal-form-switch">New to ASMS? <button onClick={() => onModeChange("register")}>Create a farmer profile</button></p>
    </>
  );
}

function RegistrationForm({ wards, cooperatives, onSignedIn, onModeChange }: {
  wards: WardMeta[];
  cooperatives: Cooperative[];
  onSignedIn: (user: AuthUser) => void;
  onModeChange: (mode: EntryMode) => void;
}) {
  const [form, setForm] = useState<FarmerFormData>(blankFarmer);
  const [step, setStep] = useState<"details" | "otp">("details");
  const [otpCode, setOtpCode] = useState("");
  const [otpMessage, setOtpMessage] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState("");
  const update = (key: keyof FarmerFormData, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const validateDetails = (): string | null => {
    const crops = form.crops.split(",").map((crop) => crop.trim()).filter(Boolean);
    if (!form.name.trim() || !form.email.trim() || !form.phone.trim() || !form.ward.trim() || !form.community.trim() || !form.farmLocation.trim() || !form.farmingType.trim() || crops.length === 0 || !form.farmSize || !form.password || !form.confirmPassword) {
      return "Complete each required field before continuing.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      return "Enter a valid email address.";
    }
    const phoneErr = validatePhoneInput(form.phone);
    if (phoneErr) return phoneErr;
    if (form.password.length < 6 || form.password.length > 8) {
      return "Choose a password between 6 and 8 characters.";
    }
    if (form.password !== form.confirmPassword) {
      return "The password entries do not match.";
    }
    return null;
  };

  const submitRegistration = async (emailOtp?: string) => {
    const crops = form.crops.split(",").map((crop) => crop.trim()).filter(Boolean);
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/farmers/register", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          email: form.email.trim().toLowerCase(),
          ...(emailOtp ? { otpCode: emailOtp } : {}),
          phone: form.phone,
          ward: form.ward,
          community: form.community,
          cooperativeId: form.cooperativeId || undefined,
          registrationSource: "self-registration",
          farmLocation: form.farmLocation,
          farmSize: Number(form.farmSize),
          farmingType: form.farmingType,
          crops,
          password: form.password,
        }),
      });
      if (!isAuthUser(result.user) || result.user.role !== "farmer") throw new Error("Your farmer account could not be verified.");
      onSignedIn(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Farmer registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const requestEmailOtp = async () => {
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ ok: boolean; emailOtpRequired?: boolean; delivery?: string; message: string }>("/api/farmers/register/request-otp", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim(),
        }),
      });
      if (result.emailOtpRequired === false) {
        await submitRegistration();
        return;
      }
      setOtpMessage(result.message || `A 6-digit verification code was sent to ${form.email.trim().toLowerCase()}. Check your email app (Inbox or Spam).`);
      setResendCooldown(45);
      setStep("otp");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not send email verification code.");
    } finally {
      setBusy(false);
    }
  };

  const handleDetailsSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const validationError = validateDetails();
    if (validationError) {
      setError(validationError);
      return;
    }
    await requestEmailOtp();
  };

  const handleCompleteRegistration = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError("Enter the 6-digit OTP code sent to your email address.");
      return;
    }
    await submitRegistration(otpCode.trim());
  };

  if (step === "otp") {
    return (
      <>
        <div className="portal-card-heading">
          <span className="portal-card-icon"><ShieldCheck size={19} /></span>
          <span className="portal-eyebrow">EMAIL VERIFICATION (STEP 2 OF 2)</span>
          <h2>Verify your email</h2>
          <p>{otpMessage || `Enter the 6-digit OTP sent to ${form.email.trim().toLowerCase()}.`}</p>
        </div>
        <form className="portal-form" onSubmit={(e) => void handleCompleteRegistration(e)} noValidate>
          <div className="portal-form-note">
            <ShieldCheck size={15} />
            <span>Open your email app for <strong>{form.email.trim().toLowerCase()}</strong> (check Inbox or Spam/Promotions). This code expires in 10 minutes.</span>
          </div>
          <label>
            6-digit Email OTP
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              className="portal-otp-input"
              value={otpCode}
              onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
            />
          </label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <button className="portal-primary-submit" type="submit" disabled={busy}>
            {busy ? "Verifying & creating profile..." : "Verify OTP & create farmer profile"} <ArrowRight size={16} />
          </button>
          <div className="portal-otp-actions">
            <button
              type="button"
              className="portal-cancel-button"
              disabled={busy}
              onClick={() => {
                setStep("details");
                setError("");
              }}
            >
              Edit details
            </button>
            <button
              type="button"
              className="portal-text-button"
              disabled={busy || resendCooldown > 0}
              onClick={() => void requestEmailOtp()}
            >
              {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend OTP code"}
            </button>
          </div>
        </form>
        <p className="portal-form-switch">Already registered? <button type="button" onClick={() => onModeChange("sign-in")}>Sign in</button></p>
      </>
    );
  }

  return (
    <>
      <div className="portal-card-heading"><span className="portal-card-icon"><Sprout size={19} /></span><span className="portal-eyebrow">NEW FARMER REGISTRATION</span><h2>Create your profile</h2><p>Enter your contact, ward, and farm details to get started.</p></div>
      <form className="portal-form portal-registration-form" onSubmit={(e) => void handleDetailsSubmit(e)} noValidate>
        <label>Full name<input autoComplete="name" value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="Your full name" /></label>
        <label>Email address<input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} placeholder="you@example.com" /></label>
        <div className="portal-form-row">
          <label>Phone number<input autoComplete="tel" inputMode="tel" value={form.phone} onChange={(event) => update("phone", event.target.value)} placeholder="0803... or +234..." /></label>
          <label>
            Ushongo LGA Ward
            <select value={form.ward} onChange={(event) => update("ward", event.target.value)}>
              {(wards.length ? wards : [{ code: "USH-01", name: "Lessel" } as WardMeta]).map((w) => (
                <option key={w.code} value={w.name}>{w.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="portal-form-row">
          <label>Community<input value={form.community} onChange={(event) => update("community", event.target.value)} placeholder="e.g. Lessel" /></label>
          <label>Farm location<input value={form.farmLocation} onChange={(event) => update("farmLocation", event.target.value)} placeholder="Locality or landmark" /></label>
        </div>
        <div className="portal-form-row">
          <label>Farm size (hectares)<input type="number" min="0.1" step="0.1" value={form.farmSize} onChange={(event) => update("farmSize", event.target.value)} placeholder="e.g. 2.5" /></label>
          <label>Farming type<select value={form.farmingType} onChange={(event) => update("farmingType", event.target.value)}><option value="">Select farming type</option><option>Crop farming</option><option>Livestock farming</option><option>Mixed farming</option><option>Other</option></select></label>
        </div>
        {cooperatives.length > 0 && (
          <label>
            Cooperative membership (optional)
            <select value={form.cooperativeId} onChange={(event) => update("cooperativeId", event.target.value)}>
              <option value="">Independent farmer</option>
              {cooperatives.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.ward})</option>)}
            </select>
          </label>
        )}
        <label>Crops or livestock<input value={form.crops} onChange={(event) => update("crops", event.target.value)} placeholder="Separate items with commas, e.g. maize, cassava, yam" /><small>List the main crops or livestock you farm.</small></label>
        <div className="portal-form-row">
          <label>Create password<PasswordInput autoComplete="new-password" minLength={6} maxLength={8} value={form.password} onChange={(event) => update("password", event.target.value)} placeholder="6 to 8 characters" /><small>6 to 8 characters.</small></label>
          <label>Confirm password<PasswordInput autoComplete="new-password" value={form.confirmPassword} onChange={(event) => update("confirmPassword", event.target.value)} placeholder="Re-enter password" /></label>
        </div>
        {error && (
          <div className="portal-form-error" role="alert">
            <span>{error}</span>
            {/already uses/i.test(error) && (
              <>
                {" "}
                <button type="button" className="portal-text-button" onClick={() => onModeChange("sign-in")}>
                  Sign in instead
                </button>
              </>
            )}
          </div>
        )}
        <div className="portal-form-note"><ShieldCheck size={15} /><span>Your profile starts as <strong>Not verified</strong> until an authorized field officer confirms your record.</span></div>
        <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Processing registration..." : "Continue registration"} <ArrowRight size={16} /></button>
      </form>
      <p className="portal-form-switch">Already registered? <button type="button" onClick={() => onModeChange("sign-in")}>Sign in</button></p>
    </>
  );
}

function FarmerOverview({ farmer, applications, programmes, benefits, uploads, onNavigate, onApply, onDownload }: {
  farmer: Farmer;
  applications: Application[];
  programmes: Programme[];
  benefits: Beneficiary[];
  uploads: UploadItem[];
  onNavigate: (page: PortalPage) => void;
  onApply: (programme: string) => void;
  onDownload: (upload: UploadItem) => Promise<void>;
}) {
  const completionFields = [farmer.name, farmer.phone, farmer.community, farmer.farmLocation, farmer.farmSize, farmer.farmingType, farmer.crops?.length];
  const completion = Math.round(completionFields.filter(Boolean).length / completionFields.length * 100);
  const availableProgrammes = programmes.filter((programme) => ["Active", "Closing soon", "Published"].includes(programme.status));
  const pendingCount = applications.filter((application) => pendingStages.has(application.stage)).length;
  return (
    <>
      <section className="portal-welcome-banner">
        <div><span className="portal-eyebrow">MY FARMER DASHBOARD</span><h1>Good day, {farmer.name.split(" ")[0]}</h1><p>Your ASMS Farmer ID is <strong>{farmer.id}</strong>. Here’s an overview of your profile and support.</p></div>
        <div className="portal-welcome-art"><Leaf size={72} strokeWidth={1.2} /><span>Growing together</span></div>
      </section>
      <section className="portal-metrics" aria-label="Farmer account summary">
        <Metric title="Profile completion" value={`${completion}%`} icon={<UserRound size={18} />} detail={completion === 100 ? "Your farmer profile is complete" : "Add missing farm information"} tone="green" />
        <Metric title="Verification" value={farmer.verification} icon={<ShieldCheck size={18} />} detail={farmer.verification === "Verified" ? "Verified farmer record" : "Officer verification is still required"} tone="gold" />
        <Metric title="Applications" value={String(applications.length)} icon={<ClipboardList size={18} />} detail={`${pendingCount} currently in review`} tone="blue" />
        <Metric title="Support received" value={String(benefits.filter((item) => item.distribution === "Received").length)} icon={<Sprout size={18} />} detail={`${benefits.length} approved benefit record${benefits.length === 1 ? "" : "s"}`} tone="peach" />
      </section>
      {completion < 100 && <button className="portal-profile-prompt" onClick={() => onNavigate("My farm")}><span><strong>Complete your farm profile</strong><small>More details help officers assess programme eligibility.</small></span><span className="portal-prompt-progress">{completion}% <ArrowRight size={15} /></span></button>}
      <div className="portal-home-grid">
        <section className="portal-section-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">YOUR REQUESTS</span><h2>Recent applications</h2></div><button className="portal-inline-link" onClick={() => onNavigate("My applications")}>View all <ArrowRight size={14} /></button></div>
          {applications.length === 0 ? <EmptyMessage icon={<FileText size={20} />} title="No applications yet" text="Browse the open programmes to see what support is available." /> : applications.slice(0, 3).map((application) => <ApplicationRow key={application.reference} application={application} />)}
        </section>
        <section className="portal-section-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">OPEN OPPORTUNITIES</span><h2>Programmes for you</h2></div><button className="portal-inline-link" onClick={() => onNavigate("Programmes")}>Browse <ArrowRight size={14} /></button></div>
          {availableProgrammes.slice(0, 3).map((programme) => {
            const applied = applications.some((application) => application.programme === programme.name && !["Returned", "Returned for Correction", "Withdrawn"].includes(application.stage));
            return (
              <div className="portal-mini-programme" key={programme.name}>
                <span className="portal-programme-icon"><Sprout size={17} /></span>
                <div><strong>{programme.name}</strong><small>{programme.category} · {programme.period}</small></div>
                <button aria-label={`Apply for ${programme.name}`} disabled={applied} onClick={() => onApply(programme.name)}>{applied ? "Applied" : "Apply"}</button>
              </div>
            );
          })}
          {availableProgrammes.length === 0 && <EmptyMessage icon={<Sprout size={20} />} title="No open programmes" text="Please check again later." />}
        </section>
      </div>

      {uploads.length > 0 && (
        <section className="portal-section-card" style={{ marginTop: 14 }}>
          <div className="portal-section-heading">
            <div><span className="portal-eyebrow">OFFICIAL PUBLICATIONS</span><h2>Latest notices &amp; documents</h2></div>
            <button className="portal-inline-link" onClick={() => onNavigate("Notices & Files")}>View all ({uploads.length}) <ArrowRight size={14} /></button>
          </div>
          {uploads.slice(0, 3).map((u) => (
            <div key={u.id} className="portal-application-row">
              <span className="portal-programme-icon"><FolderDown size={17} /></span>
              <div className="portal-application-copy">
                <strong>{u.title}</strong>
                <small>{u.category}{u.programme ? ` · ${u.programme}` : ""} <i /> {u.createdAt}</small>
                {u.description && <span className="portal-decision-reason" style={{ color: "#526353" }}>{u.description}</span>}
              </div>
              {u.fileName ? (
                <button className="portal-action-button" onClick={() => void onDownload(u)}>
                  <Download size={14} /> Download
                </button>
              ) : (
                <StatusBadge value={u.category} />
              )}
            </div>
          ))}
        </section>
      )}

      <section className="portal-tip"><ShieldCheck size={20} /><div><strong>Verification and eligibility</strong><span>Programme requirements vary. Your application is checked by authorized staff; a manual record is not a live NIN verification.</span></div></section>
    </>
  );
}

function ProgrammePage({ farmer, programmes, applications, onApply }: {
  farmer: Farmer;
  programmes: Programme[];
  applications: Application[];
  onApply: (programme: string) => void;
}) {
  const availableProgrammes = programmes.filter((programme) => ["Active", "Closing soon", "Published"].includes(programme.status));
  return (
    <>
      <PageHeading eyebrow="AGRICULTURAL SUPPORT" title="Available programmes" description="Review open support opportunities and submit an application." />
      <div className="portal-programme-list">
        {availableProgrammes.map((programme) => {
          const existing = applications.find((application) => application.programme === programme.name && !["Returned", "Returned for Correction", "Withdrawn"].includes(application.stage));
          return (
            <article className="portal-programme-card" key={programme.name}>
              <span className="portal-programme-icon large"><Sprout size={20} /></span>
              <div className="portal-programme-info">
                <span className="portal-programme-label">{programme.category} <i /> {programme.status}</span>
                <h2>{programme.name}</h2>
                <p><MapPin size={14} /> Ushongo LGA <i /> {programme.period} {programme.beneficiaryLimit ? <><i /> Cap: {programme.beneficiaryLimit.toLocaleString()} farmers</> : null}</p>
                {programme.description && <small>{programme.description}</small>}
                <small>{programme.eligibilityRules || "Eligibility and final selection are determined using the published programme rules and reviewed by authorized staff."}</small>
              </div>
              <button className={existing ? "portal-apply-button applied" : "portal-apply-button"} disabled={Boolean(existing)} onClick={() => onApply(programme.name)}>
                {existing ? `Status: ${farmerStatus(existing.stage)}` : "Apply now"}{!existing && <ArrowRight size={15} />}
              </button>
            </article>
          );
        })}
        {availableProgrammes.length === 0 && <div className="portal-section-card"><EmptyMessage icon={<Sprout size={20} />} title="No open programmes" text="There are no active support opportunities at the moment." /></div>}
      </div>
      {farmer.verification !== "Verified" && <section className="portal-tip warning"><CircleHelp size={20} /><div><strong>Your verification is {farmer.verification.toLowerCase()}</strong><span>You can browse open programmes and submit applications. An authorized officer must verify your farmer record before final approval.</span></div></section>}
    </>
  );
}

function ApplicationsPage({ applications, onRefresh, onWithdraw }: {
  applications: Application[];
  onRefresh: () => void;
  onWithdraw: (reference: string) => Promise<void>;
}) {
  const pending = applications.filter((a) => pendingStages.has(a.stage));
  const decided = applications.filter((a) => !pendingStages.has(a.stage));
  return (
    <>
      <PageHeading
        eyebrow="APPLICATION TRACKING"
        title="My applications"
        description="Follow your requests from submission through staff review and final decision."
        action={<button className="portal-action-button" onClick={onRefresh}>Refresh status</button>}
      />

      {pending.length > 0 && (
        <section className="portal-section-card portal-table-card" style={{ marginBottom: 14 }}>
          <div className="portal-section-heading"><div><span className="portal-eyebrow">IN PROGRESS</span><h2>{pending.length} pending</h2></div></div>
          {pending.map((application) => (
            <ApplicationRow
              key={application.reference}
              application={application}
              detailed
              onWithdraw={["Submitted", "Under Review", "Returned for Correction", "Returned"].includes(application.stage) ? () => void onWithdraw(application.reference) : undefined}
            />
          ))}
        </section>
      )}

      <section className="portal-section-card portal-table-card">
        <div className="portal-section-heading">
          <div>
            <span className="portal-eyebrow">{pending.length > 0 ? "COMPLETED & ARCHIVED" : "ALL APPLICATIONS"}</span>
            <h2>{pending.length > 0 ? `${decided.length} record${decided.length === 1 ? "" : "s"}` : `${applications.length} record${applications.length === 1 ? "" : "s"}`}</h2>
          </div>
        </div>
        {applications.length === 0 ? (
          <EmptyMessage icon={<ClipboardList size={20} />} title="No applications yet" text="Applications you submit will appear here." />
        ) : decided.length === 0 ? (
          <EmptyMessage icon={<ClipboardList size={20} />} title="No completed decisions yet" text="Your pending applications are shown above while staff complete their review." />
        ) : (
          decided.map((application) => <ApplicationRow key={application.reference} application={application} detailed />)
        )}
      </section>
    </>
  );
}

function BenefitsPage({ beneficiaries, allocations, onConfirm, onRefresh }: {
  beneficiaries: Beneficiary[];
  allocations: FarmerAllocationItem[];
  onConfirm: (id: string, outcome: "Received" | "Disputed", note?: string) => Promise<void>;
  onRefresh: () => void;
}) {
  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [disputeNote, setDisputeNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleConfirm = async (id: string) => {
    setBusyId(id);
    try { await onConfirm(id, "Received"); } finally { setBusyId(null); }
  };

  const handleDispute = async (e: FormEvent) => {
    e.preventDefault();
    if (!disputeId || !disputeNote.trim()) return;
    setBusyId(disputeId);
    try {
      await onConfirm(disputeId, "Disputed", disputeNote.trim());
      setDisputeId(null);
      setDisputeNote("");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="BENEFICIARY RECORDS"
        title="My approved benefits & allocations"
        description="View your approved programme entitlements, collection point schedules, and confirm physical delivery."
        action={<button className="portal-action-button" onClick={onRefresh}>Refresh</button>}
      />
      <section className="portal-section-card portal-table-card" style={{ marginBottom: 14 }}>
        <div className="portal-section-heading"><div><span className="portal-eyebrow">ENTITLEMENTS</span><h2>{beneficiaries.length} approved record{beneficiaries.length === 1 ? "" : "s"}</h2></div></div>
        {beneficiaries.length === 0 ? (
          <EmptyMessage icon={<ShieldCheck size={20} />} title="No approved benefits yet" text="Once an application is approved by the LGA Administrator, your entitlement record will appear here." />
        ) : (
          beneficiaries.map((b) => (
            <div key={b.id} className="portal-application-row detailed">
              <span className="portal-programme-icon"><ShieldCheck size={17} /></span>
              <div className="portal-application-copy">
                <strong>{b.programme}</strong>
                <small>{b.id} <i /> Approved {b.approved} <i /> {b.entitlement}</small>
                {b.farmerNote && <span className="portal-decision-reason" style={{ color: b.distribution === "Disputed" ? "#b45309" : "#15803d" }}>Note: {b.farmerNote}</span>}
                {b.anchorHash && (
                  <span className="portal-ledger-chip" title={b.anchorHash}>
                    <Link2 size={12} /> Ledger proof {b.anchorHash.slice(0, 14)}… ({b.anchorStatus === "CONFIRMED" ? "On-chain" : "Anchored"})
                  </span>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <StatusBadge value={b.distribution} />
                {(b.distribution === "Awaiting distribution" || b.distribution === "Scheduled") && (
                  <>
                    <button
                      className="approve-button"
                      disabled={busyId === b.id}
                      onClick={() => void handleConfirm(b.id)}
                    >
                      {busyId === b.id ? "Saving..." : "Confirm received"}
                    </button>
                    <button
                      className="decline-button"
                      disabled={busyId === b.id}
                      onClick={() => { setDisputeId(b.id); setDisputeNote(""); }}
                    >
                      Report issue
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="portal-section-card portal-table-card" style={{ marginBottom: 14 }}>
        <div className="portal-section-heading"><div><span className="portal-eyebrow">STOCK ALLOCATION SCHEDULE</span><h2>{allocations.length} allocation{allocations.length === 1 ? "" : "s"}</h2></div></div>
        {allocations.length === 0 ? (
          <EmptyMessage icon={<Package size={20} />} title="No stock allocations scheduled yet" text="When warehouse stock is assigned to your entitlement, your collection point and quantities will appear here." />
        ) : (
          allocations.map((a) => (
            <div key={a.id} className="portal-application-row detailed">
              <span className="portal-programme-icon"><Package size={17} /></span>
              <div className="portal-application-copy">
                <strong>{a.itemName} · {a.allocatedQuantity} {a.unit}</strong>
                <small>{a.id} <i /> {a.programme} <i /> Collection point: {a.distributionPoint}</small>
                <span className="portal-decision-reason">Supplier / Officer: {a.supplierOrOfficer}{a.expectedDate ? ` · Expected ${a.expectedDate}` : ""}</span>
              </div>
              <StatusBadge value={a.status} />
            </div>
          ))
        )}
      </section>

      {disputeId && (
        <section className="portal-section-card" style={{ marginTop: 14 }}>
          <div className="portal-section-heading"><div><span className="portal-eyebrow">DELIVERY DISPUTE</span><h2>Report an issue with {disputeId}</h2></div></div>
          <form className="portal-form" onSubmit={(e) => void handleDispute(e)}>
            <label>
              Describe the delivery issue
              <input required value={disputeNote} onChange={(e) => setDisputeNote(e.target.value)} placeholder="e.g. Received fewer fertilizer bags than listed, or delivery did not arrive." />
            </label>
            <div className="portal-form-actions">
              <button type="button" className="portal-cancel-button" onClick={() => setDisputeId(null)}>Cancel</button>
              <button type="submit" className="portal-primary-submit" disabled={busyId === disputeId || !disputeNote.trim()}>Submit dispute</button>
            </div>
          </form>
        </section>
      )}

      <section className="portal-tip"><AlertTriangle size={20} /><div><strong>Dual confirmation</strong><span>Approval does not automatically mark an input as collected. Only confirm receipt after physical collection.</span></div></section>
    </>
  );
}

function formatPortalBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function NoticesPage({ uploads, onDownload, onRefresh }: {
  uploads: UploadItem[];
  onDownload: (upload: UploadItem) => Promise<void>;
  onRefresh: () => void;
}) {
  const [catFilter, setCatFilter] = useState("All");
  const visible = uploads.filter((u) => catFilter === "All" || u.category === catFilter);

  return (
    <>
      <PageHeading
        eyebrow="OFFICIAL CIRCULARS & FILES"
        title="Notices & downloads"
        description="Official announcements, programme guides, distribution schedules, and documents published by LGA administrators."
        action={<button className="portal-action-button" onClick={onRefresh}>Refresh</button>}
      />
      <div className="portal-filter-bar">
        {["All", "Announcement", "Programme guide", "Distribution schedule", "Eligibility circular", "Form / Template"].map((cat) => (
          <button
            key={cat}
            type="button"
            className={`portal-filter-chip ${catFilter === cat ? "active" : ""}`}
            onClick={() => setCatFilter(cat)}
          >
            {cat}
          </button>
        ))}
      </div>
      <div className="portal-programme-list">
        {visible.map((u) => (
          <article className="portal-programme-card" key={u.id}>
            <span className="portal-programme-icon large"><FolderDown size={20} /></span>
            <div className="portal-programme-info">
              <span className="portal-programme-label">{u.category}{u.programme ? <> <i /> {u.programme}</> : null}</span>
              <h2>{u.title}</h2>
              <p>{u.id} <i /> Published {u.createdAt} <i /> By {u.uploadedBy}</p>
              {u.description && <small>{u.description}</small>}
              {u.fileName && (
                <small style={{ color: "#216d42", fontWeight: 600 }}>
                  Attachment: {u.fileName} ({formatPortalBytes(u.sizeBytes)}){u.sha256Hash ? ` · SHA-256 #${u.sha256Hash.slice(0, 10)}` : ""}
                </small>
              )}
            </div>
            {u.fileName && (
              <button className="portal-apply-button" onClick={() => void onDownload(u)}>
                <Download size={15} /> Download file
              </button>
            )}
          </article>
        ))}
        {visible.length === 0 && (
          <div className="portal-section-card">
            <EmptyMessage icon={<FolderDown size={20} />} title="No notices or files published yet" text="Any guides, circulars, or files uploaded by ASMS staff will appear here immediately." />
          </div>
        )}
      </div>
    </>
  );
}

function ComplaintsPage({ complaints, onSubmit }: {
  complaints: Complaint[];
  onSubmit: (payload: { subject: string; category: Complaint["category"]; priority: Complaint["priority"]; description: string }) => Promise<void>;
}) {
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<Complaint["category"]>("Distribution");
  const [priority, setPriority] = useState<Complaint["priority"]>("Medium");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!subject.trim()) {
      setError("Enter a subject for your complaint.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ subject: subject.trim(), category, priority, description: description.trim() });
      setSubject("");
      setDescription("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit complaint.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading eyebrow="SUPPORT & ACCOUNTABILITY" title="Complaints & feedback" description="Report application, distribution, or conduct issues to LGA staff." />
      <div className="portal-home-grid">
        <section className="portal-section-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">NEW REPORT</span><h2>Submit a complaint</h2></div></div>
          <form className="portal-form" onSubmit={(e) => void submit(e)}>
            <label>Subject<input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Short summary of the issue" /></label>
            <div className="portal-form-row">
              <label>
                Category
                <select value={category} onChange={(e) => setCategory(e.target.value as Complaint["category"])}>
                  <option>Application decision</option>
                  <option>Distribution</option>
                  <option>Officer conduct</option>
                  <option>Programme rules</option>
                  <option>Fraud</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                Priority
                <select value={priority} onChange={(e) => setPriority(e.target.value as Complaint["priority"])}>
                  <option>Low</option>
                  <option>Medium</option>
                  <option>High</option>
                  <option>Critical</option>
                </select>
              </label>
            </div>
            <label>
              Details
              <textarea
                style={{ width: "100%", padding: 10, border: "1px solid #dfe6dc", borderRadius: 6, fontSize: 12, minHeight: 82 }}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Provide dates, programme names, or officer/ward details to help investigate..."
              />
            </label>
            {error && <div className="portal-form-error" role="alert">{error}</div>}
            <button type="submit" className="portal-primary-submit" disabled={busy}>{busy ? "Submitting..." : "Submit complaint"} <ArrowRight size={15} /></button>
          </form>
        </section>

        <section className="portal-section-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">YOUR SUBMISSIONS</span><h2>{complaints.length} complaint{complaints.length === 1 ? "" : "s"}</h2></div></div>
          {complaints.length === 0 ? (
            <EmptyMessage icon={<MessageSquareWarning size={20} />} title="No complaints submitted" text="Any complaints you submit will appear here with status updates." />
          ) : (
            complaints.map((c) => (
              <div key={c.id} className="portal-application-row detailed">
                <span className="portal-programme-icon"><MessageSquareWarning size={17} /></span>
                <div className="portal-application-copy">
                  <strong>{c.subject}</strong>
                  <small>{c.reference} <i /> {c.category} <i /> {c.submitted}</small>
                  {c.resolution && <span className="portal-decision-reason">Resolution: {c.resolution}</span>}
                </div>
                <StatusBadge value={c.status} />
              </div>
            ))
          )}
        </section>
      </div>
    </>
  );
}

function FarmerMarketplacePage({ farmer }: { farmer: Farmer }) {
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(MARKET_CATEGORIES[0]);
  const [description, setDescription] = useState("");
  const [quantityAvailable, setQuantityAvailable] = useState("");
  const [unit, setUnit] = useState("100kg bags");
  const [priceNgn, setPriceNgn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  const loadListings = useCallback(async () => {
    try {
      const res = await apiRequest<{ listings: MarketplaceListing[] }>("/api/farmer/marketplace");
      setListings(res.listings || []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    void loadListings();
  }, [loadListings]);

  const submitListing = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSavedMsg("");
    if (farmer.verification !== "Verified") {
      setError("Only Verified farmers can submit produce listings to the public marketplace.");
      return;
    }
    setBusy(true);
    try {
      await apiRequest("/api/farmer/marketplace", {
        method: "POST",
        body: JSON.stringify({
          title,
          category,
          description,
          quantityAvailable: Number(quantityAvailable),
          unit,
          priceNgn: Number(priceNgn),
        }),
      });
      setSavedMsg("Produce listing submitted for administrator moderation review.");
      setTitle("");
      setDescription("");
      setQuantityAvailable("");
      setPriceNgn("");
      await loadListings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit listing.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading eyebrow="AGRICULTURAL MARKETPLACE" title="Produce listings" description="Publish moderated farm produce for buyers without exposing your private registry phone or address." />
      <div className="portal-home-grid">
        <section className="portal-section-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">SUBMIT PRODUCE</span><h2>New marketplace listing</h2></div></div>
          <form className="portal-form" onSubmit={(e) => void submitListing(e)}>
            <label>Produce title<input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fresh Lessel Yellow Maize" /></label>
            <div className="portal-form-row">
              <label>
                Category
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {MARKET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label>Unit<input required value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. 100kg bags, tubers" /></label>
            </div>
            <div className="portal-form-row">
              <label>Quantity available<input required type="number" min="1" step="0.5" value={quantityAvailable} onChange={(e) => setQuantityAvailable(e.target.value)} placeholder="20" /></label>
              <label>Unit price (₦)<input required type="number" min="1" value={priceNgn} onChange={(e) => setPriceNgn(e.target.value)} placeholder="48000" /></label>
            </div>
            <label>
              Description &amp; harvest quality notes
              <textarea
                style={{ width: "100%", padding: 10, border: "1px solid #dfe6dc", borderRadius: 6, fontSize: 12, minHeight: 74 }}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe variety, harvest month, and pickup community..."
              />
            </label>
            {savedMsg && <div className="portal-feedback">{savedMsg}</div>}
            {error && <div className="portal-form-error" role="alert">{error}</div>}
            <button type="submit" className="portal-primary-submit" disabled={busy || farmer.verification !== "Verified"}>
              {busy ? "Submitting..." : "Submit for review"} <ArrowRight size={15} />
            </button>
          </form>
        </section>

        <section className="portal-section-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">MY LISTINGS</span><h2>{listings.length} submission{listings.length === 1 ? "" : "s"}</h2></div></div>
          {listings.length === 0 ? (
            <EmptyMessage icon={<ShoppingBag size={20} />} title="No produce listings yet" text="Submit produce from your harvest once your farmer profile is Verified." />
          ) : (
            listings.map((item) => (
              <div key={item.id} className="portal-application-row detailed">
                <span className="portal-programme-icon"><ShoppingBag size={17} /></span>
                <div className="portal-application-copy">
                  <strong>{item.title}</strong>
                  <small>{item.category} <i /> {item.quantityAvailable} {item.unit} <i /> ₦{(item.priceNgn ?? 0).toLocaleString()}</small>
                  {item.moderationNote && <span className="portal-decision-reason">Moderator note: {item.moderationNote}</span>}
                </div>
                <StatusBadge value={item.moderationStatus || "Pending Review"} />
              </div>
            ))
          )}
        </section>
      </div>
    </>
  );
}

function FarmPage({ farmer, wards, initialFarms, onSave, onRefreshDashboard }: {
  farmer: Farmer;
  wards: WardMeta[];
  initialFarms: FarmRecord[];
  onSave: (farmer: Farmer) => Promise<void>;
  onRefreshDashboard: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [farms, setFarms] = useState<FarmRecord[]>(initialFarms);
  const [addingParcel, setAddingParcel] = useState(false);
  const [parcelForm, setParcelForm] = useState({
    name: "",
    ward: farmer.ward || "Lessel",
    community: farmer.community,
    sizeHectares: "1.5",
    farmingType: farmer.farmingType || "Crop farming",
    crops: (farmer.crops || []).join(", ") || "Maize",
    season: "2026 Wet Season",
  });
  const toForm = (f: Farmer): FarmerFormData => ({
    name: f.name,
    email: f.email ?? "",
    phone: f.phone,
    ward: f.ward ?? "Lessel",
    community: f.community,
    cooperativeId: f.cooperativeId ?? "",
    farmLocation: f.farmLocation ?? "",
    farmSize: f.farmSize ? String(f.farmSize) : "",
    farmingType: f.farmingType ?? "",
    crops: f.crops?.join(", ") ?? "",
    password: "",
    confirmPassword: "",
  });
  const [form, setForm] = useState<FarmerFormData>(() => toForm(farmer));
  useEffect(() => {
    setForm(toForm(farmer));
  }, [farmer]);
  useEffect(() => {
    void apiRequest<{ farms: FarmRecord[] }>("/api/farmer/farms")
      .then((res) => setFarms(res.farms || []))
      .catch(() => setFarms(initialFarms));
  }, [initialFarms]);

  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const farmSize = Number(form.farmSize);
    if (!form.name.trim() || !form.ward.trim() || !form.community.trim() || !form.farmLocation.trim() || !form.farmingType.trim() || !form.farmSize || !form.crops.trim()) {
      setError("Complete each farm and contact field before saving.");
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    const phoneErr = validatePhoneInput(form.phone);
    if (phoneErr || !Number.isFinite(farmSize) || farmSize <= 0) {
      setError(phoneErr || "Check that your farm size is greater than zero.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onSave({
        ...farmer,
        name: form.name.trim(),
        email: form.email.trim() ? form.email.trim().toLowerCase() : null,
        phone: form.phone.trim(),
        ward: form.ward.trim(),
        community: form.community.trim(),
        farmLocation: form.farmLocation.trim(),
        farmSize,
        farmingType: form.farmingType.trim(),
        crops: form.crops.split(",").map((crop) => crop.trim()).filter(Boolean),
        farms: Math.max(farms.length, farmer.farms, 1),
      });
      setEditing(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update your farmer profile.");
    } finally {
      setSaving(false);
    }
  };
  const submitParcel = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiRequest("/api/farmer/farms", {
        method: "POST",
        body: JSON.stringify({
          ...parcelForm,
          sizeHectares: Number(parcelForm.sizeHectares),
        }),
      });
      setAddingParcel(false);
      setParcelForm((prev) => ({ ...prev, name: "" }));
      const res = await apiRequest<{ farms: FarmRecord[] }>("/api/farmer/farms");
      setFarms(res.farms || []);
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add farm parcel.");
    }
  };
  const update = (key: keyof FarmerFormData, value: string) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <>
      <PageHeading eyebrow="FARMER PROFILE" title="My farm and profile" description="Keep your contact, ward, and multiple farm parcels current for programme reviews." action={!editing ? <button className="portal-action-button" onClick={() => setEditing(true)}>Edit my details</button> : undefined} />
      <section className="portal-profile-card">
        <div className="portal-profile-top"><span className="portal-profile-avatar">{initials(farmer.name)}</span><div><span className="portal-eyebrow">FARMER ID</span><h2>{farmer.name}</h2><p>{farmer.id} <i /> Registered {farmer.joined} <i /> {farmer.registrationSource || "self-registration"}</p></div><StatusBadge value={farmer.verification} /></div>
        {editing ? <form className="portal-form portal-edit-form" onSubmit={save} noValidate>
          <div className="portal-form-row"><label>Full name<input value={form.name} onChange={(event) => update("name", event.target.value)} /></label><label>Email address (optional)<input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} /></label></div>
          <div className="portal-form-row">
            <label>Phone number<input inputMode="tel" value={form.phone} onChange={(event) => update("phone", event.target.value)} /></label>
            <label>
              Ward
              <select value={form.ward} onChange={(event) => update("ward", event.target.value)}>
                {(wards.length ? wards : [{ code: "USH-01", name: farmer.ward || "Lessel" } as WardMeta]).map((w) => (
                  <option key={w.code} value={w.name}>{w.name}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="portal-form-row"><label>Community<input value={form.community} onChange={(event) => update("community", event.target.value)} /></label><label>Farm location<input value={form.farmLocation} onChange={(event) => update("farmLocation", event.target.value)} /></label></div>
          <div className="portal-form-row"><label>Farm size (hectares)<input type="number" min="0.1" step="0.1" value={form.farmSize} onChange={(event) => update("farmSize", event.target.value)} /></label><label>Farming type<input value={form.farmingType} onChange={(event) => update("farmingType", event.target.value)} /></label></div>
          <label>Crops cultivated<input value={form.crops} onChange={(event) => update("crops", event.target.value)} /><small>Separate crop names with commas.</small></label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <div className="portal-form-actions"><button type="button" className="portal-cancel-button" onClick={() => { setForm(toForm(farmer)); setEditing(false); setError(""); }}>Cancel</button><button className="portal-primary-submit" type="submit" disabled={saving}>{saving ? "Saving..." : "Save profile"} <CheckCircle2 size={16} /></button></div>
        </form> : <div className="portal-profile-details">
          <ProfileField label="Email address" value={farmer.email || "Not provided"} />
          <ProfileField label="Phone number" value={farmer.phone} />
          <ProfileField label="Ward & Community" value={`${farmer.ward || "Lessel"} Ward · ${farmer.community}, Ushongo LGA`} />
          <ProfileField label="Farm location" value={farmer.farmLocation || "Not provided"} />
          <ProfileField label="Primary farm size" value={farmer.farmSize ? `${farmer.farmSize} hectares` : "Not provided"} />
          <ProfileField label="Cooperative" value={farmer.cooperativeName || "Independent farmer"} />
          <ProfileField label="Farming type" value={farmer.farmingType || "Not provided"} />
          <div className="portal-profile-field"><span>Crops / Livestock</span><div className="portal-crop-tags">{farmer.crops?.length ? farmer.crops.map((crop) => <span key={crop}>{crop}</span>) : <strong>Not provided</strong>}</div></div>
        </div>}
      </section>

      <section className="portal-section-card" style={{ marginTop: 14 }}>
        <div className="portal-section-heading">
          <div><span className="portal-eyebrow">FARM PARCELS</span><h2>Registered farm plots ({farms.length})</h2></div>
          <button type="button" className="portal-action-button" onClick={() => setAddingParcel((p) => !p)}><Plus size={14} /> Add farm parcel</button>
        </div>
        {addingParcel && (
          <form className="portal-form" style={{ marginBottom: 14 }} onSubmit={(e) => void submitParcel(e)}>
            <div className="portal-form-row">
              <label>Parcel name<input required value={parcelForm.name} onChange={(e) => setParcelForm({ ...parcelForm, name: e.target.value })} placeholder="e.g. Riverbank Cassava Plot" /></label>
              <label>
                Ward
                <select value={parcelForm.ward} onChange={(e) => setParcelForm({ ...parcelForm, ward: e.target.value })}>
                  {(wards.length ? wards : [{ code: "USH-01", name: "Lessel" } as WardMeta]).map((w) => (
                    <option key={w.code} value={w.name}>{w.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="portal-form-row">
              <label>Community<input required value={parcelForm.community} onChange={(e) => setParcelForm({ ...parcelForm, community: e.target.value })} /></label>
              <label>Size (hectares)<input required type="number" min="0.1" step="0.1" value={parcelForm.sizeHectares} onChange={(e) => setParcelForm({ ...parcelForm, sizeHectares: e.target.value })} /></label>
            </div>
            <div className="portal-form-row">
              <label>Crops / Livestock<input required value={parcelForm.crops} onChange={(e) => setParcelForm({ ...parcelForm, crops: e.target.value })} /></label>
              <label>Season<input required value={parcelForm.season} onChange={(e) => setParcelForm({ ...parcelForm, season: e.target.value })} /></label>
            </div>
            <div className="portal-form-actions">
              <button type="button" className="portal-cancel-button" onClick={() => setAddingParcel(false)}>Cancel</button>
              <button type="submit" className="portal-primary-submit">Save farm parcel</button>
            </div>
          </form>
        )}
        {farms.length === 0 ? (
          <EmptyMessage icon={<MapPin size={20} />} title="No additional parcels yet" text="Add secondary farm plots to reflect all cultivated land accurately." />
        ) : (
          farms.map((fm) => (
            <div key={fm.id} className="portal-application-row detailed">
              <span className="portal-programme-icon"><MapPin size={17} /></span>
              <div className="portal-application-copy">
                <strong>{fm.name}</strong>
                <small>{fm.ward} · {fm.community} <i /> {fm.sizeHectares} ha <i /> {fm.season}</small>
                <span className="portal-decision-reason">Crops: {(fm.crops || []).join(", ")}</span>
              </div>
              <StatusBadge value={fm.verificationStatus || farmer.verification} />
            </div>
          ))
        )}
      </section>

      <section className="portal-tip"><ShieldCheck size={20} /><div><strong>Verification: {farmer.verification}</strong><span>Verification outcomes are recorded by authorized agricultural officers based on field inspection or cooperative confirmation.</span></div></section>
    </>
  );
}

type ChannelDeliveryEntry = { id: string; type: string; channel: string; status: string; subject: string; createdAt: string };

function NotificationsPage({ notifications, onRead, onReadAll }: {
  notifications: Notification[];
  onRead: (id: string) => void;
  onReadAll: () => void;
}) {
  const [channelHistory, setChannelHistory] = useState<ChannelDeliveryEntry[]>([]);

  useEffect(() => {
    void apiRequest<{ history: ChannelDeliveryEntry[] }>("/api/farmer/notification-history")
      .then((res) => setChannelHistory(res.history || []))
      .catch(() => {});
  }, []);

  const unread = notifications.filter((n) => !n.read);
  const read = notifications.filter((n) => n.read);
  return (
    <>
      <PageHeading
        eyebrow="ACCOUNT UPDATES"
        title="Notifications"
        description="In-app updates and SMS/email delivery records about your verification, applications, and allocations."
        action={unread.length > 0 ? <button className="portal-action-button" onClick={onReadAll}>Mark all read</button> : undefined}
      />

      {unread.length > 0 && (
        <section className="portal-section-card portal-notification-list" style={{ marginBottom: 14 }}>
          <div className="portal-section-heading"><div><span className="portal-eyebrow">UNREAD</span><h2>{unread.length} new</h2></div></div>
          {unread.map((n) => (
            <div key={n.id} className="portal-notification portal-notif-unread">
              <span className={`portal-programme-icon notif-${n.type}`}>
                {n.type === "success" ? <CheckCircle2 size={17} /> : n.type === "warning" ? <CircleHelp size={17} /> : <Bell size={17} />}
              </span>
              <div><strong>{n.title}</strong><small>{n.message}</small><span className="portal-notif-time">{n.createdAt}</span></div>
              <button className="portal-text-button" onClick={() => onRead(n.id)}>Dismiss</button>
            </div>
          ))}
        </section>
      )}

      <section className="portal-section-card portal-notification-list" style={{ marginBottom: 14 }}>
        <div className="portal-section-heading"><div><span className="portal-eyebrow">HISTORY</span><h2>{read.length} read</h2></div></div>
        {notifications.length === 0 ? (
          <EmptyMessage icon={<Bell size={20} />} title="No notifications yet" text="Updates from ASMS staff will appear here." />
        ) : read.length === 0 ? (
          <EmptyMessage icon={<Bell size={20} />} title="All caught up" text="Dismissed notifications will appear in history." />
        ) : (
          read.map((n) => (
            <div key={n.id} className="portal-notification">
              <span className={`portal-programme-icon notif-${n.type}`}>
                {n.type === "success" ? <CheckCircle2 size={17} /> : n.type === "warning" ? <CircleHelp size={17} /> : <Bell size={17} />}
              </span>
              <div><strong>{n.title}</strong><small>{n.message}</small><span className="portal-notif-time">{n.createdAt}</span></div>
              <StatusBadge value={n.type === "success" ? "Approved" : n.type === "warning" ? "Attention" : "Info"} />
            </div>
          ))
        )}
      </section>

      {channelHistory.length > 0 && (
        <section className="portal-section-card portal-notification-list">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">CHANNEL DISPATCH LOG</span><h2>SMS &amp; Email records ({channelHistory.length})</h2></div></div>
          {channelHistory.map((h) => (
            <div key={h.id} className="portal-notification">
              <span className="portal-programme-icon"><Bell size={16} /></span>
              <div><strong>{h.subject}</strong><small>{h.channel.toUpperCase()} · {h.type}</small><span className="portal-notif-time">{h.createdAt}</span></div>
              <StatusBadge value={h.status === "sent" || h.status === "accepted" ? "Approved" : h.status} />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function Metric({ title, value, icon, detail, tone }: {
  title: string;
  value: string;
  icon: React.ReactNode;
  detail: string;
  tone: string;
}) {
  return <article className="portal-metric"><span className={`portal-metric-icon ${tone}`}>{icon}</span><span className="portal-metric-title">{title}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function ApplicationRow({ application, detailed = false, onWithdraw }: {
  application: Application;
  detailed?: boolean;
  onWithdraw?: () => void;
}) {
  const status = farmerStatus(application.stage);
  return (
    <div className={detailed ? "portal-application-row detailed" : "portal-application-row"}>
      <span className="portal-programme-icon"><FileText size={17} /></span>
      <div className="portal-application-copy">
        <strong>{application.programme}</strong>
        <small>{application.reference} <i /> Submitted {application.submitted}</small>
        {application.decisionReason && (
          <span className="portal-decision-reason">
            {application.stage === "Approved" ? "✓" : "→"} {application.decisionReason}
          </span>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <StatusBadge value={status} />
        {onWithdraw && (
          <button className="decline-button" onClick={onWithdraw}>Withdraw</button>
        )}
      </div>
    </div>
  );
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return <div className="portal-page-heading"><div><span className="portal-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return <div className="portal-profile-field"><span>{label}</span><strong>{value}</strong></div>;
}

function EmptyMessage({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="portal-empty">{icon}<strong>{title}</strong><span>{text}</span></div>;
}

function StatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const tone = (normalized.includes("verified") && !normalized.includes("not")) || normalized.includes("approved") || normalized.includes("received") || normalized.includes("resolved") ? "good"
    : normalized.includes("review") || normalized.includes("pending") || normalized.includes("awaiting") || normalized.includes("submitted") || normalized.includes("recommended") || normalized.includes("scheduled") || normalized.includes("investigat") ? "pending"
    : "neutral";
  return <span className={`portal-status ${tone}`}><i />{value}</span>;
}

function farmerStatus(stage: Application["stage"]): string {
  if (stage === "Submitted") return "Submitted";
  if (stage === "Under Review" || stage === "Officer review") return "Under review";
  if (stage === "Recommended" || stage === "Awaiting decision") return "Recommended";
  if (stage === "Approved") return "Approved";
  if (stage === "Rejected") return "Not approved";
  if (stage === "Waitlisted") return "Waitlisted";
  if (stage === "Withdrawn") return "Withdrawn";
  if (stage === "Returned for Correction" || stage === "Returned") return "Returned for correction";
  return stage;
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join("").toUpperCase() || "FM";
}
