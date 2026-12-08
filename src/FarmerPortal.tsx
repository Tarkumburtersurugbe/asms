import { useEffect, useState, type FormEvent } from "react";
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
  RefreshCw,
  ShieldCheck,
  Sprout,
  UserRound,
} from "lucide-react";
import type { Application, Beneficiary, Complaint, Farmer, Notification, Programme, UploadItem } from "./data";
import type { AuthUser } from "./auth";
import { apiRequest, isAuthUser } from "./auth";

type PortalPage = "Dashboard" | "Programmes" | "My applications" | "Benefits" | "Notices & Files" | "Complaints" | "My farm" | "Notifications";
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
  { page: "Benefits", icon: ShieldCheck },
  { page: "Notices & Files", icon: FolderDown },
  { page: "Complaints", icon: MessageSquareWarning },
  { page: "My farm", icon: MapPin },
  { page: "Notifications", icon: Bell },
];

type FarmerDashboardData = {
  farmer: Farmer;
  applications: Application[];
  programmes: Programme[];
  beneficiaries: Beneficiary[];
  complaints: Complaint[];
  notifications: Notification[];
  notificationHistory?: NotificationDeliveryHistory[];
  uploads?: UploadItem[];
};

type NotificationDeliveryHistory = {
  id: string;
  type: string;
  channel: "sms" | "email" | "assisted";
  status: string;
  subject: string;
  createdAt: string;
};

const pendingStages = new Set(["Submitted", "Under Review", "Recommended", "Officer review", "Awaiting decision"]);

export default function FarmerPortal({
  user,
  onSignedIn,
  onSignedOut,
}: {
  user: AuthUser | null;
  onSignedIn: (user: AuthUser) => void;
  onSignedOut: () => void;
}) {
  const [entryMode, setEntryMode] = useState<EntryMode>("welcome");
  const [page, setPage] = useState<PortalPage>("Dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorNotice, setErrorNotice] = useState("");
  const [dashboard, setDashboard] = useState<FarmerDashboardData | null>(null);
  const [loading, setLoading] = useState(Boolean(user));
  const [loadError, setLoadError] = useState("");

  const loadDashboard = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [farmerDashboard, notificationHistory] = await Promise.all([
        apiRequest<FarmerDashboardData>("/api/farmer/dashboard"),
        apiRequest<{ history: NotificationDeliveryHistory[] }>("/api/farmer/notification-history"),
      ]);
      setDashboard({ ...farmerDashboard, notificationHistory: notificationHistory.history });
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
        onModeChange={setEntryMode}
        onSignedIn={completeSignIn}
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

  const { farmer, applications, programmes, beneficiaries, complaints = [], notifications = [], notificationHistory = [], uploads = [] } = dashboard;
  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const pendingAppCount = applications.filter((a) => pendingStages.has(a.stage)).length;
  const awaitingBenefitCount = beneficiaries.filter((b) => b.distribution === "Awaiting distribution" || b.distribution === "Scheduled").length;

  const markNotifRead = async (id: string) => {
    try {
      await apiRequest(`/api/farmer/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
      setDashboard((d) => d ? { ...d, notifications: d.notifications.map((n) => n.id === id ? { ...n, read: true } : n) } : d);
    } catch {}
  };

  const markAllNotifsRead = async () => {
    try {
      await apiRequest("/api/farmer/notifications/read-all", { method: "PATCH" });
      setDashboard((d) => d ? { ...d, notifications: d.notifications.map((n) => ({ ...n, read: true })) } : d);
    } catch {}
  };

  const openPage = (next: PortalPage) => {
    setPage(next);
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
    <div className="farmer-portal">
      <header className="portal-header">
        <button className="portal-menu-toggle" aria-label="Open menu" onClick={() => setMobileNavOpen(v => !v)}>
          <Menu size={22} />
        </button>
        <a className="portal-brand" href="/farmer" onClick={(e) => { e.preventDefault(); openPage("Dashboard"); }} aria-label="ASMS farmer portal home">
          <span className="portal-brand-mark"><Leaf size={22} /></span>
          <span><strong>ASMS</strong><small>FARMER PORTAL</small></span>
        </a>
        <nav className={`portal-nav ${mobileNavOpen ? "portal-nav-open" : ""}`} aria-label="Farmer portal">
          {portalNavigation.map(({ page: target, icon: Icon }) => (
            <button key={target} className={page === target ? "portal-nav-item active" : "portal-nav-item"} onClick={() => { openPage(target); setMobileNavOpen(false); }}>
              <Icon size={16} /><span>{target}</span>
              {target === "My applications" && pendingAppCount > 0 && <span className="portal-nav-count">{pendingAppCount}</span>}
              {target === "Benefits" && awaitingBenefitCount > 0 && <span className="portal-nav-count">{awaitingBenefitCount}</span>}
              {target === "Notices & Files" && uploads.length > 0 && <span className="portal-nav-count">{uploads.length}</span>}
              {target === "Notifications" && unreadNotifCount > 0 && <span className="portal-nav-count">{unreadNotifCount}</span>}
            </button>
          ))}
        </nav>
        <div className="portal-account">
          <button className="portal-text-button" title="Refresh data" onClick={() => void loadDashboard()} aria-label="Refresh portal data">
            <RefreshCw size={14} />
          </button>
          <button className="portal-signout-button" onClick={() => void handleSignOut()} aria-label="Sign out of farmer portal">
            <LogOut size={16} /><span>Sign out</span>
          </button>
          <button className="portal-account-button" onClick={() => void handleSignOut()} aria-label={`Sign out as ${farmer.name}`}>
            <span className="portal-avatar">{initials(farmer.name)}</span><span className="portal-account-name">{farmer.name.split(" ")[0]}</span>
          </button>
        </div>
      </header>

      <main className="portal-main">
        {notice && <div className="portal-feedback" role="status"><CheckCircle2 size={17} />{notice}</div>}
        {errorNotice && <div className="portal-form-error" style={{ marginTop: 15 }} role="alert">{errorNotice}</div>}
        {page === "Dashboard" && <FarmerOverview farmer={farmer} applications={applications} programmes={programmes} benefits={beneficiaries} uploads={uploads} onNavigate={openPage} onApply={apply} onDownload={downloadAttachment} />}
        {page === "Programmes" && <ProgrammePage farmer={farmer} programmes={programmes} applications={applications} onApply={apply} />}
        {page === "My applications" && <ApplicationsPage applications={applications} onRefresh={() => void loadDashboard()} onWithdraw={withdrawApplication} />}
        {page === "Benefits" && <BenefitsPage beneficiaries={beneficiaries} onConfirm={confirmBenefit} onRefresh={() => void loadDashboard()} />}
        {page === "Notices & Files" && <NoticesPage uploads={uploads} onDownload={downloadAttachment} onRefresh={() => void loadDashboard()} />}
        {page === "Complaints" && <ComplaintsPage complaints={complaints} onSubmit={submitComplaint} />}
        {page === "My farm" && <FarmPage farmer={farmer} onSave={updateFarmer} />}
        {page === "Notifications" && <NotificationsPage notifications={notifications} deliveryHistory={notificationHistory} onRead={markNotifRead} onReadAll={markAllNotifsRead} />}
      </main>
      <footer className="portal-footer">
        <span>ASMS Farmer Portal · Ushongo Local Government Area</span>
      </footer>
    </div>
  );
}

function PortalAccess({
  mode,
  onModeChange,
  onSignedIn,
}: {
  mode: EntryMode;
  onModeChange: (mode: EntryMode) => void;
  onSignedIn: (user: AuthUser) => void;
}) {
  return (
    <div className="farmer-portal portal-access">
      <header className="portal-header access-header">
        <a className="portal-brand" href="/farmer" onClick={(e) => { e.preventDefault(); onModeChange("welcome"); }} aria-label="ASMS farmer portal home">
          <span className="portal-brand-mark"><Leaf size={22} /></span>
          <span><strong>ASMS</strong><small>FARMER PORTAL · USHONGO</small></span>
        </a>
        <div className="portal-access-actions">
          <span>Already registered?</span>
          <button className="portal-text-button" onClick={() => onModeChange(mode === "sign-in" ? "welcome" : "sign-in")}>Sign in <ArrowRight size={15} /></button>
        </div>
      </header>
      <main className="portal-access-main">
        <section className="portal-access-intro">
          <span className="portal-eyebrow"><Sprout size={15} /> AGRICULTURAL SUPPORT MANAGEMENT SYSTEM</span>
          <h1>Your farm.<br /><em>Your support.</em><br />All in one place.</h1>
          <p>Find agricultural support programmes, follow your applications, and keep your farmer and farm details together.</p>
          <div className="portal-access-points">
            <div><CheckCircle2 size={17} /><span>Explore support opportunities in Ushongo</span></div>
            <div><CheckCircle2 size={17} /><span>Track application and verification updates</span></div>
            <div><CheckCircle2 size={17} /><span>Access official LGA circulars &amp; distribution schedules</span></div>
          </div>
          <div className="portal-jurisdiction"><MapPin size={16} /><span>Ushongo LGA <i /> Benue State, Nigeria</span></div>
        </section>
        <section className="portal-access-card">
          {mode === "welcome" && <WelcomePanel onModeChange={onModeChange} />}
          {mode === "sign-in" && <SignInForm onSignedIn={onSignedIn} onModeChange={onModeChange} />}
          {mode === "register" && <RegistrationForm onSignedIn={onSignedIn} onModeChange={onModeChange} />}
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
  // 4 steps: email → email code → phone → phone code → details
  const [step, setStep] = useState<"email" | "email-otp" | "phone" | "phone-otp" | "details">("email");
  const [emailInput, setEmailInput] = useState("");
  const [phoneInput, setPhoneInput] = useState("");
  const [emailVerId, setEmailVerId] = useState("");
  const [phoneVerId, setPhoneVerId] = useState("");
  const [emailOtp, setEmailOtp] = useState("");
  const [phoneOtp, setPhoneOtp] = useState("");
  const [form, setForm] = useState<FarmerFormData>(blankFarmer);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const update = (key: keyof FarmerFormData, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const stepIndex = step === "email" ? 0 : step === "email-otp" ? 1 : step === "phone" ? 2 : step === "phone-otp" ? 3 : 4;

  const sendEmailOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.trim())) {
      setError("Enter a valid email address."); return;
    }
    setError(""); setBusy(true);
    try {
      const r = await apiRequest<{ ok: boolean; verificationId: string }>("/api/verify/email/send", {
        method: "POST", body: JSON.stringify({ email: emailInput.trim().toLowerCase() }),
      });
      setEmailVerId(r.verificationId);
      setForm((f) => ({ ...f, email: emailInput.trim().toLowerCase() }));
      setStep("email-otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code. Check the address and try again.");
    } finally { setBusy(false); }
  };

  const confirmEmailOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (emailOtp.trim().length !== 6) { setError("Enter the 6-digit code from your email."); return; }
    setError(""); setBusy(true);
    try {
      await apiRequest("/api/verify/email/confirm", {
        method: "POST", body: JSON.stringify({ verificationId: emailVerId, code: emailOtp.trim() }),
      });
      setStep("phone");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Incorrect code.");
    } finally { setBusy(false); }
  };

  const sendPhoneOtp = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateNigerianPhone(phoneInput);
    if (!check.valid) { setError(check.message); return; }
    setError(""); setBusy(true);
    try {
      const r = await apiRequest<{ ok: boolean; verificationId: string; phone: string }>("/api/verify/phone/send", {
        method: "POST", body: JSON.stringify({ phone: phoneInput.trim() }),
      });
      setPhoneVerId(r.verificationId);
      setForm((f) => ({ ...f, phone: r.phone }));
      setStep("phone-otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send SMS code.");
    } finally { setBusy(false); }
  };

  const confirmPhoneOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (phoneOtp.trim().length !== 6) { setError("Enter the 6-digit code sent to your phone."); return; }
    setError(""); setBusy(true);
    try {
      await apiRequest("/api/verify/phone/confirm", {
        method: "POST", body: JSON.stringify({ verificationId: phoneVerId, code: phoneOtp.trim() }),
      });
      setStep("details");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Incorrect code.");
    } finally { setBusy(false); }
  };

  const submitRegistration = async (e: FormEvent) => {
    e.preventDefault();
    const crops = form.crops.split(",").map((c) => c.trim()).filter(Boolean);
    if (!form.name.trim() || !form.community.trim() || !form.farmLocation.trim() || !form.farmingType || crops.length === 0 || !form.farmSize || !form.password || !form.confirmPassword) {
      setError("Complete all fields."); return;
    }
    if (form.password.length < 6 || form.password.length > 8) { setError("Password must be 6–8 characters."); return; }
    if (form.password !== form.confirmPassword) { setError("Passwords do not match."); return; }
    setError(""); setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/farmers/register", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email,
          phone: form.phone,
          community: form.community.trim(),
          farmLocation: form.farmLocation.trim(),
          farmSize: Number(form.farmSize),
          farmingType: form.farmingType,
          crops,
          password: form.password,
          emailVerificationId: emailVerId,
          phoneVerificationId: phoneVerId,
        }),
      });
      if (!isAuthUser(result.user) || result.user.role !== "farmer") throw new Error("Account could not be verified.");
      onSignedIn(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally { setBusy(false); }
  };

  const stepLabels = ["Email", "Email code", "Phone", "Phone code", "Your details"];

  return (
    <>
      <div className="portal-card-heading">
        <span className="portal-card-icon"><Sprout size={19} /></span>
        <span className="portal-eyebrow">NEW FARMER REGISTRATION</span>
        <h2>Create your profile</h2>
        <p>{step === "email" ? "Start with your email address."
          : step === "email-otp" ? "Enter the 6-digit code sent to your email."
          : step === "phone" ? "Now verify your phone number."
          : step === "phone-otp" ? "Enter the 6-digit code sent by SMS."
          : "Complete your farm details."}</p>
      </div>

      <div className="portal-steps">
        {stepLabels.map((label, i) => (
          <div key={label} className={`portal-step ${i < stepIndex ? "done" : i === stepIndex ? "active" : ""}`}>
            <span>{i < stepIndex ? "✓" : i + 1}</span>
            <small>{label}</small>
          </div>
        ))}
      </div>

      {step === "email" && (
        <form className="portal-form" onSubmit={sendEmailOtp} noValidate>
          <label>Email address
            <input type="email" autoComplete="email" autoFocus value={emailInput} onChange={(e) => setEmailInput(e.target.value)} placeholder="yourname@example.com" />
            <small>A 6-digit code will be sent to this address. You must be able to receive it.</small>
          </label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Sending code..." : "Send code to my email"} <ArrowRight size={16} /></button>
          <p className="portal-form-switch">Already registered? <button type="button" onClick={() => onModeChange("sign-in")}>Sign in</button></p>
        </form>
      )}

      {step === "email-otp" && (
        <form className="portal-form" onSubmit={confirmEmailOtp} noValidate>
          <label>Email verification code
            <input type="text" autoComplete="one-time-code" inputMode="numeric" maxLength={6} autoFocus value={emailOtp} onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, ""))} placeholder="6-digit code" style={{ letterSpacing: "0.3em", fontSize: "20px", textAlign: "center" }} />
            <small>Code sent to <strong>{emailInput}</strong>. Valid for 15 minutes.</small>
          </label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Verifying..." : "Confirm email code"} <ArrowRight size={16} /></button>
          <p className="portal-form-switch"><button type="button" onClick={() => { setStep("email"); setEmailOtp(""); setError(""); }}>Use a different email</button></p>
        </form>
      )}

      {step === "phone" && (
        <form className="portal-form" onSubmit={sendPhoneOtp} noValidate>
          <div className="portal-verified-email"><CheckCircle2 size={14} /> Email verified: <strong>{form.email}</strong></div>
          <label>Phone number
            <input type="tel" autoComplete="tel" inputMode="tel" autoFocus value={phoneInput} onChange={(e) => setPhoneInput(e.target.value)} placeholder="+234 803 555 0123" />
            <small>A 6-digit code will be sent by SMS. Must be an active Nigerian number.</small>
          </label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Sending SMS..." : "Send code to my phone"} <ArrowRight size={16} /></button>
        </form>
      )}

      {step === "phone-otp" && (
        <form className="portal-form" onSubmit={confirmPhoneOtp} noValidate>
          <label>Phone verification code
            <input type="text" autoComplete="one-time-code" inputMode="numeric" maxLength={6} autoFocus value={phoneOtp} onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, ""))} placeholder="6-digit code" style={{ letterSpacing: "0.3em", fontSize: "20px", textAlign: "center" }} />
            <small>SMS sent to <strong>{form.phone}</strong>. Valid for 15 minutes.</small>
          </label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Verifying..." : "Confirm phone code"} <ArrowRight size={16} /></button>
          <p className="portal-form-switch"><button type="button" onClick={() => { setStep("phone"); setPhoneOtp(""); setError(""); }}>Use a different number</button></p>
        </form>
      )}

      {step === "details" && (
        <form className="portal-form portal-registration-form" onSubmit={submitRegistration} noValidate>
          <div className="portal-verified-email"><CheckCircle2 size={14} /> Email verified: <strong>{form.email}</strong></div>
          <div className="portal-verified-email"><CheckCircle2 size={14} /> Phone verified: <strong>{form.phone}</strong></div>
          <label>Full name<input autoComplete="name" value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Your full name" /></label>
          <div className="portal-form-row">
            <label>Community<input value={form.community} onChange={(e) => update("community", e.target.value)} placeholder="Your community" /></label>
            <label>Farm location<input value={form.farmLocation} onChange={(e) => update("farmLocation", e.target.value)} placeholder="Village or ward" /></label>
          </div>
          <div className="portal-form-row">
            <label>Farm size (hectares)<input type="number" min="0.1" step="0.1" value={form.farmSize} onChange={(e) => update("farmSize", e.target.value)} placeholder="e.g. 2.5" /></label>
            <label>Farming type<select value={form.farmingType} onChange={(e) => update("farmingType", e.target.value)}><option value="">Select type</option><option>Crop farming</option><option>Livestock farming</option><option>Mixed farming</option><option>Other</option></select></label>
          </div>
          <label>Crops cultivated<input value={form.crops} onChange={(e) => update("crops", e.target.value)} placeholder="maize, cassava, rice" /><small>Separate with commas.</small></label>
          <label>Create password<input type="password" autoComplete="new-password" minLength={6} maxLength={8} value={form.password} onChange={(e) => update("password", e.target.value)} /><small>6–8 characters.</small></label>
          <label>Confirm password<input type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(e) => update("confirmPassword", e.target.value)} /></label>
          {error && <div className="portal-form-error" role="alert">{error}</div>}
          <div className="portal-form-note"><ShieldCheck size={15} /><span>Your profile starts as <strong>Not verified</strong>. An authorized officer completes verification.</span></div>
          <button className="portal-primary-submit" type="submit" disabled={busy}>{busy ? "Creating profile..." : "Create farmer profile"} <ArrowRight size={16} /></button>
        </form>
      )}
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

function BenefitsPage({ beneficiaries, onConfirm, onRefresh }: {
  beneficiaries: Beneficiary[];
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
        title="My approved benefits"
        description="View your approved programme entitlements and confirm physical delivery."
        action={<button className="portal-action-button" onClick={onRefresh}>Refresh</button>}
      />
      <section className="portal-section-card portal-table-card">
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

      <section className="portal-tip"><AlertTriangle size={20} /><div><strong>Dual confirmation</strong><span>Only confirm receipt after you physically receive your agricultural inputs or support. Disputed records are flagged for officer follow-up.</span></div></section>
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

function FarmPage({ farmer, onSave }: {
  farmer: Farmer;
  onSave: (farmer: Farmer) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const toForm = (f: Farmer): FarmerFormData => ({
    name: f.name,
    email: f.email ?? "",
    phone: f.phone,
    community: f.community,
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
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const phone = normalizePhone(form.phone);
    const farmSize = Number(form.farmSize);
    if (!form.name.trim() || !form.community.trim() || !form.farmLocation.trim() || !form.farmingType.trim() || !form.farmSize || !form.crops.trim()) {
      setError("Complete each required farm field before saving.");
      return;
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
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
        email: form.email.trim() ? form.email.trim().toLowerCase() : null,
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
          <div className="portal-form-actions"><button type="button" className="portal-cancel-button" onClick={() => { setForm(toForm(farmer)); setEditing(false); setError(""); }}>Cancel</button><button className="portal-primary-submit" type="submit" disabled={saving}>{saving ? "Saving..." : "Save profile"} <CheckCircle2 size={16} /></button></div>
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

function NotificationsPage({ notifications, deliveryHistory, onRead, onReadAll }: {
  notifications: Notification[];
  deliveryHistory: NotificationDeliveryHistory[];
  onRead: (id: string) => void;
  onReadAll: () => void;
}) {
  const unread = notifications.filter((n) => !n.read);
  const read = notifications.filter((n) => n.read);
  return (
    <>
      <PageHeading
        eyebrow="ACCOUNT UPDATES"
        title="Notifications"
        description="Updates about your applications, verification, and complaints from ASMS staff."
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

      <section className="portal-section-card portal-notification-list">
        <div className="portal-section-heading"><div><span className="portal-eyebrow">HISTORY</span><h2>{deliveryHistory.length} SMS / email attempts</h2></div></div>
        {deliveryHistory.map((item) => (
          <div key={item.id} className="portal-notification portal-delivery-history">
            <span className={`portal-programme-icon delivery-channel-${item.channel}`}>{item.channel === "sms" ? <MessageSquareWarning size={17} /> : item.channel === "email" ? <FileText size={17} /> : <CircleHelp size={17} />}</span>
            <div><strong>{item.subject}</strong><small>{item.channel.toUpperCase()} · {item.status === "simulated" ? "Simulated (not sent)" : item.status === "accepted" ? "Accepted by provider; delivery not confirmed" : item.status}</small><span className="portal-notif-time">{item.createdAt}</span></div>
          </div>
        ))}
        <div className="portal-section-heading portal-inapp-history-heading"><div><span className="portal-eyebrow">IN-PORTAL UPDATES</span><h2>{read.length} read</h2></div></div>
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

function validateNigerianPhone(phone: string): { valid: boolean; message: string; normalized: string } {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("234")) {
    if (digits.length !== 13 || !/^[23789]/.test(digits.slice(3, 4))) {
      return { valid: false, message: "Enter a valid Nigerian phone number (e.g. +234 803 555 0123).", normalized: digits };
    }
    return { valid: true, message: "", normalized: `0${digits.slice(3)}` };
  }
  if (digits.startsWith("0")) {
    if (digits.length !== 11 || !/^[7-9]/.test(digits[1])) {
      return { valid: false, message: "Enter a valid Nigerian phone number (e.g. 0803 555 0123).", normalized: digits };
    }
    return { valid: true, message: "", normalized: digits };
  }
  return { valid: false, message: "Enter a valid Nigerian phone number starting with 0 or +234.", normalized: digits };
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join("").toUpperCase() || "FM";
}
