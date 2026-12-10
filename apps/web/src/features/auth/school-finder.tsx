"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Mail, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/common/brand";
import { demoSchools } from "@/features/preschool/config";
import { findSchool, type SchoolBranding } from "@/services/branding-model";
import { useBrandingState } from "@/services/branding-store";
import { apiEnabled, lookupSchool } from "@/services/api-client";
import { syncBranding } from "@/services/api-session";
import { errorText } from "./api-entry";
import type { SchoolId } from "@/types/demo";
import { SchoolLogo } from "../brand/school-brand";

export function SchoolFinder() {
  const branding = useBrandingState();
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (apiEnabled) {
      if (!value.trim()) {
        setError("Enter your school code.");
        return;
      }
      setBusy(true);
      try {
        const found = await lookupSchool(value);
        syncBranding(found);
        router.push("/login/" + found.slug);
      } catch (failure) {
        setError(errorText(failure));
        setBusy(false);
      }
      return;
    }
    const school = findSchool(branding, value);
    if (!school) {
      setError(
        "We couldn't find a school with that code. Check it with your school office.",
      );
      return;
    }
    router.push("/login/" + school);
  }
  return (
    <div className="auth-page">
      <header className="site-nav shell">
        <Brand size={34} />
        <Link className="button button-outline" href="/demo/select-profile">
          Explore the demo
        </Link>
      </header>
      <main className="shell auth-finder">
        <div className="auth-finder-copy">
          <span className="eyebrow">
            <span />
            Sign in
          </span>
          <h1>Find your school</h1>
          <p>
            Enter the school code from your welcome letter or school office.
          </p>
          <form className="auth-form" onSubmit={submit} noValidate>
            <label>
              School code
              <input
                value={value}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError("");
                }}
                placeholder="e.g. SSD26"
                autoComplete="organization"
                autoCapitalize="characters"
                aria-invalid={!!error}
                aria-describedby={error ? "finder-error" : undefined}
                required
              />
            </label>
            {error && (
              <p id="finder-error" role="alert" className="form-error">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="button button-primary"
              disabled={busy}
            >
              Continue
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>
          {apiEnabled && (
            <Link className="text-link" href="/login/email">
              <Mail size={15} aria-hidden="true" />
              Sign in with email instead
            </Link>
          )}
          <Link className="text-link" href="/login/platform">
            <ShieldCheck size={15} aria-hidden="true" />
            Platform owner sign-in
          </Link>
        </div>
        <section className="auth-school-list" aria-labelledby="demo-schools">
          <h2 id="demo-schools">
            <Building2 size={17} aria-hidden="true" />
            Demo schools
          </h2>
          <ul>
            {(Object.entries(branding.schools) as [SchoolId, SchoolBranding][])
              .filter(([id]) => demoSchools.includes(id))
              .map(([id, item]) => (
                <li key={id}>
                  <Link href={"/login/" + id} className="auth-school">
                    <SchoolLogo branding={item} size={42} />
                    <span>
                      <strong>{item.displayName}</strong>
                      <small>
                        Code {item.code} · {item.tagline}
                      </small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
