import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Bell, BookOpen, Building2,
  CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck, DollarSign,
  Download, Ellipsis, Eye, EyeOff, FileText, FileUp, LayoutDashboard, Link2, LogOut, MapPin, Menu,
  MessageSquareWarning, Package, Plus, RefreshCw, Search, Settings, ShieldCheck, ShoppingBag,
  Sprout, Tractor, Trash2, Upload, UserCog, Users, X,
} from "lucide-react";
import FarmerPortal from "./FarmerPortal";
import PublicGateway from "./PublicGateway";
import { FarmMapPanel } from "./FarmMapPanel";
import { AnalyticsPanel, EnhancedReportsPanel, FarmerImportModal } from "./AnalyticsAndExports";
import {
  AllocationsPanel,
  ChannelNotificationManagement,
  CooperativesAndOfficersPanel,
  DuplicateQueuePanel,
  FarmerDetailModal,
  InventoryAndSuppliersPanel,
  MarketplaceModerationPanel,
} from "./AdminExtensions";
import { apiRequest, type AuthUser, isAuthUser } from "./auth";
import { AuthLoading, ChangePasswordScreen, RoleDenied, StaffSignIn } from "./AuthScreens";
import { PasswordInput } from "./PasswordInput";
import { downloadCsv } from "./localState";
import {
  sectionDescriptions,
  type Application, type AuditEntry, type Beneficiary, type BlockchainAnchor,
  type BlockchainOverview, type BlockchainVerificationCheck, type Budget,
  type Complaint, type Cooperative, type DashboardSummary, type DistributionBatch, type Farmer,
  type Notification, type Programme, type RegistrationSource, type Section, type StaffAccount, type StaffDraft,
  type UploadCategory, type UploadItem, type WardMeta,
} from "./data";

const navigation: { label: Section; icon: typeof LayoutDashboard }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Farmers", icon: Users },
  { label: "Farms & Map", icon: MapPin },
  { label: "Cooperatives & Officers", icon: Building2 },
  { label: "Staff", icon: UserCog },
  { label: "Programmes", icon: Sprout },
  { label: "Applications", icon: ClipboardCheck },
  { label: "Beneficiaries", icon: ShieldCheck },
  { label: "Inventory & Suppliers", icon: Package },
  { label: "Distribution", icon: Tractor },
  { label: "Budgets", icon: DollarSign },
  { label: "Marketplace", icon: ShoppingBag },
  { label: "Uploads & Notices", icon: FileUp },
  { label: "Complaints", icon: MessageSquareWarning },
  { label: "Notifications", icon: Bell },
  { label: "Blockchain", icon: Link2 },
  { label: "Audit log", icon: BookOpen },
  { label: "Reports", icon: FileText },
];

type AppData = {
  farmers: Farmer[]; staff: StaffAccount[]; programmes: Programme[];
  applications: Application[]; beneficiaries: Beneficiary[];
  batches: DistributionBatch[]; budgets: Budget[]; complaints: Complaint[];
  notifications: Notification[]; uploads: UploadItem[];
  blockchain: BlockchainOverview | null;
  auditLog: AuditEntry[]; summary: DashboardSummary | null;
};
const emptyData: AppData = {
  farmers: [], staff: [], programmes: [], applications: [], beneficiaries: [],
  batches: [], budgets: [], complaints: [], notifications: [], uploads: [],
  blockchain: null, auditLog: [], summary: null,
};

type BudgetDraft = {
  budgetCreate: true;
  programme: string;
  authorizedAmount: number;
  proposedAllocation: number;
  status: Budget["status"];
};

type ComplaintDraft = {
  complaintCreate: true;
  complainant: string;
  subject: string;
  category: Complaint["category"];
  priority: Complaint["priority"];
  description: string;
};

type UploadDraft = {
  uploadCreate: true;
  title: string;
  category: UploadCategory;
  programme?: string;
  description?: string;
  visibleToFarmers: boolean;
  file?: {
    name: string;
    mimeType: string;
    dataBase64: string;
  };
};

type CreatePayload = Farmer | Application | Programme | DistributionBatch | StaffDraft | BudgetDraft | ComplaintDraft | UploadDraft;

function resolveWorkspaceFromPath(pathname: string): "public" | "admin" | "farmer" {
  if (pathname === "/farmer") return "farmer";
  if (pathname === "/login" || pathname === "/admin") return "admin";
  return "public";
}

function resolvePublicSubPage(pathname: string): "home" | "about" | "transparency" | "marketplace" {
  if (pathname === "/about") return "about";
  if (pathname === "/transparency") return "transparency";
  if (pathname === "/marketplace") return "marketplace";
  return "home";
}

function App() {
  const [workspace, setWorkspace] = useState<"public" | "admin" | "farmer">(() =>
    resolveWorkspaceFromPath(window.location.pathname));
  const [section, setSection] = useState<Section>("Overview");
  const [data, setData] = useState<AppData>(emptyData);
  const [wards, setWards] = useState<WardMeta[]>([]);
  const [cooperatives, setCooperatives] = useState<Cooperative[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);
  const searchInput = useRef<HTMLInputElement>(null);
  const dateLabel = new Intl.DateTimeFormat("en-NG", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date()).toUpperCase();

  const showToast = (msg: string) => {
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = window.setTimeout(() => setToast(""), 3400);
  };

  const refreshAuth = async () => {
    setAuthLoading(true);
    setAuthError("");
    try {
      const r = await apiRequest<{ user: AuthUser | null; needsAdminSetup?: boolean }>("/api/auth/session");
      setAuthUser(r.user !== null && isAuthUser(r.user) ? r.user : null);
      setNeedsAdminSetup(Boolean(r.needsAdminSetup));
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : "Unable to check account.");
    } finally {
      setAuthLoading(false);
    }
  };

  const loadAllData = useCallback(async (role: string) => {
    setLoading(true);
    setLoadError("");
    try {
      const isAdmin = role === "admin";
      const [fR, aR, pR, sR, bR, dR, buR, coR, nR, upR, bcR, stR, auR] = await Promise.allSettled([
        apiRequest<{ farmers: Farmer[] }>("/api/admin/farmers"),
        apiRequest<{ applications: Application[] }>("/api/admin/applications"),
        apiRequest<{ programmes: Programme[] }>("/api/admin/programmes"),
        apiRequest<DashboardSummary>("/api/admin/summary"),
        apiRequest<{ beneficiaries: Beneficiary[] }>("/api/admin/beneficiaries"),
        apiRequest<{ batches: DistributionBatch[] }>("/api/admin/distribution-batches"),
        apiRequest<{ budgets: Budget[] }>("/api/admin/budgets"),
        apiRequest<{ complaints: Complaint[] }>("/api/admin/complaints"),
        apiRequest<{ notifications: Notification[] }>("/api/admin/notifications"),
        apiRequest<{ uploads: UploadItem[] }>("/api/admin/uploads"),
        apiRequest<BlockchainOverview>("/api/admin/blockchain"),
        isAdmin ? apiRequest<{ staff: StaffAccount[] }>("/api/admin/staff") : Promise.resolve({ staff: [] }),
        isAdmin ? apiRequest<{ entries: AuditEntry[] }>("/api/admin/audit") : Promise.resolve({ entries: [] }),
      ]);
      const v = <T,>(r: PromiseSettledResult<T>, fb: T): T => r.status === "fulfilled" ? r.value : fb;
      const coreResults = [fR, aR, pR, sR];
      const rejectedCore = coreResults.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (rejectedCore) {
        const msg = rejectedCore.reason instanceof Error ? rejectedCore.reason.message : "Failed to load data.";
        if (/sign in|expired/i.test(msg)) {
          setAuthUser(null);
          setData(emptyData);
          return;
        }
        setLoadError(msg);
      }
      setData({
        farmers: v(fR, { farmers: [] }).farmers,
        applications: v(aR, { applications: [] }).applications,
        programmes: v(pR, { programmes: [] }).programmes,
        summary: v(sR, null),
        beneficiaries: v(bR, { beneficiaries: [] }).beneficiaries,
        batches: v(dR, { batches: [] }).batches,
        budgets: v(buR, { budgets: [] }).budgets,
        complaints: v(coR, { complaints: [] }).complaints,
        notifications: v(nR, { notifications: [] }).notifications,
        uploads: v(upR, { uploads: [] }).uploads,
        blockchain: v(bcR, null),
        staff: v(stR, { staff: [] }).staff,
        auditLog: v(auR, { entries: [] }).entries,
      });
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load data.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMetaLocations = useCallback(async () => {
    try {
      const meta = await apiRequest<{ wards: WardMeta[]; cooperatives: Cooperative[] }>("/api/meta/locations");
      setWards(meta.wards || []);
      setCooperatives(meta.cooperatives || []);
    } catch {
      // Fallback safely if locations metadata cannot load yet
    }
  }, []);

  useEffect(() => { void refreshAuth(); void loadMetaLocations(); }, [loadMetaLocations]);
  useEffect(() => {
    if (authUser && ["admin", "staff"].includes(authUser.role) && workspace === "admin") {
      void loadAllData(authUser.role);
    }
  }, [authUser?.id, authUser?.role, workspace, loadAllData]);

  useEffect(() => {
    const h = () => setWorkspace(resolveWorkspaceFromPath(window.location.pathname));
    window.addEventListener("popstate", h);
    return () => window.removeEventListener("popstate", h);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const editing = t?.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(t?.tagName);
      if (e.key === "/" && !editing) { e.preventDefault(); searchInput.current?.focus(); }
      if (e.key === "Escape") searchInput.current?.blur();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => () => { if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current); }, []);

  const openWorkspace = (target: "public" | "admin" | "farmer") => {
    const nextPath = target === "farmer" ? "/farmer" : target === "admin" ? "/admin" : "/";
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    setWorkspace(target);
    setMobileNav(false);
  };
  const navigate = (s: Section) => { setSection(s); setSearch(""); setMobileNav(false); };
  const signOut = async () => {
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local session state even if server session already expired
    } finally {
      setAuthUser(null);
      setData(emptyData);
    }
  };

  const isAdmin = authUser?.role === "admin";
  const reviewCount = data.applications.filter((a) => ["Submitted", "Under Review", "Recommended", "Officer review", "Awaiting decision"].includes(a.stage)).length;
  const unreadCount = data.notifications.filter((n) => !n.read).length;
  const openComplaints = data.complaints.filter((c) => c.status === "Open" || c.status === "Escalated").length;
  const canCreate = ["Farmers", "Staff", "Programmes", "Applications", "Distribution", "Budgets", "Uploads & Notices", "Complaints"].includes(section) &&
    (!["Staff", "Programmes", "Budgets"].includes(section) || isAdmin);
  const createLabel: Record<string, string> = {
    Farmers: "Register farmer",
    Staff: "Add staff account",
    Programmes: "Create programme",
    Applications: "New application",
    Distribution: "New batch",
    Budgets: "New budget",
    "Uploads & Notices": "Publish upload",
    Complaints: "File complaint",
  };

  if (authLoading) return <AuthLoading />;
  if (workspace === "public") {
    return (
      <PublicGateway
        initialPage={resolvePublicSubPage(window.location.pathname)}
        onOpenFarmerPortal={() => openWorkspace("farmer")}
      />
    );
  }
  if (workspace === "farmer") {
    if (authUser && authUser.role !== "farmer") {
      return <RoleDenied onSignOut={() => setAuthUser(null)} />;
    }
    if (authUser?.mustChangePassword) return <ChangePasswordScreen user={authUser} onChanged={setAuthUser} />;
    return (
      <FarmerPortal
        user={authUser}
        onSignedIn={setAuthUser}
        onSignedOut={() => setAuthUser(null)}
        onOpenPublicSite={() => openWorkspace("public")}
      />
    );
  }
  if (authUser?.role === "farmer") {
    return <RoleDenied onSignOut={() => setAuthUser(null)} />;
  }
  if (authUser?.mustChangePassword) return <ChangePasswordScreen user={authUser} onChanged={setAuthUser} />;
  if (!authUser) {
    return (
      <StaffSignIn
        onSignedIn={setAuthUser}
        onOpenPublicSite={() => openWorkspace("public")}
        needsAdminSetup={needsAdminSetup}
        onAdminSetupComplete={() => setNeedsAdminSetup(false)}
        notice={authError ? `Account service error: ${authError}` : undefined}
      />
    );
  }

  return (
    <div className="app-shell">
      {mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Sprout size={20} strokeWidth={2.2} /></div>
          <div className="brand-copy"><strong>ASMS</strong><span>AGRICULTURAL SUBSIDIES</span></div>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileNav(false)}><X size={19} /></button>
        </div>
        <div className="workspace-switch">
          <div className="workspace-avatar">UL</div>
          <div className="workspace-copy"><strong>Ushongo LGA</strong><span>Sub-department</span></div>
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation
            .filter(({ label }) => label !== "Staff" || isAdmin)
            .filter(({ label }) => label !== "Audit log" || isAdmin)
            .map(({ label, icon: Icon }) => (
              <button key={label} className={`nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)}>
                <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
                {label === "Applications" && reviewCount > 0 && <span className="nav-count">{reviewCount}</span>}
                {label === "Notifications" && unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
                {label === "Complaints" && openComplaints > 0 && <span className="nav-count nav-count-alert">{openComplaints}</span>}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="help-card" onClick={() => setHelpOpen(true)}>
            <div className="help-icon"><CircleHelp size={17} /></div>
            <div><strong>Need a hand?</strong><span>Help centre</span></div>
            <ArrowRight size={15} className="help-arrow" />
          </button>
          <button className="nav-item settings-item" onClick={() => setSettingsOpen(true)}><Settings size={18} strokeWidth={1.8} /><span>Settings</span></button>
          <div className="user-card">
            <div className="user-avatar">{authUser.email?.slice(0, 2).toUpperCase() ?? "AS"}</div>
            <div className="user-copy"><strong>{authUser.email}</strong><span>{isAdmin ? "LGA Administrator" : "Agricultural officer"}</span></div>
            <button className="icon-button" aria-label="Open settings" onClick={() => setSettingsOpen(true)}><Ellipsis size={19} className="muted-icon" /></button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={21} /></button>
          <div className="breadcrumb"><span>Ushongo LGA</span><ChevronRight size={15} /><strong>{section}</strong></div>
          <div className="topbar-actions">
            <button className="button button-secondary compact" onClick={() => openWorkspace("public")}>Public gateway</button>
            <button className="icon-button" title="Refresh" aria-label="Refresh data" onClick={() => void loadAllData(authUser.role)}><RefreshCw size={17} /></button>
            <button className="icon-button notification-button" aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`} onClick={() => navigate("Notifications")}>
              <Bell size={19} />{unreadCount > 0 && <i className="notif-dot" />}
            </button>
            <button className="button button-secondary compact" onClick={() => void signOut()}><LogOut size={14} />Sign out</button>
            <div className="top-user-avatar">{authUser.email?.slice(0, 2).toUpperCase() ?? "AS"}</div>
          </div>
        </header>
        <div className="page-content">
          {loadError && <div className="load-error-banner" role="alert"><AlertTriangle size={16} /><span>{loadError}</span><button onClick={() => void loadAllData(authUser.role)}>Retry</button></div>}
          <div className="page-heading">
            <div>
              <div className="eyebrow">{dateLabel} <span className="eyebrow-separator">/</span> USHONGO LGA</div>
              <h1>{section === "Overview" ? `Good day, ${authUser.email?.split("@")[0] ?? "administrator"}` : section}</h1>
              <p>{sectionDescriptions[section]}</p>
            </div>
            <div className="heading-actions">
              <div className="search-box">
                <Search size={17} />
                <input ref={searchInput} aria-label="Search current view" placeholder={`Search ${section.toLowerCase()}...`} value={search} onChange={(e) => setSearch(e.target.value)} />
                <kbd>/</kbd>
              </div>
              {canCreate && <button className="button button-primary" onClick={() => setModal(true)}><Plus size={17} />{createLabel[section] ?? "New"}</button>}
              {section === "Overview" && (
                <button
                  className="button button-secondary"
                  onClick={() => downloadCsv(
                    "asms-summary.csv",
                    ["Metric", "Value"],
                    [
                      ["Farmers", String(data.summary?.totalFarmers ?? data.farmers.length)],
                      ["Verified", String(data.summary?.verifiedFarmers ?? data.farmers.filter((f) => f.verification === "Verified").length)],
                      ["Active programmes", String(data.summary?.activeProgrammes ?? data.programmes.filter((p) => ["Active", "Closing soon", "Published"].includes(p.status)).length)],
                      ["Applications", String(data.summary?.totalApplications ?? data.applications.length)],
                      ["Pending", String(data.summary?.pendingApplications ?? reviewCount)],
                      ["Approved", String(data.summary?.approvedApplications ?? data.applications.filter((a) => a.stage === "Approved").length)],
                      ["Beneficiaries", String(data.beneficiaries.length)],
                    ],
                  )}
                >
                  <Download size={16} /> Export report
                </button>
              )}
            </div>
          </div>
          {loading
            ? <div className="data-loading" role="status"><RefreshCw size={20} className="spin" /><span>Loading…</span></div>
            : section === "Overview"
              ? <Dashboard data={data} search={search} onNavigate={navigate} onToast={showToast} />
              : <SectionPage
                  section={section}
                  search={search}
                  data={data}
                  wards={wards}
                  cooperatives={cooperatives}
                  isAdmin={isAdmin}
                  onRefresh={async () => { await loadAllData(authUser.role); await loadMetaLocations(); }}
                  onDecision={async (ref, stage, reason?) => {
                    try {
                      const r = await apiRequest<{ application: Application; beneficiary?: Beneficiary | null }>(`/api/admin/applications/${encodeURIComponent(ref)}`, {
                        method: "PATCH",
                        body: JSON.stringify({ stage, reason }),
                      });
                      setData((d) => ({
                        ...d,
                        applications: d.applications.map((a) => a.reference === ref ? r.application : a),
                        beneficiaries: r.beneficiary
                          ? [r.beneficiary, ...d.beneficiaries.filter((b) => b.id !== r.beneficiary!.id)]
                          : d.beneficiaries,
                      }));
                      if (stage === "Approved") {
                        const bc = await apiRequest<BlockchainOverview>("/api/admin/blockchain").catch(() => null);
                        if (bc) setData((d) => ({ ...d, blockchain: bc }));
                      }
                      showToast(`Application ${ref} → ${stage}.`);
                      if (isAdmin) void loadAllData(authUser.role);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update application.");
                    }
                  }}
                  onFarmerVerification={async (id, verification, note?) => {
                    try {
                      const r = await apiRequest<{ farmer: Farmer }>(`/api/admin/farmers/${encodeURIComponent(id)}/verification`, {
                        method: "PATCH",
                        body: JSON.stringify({ verification, note }),
                      });
                      setData((d) => ({ ...d, farmers: d.farmers.map((f) => f.id === id ? r.farmer : f) }));
                      showToast(`Farmer ${id} verification → ${verification}.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update farmer verification.");
                    }
                  }}
                  onBeneficiaryDistribution={async (id, distribution) => {
                    try {
                      const r = await apiRequest<{ beneficiary: Beneficiary }>(`/api/admin/beneficiaries/${encodeURIComponent(id)}`, {
                        method: "PATCH",
                        body: JSON.stringify({ distribution }),
                      });
                      setData((d) => ({ ...d, beneficiaries: d.beneficiaries.map((b) => b.id === id ? r.beneficiary : b) }));
                      showToast(`Beneficiary ${id} → ${distribution}.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update beneficiary status.");
                    }
                  }}
                  onDistributionStatus={async (id, status) => {
                    try {
                      const r = await apiRequest<{ batch: DistributionBatch }>(`/api/admin/distribution-batches/${encodeURIComponent(id)}`, {
                        method: "PATCH",
                        body: JSON.stringify({ status }),
                      });
                      setData((d) => ({ ...d, batches: d.batches.map((b) => b.id === id ? r.batch : b) }));
                      if (status === "Completed") {
                        const bc = await apiRequest<BlockchainOverview>("/api/admin/blockchain").catch(() => null);
                        if (bc) setData((d) => ({ ...d, blockchain: bc }));
                      }
                      showToast(`Batch ${id} → ${status}.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update batch status.");
                    }
                  }}
                  onProgrammeStatus={async (name, status) => {
                    try {
                      const r = await apiRequest<{ programme: Programme }>(`/api/admin/programmes/${encodeURIComponent(name)}`, {
                        method: "PATCH",
                        body: JSON.stringify({ status }),
                      });
                      setData((d) => ({ ...d, programmes: d.programmes.map((p) => p.name === name ? r.programme : p) }));
                      if (["Active", "Published", "Completed"].includes(status)) {
                        const bc = await apiRequest<BlockchainOverview>("/api/admin/blockchain").catch(() => null);
                        if (bc) setData((d) => ({ ...d, blockchain: bc }));
                      }
                      showToast(`Programme "${name}" → ${status}.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update programme status.");
                    }
                  }}
                  onProgrammeDelete={async (name) => {
                    try {
                      await apiRequest(`/api/admin/programmes/${encodeURIComponent(name)}`, { method: "DELETE" });
                      setData((d) => ({ ...d, programmes: d.programmes.filter((p) => p.name !== name) }));
                      showToast(`Programme "${name}" deleted.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not delete programme.");
                    }
                  }}
                  onBudgetUpdate={async (id, payload) => {
                    try {
                      const r = await apiRequest<{ budget: Budget }>(`/api/admin/budgets/${encodeURIComponent(id)}`, {
                        method: "PATCH",
                        body: JSON.stringify(payload),
                      });
                      setData((d) => ({ ...d, budgets: d.budgets.map((b) => b.id === id ? r.budget : b) }));
                      const bc = await apiRequest<BlockchainOverview>("/api/admin/blockchain").catch(() => null);
                      if (bc) setData((d) => ({ ...d, blockchain: bc }));
                      showToast(`Budget ${id} updated.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update budget.");
                    }
                  }}
                  onUploadToggle={async (id, visibleToFarmers) => {
                    try {
                      const r = await apiRequest<{ upload: UploadItem }>(`/api/admin/uploads/${encodeURIComponent(id)}`, {
                        method: "PATCH",
                        body: JSON.stringify({ visibleToFarmers }),
                      });
                      setData((d) => ({ ...d, uploads: d.uploads.map((u) => u.id === id ? r.upload : u) }));
                      showToast(visibleToFarmers ? "Upload published to Farmer Portal." : "Upload hidden from Farmer Portal.");
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update upload visibility.");
                    }
                  }}
                  onUploadDelete={async (id) => {
                    try {
                      await apiRequest(`/api/admin/uploads/${encodeURIComponent(id)}`, { method: "DELETE" });
                      setData((d) => ({ ...d, uploads: d.uploads.filter((u) => u.id !== id) }));
                      showToast("Upload removed.");
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not remove upload.");
                    }
                  }}
                  onAnchorRecord={async (referenceType, referenceId) => {
                    try {
                      const r = await apiRequest<{ anchor: BlockchainAnchor }>("/api/admin/blockchain/anchor", {
                        method: "POST",
                        body: JSON.stringify({ referenceType, referenceId }),
                      });
                      const bc = await apiRequest<BlockchainOverview>("/api/admin/blockchain");
                      setData((d) => ({ ...d, blockchain: bc }));
                      showToast(`Anchored ${referenceType} (${referenceId}) · ${r.anchor.status}`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not anchor record.");
                    }
                  }}
                  onVerifyAnchor={async (referenceType, referenceId) => {
                    try {
                      const r = await apiRequest<{ verification: BlockchainVerificationCheck }>("/api/admin/blockchain/verify", {
                        method: "POST",
                        body: JSON.stringify({ referenceType, referenceId }),
                      });
                      const bc = await apiRequest<BlockchainOverview>("/api/admin/blockchain");
                      setData((d) => ({ ...d, blockchain: bc }));
                      showToast(`Verification: ${r.verification.result} — ${r.verification.details}`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Verification check failed.");
                    }
                  }}
                  onComplaintUpdate={async (id, payload) => {
                    try {
                      const r = await apiRequest<{ complaint: Complaint }>(`/api/admin/complaints/${encodeURIComponent(id)}`, {
                        method: "PATCH",
                        body: JSON.stringify(payload),
                      });
                      setData((d) => ({ ...d, complaints: d.complaints.map((c) => c.id === id ? r.complaint : c) }));
                      showToast(`Complaint ${r.complaint.reference} updated.`);
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not update complaint.");
                    }
                  }}
                  onNotificationRead={async (id) => {
                    try {
                      await apiRequest(`/api/admin/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
                      setData((d) => ({ ...d, notifications: d.notifications.map((n) => n.id === id ? { ...n, read: true } : n) }));
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not mark notification read.");
                    }
                  }}
                  onNotificationsReadAll={async () => {
                    try {
                      await apiRequest("/api/admin/notifications/read-all", { method: "PATCH" });
                      setData((d) => ({ ...d, notifications: d.notifications.map((n) => ({ ...n, read: true })) }));
                      showToast("All notifications marked read.");
                    } catch (e) {
                      showToast(e instanceof Error ? e.message : "Could not mark notifications read.");
                    }
                  }}
                  onToast={showToast}
                  onExport={downloadCsv}
                />
          }
        </div>
      </main>

      {modal && (
        <CreateModal
          section={section}
          farmers={data.farmers}
          programmes={data.programmes}
          wards={wards}
          cooperatives={cooperatives}
          onClose={() => setModal(false)}
          onCreate={async (record, pw) => {
            if ("staffRole" in record) {
              const r = await apiRequest<{ staff: StaffAccount }>("/api/admin/staff", {
                method: "POST",
                body: JSON.stringify({ email: record.email, role: record.staffRole, initialPassword: pw }),
              });
              setData((d) => ({ ...d, staff: [r.staff, ...d.staff.filter((s) => s.id !== r.staff.id)] }));
              setModal(false);
              showToast("Staff account created. Share the temporary password privately.");
              return;
            }
            if ("budgetCreate" in record) {
              const r = await apiRequest<{ budget: Budget }>("/api/admin/budgets", {
                method: "POST",
                body: JSON.stringify({
                  programme: record.programme,
                  authorizedAmount: record.authorizedAmount,
                  proposedAllocation: record.proposedAllocation,
                  status: record.status,
                }),
              });
              setData((d) => ({ ...d, budgets: [r.budget, ...d.budgets] }));
              setModal(false);
              showToast(`Budget ${r.budget.id} created.`);
              return;
            }
            if ("complaintCreate" in record) {
              const r = await apiRequest<{ complaint: Complaint }>("/api/admin/complaints", {
                method: "POST",
                body: JSON.stringify({
                  complainant: record.complainant,
                  subject: record.subject,
                  category: record.category,
                  priority: record.priority,
                  description: record.description,
                }),
              });
              setData((d) => ({ ...d, complaints: [r.complaint, ...d.complaints] }));
              setModal(false);
              showToast(`Complaint ${r.complaint.reference} filed.`);
              return;
            }
            if ("phone" in record) {
              const r = await apiRequest<{ farmer: Farmer }>("/api/admin/farmers", {
                method: "POST",
                body: JSON.stringify({ ...record, initialPassword: pw }),
              });
              setData((d) => ({ ...d, farmers: [r.farmer, ...d.farmers.filter((f) => f.id !== r.farmer.id)] }));
              setModal(false);
              showToast(`Farmer ${r.farmer.id} registered. Share the temporary password securely.`);
              return;
            }
            if ("reference" in record) {
              const r = await apiRequest<{ application: Application }>("/api/admin/applications", {
                method: "POST",
                body: JSON.stringify({ farmerId: record.farmerId, programme: record.programme }),
              });
              setData((d) => ({ ...d, applications: [r.application, ...d.applications] }));
              setModal(false);
              showToast(`Application ${r.application.reference} created.`);
              return;
            }
            if ("category" in record && "period" in record) {
              const r = await apiRequest<{ programme: Programme }>("/api/admin/programmes", {
                method: "POST",
                body: JSON.stringify(record),
              });
              setData((d) => ({ ...d, programmes: [...d.programmes, r.programme] }));
              setModal(false);
              showToast(`Programme "${r.programme.name}" created.`);
              return;
            }
            if ("uploadCreate" in record) {
              const r = await apiRequest<{ upload: UploadItem }>("/api/admin/uploads", {
                method: "POST",
                body: JSON.stringify({
                  title: record.title,
                  category: record.category,
                  programme: record.programme,
                  description: record.description,
                  visibleToFarmers: record.visibleToFarmers,
                  file: record.file,
                }),
              });
              setData((d) => ({ ...d, uploads: [r.upload, ...d.uploads] }));
              setModal(false);
              showToast(record.visibleToFarmers ? "Upload published and farmers notified." : "Upload saved to staff archive.");
              return;
            }
            if ("beneficiaries" in record) {
              const r = await apiRequest<{ batch: DistributionBatch }>("/api/admin/distribution-batches", {
                method: "POST",
                body: JSON.stringify(record),
              });
              setData((d) => ({ ...d, batches: [r.batch, ...d.batches] }));
              setModal(false);
              showToast(`Batch ${r.batch.id} created.`);
            }
          }}
        />
      )}

      {settingsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setSettingsOpen(false); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="modal-heading"><div><div className="modal-icon"><Settings size={19} /></div><h2 id="settings-title">Settings</h2></div><button className="icon-button" aria-label="Close" onClick={() => setSettingsOpen(false)}><X size={19} /></button></div>
            <div className="settings-content">
              <strong>ASMS Administration</strong>
              <span>Signed in as <strong>{authUser.email}</strong> ({isAdmin ? "LGA Administrator" : "Agricultural officer"})</span>
              <span>Published uploads &amp; notices sync automatically to registered farmers.</span>
            </div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={() => { setSettingsOpen(false); openWorkspace("public"); }}>Public Gateway</button>
              <button className="button button-secondary" onClick={() => setSettingsOpen(false)}>Close</button>
              <button className="button button-primary" onClick={() => { setSettingsOpen(false); void signOut(); }}><LogOut size={15} />Sign out</button>
            </div>
          </section>
        </div>
      )}

      {helpOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setHelpOpen(false); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <div className="modal-heading"><div><div className="modal-icon"><CircleHelp size={19} /></div><h2 id="help-title">Help</h2></div><button className="icon-button" aria-label="Close" onClick={() => setHelpOpen(false)}><X size={19} /></button></div>
            <div className="settings-content">
              <strong>ASMS Staff &amp; Farmer Workflows</strong>
              <span>Farmers register and apply via <strong>/farmer</strong>. Agricultural officers verify farmer records and recommend applications. LGA Administrators issue final approvals, which automatically create beneficiary entitlements and notify the farmer.</span>
            </div>
            <div className="modal-notice"><ShieldCheck size={15} /><span>SMS, external NIN verification, and bank disbursement require authorized government integrations.</span></div>
            <div className="modal-actions"><button className="button button-primary" onClick={() => setHelpOpen(false)}>Got it</button></div>
          </section>
        </div>
      )}
      {toast && <div role="status" className="toast"><span className="toast-check">✓</span>{toast}</div>}
    </div>
  );
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
function Dashboard({ data, search, onNavigate, onToast }: { data: AppData; search: string; onNavigate: (s: Section) => void; onToast: (msg: string) => void }) {
  const { farmers, programmes, applications, beneficiaries, batches, summary } = data;
  const activeProgrammes = programmes.filter((p) => ["Active", "Closing soon", "Published"].includes(p.status));
  const reviewApps = applications.filter((a) => ["Submitted", "Under Review", "Recommended", "Officer review", "Awaiting decision"].includes(a.stage));
  const q = search.trim().toLowerCase();
  const visibleApps = reviewApps.filter((a) => `${a.farmer} ${a.programme} ${a.reference}`.toLowerCase().includes(q));
  const totalFarmers = summary?.totalFarmers ?? farmers.length;
  const verifiedFarmers = summary?.verifiedFarmers ?? farmers.filter((f) => f.verification === "Verified").length;
  const activeProgrammeCount = summary?.activeProgrammes ?? activeProgrammes.length;
  const pendingCount = summary?.pendingApplications ?? reviewApps.length;
  const approvedCount = summary?.approvedApplications ?? applications.filter((a) => a.stage === "Approved").length;
  const distributedCount = batches.filter((b) => b.status === "Completed").reduce((t, b) => t + b.beneficiaries, 0);
  const openComplaintsCount = data.complaints.filter((c) => c.status === "Open" || c.status === "Escalated").length;

  return (
    <>
      <section className="metrics-grid" aria-label="Key statistics">
        <MetricCard title="Total registered farmers" value={totalFarmers.toLocaleString()} change={`${verifiedFarmers} verified`} caption="in Ushongo LGA" icon={<Users size={18} />} tone="green" trend="up" />
        <MetricCard title="Active programmes" value={String(activeProgrammeCount).padStart(2, "0")} change={`${programmes.filter((p) => p.status === "Draft").length} drafts`} caption="agricultural support" icon={<Sprout size={18} />} tone="lime" trend="up" />
        <MetricCard title="Applications to review" value={String(pendingCount)} change="Needs review" caption="awaiting staff action" icon={<ClipboardCheck size={18} />} tone="amber" trend="flat" />
        <MetricCard title="Beneficiaries approved" value={approvedCount.toLocaleString()} change={`${beneficiaries.filter((b) => b.distribution === "Received").length} received`} caption="programme support" icon={<ShieldCheck size={18} />} tone="blue" trend="up" />
      </section>
      <section className="dashboard-grid">
        <div className="panel applications-panel">
          <div className="panel-header"><div><h2>Applications needing attention</h2><p>Keep the review process moving.</p></div><button className="text-button" onClick={() => onNavigate("Applications")}>View all <ArrowRight size={15} /></button></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>APPLICANT</th><th>PROGRAMME</th><th>SUBMITTED</th><th>STATUS</th><th /></tr></thead>
              <tbody>
                {visibleApps.slice(0, 4).map((a, i) => (
                  <tr key={a.reference}>
                    <td><div className="person-cell"><div className={`person-avatar avatar-${i % 4}`}>{a.farmer.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "FM"}</div><div><strong>{a.farmer}</strong><span>{a.reference}</span></div></div></td>
                    <td className="programme-cell">{a.programme}</td>
                    <td className="date-cell">{a.submitted}</td>
                    <td><StatusPill value={a.stage} /></td>
                    <td><button className="row-arrow" onClick={() => onNavigate("Applications")}><ArrowRight size={16} /></button></td>
                  </tr>
                ))}
                {visibleApps.length === 0 && <tr><td colSpan={5}><EmptyState query={q.length > 0} /></td></tr>}
              </tbody>
            </table>
          </div>
          <button className="panel-footer-link" onClick={() => onNavigate("Applications")}>Go to application review <ArrowRight size={15} /></button>
        </div>
        <div className="panel programme-panel">
          <div className="panel-header"><div><h2>Programme overview</h2><p>Current activity across your LGA.</p></div><button className="icon-button small-more" onClick={() => onNavigate("Programmes")}><Ellipsis size={19} /></button></div>
          <div className="programme-highlight"><div className="highlight-icon"><Sprout size={18} /></div><div className="highlight-copy"><strong>{activeProgrammes[0]?.name ?? "No active programmes"}</strong><span>{activeProgrammes[0] ? `${activeProgrammes[0].status} · ${activeProgrammes[0].period}` : "Create a programme to get started"}</span></div>{activeProgrammes[0] && <span className="live-pill">Active</span>}</div>
          <div className="programme-stats"><div><span>Reviewed</span><strong>{applications.filter((a) => ["Approved", "Rejected"].includes(a.stage)).length}</strong></div><div><span>Approved</span><strong>{approvedCount}</strong></div><div><span>Pending</span><strong>{pendingCount}</strong></div></div>
          <button className="panel-footer-link" onClick={() => onNavigate("Programmes")}>View programme details <ArrowRight size={15} /></button>
        </div>
      </section>
      <section className="dashboard-grid lower-grid">
        <div className="panel distribution-panel">
          <div className="panel-header"><div><h2>Distribution progress</h2><p>Recorded delivery activity</p></div><button className="icon-button small-more" onClick={() => onNavigate("Distribution")}><Ellipsis size={19} /></button></div>
          <div className="distribution-total"><strong>{distributedCount}</strong><span>beneficiaries in completed batches</span><span className="trend-tag"><ArrowUpRight size={13} /></span></div>
          <div className="programme-stats"><div><span>Planned</span><strong>{batches.filter((b) => b.status === "Planned").length}</strong></div><div><span>In progress</span><strong>{batches.filter((b) => b.status === "In progress").length}</strong></div><div><span>Completed</span><strong>{batches.filter((b) => b.status === "Completed").length}</strong></div></div>
          <button className="panel-footer-link" onClick={() => onNavigate("Distribution")}>View distribution records <ArrowRight size={15} /></button>
        </div>
        <div className="panel" style={{ padding: "20px" }}>
          <div className="panel-header"><div><h2>Quick access</h2></div></div>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "8px" }}>
            {([
              ["Review pending applications", "Applications", pendingCount],
              ["Verify farmer records", "Farmers", farmers.filter((f) => f.verification !== "Verified").length],
              ["View farm parcels & map", "Farms & Map", undefined],
              ["Manage stock & allocations", "Inventory & Suppliers", undefined],
              ["Open complaints", "Complaints", openComplaintsCount],
            ] as [string, Section, number | undefined][]).map(([lbl, sec, cnt]) => (
              <button key={sec} className="quick-access-item" onClick={() => onNavigate(sec)}>
                <span>{lbl}{cnt !== undefined && cnt > 0 ? ` (${cnt})` : ""}</span>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        </div>
      </section>
      <div style={{ marginTop: 18 }}>
        <AnalyticsPanel onToast={onToast} />
      </div>
    </>
  );
}

function MetricCard({ title, value, change, caption, icon, tone, trend }: { title: string; value: string; change: string; caption: string; icon: React.ReactNode; tone: string; trend: "up" | "flat" }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}>{icon}</div>
      <div className="metric-title">{title}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-bottom"><span className={`metric-change ${trend}`}>{trend === "up" ? <ArrowUpRight size={13} /> : null}{change}</span><span>{caption}</span></div>
      <div className={`metric-sparkline ${tone}`} aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
    </article>
  );
}

// ─── SECTION PAGE ─────────────────────────────────────────────────────────────
function SectionPage({
  section, search, data, wards, cooperatives, isAdmin, onRefresh,
  onDecision, onFarmerVerification, onBeneficiaryDistribution, onDistributionStatus,
  onProgrammeStatus, onProgrammeDelete, onBudgetUpdate, onComplaintUpdate,
  onUploadToggle, onUploadDelete, onAnchorRecord, onVerifyAnchor,
  onNotificationRead, onNotificationsReadAll, onToast, onExport,
}: {
  section: Section; search: string; data: AppData; wards: WardMeta[]; cooperatives: Cooperative[]; isAdmin: boolean;
  onRefresh: () => Promise<void>;
  onDecision: (ref: string, stage: Application["stage"], reason?: string) => Promise<void>;
  onFarmerVerification: (id: string, v: Farmer["verification"], note?: string) => Promise<void>;
  onBeneficiaryDistribution: (id: string, d: Beneficiary["distribution"]) => Promise<void>;
  onDistributionStatus: (id: string, s: DistributionBatch["status"]) => Promise<void>;
  onProgrammeStatus: (name: string, s: Programme["status"]) => Promise<void>;
  onProgrammeDelete: (name: string) => Promise<void>;
  onBudgetUpdate: (id: string, payload: Partial<Pick<Budget, "proposedAllocation" | "approvedAllocation" | "committed" | "disbursed" | "status">>) => Promise<void>;
  onComplaintUpdate: (id: string, payload: Partial<Pick<Complaint, "status" | "assignedTo" | "resolution">>) => Promise<void>;
  onUploadToggle: (id: string, visibleToFarmers: boolean) => Promise<void>;
  onUploadDelete: (id: string) => Promise<void>;
  onAnchorRecord: (referenceType: BlockchainAnchor["referenceType"], referenceId: string) => Promise<void>;
  onVerifyAnchor: (referenceType: BlockchainAnchor["referenceType"], referenceId: string) => Promise<void>;
  onNotificationRead: (id: string) => Promise<void>;
  onNotificationsReadAll: () => Promise<void>;
  onToast: (msg: string) => void;
  onExport: typeof downloadCsv;
}) {
  const q = search.trim().toLowerCase();
  const visibleFarmers = useMemo(() => data.farmers.filter((f) => `${f.name} ${f.id} ${f.ward ?? ""} ${f.community} ${f.phone} ${(f.crops || []).join(" ")}`.toLowerCase().includes(q)), [data.farmers, q]);
  const visibleApps = useMemo(() => data.applications.filter((a) => `${a.farmer} ${a.reference} ${a.programme} ${a.stage}`.toLowerCase().includes(q)), [data.applications, q]);

  if (section === "Staff") return <StaffTable staff={data.staff} />;
  if (section === "Farmers") {
    return (
      <FarmersTable
        farmers={visibleFarmers}
        wards={wards}
        cooperatives={cooperatives}
        isAdmin={isAdmin}
        onVerification={onFarmerVerification}
        onRefresh={onRefresh}
        onToast={onToast}
        onExport={onExport}
      />
    );
  }
  if (section === "Farms & Map") return <FarmMapPanel farmers={data.farmers} wards={wards} onToast={onToast} />;
  if (section === "Cooperatives & Officers") return <CooperativesAndOfficersPanel farmers={data.farmers} wards={wards} isAdmin={isAdmin} onToast={onToast} />;
  if (section === "Programmes") return <ProgrammesTable programmes={data.programmes} search={q} isAdmin={isAdmin} onStatus={onProgrammeStatus} onDelete={onProgrammeDelete} onExport={onExport} />;
  if (section === "Applications") return <ApplicationsTable applications={visibleApps} isAdmin={isAdmin} onDecision={onDecision} onToast={onToast} />;
  if (section === "Beneficiaries") return <BeneficiariesPage beneficiaries={data.beneficiaries} query={q} onDistribution={onBeneficiaryDistribution} onExport={onExport} />;
  if (section === "Inventory & Suppliers") return <InventoryAndSuppliersPanel wards={wards} isAdmin={isAdmin} onToast={onToast} />;
  if (section === "Distribution") {
    return (
      <div className="ext-stack">
        <AllocationsPanel beneficiaries={data.beneficiaries} isAdmin={isAdmin} onToast={onToast} onSynced={onRefresh} />
        <DistributionPage batches={data.batches} query={q} onStatus={onDistributionStatus} onExport={onExport} />
      </div>
    );
  }
  if (section === "Budgets") return <BudgetsPage budgets={data.budgets} query={q} isAdmin={isAdmin} onUpdate={onBudgetUpdate} onExport={onExport} />;
  if (section === "Marketplace") return <MarketplaceModerationPanel onToast={onToast} />;
  if (section === "Uploads & Notices") return <UploadsPage uploads={data.uploads} query={q} isAdmin={isAdmin} onToggle={onUploadToggle} onDelete={onUploadDelete} onToast={onToast} />;
  if (section === "Complaints") return <ComplaintsPage complaints={data.complaints} query={q} onUpdate={onComplaintUpdate} onExport={onExport} />;
  if (section === "Notifications") {
    return (
      <div className="ext-stack">
        <NotificationsPage notifications={data.notifications} onRead={onNotificationRead} onReadAll={onNotificationsReadAll} />
        <ChannelNotificationManagement farmers={data.farmers} wards={wards} isAdmin={isAdmin} onToast={onToast} />
      </div>
    );
  }
  if (section === "Blockchain") return <BlockchainPage overview={data.blockchain} data={data} query={q} isAdmin={isAdmin} onAnchor={onAnchorRecord} onVerify={onVerifyAnchor} />;
  if (section === "Audit log") return <AuditLogPage entries={data.auditLog} query={q} onExport={onExport} />;
  return (
    <div className="ext-stack">
      <EnhancedReportsPanel
        farmers={data.farmers}
        programmes={data.programmes}
        applications={data.applications}
        beneficiaries={data.beneficiaries}
        batches={data.batches}
        wards={wards}
        onToast={onToast}
        onCsvExport={(kind) => {
          if (kind === "farmers") {
            onExport("asms-farmers.csv", ["Farmer ID", "Name", "Ward", "Community", "Phone", "Verification", "Joined"], data.farmers.map((f) => [f.id, f.name, f.ward ?? "", f.community, f.phone, f.verification, f.joined]));
          } else if (kind === "applications") {
            onExport("asms-applications.csv", ["Reference", "Farmer", "Programme", "Submitted", "Status"], data.applications.map((a) => [a.reference, a.farmer, a.programme, a.submitted, a.stage]));
          } else if (kind === "beneficiaries") {
            onExport("asms-beneficiaries.csv", ["ID", "Farmer", "Farmer ID", "Programme", "Approved", "Entitlement", "Distribution"], data.beneficiaries.map((b) => [b.id, b.farmer, b.farmerId, b.programme, b.approved, b.entitlement, b.distribution]));
          } else if (kind === "batches") {
            onExport("asms-distribution.csv", ["ID", "Batch", "Programme", "Location", "Beneficiaries", "Status"], data.batches.map((b) => [b.id, b.name, b.programme, b.location, String(b.beneficiaries), b.status]));
          } else if (kind === "budgets") {
            onExport("asms-budgets.csv", ["Programme", "Authorized", "Approved Alloc.", "Committed", "Disbursed", "Remaining", "Status"], data.budgets.map((b) => [b.programme, String(b.authorizedAmount), String(b.approvedAllocation), String(b.committed), String(b.disbursed), String(b.remaining), b.status]));
          } else {
            onExport("asms-audit-log.csv", ["Timestamp", "Actor", "Role", "Action", "Resource", "Resource ID", "Detail"], data.auditLog.map((e) => [e.timestamp, e.actor, e.actorRole, e.action, e.resource, e.resourceId ?? "", e.detail ?? ""]));
          }
        }}
      />
      <ReportsPage farmers={data.farmers} applications={data.applications} beneficiaries={data.beneficiaries} batches={data.batches} onExport={onExport} />
    </div>
  );
}

// ─── STAFF TABLE ──────────────────────────────────────────────────────────────
function StaffTable({ staff }: { staff: StaffAccount[] }) {
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Staff accounts</span><strong>{staff.length}</strong></div><div className="summary-item"><span>Administrators</span><strong>{staff.filter((s) => s.role === "admin").length}</strong></div><div className="summary-item"><span>Officers</span><strong>{staff.filter((s) => s.role === "staff").length}</strong></div><div className="summary-item"><span>Awaiting first sign-in</span><strong>{staff.filter((s) => s.mustChangePassword).length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Staff accounts <span className="result-count">{staff.length}</span></h2><p>Accounts that can access the staff workspace.</p></div></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>ACCOUNT</th><th>ROLE</th><th>STATUS</th><th>CREATED</th></tr></thead>
            <tbody>
              {staff.map((m, i) => (
                <tr key={m.id}>
                  <td><div className="person-cell"><div className={`person-avatar avatar-${i % 4}`}>{m.email.slice(0, 2).toUpperCase()}</div><div><strong>{m.email}</strong><span>{m.id}</span></div></div></td>
                  <td>{m.role === "admin" ? "LGA Administrator" : "Agricultural officer"}</td>
                  <td><StatusPill value={m.mustChangePassword ? "Password change required" : "Active"} /></td>
                  <td>{m.createdAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {staff.length === 0 && <EmptyState query={false} />}
        </div>
      </div>
      <div className="inline-info"><ShieldCheck size={17} /><span>Share each temporary password privately. New accounts must set a new password at first sign-in.</span></div>
    </>
  );
}

// ─── FARMERS TABLE ────────────────────────────────────────────────────────────
function FarmersTable({ farmers, wards, cooperatives, isAdmin, onVerification, onRefresh, onToast, onExport }: {
  farmers: Farmer[];
  wards: WardMeta[];
  cooperatives: Cooperative[];
  isAdmin: boolean;
  onVerification: (id: string, v: Farmer["verification"], note?: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("All statuses");
  const [wardFilter, setWardFilter] = useState("All wards");
  const [selectedFarmerId, setSelectedFarmerId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const filtered = farmers
    .filter((f) => status === "All statuses" || f.verification === status)
    .filter((f) => wardFilter === "All wards" || (f.ward || "Lessel") === wardFilter);
  const pageSize = 8;
  const cp = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const pageRows = filtered.slice((cp - 1) * pageSize, cp * pageSize);

  return (
    <>
      <div className="list-summary">
        <div className="summary-item"><span>Total farmers</span><strong>{farmers.length}</strong></div>
        <div className="summary-item"><span>Verified</span><strong>{farmers.filter((f) => f.verification === "Verified").length}</strong></div>
        <div className="summary-item"><span>Pending</span><strong>{farmers.filter((f) => f.verification === "Pending verification").length}</strong></div>
        <div className="summary-item"><span>Not verified / Flagged</span><strong>{farmers.filter((f) => f.verification === "Not verified" || f.verification === "Suspended").length}</strong></div>
      </div>
      <div className="panel list-panel">
        <div className="list-toolbar">
          <div><h2>All farmers <span className="result-count">{filtered.length}</span></h2><p>Farmer records registered across Ushongo LGA wards.</p></div>
          <div className="toolbar-buttons">
            <select className="select-control" aria-label="Filter by ward" value={wardFilter} onChange={(e) => { setWardFilter(e.target.value); setPage(1); }}>
              <option>All wards</option>
              {wards.map((w) => <option key={w.code} value={w.name}>{w.name}</option>)}
            </select>
            <select className="select-control" aria-label="Filter by verification" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option>All statuses</option>
              <option>Verified</option>
              <option>Pending verification</option>
              <option>Partially verified</option>
              <option>Not verified</option>
              <option>Rejected</option>
              <option>Suspended</option>
            </select>
            {isAdmin && (
              <button className="button button-secondary compact" onClick={() => setImportOpen(true)}><Upload size={15} />Import CSV / Excel</button>
            )}
            <button className="button button-secondary compact" onClick={() => onExport("asms-farmers.csv", ["Farmer ID", "Name", "Ward", "Community", "Phone", "Source", "Farm Size (ha)", "Verification", "Joined"], filtered.map((f) => [f.id, f.name, f.ward ?? "", f.community, f.phone, f.registrationSource ?? "self-registration", String(f.farmSize ?? ""), f.verification, f.joined]))}><Download size={15} />Export CSV</button>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>FARMER</th><th>WARD &amp; COMMUNITY</th><th>PHONE &amp; SOURCE</th><th>VERIFICATION</th><th>DATE ADDED</th><th /></tr></thead>
            <tbody>
              {pageRows.map((f, i) => (
                <tr key={f.id}>
                  <td>
                    <div className="person-cell">
                      <div className={`person-avatar avatar-${i % 4}`}>{f.name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "FM"}</div>
                      <div>
                        <strong>{f.name}</strong>
                        <span>{f.id}{f.isTestRecord ? " · TEST" : ""}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <strong>{f.ward || "Lessel"} · {f.community}</strong>
                    <br />
                    <span className="muted-text">{f.farmSize ? `${f.farmSize} ha · ` : ""}{f.crops?.join(", ") ?? ""}</span>
                  </td>
                  <td>
                    <span>{f.phone}</span>
                    <br />
                    <small className="muted-text">{f.registrationSource || "self-registration"}</small>
                  </td>
                  <td><StatusPill value={f.verification} /></td>
                  <td>{f.joined}</td>
                  <td>
                    <div className="decision-actions">
                      <button type="button" className="action-chip" onClick={() => setSelectedFarmerId(f.id)}>Dossier</button>
                      <select className="row-select" value={f.verification} onChange={(e) => void onVerification(f.id, e.target.value as Farmer["verification"])}>
                        <option>Not verified</option>
                        <option>Pending verification</option>
                        <option>Partially verified</option>
                        <option>Verified</option>
                        <option>Rejected</option>
                        <option>Suspended</option>
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState query />}
        </div>
        <Pagination label="farmers" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage} />
      </div>

      <DuplicateQueuePanel isAdmin={isAdmin} onResolved={onRefresh} onToast={onToast} />

      {selectedFarmerId && (
        <FarmerDetailModal
          farmerId={selectedFarmerId}
          wards={wards}
          cooperatives={cooperatives}
          isAdmin={isAdmin}
          onClose={() => setSelectedFarmerId(null)}
          onUpdated={onRefresh}
          onToast={onToast}
        />
      )}

      {importOpen && (
        <FarmerImportModal
          onClose={() => setImportOpen(false)}
          onImported={onRefresh}
          onToast={onToast}
        />
      )}
    </>
  );
}

// ─── PROGRAMMES TABLE ─────────────────────────────────────────────────────────
function ProgrammesTable({ programmes: rows, search, isAdmin, onStatus, onDelete, onExport }: {
  programmes: Programme[];
  search: string;
  isAdmin: boolean;
  onStatus: (n: string, s: Programme["status"]) => Promise<void>;
  onDelete: (n: string) => Promise<void>;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All statuses");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const searched = rows.filter((p) => `${p.name} ${p.category} ${p.status}`.toLowerCase().includes(search));
  const filtered = searched.filter((p) => filter === "All statuses" || p.status === filter);
  const pageSize = 8;
  const cp = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const pageRows = filtered.slice((cp - 1) * pageSize, cp * pageSize);

  return (
    <>
      <div className="list-summary programme-summary"><div className="summary-item"><span>All programmes</span><strong>{rows.length}</strong></div><div className="summary-item"><span>Active</span><strong>{rows.filter((p) => ["Active", "Closing soon", "Published"].includes(p.status)).length}</strong></div><div className="summary-item"><span>Drafts</span><strong>{rows.filter((p) => p.status === "Draft").length}</strong></div><div className="summary-item"><span>Total applicants</span><strong>{rows.reduce((t, p) => t + p.applicants, 0).toLocaleString()}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>All programmes <span className="result-count">{filtered.length}</span></h2><p>Agricultural support initiatives managed by your LGA.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option>All statuses</option><option>Draft</option><option>Pending Authorization</option><option>Published</option><option>Active</option><option>Closing soon</option><option>Closed</option><option>Suspended</option><option>Completed</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-programmes.csv", ["Programme", "Category", "Period", "Applicants", "Status"], filtered.map((p) => [p.name, p.category, p.period, String(p.applicants), p.status]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>PROGRAMME</th><th>CATEGORY</th><th>PERIOD</th><th>APPLICANTS</th><th>STATUS</th>{isAdmin && <><th>CHANGE STATUS</th><th /></>}</tr></thead>
            <tbody>
              {pageRows.map((p, i) => (
                <tr key={p.name}>
                  <td><div className="programme-name-cell"><div className={`programme-row-icon icon-${i % 3}`}><Sprout size={17} /></div><div><strong>{p.name}</strong>{p.description && <small style={{ display: "block", color: "var(--muted)", fontSize: "11px" }}>{p.description}</small>}</div></div></td>
                  <td>{p.category}</td><td>{p.period}</td><td>{p.applicants.toLocaleString()}</td>
                  <td><StatusPill value={p.status} /></td>
                  {isAdmin && (
                    <>
                      <td><select className="row-select" value={p.status} onChange={(e) => void onStatus(p.name, e.target.value as Programme["status"])}><option>Draft</option><option>Pending Authorization</option><option>Published</option><option>Active</option><option>Closing soon</option><option>Closed</option><option>Suspended</option><option>Completed</option></select></td>
                      <td><button className="btn-delete-row" aria-label={`Delete ${p.name}`} title="Delete programme" onClick={() => setConfirmDelete(p.name)}>✕</button></td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState query />}
        </div>
        <Pagination label="programmes" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage} />
      </div>

      {confirmDelete && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmDelete(null); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="del-prog-title">
            <div className="modal-heading">
              <div><div className="modal-icon decision-reject"><X size={19} /></div><h2 id="del-prog-title">Delete programme</h2><p>Are you sure you want to delete <strong>{confirmDelete}</strong>? This cannot be undone.</p></div>
              <button className="icon-button" aria-label="Close" onClick={() => setConfirmDelete(null)}><X size={19} /></button>
            </div>
            <div className="modal-notice" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "#991b1b" }}><AlertTriangle size={15} /><span>Programmes with active applications cannot be deleted. Reject or withdraw all applications first, or set the programme status to Closed.</span></div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="button btn-danger" onClick={() => { void onDelete(confirmDelete); setConfirmDelete(null); }}>Delete programme</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

// ─── APPLICATIONS TABLE ───────────────────────────────────────────────────────
function ApplicationsTable({ applications: rows, isAdmin, onDecision, onToast }: {
  applications: Application[];
  isAdmin: boolean;
  onDecision: (ref: string, stage: Application["stage"], reason?: string) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [filter, setFilter] = useState("All applications");
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const visible = filter === "All applications" ? rows : rows.filter((a) => a.stage === filter);
  const cp = Math.min(page, Math.max(1, Math.ceil(visible.length / pageSize)));
  const pageRows = visible.slice((cp - 1) * pageSize, cp * pageSize);
  const pending = rows.filter((a) => ["Submitted", "Under Review", "Recommended", "Officer review", "Awaiting decision"].includes(a.stage)).length;

  const [modal, setModal] = useState<{ ref: string; action: "Recommended" | "Approved" | "Rejected" | "Returned for Correction" | null }>({ ref: "", action: null });
  const [reason, setReason] = useState("");
  const [deciding, setDeciding] = useState(false);
  const closeModal = () => { setModal({ ref: "", action: null }); setReason(""); };
  const confirmDecision = async () => {
    if (!modal.action) return;
    setDeciding(true);
    try { await onDecision(modal.ref, modal.action, reason || undefined); } finally { setDeciding(false); closeModal(); }
  };

  return (
    <>
      <div className="list-summary application-summary"><div className="summary-item"><span>Pending review</span><strong>{pending}</strong></div><div className="summary-item"><span>Approved</span><strong>{rows.filter((a) => a.stage === "Approved").length}</strong></div><div className="summary-item"><span>Rejected</span><strong>{rows.filter((a) => a.stage === "Rejected").length}</strong></div><div className="summary-item"><span>Total</span><strong>{rows.length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Applications <span className="result-count">{visible.length}</span></h2><p>Review farmer applications and record officer recommendations or LGA approvals.</p></div><select className="select-control" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option>All applications</option><option>Submitted</option><option>Under Review</option><option>Recommended</option><option>Approved</option><option>Waitlisted</option><option>Returned for Correction</option><option>Rejected</option><option>Withdrawn</option></select></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>REFERENCE</th><th>APPLICANT</th><th>PROGRAMME</th><th>SUBMITTED</th><th>STATUS</th><th>ACTION</th></tr></thead>
            <tbody>
              {pageRows.map((a, i) => (
                <tr key={a.reference}>
                  <td className="ref-cell">{a.reference}</td>
                  <td><div className="person-cell"><div className={`person-avatar avatar-${i % 4}`}>{a.farmer.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "FM"}</div><div><strong>{a.farmer}</strong><span>{a.farmerId ?? ""}</span></div></div></td>
                  <td>{a.programme}{a.reviewNote && <><br /><small className="muted-text">{a.reviewNote}</small></>}</td>
                  <td>{a.submitted}</td>
                  <td><StatusPill value={a.stage} /></td>
                  <td>
                    {a.stage === "Submitted" && <button className="approve-button" onClick={() => void onDecision(a.reference, "Under Review")}>Begin review</button>}
                    {(a.stage === "Under Review" || a.stage === "Officer review") && (
                      <div className="decision-actions">
                        <button className="waitlist-button" onClick={() => setModal({ ref: a.reference, action: "Recommended" })}>Recommend</button>
                        {isAdmin && (
                          <>
                            <button className="approve-button" onClick={() => setModal({ ref: a.reference, action: "Approved" })}>Approve</button>
                            <button className="decline-button" onClick={() => setModal({ ref: a.reference, action: "Rejected" })}>Reject</button>
                          </>
                        )}
                        <button className="decline-button" onClick={() => setModal({ ref: a.reference, action: "Returned for Correction" })}>Return</button>
                      </div>
                    )}
                    {(a.stage === "Recommended" || a.stage === "Awaiting decision") && (
                      isAdmin ? (
                        <div className="decision-actions">
                          <button className="approve-button" onClick={() => setModal({ ref: a.reference, action: "Approved" })}>Approve</button>
                          <button className="decline-button" onClick={() => setModal({ ref: a.reference, action: "Rejected" })}>Reject</button>
                          <button className="waitlist-button" onClick={() => setModal({ ref: a.reference, action: "Returned for Correction" })}>Return</button>
                        </div>
                      ) : (
                        <span className="muted-text">Awaiting LGA admin</span>
                      )
                    )}
                    {(a.stage === "Returned for Correction" || a.stage === "Returned") && <button className="approve-button" onClick={() => void onDecision(a.reference, "Under Review")}>Reopen</button>}
                    {["Approved", "Rejected", "Waitlisted", "Withdrawn"].includes(a.stage) && <button className="row-arrow" onClick={() => onToast(`${a.reference}: ${a.stage} · ${a.farmer}${a.decisionReason ? ` (${a.decisionReason})` : ""}`)}><ArrowRight size={16} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && <EmptyState query />}
        </div>
        <Pagination label="applications" total={visible.length} page={cp} pageSize={pageSize} onPageChange={setPage} />
      </div>

      {modal.action && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="decision-title">
            <div className="modal-heading">
              <div>
                <div className={`modal-icon ${modal.action === "Approved" ? "decision-approve" : modal.action === "Rejected" ? "decision-reject" : "decision-return"}`}>
                  {modal.action === "Approved" ? <ShieldCheck size={19} /> : modal.action === "Rejected" ? <X size={19} /> : <ArrowRight size={19} />}
                </div>
                <h2 id="decision-title">
                  {modal.action === "Approved" ? "Approve application" : modal.action === "Rejected" ? "Reject application" : modal.action === "Recommended" ? "Recommend application" : "Return for correction"}
                </h2>
                <p>Application <strong>{modal.ref}</strong> — this update will notify the farmer immediately.</p>
              </div>
              <button className="icon-button" aria-label="Close" onClick={closeModal}><X size={19} /></button>
            </div>
            <label style={{ display: "block", marginBottom: "16px" }}>
              {modal.action === "Approved" ? "Approval note (optional)" : modal.action === "Rejected" ? "Reason for rejection" : modal.action === "Recommended" ? "Officer recommendation note" : "Correction required"}
              <textarea
                style={{ display: "block", width: "100%", marginTop: "6px", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: "7px", fontSize: "13px", lineHeight: "1.5", resize: "vertical", minHeight: "72px", boxSizing: "border-box" }}
                placeholder={modal.action === "Approved" ? "e.g. All eligibility criteria met." : modal.action === "Rejected" ? "e.g. Farm size does not meet minimum requirement." : "e.g. Verified community and farm details."}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div className="modal-notice"><ShieldCheck size={15} /><span>The farmer will receive a notification with this update{reason ? " and your note." : "."}</span></div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={closeModal}>Cancel</button>
              <button
                className={`button ${modal.action === "Approved" ? "button-primary" : modal.action === "Rejected" ? "btn-danger" : "button-secondary"}`}
                onClick={() => void confirmDecision()}
                disabled={deciding}
              >
                {deciding ? "Saving..." : modal.action === "Approved" ? "Confirm approval" : modal.action === "Rejected" ? "Confirm rejection" : modal.action === "Recommended" ? "Submit recommendation" : "Confirm — return for correction"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

// ─── BENEFICIARIES ────────────────────────────────────────────────────────────
function BeneficiariesPage({ beneficiaries, query, onDistribution, onExport }: {
  beneficiaries: Beneficiary[];
  query: string;
  onDistribution: (id: string, d: Beneficiary["distribution"]) => Promise<void>;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All");
  const searched = beneficiaries.filter((b) => `${b.farmer} ${b.farmerId} ${b.programme}`.toLowerCase().includes(query));
  const filtered = searched.filter((b) => filter === "All" || b.distribution === filter);
  const pageSize = 8;
  const cp = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const pageRows = filtered.slice((cp - 1) * pageSize, cp * pageSize);

  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Approved</span><strong>{beneficiaries.length}</strong></div><div className="summary-item"><span>Received</span><strong>{beneficiaries.filter((b) => b.distribution === "Received").length}</strong></div><div className="summary-item"><span>Awaiting</span><strong>{beneficiaries.filter((b) => b.distribution === "Awaiting distribution").length}</strong></div><div className="summary-item"><span>Disputed</span><strong>{beneficiaries.filter((b) => b.distribution === "Disputed").length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Beneficiary records <span className="result-count">{filtered.length}</span></h2><p>Farmers approved to receive support.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option>All</option><option>Awaiting distribution</option><option>Scheduled</option><option>Received</option><option>Disputed</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-beneficiaries.csv", ["ID", "Farmer", "Farmer ID", "Programme", "Approved", "Entitlement", "Distribution"], filtered.map((b) => [b.id, b.farmer, b.farmerId, b.programme, b.approved, b.entitlement, b.distribution]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>BENEFICIARY</th><th>PROGRAMME</th><th>APPROVED</th><th>ENTITLEMENT</th><th>DISTRIBUTION</th><th /></tr></thead>
            <tbody>
              {pageRows.map((b, i) => (
                <tr key={b.id}>
                  <td><div className="person-cell"><div className={`person-avatar avatar-${i % 4}`}>{b.farmer.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "FM"}</div><div><strong>{b.farmer}</strong><span>{b.farmerId}</span></div></div></td>
                  <td>{b.programme}</td><td>{b.approved}</td>
                  <td>{b.entitlement}{b.farmerConfirmed && <><br /><small className="muted-text">Confirmed by farmer</small></>}{b.farmerNote && <><br /><small className="muted-text">Note: {b.farmerNote}</small></>}{b.anchorHash && <><br /><code className="action-code" title={b.anchorHash}>ETH {b.anchorHash.slice(0, 10)}…</code></>}</td>
                  <td><StatusPill value={b.distribution} /></td>
                  <td><select className="row-select" value={b.distribution} onChange={(e) => void onDistribution(b.id, e.target.value as Beneficiary["distribution"])}><option>Awaiting distribution</option><option>Scheduled</option><option>Received</option><option>Disputed</option></select></td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState query />}
        </div>
        <Pagination label="beneficiaries" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </>
  );
}

// ─── DISTRIBUTION ─────────────────────────────────────────────────────────────
function DistributionPage({ batches, query, onStatus, onExport }: {
  batches: DistributionBatch[];
  query: string;
  onStatus: (id: string, s: DistributionBatch["status"]) => Promise<void>;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All");
  const searched = batches.filter((b) => `${b.name} ${b.programme} ${b.location}`.toLowerCase().includes(query));
  const filtered = searched.filter((b) => filter === "All" || b.status === filter);
  const pageSize = 8;
  const cp = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const pageRows = filtered.slice((cp - 1) * pageSize, cp * pageSize);

  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Batches</span><strong>{batches.length}</strong></div><div className="summary-item"><span>Beneficiaries</span><strong>{batches.reduce((t, b) => t + b.beneficiaries, 0)}</strong></div><div className="summary-item"><span>Completed</span><strong>{batches.filter((b) => b.status === "Completed").length}</strong></div><div className="summary-item"><span>In progress</span><strong>{batches.filter((b) => b.status === "In progress").length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Distribution activity <span className="result-count">{filtered.length}</span></h2><p>Recorded support delivery across communities.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option>All</option><option>Planned</option><option>In progress</option><option>Completed</option><option>Cancelled</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-distribution.csv", ["ID", "Batch", "Programme", "Location", "Beneficiaries", "Status", "Evidence Hash"], filtered.map((b) => [b.id, b.name, b.programme, b.location, String(b.beneficiaries), b.status, b.evidenceHash ?? ""]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>BATCH</th><th>PROGRAMME</th><th>LOCATION</th><th>BENEFICIARIES</th><th>STATUS</th><th /></tr></thead>
            <tbody>
              {pageRows.map((b) => (
                <tr key={b.id}>
                  <td><div className="person-cell"><div className="distribution-row-icon"><Tractor size={17} /></div><div><strong>{b.name}</strong><span>{b.id}{b.officer ? ` · ${b.officer}` : ""}{b.evidenceHash ? ` · #${b.evidenceHash.slice(0, 8)}` : ""}</span></div></div></td>
                  <td>{b.programme}</td><td>{b.location}</td><td>{b.beneficiaries} farmers</td><td><StatusPill value={b.status} /></td>
                  <td><select className="row-select" value={b.status} onChange={(e) => void onStatus(b.id, e.target.value as DistributionBatch["status"])}><option>Planned</option><option>In progress</option><option>Completed</option><option>Cancelled</option></select></td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState query />}
        </div>
        <Pagination label="batches" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </>
  );
}

// ─── BUDGETS ─────────────────────────────────────────────────────────────────
function BudgetsPage({ budgets, query, isAdmin, onUpdate, onExport }: {
  budgets: Budget[];
  query: string;
  isAdmin: boolean;
  onUpdate: (id: string, payload: Partial<Pick<Budget, "proposedAllocation" | "approvedAllocation" | "committed" | "disbursed" | "status">>) => Promise<void>;
  onExport: typeof downloadCsv;
}) {
  const rows = budgets.filter((b) => `${b.programme} ${b.status}`.toLowerCase().includes(query));
  const fmt = (n: number) => `₦${n.toLocaleString()}`;
  const [editing, setEditing] = useState<Budget | null>(null);
  const [approvedAllocation, setApprovedAllocation] = useState("");
  const [committed, setCommitted] = useState("");
  const [disbursed, setDisbursed] = useState("");
  const [status, setStatus] = useState<Budget["status"]>("Draft");
  const [saving, setSaving] = useState(false);

  const openEdit = (b: Budget) => {
    setEditing(b);
    setApprovedAllocation(String(b.approvedAllocation));
    setCommitted(String(b.committed));
    setDisbursed(String(b.disbursed));
    setStatus(b.status);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await onUpdate(editing.id, {
        approvedAllocation: Number(approvedAllocation),
        committed: Number(committed),
        disbursed: Number(disbursed),
        status,
      });
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total authorized</span><strong>{fmt(budgets.reduce((s, b) => s + b.authorizedAmount, 0))}</strong></div><div className="summary-item"><span>Approved allocation</span><strong>{fmt(budgets.reduce((s, b) => s + b.approvedAllocation, 0))}</strong></div><div className="summary-item"><span>Disbursed</span><strong>{fmt(budgets.reduce((s, b) => s + b.disbursed, 0))}</strong></div><div className="summary-item"><span>Remaining</span><strong>{fmt(budgets.reduce((s, b) => s + b.remaining, 0))}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Programme budgets <span className="result-count">{rows.length}</span></h2><p>Authorized budgets, allocations and disbursement tracking.</p></div><button className="button button-secondary compact" onClick={() => onExport("asms-budgets.csv", ["Programme", "Authorized", "Approved Alloc.", "Committed", "Disbursed", "Remaining", "Status"], rows.map((b) => [b.programme, String(b.authorizedAmount), String(b.approvedAllocation), String(b.committed), String(b.disbursed), String(b.remaining), b.status]))}><Download size={15} />Export CSV</button></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>PROGRAMME</th><th>AUTHORIZED</th><th>APPROVED ALLOC.</th><th>COMMITTED</th><th>DISBURSED</th><th>REMAINING</th><th>STATUS</th>{isAdmin && <th />}</tr></thead>
            <tbody>
              {rows.map((b) => {
                const base = b.approvedAllocation > 0 ? b.approvedAllocation : b.authorizedAmount;
                const u = base > 0 ? Math.min(100, Math.round(b.disbursed / base * 100)) : 0;
                return (
                  <tr key={b.id}>
                    <td><strong>{b.programme}</strong><br /><span className="muted-text">{b.id} · {b.createdAt}</span></td>
                    <td>{fmt(b.authorizedAmount)}</td><td>{fmt(b.approvedAllocation)}</td><td>{fmt(b.committed)}</td>
                    <td><span>{fmt(b.disbursed)}</span><div className="mini-progress"><div className="mini-progress-fill" style={{ width: `${u}%` }} /></div><small>{u}% utilized</small></td>
                    <td>{fmt(b.remaining)}</td><td><StatusPill value={b.status} /></td>
                    {isAdmin && <td><button className="approve-button" onClick={() => openEdit(b)}>Update</button></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState query={query.length > 0} />}
        </div>
      </div>

      {editing && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-budget-title">
            <div className="modal-heading"><div><div className="modal-icon"><DollarSign size={19} /></div><h2 id="edit-budget-title">Update budget {editing.id}</h2><p>{editing.programme} · Authorized: {fmt(editing.authorizedAmount)}</p></div><button className="icon-button" aria-label="Close" onClick={() => setEditing(null)}><X size={19} /></button></div>
            <form onSubmit={(e) => void saveEdit(e)}>
              <label>Approved allocation (₦)<input type="number" min="0" max={editing.authorizedAmount} value={approvedAllocation} onChange={(e) => setApprovedAllocation(e.target.value)} required /></label>
              <label>Committed (₦)<input type="number" min="0" max={editing.authorizedAmount} value={committed} onChange={(e) => setCommitted(e.target.value)} required /></label>
              <label>Disbursed (₦)<input type="number" min="0" max={editing.authorizedAmount} value={disbursed} onChange={(e) => setDisbursed(e.target.value)} required /></label>
              <label>Status<select value={status} onChange={(e) => setStatus(e.target.value as Budget["status"])}><option>Draft</option><option>Proposed</option><option>Approved</option><option>Active</option><option>Closed</option></select></label>
              <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? "Saving..." : "Save changes"}</button></div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}

// ─── COMPLAINTS ───────────────────────────────────────────────────────────────
function ComplaintsPage({ complaints, query, onUpdate, onExport }: {
  complaints: Complaint[];
  query: string;
  onUpdate: (id: string, payload: Partial<Pick<Complaint, "status" | "assignedTo" | "resolution">>) => Promise<void>;
  onExport: typeof downloadCsv;
}) {
  const [filter, setFilter] = useState("All");
  const rows = complaints.filter((c) => filter === "All" || c.status === filter).filter((c) => `${c.complainant} ${c.subject} ${c.category} ${c.reference}`.toLowerCase().includes(query));
  const [managing, setManaging] = useState<Complaint | null>(null);
  const [assignedTo, setAssignedTo] = useState("");
  const [resolution, setResolution] = useState("");
  const [nextStatus, setNextStatus] = useState<Complaint["status"]>("Under Investigation");
  const [saving, setSaving] = useState(false);

  const openManage = (c: Complaint) => {
    setManaging(c);
    setAssignedTo(c.assignedTo ?? "");
    setResolution(c.resolution ?? "");
    setNextStatus(c.status);
  };

  const saveManage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managing) return;
    setSaving(true);
    try {
      await onUpdate(managing.id, { status: nextStatus, assignedTo, resolution });
      setManaging(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total</span><strong>{complaints.length}</strong></div><div className="summary-item"><span>Open</span><strong>{complaints.filter((c) => c.status === "Open").length}</strong></div><div className="summary-item"><span>Escalated</span><strong>{complaints.filter((c) => c.status === "Escalated").length}</strong></div><div className="summary-item"><span>Resolved</span><strong>{complaints.filter((c) => c.status === "Resolved" || c.status === "Closed").length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Complaints &amp; reports <span className="result-count">{rows.length}</span></h2><p>Complaints, fraud reports and investigation records.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={(e) => setFilter(e.target.value)}><option>All</option><option>Open</option><option>Assigned</option><option>Under Investigation</option><option>Escalated</option><option>Resolved</option><option>Closed</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-complaints.csv", ["Reference", "Complainant", "Subject", "Category", "Priority", "Status", "Submitted"], rows.map((c) => [c.reference, c.complainant, c.subject, c.category, c.priority, c.status, c.submitted]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>REFERENCE</th><th>COMPLAINANT</th><th>SUBJECT</th><th>CATEGORY</th><th>PRIORITY</th><th>STATUS</th><th /></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="ref-cell">{c.reference}<br /><small>{c.submitted}</small></td>
                  <td><strong>{c.complainant}</strong></td>
                  <td>{c.subject}{c.description && <><br /><small className="muted-text">{c.description}</small></>}{c.assignedTo && <><br /><small>Assigned: {c.assignedTo}</small></>}</td>
                  <td>{c.category}</td>
                  <td><span className={`priority-badge priority-${c.priority.toLowerCase()}`}>{c.priority}</span></td>
                  <td><StatusPill value={c.status} /></td>
                  <td>
                    <div className="decision-actions">
                      <select className="row-select" value={c.status} onChange={(e) => void onUpdate(c.id, { status: e.target.value as Complaint["status"] })}><option>Open</option><option>Assigned</option><option>Under Investigation</option><option>Resolved</option><option>Escalated</option><option>Closed</option></select>
                      <button className="approve-button" onClick={() => openManage(c)}>Notes</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState query={query.length > 0 || filter !== "All"} />}
        </div>
      </div>
      <div className="inline-info"><AlertTriangle size={17} /><span>Escalated complaints involving LGA administrators or serious misconduct are referred to state-level investigators.</span></div>

      {managing && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setManaging(null); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="manage-cmp-title">
            <div className="modal-heading"><div><div className="modal-icon"><MessageSquareWarning size={19} /></div><h2 id="manage-cmp-title">Manage {managing.reference}</h2><p>{managing.subject}</p></div><button className="icon-button" aria-label="Close" onClick={() => setManaging(null)}><X size={19} /></button></div>
            <form onSubmit={(e) => void saveManage(e)}>
              <label>Status<select value={nextStatus} onChange={(e) => setNextStatus(e.target.value as Complaint["status"])}><option>Open</option><option>Assigned</option><option>Under Investigation</option><option>Resolved</option><option>Escalated</option><option>Closed</option></select></label>
              <label>Assigned investigator / officer<input value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} placeholder="officer@ushongo.gov.ng" /></label>
              <label>Resolution or investigation notes<textarea style={{ border: "1px solid #e1e7e1", borderRadius: 7, padding: 10, minHeight: 75, fontSize: 12 }} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Record findings or resolution sent to complainant..." /></label>
              <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setManaging(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? "Saving..." : "Save update"}</button></div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}

// ─── NOTIFICATIONS ────────────────────────────────────────────────────────────
function NotificationsPage({ notifications, onRead, onReadAll }: {
  notifications: Notification[];
  onRead: (id: string) => Promise<void>;
  onReadAll: () => Promise<void>;
}) {
  const unread = notifications.filter((n) => !n.read);
  const read = notifications.filter((n) => n.read);
  const icon = (type: Notification["type"]) => {
    if (type === "success") return <span className="notif-icon notif-success"><ShieldCheck size={16} /></span>;
    if (type === "warning") return <span className="notif-icon notif-warning"><AlertTriangle size={16} /></span>;
    if (type === "action") return <span className="notif-icon notif-action"><ClipboardCheck size={16} /></span>;
    return <span className="notif-icon notif-info"><Bell size={16} /></span>;
  };
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Unread</span><strong>{unread.length}</strong></div><div className="summary-item"><span>Total</span><strong>{notifications.length}</strong></div></div>
      {unread.length > 0 && (
        <div className="panel list-panel" style={{ marginBottom: "1rem" }}>
          <div className="list-toolbar">
            <div><h2>Unread <span className="result-count">{unread.length}</span></h2></div>
            <button className="button button-secondary compact" onClick={() => void onReadAll()}>Mark all read</button>
          </div>
          <div className="notif-list">
            {unread.map((n) => (
              <div key={n.id} className="notif-item notif-unread">
                {icon(n.type)}
                <div className="notif-body"><strong>{n.title}</strong><span>{n.message}</span><small>{n.createdAt}</small></div>
                <button className="button button-secondary compact" onClick={() => void onRead(n.id)}>Mark read</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Notifications</h2><p>System alerts and farmer activity updates.</p></div></div>
        <div className="notif-list">
          {read.map((n) => <div key={n.id} className="notif-item">{icon(n.type)}<div className="notif-body"><strong>{n.title}</strong><span>{n.message}</span><small>{n.createdAt}</small></div></div>)}
          {notifications.length === 0 && <EmptyState query={false} />}
        </div>
      </div>
    </>
  );
}

// ─── AUDIT LOG ────────────────────────────────────────────────────────────────
function AuditLogPage({ entries, query, onExport }: { entries: AuditEntry[]; query: string; onExport: typeof downloadCsv }) {
  const [page, setPage] = useState(1);
  const rows = entries.filter((e) => `${e.actor} ${e.action} ${e.resource} ${e.detail ?? ""}`.toLowerCase().includes(query));
  const pageSize = 10;
  const cp = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = rows.slice((cp - 1) * pageSize, cp * pageSize);

  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total entries</span><strong>{entries.length}</strong></div><div className="summary-item"><span>Sensitive actions</span><strong>{entries.filter((e) => ["APPROVE_APPLICATION", "REJECT_APPLICATION", "UPDATE_VERIFICATION", "CREATE_STAFF", "SETUP_INITIAL_ADMIN"].includes(e.action)).length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Audit log <span className="result-count">{rows.length}</span></h2><p>Traceable record of sensitive actions.</p></div><button className="button button-secondary compact" onClick={() => onExport("asms-audit-log.csv", ["Timestamp", "Actor", "Role", "Action", "Resource", "Resource ID", "Detail"], rows.map((e) => [e.timestamp, e.actor, e.actorRole, e.action, e.resource, e.resourceId ?? "", e.detail ?? ""]))}><Download size={15} />Export CSV</button></div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>TIMESTAMP</th><th>ACTOR</th><th>ACTION</th><th>RESOURCE</th><th>DETAIL</th></tr></thead>
            <tbody>
              {pageRows.map((e) => (
                <tr key={e.id}>
                  <td className="ref-cell">{e.timestamp}</td>
                  <td><strong>{e.actor}</strong><br /><small>{e.actorRole}</small></td>
                  <td><code className="action-code">{e.action}</code></td>
                  <td>{e.resource}{e.resourceId && <><br /><small>{e.resourceId}</small></>}</td>
                  <td>{e.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState query={query.length > 0} />}
        </div>
        <Pagination label="entries" total={rows.length} page={cp} pageSize={pageSize} onPageChange={setPage} />
      </div>
      <div className="inline-info"><ShieldCheck size={17} /><span>The audit log is append-only. Entries cannot be deleted or modified.</span></div>
    </>
  );
}

// ─── REPORTS ──────────────────────────────────────────────────────────────────
function ReportsPage({ farmers, applications, beneficiaries, batches, onExport }: {
  farmers: Farmer[];
  applications: Application[];
  beneficiaries: Beneficiary[];
  batches: DistributionBatch[];
  onExport: typeof downloadCsv;
}) {
  const approvalRate = applications.length ? Math.round(applications.filter((a) => a.stage === "Approved").length / applications.length * 100) : 0;
  const receiptRate = beneficiaries.length ? Math.round(beneficiaries.filter((b) => b.distribution === "Received").length / beneficiaries.length * 100) : 0;
  const exportSummary = () => onExport("asms-summary.csv", ["Metric", "Value"], [["Farmers", String(farmers.length)], ["Verified", String(farmers.filter((f) => f.verification === "Verified").length)], ["Applications", String(applications.length)], ["Approved", String(applications.filter((a) => a.stage === "Approved").length)], ["Beneficiaries", String(beneficiaries.length)], ["Received", String(beneficiaries.filter((b) => b.distribution === "Received").length)], ["Batches", String(batches.length)]]);

  return (
    <>
      <div className="report-welcome"><div className="report-welcome-icon"><FileText size={22} /></div><div><h2>Ushongo LGA — programme summary</h2><p>Live figures from the ASMS database.</p></div><button className="button button-secondary compact" onClick={exportSummary}><Download size={15} />Export report</button></div>
      <div className="report-grid">
        <div className="panel report-card"><span className="report-label">FARMERS REGISTERED</span><strong>{farmers.length}</strong><span className="report-trend positive">{farmers.filter((f) => f.verification === "Verified").length} verified</span></div>
        <div className="panel report-card"><span className="report-label">APPLICATION APPROVAL RATE</span><strong>{approvalRate}%</strong><span className="report-trend positive">{applications.filter((a) => a.stage === "Approved").length} of {applications.length}</span></div>
        <div className="panel report-card"><span className="report-label">BENEFICIARY RECEIPT RATE</span><strong>{receiptRate}%</strong><span className="report-trend positive">{beneficiaries.filter((b) => b.distribution === "Received").length} received</span></div>
      </div>
      <div className="panel report-activity">
        <div className="panel-header"><div><h2>Report library</h2><p>Downloadable CSV exports.</p></div></div>
        <div className="report-row"><div className="report-file-icon"><FileText size={18} /></div><div><strong>Programme summary</strong><span>All key metrics</span></div><button className="button button-secondary compact" onClick={exportSummary}><Download size={15} />Download CSV</button></div>
        <div className="report-row"><div className="report-file-icon"><Users size={18} /></div><div><strong>Farmer registration report</strong><span>{farmers.length} records</span></div><button className="button button-secondary compact" onClick={() => onExport("asms-farmers.csv", ["Farmer ID", "Name", "Community", "Phone", "Verification", "Joined"], farmers.map((f) => [f.id, f.name, f.community, f.phone, f.verification, f.joined]))}><Download size={15} />Download CSV</button></div>
        <div className="report-row"><div className="report-file-icon"><ClipboardCheck size={18} /></div><div><strong>Applications report</strong><span>{applications.length} records</span></div><button className="button button-secondary compact" onClick={() => onExport("asms-applications.csv", ["Reference", "Farmer", "Programme", "Submitted", "Status"], applications.map((a) => [a.reference, a.farmer, a.programme, a.submitted, a.stage]))}><Download size={15} />Download CSV</button></div>
      </div>
    </>
  );
}

// ─── UPLOADS & FARMER NOTICES ─────────────────────────────────────────────────
function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function downloadProtectedUpload(id: string, fallbackName: string, onToast: (msg: string) => void) {
  try {
    const response = await fetch(`/api/uploads/${encodeURIComponent(id)}/download`, { credentials: "same-origin" });
    if (!response.ok) {
      const body = await response.json().catch(() => ({ error: "File download failed." }));
      throw new Error(body.error || "File download failed.");
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fallbackName || `${id}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    onToast(err instanceof Error ? err.message : "Could not download file.");
  }
}

function UploadsPage({ uploads, query, isAdmin, onToggle, onDelete, onToast }: {
  uploads: UploadItem[];
  query: string;
  isAdmin: boolean;
  onToggle: (id: string, visible: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [catFilter, setCatFilter] = useState("All");
  const rows = uploads
    .filter((u) => catFilter === "All" || u.category === catFilter)
    .filter((u) => `${u.title} ${u.category} ${u.programme ?? ""} ${u.fileName ?? ""} ${u.description ?? ""}`.toLowerCase().includes(query));

  return (
    <>
      <div className="list-summary">
        <div className="summary-item"><span>Total uploads</span><strong>{uploads.length}</strong></div>
        <div className="summary-item"><span>Farmer visible</span><strong>{uploads.filter((u) => u.visibleToFarmers).length}</strong></div>
        <div className="summary-item"><span>With attachments</span><strong>{uploads.filter((u) => Boolean(u.fileName)).length}</strong></div>
        <div className="summary-item"><span>Staff archive</span><strong>{uploads.filter((u) => !u.visibleToFarmers).length}</strong></div>
      </div>
      <div className="panel list-panel">
        <div className="list-toolbar">
          <div>
            <h2>Uploaded circulars &amp; files <span className="result-count">{rows.length}</span></h2>
            <p>Anything published as visible appears immediately on the Farmer Portal.</p>
          </div>
          <div className="toolbar-buttons">
            <select className="select-control" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option>All</option>
              <option>Announcement</option>
              <option>Programme guide</option>
              <option>Distribution schedule</option>
              <option>Eligibility circular</option>
              <option>Form / Template</option>
              <option>Other</option>
            </select>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr><th>DOCUMENT / NOTICE</th><th>CATEGORY</th><th>ATTACHMENT</th><th>FARMER VISIBILITY</th><th>PUBLISHED</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="person-cell">
                      <div className="programme-row-icon"><FileUp size={16} /></div>
                      <div>
                        <strong>{u.title}</strong>
                        <span>{u.id}{u.programme ? ` · ${u.programme}` : ""}</span>
                        {u.description && <small className="muted-text" style={{ display: "block", whiteSpace: "normal", maxWidth: 320 }}>{u.description}</small>}
                      </div>
                    </div>
                  </td>
                  <td>{u.category}</td>
                  <td>
                    {u.fileName ? (
                      <div>
                        <strong>{u.fileName}</strong>
                        <br />
                        <small className="muted-text">{formatBytes(u.sizeBytes)}{u.sha256Hash ? ` · #${u.sha256Hash.slice(0, 8)}` : ""}</small>
                      </div>
                    ) : (
                      <span className="muted-text">Notice only</span>
                    )}
                  </td>
                  <td><StatusPill value={u.visibleToFarmers ? "Published" : "Staff only"} /></td>
                  <td>
                    <span>{u.createdAt}</span>
                    <br />
                    <small className="muted-text">{u.uploadedBy}</small>
                  </td>
                  <td>
                    <div className="decision-actions">
                      {u.fileName && (
                        <button className="button button-secondary compact" onClick={() => void downloadProtectedUpload(u.id, u.fileName!, onToast)}>
                          <Download size={14} /> File
                        </button>
                      )}
                      <button
                        className="approve-button"
                        title={u.visibleToFarmers ? "Hide from farmers" : "Publish to farmers"}
                        onClick={() => void onToggle(u.id, !u.visibleToFarmers)}
                      >
                        {u.visibleToFarmers ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Publish</>}
                      </button>
                      {isAdmin && (
                        <button className="btn-delete-row" aria-label={`Remove ${u.title}`} title="Delete upload" onClick={() => void onDelete(u.id)}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState query={query.length > 0 || catFilter !== "All"} />}
        </div>
      </div>
      <div className="inline-info"><ShieldCheck size={17} /><span>Uploaded files are SHA-256 fingerprinted and stored securely. Farmers only see items marked Published.</span></div>
    </>
  );
}

// ─── ETHEREUM BLOCKCHAIN REGISTRY ─────────────────────────────────────────────
function BlockchainPage({ overview, data, query, isAdmin, onAnchor, onVerify }: {
  overview: BlockchainOverview | null;
  data: AppData;
  query: string;
  isAdmin: boolean;
  onAnchor: (referenceType: BlockchainAnchor["referenceType"], referenceId: string) => Promise<void>;
  onVerify: (referenceType: BlockchainAnchor["referenceType"], referenceId: string) => Promise<void>;
}) {
  const [refType, setRefType] = useState<BlockchainAnchor["referenceType"]>("Programme");
  const [refId, setRefId] = useState("");
  const [busy, setBusy] = useState(false);

  const candidates = useMemo(() => {
    if (refType === "Programme") return data.programmes.map((p) => ({ id: p.name, label: `${p.name} (${p.status})` }));
    if (refType === "Allocation") return data.budgets.map((b) => ({ id: b.id, label: `${b.id} · ${b.programme} (${b.status})` }));
    if (refType === "Beneficiary") return data.beneficiaries.map((b) => ({ id: b.id, label: `${b.id} · ${b.programme} (${b.approved})` }));
    return data.batches.map((b) => ({ id: b.id, label: `${b.id} · ${b.name} (${b.status})` }));
  }, [refType, data.programmes, data.budgets, data.beneficiaries, data.batches]);

  const selectedId = refId && candidates.some((c) => c.id === refId) ? refId : (candidates[0]?.id ?? "");
  const anchors = (overview?.anchors ?? []).filter((a) =>
    `${a.referenceType} ${a.referenceId} ${a.programme ?? ""} ${a.payloadHash} ${a.status}`.toLowerCase().includes(query),
  );
  const checks = overview?.checks ?? [];

  const handleAnchor = async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      await onAnchor(refType, selectedId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="list-summary">
        <div className="summary-item">
          <span>Smart contract</span>
          <strong>{overview?.contract.name ?? "ASMSRegistry"}</strong>
          <small>Solidity v{overview?.contract.solidityVersion ?? "0.8.24"}</small>
        </div>
        <div className="summary-item">
          <span>Target EVM network</span>
          <strong>{overview?.network.name ?? "Local EVM Ledger"}</strong>
          <small>Chain ID {overview?.network.chainId ?? 31337} · {overview?.network.liveRpcConfigured ? "Live RPC active" : "Offline-resilient ledger"}</small>
        </div>
        <div className="summary-item">
          <span>Anchored records</span>
          <strong>{overview?.anchors.length ?? 0}</strong>
          <small>Zero-PII Keccak-256 digests</small>
        </div>
        <div className="summary-item">
          <span>Bytecode fingerprint</span>
          <strong className="mono-value">{overview ? `${overview.contract.bytecodeHash.slice(0, 10)}…` : "—"}</strong>
          <small>{overview ? `${overview.contract.bytecodeSize.toLocaleString()} bytes` : "Compiled"}</small>
        </div>
      </div>

      {isAdmin && (
        <div className="panel list-panel" style={{ marginBottom: 16 }}>
          <div className="list-toolbar">
            <div>
              <h2>Anchor record to ASMSRegistry.sol</h2>
              <p>Commit canonical zero-PII Keccak-256 evidence hashes for programmes, budgets, approvals, or batches.</p>
            </div>
          </div>
          <div className="anchor-controls">
            <select
              className="select-control"
              aria-label="Record type"
              value={refType}
              onChange={(e) => { setRefType(e.target.value as BlockchainAnchor["referenceType"]); setRefId(""); }}
            >
              <option value="Programme">Programme</option>
              <option value="Allocation">Allocation / Budget</option>
              <option value="Beneficiary">Beneficiary Approval</option>
              <option value="DistributionBatch">Distribution Batch</option>
            </select>
            <select
              className="select-control"
              aria-label="Target record"
              value={selectedId}
              onChange={(e) => setRefId(e.target.value)}
            >
              {candidates.length === 0 ? <option value="">No records available</option> : candidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <button className="button button-primary" disabled={!selectedId || busy} onClick={() => void handleAnchor()}>
              <Link2 size={15} /> {busy ? "Anchoring..." : "Anchor record"}
            </button>
          </div>
        </div>
      )}

      <div className="panel list-panel" style={{ marginBottom: 16 }}>
        <div className="list-toolbar">
          <div>
            <h2>Ethereum anchor ledger <span className="result-count">{anchors.length}</span></h2>
            <p>Each entry stores encoded EVM calldata, Keccak-256 digest, and transaction status.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr><th>RECORD</th><th>VERSION</th><th>KECCAK-256 DIGEST</th><th>NETWORK / TX</th><th>STATUS</th><th /></tr>
            </thead>
            <tbody>
              {anchors.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.referenceType}</strong> · <code className="action-code">{a.referenceId}</code>
                    {a.programme && <><br /><small className="muted-text">{a.programme}</small></>}
                  </td>
                  <td>v{a.version}</td>
                  <td>
                    <code className="action-code" title={a.payloadHash}>{a.payloadHash.slice(0, 14)}…{a.payloadHash.slice(-6)}</code>
                    <br />
                    <small className="muted-text">Ref: {a.refHash.slice(0, 10)}…</small>
                  </td>
                  <td>
                    <span>{a.network}</span>
                    <br />
                    <small className="muted-text">{a.txHash ? `Tx ${a.txHash.slice(0, 12)}…` : "Local signed ledger"}</small>
                  </td>
                  <td><StatusPill value={a.status === "CONFIRMED" ? "Approved" : a.status === "ANCHORED_LOCAL" ? "Active" : "Rejected"} /></td>
                  <td>
                    <button className="approve-button" onClick={() => void onVerify(a.referenceType, a.referenceId)}>
                      <CheckCircle2 size={13} /> Verify
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {anchors.length === 0 && <EmptyState query={query.length > 0} />}
        </div>
      </div>

      {checks.length > 0 && (
        <div className="panel list-panel">
          <div className="list-toolbar">
            <div><h2>Recent integrity verifications <span className="result-count">{checks.length}</span></h2><p>Live Keccak-256 recomputation against stored and on-chain anchors.</p></div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>RECORD</th><th>RESULT</th><th>DETAILS</th><th>CHECKED BY</th><th>TIME</th></tr></thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.referenceType}</strong> · {c.referenceId}</td>
                    <td><StatusPill value={c.result === "VERIFIED" ? "Verified" : c.result === "MISMATCH" ? "Rejected" : "Pending"} /></td>
                    <td style={{ whiteSpace: "normal", minWidth: 220 }}>{c.details}</td>
                    <td>{c.checkedBy}</td>
                    <td>{c.checkedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="inline-info"><ShieldCheck size={17} /><span>Personal farmer details (names, phone numbers, emails, NIN) are never included in Ethereum payloads or contract calls.</span></div>
    </>
  );
}

// ─── CREATE MODAL ─────────────────────────────────────────────────────────────
function CreateModal({ section, farmers, programmes, wards, cooperatives, onClose, onCreate }: {
  section: Section;
  farmers: Farmer[];
  programmes: Programme[];
  wards: WardMeta[];
  cooperatives: Cooperative[];
  onClose: () => void;
  onCreate: (record: CreatePayload, pw?: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [ward, setWard] = useState("Lessel");
  const [community, setCommunity] = useState("");
  const [registrationSource, setRegistrationSource] = useState<RegistrationSource>("assisted");
  const [cooperativeId, setCooperativeId] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [farmLocation, setFarmLocation] = useState("");
  const [farmSize, setFarmSize] = useState("");
  const [farmingType, setFarmingType] = useState("");
  const [crops, setCrops] = useState("");
  const [pw, setPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [staffRole, setStaffRole] = useState<"staff" | "admin">("staff");
  const [programme, setProgramme] = useState("");
  const [period, setPeriod] = useState("");
  const [description, setDescription] = useState("");
  const [eligibilityRules, setEligibilityRules] = useState("");
  const [beneficiaryLimit, setBeneficiaryLimit] = useState("");
  const [progStatus, setProgStatus] = useState<Programme["status"]>("Active");
  const [beneficiaryCount, setBeneficiaryCount] = useState("");
  const [authorizedAmount, setAuthorizedAmount] = useState("");
  const [proposedAllocation, setProposedAllocation] = useState("");
  const [budgetStatus, setBudgetStatus] = useState<Budget["status"]>("Proposed");
  const [complaintCategory, setComplaintCategory] = useState<Complaint["category"]>("Distribution");
  const [complaintPriority, setComplaintPriority] = useState<Complaint["priority"]>("Medium");
  const [complaintDescription, setComplaintDescription] = useState("");
  const [uploadCategory, setUploadCategory] = useState<UploadCategory>("Announcement");
  const [visibleToFarmers, setVisibleToFarmers] = useState(true);
  const [uploadFile, setUploadFile] = useState<{ name: string; mimeType: string; dataBase64: string; sizeBytes: number } | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isFarmer = section === "Farmers";
  const isStaff = section === "Staff";
  const isApp = section === "Applications";
  const isDist = section === "Distribution";
  const isBudget = section === "Budgets";
  const isComplaint = section === "Complaints";
  const isProgramme = section === "Programmes";
  const isUpload = section === "Uploads & Notices";

  const openProgrammes = programmes.filter((p) => ["Active", "Closing soon", "Published"].includes(p.status));

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError("");
    const file = e.target.files?.[0];
    if (!file) {
      setUploadFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("File must be 5 MB or smaller.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const comma = dataUrl.indexOf(",");
      const dataBase64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
      const lower = file.name.toLowerCase();
      const extMime = lower.endsWith(".pdf") ? "application/pdf"
        : lower.endsWith(".png") ? "image/png"
        : lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg"
        : lower.endsWith(".webp") ? "image/webp"
        : lower.endsWith(".csv") ? "text/csv"
        : lower.endsWith(".txt") ? "text/plain"
        : lower.endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "";
      const inferredMime = (file.type && file.type !== "application/vnd.ms-excel") ? file.type : (extMime || file.type || "application/octet-stream");
      setUploadFile({ name: file.name, mimeType: inferredMime, dataBase64, sizeBytes: file.size });
    };
    reader.onerror = () => setError("Could not read selected file.");
    reader.readAsDataURL(file);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    let record: CreatePayload | null = null;
    let password: string | undefined;

    if (isStaff) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter a valid email."); return; }
      if (pw.length < 12) { setError("Temporary password must be at least 12 characters."); return; }
      if (pw !== confirmPw) { setError("Passwords do not match."); return; }
      record = { staffRole, email: email.trim().toLowerCase() };
      password = pw;
    } else if (isFarmer) {
      if (!name.trim() || !phone.trim() || !community.trim() || !farmLocation.trim() || !farmSize || !farmingType || !crops.trim() || !pw) { setError("Complete all required fields."); return; }
      if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter a valid email address."); return; }
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15) { setError("Phone number must contain 10 to 15 digits."); return; }
      if (!Number.isFinite(Number(farmSize)) || Number(farmSize) <= 0) { setError("Farm size must be greater than zero."); return; }
      if (pw.length < 6 || pw.length > 8) { setError("Farmer password must be 6–8 characters."); return; }
      if (pw !== confirmPw) { setError("Passwords do not match."); return; }
      record = {
        id: "PENDING",
        name: name.trim(),
        email: email.trim() ? email.trim().toLowerCase() : null,
        ward,
        community: community.trim(),
        phone: phone.trim(),
        farms: 1,
        farmLocation: farmLocation.trim(),
        farmSize: Number(farmSize),
        farmingType,
        crops: crops.split(",").map((c) => c.trim()).filter(Boolean),
        registrationSource,
        cooperativeId: cooperativeId || null,
        verification: "Not verified",
        joined: "Today",
      };
      password = pw;
    } else if (isApp) {
      const sf = farmers.find((f) => f.id === name);
      if (!sf) { setError("Select a registered farmer."); return; }
      if (!programme) { setError("Select an open programme."); return; }
      record = { reference: "PENDING", farmer: sf.name, farmerId: sf.id, programme: programme.trim(), submitted: "Just now", stage: "Submitted" };
    } else if (isDist) {
      if (!name.trim() || !programme || !community.trim() || Number(beneficiaryCount) < 1) { setError("Complete all fields."); return; }
      record = { id: "PENDING", name: name.trim(), programme, location: community.trim(), beneficiaries: Number(beneficiaryCount), status: "Planned" };
    } else if (isBudget) {
      if (!programme || Number(authorizedAmount) <= 0) { setError("Select a programme and enter a positive authorized amount."); return; }
      record = {
        budgetCreate: true,
        programme,
        authorizedAmount: Number(authorizedAmount),
        proposedAllocation: Number(proposedAllocation || 0),
        status: budgetStatus,
      };
    } else if (isComplaint) {
      if (!name.trim() || !complaintCategory) { setError("Enter a subject and category."); return; }
      record = {
        complaintCreate: true,
        complainant: email.trim() || "Walk-in / Officer report",
        subject: name.trim(),
        category: complaintCategory,
        priority: complaintPriority,
        description: complaintDescription.trim(),
      };
    } else if (isUpload) {
      if (!name.trim()) { setError("Enter a title for the upload or notice."); return; }
      if (!uploadFile && !description.trim()) { setError("Provide a notice message or attach a file."); return; }
      record = {
        uploadCreate: true,
        title: name.trim(),
        category: uploadCategory,
        programme: programme || undefined,
        description: description.trim() || undefined,
        visibleToFarmers,
        file: uploadFile ? { name: uploadFile.name, mimeType: uploadFile.mimeType, dataBase64: uploadFile.dataBase64 } : undefined,
      };
    } else if (isProgramme) {
      if (!name.trim() || !programme) { setError("Enter a programme name and category."); return; }
      record = {
        name: name.trim(),
        category: programme as Programme["category"],
        period: period.trim() || "Coming soon",
        applicants: 0,
        status: progStatus,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(eligibilityRules.trim() ? { eligibilityRules: eligibilityRules.trim() } : {}),
        ...(beneficiaryLimit ? { beneficiaryLimit: Number(beneficiaryLimit) } : {}),
      };
    }

    if (!record) return;
    setSubmitting(true);
    try {
      await onCreate(record, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save record.");
    } finally {
      setSubmitting(false);
    }
  };

  const title = isStaff
    ? "Add staff account"
    : isFarmer
      ? "Register farmer"
      : isApp
        ? "New application"
        : isDist
          ? "New batch"
          : isBudget
            ? "New programme budget"
            : isUpload
              ? "Publish upload / notice"
              : isComplaint
                ? "File complaint"
                : "Create programme";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" style={{ maxHeight: "90vh", overflowY: "auto" }}>
        <div className="modal-heading"><div><div className="modal-icon"><Plus size={19} /></div><h2 id="modal-title">{title}</h2></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
        <form onSubmit={(e) => void submit(e)} noValidate>
          {isStaff && (
            <>
              <label>Email address<input type="email" autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@organization.gov.ng" /></label>
              <label>Account role<select value={staffRole} onChange={(e) => setStaffRole(e.target.value as "staff" | "admin")}><option value="staff">Agricultural officer</option><option value="admin">LGA Administrator</option></select></label>
              <label>Temporary password<PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} /><small>At least 12 characters.</small></label>
              <label>Confirm password<PasswordInput value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} /></label>
            </>
          )}

          {isFarmer && (
            <>
              <label>Full name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aondoakaa Iorfa" /></label>
              <label>Email address (optional — leave blank for farmers without internet)<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="optional@example.com" /></label>
              <label>
                Ward (Ushongo LGA)
                <select value={ward} onChange={(e) => setWard(e.target.value)}>
                  {(wards.length ? wards : [{ code: "USH-01", name: "Lessel" } as WardMeta]).map((w) => (
                    <option key={w.code} value={w.name}>{w.name}</option>
                  ))}
                </select>
              </label>
              <label>Community<input value={community} onChange={(e) => setCommunity(e.target.value)} /></label>
              <label>Phone number (for SMS alerts on basic/feature phones)<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="080... or +234..." /></label>
              <label>
                Registration source
                <select value={registrationSource} onChange={(e) => setRegistrationSource(e.target.value as RegistrationSource)}>
                  <option value="assisted">Assisted registration</option>
                  <option value="field_officer">Field officer capture</option>
                  <option value="cooperative_referral">Cooperative referral</option>
                  <option value="self-registration">Self-registration</option>
                </select>
              </label>
              {cooperatives.length > 0 && (
                <label>
                  Cooperative (optional)
                  <select value={cooperativeId} onChange={(e) => setCooperativeId(e.target.value)}>
                    <option value="">None / Independent farmer</option>
                    {cooperatives.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.ward})</option>)}
                  </select>
                </label>
              )}
              <label>Farm location<input value={farmLocation} onChange={(e) => setFarmLocation(e.target.value)} /></label>
              <label>Farm size (ha)<input type="number" min="0.1" step="0.1" value={farmSize} onChange={(e) => setFarmSize(e.target.value)} /></label>
              <label>Farming type<select value={farmingType} onChange={(e) => setFarmingType(e.target.value)}><option value="">Select type</option><option>Crop farming</option><option>Livestock farming</option><option>Mixed farming</option><option>Other</option></select></label>
              <label>Crops cultivated<input value={crops} onChange={(e) => setCrops(e.target.value)} placeholder="maize, cassava" /></label>
              <label>Temporary password<PasswordInput minLength={6} maxLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /><small>6–8 characters.</small></label>
              <label>Confirm password<PasswordInput value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} /></label>
            </>
          )}

          {isApp && (
            <>
              <label>Registered farmer<select autoFocus value={name} onChange={(e) => setName(e.target.value)}><option value="">Select a farmer</option>{farmers.map((f) => <option key={f.id} value={f.id}>{f.name} · {f.id}</option>)}</select></label>
              <label>Open programme<select value={programme} onChange={(e) => setProgramme(e.target.value)}><option value="">Select a programme</option>{openProgrammes.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.status})</option>)}</select></label>
            </>
          )}

          {isDist && (
            <>
              <label>Batch name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lessel Ward Fertilizer Batch" /></label>
              <label>Programme<select value={programme} onChange={(e) => setProgramme(e.target.value)}><option value="">Select a programme</option>{openProgrammes.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></label>
              <label>Community / location<input value={community} onChange={(e) => setCommunity(e.target.value)} /></label>
              <label>Beneficiaries in batch<input type="number" min="1" value={beneficiaryCount} onChange={(e) => setBeneficiaryCount(e.target.value)} /></label>
            </>
          )}

          {isProgramme && (
            <>
              <label>Programme name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 2026 Dry Season Irrigation Support" /></label>
              <label>Category<select value={programme} onChange={(e) => setProgramme(e.target.value)}><option value="">Select category</option><option>Fertilizer</option><option>Improved seeds</option><option>Equipment</option><option>Financial support</option></select></label>
              <label>Application period<input value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="e.g. Jan 10 – Mar 30, 2027" /></label>
              <label>Initial status<select value={progStatus} onChange={(e) => setProgStatus(e.target.value as Programme["status"])}><option>Active</option><option>Published</option><option>Draft</option><option>Pending Authorization</option></select></label>
              <label>Beneficiary capacity limit (optional)<input type="number" min="1" value={beneficiaryLimit} onChange={(e) => setBeneficiaryLimit(e.target.value)} placeholder="e.g. 500" /></label>
              <label>Description (optional)<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Summary visible to farmers" /></label>
              <label>Eligibility rules (optional)<input value={eligibilityRules} onChange={(e) => setEligibilityRules(e.target.value)} placeholder="e.g. Verified Ushongo farmers with ≥ 0.5 ha" /></label>
            </>
          )}

          {isBudget && (
            <>
              <label>Programme<select autoFocus value={programme} onChange={(e) => setProgramme(e.target.value)}><option value="">Select a programme</option>{programmes.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></label>
              <label>Authorized amount (₦)<input type="number" min="1" value={authorizedAmount} onChange={(e) => setAuthorizedAmount(e.target.value)} placeholder="e.g. 25000000" /></label>
              <label>Proposed LGA allocation (₦)<input type="number" min="0" value={proposedAllocation} onChange={(e) => setProposedAllocation(e.target.value)} placeholder="e.g. 15000000" /></label>
              <label>Initial status<select value={budgetStatus} onChange={(e) => setBudgetStatus(e.target.value as Budget["status"])}><option>Draft</option><option>Proposed</option><option>Approved</option><option>Active</option></select></label>
            </>
          )}

          {isUpload && (
            <>
              <label>Title<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wet Season Fertilizer Distribution Schedule" /></label>
              <label>Category<select value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value as UploadCategory)}><option>Announcement</option><option>Programme guide</option><option>Distribution schedule</option><option>Eligibility circular</option><option>Form / Template</option><option>Other</option></select></label>
              <label>Related programme (optional)<select value={programme} onChange={(e) => setProgramme(e.target.value)}><option value="">All programmes / General</option>{programmes.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></label>
              <label>Message / description<textarea style={{ border: "1px solid #e1e7e1", borderRadius: 7, padding: 10, minHeight: 76, fontSize: 12 }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Details visible to farmers in the Farmer Portal..." /></label>
              <label>
                Attachment (PDF, PNG, JPG, WEBP, TXT, CSV, DOCX — max 5 MB)
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.docx" onChange={handleFileChange} style={{ padding: 7 }} />
                {uploadFile && <small>Attached: {uploadFile.name} ({formatBytes(uploadFile.sizeBytes)})</small>}
              </label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <input type="checkbox" style={{ width: 16, height: 16, minHeight: 16 }} checked={visibleToFarmers} onChange={(e) => setVisibleToFarmers(e.target.checked)} />
                <span>Publish immediately to Farmer Portal (notifies all registered farmers)</span>
              </label>
            </>
          )}

          {isComplaint && (
            <>
              <label>Complainant name / ID<input autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Farmer name or Anonymous" /></label>
              <label>Subject<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Short summary of the complaint" /></label>
              <label>Category<select value={complaintCategory} onChange={(e) => setComplaintCategory(e.target.value as Complaint["category"])}><option>Application decision</option><option>Distribution</option><option>Officer conduct</option><option>Programme rules</option><option>Fraud</option><option>Other</option></select></label>
              <label>Priority<select value={complaintPriority} onChange={(e) => setComplaintPriority(e.target.value as Complaint["priority"])}><option>Low</option><option>Medium</option><option>High</option><option>Critical</option></select></label>
              <label>Description<textarea style={{ border: "1px solid #e1e7e1", borderRadius: 7, padding: 10, minHeight: 72, fontSize: 12 }} value={complaintDescription} onChange={(e) => setComplaintDescription(e.target.value)} placeholder="Investigation details..." /></label>
            </>
          )}

          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="modal-notice"><ShieldCheck size={15} /><span>{isFarmer || isStaff ? "Share the temporary password privately. The user must change it at first sign-in." : isUpload ? "Uploaded files are stored safely and SHA-256 verified." : "Changes are saved directly to the ASMS database."}</span></div>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={submitting}><Plus size={16} />{submitting ? "Saving..." : title}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

// ─── SHARED COMPONENTS ────────────────────────────────────────────────────────
function StatusPill({ value }: { value: string }) {
  const n = value.toLowerCase();
  const type = n.includes("verified") && !n.includes("not") && !n.includes("partial") ? "success"
    : n.includes("approved") || n.includes("completed") || n.includes("received") || n.includes("resolved") || n === "active" || n === "published" ? "success"
    : n.includes("pending") || n.includes("awaiting") || n.includes("review") || n.includes("recommend") || n.includes("progress") || n.includes("closing") || n.includes("submitted") || n.includes("assigned") || n.includes("scheduled") || n.includes("proposed") || n.includes("investigat") ? "warning"
    : "neutral";
  return <span className={`status-pill ${type}`}><i />{value}</span>;
}

function Pagination({ label, total, page, pageSize, onPageChange }: { label: string; total: number; page: number; pageSize: number; onPageChange: (p: number) => void }) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return <div className="pagination"><span>Showing <strong>{first}–{last}</strong> of <strong>{total}</strong> {label}</span><div><button className="page-button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft size={16} /></button><span className="page-indicator">Page <strong>{page}</strong> of <strong>{pageCount}</strong></span><button className="page-button" aria-label="Next page" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}><ChevronRight size={16} /></button></div></div>;
}

function EmptyState({ query }: { query: boolean | undefined }) {
  return <div className="empty-state"><Search size={20} /><strong>{query ? "No matching records" : "No records yet"}</strong><span>{query ? "Try adjusting your search or filters." : "Records will appear here once added."}</span></div>;
}

export default App;
