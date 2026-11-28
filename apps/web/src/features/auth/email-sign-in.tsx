"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, LogIn, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/common/brand";
import { roleProfiles } from "@/mocks/academics";
import { useAcademicState } from "@/services/academic-store";
import * as remote from "@/services/api-client";
import { apiEnabled, type ChooseSchool } from "@/services/api-client";
import { toSchoolBranding } from "@/services/api-session";
import { SchoolLogo } from "../brand/school-brand";
import {
  enterWorkspace,
  errorText,
  peekPendingChoice,
  setPendingChoice,
} from "./api-entry";

/**
 * Sign in with email and password, without a school code. Someone with
 * access to several schools (or the platform console) then picks one.
 */
export function EmailSignIn() {
  const router = useRouter();
  const academic = useAcademicState();
  const [choice, setChoice] = useState<ChooseSchool | null>(peekPendingChoice);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const result = await remote.login({ identifier, password });
      setPassword("");
      if ("chooseSchool" in result) setChoice(result);
      else enterWorkspace(router, academic, result, "password");
    });
  }

  function pick(school: string) {
    if (!choice) return;
    setPendingChoice(null);
    void run(async () =>
      enterWorkspace(
        router,
        academic,
        await remote.selectSchool(choice.selectionToken, school),
        "password",
      ),
    );
  }

  return (
    <div className="auth-page">
      <header className="site-nav shell">
        <Link href="/login" className="text-link">
          <ArrowLeft size={15} aria-hidden="true" />
          Sign in with a school code
        </Link>
        <Brand />
      </header>
      <main className="shell auth-finder">
        <div className="auth-finder-copy">
          <span className="eyebrow">
            <span />
            Sign in
          </span>
          <h1>{choice ? "Choose a school" : "Sign in with email"}</h1>
          <p>
            {choice
              ? "Your account has access to more than one place. Where would you like to go?"
              : "Use the email and password you use at your school."}
          </p>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {!apiEnabled ? (
            <p className="auth-notice">
              Email sign-in needs the ACADMAXIS server. In the browser demo,
              find your school by its code instead.
            </p>
          ) : choice ? (
            <>
              <ul className="auth-school-list stack-list">
                {choice.options.map((option) => (
                  <li key={option.school?.id ?? "platform"}>
                    <button
                      type="button"
                      className="auth-school"
                      disabled={busy}
                      onClick={() => pick(option.school?.id ?? "platform")}
                    >
                      {option.school ? (
                        <SchoolLogo
                          branding={toSchoolBranding(option.school)}
                          size={42}
                        />
                      ) : (
                        <ShieldCheck size={36} aria-hidden="true" />
                      )}
                      <span>
                        <strong>
                          {option.school?.displayName ?? "ACADMAXIS Platform"}
                        </strong>
                        <small>
                          {option.roles
                            .map((role) => roleProfiles[role].label)
                            .join(" · ")}
                        </small>
                      </span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setPendingChoice(null);
                  setChoice(null);
                }}
              >
                Use a different account
              </button>
            </>
          ) : (
            <form className="auth-form" onSubmit={submit}>
              <label>
                Email
                <input
                  type="email"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  autoComplete="username"
                  required
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <button
                type="submit"
                className="button button-primary"
                disabled={busy}
              >
                <LogIn size={16} aria-hidden="true" />
                Sign in
              </button>
              <p className="field-hint">
                Students without an email: sign in with your school code and
                student number.
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
