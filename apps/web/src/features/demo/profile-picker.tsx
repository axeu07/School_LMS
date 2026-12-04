"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpenText } from "lucide-react";
import { Brand } from "@/components/common/brand";
import { roleProfiles } from "@/mocks/academics";
import { demoSchools, demoView, roleHidden } from "@/features/preschool/config";
import { productCatalog } from "@/services/product-model";
import { schools } from "@/mocks/schools";
import { demoRoles, type DemoRole, type SchoolId } from "@/types/demo";
import { DemoBanner, roleIcons } from "./demo-ui";
import {
  schoolPreferenceKey,
  setPreference,
  studentPreferenceKey,
} from "./preferences";

type Card = { role: DemoRole; senior: boolean; school?: SchoolId };

/** At the preschool, roles are about the child's day, not coursework. */
const preschoolDescriptions: Partial<Record<DemoRole, string>> = {
  "school-admin":
    "Run the preschool office: children, classes, fees and parent updates.",
  teacher: "Daily diaries, attendance, pickup and messages for your groups.",
  parent: "Follow your child's day: diary, pickup, bus, health and fees.",
};

/**
 * One group of profiles per demo school, then the platform owner. At a K-12
 * school the student role is offered twice: a Class 8 and a Class 10 learner.
 */
const groups: { id: string; title: string; note: string; cards: Card[] }[] = [
  ...demoSchools.map((school) => {
    const info = schools.find((item) => item.id === school)!;
    return {
      id: school,
      title: info.name,
      note:
        info.location +
        " · " +
        productCatalog[demoView(school).product].label +
        (demoView(school).preschool
          ? ": parents, teachers and the office"
          : ": Nursery to Class 12"),
      cards: demoRoles
        .filter((role) => role !== "super-admin" && !roleHidden(role, school))
        .flatMap<Card>((role) =>
          role === "student"
            ? [
                { role, senior: false, school },
                { role, senior: true, school },
              ]
            : [{ role, senior: false, school }],
        ),
    };
  }),
  {
    id: "platform",
    title: "ACADMAXIS platform",
    note: "Every school on the platform",
    cards: [{ role: "super-admin", senior: false }],
  },
];

export function ProfilePicker() {
  const router = useRouter();
  function enter({ role, senior, school }: Card) {
    if (school) setPreference(schoolPreferenceKey, school);
    if (role === "student")
      setPreference(studentPreferenceKey, senior ? "senior" : "");
    router.push("/demo/" + role);
  }

  return (
    <div className="profile-page">
      <header className="site-nav shell">
        <Brand />
        <div className="card-actions">
          <Link className="button button-outline" href="/">
            Back to home
          </Link>
          <Link className="button button-primary" href="/login">
            Sign in
          </Link>
        </div>
      </header>
      <main className="shell profile-content">
        <DemoBanner />
        <h1>Choose your demo profile.</h1>
        <p>
          Step into a fictional workspace and see ACADMAXIS from a different
          perspective.
        </p>
        {groups.map((group) => (
          <section
            key={group.id}
            className="profile-school"
            aria-labelledby={"profiles-" + group.id}
          >
            <h2 id={"profiles-" + group.id}>{group.title}</h2>
            <p>{group.note}</p>
            <div className="role-grid">
              {group.cards.map((card, index) => {
                const { role, senior } = card;
                const profile = roleProfiles[role];
                const Icon = senior ? BookOpenText : roleIcons[role];
                const student = role === "student";
                return (
                  <button
                    type="button"
                    key={role + (senior ? "-senior" : "")}
                    className="role-card"
                    data-stage={senior ? "senior" : undefined}
                    onClick={() => enter(card)}
                  >
                    <span className={"role-icon tint-" + (index % 4)}>
                      <Icon size={23} aria-hidden="true" />
                    </span>
                    <span className="role-title">
                      {profile.label}
                      {student && (senior ? " · Class 10" : " · Class 8")}
                    </span>
                    <span className="role-description">
                      {senior
                        ? "A calm, book-like study space for board-exam years (Class 9 and above)."
                        : student
                          ? "A bright, playful space for younger learners (up to Class 8)."
                          : (demoView(card.school).preschool &&
                              preschoolDescriptions[role]) ||
                            profile.description}
                    </span>
                    <span className="role-action">Enter Dashboard</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
