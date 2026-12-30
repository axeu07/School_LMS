/**
 * Builds the signed APK: web files, then Capacitor's copy step, then Gradle.
 * The result is mobile/dist/LessonBox-<version>.apk.
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const android = join(mobile, "android");
const windows = process.platform === "win32";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: mobile,
    stdio: "inherit",
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const sdk = [
  process.env.ANDROID_HOME,
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Android", "Sdk"),
  join(homedir(), "Library", "Android", "sdk"),
  join(homedir(), "Android", "Sdk"),
].find((path) => path && existsSync(path));
if (!sdk) throw new Error("Android SDK not found. Set ANDROID_HOME.");
const local = join(android, "local.properties");
if (!existsSync(local))
  writeFileSync(local, "sdk.dir=" + sdk.replaceAll("\\", "/") + "\n");

const java = [
  process.env.JAVA_HOME,
  "C:/Program Files/Android/openjdk/jdk-21.0.8",
].find((path) => path && existsSync(path));

run(process.execPath, [join("scripts", "build-web.mjs")]);
run(process.execPath, [
  join("node_modules", "@capacitor", "cli", "bin", "capacitor"),
  "sync",
  "android",
]);
run(windows ? ".\\gradlew.bat" : "./gradlew", ["assembleRelease"], {
  cwd: android,
  shell: windows,
  env: java ? { ...process.env, JAVA_HOME: java } : process.env,
});

const gradle = readFileSync(join(android, "app", "build.gradle"), "utf8");
const version = gradle.match(/versionName "([^"]+)"/)[1];
const output = join(android, "app", "build", "outputs", "apk", "release");
const signed = join(output, "app-release.apk");
if (!existsSync(signed))
  throw new Error("No signed APK: is the signing folder in place? " + output);
const apk = join(mobile, "dist", "LessonBox-" + version + ".apk");
mkdirSync(dirname(apk), { recursive: true });
copyFileSync(signed, apk);
console.log("APK: " + apk);
