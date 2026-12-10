"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, LogIn, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/common/brand";
import { useAcademicState } from "@/services/academic-store";
import * as remote from "@/services/api-client";
import {
  apiEnabled,
  type ChooseSchool,
  type ProfileOption,
} from "@/services/api-client";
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
 * several profiles (schools, roles in a school such as Teacher and Parent,
 * or the platform console) then picks one. A school's sign-in page sends
 * people here to choose among that school's profiles.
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

  function pick(option: ProfileOption) {
    if (!choice) return;
    setPendingChoice(null);
    void run(async () =>
      enterWorkspace(
        router,
        academic,
        await remote.selectProfile(choice.selectionToken, option),
        "password",
      ),
    );
  }
  // One profile per place: keep the familiar "choose a school" wording.
  const placesOnly =
    !!choice &&
    new Set(choice.options.map((option) => option.school?.id ?? "platform"))
      .size === choice.options.length;

  return (
    <div className="auth-page">
      <header className="site-nav shell">
        <Link href="/login" className="text-link">
          <ArrowLeft size={15} aria-hidden="true" />
          Sign in with a school code
        </Link>
        <Brand size={28} />
      </header>
      <main className="shell auth-finder">
        <div className="auth-finder-copy">
          <span className="eyebrow">
            <span />
            Sign in
          </span>
          <h1>
            {!choice
              ? "Sign in with email"
              : placesOnly
                ? "Choose a school"
                : "Choose a profile"}
          </h1>
          <p>
            {!choice
              ? "Use the email and password you use at your school."
              : placesOnly
                ? "Your account has access to more than one place. Where would you like to go?"
                : "Your account has more than one profile. Which one would you like to open?"}
          </p>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {!apiEnabled ? (
            <p className="auth-notice">
              Email sign-in needs the LessonBox server. In the browser demo,
              find your school by its code instead.
            </p>
          ) : choice ? (
            <>
              <ul className="auth-school-list stack-list">
                {choice.options.map((option) => (
                  <li key={option.profile ?? "platform"}>
                    <button
                      type="button"
                      className="auth-school"
                      disabled={busy}
                      onClick={() => pick(option)}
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
                          {option.school?.displayName ?? "LessonBox Platform"}
                        </strong>
                        <small>{option.roleName}</small>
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
