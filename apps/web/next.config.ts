import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local development: the API runs on 127.0.0.1, so the web app is opened on
  // 127.0.0.1 too. Then the sign-in cookie is same-site and survives a page
  // refresh. Next.js serves dev scripts only to allowed hosts.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
