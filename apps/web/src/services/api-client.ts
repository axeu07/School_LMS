/**
 * Client for the ACADMAXIS API (apps/api). Used when NEXT_PUBLIC_API_URL is
 * set, e.g. http://127.0.0.1:3001/api; without it the app keeps the browser
 * demo. The access token lives only in memory. The refresh token is an
 * httpOnly cookie the browser sends to /api/auth, so a reload signs back in
 * with refresh().
 */

export const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(
  /\/+$/,
  "",
);
export const apiEnabled = apiBase !== "";

export type ApiRole =
  "super-admin" | "school-admin" | "teacher" | "student" | "parent";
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
  school: { id: string; code: string; slug: string; name: string } | null;
  role: ApiRole;
  roles: ApiRole[];
  permissions: string[];
  plan: { code: Plan; name: string } | null;
  features: string[];
  entitlementsEnforced: boolean;
  canUsePlatform: boolean;
  isPlatformOwner: boolean;
  /** Modules switched on for this school; the app hides the rest. */
  modules: string[];
  support: { reason: string; endsAt: string } | null;
};

export type SchoolOption = {
  school: (ApiBranding & { id: string }) | null;
  roles: ApiRole[];
};
export type ChooseSchool = {
  chooseSchool: true;
  selectionToken: string;
  options: SchoolOption[];
};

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

export function hasAccessToken() {
  return accessToken !== "";
}
/** Milliseconds since the current access token was issued. */
export function tokenAge() {
  return accessToken ? Date.now() - tokenIssuedAt : Infinity;
}

function remember(profile: ApiProfile) {
  accessToken = profile.accessToken;
  tokenIssuedAt = Date.now();
  return profile;
}
export function forgetToken() {
  accessToken = "";
  tokenIssuedAt = 0;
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
  init: { method?: string; body?: unknown; auth?: boolean },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiBase + path, {
      method: init.method ?? "GET",
      credentials: "include",
      headers: {
        ...(init.body !== undefined
          ? { "content-type": "application/json" }
          : {}),
        ...(init.auth && accessToken
          ? { authorization: "Bearer " + accessToken }
          : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(
      "Can't reach the ACADMAXIS server. Check your connection.",
      0,
    );
  }
  const text = await response.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok)
    throw new ApiError(messageOf(body, response.status), response.status);
  return body as T;
}

/** A signed-in request. Refreshes the access token once if it expired. */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  if (!accessToken) await refresh();
  try {
    return await send<T>(path, { ...init, auth: true });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    await refresh();
    return send<T>(path, { ...init, auth: true });
  }
}

/** A request that needs no sign-in. */
export function publicApi<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
) {
  return send<T>(path, init);
}

/** Swaps the refresh cookie for a new access token (one request at a time). */
export function refresh(): Promise<ApiProfile> {
  refreshing ??= send<ApiProfile>("/auth/refresh", { method: "POST" })
    .then(remember)
    .catch((error) => {
      forgetToken();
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
}): Promise<ApiProfile | ChooseSchool> {
  const result = await send<ApiProfile | ChooseSchool>("/auth/login", {
    method: "POST",
    body,
  });
  return "chooseSchool" in result ? result : remember(result);
}

export async function selectSchool(selectionToken: string, school: string) {
  return remember(
    await send<ApiProfile>("/auth/select", {
      method: "POST",
      body: { selectionToken, school },
    }),
  );
}

export async function switchSchool(school: string) {
  return remember(
    await api<ApiProfile>("/auth/switch", { method: "POST", body: { school } }),
  );
}

export const listMySchools = () =>
  api<{ options: SchoolOption[] }>("/auth/schools");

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

export async function logout() {
  try {
    await send("/auth/logout", { method: "POST" });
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
  /** Modules switched on for the school (always enforced). */
  modules: string[];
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
};
export type Catalog = {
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
  modules?: string[];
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
    modules?: string[];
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
