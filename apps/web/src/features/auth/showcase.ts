/**
 * Sign-ins shown on a real school's sign-in page while it is being shown to
 * a client with demo data (apps/api/scripts/oak-ivy-demo.mjs). Shown only
 * when NEXT_PUBLIC_SHOWCASE names the school's sign-in address, so a school
 * with real data never lists them: unset it when the demo data is removed.
 */
export type ShowcaseAccount = { label: string; email: string };

const showcases: Record<
  string,
  { password: string; accounts: ShowcaseAccount[] }
> = {
  oakandivy: {
    password: "OakIvy@2026",
    accounts: [
      { label: "School Admin · Ritika Negi", email: "admin@oakivy.test" },
      { label: "Teacher · Neha Rawat", email: "teacher@oakivy.test" },
      { label: "Parent · Ankit Sharma", email: "parent@oakivy.test" },
      { label: "Staff · Ramesh Bisht (guard)", email: "staff@oakivy.test" },
      { label: "Vendor · Sharma Book Depot", email: "vendor@oakivy.test" },
    ],
  },
};

const enabled = (process.env.NEXT_PUBLIC_SHOWCASE ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

/** The demo sign-ins for this sign-in address, if it is being shown. */
export function showcaseFor(scope: string) {
  return enabled.includes(scope) ? showcases[scope] : undefined;
}
