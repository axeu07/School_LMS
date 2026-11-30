/**
 * Sign-in rules. These match the demo sign-in in apps/web
 * (services/auth-model.ts) so the experience is the same once connected.
 */
export const authPolicy = {
  /** Failed password attempts before the account is locked. */
  lockAfterFailures: 5,
  lockMinutes: 5,
  /** Signed out after this long without activity. */
  idleTimeoutMinutes: 15,
  /** Signed out after this long regardless of activity. */
  sessionMaxHours: 12,
  accessTokenMinutes: 15,
  codeMinutes: 10,
  codeAttempts: 5,
  resendSeconds: 30,
  /** An onboarding invite stays valid for 72 hours. */
  setupCodeMinutes: 72 * 60,
  /** Time to pick a school after an email sign-in. */
  selectionMinutes: 5,
  /** Longest Super Admin support session. */
  supportMaxMinutes: 60,
} as const;

export const refreshCookieName = "acadmaxis_rt";
export const refreshCookiePath = "/api/auth";
export const tokenIssuer = "acadmaxis-api";
export const tokenAudience = "acadmaxis-web";
export const selectionAudience = "acadmaxis-select";

export const messages = {
  signInFailed: "The email, student number or password is incorrect.",
  codeSent:
    "If the details match an account, a code is on its way. It expires in " +
    authPolicy.codeMinutes +
    " minutes.",
  codeInvalid: "That code is incorrect or has expired.",
  alreadySetUp:
    "This account is already set up. Sign in with your password, or use Forgot password.",
  codeExpired: "This code has expired. Request a new one.",
  codeTooManyTries: "Too many incorrect codes. Request a new one.",
  sessionEnded: "Your session has ended. Please sign in again.",
  sessionIdle: "You were signed out after a period of inactivity.",
  wrongPassword: "Your current password is incorrect.",
  selectionExpired: "That took too long. Please sign in again.",
  noSuchSchool: "You don't have access to that school.",
  noSuchProfile: "You don't have access to that profile.",
  chooseProfile: "Choose which profile to open.",
  endSupportFirst: "End the support session first.",
} as const;

export function lockedMessage(minutes: number) {
  return (
    "Too many failed attempts. Try again in " +
    minutes +
    (minutes === 1 ? " minute." : " minutes.")
  );
}
