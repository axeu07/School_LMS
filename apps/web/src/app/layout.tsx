import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import {
  DM_Mono,
  DM_Serif_Display,
  Fredoka,
  Inter,
  Manrope,
  Nunito,
  Nunito_Sans,
  Plus_Jakarta_Sans,
} from "next/font/google";
import "@/styles/globals.css";
import "@/styles/growth-and-assistant.css";
import "@/styles/leave.css";
import "@/styles/attendance-heatmap.css";
import "@/styles/calendar-and-messages.css";
import "@/styles/motion.css";
import "@/styles/role-themes.css";
import "@/styles/senior-student.css";
import "@/styles/dashboard-glance.css";
import "@/styles/dashboard.css";
// The LessonBox global theme: loaded after the component styles so its
// tokens and rules are the default everywhere.
import "@/styles/theme.css";
import "@/styles/preschool.css";
import "@/styles/vendors.css";
import "@/styles/brand-theme.css";
// The school design system ([data-ui="ax"], docs/ui-redesign/design-system.md).
import "@/styles/admin-ui.css";
// A school's ready-made look (data-theme="oak-ivy"): last, so it wins.
import "@/styles/oak-ivy.css";
// The public landing page's brighter colours (scoped to .marketing-page).
import "@/styles/landing.css";
// Staff and teacher check-in (camera, location, photos).
import "@/styles/check-in.css";
// The offline bar and its list of changes.
import "@/styles/offline.css";
// Phone layout fixes (max-width: 625px): after everything they adjust.
import "@/styles/phone.css";
import { MotionLayer } from "@/components/common/motion-layer";

// Self-hosted variable fonts (next/font): Inter for body and UI, Plus Jakarta
// Sans for the logo and headings.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-jakarta",
});
// The Oak & Ivy look (data-theme="oak-ivy"), as on the school's website:
// Fredoka for headings and numbers, Nunito Sans for text.
const fredoka = Fredoka({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-fredoka",
});
const nunitoSans = Nunito_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-nunito-sans",
});
const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-dm-mono",
});

// Rounded, friendly face for the student workspace.
const nunito = Nunito({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-nunito",
});

// School admin design system: Manrope for UI, DM Serif Display for the
// school name and greeting (docs/ui-redesign/design-system.md).
const manrope = Manrope({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-manrope",
});
const dmSerif = DM_Serif_Display({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  variable: "--font-dm-serif",
});

export const metadata: Metadata = {
  title: "LessonBox | LMS + ERP for schools",
  description:
    "LessonBox: learning management and school ERP for schools and colleges.",
  applicationName: "LessonBox",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  openGraph: {
    title: "LessonBox",
    description: "LMS + ERP for schools and colleges.",
    siteName: "LessonBox",
    images: ["/icon-512.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#2F4A6D",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={[
        inter.variable,
        jakarta.variable,
        fredoka.variable,
        nunitoSans.variable,
        dmMono.variable,
        nunito.variable,
        manrope.variable,
        dmSerif.variable,
      ].join(" ")}
    >
      <body suppressHydrationWarning>
        {children}
        <MotionLayer />
      </body>
    </html>
  );
}
