import Link from "next/link";
import { Logo } from "./logo";

export const productName = "LessonBox";

/** The LessonBox app icon, for places that take an image logo. */
export const productLogo = "/brand/lessonbox-app-icon.svg";

/** The LessonBox logo, linking home. `tone="dark"` on Slate Blue. */
export function Brand({ tone = "light" }: { tone?: "light" | "dark" }) {
  return (
    <Link href="/" className="brand" aria-label={productName + " home"}>
      <Logo size={20} tone={tone} />
    </Link>
  );
}
