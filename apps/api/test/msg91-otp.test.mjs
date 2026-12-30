import assert from "node:assert/strict";
import { createServer } from "node:http";
import process from "node:process";
import { after, before, test } from "node:test";
import { startApi } from "./helpers.mjs";

// Parent sign-in codes through MSG91's OTP widget (SMS_PROVIDER=msg91), with
// a fake MSG91 on a local port. Uses the Cedar Grove demo parent from
// `npm run db:seed`.
const school = "CGC26";
const phone = "98450 33003";
const widgetId = "test-widget";
const authkey = "test-authkey";

let api;
let seeded = false;
let fake;
let mode = "ok"; // "ok" | "down"
const requests = [];
const codes = new Map(); // reqId -> code MSG91 "texted"

before(async () => {
  fake = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const json = JSON.parse(body || "{}");
      requests.push({ path: req.url, authkey: req.headers.authkey, ...json });
      const reply = (status, data) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (mode === "down") return reply(500, { type: "error", code: 500 });
      if (req.url === "/widget/sendOtp") {
        const reqId = "req" + requests.length;
        codes.set(reqId, String(100000 + requests.length));
        return reply(200, { type: "success", message: reqId });
      }
      if (req.url === "/widget/verifyOtp") {
        if (codes.get(json.reqId) === json.otp) {
          codes.delete(json.reqId);
          return reply(200, { type: "success", message: "OTP verified" });
        }
        return reply(200, { type: "error", code: 705, message: "invalid otp" });
      }
      reply(404, {});
    });
  });
  await new Promise((done) => fake.listen(0, "127.0.0.1", done));
  process.env.SMS_PROVIDER = "msg91";
  process.env.MSG91_AUTHKEY = authkey;
  process.env.MSG91_WIDGET_ID = widgetId;
  process.env.MSG91_API_BASE = "http://127.0.0.1:" + fake.address().port;
  api = await startApi();
  seeded = Boolean(await api.db.school.findUnique({ where: { code: school } }));
  if (seeded) {
    // A clean start: no open codes, so no resend wait from an earlier run.
    const parent = await api.db.user.findFirst({
      where: { phone: "+919845033003" },
    });
    await api.db.oneTimeCode.deleteMany({ where: { userId: parent.id } });
  }
});
after(async () => {
  await api?.app.close();
  fake?.close();
  for (const name of [
    "SMS_PROVIDER",
    "MSG91_AUTHKEY",
    "MSG91_WIDGET_ID",
    "MSG91_API_BASE",
  ])
    delete process.env[name];
});

const request = () =>
  api.call("/auth/otp/request", {
    method: "POST",
    body: { schoolCode: school, phone },
  });
const verify = (code) =>
  api.call("/auth/otp/verify", {
    method: "POST",
    body: { schoolCode: school, phone, code },
  });

test("MSG91 makes, texts and checks the parent's sign-in code", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const smsBefore = api.outbox.filter((m) => m.channel === "sms").length;

  const sent = await request();
  assert.equal(sent.status, 202);
  const send = requests.at(-1);
  assert.equal(send.path, "/widget/sendOtp");
  assert.equal(send.identifier, "919845033003", "E.164 without the +");
  assert.equal(send.widgetId, widgetId);
  assert.equal(send.authkey, authkey);
  assert.equal(
    api.outbox.filter((m) => m.channel === "sms").length,
    smsBefore,
    "our own SMS is not sent: MSG91 texts the code",
  );
  const reqId = "req" + requests.length;
  const code = codes.get(reqId);

  const row = await api.db.oneTimeCode.findFirst({
    where: { providerRef: reqId },
  });
  assert.ok(row, "MSG91's request id is kept on our code row");

  const again = await request();
  assert.equal(again.status, 202);
  assert.equal(requests.length, 1, "the resend wait applies before MSG91");

  const wrong = await verify(code === "000000" ? "111111" : "000000");
  assert.equal(wrong.status, 400);
  assert.equal(wrong.json.message, "That code is incorrect.");
  assert.equal(requests.at(-1).reqId, reqId);

  // MSG91 failing is not a wrong try and never lets anyone in.
  mode = "down";
  const down = await verify(code);
  assert.equal(down.status, 503);
  mode = "ok";
  const stored = await api.db.oneTimeCode.findUnique({ where: { id: row.id } });
  assert.equal(stored.attempts, 1, "only the wrong code counted");
  assert.equal(stored.consumedAt, null);

  const ok = await verify(code);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.role, "parent");
  assert.equal(ok.json.user.name, "Priya Mehta");

  const reused = await verify(code);
  assert.equal(reused.status, 400, "a code works only once");
});

test("when MSG91 can't send, the parent is told to try again", async (t) => {
  if (!seeded) return t.skip("run npm run db:seed first");
  const parent = await api.db.user.findFirst({
    where: { phone: "+919845033003" },
  });
  await api.db.oneTimeCode.deleteMany({ where: { userId: parent.id } });
  mode = "down";
  const failed = await request();
  mode = "ok";
  assert.equal(failed.status, 503);
  assert.equal(
    await api.db.oneTimeCode.count({ where: { userId: parent.id } }),
    0,
    "no code row when nothing was texted",
  );
});
