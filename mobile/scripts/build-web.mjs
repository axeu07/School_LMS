/**
 * Builds the web app as static files in mobile/www, for the Android app.
 * It builds a copy in mobile/.build, so a running `next dev` and the normal
 * web build are untouched. The API address is left empty on purpose: the app
 * carries the browser demo.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(mobile, "..");
const web = join(root, "apps", "web");
const copy = join(mobile, ".build", "web");
const out = join(mobile, "www");

// Keep .next between runs: it holds the build cache.
mkdirSync(copy, { recursive: true });
for (const name of ["src", "public"])
  rmSync(join(copy, name), { recursive: true, force: true });
const skip = new Set([
  "node_modules",
  ".next",
  "tests",
  "tsconfig.tsbuildinfo",
]);
cpSync(web, copy, {
  recursive: true,
  filter: (path) =>
    !skip.has(basename(path)) &&
    (!basename(path).startsWith(".env") || path === web),
});
writeFileSync(
  join(copy, "next.config.ts"),
  `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  turbopack: { root: ${JSON.stringify(root)} },
};

export default nextConfig;
`,
);

// A static export can't add sign-in addresses at run time.
const signIn = join(copy, "src", "app", "login", "[scope]", "page.tsx");
const source = readFileSync(signIn, "utf8");
const fixed = source.replace("dynamicParams = true", "dynamicParams = false");
if (fixed === source) throw new Error("dynamicParams not found in " + signIn);
writeFileSync(signIn, fixed);

const next = join(root, "node_modules", "next", "dist", "bin", "next");
const run = spawnSync(process.execPath, [next, "build"], {
  cwd: copy,
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_API_URL: "",
    NEXT_PUBLIC_SHOWCASE: "",
    NEXT_PUBLIC_MOBILE_APP: "1",
    NEXT_TELEMETRY_DISABLED: "1",
  },
});
if (run.status !== 0) process.exit(run.status ?? 1);
if (!existsSync(join(copy, "out", "index.html")))
  throw new Error("The static export has no index.html.");
rmSync(out, { recursive: true, force: true });
cpSync(join(copy, "out"), out, { recursive: true });
flattenPrefetchFiles(out);
console.log("Web files are in " + out);

/**
 * On Windows, Next writes the prefetch file "__next.demo.x.txt" as folders
 * ("__next.demo/x.txt"). The app asks for the first name; without it, taps
 * reload the whole page.
 */
function flattenPrefetchFiles(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(folder, entry.name);
    if (!entry.name.startsWith("__next.")) {
      flattenPrefetchFiles(path);
      continue;
    }
    for (const file of readdirSync(path, {
      recursive: true,
      withFileTypes: true,
    }))
      if (file.isFile()) {
        const from = join(file.parentPath, file.name);
        renameSync(
          from,
          join(folder, relative(folder, from).split(sep).join(".")),
        );
      }
    rmSync(path, { recursive: true });
  }
}
