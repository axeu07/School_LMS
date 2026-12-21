import type { MetadataRoute } from "next";

// Needed when the web app is exported for the Android app (mobile/).
export const dynamic = "force-static";

/** The web app manifest (served at /manifest.webmanifest). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LessonBox",
    short_name: "LessonBox",
    description: "LMS + ERP for schools and colleges.",
    start_url: "/",
    display: "standalone",
    theme_color: "#2F4A6D",
    background_color: "#FFFFFF",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
