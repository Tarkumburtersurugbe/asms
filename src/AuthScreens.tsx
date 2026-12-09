import { useState, type FormEvent } from "react";
import { ArrowRight, KeyRound, ShieldCheck, Sprout } from "lucide-react";
import type { AuthUser } from "./auth";
import { apiRequest, isAuthUser } from "./auth";

export function StaffSignIn({
  onSignedIn,
  needsAdminSetup = false,
  onAdminSetupComplete,
  notice,
}: {
  onSignedIn: (user: AuthUser) => void;
  needsAdminSetup?: boolean;
  onAdminSetupComplete?: () => void;
  notice?: string;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authMode, setAuthMode] = useState<"register" | "login">(needsAdminSetup ? "register" : "login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isRegistration = authMode === "register" && needsAdminSetup;

  const submitSignIn = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ accountType: "staff", identifier: email, password }),
      });
      if (!isAuthUser(result.user) || !["admin", "staff"].includes(result.user.role)) {
        throw new Error("This sign-in is for authorized staff accounts.");
      }
      onSignedIn(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Staff sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const submitInitialAdmin = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (password.length < 12 || password.length > 128) {
      setError("Administrator password must be between 12 and 128 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The password entries do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/auth/setup-admin", {
        method: "POST",
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      if (!isAuthUser(result.user) || result.user.role !== "admin") {
        throw new Error("Unable to verify the administrator account.");
      }
      onAdminSetupComplete?.();
      onSignedIn(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Initial administrator setup failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <header className="auth-brand" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
          <span className="auth-brand-mark"><Sprout size={20} /></span>
          <span style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <strong>ASMS</strong>
            <small>ADMINISTRATION PORTAL</small>
          </span>
        </div>
      </header>
      <main className="auth-card">
        <div className="auth-icon"><ShieldCheck size={20} /></div>
        <div className="auth-mode-switch" aria-label="Admin account options">
          <button
            className={`auth-mode-button${authMode === "register" ? " active" : ""}`}
            type="button"
            aria-pressed={authMode === "register"}
            disabled={!needsAdminSetup}
            onClick={() => { setAuthMode("register"); setError(""); }}
          >
            Register
          </button>
          <button
            className={`auth-mode-button${authMode === "login" ? " active" : ""}`}
            type="button"
            aria-pressed={authMode === "login"}
            onClick={() => { setAuthMode("login"); setError(""); }}
          >
            Login
          </button>
        </div>
        {!needsAdminSetup && (
          <p className="auth-mode-notice" role="status">
            Initial administrator registration is closed. Contact an administrator for account access.
          </p>
        )}
        <span className="auth-eyebrow">{isRegistration ? "FIRST-RUN SETUP" : "AUTHORIZED STAFF ONLY"}</span>
        <h1>{isRegistration ? "Create administrator account" : "Staff sign in"}</h1>
        <p>
          {isRegistration
            ? "No administrator account exists yet. Create the primary Ushongo LGA Administrator account to begin."
            : "Sign in with your administrator-provisioned credentials to access the ASMS administration workspace."}
        </p>
        {notice && <div className="auth-error" role="alert" style={{ marginTop: 14 }}>{notice} You can still sign in below.</div>}

        {isRegistration ? (
          <form className="auth-form" onSubmit={submitInitialAdmin}>
            <label>
              Administrator email
              <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@ushongo.gov.ng" />
            </label>
            <label>
              Password
              <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="12 to 128 characters" />
              <small>Use 12 to 128 characters. Keep these credentials private.</small>
            </label>
            <label>
              Confirm password
              <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter password" />
            </label>
            {error && <div className="auth-error" role="alert">{error}</div>}
            <button className="auth-submit" type="submit" disabled={busy}>
              {busy ? "Creating administrator..." : "Claim administrator account"} <ArrowRight size={16} />
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={submitSignIn}>
            <label>Email address<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@ushongo.gov.ng" /></label>
            <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></label>
            {error && <div className="auth-error" role="alert">{error}</div>}
            <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"} <ArrowRight size={16} /></button>
          </form>
        )}

        <p className="auth-footnote">
          <KeyRound size={14} />{" "}
          {isRegistration
            ? "This initial setup locks automatically once the first administrator account is created."
            : "Staff accounts must be provisioned by the LGA system administrator."}
        </p>
      </main>
      <footer className="auth-footer">ASMS · Ushongo Local Government Area</footer>
    </div>
  );
}

export function ChangePasswordScreen({ user, onChanged }: { user: AuthUser; onChanged: (user: AuthUser) => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isFarmer = user.role === "farmer";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ user: AuthUser }>("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!isAuthUser(result.user)) throw new Error("The updated account could not be verified.");
      onChanged(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Password update failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <header className="auth-brand">
        <span className="auth-brand-mark"><Sprout size={20} /></span>
        <span><strong>ASMS</strong><small>ACCOUNT SECURITY</small></span>
      </header>
      <main className="auth-card">
        <div className="auth-icon"><KeyRound size={20} /></div>
        <span className="auth-eyebrow">ONE-TIME PASSWORD UPDATE</span>
        <h1>Choose a new password</h1>
        <p>Your administrator provided a temporary password. Replace it before continuing.</p>
        <form className="auth-form" onSubmit={submit}>
          <label>Temporary password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
          <label>New password<input type="password" autoComplete="new-password" minLength={isFarmer ? 6 : 12} maxLength={isFarmer ? 8 : 128} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><small>Use {isFarmer ? "6 to 8" : "12 to 128"} characters.</small></label>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Updating..." : "Update password"} <ArrowRight size={16} /></button>
        </form>
      </main>
      <footer className="auth-footer">ASMS · Account security</footer>
    </div>
  );
}

export function RoleDenied({
  onSignOut,
}: {
  onSignOut: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signOut = async () => {
    setBusy(true);
    setError("");
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
      onSignOut();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sign out failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-screen">
      <header className="auth-brand">
        <span className="auth-brand-mark"><ShieldCheck size={20} /></span>
        <span><strong>ASMS</strong><small>ACCESS CONTROL</small></span>
      </header>
      <main className="auth-card">
        <div className="auth-icon denied"><ShieldCheck size={20} /></div>
        <span className="auth-eyebrow">ACCESS NOT PERMITTED</span>
        <h1>Wrong portal</h1>
        <p>Your account does not belong to this workspace. Sign out and use the correct portal.</p>
        {error && <div className="auth-error" role="alert" style={{ marginTop: 14 }}>{error}</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>
          <button className="auth-submit" onClick={signOut} disabled={busy}>
            {busy ? "Signing out..." : "Sign out"} <ArrowRight size={16} />
          </button>
        </div>
      </main>
      <footer className="auth-footer">ASMS · Protected by account role</footer>
    </div>
  );
}

export function AuthLoading({ message = "Checking account access..." }: { message?: string }) {
  return <div className="auth-loading" role="status">{message}</div>;
}

export function AuthUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="auth-screen">
      <header className="auth-brand">
        <span className="auth-brand-mark"><Sprout size={20} /></span>
        <span><strong>ASMS</strong><small>ACCOUNT SERVICES</small></span>
      </header>
      <main className="auth-card">
        <div className="auth-icon denied"><ShieldCheck size={20} /></div>
        <h1>Account service unavailable</h1>
        <p>{message}</p>
        <button className="auth-submit" style={{ marginTop: 18 }} onClick={onRetry}>Try again <ArrowRight size={16} /></button>
      </main>
      <footer className="auth-footer">ASMS · Ushongo Local Government Area</footer>
    </div>
  );
}
