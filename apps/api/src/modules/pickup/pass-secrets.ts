import { createHmac, hkdfSync, randomInt, timingSafeEqual } from "node:crypto";
import {
  passCodeAlphabet,
  passCodePattern,
  otpPattern,
  qrTokenPrefix,
} from "./lms/pickup-rules";

/**
 * Pickup pass secrets. The server never stores an OTP, fallback code or QR
 * token: only keyed hashes (HMAC-SHA256) of the OTP and code, and the
 * version a signed QR must carry. The key is derived from AUTH_SECRET for
 * this one purpose (HKDF), so rotating AUTH_SECRET invalidates every pass
 * still outstanding.
 */
let cachedKey: { from: string; key: Buffer } | undefined;
function passKey() {
  const secret = process.env.AUTH_SECRET?.trim() ?? "";
  if (secret.length < 32) throw new Error("AUTH_SECRET is not configured.");
  if (cachedKey?.from !== secret)
    cachedKey = {
      from: secret,
      key: Buffer.from(
        hkdfSync("sha256", secret, "acadmaxis", "pickup-pass-v1", 32),
      ),
    };
  return cachedKey.key;
}

const mac = (text: string) =>
  createHmac("sha256", passKey()).update(text).digest();

/** Bound to the school, the pass and the issue, so a hash can't be replayed elsewhere. */
export function secretHash(
  kind: "otp" | "code",
  schoolId: string,
  passId: string,
  version: number,
  value: string,
) {
  return mac([kind, schoolId, passId, version, value].join("|")).toString(
    "hex",
  );
}

export function sameHash(a: string, b: string) {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** A cryptographically random 6-digit OTP. */
export const newOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** A neutral fallback code typed when the QR can't be scanned: PK-XXXX-XXXX. */
export function newCode() {
  const pick = () => passCodeAlphabet[randomInt(0, passCodeAlphabet.length)];
  const part = () => pick() + pick() + pick() + pick();
  return "PK-" + part() + "-" + part();
}

/** "2026-12-04T15:30" → "202612041530". */
const compact = (stamp: string) => stamp.replace(/[-T:]/g, "");

/**
 * A signed QR token: AMXP1.<pass>.<version>.<closes>.<signature>. It names
 * its pass and expires when the pass's window closes (school local time).
 */
export function qrToken(
  schoolId: string,
  passId: string,
  version: number,
  closesAt: string,
) {
  const body = [passId, version, compact(closesAt)].join(".");
  const signature = mac("qr|" + schoolId + "|" + body)
    .subarray(0, 16)
    .toString("base64url");
  return qrTokenPrefix + body + "." + signature;
}

export type ReadSecret =
  | { kind: "otp" | "code"; value: string }
  | {
      kind: "qr";
      passId: string;
      version: number;
      /** "YYYYMMDDHHMM" in school local time. */
      closes: string;
      valid: boolean;
    }
  | { kind: "unknown" };

/** What the gate staff entered or scanned. */
export function readSecret(schoolId: string, input: string): ReadSecret {
  const value = input.trim();
  if (value.startsWith(qrTokenPrefix)) {
    const parts = value.slice(qrTokenPrefix.length).split(".");
    if (parts.length !== 4) return { kind: "unknown" };
    const [passId, version, closes, signature] = parts;
    if (!/^[0-9a-f-]{36}$/.test(passId) || !/^\d{1,6}$/.test(version))
      return { kind: "unknown" };
    if (!/^\d{12}$/.test(closes)) return { kind: "unknown" };
    const expected = mac(
      "qr|" + schoolId + "|" + [passId, version, closes].join("."),
    )
      .subarray(0, 16)
      .toString("base64url");
    const given = Buffer.from(signature);
    const valid =
      given.length === expected.length &&
      timingSafeEqual(given, Buffer.from(expected));
    return { kind: "qr", passId, version: Number(version), closes, valid };
  }
  const digits = value.replace(/\s/g, "");
  if (otpPattern.test(digits)) return { kind: "otp", value: digits };
  const code = value.toUpperCase().replace(/\s/g, "");
  if (passCodePattern.test(code)) return { kind: "code", value: code };
  return { kind: "unknown" };
}

export { compact as compactStamp };
