import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// api-client.ts uses a constructor parameter property (ApiError), which
// Node's type stripping can't run, so this one file is transpiled.
const ts = createRequire(import.meta.url)("typescript");

registerHooks({
  load(url, context, next) {
    if (!url.endsWith("/services/api-client.ts")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next(
        new URL("../src/" + specifier.slice(2) + ".ts", import.meta.url).href,
        context,
      );
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith(".ts")
    ) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});

process.env.NEXT_PUBLIC_API_URL = "http://api.test/api";
const client = await import("../src/services/api-client.ts");

/** Answers each /auth/refresh call with the next status in `statuses`. */
function serve(statuses) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, credentials: init.credentials });
    const status = statuses.shift();
    const body =
      status === 200
        ? { accessToken: "token-" + calls.length, role: "school-admin" }
        : { message: "Your session has ended. Please sign in again." };
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
}

test("refresh: another tab rotated the cookie first, so one retry keeps this tab signed in", async () => {
  const calls = serve([401, 200]);
  const profile = await client.refresh();
  assert.equal(profile.accessToken, "token-2");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.url.endsWith("/auth/refresh")));
  assert.ok(calls.every((call) => call.credentials === "include"));
});

test("refresh: a session that really ended is still refused (one retry only)", async () => {
  const calls = serve([401, 401, 200]);
  await assert.rejects(client.refresh(), (error) => error.status === 401);
  assert.equal(calls.length, 2);
});

test("refresh: other failures are not retried", async () => {
  const calls = serve([429, 200]);
  await assert.rejects(client.refresh(), (error) => error.status === 429);
  assert.equal(calls.length, 1);
});

test("refresh: concurrent calls in one tab share a single request", async () => {
  const calls = serve([200, 200]);
  const [a, b] = await Promise.all([client.refresh(), client.refresh()]);
  assert.equal(a, b);
  assert.equal(calls.length, 1);
});
