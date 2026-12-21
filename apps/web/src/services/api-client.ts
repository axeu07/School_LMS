/**
 * Client for the LessonBox API (apps/api). Used when NEXT_PUBLIC_API_URL is
 * set, e.g. http://127.0.0.1:3001/api; without it the app keeps the browser
 * demo. The access token lives only in memory. The refresh token is an
 * httpOnly cookie the browser sends to /api/auth, so a reload signs back in
 * with refresh().
 */

import {
  findRow,
  isQuiet,
  isReadable,
  isSavable,
  labelOf,
  rowKey,
  withoutNoise,
  withToday,
  type RowChange,
} from "./offline-rules";
import {
  confirmOwner,
  connectOutbox,
  endOffline,
  forgetView,
  hasWaiting,
  hold,
  isUnreachable,
  QueuedChange,
  readView,
  saveView,
  setConnected,
  sync,
  type SendInit,
} from "./offline-outbox";

export const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(
  /\/+$/,
  "",
);
export const apiEnabled = apiBase !== "";

const loopback = new Set(["localhost", "127.0.0.1"]);

/**
 * Local development: the API is on this computer, and the page may be opened
 * as localhost or 127.0.0.1. The browser treats those as different sites, so
 * the refresh cookie only comes back (and a reload stays signed in) when the
 * API is called under the same name as the page. Other hosts are unchanged.
 */
function requestBase() {
  if (typeof window === "undefined") return apiBase;
  const page = window.location.hostname;
  try {
    const api = new URL(apiBase);
    if (!loopback.has(page) || !loopback.has(api.hostname)) return apiBase;
    if (api.hostname === page) return apiBase;
    api.hostname = page;
    return api.toString().replace(/\/+$/, "");
  } catch {
    return apiBase;
  }
}

export type ApiRole =
  | "super-admin"
  | "school-admin"
  | "teacher"
  | "staff"
  | "student"
  | "parent"
  | "vendor"
  | "alumni";
export type Plan = "STARTER" | "PROFESSIONAL" | "ENTERPRISE";
export type SchoolStatus = "ACTIVE" | "TRIAL";

export type ApiBranding = {
  slug: string;
  displayName: string;
  tagline: string;
  primary: string;
  logo: string;
  code: string;
  subdomain: string;
  welcome: string;
  /** A ready-made look, e.g. "oak-ivy" ("" for the brand colour only). */
  preset?: string;
};

/** Products sold from the platform; each sets a school's defaults only. */
export type ProductType = "school" | "preschool" | "custom";
export type SignInRole = "teacher" | "student" | "parent";
export type DashboardKind = "standard" | "preschool";
/** Who signs in at a school (besides School Admins) and its dashboard. */
export type Experience = {
  signInRoles: SignInRole[];
  dashboard: DashboardKind;
};

export type ApiProfile = {
  accessToken: string;
  expiresIn: number;
  user: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    studentNumber: string | null;
  };
  school: {
    id: string;
    code: string;
    slug: string;
    name: string;
    /** Demo schools keep their records in the browser demo. */
    isDemo: boolean;
  } | null;
  /** The person's record ID in this school's people lists. */
  membershipId: string | null;
  /**
   * The profile (one role in one school) this session acts as; null for the
   * platform console and support sessions.
   */
  profileId: string | null;
  role: ApiRole;
  /** e.g. "Teacher", or a custom role's name. */
  roleName: string;
  /** A school's custom role: only the pages its permissions allow show. */
  customRole?: boolean;
  roles: ApiRole[];
  permissions: string[];
  plan: { code: Plan; name: string } | null;
  features: string[];
  entitlementsEnforced: boolean;
  canUsePlatform: boolean;
  isPlatformOwner: boolean;
  /** Modules switched on for this school; the app hides the rest. */
  modules: string[];
  /** The school's product; null on the platform console. */
  product?: ProductType | null;
  experience?: Experience | null;
  support: { reason: string; endsAt: string } | null;
  session: { id: string };
};

/**
 * A profile to open: one role someone holds in one school, or the platform
 * console (`school` and `profile` null).
 */
export type ProfileOption = {
  school: (ApiBranding & { id: string }) | null;
  profile: string | null;
  role: ApiRole;
  roleName: string;
};
/** A sign-in with several profiles: the person picks one. */
export type ChooseSchool = {
  chooseSchool: true;
  selectionToken: string;
  options: ProfileOption[];
};

/** The body that picks a profile in /auth/select and /auth/switch. */
const choiceOf = (option: ProfileOption) =>
  option.profile
    ? { profile: option.profile }
    : { school: option.school?.id ?? "platform" };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let accessToken = "";
let tokenIssuedAt = 0;
let refreshing: Promise<ApiProfile> | null = null;

/**
 * Which profile the token belongs to. When it changes (a profile switch,
 * here or in another tab, or signing out) the epoch moves on: responses to
 * requests sent before then are dropped, never applied or replayed.
 */
let profileKey = "";
let epoch = 0;
const profileListeners = new Set<() => void>();

/** Calls `listener` whenever the active profile changes. */
export function onProfileChange(listener: () => void) {
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}
export const profileEpoch = () => epoch;

function setProfileKey(key: string) {
  if (key === profileKey) return;
  const changed = profileKey !== "";
  profileKey = key;
  if (!changed) return;
  epoch += 1;
  profileListeners.forEach((listener) => listener());
}

/** A response that belongs to a profile that is no longer active. */
export class StaleResponseError extends Error {
  constructor() {
    super("Your profile changed, so this result was discarded.");
  }
}

export function hasAccessToken() {
  return accessToken !== "";
}
/** Milliseconds since the current access token was issued. */
export function tokenAge() {
  return accessToken ? Date.now() - tokenIssuedAt : Infinity;
}

function remember(profile: ApiProfile) {
  signOutWaits(false);
  accessToken = profile.accessToken;
  tokenIssuedAt = Date.now();
  setProfileKey(
    [
      profile.session?.id ?? "",
      profile.school?.id ?? "platform",
      profile.profileId ?? profile.role,
      profile.support ? "support" : "",
    ].join(":"),
  );
  // Only a client school's own people work offline: demo schools already
  // keep their records here, and support sessions leave nothing behind.
  confirmOwner(
    profile.school &&
      !profile.school.isDemo &&
      !profile.support &&
      profile.membershipId
      ? [
          profile.user.id,
          profile.school.id,
          profile.profileId ?? profile.role,
        ].join(":")
      : null,
  );
  return profile;
}
export function forgetToken() {
  accessToken = "";
  tokenIssuedAt = 0;
  setProfileKey("");
}

function messageOf(body: unknown, status: number) {
  const message = (body as { message?: unknown } | null)?.message;
  if (Array.isArray(message)) return String(message[0]);
  if (typeof message === "string" && message) return message;
  if (status === 429) return "Too many attempts. Please wait a minute.";
  return status >= 500
    ? "The server couldn't complete this. Try again shortly."
    : "Something went wrong.";
}

async function send<T>(
  path: string,
  init: SendInit & { auth?: boolean },
): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(requestBase() + path, {
      method: init.method ?? "GET",
      credentials: "include",
      headers: {
        ...(init.body !== undefined
          ? { "content-type": "application/json" }
          : {}),
        ...(init.auth && accessToken
          ? { authorization: "Bearer " + accessToken }
          : {}),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      ...(init.timeout ? { signal: AbortSignal.timeout(init.timeout) } : {}),
    });
    text = await response.text();
  } catch {
    setConnected(false);
    throw new ApiError(
      "Can't reach the LessonBox server. Check your connection.",
      0,
    );
  }
  if ([502, 503, 504].includes(response.status)) {
    // A gateway answered for a server that is down or restarting.
    setConnected(false);
    throw new ApiError(messageOf(null, response.status), response.status);
  }
  setConnected(true);
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok)
    throw new ApiError(messageOf(body, response.status), response.status);
  return body as T;
}

/**
 * A signed-in request to the server. Refreshes the access token once if it expired. If
 * the profile changes while it runs, it throws StaleResponseError instead
 * of returning (or retrying as) the new profile.
 */
async function request<T>(path: string, init: SendInit = {}): Promise<T> {
  const started = epoch;
  const current = <R>(value: R) => {
    if (epoch !== started) throw new StaleResponseError();
    return value;
  };
  if (!accessToken) current(await refresh());
  try {
    return current(await send<T>(path, { ...init, auth: true }));
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    current(await refresh());
    return current(await send<T>(path, { ...init, auth: true }));
  }
}

connectOutbox(request, () =>
  send("/health", { timeout: 8_000 }).then(
    () => {},
    () => {},
  ),
);

/** Sends waiting changes first, so a load or save sees them; not for long. */
const catchUp = () =>
  Promise.race([sync(), new Promise((settle) => setTimeout(settle, 10_000))]);

/** What a save tells the device, in case it has to wait there. */
export type OfflineHint = {
  /** The records before the change, to notice someone else's. */
  before?: unknown;
  /** Extra records by name ("marks", "diary"). */
  base?: Record<string, Record<string, unknown> | null>;
  /** The records with the change in, shown until it is sent. */
  view?: { path: string; next: unknown };
};

/**
 * A signed-in request that also works offline where it can
 * (offline-rules.ts): records come from this device's saved copy, and a
 * change waits on the device and throws QueuedChange, which means "saved,
 * will be sent". Anything else fails as before.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; offline?: OfflineHint } = {},
): Promise<T> {
  const { method = "GET", body, offline } = init;
  if (method === "GET" && isReadable(path)) return read<T>(path);
  if (!isSavable(method, path, body) || !globalThis.crypto?.randomUUID)
    return request<T>(path, { method, body });

  const id = crypto.randomUUID();
  const madeAt = new Date().toISOString();
  const wait = async (error: unknown, attempted = false): Promise<never> => {
    const kept = withoutNoise(path, body, offline?.before);
    const rows = (kept as { changes?: RowChange[] } | undefined)?.changes;
    const base = { ...offline?.base };
    for (const row of rows ?? [])
      base[rowKey(row)] = findRow(offline?.before, row);
    const saved =
      rows?.length === 0 ||
      (await hold({
        id,
        method,
        path,
        body: kept,
        madeAt,
        label: labelOf(path, kept),
        quiet: isQuiet(path, kept, offline?.before),
        base,
        attempted,
      }));
    if (!saved) throw error;
    if (offline?.view) await saveView(offline.view.path, offline.view.next);
    throw new QueuedChange();
  };
  if (hasWaiting()) {
    // Earlier changes go first; if they can't, this one queues behind them.
    await catchUp();
    if (hasWaiting())
      return wait(new ApiError("Earlier changes are still waiting.", 0));
  }
  // With no network at all, nothing can have reached the server.
  const online = navigator.onLine !== false;
  try {
    return await request<T>(path, {
      method,
      body,
      headers: { "x-change-id": id },
      timeout: 45_000,
    });
  } catch (error) {
    if (!isUnreachable(error)) throw error;
    return wait(error, online);
  }
}

async function read<T>(path: string): Promise<T> {
  const started = epoch;
  if (hasWaiting()) await catchUp();
  try {
    const doc = await request<T>(path, { timeout: 20_000 });
    void saveView(path, doc);
    return doc;
  } catch (error) {
    if (error instanceof ApiError && error.status === 403)
      void forgetView(path);
    if (!isUnreachable(error)) throw error;
    const kept = await readView<T>(path);
    if (epoch !== started) throw new StaleResponseError();
    if (kept === null) throw error;
    return withToday(kept, new Date());
  }
}

/**
 * Listens to a route's live updates (server-sent events) until the server
 * ends the stream or `signal` stops it. EventSource can't send the access
 * token, so this reads the stream itself. Refreshes an expired token once,
 * like api(), and stops if the profile changes.
 */
export async function apiStream(
  path: string,
  onEvent: (name: string, data: string) => void,
  signal: AbortSignal,
) {
  const started = epoch;
  const open = () =>
    fetch(requestBase() + path, {
      credentials: "include",
      headers: {
        accept: "text/event-stream",
        authorization: "Bearer " + accessToken,
      },
      signal,
    });
  if (!accessToken) await refresh();
  let response = await open();
  if (response.status === 401) {
    await refresh();
    response = await open();
  }
  if (!response.ok || !response.body)
    throw new ApiError(messageOf(null, response.status), response.status);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    if (epoch !== started) {
      void reader.cancel();
      throw new StaleResponseError();
    }
    buffer += value;
    for (let end = buffer.indexOf("\n\n"); end >= 0;) {
      const lines = buffer.slice(0, end).split("\n");
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf("\n\n");
      const field = (name: string) =>
        lines
          .filter((line) => line.startsWith(name + ": "))
          .map((line) => line.slice(name.length + 2))
          .join("\n");
      if (field("event")) onEvent(field("event"), field("data"));
    }
  }
}

/** A request that needs no sign-in. */
export function publicApi<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
) {
  return send<T>(path, init);
}

const refreshListeners = new Set<(profile: ApiProfile) => void>();
/** Runs after every successful refresh, whatever triggered it. */
export function onRefresh(listener: (profile: ApiProfile) => void) {
  refreshListeners.add(listener);
  return () => refreshListeners.delete(listener);
}

/**
 * Swaps the refresh cookie for a new access token (one request at a time).
 * Each refresh token works once, so when another tab refreshed with the same
 * cookie first, this request is refused although the session is open; the
 * browser now holds that tab's new cookie, so one retry sends it. A session
 * that really ended is refused again.
 */
export function refresh(): Promise<ApiProfile> {
  const swap = async () => {
    await finishSignOut();
    return send<ApiProfile>("/auth/refresh", { method: "POST" });
  };
  refreshing ??= swap()
    .catch((error: unknown) => {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      return new Promise((settle) => setTimeout(settle, 250)).then(swap);
    })
    .then(remember)
    .then((profile) => {
      // Whoever asked for the refresh, the session takes the server's view
      // of modules, permissions and the school's product.
      refreshListeners.forEach((listener) => listener(profile));
      return profile;
    })
    .catch((error: unknown) => {
      const status = error instanceof ApiError ? error.status : 0;
      // No answer doesn't mean signed out: keep the session for offline use.
      if (isUnreachable(error) || status >= 500 || status === 429) throw error;
      forgetToken();
      if (status === 401) void endOffline(false);
      throw error;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/* ---------- Sign-in ---------- */

export async function login(body: {
  schoolCode?: string;
  identifier: string;
  password: string;
  /** Open this role's profile directly when the person holds it. */
  role?: ApiRole;
}): Promise<ApiProfile | ChooseSchool> {
  const result = await send<ApiProfile | ChooseSchool>("/auth/login", {
    method: "POST",
    body,
  });
  return "chooseSchool" in result ? result : remember(result);
}

export async function selectProfile(
  selectionToken: string,
  option: ProfileOption,
) {
  return remember(
    await send<ApiProfile>("/auth/select", {
      method: "POST",
      body: { selectionToken, ...choiceOf(option) },
    }),
  );
}

/** Opens another of the person's profiles without signing in again. */
export async function switchProfile(option: ProfileOption) {
  return remember(
    await api<ApiProfile>("/auth/switch", {
      method: "POST",
      body: choiceOf(option),
    }),
  );
}

/** The profiles this session may switch to, and the current one. */
export const listMyProfiles = () =>
  api<{ current: string | null; options: ProfileOption[] }>("/auth/profiles");

export const requestOtp = (schoolCode: string, phone: string) =>
  send("/auth/otp/request", { method: "POST", body: { schoolCode, phone } });

export async function verifyOtp(
  schoolCode: string,
  phone: string,
  code: string,
) {
  return remember(
    await send<ApiProfile>("/auth/otp/verify", {
      method: "POST",
      body: { schoolCode, phone, code },
    }),
  );
}

export const forgotPassword = (
  schoolCode: string | undefined,
  identifier: string,
) =>
  send("/auth/password/forgot", {
    method: "POST",
    body: { schoolCode, identifier },
  });

export const completeWithCode = (
  kind: "reset" | "setup",
  body: {
    schoolCode?: string;
    identifier: string;
    code: string;
    newPassword: string;
  },
) =>
  send(kind === "reset" ? "/auth/password/reset" : "/auth/account/setup", {
    method: "POST",
    body,
  });

/**
 * Signing out without internet: this device forgets everything at once, and
 * the server's session is ended before anything else is asked of it.
 */
const signOutKey = "lessonbox-sign-out";
const signOutWaits = (next?: boolean) => {
  try {
    if (next) localStorage.setItem(signOutKey, "1");
    else if (next === false) localStorage.removeItem(signOutKey);
    return localStorage.getItem(signOutKey) === "1";
  } catch {
    return false;
  }
};
async function finishSignOut() {
  if (!signOutWaits()) return;
  await send("/auth/logout", { method: "POST" });
  signOutWaits(false);
}

export async function logout() {
  await endOffline(true);
  try {
    await send("/auth/logout", { method: "POST" });
  } catch (error) {
    if (isUnreachable(error)) signOutWaits(true);
    throw error;
  } finally {
    forgetToken();
  }
}

export async function endSupport() {
  return remember(
    await api<ApiProfile>("/auth/support/end", { method: "POST" }),
  );
}

/* ---------- Branding ---------- */

export const lookupSchool = (key: string) =>
  send<ApiBranding>("/schools/lookup/" + encodeURIComponent(key.trim()), {});

/** The signed-in school's branding (limited per person, not per network). */
export const schoolBranding = () => api<ApiBranding>("/school/branding");

export const saveSchoolBranding = (branding: Omit<ApiBranding, "slug">) =>
  api<ApiBranding>("/school/branding", { method: "PUT", body: branding });

/* ---------- Super Admin ---------- */

export type PlatformSchool = {
  id: string;
  location: string;
  plan: Plan;
  planName: string;
  status: SchoolStatus;
  isActive: boolean;
  productType: ProductType;
  productName: string;
  /** Modules switched on for the school (always enforced). */
  modules: string[];
  /** Who signs in and the dashboard (its choices over its product's). */
  experience: Experience;
  experienceChoices: Partial<Experience>;
  settings: Record<string, unknown>;
  /** Future commercial use. */
  features: string[];
  featureOverrides: Record<string, boolean>;
  createdAt: string;
  branding: ApiBranding;
  students: number;
  teachers: number;
  admins: { name: string; email: string | null; invitePending: boolean }[];
};

export type ModuleInfo = {
  label: string;
  foundation?: boolean;
  custom?: boolean;
  /** No server backend yet: its records exist only in the browser demo. */
  pending?: boolean;
  /** Modules this one's workflow reads (it can't be on without them). */
  requires?: string[];
};

/**
 * Why a set of switched-on modules breaks a dependency, one sentence each,
 * worded as the API words it (modules/platform/modules.ts).
 */
export function moduleDependencyProblems(
  catalog: Catalog | null,
  next: string[],
  before?: string[],
) {
  const modules = catalog?.modules ?? {};
  const on = new Set(next);
  const problems: string[] = [];
  for (const [key, info] of Object.entries(modules)) {
    if (!on.has(key)) continue;
    for (const needed of info.requires ?? []) {
      if (on.has(needed) || modules[needed]?.foundation) continue;
      const label = info.label;
      const neededLabel = modules[needed]?.label ?? needed;
      problems.push(
        before?.includes(needed) && before.includes(key)
          ? neededLabel +
              " can't be switched off while " +
              label +
              " is on, because " +
              label +
              " uses it. Switch off " +
              label +
              " first."
          : label +
              " needs " +
              neededLabel +
              ". Switch on " +
              neededLabel +
              " too.",
      );
    }
  }
  return problems;
}
export type ProductInfo = {
  label: string;
  description: string;
  /** The product's default modules (foundation included). */
  modules: string[];
  signInRoles: SignInRole[];
  dashboard: DashboardKind;
};

export type Catalog = {
  products: Record<ProductType, ProductInfo>;
  dashboards: Record<DashboardKind, { label: string; available: boolean }>;
  signInRoles: SignInRole[];
  modules: Record<string, ModuleInfo>;
  /** Future commercial use. */
  features: Record<string, string>;
  plans: Record<Plan, { name: string; features: string[] }>;
};

export const platformCatalog = () => api<Catalog>("/platform/catalog");
export const platformSchools = () =>
  api<{ schools: PlatformSchool[] }>("/platform/schools");

export const createSchool = (body: {
  name: string;
  code: string;
  subdomain: string;
  location?: string;
  status: SchoolStatus;
  productType?: ProductType;
  modules?: string[];
  signInRoles?: SignInRole[];
  dashboard?: DashboardKind;
  primary?: string;
  tagline?: string;
  welcome?: string;
  adminName: string;
  adminEmail: string;
}) =>
  api<{ school: PlatformSchool; invite: "invited" | "added" }>(
    "/platform/schools",
    { method: "POST", body },
  );

export const updateSchool = (
  id: string,
  body: {
    location?: string;
    plan?: Plan;
    status?: SchoolStatus;
    isActive?: boolean;
    /** Changing it keeps the school's setup unless applyDefaults is true. */
    productType?: ProductType;
    applyDefaults?: boolean;
    modules?: string[];
    signInRoles?: SignInRole[];
    dashboard?: DashboardKind;
    settings?: Record<string, unknown>;
  },
) => api("/platform/schools/" + id, { method: "PATCH", body });

/* ---------- Super Admins (Platform Owner) ---------- */

export type PlatformAdmin = {
  id: string;
  name: string;
  email: string | null;
  isOwner: boolean;
  isActive: boolean;
  invitePending: boolean;
  lastSignInAt: string | null;
};

export const platformAdmins = () =>
  api<{ admins: PlatformAdmin[] }>("/platform/admins");

export const addPlatformAdmin = (body: {
  name: string;
  email: string;
  currentPassword: string;
}) =>
  api<{ id: string; invite: "invited" | "added" }>("/platform/admins", {
    method: "POST",
    body,
  });

export const removePlatformAdmin = (id: string, currentPassword: string) =>
  api("/platform/admins/" + id + "/remove", {
    method: "POST",
    body: { currentPassword },
  });

export const savePlatformBranding = (
  id: string,
  branding: Omit<ApiBranding, "slug">,
) =>
  api<ApiBranding>("/platform/schools/" + id + "/branding", {
    method: "PUT",
    body: branding,
  });

export const resendInvite = (id: string, email: string) =>
  api("/platform/schools/" + id + "/invite", {
    method: "POST",
    body: { email },
  });

export async function startSupport(schoolId: string, reason: string) {
  return remember(
    await api<ApiProfile>("/platform/support", {
      method: "POST",
      body: { schoolId, reason },
    }),
  );
}

/* ---------- People: account activation (client schools) ---------- */

export type AccountKind = "teacher" | "student" | "parent" | "staff";
export type Activation = {
  state:
    "active" | "invited" | "confirming" | "pending" | "unreachable" | "closed";
  invitedAt: string | null;
};
export type AccountRow = { id: string } & Partial<
  Record<AccountKind, Activation>
>;
export type InviteResult = {
  sent: number;
  skipped: { id: string; reason: string }[];
  /** Students' activation codes: shown once, never stored. */
  codes: { id: string; name: string; studentNumber: string; code: string }[];
};

export const listAccounts = () =>
  api<{ people: AccountRow[] }>("/school/accounts");

export const inviteAccounts = (kind: AccountKind, ids: string[]) =>
  api<InviteResult>("/school/accounts/invite", {
    method: "POST",
    body: { kind, ids },
  });

/* ---------- The signed-in school (client settings page) ---------- */

export type SchoolProfile = {
  name: string;
  code: string;
  slug: string;
  subdomain: string | null;
  location: string | null;
  status: "ACTIVE" | "TRIAL";
  modules: { key: string; label: string; foundation: boolean }[];
};

export const schoolProfile = () => api<SchoolProfile>("/school/profile");

/** A parent's linked children, from the server (AccessPolicyService). */
export const myChildren = () =>
  api<{
    children: { id: string; name: string; studentNumber: string | null }[];
  }>("/me/children");

/** Profiles other schools linked to this account, waiting for its owner. */
export type Invitation = { id: string; school: string; roleName: string };
export const listInvitations = () => api<Invitation[]>("/auth/invitations");
export const acceptInvitation = (id: string) =>
  api("/auth/invitations/" + id + "/accept", { method: "POST" });
