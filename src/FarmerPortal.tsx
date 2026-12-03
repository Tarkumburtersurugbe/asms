import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  CircleHelp,
  ClipboardList,
  FileText,
  Leaf,
  LogIn,
  MapPin,
  ShieldCheck,
  Sprout,
  UserRound,
} from "lucide-react";
import type { Application, Beneficiary, Farmer, Notification, Programme } from "./data";
import type { AuthUser } from "./auth";
import { apiRequest, isAuthUser } from "./auth";

type PortalPage = "Dashboard" | "Programmes" | "My applications" | "My farm" | "Notifications";
type EntryMode = "welcome" | "sign-in" | "register";

type FarmerFormData = {
  name: string;
  email: string;
  phone: string;
  community: string;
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
  community: "",
  farmLocation: "",
  farmSize: "",
  farmingType: "",
  crops: "",
  password: "",
  confirmPassword: "",
};

const portalNavigation: { page: PortalPage; icon: typeof Leaf }[] = [
  { page: "Dashboard", icon: Sprout },
  { page: "Programmes", icon: ClipboardList },
  { page: "My applications", icon: FileText },
  { page: "My farm", icon: MapPin },
  { page: "Notifications", icon: Bell },
];

type FarmerDashboardData = {
  farmer: Farmer;
  applications: Application[];
  programmes: Programme[];
  beneficiaries: Beneficiary[];
  notifications: Notification[];
};

export default function FarmerPortal({ user, onSignedIn, onSignedOut }: {
  user: AuthUser | null;
  onSignedIn: (user: AuthUser) => void;
  onSignedOut: () => void;
}) {
  const [entryMode, setEntryMode] = useState<EntryMode>("welcome");
  const [page, setPage] = useState<PortalPage>("Dashboard");
  const [notice, setNotice] = useState("");
  const [dashboard, setDashboard] = useState<FarmerDashboardData | null>(null);
  const [loading, setLoading] = useState(Boolean(user));
  const [loadError, setLoadError] = useState("");

  const loadDashboard = async () => {
    setLoading(true);
    setLoadError("");
    try {
      setDashboard(await apiRequest<FarmerDashboardData>("/api/farmer/dashboard"));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load your farmer dashboard.");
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
    onSignedIn(signedInUser);
  };

  const handleSignOut = async () => {
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
      setDashboard(null);
      setEntryMode("welcome");
      onSignedOut();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  };

  const updateFarmer = async (updatedFarmer: Farmer) => {
    const result = await apiRequest<{ farmer: Farmer }>("/api/farmer/profile", {
      method: "PUT",
      body: JSON.stringify(updatedFarmer),
    });
    setDashboard((current) => current ? { ...current, farmer: result.farmer } : current);
  };

  const apply = async (programme: string) => {
    try {
      const result = await apiRequest<{ application: Application }>("/api/farmer/applications", {
        method: "POST",
        body: JSON.stringify({ programme }),
      });
      setDashboard((current) => current ? { ...current, applications: [result.application, ...current.applications] } : current);
      setNotice(`Your application for ${programme} has been submitted.`);
      setPage("My applications");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to submit your application.");
    }
  };

  if (!user) {
    return (
      <PortalAccess
        mode={entryMode}
        onModeChange={setEntryMode}
        onSignedIn={completeSignIn}
      />
    );
  }

  if (loading) return <div className="portal-loading" role="status">Loading your secure farmer dashboard...</div>;
  if (loadError || !dashboard) return <div className="portal-loading portal-load-error" role="alert"><strong>Dashboard unavailable</strong><span>{loadError || "Your farmer profile could not be loaded."}</span><button onClick={() => void loadDashboard()}>Try again</button></div>;

  const { farmer, applications, programmes, beneficiaries, notifications = [] } = dashboard;
  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  const markNotifRead = async (id: string) => {
    try {
      await apiRequest(`/api/farmer/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
      setDashboard((d) => d ? { ...d, notifications: d.notifications.map((n) => n.id === id ? { ...n, read: true } : n) } : d);
    } catch {}
  };

  const openPage = (next: PortalPage) => {
    setPage(next);
    setNotice("");
  };

  return (
    <div className="farmer-portal">
      <header className="portal-header">
        <a className="portal-brand" href="/farmer" aria-label="ASMS farmer portal home">
          <span className="portal-brand-mark"><Leaf size={22} /></span>
          <span><strong>ASMS</strong><small>FARMER PORTAL · USHONGO</small></span>
        </a>
        <nav className="portal-nav" aria-label="Farmer portal">
          {portalNavigation.map(({ page: target, icon: Icon }) => (
            <button key={target} className={page === target ? "portal-nav-item active" : "portal-nav-item"} onClick={() => openPage(target)}>
              <Icon size={16} /><span>{target}</span>
              {target === "My applications" && applications.filter((a) => ["Under Review", "Submitted"].includes(a.stage)).length > 0 && (
                <span className="portal-nav-count">{applications.filter((a) => ["Under Review", "Submitted"].includes(a.stage)).length}</span>
              )}
              {target === "Notifications" && unreadNotifCount > 0 && <span className="portal-nav-count">{unreadNotifCount}</span>}
            </button>
          ))}
        </nav>
        <div className="portal-account">
          <span className="portal-online"><i /> Farmer account</span>
          <button className="portal-account-button" onClick={() => void handleSignOut()}>
            <span className="portal-avatar">{initials(farmer.name)}</span><span className="portal-account-name">{farmer.name.split(" ")[0]}</span><span className="portal-signout">Sign out</span>
          </button>
        </div>
      </header>

      <main className="portal-main">
        {notice && <div className="portal-feedback" role="status"><CheckCircle2 size={17} />{notice}</div>}
        {page === "Dashboard" && <FarmerOverview farmer={farmer} applications={applications} programmes={programmes} benefits={beneficiaries} onNavigate={openPage} onApply={apply} />}
        {page === "Programmes" && <ProgrammePage farmer={farmer} programmes={programmes} applications={applications} onApply={apply} />}
        {page === "My applications" && <ApplicationsPage applications={applications} onRefresh={() => void loadDashboard()} />}
        {page === "My farm" && <FarmPage farmer={farmer} onSave={updateFarmer} />}
        {page === "Notifications" && <NotificationsPage notifications={notifications} onRead={markNotifRead} />}
      </main>
      <footer className="portal-footer"><span>ASMS · Ushongo Local Government Area</span></footer>
    </div>
  );
}

function PortalAccess({ mode, onModeChange, onSignedIn }: {
  mode: EntryMode;
  onModeChange: (mode: EntryMode) => void;
  onSignedIn: (user: AuthUser) => void;
}) {
  return (
    <div className="farmer-portal portal-access">
      <header className="portal-header access-header">
        <a className="portal-brand" href="/farmer" aria-label="ASMS farmer portal home">
          <span className="portal-brand-mark"><Leaf size={22} /></span>
          <span><strong>ASMS</strong><small>FARMER PORTAL · USHONGO</small></span>
        </a>
        <div className="portal-access-actions"><span>Already registered?</span><button className="portal-text-button" onClick={() => onModeChange(mode === "sign-in" ? "welcome" : "sign-in")}>Sign in <ArrowRight size={15} /></button></div>
      </header>
      <main className="portal-access-main">
        <section className="portal-access-intro">
          <span className="portal-eyebrow"><Sprout size={15} /> AGRICULTURAL SUPPORT MANAGEMENT SYSTEM</span>
          <h1>Your farm.<br /><em>Your support.</em><br />All in one place.</h1>
          <p>Find agricultural support programmes, follow your applications, and keep your farmer and farm details together.</p>
          <div className="portal-access-points">
            <div><CheckCircle2 size={17} /><span>Explore support opportunities in Ushongo</span></div>
            <div><CheckCircle2 size={17} /><span>Track application and verification updates</span></div>
            <div><CheckCircle2 size={17} /><span>Manage your farmer and farm information</span></div>
          </div>
          <div className="portal-jurisdiction"><MapPin size={16} /><span>Ushongo LGA <i /> Benue State, Nigeria</span></div>
        </section>
        <section className="portal-access-card">
          {mode === "welcome" && <WelcomePanel onModeChange={onModeChange} />}
          {mode === "sign-in" && <SignInForm onSignedIn={onSignedIn} onModeChange={onModeChange} />}
          {mode === "register" && <RegistrationForm onSignedIn={onSignedIn} onModeChange={onModeChange} />}
        </section>
      </main>
      <footer className="portal-footer access-footer"><span>ASMS · Ushongo Local Government Area</span></footer>
    </div>
  );
}

function WelcomePanel({ onModeChange }: {
  onModeChange: (mode: EntryMode) => void;
}) {
  return (
    <>
      <div className="portal-card-heading"><span className="portal-card-icon"><UserRound size={19} /></span><span className="portal-eyebrow">WELCOME TO YOUR PORTAL</span><h2>Get started</h2><p>Sign in to your account or create a farmer profile.</p></div>
      <div className="portal-access-options">
        <button className="portal-primary-action" onClick={() => onModeChange("sign-in")}><span><strong>Sign in</strong><small>Use your email or Farmer ID and password</small></span><ArrowRight size={18} /></button>
        <button className="portal-secondary-action" onClick={() => onModeChange("register")}><span><strong>Create a farmer profile</strong><small>Register your details and farm information</small></span><ArrowRight size={18} /></button>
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
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></label>
        {error && <div className="portal-form-error" role="alert">{error}</div>}
        <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Signing in..." : "Continue to my portal"} <ArrowRight size={16} /></button>
      </form>
      <p className="portal-form-switch">New to ASMS? <button onClick={() => onModeChange("register")}>Create a farmer profile</button></p>
    </>
  );
}

function RegistrationForm({ onSignedIn, onModeChange }: {
  onSignedIn: (user: AuthUser) => void;
  onModeChange: (mode: EntryMode) => void;
}) {
  const [form, setForm] = useState<FarmerFormData>(blankFarmer);
  const [error, setError] = useState("");
  const update = (key: keyof FarmerFormData, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const crops = form.crops.split(",").map((crop) => crop.trim()).filter(Boolean);
    if (!form.name.trim() || !form.email.trim() || !normalizePhone(form.phone) || !form.community.trim() || !form.farmLocation.trim() || !form.farmingType.trim() || crops.length === 0 || !form.farmSize || !form.password || !form.confirmPassword) {
      setError("Complete each field before creating your profile.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (form.password.length < 6 || form.password.length > 8) {
      setError("Choose a password between 6 and 8 characters.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("The password entries do not match.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/farmers/register", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          email: form.email.trim().toLowerCase(),
          phone: form.phone,
          community: form.community,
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
  return (
    <>
      <div className="portal-card-heading"><span className="portal-card-icon"><Sprout size={19} /></span><span className="portal-eyebrow">NEW FARMER REGISTRATION</span><h2>Create your profile</h2><p>Register your contact and farm details to get started.</p></div>
      <form className="portal-form portal-registration-form" onSubmit={submit} noValidate>
        <label>Full name<input autoComplete="name" value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="Your full name" /></label>
        <label>Email address<input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} placeholder="you@example.com" /></label>
        <div className="portal-form-row">
          <label>Phone number<input autoComplete="tel" inputMode="tel" value={form.phone} onChange={(event) => update("phone", event.target.value)} placeholder="+234 ..." /></label>
          <label>Community<input value={form.community} onChange={(event) => update("community", event.target.value)} placeholder="Your community" /></label>
        </div>
        <div className="portal-form-row">
          <label>Farm location<input value={form.farmLocation} onChange={(event) => update("farmLocation", event.target.value)} placeholder="Village or ward" /></label>
          <label>Farm size (hectares)<input type="number" min="0.1" step="0.1" value={form.farmSize} onChange={(event) => update("farmSize", event.target.value)} placeholder="e.g. 2.5" /></label>
        </div>
        <label>Farming type<select value={form.farmingType} onChange={(event) => update("farmingType", event.target.value)}><option value="">Select farming type</option><option>Crop farming</option><option>Livestock farming</option><option>Mixed farming</option><option>Other</option></select></label>
        <label>Crops cultivated<input value={form.crops} onChange={(event) => update("crops", event.target.value)} placeholder="Separate crops with commas, e.g. maize, cassava" /><small>List the main crops you grow.</small></label>
        <label>Create password<input type="password" autoComplete="new-password" minLength={6} maxLength={8} value={form.password} onChange={(event) => update("password", event.target.value)} /><small>Use 6 to 8 characters.</small></label>
        <label>Confirm password<input type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(event) => update("confirmPassword", event.target.value)} /></label>
        {error && <div className="portal-form-error" role="alert">{error}</div>}
        <div className="portal-form-note"><ShieldCheck size={15} /><span>Your profile starts as <strong>Not verified</strong>. Verification is completed by an authorized officer. NIN capture requires an authorized verification process and is not enabled.</span></div>
        <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Creating profile..." : "Create farmer profile"} <ArrowRight size={16} /></button>
      </form>
      <p className="portal-form-switch">Already registered? <button onClick={() => onModeChange("sign-in")}>Sign in</button></p>
    </>
  );
}

function FarmerOverview({ farmer, applications, programmes, benefits, onNavigate, onApply }: {
  farmer: Farmer;
  applications: Application[];
  programmes: Programme[];
  benefits: Beneficiary[];
  onNavigate: (page: PortalPage) => void;
  onApply: (programme: string) => void;
}) {
  const completionFields = [farmer.name, farmer.phone, farmer.community, farmer.farmLocation, farmer.farmSize, farmer.farmingType, farmer.crops?.length];
  const completion = Math.round(completionFields.filter(Boolean).length / completionFields.length * 100);
  const availableProgrammes = programmes.filter((programme) => programme.status === "Active" || programme.status === "Closing soon");
  const pendingCount = applications.filter((application) => application.stage === "Officer review" || application.stage === "Awaiting decision").length;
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
        <Metric title="Support received" value={String(benefits.filter((item) => item.distribution === "Received").length)} icon={<Sprout size={18} />} detail={`${benefits.length} approved benefit records`} tone="peach" />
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
            const applied = applications.some((application) => application.programme === programme.name && application.stage !== "Returned");
            return <div className="portal-mini-programme" key={programme.name}><span className="portal-programme-icon"><Sprout size={17} /></span><div><strong>{programme.name}</strong><small>{programme.category} · {programme.period}</small></div><button aria-label={`Apply for ${programme.name}`} disabled={applied} onClick={() => onApply(programme.name)}>{applied ? "Applied" : "Apply"}</button></div>;
          })}
          {availableProgrammes.length === 0 && <EmptyMessage icon={<Sprout size={20} />} title="No open programmes" text="Please check again later." />}
        </section>
      </div>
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
  const availableProgrammes = programmes.filter((programme) => programme.status === "Active" || programme.status === "Closing soon");
  return (
    <>
      <PageHeading eyebrow="AGRICULTURAL SUPPORT" title="Available programmes" description="Review open support opportunities and submit an application." />
      <div className="portal-programme-list">
        {availableProgrammes.map((programme) => {
          const existing = applications.find((application) => application.programme === programme.name && application.stage !== "Returned");
          return <article className="portal-programme-card" key={programme.name}>
            <span className="portal-programme-icon large"><Sprout size={20} /></span>
            <div className="portal-programme-info"><span className="portal-programme-label">{programme.category} <i /> {programme.status}</span><h2>{programme.name}</h2><p><MapPin size={14} /> Ushongo LGA <i /> {programme.period}</p><small>Eligibility and final selection are determined using the published programme rules and reviewed by authorized staff.</small></div>
            <button className={existing ? "portal-apply-button applied" : "portal-apply-button"} disabled={Boolean(existing)} onClick={() => onApply(programme.name)}>{existing ? "Application submitted" : "Apply now"}{!existing && <ArrowRight size={15} />}</button>
          </article>;
        })}
        {availableProgrammes.length === 0 && <div className="portal-section-card"><EmptyMessage icon={<Sprout size={20} />} title="No open programmes" text="There are no active support opportunities at the moment." /></div>}
      </div>
      {farmer.verification !== "Verified" && <section className="portal-tip warning"><CircleHelp size={20} /><div><strong>Your verification is {farmer.verification.toLowerCase()}</strong><span>You can browse open programmes. An authorized officer may need to verify your farmer record before an application is approved.</span></div></section>}
    </>
  );
}

function ApplicationsPage({ applications, onRefresh }: { applications: Application[]; onRefresh: () => void }) {
  const pending = applications.filter((a) => ["Submitted", "Under Review", "Officer review", "Awaiting decision"].includes(a.stage));
  const decided = applications.filter((a) => !["Submitted", "Under Review", "Officer review", "Awaiting decision"].includes(a.stage));
  return (
    <>
      <PageHeading
        eyebrow="APPLICATION TRACKING"
        title="My applications"
        description="Follow your requests from submission through staff review and final decision."
        action={<button className="portal-action-button" onClick={onRefresh}>Refresh status</button>}
      />

      {pending.length > 0 && (
        <section className="portal-section-card portal-table-card">
          <div className="portal-section-heading"><div><span className="portal-eyebrow">IN PROGRESS</span><h2>{pending.length} pending</h2></div></div>
          {pending.map((application) => <ApplicationRow key={application.reference} application={application} detailed />)}
        </section>
      )}

      <section className="portal-section-card portal-table-card">
        <div className="portal-section-heading"><div><span className="portal-eyebrow">ALL APPLICATIONS</span><h2>{applications.length} record{applications.length === 1 ? "" : "s"}</h2></div></div>
        {applications.length === 0
          ? <EmptyMessage icon={<ClipboardList size={20} />} title="No applications yet" text="Applications you submit will appear here." />
          : decided.map((application) => <ApplicationRow key={application.reference} application={application} detailed />)
        }
      </section>
    </>
  );
}

function FarmPage({ farmer, onSave }: {
  farmer: Farmer;
  onSave: (farmer: Farmer) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FarmerFormData>(() => ({
    name: farmer.name,
    email: farmer.email ?? "",
    phone: farmer.phone,
    community: farmer.community,
    farmLocation: farmer.farmLocation ?? "",
    farmSize: farmer.farmSize ? String(farmer.farmSize) : "",
    farmingType: farmer.farmingType ?? "",
    crops: farmer.crops?.join(", ") ?? "",
    password: "",
    confirmPassword: "",
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const phone = normalizePhone(form.phone);
    const farmSize = Number(form.farmSize);
    if (!form.name.trim() || !form.email.trim() || !form.community.trim() || !form.farmLocation.trim() || !form.farmingType.trim() || !form.farmSize || !form.crops.trim()) {
      setError("Complete each farm and contact field before saving.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (phone.length < 10 || phone.length > 15 || !Number.isFinite(farmSize) || farmSize <= 0) {
      setError("Check that your phone number and farm size are valid.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onSave({
        ...farmer,
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        community: form.community.trim(),
        farmLocation: form.farmLocation.trim(),
        farmSize,
        farmingType: form.farmingType.trim(),
        crops: form.crops.split(",").map((crop) => crop.trim()).filter(Boolean),
        farms: Math.max(farmer.farms, 1),
      });
      setEditing(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update your farmer profile.");
    } finally {
      setSaving(false);
    }
  };
  const update = (key: keyof FarmerFormData, value: string) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <>
      <PageHeading eyebrow="FARMER PROFILE" title="My farm and profile" description="Keep your contact and farm information current for programme reviews." action={!editing ? <button className="portal-action-button" onClick={() => setEditing(true)}>Edit my details</button> : undefined} />
      <section className="portal-profile-card">
        <div className="portal-profile-top"><span className="portal-profile-avatar">{initials(farmer.name)}</span><div><span className="portal-eyebrow">FARMER ID</span><h2>{farmer.name}</h2><p>{farmer.id} <i /> Registered {farmer.joined}</p></div><StatusBadge value={farmer.verification} /></div>
        {editing ? <form className="portal-form portal-edit-form" onSubmit={save} noValidate>
          <div className="portal-form-row"><label>Full name<input value={form.name} onChange={(event) => update("name", event.target.value)} /></label><label>Email address<input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} /></label></div>
          <label>Phone number<input inputMode="tel" value={form.phone} onChange={(event) => update("phone", event.target.value)} /></label>
          <div className="portal-form-row"><label>Community<input value={form.community} onChange={(event) => update("community", event.target.value)} /></label><label>Farm location<input value={form.farmLocation} onChange={(event) => update("farmLocation", event.target.value)} /></label></div>
          <div className="portal-form-row"><label>Farm size (hectares)<input type="number" min="0.1" step="0.1" value={form.farmSize} onChange={(event) => update("farmSize", event.target.value)} /></label><label>Farming type<input value={form.farmingType} onChange={(event) => update("farmingType", event.target.value)} /></label></div>
          <label>Crops cultivated<input value={form.crops} onChange={(event) => update("crops", event.target.value)} /><small>Separate crop names with commas.</small></label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <div className="portal-form-actions"><button type="button" className="portal-cancel-button" onClick={() => { setEditing(false); setError(""); }}>Cancel</button><button className="portal-primary-submit" type="submit" disabled={saving}>{saving ? "Saving..." : "Save profile"} <CheckCircle2 size={16} /></button></div>
        </form> : <div className="portal-profile-details">
          <ProfileField label="Email address" value={farmer.email || "Not provided"} />
          <ProfileField label="Phone number" value={farmer.phone} />
          <ProfileField label="Community" value={`${farmer.community}, Ushongo LGA`} />
          <ProfileField label="Farm location" value={farmer.farmLocation || "Not provided"} />
          <ProfileField label="Farm size" value={farmer.farmSize ? `${farmer.farmSize} hectares` : "Not provided"} />
          <ProfileField label="Farming type" value={farmer.farmingType || "Not provided"} />
          <div className="portal-profile-field"><span>Crops cultivated</span><div className="portal-crop-tags">{farmer.crops?.length ? farmer.crops.map((crop) => <span key={crop}>{crop}</span>) : <strong>Not provided</strong>}</div></div>
        </div>}
      </section>
      <section className="portal-tip"><ShieldCheck size={20} /><div><strong>Verification: {farmer.verification}</strong><span>Verification outcomes are recorded by authorized agricultural officers. This portal does not perform NIN or physical farm verification.</span></div></section>
    </>
  );
}

function NotificationsPage({ notifications, onRead }: {
  notifications: Notification[];
  onRead: (id: string) => void;
}) {
  const unread = notifications.filter((n) => !n.read);
  const read = notifications.filter((n) => n.read);
  return (
    <>
      <PageHeading eyebrow="ACCOUNT UPDATES" title="Notifications" description="Updates about your applications and account from ASMS staff." />

      {unread.length > 0 && (
        <section className="portal-section-card portal-notification-list">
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

      <section className="portal-section-card portal-notification-list">
        <div className="portal-section-heading"><div><span className="portal-eyebrow">ALL NOTIFICATIONS</span><h2>{notifications.length} total</h2></div></div>
        {notifications.length === 0
          ? <EmptyMessage icon={<Bell size={20} />} title="No notifications yet" text="Updates from ASMS staff will appear here." />
          : read.map((n) => (
              <div key={n.id} className="portal-notification">
                <span className={`portal-programme-icon notif-${n.type}`}>
                  {n.type === "success" ? <CheckCircle2 size={17} /> : n.type === "warning" ? <CircleHelp size={17} /> : <Bell size={17} />}
                </span>
                <div><strong>{n.title}</strong><small>{n.message}</small><span className="portal-notif-time">{n.createdAt}</span></div>
                <StatusBadge value={n.type === "success" ? "Approved" : n.type === "warning" ? "Attention" : "Info"} />
              </div>
            ))
        }
      </section>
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

function ApplicationRow({ application, detailed = false }: { application: Application; detailed?: boolean }) {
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
      <StatusBadge value={status} />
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
  const tone = normalized.includes("verified") && !normalized.includes("not") || normalized.includes("approved") || normalized.includes("received") ? "good"
    : normalized.includes("review") || normalized.includes("pending") || normalized.includes("awaiting") ? "pending"
    : normalized.includes("not verified") || normalized.includes("returned") ? "neutral"
    : "neutral";
  return <span className={`portal-status ${tone}`}><i />{value}</span>;
}

function farmerStatus(stage: Application["stage"]): string {
  if (stage === "Submitted") return "Submitted";
  if (stage === "Under Review" || stage === "Officer review") return "Under review";
  if (stage === "Awaiting decision") return "Awaiting decision";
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
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}
