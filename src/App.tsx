import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  Download,
  Ellipsis,
  FileText,
  LayoutDashboard,
  Leaf,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sprout,
  Tractor,
  UserCog,
  Users,
  X,
} from "lucide-react";
import FarmerPortal from "./FarmerPortal";
import { apiRequest, type AuthUser, isAuthUser } from "./auth";
import { AuthLoading, ChangePasswordScreen, RoleDenied, StaffSignIn } from "./AuthScreens";
import {
  applications as initialApplications,
  initialBeneficiaries,
  initialDistributionBatches,
  initialFarmers,
  programmes,
  sectionDescriptions,
  type Application,
  type Beneficiary,
  type DistributionBatch,
  type Farmer,
  type Programme,
  type Section,
  type StaffAccount,
  type StaffDraft,
} from "./data";
import { downloadCsv, useLocalState } from "./localState";

const navigation: { label: Section; icon: typeof LayoutDashboard }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Farmers", icon: Users },
  { label: "Staff", icon: UserCog },
  { label: "Programmes", icon: Sprout },
  { label: "Applications", icon: ClipboardCheck },
  { label: "Beneficiaries", icon: ShieldCheck },
  { label: "Distribution", icon: Tractor },
  { label: "Reports", icon: FileText },
];

function App() {
  const [workspace, setWorkspace] = useState<"admin" | "farmer">(() => window.location.pathname === "/farmer" ? "farmer" : "admin");
  const [section, setSection] = useState<Section>("Overview");
  const [farmers, setFarmers] = useLocalState("asms-preview-farmers-v1", initialFarmers);
  const [applicationRows, setApplicationRows] = useLocalState("asms-preview-applications-v1", initialApplications);
  const [programmeRows, setProgrammeRows] = useLocalState("asms-preview-programmes-v1", programmes);
  const [beneficiaries, setBeneficiaries] = useLocalState("asms-preview-beneficiaries-v1", initialBeneficiaries);
  const [distributionBatches, setDistributionBatches] = useLocalState("asms-preview-distributions-v1", initialDistributionBatches);
  const [staffRows, setStaffRows] = useState<StaffAccount[]>([]);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [serverApplicationRefs, setServerApplicationRefs] = useState<Set<string>>(() => new Set());
  const toastTimer = useRef<number | undefined>(undefined);
  const searchInput = useRef<HTMLInputElement>(null);
  const dateLabel = new Intl.DateTimeFormat("en-NG", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date()).toUpperCase();
  const reviewCount = applicationRows.filter((application) => application.stage === "Officer review" || application.stage === "Awaiting decision").length;

  const showToast = (message: string) => {
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(""), 3200);
  };

  useEffect(() => {
    const handleHistoryNavigation = () => setWorkspace(window.location.pathname === "/farmer" ? "farmer" : "admin");
    window.addEventListener("popstate", handleHistoryNavigation);
    return () => window.removeEventListener("popstate", handleHistoryNavigation);
  }, []);

  const refreshAuth = async () => {
    setAuthLoading(true);
    setAuthError("");
    try {
      const result = await apiRequest<{ user: AuthUser | null }>("/api/auth/session");
      if (result.user !== null && !isAuthUser(result.user)) throw new Error("ASMS returned an invalid account session.");
      setAuthUser(result.user);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to check account access.");
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    void refreshAuth();
  }, []);

  useEffect(() => {
    if (workspace !== "admin" || !authUser || !["admin", "staff"].includes(authUser.role)) return;
    let active = true;
    const loadStaffRecords = async () => {
      try {
        const [applicationResult, farmerResult, staffResult] = await Promise.all([
          apiRequest<{ applications: Application[] }>("/api/admin/applications"),
          authUser.role === "admin" ? apiRequest<{ farmers: Farmer[] }>("/api/admin/farmers") : Promise.resolve({ farmers: [] }),
          authUser.role === "admin" ? apiRequest<{ staff: StaffAccount[] }>("/api/admin/staff") : Promise.resolve({ staff: [] }),
        ]);
        if (!active) return;
        setStaffRows(staffResult.staff);
        const savedIds = new Set(farmerResult.farmers.map((farmer) => farmer.id));
        if (savedIds.size > 0) setFarmers((rows) => [...farmerResult.farmers, ...rows.filter((farmer) => !savedIds.has(farmer.id))]);
        const savedReferences = new Set(applicationResult.applications.map((application) => application.reference));
        setServerApplicationRefs(savedReferences);
        if (savedReferences.size > 0) setApplicationRows((rows) => [...applicationResult.applications, ...rows.filter((application) => !savedReferences.has(application.reference))]);
      } catch (error) {
        if (active) showToast(error instanceof Error ? `Unable to load protected staff records: ${error.message}` : "Unable to load protected staff records.");
      }
    };
    void loadStaffRecords();
    return () => { active = false; };
  }, [workspace, authUser?.id, authUser?.role]);

  useEffect(() => () => {
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    setFarmers((rows) => rows.map((farmer) => {
      const sample = initialFarmers.find((item) => item.id === farmer.id);
      if (!sample) return farmer;
      return {
        ...sample,
        ...farmer,
        farmLocation: farmer.farmLocation ?? sample.farmLocation,
        farmSize: farmer.farmSize ?? sample.farmSize,
        farmingType: farmer.farmingType ?? sample.farmingType,
        crops: farmer.crops ?? sample.crops,
      };
    }));
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const editing = target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));
      if (event.key === "/" && !editing) {
        event.preventDefault();
        searchInput.current?.focus();
      }
      if (event.key === "Escape") searchInput.current?.blur();
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const navigate = (next: Section) => {
    setSection(next);
    setSearch("");
    setMobileNav(false);
  };

  const canCreate =
    ["Farmers", "Staff", "Programmes", "Applications", "Distribution"].includes(section) &&
    (!["Farmers", "Staff"].includes(section) || authUser?.role === "admin");
  const createLabel = section === "Farmers" ? "Register farmer" : section === "Staff" ? "Add staff account" : section === "Programmes" ? "Create programme" : section === "Applications" ? "New application" : "New batch";
  const signOut = async () => {
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
      setAuthUser(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Unable to sign out.");
    }
  };

  if (authLoading) return <AuthLoading />;
  if (workspace === "farmer") {
    if (authUser && authUser.role !== "farmer") return <RoleDenied onSignOut={() => setAuthUser(null)} />;
    if (authUser?.mustChangePassword) return <ChangePasswordScreen user={authUser} onChanged={setAuthUser} />;
    return <FarmerPortal user={authUser} onSignedIn={setAuthUser} onSignedOut={() => setAuthUser(null)} />;
  }
  if (authUser?.role === "farmer") return <RoleDenied onSignOut={() => setAuthUser(null)} />;
  if (authUser?.mustChangePassword) return <ChangePasswordScreen user={authUser} onChanged={setAuthUser} />;
  if (!authUser) return (
    <StaffSignIn
      onSignedIn={setAuthUser}
      notice={authError ? `Account service error: ${authError}` : undefined}
    />
  );

  return (
    <div className="app-shell">
      {mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Leaf size={21} strokeWidth={2.2} /></div>
          <div className="brand-copy"><strong>ASMS</strong><span>AGRICULTURAL SUPPORT</span></div>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileNav(false)}><X size={19} /></button>
        </div>
        <div className="workspace-switch">
          <div className="workspace-avatar">U</div>
          <div className="workspace-copy"><strong>Ushongo LGA</strong><span>Benue State</span></div>
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.filter(({ label }) => label !== "Staff" || authUser?.role === "admin").map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {label === "Applications" && reviewCount > 0 && <span className="nav-count">{reviewCount}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="help-card" onClick={() => setHelpOpen(true)}>
            <div className="help-icon"><CircleHelp size={17} /></div>
            <div><strong>Need a hand?</strong><span>Visit the help centre</span></div>
            <ArrowRight size={15} className="help-arrow" />
          </button>
          <button className="nav-item settings-item" onClick={() => setSettingsOpen(true)}>
            <Settings size={18} strokeWidth={1.8} /><span>Settings</span>
          </button>
          <div className="user-card">
            <div className="user-avatar">{authUser.email?.slice(0, 2).toUpperCase() ?? "AS"}</div>
            <div className="user-copy"><strong>{authUser.email}</strong><span>{authUser.role === "admin" ? "Administrator" : "Staff"}</span></div>
            <button className="icon-button" aria-label="Open preview settings" onClick={() => setSettingsOpen(true)}><Ellipsis size={19} className="muted-icon" /></button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={21} /></button>
          <div className="breadcrumb"><span>Ushongo LGA</span><ChevronRight size={15} /><strong>{section}</strong></div>
          <div className="topbar-actions">
            <div className="system-status"><span className="status-dot" /> Secure staff workspace</div>
            <button className="icon-button notification-button" aria-label="Notifications" onClick={() => showToast("Notifications are sample-only and are not connected in this preview.")}>
              <Bell size={19} /><i />
            </button>
            <button className="button button-secondary compact" onClick={() => void signOut()}><LogOut size={14} />Sign out</button>
            <div className="top-user-avatar">{authUser.email?.slice(0, 2).toUpperCase() ?? "AS"}</div>
          </div>
        </header>
        <div className="page-content">
          <div className="demo-notice"><span className="demo-dot" /> Preview mode <span>— Data shown is sample data and is not connected to a live system.</span></div>
          <div className="page-heading">
            <div>
              <div className="eyebrow">{dateLabel} <span className="eyebrow-separator">/</span> USHONGO LGA</div>
              <h1>{section === "Overview" ? `Good morning, ${authUser.email?.split("@")[0] ?? "administrator"}` : section}</h1>
              <p>{sectionDescriptions[section]}</p>
            </div>
            <div className="heading-actions">
              <div className="search-box">
                <Search size={17} />
                <input ref={searchInput} aria-label="Search current view" placeholder={`Search ${section.toLowerCase()}...`} value={search} onChange={(event) => setSearch(event.target.value)} />
                <kbd>/</kbd>
              </div>
              {canCreate && <button className="button button-primary" onClick={() => setModal(true)}><Plus size={17} />{createLabel}</button>}
              {section === "Overview" && <button className="button button-secondary" onClick={() => downloadCsv("asms-preview-summary.csv", ["Metric", "Value"], [["Farmers", String(farmers.length)], ["Programmes", String(programmeRows.length)], ["Applications", String(applicationRows.length)], ["Beneficiaries", String(beneficiaries.length)], ["Distribution batches", String(distributionBatches.length)]])}><Download size={16} /> Export report</button>}
            </div>
          </div>

          {section === "Overview" ? (
            <Dashboard
              farmers={farmers}
              programmes={programmeRows}
              applications={applicationRows}
              beneficiaries={beneficiaries}
              distributionBatches={distributionBatches}
              search={search}
              onNavigate={navigate}
            />
          ) : (
            <SectionPage
              section={section}
              search={search}
              farmers={farmers}
              staff={staffRows}
              programmes={programmeRows}
              applications={applicationRows}
              beneficiaries={beneficiaries}
              distributionBatches={distributionBatches}
              onDecision={async (reference, stage) => {
                let application = applicationRows.find((row) => row.reference === reference);
                if (serverApplicationRefs.has(reference)) {
                  try {
                    const result = await apiRequest<{ application: Application }>(`/api/admin/applications/${encodeURIComponent(reference)}`, {
                      method: "PATCH",
                      body: JSON.stringify({ stage }),
                    });
                    application = result.application;
                  } catch (error) {
                    showToast(error instanceof Error ? `Unable to save application decision: ${error.message}` : "Unable to save application decision.");
                    return;
                  }
                }
                if (application) {
                  const updatedApplication = { ...application, stage };
                  setApplicationRows((rows) => rows.map((row) => row.reference === reference ? updatedApplication : row));
                  if (stage === "Approved") {
                    const farmer = farmers.find((item) => item.name === application?.farmer);
                    const farmerId = application.farmerId ?? farmer?.id ?? "Unlinked preview farmer";
                    if (!beneficiaries.some((item) => item.farmerId === farmerId && item.programme === application?.programme)) {
                      setBeneficiaries((rows) => [{
                        id: `BEN-${reference}`,
                        farmer: application?.farmer ?? "Farmer",
                        farmerId,
                        programme: application?.programme ?? "",
                        approved: "Today",
                        entitlement: "Programme entitlement",
                        distribution: "Awaiting distribution",
                      }, ...rows]);
                    }
                  }
                }
                showToast(`Application ${reference} marked ${stage.toLowerCase()}.`);
              }}
              onFarmerVerification={(id, verification) => setFarmers((rows) => rows.map((farmer) => farmer.id === id ? { ...farmer, verification } : farmer))}
              onBeneficiaryDistribution={(id, distribution) => setBeneficiaries((rows) => rows.map((beneficiary) => beneficiary.id === id ? { ...beneficiary, distribution } : beneficiary))}
              onDistributionStatus={(id, status) => setDistributionBatches((rows) => rows.map((batch) => batch.id === id ? { ...batch, status } : batch))}
              onProgrammeStatus={(name, status) => setProgrammeRows((rows) => rows.map((programme) => programme.name === name ? { ...programme, status } : programme))}
              onToast={showToast}
              onExport={downloadCsv}
            />
          )}
        </div>
      </main>
      {modal && (
        <CreateModal
          section={section}
          nextFarmerNumber={farmers.reduce((largest, farmer) => Math.max(largest, Number(farmer.id.split("-")[2] ?? 0)), 0) + 1}
          nextApplicationNumber={applicationRows.reduce((largest, application) => Math.max(largest, Number(application.reference.split("-")[2] ?? 0)), 0) + 1}
          nextDistributionNumber={distributionBatches.reduce((largest, batch) => Math.max(largest, Number(batch.id.split("-")[2] ?? 0)), 0) + 1}
          onClose={() => setModal(false)}
          onCreate={async (record, initialPassword) => {
            if ("staffRole" in record) {
              const result = await apiRequest<{ staff: StaffAccount }>("/api/admin/staff", {
                method: "POST",
                body: JSON.stringify({ email: record.email, role: record.staffRole, initialPassword }),
              });
              setStaffRows((rows) => [result.staff, ...rows.filter((member) => member.id !== result.staff.id)]);
              setModal(false);
              showToast("Staff account created. Share the temporary password privately.");
              return;
            }
            if ("phone" in record) {
              const result = await apiRequest<{ farmer: Farmer }>("/api/admin/farmers", {
                method: "POST",
                body: JSON.stringify({ ...record, initialPassword }),
              });
              setFarmers((rows) => [result.farmer, ...rows.filter((farmer) => farmer.id !== result.farmer.id)]);
            } else if ("reference" in record) setApplicationRows((rows) => [record, ...rows]);
            else if ("category" in record) setProgrammeRows((rows) => [record, ...rows]);
            else setDistributionBatches((rows) => [record, ...rows]);
            setModal(false);
            showToast(section === "Farmers" ? "Farmer account registered. Share the temporary password securely." : `${section === "Applications" ? "Application" : section === "Programmes" ? "Programme" : "Distribution batch"} added to this preview.`);
          }}
          farmers={farmers}
          programmes={programmeRows}
          applications={applicationRows}
        />
      )}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} onReset={() => {
        setFarmers(initialFarmers);
        setApplicationRows(initialApplications);
        setProgrammeRows(programmes);
        setBeneficiaries(initialBeneficiaries);
        setDistributionBatches(initialDistributionBatches);
        setSettingsOpen(false);
        showToast("Preview data has been reset.");
      }} />}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {toast && <div role="status" className="toast"><span className="toast-check">✓</span>{toast}</div>}
    </div>
  );
}

function Dashboard({ farmers, programmes, applications, beneficiaries, distributionBatches, search, onNavigate }: {
  farmers: Farmer[];
  programmes: Programme[];
  applications: Application[];
  beneficiaries: Beneficiary[];
  distributionBatches: DistributionBatch[];
  search: string;
  onNavigate: (section: Section) => void;
}) {
  const activeProgrammes = programmes.filter((programme) => programme.status === "Active" || programme.status === "Closing soon");
  const activeProgramme = activeProgrammes[0];
  const reviewApplications = applications.filter((application) => application.stage === "Officer review" || application.stage === "Awaiting decision");
  const visibleApplications = reviewApplications.filter((application) => `${application.farmer} ${application.programme} ${application.reference}`.toLowerCase().includes(search.trim().toLowerCase()));
  const reviewedCount = applications.filter((application) => application.stage === "Approved" || application.stage === "Returned").length;
  const distributedCount = distributionBatches.filter((batch) => batch.status === "Completed").reduce((total, batch) => total + batch.beneficiaries, 0);
  const activity = [
    { initials: "MT", color: "lavender", text: <><b>Mnena Torkuma</b> completed a farm verification</>, time: "12 min ago" },
    { initials: "JA", color: "mint", text: <><b>Joseph Aondoakaa</b> approved an application</>, time: "48 min ago" },
    { initials: "TA", color: "peach", text: <><b>Terver Agera</b> registered as a new farmer</>, time: "2 hours ago" },
    { initials: "SA", color: "blue", text: <><b>Samuel Aondohemba</b> published a programme update</>, time: "Yesterday" },
  ];
  return (
    <>
      <section className="metrics-grid" aria-label="Key statistics">
        <MetricCard title="Total registered farmers" value={farmers.length.toLocaleString()} change={`${farmers.filter((farmer) => farmer.verification === "Verified").length} verified`} caption="in this preview" icon={<Users size={18} />} tone="green" trend="up" />
        <MetricCard title="Active programmes" value={String(activeProgrammes.length).padStart(2, "0")} change={`${programmes.filter((programme) => programme.status === "Draft").length} drafts`} caption="in this preview" icon={<Sprout size={18} />} tone="lime" trend="up" />
        <MetricCard title="Applications to review" value={String(reviewApplications.length)} change="Needs review" caption="awaiting staff action" icon={<ClipboardCheck size={18} />} tone="amber" trend="flat" />
        <MetricCard title="Beneficiaries approved" value={beneficiaries.length.toLocaleString()} change={`${beneficiaries.filter((beneficiary) => beneficiary.distribution === "Received").length} received`} caption="in this preview" icon={<ShieldCheck size={18} />} tone="blue" trend="up" />
      </section>
      <section className="dashboard-grid">
        <div className="panel applications-panel">
          <div className="panel-header">
            <div><h2>Applications needing attention</h2><p>Keep the review process moving.</p></div>
            <button className="text-button" onClick={() => onNavigate("Applications")}>View all <ArrowRight size={15} /></button>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>APPLICANT</th><th>PROGRAMME</th><th>SUBMITTED</th><th>STATUS</th><th /></tr></thead>
              <tbody>
                {visibleApplications.slice(0, 4).map((application, index) => (
                  <tr key={application.reference}>
                    <td><div className="person-cell"><div className={`person-avatar avatar-${index}`}>{application.farmer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div><div><strong>{application.farmer}</strong><span>{application.reference}</span></div></div></td>
                    <td className="programme-cell">{application.programme}</td>
                    <td className="date-cell">{application.submitted}</td>
                    <td><StatusPill value={application.stage} /></td>
                    <td><button className="row-arrow" aria-label={`Open ${application.reference}`} onClick={() => onNavigate("Applications")}><ArrowRight size={16} /></button></td>
                  </tr>
                ))}
                {visibleApplications.length === 0 && <tr><td colSpan={5}><EmptyState query={search.length > 0} /></td></tr>}
              </tbody>
            </table>
          </div>
          <button className="panel-footer-link" onClick={() => onNavigate("Applications")}>Go to application review <ArrowRight size={15} /></button>
        </div>
        <div className="panel programme-panel">
          <div className="panel-header">
            <div><h2>Programme overview</h2><p>Current activity across your LGA.</p></div>
            <button className="icon-button small-more" aria-label="Open programmes" onClick={() => onNavigate("Programmes")}><Ellipsis size={19} /></button>
          </div>
          <div className="programme-highlight">
            <div className="highlight-icon"><Sprout size={18} /></div>
            <div className="highlight-copy"><strong>{activeProgramme?.name ?? "No active programmes"}</strong><span>{activeProgramme ? `${activeProgramme.status} · ${activeProgramme.period}` : "Create a programme to get started"}</span></div>
            {activeProgramme && <span className="live-pill"><i /> Active</span>}
          </div>
          <div className="progress-heading"><span>Applications received</span><strong>{(activeProgramme?.applicants ?? 0).toLocaleString()} <small>in preview</small></strong></div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${activeProgramme ? Math.min(100, activeProgramme.applicants / Math.max(activeProgramme.applicants, 1) * 100) : 0}%` }} /></div>
          <div className="progress-caption"><span>{activeProgramme ? `${activeProgramme.applicants.toLocaleString()} applicants recorded` : "No active applications"}</span><span>{activeProgramme?.category ?? "—"}</span></div>
          <div className="programme-stats">
            <div><span>Reviewed</span><strong>{reviewedCount}</strong></div>
            <div><span>Approved</span><strong>{beneficiaries.length}</strong></div>
            <div><span>Awaiting</span><strong>{reviewApplications.length}</strong></div>
          </div>
          <button className="panel-footer-link" onClick={() => onNavigate("Programmes")}>View programme details <ArrowRight size={15} /></button>
        </div>
      </section>
      <section className="dashboard-grid lower-grid">
        <div className="panel activity-panel">
          <div className="panel-header">
            <div><h2>Recent activity</h2><p>A running record of what’s happening.</p></div>
            <button className="text-button" onClick={() => onNavigate("Reports")}>Audit log <ArrowRight size={15} /></button>
          </div>
          <div className="activity-list">
            {activity.map((item, index) => <div className="activity-item" key={index}><div className={`activity-avatar ${item.color}`}>{item.initials}</div><div className="activity-copy"><p>{item.text}</p><span>Ushongo LGA <i /> {item.time}</span></div><ChevronRight size={16} className="activity-chevron" /></div>)}
          </div>
          <button className="panel-footer-link" onClick={() => onNavigate("Reports")}>View all activity <ArrowRight size={15} /></button>
        </div>
        <div className="panel distribution-panel">
          <div className="panel-header">
            <div><h2>Distribution progress</h2><p>Wet Season Fertilizer Support</p></div>
            <button className="icon-button small-more" aria-label="Open distribution records" onClick={() => onNavigate("Distribution")}><Ellipsis size={19} /></button>
          </div>
          <div className="distribution-total"><strong>{distributedCount}</strong><span>beneficiaries in completed batches</span><span className="trend-tag"><ArrowUpRight size={13} /></span></div>
          <div className="chart" aria-label="Distribution activity over the past six months">
            {[42, 58, 48, 74, 62, 88, 68, 96, 75, 58, 83, 69, 100, 79, 91, 73, 98, 80, 65, 87, 72, 94, 77, 89].map((height, index) => <span key={index} style={{ height: `${height}%` }} className={index > 16 ? "bar-current" : ""} />)}
          </div>
          <div className="chart-labels"><span>JUN</span><span>JUL</span><span>AUG</span><span>SEP</span><span>OCT</span><span>NOV</span></div>
          <div className="distribution-note"><span className="note-check"><ShieldCheck size={15} /></span><span><b>On track</b> — distribution is progressing as planned.</span></div>
          <button className="panel-footer-link" onClick={() => onNavigate("Distribution")}>View distribution records <ArrowRight size={15} /></button>
        </div>
      </section>
      <div className="dashboard-bottom">
        <div className="bottom-note"><div className="note-spark">✳</div><div><strong>Good work, Joseph.</strong><span>Farmer registrations are up <b>12.8%</b> this month. Keep the momentum going.</span></div></div>
        <button className="button button-secondary" onClick={() => onNavigate("Farmers")}>View farmer records <ArrowRight size={16} /></button>
      </div>
    </>
  );
}

function MetricCard({ title, value, change, caption, icon, tone, trend }: {
  title: string; value: string; change: string; caption: string; icon: React.ReactNode; tone: string; trend: "up" | "flat";
}) {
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

function SectionPage({ section, search, farmers, staff, programmes: programmeRows, applications: applicationRows, beneficiaries, distributionBatches, onDecision, onFarmerVerification, onBeneficiaryDistribution, onDistributionStatus, onProgrammeStatus, onToast, onExport }: {
  section: Section; search: string; farmers: Farmer[]; staff: StaffAccount[]; programmes: Programme[]; applications: Application[];
  beneficiaries: Beneficiary[]; distributionBatches: DistributionBatch[];
  onDecision: (reference: string, stage: Application["stage"]) => void;
  onFarmerVerification: (id: string, verification: Farmer["verification"]) => void;
  onBeneficiaryDistribution: (id: string, distribution: Beneficiary["distribution"]) => void;
  onDistributionStatus: (id: string, status: DistributionBatch["status"]) => void;
  onProgrammeStatus: (name: string, status: Programme["status"]) => void;
  onToast: (message: string) => void;
  onExport: typeof downloadCsv;
}) {
  const query = search.trim().toLowerCase();
  const visibleFarmers = useMemo(() => farmers.filter((farmer) => `${farmer.name} ${farmer.id} ${farmer.community} ${farmer.phone}`.toLowerCase().includes(query)), [farmers, query]);
  const visibleApplications = useMemo(() => applicationRows.filter((item) => `${item.farmer} ${item.reference} ${item.programme} ${item.stage}`.toLowerCase().includes(query)), [applicationRows, query]);

  if (section === "Staff") return <StaffTable staff={staff} />;
  if (section === "Farmers") return <FarmersTable farmers={visibleFarmers} onVerification={onFarmerVerification} onExport={onExport} />;
  if (section === "Programmes") return <ProgrammesTable programmes={programmeRows} search={query} onStatus={onProgrammeStatus} onExport={onExport} />;
  if (section === "Applications") return <ApplicationsTable applications={visibleApplications} onDecision={onDecision} onToast={onToast} />;
  if (section === "Beneficiaries") return <BeneficiariesPage beneficiaries={beneficiaries} query={query} onDistribution={onBeneficiaryDistribution} onExport={onExport} />;
  if (section === "Distribution") return <DistributionPage batches={distributionBatches} query={query} onStatus={onDistributionStatus} onExport={onExport} />;
  return <ReportsPage farmers={farmers} applications={applicationRows} beneficiaries={beneficiaries} batches={distributionBatches} onExport={onExport} />;
}

function StaffTable({ staff }: { staff: StaffAccount[] }) {
  return (
    <>
      <div className="list-summary">
        <div className="summary-item"><span>Staff accounts</span><strong>{staff.length}</strong></div>
        <div className="summary-item"><span>Administrators</span><strong>{staff.filter((member) => member.role === "admin").length}</strong></div>
        <div className="summary-item"><span>Officers / staff</span><strong>{staff.filter((member) => member.role === "staff").length}</strong></div>
        <div className="summary-item"><span>Awaiting first sign-in</span><strong>{staff.filter((member) => member.mustChangePassword).length}</strong></div>
      </div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Staff accounts <span className="result-count">{staff.length}</span></h2><p>Accounts that can access the staff workspace.</p></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>ACCOUNT</th><th>ROLE</th><th>STATUS</th><th>CREATED</th></tr></thead>
          <tbody>{staff.map((member, index) => <tr key={member.id}>
            <td><div className="person-cell"><div className={`person-avatar avatar-${index % 4}`}>{member.email.slice(0, 2).toUpperCase()}</div><div><strong>{member.email}</strong><span>{member.id}</span></div></div></td>
            <td>{member.role === "admin" ? "Administrator" : "Agricultural officer"}</td>
            <td><StatusPill value={member.mustChangePassword ? "Password change required" : "Active"} /></td>
            <td>{member.createdAt}</td>
          </tr>)}</tbody>
        </table>{staff.length === 0 && <EmptyState query />}</div>
      </div>
      <div className="inline-info"><ShieldCheck size={17} /><span>Share each temporary password privately. New accounts must choose a new password at first sign-in.</span></div>
    </>
  );
}

function FarmersTable({ farmers, onVerification, onExport }: {
  farmers: Farmer[];
  onVerification: (id: string, verification: Farmer["verification"]) => void;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("All statuses");
  const filteredFarmers = farmers.filter((farmer) => status === "All statuses" || farmer.verification === status);
  const pageSize = 6;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filteredFarmers.length / pageSize)));
  const pageFarmers = filteredFarmers.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return (
    <>
      <div className="list-summary">
        <div className="summary-item"><span>Total farmers</span><strong>{farmers.length}</strong></div>
        <div className="summary-item"><span>Verified</span><strong>{farmers.filter((farmer) => farmer.verification === "Verified").length}</strong></div>
        <div className="summary-item"><span>Pending verification</span><strong>{farmers.filter((farmer) => farmer.verification === "Pending").length}</strong></div>
        <div className="summary-item"><span>Not verified</span><strong>{farmers.filter((farmer) => farmer.verification === "Not verified").length}</strong></div>
      </div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>All farmers <span className="result-count">{filteredFarmers.length}</span></h2><p>Farmer records registered in Ushongo LGA.</p></div><div className="toolbar-buttons"><select className="select-control" aria-label="Filter farmers by verification" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option>All statuses</option><option>Verified</option><option>Pending</option><option>Not verified</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-farmers.csv", ["Farmer ID", "Name", "Community", "Phone", "Farms", "Verification", "Date added"], filteredFarmers.map((farmer) => [farmer.id, farmer.name, farmer.community, farmer.phone, String(farmer.farms), farmer.verification, farmer.joined]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>FARMER</th><th>COMMUNITY</th><th>PHONE</th><th>FARMS</th><th>VERIFICATION</th><th>DATE ADDED</th><th /></tr></thead>
          <tbody>{pageFarmers.map((farmer, index) => <tr key={farmer.id}>
            <td><div className="person-cell"><div className={`person-avatar avatar-${index % 4}`}>{farmer.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div><div><strong>{farmer.name}</strong><span>{farmer.id}</span></div></div></td>
            <td>{farmer.community}</td><td>{farmer.phone}</td><td>{farmer.farms} {farmer.farms === 1 ? "farm" : "farms"}</td><td><StatusPill value={farmer.verification} /></td><td>{farmer.joined}</td>
            <td><select className="row-select" aria-label={`Change verification for ${farmer.name}`} value={farmer.verification} onChange={(event) => onVerification(farmer.id, event.target.value as Farmer["verification"])}><option>Not verified</option><option>Pending</option><option>Verified</option></select></td>
          </tr>)}</tbody>
        </table>{filteredFarmers.length === 0 && <EmptyState query />}</div>
        <Pagination label="farmers" total={filteredFarmers.length} page={currentPage} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </>
  );
}

function ProgrammesTable({ programmes: programmeRows, search, onStatus, onExport }: {
  programmes: Programme[]; search: string; onStatus: (name: string, status: Programme["status"]) => void; onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("All statuses");
  const searchedRows = programmeRows.filter((programme) => `${programme.name} ${programme.category} ${programme.status}`.toLowerCase().includes(search));
  const rows = searchedRows.filter((programme) => status === "All statuses" || programme.status === status);
  const pageSize = 6;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return (
    <>
      <div className="list-summary programme-summary">
        <div className="summary-item"><span>All programmes</span><strong>{programmeRows.length}</strong></div>
        <div className="summary-item"><span>Currently active</span><strong>{programmeRows.filter((programme) => programme.status === "Active" || programme.status === "Closing soon").length}</strong></div>
        <div className="summary-item"><span>In draft</span><strong>{programmeRows.filter((programme) => programme.status === "Draft").length}</strong></div>
        <div className="summary-item"><span>Total applicants</span><strong>{programmeRows.reduce((total, programme) => total + programme.applicants, 0).toLocaleString()}</strong></div>
      </div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>All programmes <span className="result-count">{rows.length}</span></h2><p>Support initiatives managed by your local government.</p></div><div className="toolbar-buttons"><select className="select-control" aria-label="Filter programmes by status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option>All statuses</option><option>Active</option><option>Closing soon</option><option>Draft</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-programmes.csv", ["Programme", "Category", "Period", "Applicants", "Status"], rows.map((programme) => [programme.name, programme.category, programme.period, String(programme.applicants), programme.status]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>PROGRAMME</th><th>CATEGORY</th><th>APPLICATION PERIOD</th><th>APPLICANTS</th><th>STATUS</th><th /></tr></thead><tbody>
          {pageRows.map((programme, index) => <tr key={programme.name}><td><div className="programme-name-cell"><div className={`programme-row-icon icon-${index % 3}`}><Sprout size={17} /></div><strong>{programme.name}</strong></div></td><td>{programme.category}</td><td>{programme.period}</td><td>{programme.applicants.toLocaleString()}</td><td><StatusPill value={programme.status} /></td><td><select className="row-select" aria-label={`Change status for ${programme.name}`} value={programme.status} onChange={(event) => onStatus(programme.name, event.target.value as Programme["status"])}><option>Draft</option><option>Active</option><option>Closing soon</option></select></td></tr>)}
        </tbody></table>{rows.length === 0 && <EmptyState query />}</div>
        <Pagination label="programmes" total={rows.length} page={currentPage} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </>
  );
}

function ApplicationsTable({ applications: rows, onDecision, onToast }: {
  applications: Application[];
  onDecision: (reference: string, stage: Application["stage"]) => void;
  onToast: (message: string) => void;
}) {
  const [filter, setFilter] = useState("All applications");
  const visibleRows = filter === "All applications" ? rows : rows.filter((item) => item.stage === filter);
  const [page, setPage] = useState(1);
  const pageSize = 6;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(visibleRows.length / pageSize)));
  const pageRows = visibleRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const awaitingReview = rows.filter((application) => application.stage === "Officer review" || application.stage === "Awaiting decision").length;
  const officerReviews = rows.filter((application) => application.stage === "Officer review").length;
  const awaitingDecisions = rows.filter((application) => application.stage === "Awaiting decision").length;
  const completedReviews = rows.filter((application) => application.stage === "Approved" || application.stage === "Returned").length;
  return (
    <>
      <div className="list-summary application-summary">
        <div className="summary-item"><span>Awaiting review</span><strong>{awaitingReview}</strong></div>
        <div className="summary-item"><span>Officer review</span><strong>{officerReviews}</strong></div>
        <div className="summary-item"><span>Awaiting your decision</span><strong>{awaitingDecisions}</strong></div>
        <div className="summary-item"><span>Reviewed</span><strong>{completedReviews}</strong></div>
      </div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Applications <span className="result-count">{visibleRows.length}</span></h2><p>Review applications and record decisions.</p></div>
          <select className="select-control" aria-label="Filter applications by status" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}><option>All applications</option><option>Officer review</option><option>Awaiting decision</option><option>Approved</option><option>Returned</option></select>
        </div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>REFERENCE</th><th>APPLICANT</th><th>PROGRAMME</th><th>SUBMITTED</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>
          {pageRows.map((application, index) => <tr key={application.reference}><td className="ref-cell">{application.reference}</td><td><div className="person-cell"><div className={`person-avatar avatar-${index % 4}`}>{application.farmer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div><div><strong>{application.farmer}</strong><span>{application.farmerId ?? "Farmer applicant"}</span></div></div></td><td>{application.programme}</td><td>{application.submitted}</td><td><StatusPill value={application.stage} /></td><td>{application.stage === "Awaiting decision" ? <div className="decision-actions"><button className="approve-button" onClick={() => onDecision(application.reference, "Approved")}>Approve</button><button className="decline-button" aria-label={`Return ${application.reference}`} onClick={() => onDecision(application.reference, "Returned")}>Return</button></div> : application.stage === "Officer review" ? <button className="approve-button" onClick={() => onDecision(application.reference, "Awaiting decision")}>Recommend</button> : application.stage === "Returned" ? <button className="approve-button" onClick={() => onDecision(application.reference, "Officer review")}>Reopen</button> : <button className="row-arrow" aria-label={`View ${application.reference}`} onClick={() => onToast(`${application.reference}: ${application.stage} · ${application.farmer} · ${application.programme}`)}><ArrowRight size={16} /></button>}</td></tr>)}
        </tbody></table>{visibleRows.length === 0 && <EmptyState query />}</div>
        <Pagination label="applications" total={visibleRows.length} page={currentPage} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </>
  );
}

function BeneficiariesPage({ beneficiaries, query, onDistribution, onExport }: {
  beneficiaries: Beneficiary[];
  query: string;
  onDistribution: (id: string, distribution: Beneficiary["distribution"]) => void;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All beneficiaries");
  const searchedRows = beneficiaries.filter((beneficiary) => `${beneficiary.farmer} ${beneficiary.farmerId} ${beneficiary.programme} ${beneficiary.entitlement}`.toLowerCase().includes(query));
  const rows = searchedRows.filter((beneficiary) => filter === "All beneficiaries" || beneficiary.distribution === filter);
  const pageSize = 6;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Approved beneficiaries</span><strong>{beneficiaries.length}</strong></div><div className="summary-item"><span>Awaiting distribution</span><strong>{beneficiaries.filter((beneficiary) => beneficiary.distribution === "Awaiting distribution").length}</strong></div><div className="summary-item"><span>Support received</span><strong>{beneficiaries.filter((beneficiary) => beneficiary.distribution === "Received").length}</strong></div><div className="summary-item"><span>Programmes</span><strong>{new Set(beneficiaries.map((beneficiary) => beneficiary.programme)).size}</strong></div></div>
      <div className="panel list-panel"><div className="list-toolbar"><div><h2>Beneficiary records <span className="result-count">{rows.length}</span></h2><p>Farmers approved to receive support under active programmes.</p></div><div className="toolbar-buttons"><select className="select-control" aria-label="Filter beneficiaries by distribution" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}><option>All beneficiaries</option><option>Received</option><option>Awaiting distribution</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-beneficiaries.csv", ["Beneficiary ID", "Farmer", "Farmer ID", "Programme", "Approval date", "Entitlement", "Distribution"], rows.map((beneficiary) => [beneficiary.id, beneficiary.farmer, beneficiary.farmerId, beneficiary.programme, beneficiary.approved, beneficiary.entitlement, beneficiary.distribution]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>BENEFICIARY</th><th>PROGRAMME</th><th>APPROVAL DATE</th><th>ENTITLEMENT</th><th>DISTRIBUTION</th><th /></tr></thead><tbody>
          {pageRows.map((beneficiary, index) => <tr key={beneficiary.id}><td><div className="person-cell"><div className={`person-avatar avatar-${index % 4}`}>{beneficiary.farmer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div><div><strong>{beneficiary.farmer}</strong><span>{beneficiary.farmerId}</span></div></div></td><td>{beneficiary.programme}</td><td>{beneficiary.approved}</td><td>{beneficiary.entitlement}</td><td><StatusPill value={beneficiary.distribution} /></td><td><select className="row-select" aria-label={`Update distribution for ${beneficiary.farmer}`} value={beneficiary.distribution} onChange={(event) => onDistribution(beneficiary.id, event.target.value as Beneficiary["distribution"])}><option>Awaiting distribution</option><option>Received</option></select></td></tr>)}
        </tbody></table>{rows.length === 0 && <EmptyState query />}</div><Pagination label="beneficiaries" total={rows.length} page={currentPage} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </>
  );
}

function DistributionPage({ batches, query, onStatus, onExport }: {
  batches: DistributionBatch[];
  query: string;
  onStatus: (id: string, status: DistributionBatch["status"]) => void;
  onExport: typeof downloadCsv;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All batches");
  const searchedRows = batches.filter((batch) => `${batch.name} ${batch.programme} ${batch.location} ${batch.id}`.toLowerCase().includes(query));
  const rows = searchedRows.filter((batch) => filter === "All batches" || batch.status === filter);
  const pageSize = 6;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Recorded batches</span><strong>{batches.length}</strong></div><div className="summary-item"><span>Beneficiaries in batches</span><strong>{batches.reduce((total, batch) => total + batch.beneficiaries, 0)}</strong></div><div className="summary-item"><span>Completed</span><strong>{batches.filter((batch) => batch.status === "Completed").length}</strong></div><div className="summary-item"><span>In progress</span><strong>{batches.filter((batch) => batch.status === "In progress").length}</strong></div></div>
      <div className="panel list-panel"><div className="list-toolbar"><div><h2>Distribution activity <span className="result-count">{rows.length}</span></h2><p>Recorded support delivery across communities.</p></div><div className="toolbar-buttons"><select className="select-control" aria-label="Filter distribution batches by status" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}><option>All batches</option><option>Planned</option><option>In progress</option><option>Completed</option></select><button className="button button-secondary compact" onClick={() => onExport("asms-distribution-batches.csv", ["Batch ID", "Batch", "Programme", "Location", "Beneficiaries", "Status"], rows.map((batch) => [batch.id, batch.name, batch.programme, batch.location, String(batch.beneficiaries), batch.status]))}><Download size={15} />Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>DISTRIBUTION BATCH</th><th>PROGRAMME</th><th>LOCATION</th><th>BENEFICIARIES</th><th>STATUS</th><th /></tr></thead><tbody>
          {pageRows.map((batch) => <tr key={batch.id}><td><div className="person-cell"><div className="distribution-row-icon"><Tractor size={17} /></div><div><strong>{batch.name}</strong><span>Batch {batch.id}</span></div></div></td><td>{batch.programme}</td><td>{batch.location}</td><td>{batch.beneficiaries} farmers</td><td><StatusPill value={batch.status} /></td><td><select className="row-select" aria-label={`Update batch ${batch.name}`} value={batch.status} onChange={(event) => onStatus(batch.id, event.target.value as DistributionBatch["status"])}><option>Planned</option><option>In progress</option><option>Completed</option></select></td></tr>)}
        </tbody></table>{rows.length === 0 && <EmptyState query />}</div><Pagination label="distribution batches" total={rows.length} page={currentPage} pageSize={pageSize} onPageChange={setPage} />
      </div>
      <div className="inline-info"><ShieldCheck size={17} /><span>Distribution records reflect declarations captured by authorized staff. A blockchain anchor verifies the recorded declaration, not physical receipt of goods.</span></div>
    </>
  );
}

function ReportsPage({ farmers, applications, beneficiaries, batches, onExport }: {
  farmers: Farmer[];
  applications: Application[];
  beneficiaries: Beneficiary[];
  batches: DistributionBatch[];
  onExport: typeof downloadCsv;
}) {
  const approvalRate = applications.length ? Math.round(applications.filter((application) => application.stage === "Approved").length / applications.length * 100) : 0;
  const distributionRate = beneficiaries.length ? Math.round(beneficiaries.filter((beneficiary) => beneficiary.distribution === "Received").length / beneficiaries.length * 100) : 0;
  const exportSummary = () => onExport("asms-monthly-summary.csv", ["Metric", "Value"], [
    ["Farmers registered", String(farmers.length)],
    ["Applications", String(applications.length)],
    ["Approved applications", String(applications.filter((application) => application.stage === "Approved").length)],
    ["Beneficiaries", String(beneficiaries.length)],
    ["Beneficiaries who received support", String(beneficiaries.filter((beneficiary) => beneficiary.distribution === "Received").length)],
    ["Distribution batches", String(batches.length)],
  ]);
  return (
    <>
      <div className="report-welcome"><div className="report-welcome-icon"><FileText size={22} /></div><div><h2>Ushongo LGA at a glance</h2><p>Summary of preview programme delivery and farmer participation.</p></div><button className="button button-secondary compact" onClick={exportSummary}><Download size={15} />Export report</button></div>
      <div className="report-grid">
        <div className="panel report-card"><span className="report-label">FARMERS REGISTERED</span><strong>{farmers.length}</strong><span className="report-trend positive">Local preview records</span><div className="mini-chart green-bars">{[36, 45, 39, 57, 48, 65, 54, 72, 60, 82, 71, 94].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div>
        <div className="panel report-card"><span className="report-label">APPLICATION APPROVAL RATE</span><strong>{approvalRate}%</strong><span className="report-trend positive">{applications.filter((application) => application.stage === "Approved").length} approved of {applications.length}</span><div className="mini-chart blue-bars">{[58, 45, 69, 51, 74, 62, 83, 67, 91, 72, 88, 96].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div>
        <div className="panel report-card"><span className="report-label">BENEFICIARY RECEIPT RATE</span><strong>{distributionRate}%</strong><span className="report-trend positive">{beneficiaries.filter((beneficiary) => beneficiary.distribution === "Received").length} received of {beneficiaries.length}</span><div className="mini-chart amber-bars">{[25, 34, 41, 36, 52, 48, 67, 59, 73, 64, 87, 95].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div>
      </div>
      <div className="panel report-activity"><div className="panel-header"><div><h2>Report library</h2><p>Downloadable CSV summaries from the current browser preview.</p></div></div><div className="report-row"><div className="report-file-icon"><FileText size={18} /></div><div><strong>Monthly programme summary</strong><span>Current preview · counts and status totals</span></div><button className="button button-secondary compact" onClick={exportSummary}><Download size={15} />Download CSV</button></div><div className="report-row"><div className="report-file-icon"><Users size={18} /></div><div><strong>Farmer registration report</strong><span>{farmers.length} preview records</span></div><button className="button button-secondary compact" onClick={() => onExport("asms-farmers.csv", ["Farmer ID", "Name", "Community", "Phone", "Farms", "Verification", "Date added"], farmers.map((farmer) => [farmer.id, farmer.name, farmer.community, farmer.phone, String(farmer.farms), farmer.verification, farmer.joined]))}><Download size={15} />Download CSV</button></div></div>
    </>
  );
}

function CreateModal({ section, nextFarmerNumber, nextApplicationNumber, nextDistributionNumber, farmers, programmes, applications, onClose, onCreate }: {
  section: Section; nextFarmerNumber: number; nextApplicationNumber: number; nextDistributionNumber: number;
  farmers: Farmer[]; programmes: Programme[]; applications: Application[]; onClose: () => void;
  onCreate: (record: Farmer | Application | Programme | DistributionBatch | StaffDraft, initialPassword?: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [community, setCommunity] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [farmLocation, setFarmLocation] = useState("");
  const [farmSize, setFarmSize] = useState("");
  const [farmingType, setFarmingType] = useState("");
  const [crops, setCrops] = useState("");
  const [initialPassword, setInitialPassword] = useState("");
  const [confirmInitialPassword, setConfirmInitialPassword] = useState("");
  const [staffRole, setStaffRole] = useState<"staff" | "admin">("staff");
  const [programme, setProgramme] = useState("");
  const [beneficiaryCount, setBeneficiaryCount] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const isFarmer = section === "Farmers";
  const isStaff = section === "Staff";
  const isApplication = section === "Applications";
  const isDistribution = section === "Distribution";
  const title = isFarmer ? "Register a farmer" : isStaff ? "Add a staff account" : isApplication ? "Create an application" : isDistribution ? "Create a distribution batch" : "Create a programme";
  const description = isFarmer ? "Create a farmer account. The farmer must replace this temporary password at first sign-in." : isStaff ? "Provision a staff workspace account. The new user must replace the temporary password at first sign-in." : isApplication ? "Start an application for a registered farmer." : isDistribution ? "Plan a distribution event for an active programme." : "Set up an agricultural support programme.";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isFarmer && (!name.trim() || !email.trim() || !community.trim() || !phone.trim() || !farmLocation.trim() || !farmSize || !farmingType || !crops.trim() || !initialPassword || !confirmInitialPassword)) {
      setError("Complete all required fields before continuing.");
      return;
    }
    if (isStaff) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("Enter a valid staff email address.");
        return;
      }
      if (initialPassword.length < 12 || initialPassword.length > 128) {
        setError("Temporary password must be between 12 and 128 characters.");
        return;
      }
      if (initialPassword !== confirmInitialPassword) {
        setError("Temporary password entries do not match.");
        return;
      }
    }
    if ((isApplication || (!isFarmer && !isStaff && !isDistribution)) && !programme.trim()) {
      setError("Complete all required fields before continuing.");
      return;
    }
    if (isDistribution && (!name.trim() || !community.trim() || Number(beneficiaryCount) < 1)) {
      setError("Complete all required fields before continuing.");
      return;
    }
    let recordToCreate: Farmer | Application | Programme | DistributionBatch | StaffDraft | null = null;
    let passwordToCreate: string | undefined;
    if (isStaff) {
      recordToCreate = { staffRole, email: email.trim().toLowerCase() };
      passwordToCreate = initialPassword;
    } else if (isFarmer) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("Enter a valid farmer email address.");
        return;
      }
      const normalizedPhone = phone.replace(/\D/g, "");
      if (normalizedPhone.length < 10 || normalizedPhone.length > 15) {
        setError("Enter a valid phone number with 10 to 15 digits.");
        return;
      }
      if (farmers.some((farmer) => farmer.phone.replace(/\D/g, "") === normalizedPhone || farmer.name.trim().toLowerCase() === name.trim().toLowerCase() || farmer.email?.toLowerCase() === email.trim().toLowerCase())) {
        setError("A farmer with this name, email or phone number already exists in the preview.");
        return;
      }
      if (initialPassword.length < 6 || initialPassword.length > 8) {
        setError("Temporary password must be between 6 and 8 characters.");
        return;
      }
      if (initialPassword !== confirmInitialPassword) {
        setError("Temporary password entries do not match.");
        return;
      }
      recordToCreate = {
        id: `ASMS-USH-${String(nextFarmerNumber).padStart(6, "0")}`,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        community: community.trim(),
        phone: phone.trim(),
        farms: 1,
        farmLocation: farmLocation.trim(),
        farmSize: Number(farmSize),
        farmingType,
        crops: crops.split(",").map((crop) => crop.trim()).filter(Boolean),
        verification: "Not verified",
        joined: "Today",
      };
      passwordToCreate = initialPassword;
    } else if (isApplication) {
      const selectedFarmer = farmers.find((farmer) => farmer.name === name);
      if (!selectedFarmer) {
        setError("Select a registered farmer.");
        return;
      }
      if (applications.some((application) => (application.farmerId === selectedFarmer.id || application.farmer.toLowerCase() === selectedFarmer.name.toLowerCase()) && application.programme === programme && application.stage !== "Returned")) {
        setError("This farmer already has an application for that programme in the preview.");
        return;
      }
      recordToCreate = { reference: `APP-2026-${String(nextApplicationNumber).padStart(4, "0")}`, farmer: selectedFarmer.name, farmerId: selectedFarmer.id, programme: programme.trim(), submitted: "Just now", stage: "Officer review" };
    } else if (isDistribution) {
      if (!Number.isInteger(Number(beneficiaryCount)) || Number(beneficiaryCount) < 1) {
        setError("Enter a whole number of at least one beneficiary.");
        return;
      }
      recordToCreate = { id: `DST-2026-${String(nextDistributionNumber).padStart(3, "0")}`, name: name.trim(), programme: programme.trim(), location: community.trim(), beneficiaries: Number(beneficiaryCount), status: "Planned" };
    } else {
      if (programmes.some((item) => item.name.trim().toLowerCase() === name.trim().toLowerCase())) {
        setError("A programme with this name already exists in the preview.");
        return;
      }
      recordToCreate = { name: name.trim(), category: programme.trim(), period: "Coming soon", applicants: 0, status: "Draft" };
    }
    if (!recordToCreate) return;
    setError("");
    setSubmitting(true);
    try {
      await onCreate(recordToCreate, passwordToCreate);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The record could not be saved.");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading"><div><div className="modal-icon"><Plus size={19} /></div><h2 id="modal-title">{title}</h2><p>{description}</p></div><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></div>
        <form onSubmit={submit} noValidate>
          {!isStaff && <label>{isFarmer ? "Farmer full name" : isApplication ? "Registered farmer" : isDistribution ? "Batch name" : "Programme name"}
            {isApplication ? <select autoFocus value={name} onChange={(event) => setName(event.target.value)}><option value="">Select a farmer</option>{farmers.map((farmer) => <option key={farmer.id} value={farmer.name}>{farmer.name} · {farmer.id}</option>)}</select>
              : <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder={isFarmer ? "e.g. Aondoakaa Iorfa" : isDistribution ? "e.g. Lessel community distribution" : "e.g. 2026 Seed Support"} />}
          </label>}
          {isStaff && <>
            <label>Email address<input type="email" autoFocus autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@organization.gov.ng" /></label>
            <label>Account role
              <select value={staffRole} onChange={(event) => setStaffRole(event.target.value as "staff" | "admin")}><option value="staff">Agricultural officer (staff)</option><option value="admin">Administrator</option></select>
            </label>
            <label>Temporary password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={initialPassword} onChange={(event) => setInitialPassword(event.target.value)} /><small>12 to 128 characters. The staff member must change it at first sign-in.</small></label>
            <label>Confirm temporary password<input type="password" autoComplete="new-password" value={confirmInitialPassword} onChange={(event) => setConfirmInitialPassword(event.target.value)} /></label>
          </>}
          {isFarmer && <>
            <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="farmer@example.com" /></label>
            <label>Community<input value={community} onChange={(event) => setCommunity(event.target.value)} placeholder="Select or enter community" /></label>
            <label>Phone number<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+234" inputMode="tel" /></label>
            <label>Farm location<input value={farmLocation} onChange={(event) => setFarmLocation(event.target.value)} placeholder="Village or ward" /></label>
            <label>Farm size (hectares)<input type="number" min="0.1" step="0.1" value={farmSize} onChange={(event) => setFarmSize(event.target.value)} placeholder="e.g. 2.5" /></label>
            <label>Farming type<select value={farmingType} onChange={(event) => setFarmingType(event.target.value)}><option value="">Select farming type</option><option>Crop farming</option><option>Livestock farming</option><option>Mixed farming</option><option>Other</option></select></label>
            <label>Crops cultivated<input value={crops} onChange={(event) => setCrops(event.target.value)} placeholder="e.g. maize, cassava" /></label>
            <label>Temporary password<input type="password" autoComplete="new-password" minLength={6} maxLength={8} value={initialPassword} onChange={(event) => setInitialPassword(event.target.value)} /><small>6 to 8 characters. The farmer must change it at first sign-in.</small></label>
            <label>Confirm temporary password<input type="password" autoComplete="new-password" value={confirmInitialPassword} onChange={(event) => setConfirmInitialPassword(event.target.value)} /></label>
          </>}
          {(isApplication || (!isFarmer && !isDistribution && !isStaff)) && <label>{isApplication ? "Programme" : "Category"}{isApplication ? <select value={programme} onChange={(event) => setProgramme(event.target.value)}><option value="">Select a programme</option>{programmes.filter((item) => item.status === "Active" || item.status === "Closing soon").map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select> : <select value={programme} onChange={(event) => setProgramme(event.target.value)}><option value="">Select category</option><option>Fertilizer</option><option>Improved seeds</option><option>Equipment</option><option>Financial support</option></select>}</label>}
          {isDistribution && <><label>Programme<select value={programme} onChange={(event) => setProgramme(event.target.value)}><option value="">Select a programme</option>{programmes.filter((item) => item.status === "Active" || item.status === "Closing soon").map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label><label>Community / location<input value={community} onChange={(event) => setCommunity(event.target.value)} placeholder="e.g. Lessel" /></label><label>Beneficiaries in batch<input type="number" min="1" step="1" value={beneficiaryCount} onChange={(event) => setBeneficiaryCount(event.target.value)} placeholder="e.g. 50" /></label></>}
          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="modal-notice"><ShieldCheck size={15} /><span>{isFarmer ? "Creates a protected farmer account. Share the temporary password with the farmer privately." : isStaff ? "Creates a protected staff account. Share the temporary password privately and record who received it." : "This preview stores information in this browser only. No live government data is changed."}</span></div>
          <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={submitting}><Plus size={16} />{submitting ? "Saving..." : isFarmer ? "Register farmer" : isStaff ? "Create staff account" : isApplication ? "Create application" : isDistribution ? "Create batch" : "Create programme"}</button></div>
        </form>
      </section>
    </div>
  );
}

function StatusPill({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const type = normalized.includes("verified") && !normalized.includes("not") ? "success"
    : normalized.includes("approved") || normalized.includes("completed") || normalized.includes("received") || normalized === "active" ? "success"
    : normalized.includes("pending") || normalized.includes("awaiting") || normalized.includes("review") || normalized.includes("progress") || normalized.includes("closing") ? "warning"
    : normalized.includes("rejected") || normalized.includes("returned") || normalized.includes("not verified") ? "neutral"
    : "neutral";
  return <span className={`status-pill ${type}`}><i />{value}</span>;
}

function Pagination({ label, total, page, pageSize, onPageChange }: {
  label: string; total: number; page: number; pageSize: number; onPageChange: (page: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const firstItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, total);
  return <div className="pagination"><span>Showing <strong>{firstItem}–{lastItem}</strong> of <strong>{total}</strong> {label}</span><div><button className="page-button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft size={16} /></button><span className="page-indicator">Page <strong>{page}</strong> of <strong>{pageCount}</strong></span><button className="page-button" aria-label="Next page" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}><ChevronRight size={16} /></button></div></div>;
}

function SettingsModal({ onClose, onReset }: { onClose: () => void; onReset: () => void }) {
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal-heading"><div><div className="modal-icon"><Settings size={19} /></div><h2 id="settings-title">Preview settings</h2><p>Manage the sample data saved in this browser.</p></div><button className="icon-button" aria-label="Close settings" onClick={onClose}><X size={19} /></button></div>
        <div className="settings-content"><strong>Local preview storage</strong><span>Reset affects only sample staff records saved in this browser. Server-backed farmer accounts and applications are not changed.</span></div>
        {confirmReset && <div className="form-error" role="alert">This will remove local preview changes and restore the original sample records. It will not delete server-backed accounts.</div>}
        <div className="modal-actions"><button className="button button-secondary" onClick={onClose}>Close</button>{confirmReset ? <button className="button button-primary" onClick={onReset}>Reset sample data</button> : <button className="button button-secondary" onClick={() => setConfirmReset(true)}>Reset preview data</button>}</div>
      </section>
    </div>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="modal-heading"><div><div className="modal-icon"><CircleHelp size={19} /></div><h2 id="help-title">ASMS workspace help</h2><p>Quick notes for the protected staff workspace.</p></div><button className="icon-button" aria-label="Close help" onClick={onClose}><X size={19} /></button></div>
        <div className="settings-content"><strong>Using the staff workspace</strong><span>Manage sample programmes and staff preview records here. Farmer accounts and applications are stored by the API; farmer dashboard access is restricted to farmer accounts.</span></div>
        <div className="modal-notice"><ShieldCheck size={15} /><span>SMS, identity verification, and live government data connections are not configured.</span></div>
        <div className="modal-actions"><button className="button button-primary" onClick={onClose}>Got it</button></div>
      </section>
    </div>
  );
}

function EmptyState({ query }: { query: boolean }) {
  return <div className="empty-state"><Search size={20} /><strong>{query ? "No matching records" : "No records yet"}</strong><span>Try adjusting your search or filters.</span></div>;
}

export default App;
