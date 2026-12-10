"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Inbox,
  KeyRound,
  LogIn,
  Smartphone,
  UserRound,
} from "lucide-react";
import { Brand, productLogo } from "@/components/common/brand";
import { roleHidden } from "@/features/preschool/config";
import { roleProfiles } from "@/mocks/academics";
import { useAcademicState } from "@/services/academic-store";
import { logAudit } from "@/services/audit-store";
import {
  accountsFor,
  demoPassword,
  findAccount,
  newCode,
  passwordProblem,
  requestCode,
  resendSeconds,
  resetPassword,
  signIn,
  signOut,
  verifyOtp,
  type AccountScope,
  type AuthResult,
} from "@/services/auth-model";
import {
  getAuthSnapshot,
  updateAuthState,
  useAuthState,
} from "@/services/auth-store";
import { useBrandingState } from "@/services/branding-store";
import { neutralBranding, presetOf } from "@/services/branding-model";
import { showcaseFor } from "./showcase";
import * as remote from "@/services/api-client";
import { apiEnabled } from "@/services/api-client";
import { fallbackBranding, hasDemoWorkspace } from "@/services/api-session";
import type { SchoolId } from "@/types/demo";
import {
  enterWorkspace,
  errorText,
  setPendingChoice,
  useApiBranding,
} from "./api-entry";
import { brandStyle, SchoolLogo } from "../brand/school-brand";
import {
  childPreferenceKey,
  schoolPreferenceKey,
  setPreference,
} from "../demo/preferences";

/** "setup": an onboarded School Admin sets a first password (API only). */
type View = "password" | "otp" | "forgot" | "setup";

const platformBranding = {
  ...neutralBranding,
  displayName: "LessonBox Platform",
  tagline: "Owner console",
  welcome: "Sign in to manage schools, plans and billing.",
  logo: productLogo,
};

const random = (size: number) => crypto.getRandomValues(new Uint32Array(size));

/**
 * A school's (or the platform's) sign-in page. With NEXT_PUBLIC_API_URL set
 * it signs in through the API; otherwise it uses the browser demo.
 */
export function SignIn({ scope: rawScope }: { scope: string }) {
  const scope = rawScope as AccountScope;
  const platform = scope === "platform";
  const demoSchool = platform || hasDemoWorkspace(scope);
  const localBranding = useBrandingState().schools[scope as SchoolId];
  const fetched = useApiBranding(scope, localBranding, apiEnabled && !platform);
  const branding = platform
    ? platformBranding
    : (fetched.branding ?? localBranding ?? fallbackBranding);
  const academic = useAcademicState();
  const auth = useAuthState();
  const router = useRouter();
  const params = useSearchParams();
  // Roles the demo school's product does not sign in (children, at a
  // preschool) are not offered.
  const accounts = demoSchool
    ? accountsFor(academic, scope).filter(
        (account) => !roleHidden(account.role, scope),
      )
    : [];
  const schoolCode = platform ? undefined : branding.code;
  // A real school being shown with demo data lists its demo sign-ins.
  const showcase = apiEnabled && !demoSchool ? showcaseFor(scope) : undefined;
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>(
    apiEnabled && params.get("setup") ? "setup" : "password",
  );
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(
    params.get("expired")
      ? "Your session has ended. Please sign in again."
      : params.get("signedOut")
        ? "You have signed out."
        : "",
  );
  const session =
    auth.session && auth.session.school === scope ? auth.session : null;
  const outbox = auth.outbox
    .filter((item) => item.school === scope)
    .slice(0, 4);

  const switchView = (next: View) => {
    setView(next);
    setError("");
    setNotice("");
    setCode("");
    setCodeSent(false);
  };

  function enter(result: AuthResult, method: string) {
    updateAuthState(() => result.auth);
    const started = result.auth.session;
    if (result.error || !started) {
      setError(result.error ?? "Sign-in failed.");
      return;
    }
    if (!platform) {
      setPreference(schoolPreferenceKey, scope);
      if (started.role === "parent")
        setPreference(childPreferenceKey(scope), "");
    }
    logAudit(
      scope,
      "Access",
      "Signed in",
      method + " · " + roleProfiles[started.role].label,
      {
        role: started.role,
        name: started.name,
      },
    );
    router.push("/demo/" + started.role);
  }

  /** Runs an API call, showing its error; returns false if it failed. */
  async function attempt(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (apiEnabled) {
      await attempt(async () => {
        // The platform page opens the console directly for a Super Admin
        // who also holds school roles.
        const result = await remote.login({
          schoolCode,
          identifier,
          password,
          ...(platform ? { role: "super-admin" as const } : {}),
        });
        if ("chooseSchool" in result) {
          setPendingChoice(result);
          router.push("/login/email");
        } else enterWorkspace(router, academic, result, "password");
      });
      setPassword("");
      return;
    }
    const now = new Date();
    const result = signIn(
      getAuthSnapshot(),
      accounts,
      identifier,
      password,
      now,
    );
    const account = findAccount(accounts, identifier);
    if (result.error && account) {
      const locked = result.auth.attempts[account.key]?.lockedUntil;
      if (locked && !getAuthSnapshot().attempts[account.key]?.lockedUntil)
        logAudit(
          scope,
          "Access",
          "Account locked",
          account.name + " · too many failed attempts",
          {
            role: "system",
            name: "System",
          },
        );
    }
    enter(result, "Password");
    setPassword("");
  }

  async function sendCode(purpose: "otp" | "reset") {
    setError("");
    const target = purpose === "otp" ? phone : identifier;
    if (!target.trim()) {
      setError(
        purpose === "otp" ? "Enter your mobile number." : "Enter your email.",
      );
      return;
    }
    if (Date.now() - sentAt < resendSeconds * 1000) {
      setError(
        "Please wait " +
          resendSeconds +
          " seconds before requesting another code.",
      );
      return;
    }
    if (apiEnabled) {
      const sent = await attempt(() =>
        purpose === "otp"
          ? remote.requestOtp(schoolCode ?? "", target)
          : remote.forgotPassword(schoolCode, target),
      );
      if (!sent) return;
    } else
      updateAuthState((state) =>
        requestCode(
          state,
          accounts,
          purpose,
          target,
          new Date(),
          newCode(random),
        ),
      );
    setSentAt(Date.now());
    setCodeSent(true);
    setNotice(
      purpose === "otp"
        ? "If this number is registered, we've sent a 6-digit code. It expires in 10 minutes."
        : "If this email has an account, we've sent a reset code. It expires in 10 minutes.",
    );
  }

  async function submitOtp(event: FormEvent) {
    event.preventDefault();
    if (!codeSent) {
      await sendCode("otp");
      return;
    }
    if (apiEnabled) {
      await attempt(async () =>
        enterWorkspace(
          router,
          academic,
          await remote.verifyOtp(schoolCode ?? "", phone, code),
          "otp",
        ),
      );
      return;
    }
    enter(
      verifyOtp(getAuthSnapshot(), accounts, phone, code, new Date()),
      "Phone OTP",
    );
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!codeSent && view === "forgot") {
      await sendCode("reset");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The passwords don't match.");
      return;
    }
    const problem = passwordProblem(newPassword, identifier);
    if (problem) {
      setError(problem);
      return;
    }
    if (apiEnabled) {
      const done = await attempt(() =>
        remote.completeWithCode(view === "setup" ? "setup" : "reset", {
          schoolCode,
          identifier,
          code,
          newPassword,
        }),
      );
      if (!done) return;
      const setup = view === "setup";
      switchView("password");
      setPassword("");
      setNotice(
        setup
          ? "Your account is ready. Sign in with your new password."
          : "Your password was changed. Sign in with your new password.",
      );
      return;
    }
    const result = resetPassword(
      getAuthSnapshot(),
      accounts,
      identifier,
      code,
      newPassword,
      new Date(),
    );
    updateAuthState(() => result.auth);
    if (result.error) {
      setError(result.error);
      return;
    }
    const account = findAccount(accounts, identifier);
    logAudit(scope, "Access", "Password reset", account?.name ?? identifier, {
      role: account?.role ?? "system",
      name: account?.name ?? "Unknown",
    });
    switchView("password");
    setPassword("");
    setNotice("Your password was changed. Sign in with your new password.");
  }

  return (
    <div
      className="auth-page auth-branded"
      data-theme={presetOf(branding)}
      style={presetOf(branding) ? undefined : brandStyle(branding)}
    >
      <header className="site-nav shell">
        <Link href="/login" className="text-link">
          <ArrowLeft size={15} aria-hidden="true" />
          Change school
        </Link>
        <Brand size={28} />
      </header>
      <main className="shell auth-layout">
        <section className="auth-card dash-card" aria-labelledby="signin-title">
          <div className="auth-school-head">
            <SchoolLogo branding={branding} size={52} />
            <div>
              <h1 id="signin-title">{branding.displayName}</h1>
              <p>{branding.tagline}</p>
            </div>
          </div>
          <p className="auth-welcome">{branding.welcome}</p>

          {fetched.missing ? (
            <div className="auth-signed-in">
              <p role="alert">
                We couldn&apos;t find this school. It may have moved or been
                suspended. Check the address with your school office.
              </p>
              <Link className="button button-primary" href="/login">
                Find your school
              </Link>
            </div>
          ) : session ? (
            <div className="auth-signed-in">
              <p>
                You&apos;re signed in as <strong>{session.name}</strong> (
                {roleProfiles[session.role].label}).
              </p>
              <div className="card-actions">
                <Link
                  className="button button-primary"
                  href={"/demo/" + session.role}
                >
                  Continue
                </Link>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={async () => {
                    if (session.api) await remote.logout().catch(() => {});
                    else
                      logAudit(scope, "Access", "Signed out", session.name, {
                        role: session.role,
                        name: session.name,
                      });
                    updateAuthState(signOut);
                    setNotice("You have signed out.");
                  }}
                >
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <>
              {view !== "forgot" && view !== "setup" && !platform && (
                <div
                  className="segmented-tabs auth-tabs"
                  role="tablist"
                  aria-label="Sign-in method"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "password"}
                    onClick={() => switchView("password")}
                  >
                    <KeyRound size={15} aria-hidden="true" />
                    Password
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "otp"}
                    onClick={() => switchView("otp")}
                  >
                    <Smartphone size={15} aria-hidden="true" />
                    Parent OTP
                  </button>
                </div>
              )}
              {notice && (
                <p role="status" className="auth-notice">
                  {notice}
                </p>
              )}
              {error && (
                <p role="alert" className="form-error auth-error">
                  {error}
                </p>
              )}

              {view === "password" && (
                <form className="auth-form" onSubmit={submitPassword}>
                  <label>
                    {platform || roleHidden("student", scope)
                      ? "Email"
                      : "Email or student number"}
                    <input
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      autoComplete="username"
                      required
                    />
                  </label>
                  <label>
                    <span className="label-row">
                      Password
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => switchView("forgot")}
                      >
                        Forgot password?
                      </button>
                    </span>
                    <span className="password-field">
                      <input
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        className="icon-button small"
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? (
                          <EyeOff size={16} aria-hidden="true" />
                        ) : (
                          <Eye size={16} aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </label>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={busy}
                  >
                    <LogIn size={16} aria-hidden="true" />
                    Sign in
                  </button>
                  {apiEnabled && !platform && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => switchView("setup")}
                    >
                      Got an invite code? Set up your account
                    </button>
                  )}
                </form>
              )}

              {view === "otp" && (
                <form className="auth-form" onSubmit={submitOtp}>
                  <label>
                    Parent mobile number
                    <input
                      type="tel"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      autoComplete="tel"
                      placeholder="+91 98xxx xxxxx"
                      disabled={codeSent}
                      required
                    />
                  </label>
                  {codeSent && (
                    <label>
                      6-digit code
                      <input
                        value={code}
                        onChange={(event) =>
                          setCode(event.target.value.replace(/\D/g, ""))
                        }
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                      />
                    </label>
                  )}
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={busy}
                  >
                    {codeSent ? "Verify and sign in" : "Send code"}
                  </button>
                  {codeSent && (
                    <div className="card-actions">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => sendCode("otp")}
                      >
                        Resend code
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setCodeSent(false);
                          setCode("");
                        }}
                      >
                        Use a different number
                      </button>
                    </div>
                  )}
                </form>
              )}

              {(view === "forgot" || view === "setup") && (
                <form className="auth-form" onSubmit={submitReset}>
                  <h2 className="auth-subtitle">
                    {view === "setup"
                      ? "Set up your account"
                      : "Reset your password"}
                  </h2>
                  {view === "setup" && (
                    <p className="field-hint">
                      {platform
                        ? "Enter your email and the code from your invite email. The code works for 72 hours."
                        : "Staff: enter your email and the code from your invite email. Students: enter your student number and the activation code from your school. Codes work for 72 hours."}
                    </p>
                  )}
                  <label>
                    {view === "setup" && !platform
                      ? "Email or student number"
                      : "Email"}
                    <input
                      type={view === "setup" && !platform ? "text" : "email"}
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      autoComplete="username"
                      disabled={codeSent}
                      required
                    />
                    {view === "forgot" && (
                      <span className="field-hint">
                        Students: ask your school office to reset your password.
                      </span>
                    )}
                  </label>
                  {(codeSent || view === "setup") && (
                    <>
                      <label>
                        {view === "setup"
                          ? platform
                            ? "Invite code"
                            : "Invite or activation code"
                          : "Reset code"}
                        <input
                          value={code}
                          onChange={(event) =>
                            setCode(event.target.value.replace(/\D/g, ""))
                          }
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                        />
                      </label>
                      <label>
                        New password
                        <input
                          type="password"
                          value={newPassword}
                          onChange={(event) =>
                            setNewPassword(event.target.value)
                          }
                          autoComplete="new-password"
                          required
                        />
                        <span className="field-hint">
                          At least 8 characters, with letters and numbers.
                        </span>
                      </label>
                      <label>
                        Confirm new password
                        <input
                          type="password"
                          value={confirmPassword}
                          onChange={(event) =>
                            setConfirmPassword(event.target.value)
                          }
                          autoComplete="new-password"
                          required
                        />
                      </label>
                    </>
                  )}
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={busy}
                  >
                    {view === "setup"
                      ? "Set password"
                      : codeSent
                        ? "Change password"
                        : "Send reset code"}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => switchView("password")}
                  >
                    Back to sign in
                  </button>
                </form>
              )}
            </>
          )}
        </section>

        {showcase && (
          <aside className="auth-demo" aria-label="Demo help">
            <section className="dash-card">
              <h2>
                <UserRound size={17} aria-hidden="true" />
                Demo accounts
              </h2>
              <p className="field-hint">
                Password for every account: <code>{showcase.password}</code>
              </p>
              <ul className="demo-accounts">
                {showcase.accounts.map((account) => (
                  <li key={account.email}>
                    <span>
                      <strong>{account.label}</strong>
                      <small>{account.email}</small>
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        switchView("password");
                        setIdentifier(account.email);
                        setPassword(showcase.password);
                      }}
                    >
                      Use
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        )}
        {accounts.length > 0 && (
          <aside className="auth-demo" aria-label="Demo help">
            <section className="dash-card">
              <h2>
                <UserRound size={17} aria-hidden="true" />
                Demo accounts
              </h2>
              <p className="field-hint">
                Password for every account: <code>{demoPassword}</code>
              </p>
              <ul className="demo-accounts">
                {accounts.map((account) => (
                  <li key={account.key}>
                    <span>
                      <strong>
                        {roleProfiles[account.role].label}
                        {account.role === "student" && " · " + account.name}
                      </strong>
                      <small>
                        {account.email || account.studentNumber}
                        {account.phone && " · " + account.phone}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        switchView("password");
                        setIdentifier(account.email || account.studentNumber);
                        setPassword(demoPassword);
                      }}
                    >
                      Use
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="dash-card">
              <h2>
                <Inbox size={17} aria-hidden="true" />
                Demo inbox
              </h2>
              <p className="field-hint">
                {apiEnabled
                  ? "Codes are sent by the LessonBox server. Until SMS and email are connected, they appear in the API console."
                  : "Codes that would be sent by SMS or email appear here. Nothing is actually sent."}
              </p>
              {outbox.length ? (
                <ul className="stack-list">
                  {outbox.map((item) => (
                    <li key={item.id}>
                      <strong>
                        {item.channel} to {item.to}
                      </strong>
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted-copy">No messages yet.</p>
              )}
            </section>
          </aside>
        )}
      </main>
    </div>
  );
}
