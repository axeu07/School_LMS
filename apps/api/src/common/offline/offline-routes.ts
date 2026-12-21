/**
 * The changes a device may keep while offline and send later. Everything
 * else needs the internet, e.g. pickup codes, emergency alerts, online tests
 * and payments. The web app has the same list (services/offline-rules.ts);
 * test/offline-sync.test.mjs fails when they differ.
 */
export const offlineRoutes: readonly (readonly [string, RegExp])[] = [
  ["POST", /^\/school\/attendance$/],
  ["POST", /^\/school\/academics\/changes$/],
  ["POST", /^\/school\/assignments\/changes$/],
  ["POST", /^\/school\/learning\/changes$/],
  ["POST", /^\/school\/leave\/changes$/],
  ["POST", /^\/school\/communication\/changes$/],
  ["POST", /^\/school\/doubts\/changes$/],
  ["POST", /^\/school\/fees\/changes$/],
  ["PUT", /^\/school\/diary$/],
  ["POST", /^\/school\/diary\/send$/],
  ["POST", /^\/school\/diary\/[^/]+\/(read|reply)$/],
  ["POST", /^\/school\/health\/incidents$/],
  ["POST", /^\/school\/health\/incidents\/[^/]+\/acknowledge$/],
  ["POST", /^\/school\/pickup\/gate\/check-in$/],
  ["POST", /^\/school\/transport\/trips$/],
  ["POST", /^\/school\/tasks\/[^/]+\/status$/],
  ["POST", /^\/school\/check-in$/],
  ["POST", /^\/school\/vendors\/orders$/],
  ["POST", /^\/school\/vendors\/orders\/[^/]+\/status$/],
  ["POST", /^\/school\/vendors\/threads\/[^/]+$/],
];

/** `path` without the "/api" prefix or query. */
export const isOfflineRoute = (method: string, path: string) =>
  offlineRoutes.some(
    ([verb, pattern]) => verb === method && pattern.test(path),
  );
