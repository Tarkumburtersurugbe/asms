import { useState, type FormEvent } from "react";
import { ArrowRight, KeyRound, Leaf, ShieldCheck } from "lucide-react";
import type { AuthUser } from "./auth";
import { apiRequest, isAuthUser } from "./auth";

export function StaffSignIn({ onSignedIn, notice }: { onSignedIn: (user: AuthUser) => void; notice?: string }) {
  const [email, setEmail] = useState("");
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

  return (
    <div className="auth-screen">
      <header className="auth-brand"><span className="auth-brand-mark"><Leaf size={22} /></span><span><strong>ASMS</strong><small>STAFF WORKSPACE</small></span></header>
      <main className="auth-card">
        <div className="auth-icon"><ShieldCheck size={20} /></div>
        <span className="auth-eyebrow">AUTHORIZED PERSONNEL</span>
        <h1>Staff sign in</h1>
        <p>Sign in with your administrator-provisioned account to access staff tools.</p>
        {notice && <div className="auth-error" role="alert" style={{ marginBottom: 12 }}>{notice} You can still sign in below.</div>}
        <form className="auth-form" onSubmit={submit}>
          <label>Email address<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@organization.gov.ng" /></label>
          <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></label>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in to staff workspace"} <ArrowRight size={16} /></button>
        </form>
        <p className="auth-footnote"><KeyRound size={14} /> Staff accounts must be provisioned by the system administrator.</p>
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
      <header className="auth-brand"><span className="auth-brand-mark"><Leaf size={22} /></span><span><strong>ASMS</strong><small>ACCOUNT SECURITY</small></span></header>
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

export function RoleDenied({ onSignOut }: { onSignOut: () => void }) {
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
      <header className="auth-brand"><span className="auth-brand-mark"><ShieldCheck size={22} /></span><span><strong>ASMS</strong><small>ACCESS CONTROL</small></span></header>
      <main className="auth-card">
        <div className="auth-icon denied"><ShieldCheck size={20} /></div>
        <span className="auth-eyebrow">RESTRICTED WORKSPACE</span>
        <h1>Access not permitted</h1>
        <p>Your signed-in account does not have permission to view this workspace.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button className="auth-submit" onClick={signOut} disabled={busy}>{busy ? "Signing out..." : "Sign out"} <ArrowRight size={16} /></button>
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
      <header className="auth-brand"><span className="auth-brand-mark"><Leaf size={22} /></span><span><strong>ASMS</strong><small>ACCOUNT SERVICES</small></span></header>
      <main className="auth-card"><div className="auth-icon denied"><ShieldCheck size={20} /></div><h1>Account service unavailable</h1><p>{message}</p><button className="auth-submit" onClick={onRetry}>Try again <ArrowRight size={16} /></button></main>
    </div>
  );
}
