/**
 * The LessonBox logo: a graduation cap whose flat top is a 2×2 grid of app
 * tiles. Files for other uses (favicon, emails, print) are in public/brand/.
 */

const slate = "#2F4A6D";
const sky = "#6FA3D6";

/** The mark alone. `tone="dark"` is for Slate Blue backgrounds. */
export function LogoMark({
  tone = "light",
  size = 32,
  title,
}: {
  tone?: "light" | "dark";
  /** Height in px; the width follows the 108:96 shape. */
  size?: number;
  /** Set when the mark stands alone; otherwise it is decorative. */
  title?: string;
}) {
  const tile = tone === "dark" ? "#FFFFFF" : slate;
  return (
    <svg
      className="lb-mark"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="-54 -50 108 96"
      width={Math.round((size * 108) / 96)}
      height={size}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path
        d="M-26 2 L0 16 L26 2 L26 22 C26 30 14 36 0 36 C-14 36 -26 30 -26 22 Z"
        fill={sky}
        className="lb-sky"
      />
      <g transform="translate(0 -14) scale(1 0.58) rotate(45)">
        <rect
          x="-32"
          y="-32"
          width="30"
          height="30"
          rx="7"
          fill={tile}
          className="lb-tile"
        />
        <rect
          x="2"
          y="-32"
          width="30"
          height="30"
          rx="7"
          fill={sky}
          className="lb-sky"
        />
        <rect
          x="-32"
          y="2"
          width="30"
          height="30"
          rx="7"
          fill={tile}
          className="lb-tile"
        />
        <rect
          x="2"
          y="2"
          width="30"
          height="30"
          rx="7"
          fill={tile}
          className="lb-tile"
        />
      </g>
      <path
        d="M41 -13 C44 -8 44 0 44 7"
        fill="none"
        stroke={sky}
        className="lb-sky-line"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="44" cy="12" r="4.5" fill={sky} className="lb-sky" />
    </svg>
  );
}

/**
 * Mark and wordmark. The mark is 1.6 × the wordmark size tall, with a gap
 * of 0.35 × the mark height; the tagline is 0.18 × the wordmark size.
 */
export function Logo({
  variant = "full",
  tone = "light",
  showTagline = false,
  size = 22,
}: {
  variant?: "full" | "mark";
  tone?: "light" | "dark";
  showTagline?: boolean;
  /** Wordmark font size in px. */
  size?: number;
}) {
  const markHeight = Math.round(size * 1.6);
  if (variant === "mark")
    return <LogoMark tone={tone} size={markHeight} title="LessonBox" />;
  return (
    <span
      className="lb-logo"
      data-tone={tone}
      style={{ gap: Math.round(markHeight * 0.35) }}
    >
      <LogoMark tone={tone} size={markHeight} />
      <span className="lb-logo-text">
        <span className="lb-wordmark" style={{ fontSize: size }}>
          Lesson<span className="lb-wordmark-box">Box</span>
        </span>
        {showTagline && (
          <span
            className="lb-tagline"
            style={{ fontSize: Math.max(9, Math.round(size * 0.18)) }}
          >
            LMS + ERP FOR SCHOOLS
          </span>
        )}
      </span>
    </span>
  );
}
