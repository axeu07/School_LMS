import Link from "next/link";
import { Logo } from "./logo";

export const productName = "LessonBox";

/** The LessonBox app icon, for places that take an image logo. */
export const productLogo = "/brand/lessonbox-app-icon.svg";

/**
 * The LessonBox logo, linking home. `tone="dark"` on Slate Blue; `size` is
 * the wordmark size in px (the landing page header uses a larger one).
 */
export function Brand({
  tone = "light",
  size = 20,
}: {
  tone?: "light" | "dark";
  size?: number;
}) {
  return (
    <Link href="/" className="brand" aria-label={productName + " home"}>
      <Logo size={size} tone={tone} />
    </Link>
  );
}
