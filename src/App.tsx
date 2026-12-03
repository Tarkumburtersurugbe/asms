import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Bell, BookOpen,
  ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck, DollarSign,
  Download, Ellipsis, FileText, LayoutDashboard, Leaf, LogOut, Menu,
  MessageSquareWarning, Plus, RefreshCw, Search, Settings, ShieldCheck,
  Sprout, Tractor, UserCog, Users, X,
} from "lucide-react";
import FarmerPortal from "./FarmerPortal";
import { apiRequest, type AuthUser, isAuthUser } from "./auth";
import { AuthLoading, ChangePasswordScreen, RoleDenied, StaffSignIn } from "./AuthScreens";
import { downloadCsv } from "./localState";
import {
  sectionDescriptions,
  type Application, type AuditEntry, type Beneficiary, type Budget,
  type Complaint, type DashboardSummary, type DistributionBatch, type Farmer,
  type Notification, type Programme, type Section, type StaffAccount, type StaffDraft,
} from "./data";

const navigation: { label: Section; icon: typeof LayoutDashboard }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Farmers", icon: Users },
  { label: "Staff", icon: UserCog },
  { label: "Programmes", icon: Sprout },
  { label: "Applications", icon: ClipboardCheck },
  { label: "Beneficiaries", icon: ShieldCheck },
  { label: "Distribution", icon: Tractor },
  { label: "Budgets", icon: DollarSign },
  { label: "Complaints", icon: MessageSquareWarning },
  { label: "Notifications", icon: Bell },
  { label: "Audit log", icon: BookOpen },
  { label: "Reports", icon: FileText },
];

type AppData = {
  farmers: Farmer[]; staff: StaffAccount[]; programmes: Programme[];
  applications: Application[]; beneficiaries: Beneficiary[];
  batches: DistributionBatch[]; budgets: Budget[]; complaints: Complaint[];
  notifications: Notification[]; auditLog: AuditEntry[]; summary: DashboardSummary | null;
};
const emptyData: AppData = {
  farmers:[], staff:[], programmes:[], applications:[], beneficiaries:[],
  batches:[], budgets:[], complaints:[], notifications:[], auditLog:[], summary:null,
};

function App() {
  const [workspace, setWorkspace] = useState<"admin"|"farmer">(() =>
    window.location.pathname === "/farmer" ? "farmer" : "admin");
  const [section, setSection] = useState<Section>("Overview");
  const [data, setData] = useState<AppData>(emptyData);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser|null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const toastTimer = useRef<number|undefined>(undefined);
  const searchInput = useRef<HTMLInputElement>(null);
  const dateLabel = new Intl.DateTimeFormat("en-NG",{weekday:"long",month:"long",day:"numeric",year:"numeric"}).format(new Date()).toUpperCase();

  const showToast = (msg: string) => {
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = window.setTimeout(() => setToast(""), 3200);
  };

  const refreshAuth = async () => {
    setAuthLoading(true); setAuthError("");
    try {
      const r = await apiRequest<{user:AuthUser|null}>("/api/auth/session");
      if (r.user !== null && !isAuthUser(r.user)) throw new Error("Invalid session.");
      setAuthUser(r.user);
    } catch (e) { setAuthError(e instanceof Error ? e.message : "Unable to check account."); }
    finally { setAuthLoading(false); }
  };

  const loadAllData = useCallback(async (role: string) => {
    setLoading(true); setLoadError("");
    try {
      const isAdmin = role === "admin";
      const [fR,aR,pR,sR,bR,dR,buR,coR,nR,stR,auR] = await Promise.allSettled([
        apiRequest<{farmers:Farmer[]}>("/api/admin/farmers").catch(()=>({farmers:[]})),
        apiRequest<{applications:Application[]}>("/api/admin/applications").catch(()=>({applications:[]})),
        apiRequest<{programmes:Programme[]}>("/api/admin/programmes").catch(()=>({programmes:[]})),
        apiRequest<DashboardSummary>("/api/admin/summary").catch(()=>null),
        apiRequest<{beneficiaries:Beneficiary[]}>("/api/admin/beneficiaries").catch(()=>({beneficiaries:[]})),
        apiRequest<{batches:DistributionBatch[]}>("/api/admin/distribution-batches").catch(()=>({batches:[]})),
        apiRequest<{budgets:Budget[]}>("/api/admin/budgets").catch(()=>({budgets:[]})),
        apiRequest<{complaints:Complaint[]}>("/api/admin/complaints").catch(()=>({complaints:[]})),
        apiRequest<{notifications:Notification[]}>("/api/admin/notifications").catch(()=>({notifications:[]})),
        isAdmin ? apiRequest<{staff:StaffAccount[]}>("/api/admin/staff").catch(()=>({staff:[]})) : Promise.resolve({staff:[]}),
        isAdmin ? apiRequest<{entries:AuditEntry[]}>("/api/admin/audit").catch(()=>({entries:[]})) : Promise.resolve({entries:[]}),
      ]);
      const v = <T,>(r:PromiseSettledResult<T>,fb:T):T => r.status==="fulfilled"?r.value:fb;
      setData({
        farmers: v(fR,{farmers:[]}).farmers,
        applications: v(aR,{applications:[]}).applications,
        programmes: v(pR,{programmes:[]}).programmes,
        summary: v(sR,null),
        beneficiaries: v(bR,{beneficiaries:[]}).beneficiaries,
        batches: v(dR,{batches:[]}).batches,
        budgets: v(buR,{budgets:[]}).budgets,
        complaints: v(coR,{complaints:[]}).complaints,
        notifications: v(nR,{notifications:[]}).notifications,
        staff: v(stR,{staff:[]}).staff,
        auditLog: v(auR,{entries:[]}).entries,
      });
    } catch (e) { setLoadError(e instanceof Error ? e.message : "Failed to load data."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refreshAuth(); }, []);
  useEffect(() => {
    if (authUser && workspace === "admin" && ["admin","staff"].includes(authUser.role))
      void loadAllData(authUser.role);
  }, [authUser?.id, authUser?.role, workspace, loadAllData]);
  useEffect(() => {
    const h = () => setWorkspace(window.location.pathname === "/farmer" ? "farmer" : "admin");
    window.addEventListener("popstate", h); return () => window.removeEventListener("popstate", h);
  }, []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const editing = t?.isContentEditable || ["INPUT","SELECT","TEXTAREA"].includes(t?.tagName);
      if (e.key === "/" && !editing) { e.preventDefault(); searchInput.current?.focus(); }
      if (e.key === "Escape") searchInput.current?.blur();
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => () => { if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current); }, []);

  const navigate = (s: Section) => { setSection(s); setSearch(""); setMobileNav(false); };
  const signOut = async () => {
    try { await apiRequest<{ok:boolean}>("/api/auth/logout",{method:"POST"}); setAuthUser(null); setData(emptyData); }
    catch (e) { showToast(e instanceof Error ? e.message : "Unable to sign out."); }
  };

  const reviewCount = data.applications.filter((a) => ["Submitted","Under Review","Officer review","Awaiting decision"].includes(a.stage)).length;
  const unreadCount = data.notifications.filter((n) => !n.read).length;
  const openComplaints = data.complaints.filter((c) => c.status==="Open"||c.status==="Escalated").length;
  const canCreate = ["Farmers","Staff","Programmes","Applications","Distribution","Budgets","Complaints"].includes(section) &&
    (!["Farmers","Staff"].includes(section) || authUser?.role === "admin");
  const createLabel: Record<string,string> = {Farmers:"Register farmer",Staff:"Add staff account",Programmes:"Create programme",Applications:"New application",Distribution:"New batch",Budgets:"New budget",Complaints:"File complaint"};

  if (authLoading) return <AuthLoading />;
  if (workspace === "farmer") {
    if (authUser && authUser.role !== "farmer") return <RoleDenied onSignOut={() => setAuthUser(null)} />;
    if (authUser?.mustChangePassword) return <ChangePasswordScreen user={authUser} onChanged={setAuthUser} />;
    return <FarmerPortal user={authUser} onSignedIn={setAuthUser} onSignedOut={() => setAuthUser(null)} />;
  }
  if (authUser?.role === "farmer") return <RoleDenied onSignOut={() => setAuthUser(null)} />;
  if (authUser?.mustChangePassword) return <ChangePasswordScreen user={authUser} onChanged={setAuthUser} />;
  if (!authUser) return <StaffSignIn onSignedIn={setAuthUser} notice={authError ? `Account service error: ${authError}` : undefined} />;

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
          {navigation
            .filter(({label}) => label !== "Staff" || authUser?.role === "admin")
            .filter(({label}) => label !== "Audit log" || authUser?.role === "admin")
            .map(({label, icon: Icon}) => (
              <button key={label} className={`nav-item ${section===label?"active":""}`} onClick={() => navigate(label)}>
                <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
                {label==="Applications" && reviewCount>0 && <span className="nav-count">{reviewCount}</span>}
                {label==="Notifications" && unreadCount>0 && <span className="nav-count">{unreadCount}</span>}
                {label==="Complaints" && openComplaints>0 && <span className="nav-count nav-count-alert">{openComplaints}</span>}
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
            <div className="user-avatar">{authUser.email?.slice(0,2).toUpperCase() ?? "AS"}</div>
            <div className="user-copy"><strong>{authUser.email}</strong><span>{authUser.role==="admin"?"Administrator":"Agricultural officer"}</span></div>
            <button className="icon-button" aria-label="Open settings" onClick={() => setSettingsOpen(true)}><Ellipsis size={19} className="muted-icon" /></button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={21} /></button>
          <div className="breadcrumb"><span>Ushongo LGA</span><ChevronRight size={15} /><strong>{section}</strong></div>
          <div className="topbar-actions">
            <div className="system-status"><span className="status-dot" /> Connected</div>
            <button className="icon-button" title="Refresh" aria-label="Refresh data" onClick={() => void loadAllData(authUser.role)}><RefreshCw size={17} /></button>
            <button className="icon-button notification-button" aria-label={`Notifications${unreadCount>0?` (${unreadCount} unread)`:""}`} onClick={() => navigate("Notifications")}>
              <Bell size={19} />{unreadCount>0 && <i className="notif-dot" />}
            </button>
            <button className="button button-secondary compact" onClick={() => void signOut()}><LogOut size={14} />Sign out</button>
            <div className="top-user-avatar">{authUser.email?.slice(0,2).toUpperCase() ?? "AS"}</div>
          </div>
        </header>
        <div className="page-content">
          {loadError && <div className="load-error-banner" role="alert"><AlertTriangle size={16} /><span>{loadError}</span><button onClick={() => void loadAllData(authUser.role)}>Retry</button></div>}
          <div className="page-heading">
            <div>
              <div className="eyebrow">{dateLabel} <span className="eyebrow-separator">/</span> USHONGO LGA</div>
              <h1>{section==="Overview" ? `Good day, ${authUser.email?.split("@")[0] ?? "administrator"}` : section}</h1>
              <p>{sectionDescriptions[section]}</p>
            </div>
            <div className="heading-actions">
              <div className="search-box">
                <Search size={17} />
                <input ref={searchInput} aria-label="Search current view" placeholder={`Search ${section.toLowerCase()}...`} value={search} onChange={(e) => setSearch(e.target.value)} />
                <kbd>/</kbd>
              </div>
              {canCreate && <button className="button button-primary" onClick={() => setModal(true)}><Plus size={17} />{createLabel[section] ?? "New"}</button>}
              {section==="Overview" && <button className="button button-secondary" onClick={() => downloadCsv("asms-summary.csv",["Metric","Value"],[["Farmers",String(data.summary?.totalFarmers??data.farmers.length)],["Verified",String(data.summary?.verifiedFarmers??data.farmers.filter(f=>f.verification==="Verified").length)],["Active programmes",String(data.summary?.activeProgrammes??data.programmes.filter(p=>p.status==="Active").length)],["Applications",String(data.summary?.totalApplications??data.applications.length)],["Pending",String(data.summary?.pendingApplications??reviewCount)],["Approved",String(data.summary?.approvedApplications??data.applications.filter(a=>a.stage==="Approved").length)],["Beneficiaries",String(data.beneficiaries.length)]])}><Download size={16} /> Export report</button>}
            </div>
          </div>
          {loading
            ? <div className="data-loading" role="status"><RefreshCw size={20} className="spin" /><span>Loading…</span></div>
            : section==="Overview"
              ? <Dashboard data={data} search={search} onNavigate={navigate} />
              : <SectionPage
                  section={section} search={search} data={data}
                  onDecision={async (ref,stage,reason?) => {
                    try {
                      const r = await apiRequest<{application:Application}>(`/api/admin/applications/${encodeURIComponent(ref)}`,{method:"PATCH",body:JSON.stringify({stage,reason})});
                      setData(d=>({...d,
                        applications:d.applications.map(a=>a.reference===ref?r.application:a),
                        beneficiaries:stage==="Approved"&&!d.beneficiaries.some(b=>b.id===`BEN-${ref}`)
                          ?[...d.beneficiaries,{id:`BEN-${ref}`,farmer:r.application.farmer,farmerId:r.application.farmerId??"",programme:r.application.programme,approved:new Date().toLocaleDateString("en-NG",{day:"2-digit",month:"short",year:"numeric"}),entitlement:"Programme entitlement",distribution:"Awaiting distribution"}]
                          :d.beneficiaries,
                      }));
                      showToast(`Application ${ref} → ${stage}.`);
                    } catch (e) { showToast(e instanceof Error?e.message:"Could not update application."); }
                  }}
                  onFarmerVerification={(id,v) => setData(d=>({...d,farmers:d.farmers.map(f=>f.id===id?{...f,verification:v}:f)}))}
                  onBeneficiaryDistribution={(id,dist) => setData(d=>({...d,beneficiaries:d.beneficiaries.map(b=>b.id===id?{...b,distribution:dist}:b)}))}
                  onDistributionStatus={async (id,status) => {
                    try { await apiRequest(`/api/admin/distribution-batches/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({status})}); } catch {}
                    setData(d=>({...d,batches:d.batches.map(b=>b.id===id?{...b,status}:b)}));
                  }}
                  onProgrammeStatus={async (name,status) => {
                    try { await apiRequest(`/api/admin/programmes/${encodeURIComponent(name)}`,{method:"PATCH",body:JSON.stringify({status})}); } catch {}
                    setData(d=>({...d,programmes:d.programmes.map(p=>p.name===name?{...p,status}:p)}));
                  }}
                  onProgrammeDelete={async (name) => {
                    try {
                      await apiRequest(`/api/admin/programmes/${encodeURIComponent(name)}`,{method:"DELETE"});
                      setData(d=>({...d,programmes:d.programmes.filter(p=>p.name!==name)}));
                      showToast(`Programme "${name}" deleted.`);
                    } catch (e) { showToast(e instanceof Error?e.message:"Could not delete programme."); }
                  }}
                  onComplaintStatus={async (id,status) => {
                    try { await apiRequest(`/api/admin/complaints/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({status})}); } catch {}
                    setData(d=>({...d,complaints:d.complaints.map(c=>c.id===id?{...c,status}:c)}));
                  }}
                  onNotificationRead={async (id) => {
                    try { await apiRequest(`/api/admin/notifications/${encodeURIComponent(id)}/read`,{method:"PATCH"}); } catch {}
                    setData(d=>({...d,notifications:d.notifications.map(n=>n.id===id?{...n,read:true}:n)}));
                  }}
                  onToast={showToast} onExport={downloadCsv}
                />
          }
        </div>
      </main>

      {modal && (
        <CreateModal
          section={section}
          nextFarmerNumber={data.farmers.reduce((mx,f)=>Math.max(mx,Number(f.id.split("-")[2]??0)),0)+1}
          nextApplicationNumber={data.applications.reduce((mx,a)=>Math.max(mx,Number(a.reference.split("-")[2]??0)),0)+1}
          nextDistributionNumber={data.batches.length+1}
          farmers={data.farmers} programmes={data.programmes}
          onClose={() => setModal(false)}
          onCreate={async (record, pw) => {
            if ("staffRole" in record) {
              const r = await apiRequest<{staff:StaffAccount}>("/api/admin/staff",{method:"POST",body:JSON.stringify({email:record.email,role:record.staffRole,initialPassword:pw})});
              setData(d=>({...d,staff:[r.staff,...d.staff.filter(s=>s.id!==r.staff.id)]}));
              setModal(false); showToast("Staff account created. Share the temporary password privately."); return;
            }
            if ("phone" in record) {
              const r = await apiRequest<{farmer:Farmer}>("/api/admin/farmers",{method:"POST",body:JSON.stringify({...record,initialPassword:pw})});
              setData(d=>({...d,farmers:[r.farmer,...d.farmers.filter(f=>f.id!==r.farmer.id)]}));
            } else if ("reference" in record) {
              setData(d=>({...d,applications:[record as Application,...d.applications]}));
            } else if ("category" in record && "period" in record) {
              try { await apiRequest("/api/admin/programmes",{method:"POST",body:JSON.stringify(record)}); } catch {}
              setData(d=>({...d,programmes:[record as Programme,...d.programmes]}));
            } else if ("beneficiaries" in record) {
              try {
                const r = await apiRequest<{batch:DistributionBatch}>("/api/admin/distribution-batches",{method:"POST",body:JSON.stringify(record)});
                setData(d=>({...d,batches:[r.batch,...d.batches]}));
              } catch { setData(d=>({...d,batches:[record as DistributionBatch,...d.batches]})); }
            }
            setModal(false);
            showToast(section==="Farmers"?"Farmer registered. Share the temporary password securely.":section==="Programmes"?"Programme created.":section==="Distribution"?"Batch created.":"Record saved.");
          }}
        />
      )}
      {settingsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSettingsOpen(false);}}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="modal-heading"><div><div className="modal-icon"><Settings size={19} /></div><h2 id="settings-title">Settings</h2></div><button className="icon-button" aria-label="Close" onClick={()=>setSettingsOpen(false)}><X size={19} /></button></div>
            <div className="settings-content"><strong>ASMS Staff Workspace</strong><span>Logged in as <strong>{authUser.email}</strong></span></div>
            <div className="modal-actions"><button className="button button-secondary" onClick={()=>setSettingsOpen(false)}>Close</button><button className="button button-primary" onClick={()=>{setSettingsOpen(false);void signOut();}}><LogOut size={15}/>Sign out</button></div>
          </section>
        </div>
      )}
      {helpOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setHelpOpen(false);}}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <div className="modal-heading"><div><div className="modal-icon"><CircleHelp size={19} /></div><h2 id="help-title">Help</h2></div><button className="icon-button" aria-label="Close" onClick={()=>setHelpOpen(false)}><X size={19} /></button></div>
            <div className="settings-content"><strong>ASMS Staff Workspace</strong><span>Manage farmers, programmes, applications, beneficiaries and distribution records.</span></div>
            <div className="modal-notice"><ShieldCheck size={15} /><span>SMS, NIN integration and payment services require authorized integration agreements.</span></div>
            <div className="modal-actions"><button className="button button-primary" onClick={()=>setHelpOpen(false)}>Got it</button></div>
          </section>
        </div>
      )}
      {toast && <div role="status" className="toast"><span className="toast-check">✓</span>{toast}</div>}
    </div>
  );
}


// ─── DASHBOARD ────────────────────────────────────────────────────────────────
function Dashboard({ data, search, onNavigate }: { data: AppData; search: string; onNavigate: (s: Section) => void }) {
  const { farmers, programmes, applications, beneficiaries, batches, summary } = data;
  const activeProgrammes = programmes.filter(p => p.status==="Active"||p.status==="Closing soon");
  const reviewApps = applications.filter(a => ["Submitted","Under Review","Officer review","Awaiting decision"].includes(a.stage));
  const q = search.trim().toLowerCase();
  const visibleApps = reviewApps.filter(a => `${a.farmer} ${a.programme} ${a.reference}`.toLowerCase().includes(q));
  const totalFarmers = summary?.totalFarmers ?? farmers.length;
  const verifiedFarmers = summary?.verifiedFarmers ?? farmers.filter(f=>f.verification==="Verified").length;
  const activeProgrammeCount = summary?.activeProgrammes ?? activeProgrammes.length;
  const pendingCount = summary?.pendingApplications ?? reviewApps.length;
  const approvedCount = summary?.approvedApplications ?? applications.filter(a=>a.stage==="Approved").length;
  const distributedCount = batches.filter(b=>b.status==="Completed").reduce((t,b)=>t+b.beneficiaries,0);
  return (
    <>
      <section className="metrics-grid" aria-label="Key statistics">
        <MetricCard title="Total registered farmers" value={totalFarmers.toLocaleString()} change={`${verifiedFarmers} verified`} caption="in Ushongo LGA" icon={<Users size={18}/>} tone="green" trend="up"/>
        <MetricCard title="Active programmes" value={String(activeProgrammeCount).padStart(2,"0")} change={`${programmes.filter(p=>p.status==="Draft").length} drafts`} caption="agricultural support" icon={<Sprout size={18}/>} tone="lime" trend="up"/>
        <MetricCard title="Applications to review" value={String(pendingCount)} change="Needs review" caption="awaiting staff action" icon={<ClipboardCheck size={18}/>} tone="amber" trend="flat"/>
        <MetricCard title="Beneficiaries approved" value={approvedCount.toLocaleString()} change={`${beneficiaries.filter(b=>b.distribution==="Received").length} received`} caption="programme support" icon={<ShieldCheck size={18}/>} tone="blue" trend="up"/>
      </section>
      <section className="dashboard-grid">
        <div className="panel applications-panel">
          <div className="panel-header"><div><h2>Applications needing attention</h2><p>Keep the review process moving.</p></div><button className="text-button" onClick={()=>onNavigate("Applications")}>View all <ArrowRight size={15}/></button></div>
          <div className="table-scroll"><table><thead><tr><th>APPLICANT</th><th>PROGRAMME</th><th>SUBMITTED</th><th>STATUS</th><th/></tr></thead><tbody>
            {visibleApps.slice(0,4).map((a,i)=>(
              <tr key={a.reference}><td><div className="person-cell"><div className={`person-avatar avatar-${i}`}>{a.farmer.split(" ").map(p=>p[0]).slice(0,2).join("")}</div><div><strong>{a.farmer}</strong><span>{a.reference}</span></div></div></td><td className="programme-cell">{a.programme}</td><td className="date-cell">{a.submitted}</td><td><StatusPill value={a.stage}/></td><td><button className="row-arrow" onClick={()=>onNavigate("Applications")}><ArrowRight size={16}/></button></td></tr>
            ))}
            {visibleApps.length===0 && <tr><td colSpan={5}><EmptyState query={q.length>0}/></td></tr>}
          </tbody></table></div>
          <button className="panel-footer-link" onClick={()=>onNavigate("Applications")}>Go to application review <ArrowRight size={15}/></button>
        </div>
        <div className="panel programme-panel">
          <div className="panel-header"><div><h2>Programme overview</h2><p>Current activity across your LGA.</p></div><button className="icon-button small-more" onClick={()=>onNavigate("Programmes")}><Ellipsis size={19}/></button></div>
          <div className="programme-highlight"><div className="highlight-icon"><Sprout size={18}/></div><div className="highlight-copy"><strong>{activeProgrammes[0]?.name ?? "No active programmes"}</strong><span>{activeProgrammes[0] ? `${activeProgrammes[0].status} · ${activeProgrammes[0].period}` : "Create a programme to get started"}</span></div>{activeProgrammes[0] && <span className="live-pill"><i/> Active</span>}</div>
          <div className="programme-stats"><div><span>Reviewed</span><strong>{applications.filter(a=>["Approved","Rejected"].includes(a.stage)).length}</strong></div><div><span>Approved</span><strong>{approvedCount}</strong></div><div><span>Pending</span><strong>{pendingCount}</strong></div></div>
          <button className="panel-footer-link" onClick={()=>onNavigate("Programmes")}>View programme details <ArrowRight size={15}/></button>
        </div>
      </section>
      <section className="dashboard-grid lower-grid">
        <div className="panel distribution-panel">
          <div className="panel-header"><div><h2>Distribution progress</h2><p>Recorded delivery activity</p></div><button className="icon-button small-more" onClick={()=>onNavigate("Distribution")}><Ellipsis size={19}/></button></div>
          <div className="distribution-total"><strong>{distributedCount}</strong><span>beneficiaries in completed batches</span><span className="trend-tag"><ArrowUpRight size={13}/></span></div>
          <div className="programme-stats"><div><span>Planned</span><strong>{batches.filter(b=>b.status==="Planned").length}</strong></div><div><span>In progress</span><strong>{batches.filter(b=>b.status==="In progress").length}</strong></div><div><span>Completed</span><strong>{batches.filter(b=>b.status==="Completed").length}</strong></div></div>
          <button className="panel-footer-link" onClick={()=>onNavigate("Distribution")}>View distribution records <ArrowRight size={15}/></button>
        </div>
        <div className="panel" style={{padding:"20px"}}>
          <div className="panel-header"><div><h2>Quick access</h2></div></div>
          <div style={{display:"flex",flexDirection:"column",gap:"10px",marginTop:"8px"}}>
            {([["Review pending applications","Applications",pendingCount],["View beneficiaries","Beneficiaries",approvedCount],["Budget overview","Budgets",undefined],["Open complaints","Complaints",data.complaints.filter(c=>c.status==="Open").length]] as [string,Section,number|undefined][]).map(([lbl,sec,cnt])=>(
              <button key={sec} className="quick-access-item" onClick={()=>onNavigate(sec)}><span>{lbl}{cnt!==undefined&&cnt>0?` (${cnt})`:""}</span><ArrowRight size={15}/></button>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

function MetricCard({title,value,change,caption,icon,tone,trend}:{title:string;value:string;change:string;caption:string;icon:React.ReactNode;tone:string;trend:"up"|"flat"}) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}>{icon}</div>
      <div className="metric-title">{title}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-bottom"><span className={`metric-change ${trend}`}>{trend==="up"?<ArrowUpRight size={13}/>:null}{change}</span><span>{caption}</span></div>
      <div className={`metric-sparkline ${tone}`} aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div>
    </article>
  );
}

// ─── SECTION PAGE ─────────────────────────────────────────────────────────────
function SectionPage({section,search,data,onDecision,onFarmerVerification,onBeneficiaryDistribution,onDistributionStatus,onProgrammeStatus,onProgrammeDelete,onComplaintStatus,onNotificationRead,onToast,onExport}:{
  section:Section;search:string;data:AppData;
  onDecision:(ref:string,stage:Application["stage"],reason?:string)=>void;
  onFarmerVerification:(id:string,v:Farmer["verification"])=>void;
  onBeneficiaryDistribution:(id:string,d:Beneficiary["distribution"])=>void;
  onDistributionStatus:(id:string,s:DistributionBatch["status"])=>void;
  onProgrammeStatus:(name:string,s:Programme["status"])=>void;
  onProgrammeDelete:(name:string)=>void;
  onComplaintStatus:(id:string,s:Complaint["status"])=>void;
  onNotificationRead:(id:string)=>void;
  onToast:(msg:string)=>void;
  onExport:typeof downloadCsv;
}) {
  const q = search.trim().toLowerCase();
  const visibleFarmers = useMemo(()=>data.farmers.filter(f=>`${f.name} ${f.id} ${f.community} ${f.phone}`.toLowerCase().includes(q)),[data.farmers,q]);
  const visibleApps = useMemo(()=>data.applications.filter(a=>`${a.farmer} ${a.reference} ${a.programme} ${a.stage}`.toLowerCase().includes(q)),[data.applications,q]);
  if (section==="Staff") return <StaffTable staff={data.staff}/>;
  if (section==="Farmers") return <FarmersTable farmers={visibleFarmers} onVerification={onFarmerVerification} onExport={onExport}/>;
  if (section==="Programmes") return <ProgrammesTable programmes={data.programmes} search={q} onStatus={onProgrammeStatus} onDelete={onProgrammeDelete} onExport={onExport}/>;
  if (section==="Applications") return <ApplicationsTable applications={visibleApps} onDecision={onDecision} onToast={onToast}/>;
  if (section==="Beneficiaries") return <BeneficiariesPage beneficiaries={data.beneficiaries} query={q} onDistribution={onBeneficiaryDistribution} onExport={onExport}/>;
  if (section==="Distribution") return <DistributionPage batches={data.batches} query={q} onStatus={onDistributionStatus} onExport={onExport}/>;
  if (section==="Budgets") return <BudgetsPage budgets={data.budgets} query={q} onExport={onExport}/>;
  if (section==="Complaints") return <ComplaintsPage complaints={data.complaints} query={q} onStatus={onComplaintStatus} onExport={onExport}/>;
  if (section==="Notifications") return <NotificationsPage notifications={data.notifications} onRead={onNotificationRead}/>;
  if (section==="Audit log") return <AuditLogPage entries={data.auditLog} query={q} onExport={onExport}/>;
  return <ReportsPage farmers={data.farmers} applications={data.applications} beneficiaries={data.beneficiaries} batches={data.batches} onExport={onExport}/>;
}

// ─── STAFF TABLE ──────────────────────────────────────────────────────────────
function StaffTable({staff}:{staff:StaffAccount[]}) {
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Staff accounts</span><strong>{staff.length}</strong></div><div className="summary-item"><span>Administrators</span><strong>{staff.filter(s=>s.role==="admin").length}</strong></div><div className="summary-item"><span>Officers</span><strong>{staff.filter(s=>s.role==="staff").length}</strong></div><div className="summary-item"><span>Awaiting first sign-in</span><strong>{staff.filter(s=>s.mustChangePassword).length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Staff accounts <span className="result-count">{staff.length}</span></h2><p>Accounts that can access the staff workspace.</p></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>ACCOUNT</th><th>ROLE</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>
          {staff.map((m,i)=><tr key={m.id}><td><div className="person-cell"><div className={`person-avatar avatar-${i%4}`}>{m.email.slice(0,2).toUpperCase()}</div><div><strong>{m.email}</strong><span>{m.id}</span></div></div></td><td>{m.role==="admin"?"Administrator":"Agricultural officer"}</td><td><StatusPill value={m.mustChangePassword?"Password change required":"Active"}/></td><td>{m.createdAt}</td></tr>)}
        </tbody></table>{staff.length===0 && <EmptyState query={false}/>}</div>
      </div>
      <div className="inline-info"><ShieldCheck size={17}/><span>Share each temporary password privately. New accounts must set a new password at first sign-in.</span></div>
    </>
  );
}

// ─── FARMERS TABLE ────────────────────────────────────────────────────────────
function FarmersTable({farmers,onVerification,onExport}:{farmers:Farmer[];onVerification:(id:string,v:Farmer["verification"])=>void;onExport:typeof downloadCsv}) {
  const [page,setPage]=useState(1);const [status,setStatus]=useState("All statuses");
  const filtered=farmers.filter(f=>status==="All statuses"||f.verification===status);
  const pageSize=8;const cp=Math.min(page,Math.max(1,Math.ceil(filtered.length/pageSize)));
  const pageRows=filtered.slice((cp-1)*pageSize,cp*pageSize);
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total farmers</span><strong>{farmers.length}</strong></div><div className="summary-item"><span>Verified</span><strong>{farmers.filter(f=>f.verification==="Verified").length}</strong></div><div className="summary-item"><span>Pending</span><strong>{farmers.filter(f=>f.verification==="Pending verification").length}</strong></div><div className="summary-item"><span>Not verified</span><strong>{farmers.filter(f=>f.verification==="Not verified").length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>All farmers <span className="result-count">{filtered.length}</span></h2><p>Farmer records registered in Ushongo LGA.</p></div><div className="toolbar-buttons"><select className="select-control" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option>All statuses</option><option>Verified</option><option>Pending verification</option><option>Partially verified</option><option>Not verified</option><option>Rejected</option></select><button className="button button-secondary compact" onClick={()=>onExport("asms-farmers.csv",["Farmer ID","Name","Community","Phone","Verification","Joined"],filtered.map(f=>[f.id,f.name,f.community,f.phone,f.verification,f.joined]))}><Download size={15}/>Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>FARMER</th><th>COMMUNITY</th><th>PHONE</th><th>VERIFICATION</th><th>DATE ADDED</th><th/></tr></thead><tbody>
          {pageRows.map((f,i)=><tr key={f.id}><td><div className="person-cell"><div className={`person-avatar avatar-${i%4}`}>{f.name.split(" ").map(p=>p[0]).slice(0,2).join("")}</div><div><strong>{f.name}</strong><span>{f.id}</span></div></div></td><td>{f.community}</td><td>{f.phone}</td><td><StatusPill value={f.verification}/></td><td>{f.joined}</td><td><select className="row-select" value={f.verification} onChange={e=>onVerification(f.id,e.target.value as Farmer["verification"])}><option>Not verified</option><option>Pending verification</option><option>Partially verified</option><option>Verified</option><option>Rejected</option></select></td></tr>)}
        </tbody></table>{filtered.length===0 && <EmptyState query/>}</div>
        <Pagination label="farmers" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage}/>
      </div>
    </>
  );
}

// ─── PROGRAMMES TABLE ─────────────────────────────────────────────────────────
function ProgrammesTable({programmes:rows,search,onStatus,onDelete,onExport}:{programmes:Programme[];search:string;onStatus:(n:string,s:Programme["status"])=>void;onDelete:(n:string)=>void;onExport:typeof downloadCsv}) {
  const [page,setPage]=useState(1);const [filter,setFilter]=useState("All statuses");
  const [confirmDelete,setConfirmDelete]=useState<string|null>(null);
  const searched=rows.filter(p=>`${p.name} ${p.category} ${p.status}`.toLowerCase().includes(search));
  const filtered=searched.filter(p=>filter==="All statuses"||p.status===filter);
  const pageSize=8;const cp=Math.min(page,Math.max(1,Math.ceil(filtered.length/pageSize)));
  const pageRows=filtered.slice((cp-1)*pageSize,cp*pageSize);
  return (
    <>
      <div className="list-summary programme-summary"><div className="summary-item"><span>All programmes</span><strong>{rows.length}</strong></div><div className="summary-item"><span>Active</span><strong>{rows.filter(p=>p.status==="Active"||p.status==="Closing soon").length}</strong></div><div className="summary-item"><span>Drafts</span><strong>{rows.filter(p=>p.status==="Draft").length}</strong></div><div className="summary-item"><span>Total applicants</span><strong>{rows.reduce((t,p)=>t+p.applicants,0).toLocaleString()}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>All programmes <span className="result-count">{filtered.length}</span></h2><p>Agricultural support initiatives managed by your LGA.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option>All statuses</option><option>Draft</option><option>Pending Authorization</option><option>Published</option><option>Active</option><option>Closing soon</option><option>Closed</option><option>Suspended</option><option>Completed</option></select><button className="button button-secondary compact" onClick={()=>onExport("asms-programmes.csv",["Programme","Category","Period","Applicants","Status"],filtered.map(p=>[p.name,p.category,p.period,String(p.applicants),p.status]))}><Download size={15}/>Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>PROGRAMME</th><th>CATEGORY</th><th>PERIOD</th><th>APPLICANTS</th><th>STATUS</th><th>CHANGE STATUS</th><th/></tr></thead><tbody>
          {pageRows.map((p,i)=>(
            <tr key={p.name}>
              <td><div className="programme-name-cell"><div className={`programme-row-icon icon-${i%3}`}><Sprout size={17}/></div><div><strong>{p.name}</strong>{p.description&&<small style={{display:"block",color:"var(--muted)",fontSize:"11px"}}>{p.description}</small>}</div></div></td>
              <td>{p.category}</td><td>{p.period}</td><td>{p.applicants.toLocaleString()}</td>
              <td><StatusPill value={p.status}/></td>
              <td><select className="row-select" value={p.status} onChange={e=>onStatus(p.name,e.target.value as Programme["status"])}><option>Draft</option><option>Pending Authorization</option><option>Published</option><option>Active</option><option>Closing soon</option><option>Closed</option><option>Suspended</option><option>Completed</option></select></td>
              <td><button className="btn-delete-row" aria-label={`Delete ${p.name}`} title="Delete programme" onClick={()=>setConfirmDelete(p.name)}>✕</button></td>
            </tr>
          ))}
        </tbody></table>{filtered.length===0 && <EmptyState query/>}</div>
        <Pagination label="programmes" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage}/>
      </div>

      {confirmDelete && (
        <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setConfirmDelete(null);}}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="del-prog-title">
            <div className="modal-heading">
              <div><div className="modal-icon decision-reject"><X size={19}/></div><h2 id="del-prog-title">Delete programme</h2><p>Are you sure you want to delete <strong>{confirmDelete}</strong>? This cannot be undone.</p></div>
              <button className="icon-button" aria-label="Close" onClick={()=>setConfirmDelete(null)}><X size={19}/></button>
            </div>
            <div className="modal-notice" style={{borderColor:"#fecaca",background:"#fef2f2",color:"#991b1b"}}><AlertTriangle size={15}/><span>Programmes with active applications cannot be deleted. Set all applications to Rejected or Withdrawn first, or change the programme status to Closed.</span></div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={()=>setConfirmDelete(null)}>Cancel</button>
              <button className="button btn-danger" onClick={()=>{onDelete(confirmDelete);setConfirmDelete(null);}}>Delete programme</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

// ─── APPLICATIONS TABLE ───────────────────────────────────────────────────────
function ApplicationsTable({applications:rows,onDecision,onToast}:{applications:Application[];onDecision:(ref:string,stage:Application["stage"],reason?:string)=>void;onToast:(msg:string)=>void}) {
  const [filter,setFilter]=useState("All applications");const [page,setPage]=useState(1);const pageSize=8;
  const visible=filter==="All applications"?rows:rows.filter(a=>a.stage===filter);
  const cp=Math.min(page,Math.max(1,Math.ceil(visible.length/pageSize)));
  const pageRows=visible.slice((cp-1)*pageSize,cp*pageSize);
  const pending=rows.filter(a=>["Submitted","Under Review","Officer review","Awaiting decision"].includes(a.stage)).length;

  const [modal,setModal]=useState<{ref:string;action:"Approved"|"Rejected"|"Returned for Correction"|null}>({ref:"",action:null});
  const [reason,setReason]=useState("");
  const [deciding,setDeciding]=useState(false);
  const closeModal=()=>{setModal({ref:"",action:null});setReason("");};
  const confirmDecision=async()=>{
    if(!modal.action)return;
    setDeciding(true);
    try{await onDecision(modal.ref,modal.action,reason||undefined);}
    finally{setDeciding(false);closeModal();}
  };

  return (
    <>
      <div className="list-summary application-summary"><div className="summary-item"><span>Pending review</span><strong>{pending}</strong></div><div className="summary-item"><span>Approved</span><strong>{rows.filter(a=>a.stage==="Approved").length}</strong></div><div className="summary-item"><span>Rejected</span><strong>{rows.filter(a=>a.stage==="Rejected").length}</strong></div><div className="summary-item"><span>Total</span><strong>{rows.length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Applications <span className="result-count">{visible.length}</span></h2><p>Review and record decisions on farmer applications.</p></div><select className="select-control" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option>All applications</option><option>Submitted</option><option>Under Review</option><option>Approved</option><option>Waitlisted</option><option>Returned for Correction</option><option>Rejected</option><option>Withdrawn</option></select></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>REFERENCE</th><th>APPLICANT</th><th>PROGRAMME</th><th>SUBMITTED</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>
          {pageRows.map((a,i)=>(
            <tr key={a.reference}>
              <td className="ref-cell">{a.reference}</td>
              <td><div className="person-cell"><div className={`person-avatar avatar-${i%4}`}>{a.farmer.split(" ").map(p=>p[0]).slice(0,2).join("")}</div><div><strong>{a.farmer}</strong><span>{a.farmerId??""}</span></div></div></td>
              <td>{a.programme}</td><td>{a.submitted}</td>
              <td><StatusPill value={a.stage}/></td>
              <td>
                {(a.stage==="Under Review"||a.stage==="Awaiting decision")&&(
                  <div className="decision-actions">
                    <button className="approve-button" onClick={()=>setModal({ref:a.reference,action:"Approved"})}>Approve</button>
                    <button className="decline-button" onClick={()=>setModal({ref:a.reference,action:"Rejected"})}>Reject</button>
                    <button className="waitlist-button" onClick={()=>setModal({ref:a.reference,action:"Returned for Correction"})}>Return</button>
                  </div>
                )}
                {a.stage==="Submitted"&&<button className="approve-button" onClick={()=>onDecision(a.reference,"Under Review")}>Begin review</button>}
                {(a.stage==="Returned for Correction"||a.stage==="Returned")&&<button className="approve-button" onClick={()=>onDecision(a.reference,"Under Review")}>Reopen</button>}
                {["Approved","Rejected","Waitlisted","Withdrawn"].includes(a.stage)&&<button className="row-arrow" onClick={()=>onToast(`${a.reference}: ${a.stage} \u00b7 ${a.farmer}`)}><ArrowRight size={16}/></button>}
              </td>
            </tr>
          ))}
        </tbody></table>{visible.length===0&&<EmptyState query/>}</div>
        <Pagination label="applications" total={visible.length} page={cp} pageSize={pageSize} onPageChange={setPage}/>
      </div>

      {modal.action&&(
        <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeModal();}}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="decision-title">
            <div className="modal-heading">
              <div>
                <div className={`modal-icon ${modal.action==="Approved"?"decision-approve":modal.action==="Rejected"?"decision-reject":"decision-return"}`}>
                  {modal.action==="Approved"?<ShieldCheck size={19}/>:modal.action==="Rejected"?<X size={19}/>:<ArrowRight size={19}/>}
                </div>
                <h2 id="decision-title">{modal.action==="Approved"?"Approve application":modal.action==="Rejected"?"Reject application":"Return for correction"}</h2>
                <p>Application <strong>{modal.ref}</strong> — this decision will notify the farmer immediately.</p>
              </div>
              <button className="icon-button" aria-label="Close" onClick={closeModal}><X size={19}/></button>
            </div>
            <label style={{display:"block",marginBottom:"16px"}}>
              {modal.action==="Approved"?"Note for farmer (optional)":modal.action==="Rejected"?"Reason for rejection":"Correction required"}
              <textarea
                style={{display:"block",width:"100%",marginTop:"6px",padding:"8px 10px",border:"1px solid var(--border)",borderRadius:"7px",fontSize:"13px",lineHeight:"1.5",resize:"vertical",minHeight:"72px",boxSizing:"border-box"}}
                placeholder={modal.action==="Approved"?"e.g. All eligibility criteria met.":modal.action==="Rejected"?"e.g. Farm size does not meet minimum requirement.":"e.g. Please re-submit with updated farm location details."}
                value={reason}
                onChange={e=>setReason(e.target.value)}
              />
            </label>
            <div className="modal-notice"><ShieldCheck size={15}/><span>The farmer will receive a notification with this decision{reason?" and your note.":"."}</span></div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={closeModal}>Cancel</button>
              <button
                className={`button ${modal.action==="Approved"?"button-primary":modal.action==="Rejected"?"btn-danger":"button-secondary"}`}
                onClick={()=>void confirmDecision()}
                disabled={deciding}
              >
                {deciding?"Saving...":modal.action==="Approved"?"Confirm approval":modal.action==="Rejected"?"Confirm rejection":"Confirm — return for correction"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}


// ─── BENEFICIARIES ────────────────────────────────────────────────────────────
function BeneficiariesPage({beneficiaries,query,onDistribution,onExport}:{beneficiaries:Beneficiary[];query:string;onDistribution:(id:string,d:Beneficiary["distribution"])=>void;onExport:typeof downloadCsv}) {
  const [page,setPage]=useState(1);const [filter,setFilter]=useState("All");
  const searched=beneficiaries.filter(b=>`${b.farmer} ${b.farmerId} ${b.programme}`.toLowerCase().includes(query));
  const filtered=searched.filter(b=>filter==="All"||b.distribution===filter);
  const pageSize=8;const cp=Math.min(page,Math.max(1,Math.ceil(filtered.length/pageSize)));
  const pageRows=filtered.slice((cp-1)*pageSize,cp*pageSize);
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Approved</span><strong>{beneficiaries.length}</strong></div><div className="summary-item"><span>Received</span><strong>{beneficiaries.filter(b=>b.distribution==="Received").length}</strong></div><div className="summary-item"><span>Awaiting</span><strong>{beneficiaries.filter(b=>b.distribution==="Awaiting distribution").length}</strong></div><div className="summary-item"><span>Programmes</span><strong>{new Set(beneficiaries.map(b=>b.programme)).size}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Beneficiary records <span className="result-count">{filtered.length}</span></h2><p>Farmers approved to receive support.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option>All</option><option>Awaiting distribution</option><option>Scheduled</option><option>Received</option><option>Disputed</option></select><button className="button button-secondary compact" onClick={()=>onExport("asms-beneficiaries.csv",["ID","Farmer","Farmer ID","Programme","Approved","Entitlement","Distribution"],filtered.map(b=>[b.id,b.farmer,b.farmerId,b.programme,b.approved,b.entitlement,b.distribution]))}><Download size={15}/>Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>BENEFICIARY</th><th>PROGRAMME</th><th>APPROVED</th><th>ENTITLEMENT</th><th>DISTRIBUTION</th><th/></tr></thead><tbody>
          {pageRows.map((b,i)=><tr key={b.id}><td><div className="person-cell"><div className={`person-avatar avatar-${i%4}`}>{b.farmer.split(" ").map(p=>p[0]).slice(0,2).join("")}</div><div><strong>{b.farmer}</strong><span>{b.farmerId}</span></div></div></td><td>{b.programme}</td><td>{b.approved}</td><td>{b.entitlement}</td><td><StatusPill value={b.distribution}/></td><td><select className="row-select" value={b.distribution} onChange={e=>onDistribution(b.id,e.target.value as Beneficiary["distribution"])}><option>Awaiting distribution</option><option>Scheduled</option><option>Received</option><option>Disputed</option></select></td></tr>)}
        </tbody></table>{filtered.length===0&&<EmptyState query/>}</div>
        <Pagination label="beneficiaries" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage}/>
      </div>
    </>
  );
}

// ─── DISTRIBUTION ─────────────────────────────────────────────────────────────
function DistributionPage({batches,query,onStatus,onExport}:{batches:DistributionBatch[];query:string;onStatus:(id:string,s:DistributionBatch["status"])=>void;onExport:typeof downloadCsv}) {
  const [page,setPage]=useState(1);const [filter,setFilter]=useState("All");
  const searched=batches.filter(b=>`${b.name} ${b.programme} ${b.location}`.toLowerCase().includes(query));
  const filtered=searched.filter(b=>filter==="All"||b.status===filter);
  const pageSize=8;const cp=Math.min(page,Math.max(1,Math.ceil(filtered.length/pageSize)));
  const pageRows=filtered.slice((cp-1)*pageSize,cp*pageSize);
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Batches</span><strong>{batches.length}</strong></div><div className="summary-item"><span>Beneficiaries</span><strong>{batches.reduce((t,b)=>t+b.beneficiaries,0)}</strong></div><div className="summary-item"><span>Completed</span><strong>{batches.filter(b=>b.status==="Completed").length}</strong></div><div className="summary-item"><span>In progress</span><strong>{batches.filter(b=>b.status==="In progress").length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Distribution activity <span className="result-count">{filtered.length}</span></h2><p>Recorded support delivery across communities.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option>All</option><option>Planned</option><option>In progress</option><option>Completed</option><option>Cancelled</option></select><button className="button button-secondary compact" onClick={()=>onExport("asms-distribution.csv",["ID","Batch","Programme","Location","Beneficiaries","Status"],filtered.map(b=>[b.id,b.name,b.programme,b.location,String(b.beneficiaries),b.status]))}><Download size={15}/>Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>BATCH</th><th>PROGRAMME</th><th>LOCATION</th><th>BENEFICIARIES</th><th>STATUS</th><th/></tr></thead><tbody>
          {pageRows.map(b=><tr key={b.id}><td><div className="person-cell"><div className="distribution-row-icon"><Tractor size={17}/></div><div><strong>{b.name}</strong><span>{b.id}{b.officer?` · ${b.officer}`:""}</span></div></div></td><td>{b.programme}</td><td>{b.location}</td><td>{b.beneficiaries} farmers</td><td><StatusPill value={b.status}/></td><td><select className="row-select" value={b.status} onChange={e=>onStatus(b.id,e.target.value as DistributionBatch["status"])}><option>Planned</option><option>In progress</option><option>Completed</option><option>Cancelled</option></select></td></tr>)}
        </tbody></table>{filtered.length===0&&<EmptyState query/>}</div>
        <Pagination label="batches" total={filtered.length} page={cp} pageSize={pageSize} onPageChange={setPage}/>
      </div>
    </>
  );
}

// ─── BUDGETS ─────────────────────────────────────────────────────────────────
function BudgetsPage({budgets,query,onExport}:{budgets:Budget[];query:string;onExport:typeof downloadCsv}) {
  const rows=budgets.filter(b=>`${b.programme} ${b.status}`.toLowerCase().includes(query));
  const fmt=(n:number)=>`₦${n.toLocaleString()}`;
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total authorized</span><strong>{fmt(budgets.reduce((s,b)=>s+b.authorizedAmount,0))}</strong></div><div className="summary-item"><span>Approved allocation</span><strong>{fmt(budgets.reduce((s,b)=>s+b.approvedAllocation,0))}</strong></div><div className="summary-item"><span>Disbursed</span><strong>{fmt(budgets.reduce((s,b)=>s+b.disbursed,0))}</strong></div><div className="summary-item"><span>Remaining</span><strong>{fmt(budgets.reduce((s,b)=>s+b.remaining,0))}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Programme budgets <span className="result-count">{rows.length}</span></h2><p>Authorized budgets, allocations and disbursement tracking.</p></div><button className="button button-secondary compact" onClick={()=>onExport("asms-budgets.csv",["Programme","Authorized","Approved Alloc.","Committed","Disbursed","Remaining","Status"],rows.map(b=>[b.programme,String(b.authorizedAmount),String(b.approvedAllocation),String(b.committed),String(b.disbursed),String(b.remaining),b.status]))}><Download size={15}/>Export CSV</button></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>PROGRAMME</th><th>AUTHORIZED</th><th>APPROVED ALLOC.</th><th>COMMITTED</th><th>DISBURSED</th><th>REMAINING</th><th>STATUS</th></tr></thead><tbody>
          {rows.map(b=>{const u=b.approvedAllocation>0?Math.round(b.disbursed/b.approvedAllocation*100):0;return(
            <tr key={b.id}><td><strong>{b.programme}</strong><br/><span className="muted-text">{b.id} · {b.createdAt}</span></td><td>{fmt(b.authorizedAmount)}</td><td>{fmt(b.approvedAllocation)}</td><td>{fmt(b.committed)}</td><td><span>{fmt(b.disbursed)}</span><div className="mini-progress"><div className="mini-progress-fill" style={{width:`${u}%`}}/></div><small>{u}% utilized</small></td><td>{fmt(b.remaining)}</td><td><StatusPill value={b.status}/></td></tr>
          );})}
        </tbody></table>{rows.length===0&&<EmptyState query={query.length>0}/>}</div>
      </div>
    </>
  );
}

// ─── COMPLAINTS ───────────────────────────────────────────────────────────────
function ComplaintsPage({complaints,query,onStatus,onExport}:{complaints:Complaint[];query:string;onStatus:(id:string,s:Complaint["status"])=>void;onExport:typeof downloadCsv}) {
  const [filter,setFilter]=useState("All");
  const rows=complaints.filter(c=>filter==="All"||c.status===filter).filter(c=>`${c.complainant} ${c.subject} ${c.category} ${c.reference}`.toLowerCase().includes(query));
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total</span><strong>{complaints.length}</strong></div><div className="summary-item"><span>Open</span><strong>{complaints.filter(c=>c.status==="Open").length}</strong></div><div className="summary-item"><span>Escalated</span><strong>{complaints.filter(c=>c.status==="Escalated").length}</strong></div><div className="summary-item"><span>Resolved</span><strong>{complaints.filter(c=>c.status==="Resolved"||c.status==="Closed").length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Complaints &amp; reports <span className="result-count">{rows.length}</span></h2><p>Complaints, fraud reports and investigation records.</p></div><div className="toolbar-buttons"><select className="select-control" value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option><option>Open</option><option>Assigned</option><option>Under Investigation</option><option>Escalated</option><option>Resolved</option><option>Closed</option></select><button className="button button-secondary compact" onClick={()=>onExport("asms-complaints.csv",["Reference","Complainant","Subject","Category","Priority","Status","Submitted"],rows.map(c=>[c.reference,c.complainant,c.subject,c.category,c.priority,c.status,c.submitted]))}><Download size={15}/>Export CSV</button></div></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>REFERENCE</th><th>COMPLAINANT</th><th>SUBJECT</th><th>CATEGORY</th><th>PRIORITY</th><th>STATUS</th><th/></tr></thead><tbody>
          {rows.map(c=><tr key={c.id}><td className="ref-cell">{c.reference}<br/><small>{c.submitted}</small></td><td><strong>{c.complainant}</strong></td><td>{c.subject}{c.assignedTo&&<><br/><small>Assigned: {c.assignedTo}</small></>}</td><td>{c.category}</td><td><span className={`priority-badge priority-${c.priority.toLowerCase()}`}>{c.priority}</span></td><td><StatusPill value={c.status}/></td><td><select className="row-select" value={c.status} onChange={e=>onStatus(c.id,e.target.value as Complaint["status"])}><option>Open</option><option>Assigned</option><option>Under Investigation</option><option>Resolved</option><option>Escalated</option><option>Closed</option></select></td></tr>)}
        </tbody></table>{rows.length===0&&<EmptyState query={query.length>0||filter!=="All"}/>}</div>
      </div>
      <div className="inline-info"><AlertTriangle size={17}/><span>Escalated complaints involving LGA administrators or serious misconduct are referred to state-level investigators.</span></div>
    </>
  );
}

// ─── NOTIFICATIONS ────────────────────────────────────────────────────────────
function NotificationsPage({notifications,onRead}:{notifications:Notification[];onRead:(id:string)=>void}) {
  const unread=notifications.filter(n=>!n.read);const read=notifications.filter(n=>n.read);
  const icon=(type:Notification["type"])=>{
    if(type==="success") return <span className="notif-icon notif-success"><ShieldCheck size={16}/></span>;
    if(type==="warning") return <span className="notif-icon notif-warning"><AlertTriangle size={16}/></span>;
    if(type==="action") return <span className="notif-icon notif-action"><ClipboardCheck size={16}/></span>;
    return <span className="notif-icon notif-info"><Bell size={16}/></span>;
  };
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Unread</span><strong>{unread.length}</strong></div><div className="summary-item"><span>Total</span><strong>{notifications.length}</strong></div></div>
      {unread.length>0&&<div className="panel list-panel" style={{marginBottom:"1rem"}}><div className="list-toolbar"><div><h2>Unread <span className="result-count">{unread.length}</span></h2></div></div><div className="notif-list">{unread.map(n=><div key={n.id} className="notif-item notif-unread">{icon(n.type)}<div className="notif-body"><strong>{n.title}</strong><span>{n.message}</span><small>{n.createdAt}</small></div><button className="button button-secondary compact" onClick={()=>onRead(n.id)}>Mark read</button></div>)}</div></div>}
      <div className="panel list-panel"><div className="list-toolbar"><div><h2>Notifications</h2><p>System alerts and activity updates.</p></div></div><div className="notif-list">{read.map(n=><div key={n.id} className="notif-item">{icon(n.type)}<div className="notif-body"><strong>{n.title}</strong><span>{n.message}</span><small>{n.createdAt}</small></div></div>)}{notifications.length===0&&<EmptyState query={false}/>}</div></div>
    </>
  );
}

// ─── AUDIT LOG ────────────────────────────────────────────────────────────────
function AuditLogPage({entries,query,onExport}:{entries:AuditEntry[];query:string;onExport:typeof downloadCsv}) {
  const [page,setPage]=useState(1);
  const rows=entries.filter(e=>`${e.actor} ${e.action} ${e.resource} ${e.detail??""}`.toLowerCase().includes(query));
  const pageSize=10;const cp=Math.min(page,Math.max(1,Math.ceil(rows.length/pageSize)));
  const pageRows=rows.slice((cp-1)*pageSize,cp*pageSize);
  return (
    <>
      <div className="list-summary"><div className="summary-item"><span>Total entries</span><strong>{entries.length}</strong></div><div className="summary-item"><span>Sensitive actions</span><strong>{entries.filter(e=>["APPROVE_APPLICATION","REJECT_APPLICATION","UPDATE_VERIFICATION"].includes(e.action)).length}</strong></div></div>
      <div className="panel list-panel">
        <div className="list-toolbar"><div><h2>Audit log <span className="result-count">{rows.length}</span></h2><p>Traceable record of sensitive actions.</p></div><button className="button button-secondary compact" onClick={()=>onExport("asms-audit-log.csv",["Timestamp","Actor","Role","Action","Resource","Resource ID","Detail"],rows.map(e=>[e.timestamp,e.actor,e.actorRole,e.action,e.resource,e.resourceId??"",e.detail??""]))}>  <Download size={15}/>Export CSV</button></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>TIMESTAMP</th><th>ACTOR</th><th>ACTION</th><th>RESOURCE</th><th>DETAIL</th></tr></thead><tbody>
          {pageRows.map(e=><tr key={e.id}><td className="ref-cell">{e.timestamp}</td><td><strong>{e.actor}</strong><br/><small>{e.actorRole}</small></td><td><code className="action-code">{e.action}</code></td><td>{e.resource}{e.resourceId&&<><br/><small>{e.resourceId}</small></>}</td><td>{e.detail}</td></tr>)}
        </tbody></table>{rows.length===0&&<EmptyState query={query.length>0}/>}</div>
        <Pagination label="entries" total={rows.length} page={cp} pageSize={pageSize} onPageChange={setPage}/>
      </div>
      <div className="inline-info"><ShieldCheck size={17}/><span>The audit log is append-only. Entries cannot be deleted or modified.</span></div>
    </>
  );
}

// ─── REPORTS ──────────────────────────────────────────────────────────────────
function ReportsPage({farmers,applications,beneficiaries,batches,onExport}:{farmers:Farmer[];applications:Application[];beneficiaries:Beneficiary[];batches:DistributionBatch[];onExport:typeof downloadCsv}) {
  const approvalRate=applications.length?Math.round(applications.filter(a=>a.stage==="Approved").length/applications.length*100):0;
  const receiptRate=beneficiaries.length?Math.round(beneficiaries.filter(b=>b.distribution==="Received").length/beneficiaries.length*100):0;
  const exportSummary=()=>onExport("asms-summary.csv",["Metric","Value"],[["Farmers",String(farmers.length)],["Verified",String(farmers.filter(f=>f.verification==="Verified").length)],["Applications",String(applications.length)],["Approved",String(applications.filter(a=>a.stage==="Approved").length)],["Beneficiaries",String(beneficiaries.length)],["Received",String(beneficiaries.filter(b=>b.distribution==="Received").length)],["Batches",String(batches.length)]]);
  return (
    <>
      <div className="report-welcome"><div className="report-welcome-icon"><FileText size={22}/></div><div><h2>Ushongo LGA — programme summary</h2><p>Live figures from the ASMS database.</p></div><button className="button button-secondary compact" onClick={exportSummary}><Download size={15}/>Export report</button></div>
      <div className="report-grid">
        <div className="panel report-card"><span className="report-label">FARMERS REGISTERED</span><strong>{farmers.length}</strong><span className="report-trend positive">{farmers.filter(f=>f.verification==="Verified").length} verified</span></div>
        <div className="panel report-card"><span className="report-label">APPLICATION APPROVAL RATE</span><strong>{approvalRate}%</strong><span className="report-trend positive">{applications.filter(a=>a.stage==="Approved").length} of {applications.length}</span></div>
        <div className="panel report-card"><span className="report-label">BENEFICIARY RECEIPT RATE</span><strong>{receiptRate}%</strong><span className="report-trend positive">{beneficiaries.filter(b=>b.distribution==="Received").length} received</span></div>
      </div>
      <div className="panel report-activity">
        <div className="panel-header"><div><h2>Report library</h2><p>Downloadable CSV exports.</p></div></div>
        <div className="report-row"><div className="report-file-icon"><FileText size={18}/></div><div><strong>Programme summary</strong><span>All key metrics</span></div><button className="button button-secondary compact" onClick={exportSummary}><Download size={15}/>Download CSV</button></div>
        <div className="report-row"><div className="report-file-icon"><Users size={18}/></div><div><strong>Farmer registration report</strong><span>{farmers.length} records</span></div><button className="button button-secondary compact" onClick={()=>onExport("asms-farmers.csv",["Farmer ID","Name","Community","Phone","Verification","Joined"],farmers.map(f=>[f.id,f.name,f.community,f.phone,f.verification,f.joined]))}><Download size={15}/>Download CSV</button></div>
        <div className="report-row"><div className="report-file-icon"><ClipboardCheck size={18}/></div><div><strong>Applications report</strong><span>{applications.length} records</span></div><button className="button button-secondary compact" onClick={()=>onExport("asms-applications.csv",["Reference","Farmer","Programme","Submitted","Status"],applications.map(a=>[a.reference,a.farmer,a.programme,a.submitted,a.stage]))}><Download size={15}/>Download CSV</button></div>
      </div>
    </>
  );
}

// ─── CREATE MODAL ─────────────────────────────────────────────────────────────
function CreateModal({section,nextFarmerNumber,nextApplicationNumber,nextDistributionNumber,farmers,programmes,onClose,onCreate}:{
  section:Section;nextFarmerNumber:number;nextApplicationNumber:number;nextDistributionNumber:number;
  farmers:Farmer[];programmes:Programme[];
  onClose:()=>void;
  onCreate:(record:Farmer|Application|Programme|DistributionBatch|StaffDraft,pw?:string)=>Promise<void>;
}) {
  const [name,setName]=useState("");const [community,setCommunity]=useState("");const [email,setEmail]=useState("");
  const [phone,setPhone]=useState("");const [farmLocation,setFarmLocation]=useState("");const [farmSize,setFarmSize]=useState("");
  const [farmingType,setFarmingType]=useState("");const [crops,setCrops]=useState("");
  const [pw,setPw]=useState("");const [confirmPw,setConfirmPw]=useState("");
  const [staffRole,setStaffRole]=useState<"staff"|"admin">("staff");
  const [programme,setProgramme]=useState("");const [beneficiaryCount,setBeneficiaryCount]=useState("");
  const [error,setError]=useState("");const [submitting,setSubmitting]=useState(false);
  const isFarmer=section==="Farmers";const isStaff=section==="Staff";const isApp=section==="Applications";const isDist=section==="Distribution";
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();setError("");
    let record:Farmer|Application|Programme|DistributionBatch|StaffDraft|null=null;let password:string|undefined;
    if(isStaff){
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())){setError("Enter a valid email.");return;}
      if(pw.length<12){setError("Temporary password must be at least 12 characters.");return;}
      if(pw!==confirmPw){setError("Passwords do not match.");return;}
      record={staffRole,email:email.trim().toLowerCase()};password=pw;
    } else if(isFarmer){
      if(!name.trim()||!email.trim()||!phone.trim()||!community.trim()||!farmLocation.trim()||!farmSize||!farmingType||!crops.trim()||!pw){setError("Complete all fields.");return;}
      if(pw.length<6||pw.length>8){setError("Farmer password must be 6–8 characters.");return;}
      if(pw!==confirmPw){setError("Passwords do not match.");return;}
      record={id:`ASMS-USH-${String(nextFarmerNumber).padStart(6,"0")}`,name:name.trim(),email:email.trim().toLowerCase(),community:community.trim(),phone:phone.trim(),farms:1,farmLocation:farmLocation.trim(),farmSize:Number(farmSize),farmingType,crops:crops.split(",").map(c=>c.trim()).filter(Boolean),verification:"Not verified",joined:"Today"};
      password=pw;
    } else if(isApp){
      const sf=farmers.find(f=>f.name===name);if(!sf){setError("Select a registered farmer.");return;}
      record={reference:`APP-${new Date().getFullYear()}-${String(nextApplicationNumber).padStart(4,"0")}`,farmer:sf.name,farmerId:sf.id,programme:programme.trim(),submitted:"Just now",stage:"Submitted"};
    } else if(isDist){
      if(!name.trim()||!programme||!community.trim()||Number(beneficiaryCount)<1){setError("Complete all fields.");return;}
      record={id:`DST-${new Date().getFullYear()}-${String(nextDistributionNumber).padStart(3,"0")}`,name:name.trim(),programme,location:community.trim(),beneficiaries:Number(beneficiaryCount),status:"Planned"};
    } else {
      if(!name.trim()||!programme){setError("Complete all fields.");return;}
      record={name:name.trim(),category:programme as Programme["category"],period:"Coming soon",applicants:0,status:"Draft"};
    }
    if(!record) return;
    setSubmitting(true);
    try{await onCreate(record,password);}
    catch(err){setError(err instanceof Error?err.message:"Could not save record.");}
    finally{setSubmitting(false);}
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading"><div><div className="modal-icon"><Plus size={19}/></div><h2 id="modal-title">{isStaff?"Add staff account":isFarmer?"Register farmer":isApp?"New application":isDist?"New batch":"Create programme"}</h2></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19}/></button></div>
        <form onSubmit={submit} noValidate>
          {!isStaff&&<label>{isFarmer?"Full name":isApp?"Registered farmer":isDist?"Batch name":"Programme name"}{isApp?<select autoFocus value={name} onChange={e=>setName(e.target.value)}><option value="">Select a farmer</option>{farmers.map(f=><option key={f.id} value={f.name}>{f.name} · {f.id}</option>)}</select>:<input autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder={isFarmer?"e.g. Aondoakaa Iorfa":isDist?"e.g. Lessel distribution":"e.g. 2026 Seed Support"}/>}</label>}
          {isStaff&&<><label>Email address<input type="email" autoFocus autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@organization.gov.ng"/></label><label>Account role<select value={staffRole} onChange={e=>setStaffRole(e.target.value as "staff"|"admin")}><option value="staff">Agricultural officer</option><option value="admin">Administrator</option></select></label><label>Temporary password<input type="password" value={pw} onChange={e=>setPw(e.target.value)}/><small>At least 12 characters.</small></label><label>Confirm password<input type="password" value={confirmPw} onChange={e=>setConfirmPw(e.target.value)}/></label></>}
          {isFarmer&&<><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Community<input value={community} onChange={e=>setCommunity(e.target.value)}/></label><label>Phone number<input value={phone} onChange={e=>setPhone(e.target.value)} inputMode="tel"/></label><label>Farm location<input value={farmLocation} onChange={e=>setFarmLocation(e.target.value)}/></label><label>Farm size (ha)<input type="number" min="0.1" step="0.1" value={farmSize} onChange={e=>setFarmSize(e.target.value)}/></label><label>Farming type<select value={farmingType} onChange={e=>setFarmingType(e.target.value)}><option value="">Select type</option><option>Crop farming</option><option>Livestock farming</option><option>Mixed farming</option><option>Other</option></select></label><label>Crops cultivated<input value={crops} onChange={e=>setCrops(e.target.value)} placeholder="maize, cassava"/></label><label>Temporary password<input type="password" minLength={6} maxLength={8} value={pw} onChange={e=>setPw(e.target.value)}/><small>6–8 characters.</small></label><label>Confirm password<input type="password" value={confirmPw} onChange={e=>setConfirmPw(e.target.value)}/></label></>}
          {(isApp||(!isFarmer&&!isDist&&!isStaff))&&<label>{isApp?"Programme":"Category"}{isApp?<select value={programme} onChange={e=>setProgramme(e.target.value)}><option value="">Select a programme</option>{programmes.filter(p=>p.status==="Active"||p.status==="Closing soon").map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select>:<select value={programme} onChange={e=>setProgramme(e.target.value)}><option value="">Select category</option><option>Fertilizer</option><option>Improved seeds</option><option>Equipment</option><option>Financial support</option></select>}</label>}
          {isDist&&<><label>Programme<select value={programme} onChange={e=>setProgramme(e.target.value)}><option value="">Select a programme</option>{programmes.filter(p=>p.status==="Active"||p.status==="Closing soon").map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></label><label>Community / location<input value={community} onChange={e=>setCommunity(e.target.value)}/></label><label>Beneficiaries in batch<input type="number" min="1" value={beneficiaryCount} onChange={e=>setBeneficiaryCount(e.target.value)}/></label></>}
          {error&&<div className="form-error" role="alert">{error}</div>}
          <div className="modal-notice"><ShieldCheck size={15}/><span>{isFarmer||isStaff?"Share the temporary password privately. The user must change it at first sign-in.":"Changes are saved to the ASMS database."}</span></div>
          <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={submitting}><Plus size={16}/>{submitting?"Saving...":isStaff?"Create staff account":isFarmer?"Register farmer":isApp?"Create application":isDist?"Create batch":"Create programme"}</button></div>
        </form>
      </section>
    </div>
  );
}

// ─── SHARED COMPONENTS ────────────────────────────────────────────────────────
function StatusPill({value}:{value:string}) {
  const n=value.toLowerCase();
  const type=n.includes("verified")&&!n.includes("not")&&!n.includes("partial")?"success"
    :n.includes("approved")||n.includes("completed")||n.includes("received")||n==="active"||n==="published"?"success"
    :n.includes("pending")||n.includes("awaiting")||n.includes("review")||n.includes("progress")||n.includes("closing")||n.includes("submitted")||n.includes("assigned")?"warning"
    :n.includes("rejected")||n.includes("not verified")||n.includes("escalated")||n.includes("cancelled")||n.includes("suspended")?"neutral"
    :"neutral";
  return <span className={`status-pill ${type}`}><i/>{value}</span>;
}

function Pagination({label,total,page,pageSize,onPageChange}:{label:string;total:number;page:number;pageSize:number;onPageChange:(p:number)=>void}) {
  const pageCount=Math.max(1,Math.ceil(total/pageSize));
  const first=total===0?0:(page-1)*pageSize+1;const last=Math.min(page*pageSize,total);
  return <div className="pagination"><span>Showing <strong>{first}–{last}</strong> of <strong>{total}</strong> {label}</span><div><button className="page-button" aria-label="Previous page" disabled={page<=1} onClick={()=>onPageChange(page-1)}><ChevronLeft size={16}/></button><span className="page-indicator">Page <strong>{page}</strong> of <strong>{pageCount}</strong></span><button className="page-button" aria-label="Next page" disabled={page>=pageCount} onClick={()=>onPageChange(page+1)}><ChevronRight size={16}/></button></div></div>;
}

function EmptyState({query}:{query:boolean|undefined}) {
  return <div className="empty-state"><Search size={20}/><strong>{query?"No matching records":"No records yet"}</strong><span>{query?"Try adjusting your search or filters.":"Records will appear here once added."}</span></div>;
}

export default App;
