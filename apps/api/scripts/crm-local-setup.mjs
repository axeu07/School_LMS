/**
 * Sets up the CRM for local work on a separate database:
 * - switches the CRM on for one client school (default OAKIVY, made by
 *   oak-ivy-demo.mjs) with the release stage "soft launch" and the name
 *   "Oak & Ivy" in emails;
 * - switches it on for the Oak & Ivy Demo (PRE26), which shows read-only
 *   samples.
 *
 *   npm run build -w @school-lms/api
 *   node apps/api/scripts/crm-local-setup.mjs --database=school_lms_crm_db \
 *     [--school=OAKIVY] [--website=http://localhost:4321]
 *
 * --database must name the database in apps/api/.env.local, so it never runs
 * against another one by mistake. It changes only the two schools' CRM
 * switch and CRM settings: no migrations, no resets. It creates no website
 * key: create one in the LMS (CRM, Website Settings, Website keys).
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run in production.");
  process.exit(1);
}
const arg = (name) =>
  process.argv.find((item) => item.startsWith("--" + name + "="))?.split("=").slice(1).join("=");
const wanted = arg("database");
const code = (arg("school") ?? "OAKIVY").toUpperCase();
const website = arg("website") ?? "";

const require = createRequire(import.meta.url);
require("dotenv").config({
  path: fileURLToPath(new URL("../.env.local", import.meta.url)),
  quiet: true,
});
const url = process.env.DATABASE_URL ?? "";
const database = (() => {
  try {
    return decodeURIComponent(new URL(url).pathname.slice(1));
  } catch {
    return "";
  }
})();
if (!wanted || wanted !== database) {
  console.error(
    "Pass --database=<name> matching apps/api/.env.local (it names " +
      (database ? '"' + database + '"' : "no database") +
      "). Nothing changed.",
  );
  process.exit(1);
}

process.env.CRM_JOB_INTERVAL_MS = "0";
const { startApi } = await import("../test/helpers.mjs");
const { CrmJobsService } = require("../dist/modules/crm/crm-jobs.service.js");
const api = await startApi();
const { db } = api;
try {
  const switchOn = async (schoolCode) => {
    const school = await db.school.findUnique({
      where: { code: schoolCode },
      select: { id: true, name: true, moduleSwitches: true, isDemo: true },
    });
    if (!school) return null;
    await db.school.update({
      where: { id: school.id },
      data: { moduleSwitches: { ...(school.moduleSwitches ?? {}), crm: true } },
    });
    return school;
  };
  const school = await switchOn(code);
  if (!school) throw new Error("No school with code " + code + ". Run oak-ivy-demo.mjs first.");
  if (school.isDemo) throw new Error(code + " is a demo school; pick a client school.");
  const jobs = api.app.get(CrmJobsService);
  await jobs.settings(school.id);
  if (website && !/^https?:\/\/[^\s/]+/.test(website)) throw new Error("--website must start with http:// or https://");
  await db.crmSettings.update({
    where: { schoolId: school.id },
    data: {
      releaseStage: "soft-launch",
      brandName: "Oak & Ivy",
      senderName: "Oak & Ivy",
      senderEmail: "hello@oakandivy.test",
      replyTo: "hello@oakandivy.test",
      ...(website ? { websiteUrl: website.replace(/\/+$/, "") } : {}),
    },
  });
  const demo = await switchOn("PRE26");
  const settings = await db.crmSettings.findUniqueOrThrow({ where: { schoolId: school.id } });
  console.log("CRM on for " + school.name + " (" + code + "), release stage: soft launch.");
  console.log("Website address: " + (settings.websiteUrl || "not set (emails wait until it is)"));
  console.log(demo ? "CRM on for the Oak & Ivy Demo (PRE26): sample records." : "No PRE26 demo school here.");
  console.log("Create a website key in the LMS: CRM > Website Settings > Website keys.");
} finally {
  await api.app.close();
}
