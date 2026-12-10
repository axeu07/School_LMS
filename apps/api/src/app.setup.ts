import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { raw } from "express";
import { HttpAdapterHost } from "@nestjs/core";
import {
  ErrorLoggingFilter,
  requestId,
} from "./common/security/request-tracking";
import type { ApiConfiguration } from "./config/api.config";

/** Shared by main.ts and the API tests so both run the same setup. */
export function configureApp(app: NestExpressApplication): ApiConfiguration {
  const settings = app.get(ConfigService).getOrThrow<ApiConfiguration>("api");

  // Behind a load balancer, trust it so rate limits see the real client IP.
  if (settings.trustProxy) app.set("trust proxy", settings.trustProxy);
  app.disable("x-powered-by");
  app.use(requestId);
  app.useGlobalFilters(
    new ErrorLoggingFilter(app.get(HttpAdapterHost).httpAdapter),
  );
  // Security headers. The API serves JSON only, so the strictest CSP fits.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: "same-site" },
    }),
  );
  // Room for a branding logo (a data URL of up to ~280 KB) and a bulk
  // import of 1,000 rows (about 700 KB of JSON); nothing larger.
  // Razorpay webhooks are verified against the exact bytes sent, so that
  // route keeps its body raw (the JSON parser then skips it).
  app.use(
    "/api/payments/razorpay/webhook",
    raw({ type: () => true, limit: "256kb" }),
  );
  app.useBodyParser("json", { limit: "1mb" });
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.setGlobalPrefix("api");
  // credentials: true lets the web app send the refresh cookie.
  app.enableCors({ origin: settings.origins, credentials: true });
  app.enableShutdownHooks();
  return settings;
}
