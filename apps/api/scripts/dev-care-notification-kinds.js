// TEMPORARY, TEST-ONLY (Phase 4B.3/4B.5, branch preschool-health).
//
// The notification-kind CHECK on "InAppNotification" is owned by the diary
// session (4B.2), whose migration adds every care module's kind. Until that
// migration is merged, this script widens the check in this worktree's own
// database (lms_health_db) so the health and emergency notifications can be
// tested. It is not a migration, refuses any other database, and is safe to
// run twice. The integration owner deletes this file once the diary
// migration is in (see docs/phase-4b/health.md).
//
//   node apps/api/scripts/dev-care-notification-kinds.js           widen
//   node apps/api/scripts/dev-care-notification-kinds.js --revert  restore
const path = require("path");
const { Client } = require("pg");
require("dotenv").config({
  path: path.join(__dirname, "../.env.local"),
  quiet: true,
});

const base = ["event", "approval", "ptm", "message", "reminder", "fee"];
const kinds = process.argv.includes("--revert")
  ? base
  : [...base, "health", "emergency"];
const list = kinds.map((kind) => "'" + kind + "'").join(", ");

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT current_database() AS name");
    if (rows[0].name !== "lms_health_db")
      throw new Error("Refusing: this script only changes lms_health_db.");
    await client.query("BEGIN");
    await client.query(
      'ALTER TABLE "InAppNotification" DROP CONSTRAINT "InAppNotification_check"',
    );
    await client.query(
      'ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_check" ' +
        'CHECK ("kind" IN (' +
        list +
        ') AND ("recipientRole" = \'school-admin\') = ("recipientMembershipId" IS NULL) ' +
        'AND "count" >= 1)',
    );
    await client.query("COMMIT");
    console.log("InAppNotification kinds: " + kinds.join(", "));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})();
