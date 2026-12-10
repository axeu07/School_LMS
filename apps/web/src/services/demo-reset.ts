/**
 * Builds that rename schools or classes (the preschool build, then the
 * Preschool Demo and Greenwood Public School build) leave saved demo data
 * that no longer matches. The first time this build runs in
 * a browser it clears the old demo records once, so every module starts from
 * the same fresh seed.
 */
const marker = "school-lms-preschool-build";
const build = "2";
/**
 * Sign-in state is not demo data: a client school's session (its records live
 * on the server) must survive the one-time reset.
 */
const keep = new Set(["school-lms-auth", "school-lms-client-school"]);

function resetOldDemoData() {
  try {
    if (localStorage.getItem(marker) === build) return;
    const stale: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith("school-lms") && !keep.has(key)) stale.push(key);
    }
    for (const key of stale) localStorage.removeItem(key);
    localStorage.setItem(marker, build);
  } catch {
    // Storage blocked: the demo runs in memory with fresh data anyway.
  }
}

if (typeof window !== "undefined") resetOldDemoData();
