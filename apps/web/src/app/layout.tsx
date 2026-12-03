import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  DM_Serif_Display,
  Fraunces,
  Inter,
  Manrope,
  Nunito,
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
import "@/styles/preschool.css";
import "@/styles/admin-ui.css";
import { MotionLayer } from "@/components/common/motion-layer";

// Self-hosted variable font: crisp hinting at every weight (incl. 650/750)
// and identical rendering across Windows, macOS and mobile.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});
// Rounded, friendly face for the student workspace.
const nunito = Nunito({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-nunito",
});
// Calm editorial serif for parent headings.
const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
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
  title: "ACADMAXIS | School and preschool demo",
  description:
    "Explore an interactive learning management system demo for schools and colleges.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={[
        inter.variable,
        nunito.variable,
        fraunces.variable,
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
