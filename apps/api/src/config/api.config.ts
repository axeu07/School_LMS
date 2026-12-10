import { registerAs } from "@nestjs/config";

export interface ApiConfiguration {
  host: string;
  port: number;
  origins: string[];
  /** Express "trust proxy" value; 0 (off) unless behind a proxy. */
  trustProxy: number;
  /** The web app's address, used in links inside emails. */
  webAppUrl: string;
  /** Block modules outside a school's plan. Off until the plan matrix is confirmed. */
  entitlementsEnforced: boolean;
}

export const apiConfig = registerAs("api", (): ApiConfiguration => {
  const port = Number(process.env.API_PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer between 1 and 65535.");
  }
  const trustProxy = Number(process.env.TRUST_PROXY || 0);
  if (!Number.isInteger(trustProxy) || trustProxy < 0) {
    throw new Error("TRUST_PROXY must be the number of proxies (0 if none).");
  }
  const origins = (
    process.env.WEB_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const webAppUrl = (
    process.env.WEB_APP_URL?.trim() ||
    origins[0] ||
    ""
  ).replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/.test(webAppUrl)) {
    throw new Error("WEB_APP_URL must be the web app's http(s) address.");
  }

  return {
    host: process.env.API_HOST ?? "127.0.0.1",
    port,
    origins,
    trustProxy,
    webAppUrl,
    entitlementsEnforced:
      process.env.ENTITLEMENTS_ENFORCED?.trim().toLowerCase() === "true",
  };
});
