/**
 * ACADMAXIS icon set: drawn for this product on a 24 px grid, 1.7 stroke,
 * round ends and a soft fill at 16% of the line colour. Icons use the current
 * text colour, so they follow each school's theme. See docs/ui-redesign/design-system.md.
 */
const paths = {
  home: '<rect x="3" y="3" width="8" height="8" rx="2.2"/><rect x="13" y="3" width="8" height="5" rx="2.2"/><rect x="13" y="10" width="8" height="11" rx="2.2"/><rect x="3" y="13" width="8" height="8" rx="2.2"/>',
  students:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 2.9-6 6.5-6s6.5 2.5 6.5 6z"/><path fill="none" d="M16 4.800a3.300 3.300 0 0 1 0 6.400M18 14.400c2.100.700 3.500 2.600 3.500 5.600"/>',
  teacher:
    '<path d="M2 9l10-5 10 5-10 5z"/><path fill="none" d="M6 11.200V16c0 1.600 2.700 3 6 3s6-1.400 6-3v-4.800M22 9v5.500"/>',
  book: '<path d="M5 5a2 2 0 0 1 2-2h12v13H7a2 2 0 0 0-2 2z"/><path fill="none" d="M5 18a2 2 0 0 0 2 2h12v-4M9 7.500h6"/>',
  class:
    '<path d="M5 21V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v15z"/><path fill="none" d="M3 21h18M9 8.500h2M13 8.500h2M9 12.500h2M13 12.500h2M10.500 21v-4h3v4"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path fill="none" d="M3 10h18M8 3v4M16 3v4"/>',
  leave:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path fill="none" d="M3 10h18M8 3v4M16 3v4M9.500 13.500l5 4M14.500 13.500l-5 4"/>',
  attend:
    '<rect x="5" y="4.500" width="14" height="16.500" rx="3"/><path fill="none" d="M9.500 4.500V3h5v1.500M9 13l2.200 2.200L15 11.200"/>',
  rupee:
    '<path fill="none" d="M7 4h10M7 8.500h10M7 13h3a4.500 4.500 0 0 0 0-9M7 13l7 7"/>',
  wallet:
    '<rect x="3" y="6" width="18" height="14" rx="3"/><path fill="none" d="M3 10.500h18M15.500 15.500h2M6 6l9-2.500 1 2.500"/>',
  chart:
    '<rect x="4" y="12" width="4" height="8" rx="1.2"/><rect x="10" y="5" width="4" height="15" rx="1.2"/><rect x="16" y="9" width="4" height="11" rx="1.2"/>',
  trend: '<path fill="none" d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  megaphone:
    '<path d="M4 10.500v3A1.500 1.500 0 0 0 5.500 15H8l7 4V5L8 9H5.500A1.500 1.500 0 0 0 4 10.500z"/><path fill="none" d="M18.500 9.500a3.500 3.500 0 0 1 0 5M9 15v3a2 2 0 0 0 3.800.800"/>',
  chat: '<path d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-5.500L7 21v-4a3 3 0 0 1-3-3z"/><path fill="none" d="M8.500 9.500h7M8.500 12.500h4"/>',
  sliders:
    '<path fill="none" d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.5"/><circle cx="9" cy="17" r="2.5"/>',
  shield:
    '<path d="M12 3l8 3v6c0 4.500-3.200 8-8 9-4.800-1-8-4.500-8-9V6z"/><path fill="none" d="M9 12l2.200 2.200L15 10.400"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path fill="none" d="M12 7v5l3 2"/>',
  history:
    '<path fill="none" d="M4.500 12a7.500 7.500 0 1 0 2.300-5.400L4 9M4 4.500V9h4.500M12 8v4l3 2"/>',
  upload:
    '<path fill="none" d="M12 15V4M7.500 8.500L12 4l4.500 4.500M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download:
    '<path fill="none" d="M12 4v11M7.500 10.500L12 15l4.500-4.500M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  search:
    '<circle cx="11" cy="11" r="7"/><path fill="none" d="M20 20l-3.800-3.800"/>',
  filter: '<path d="M4 5h16l-6 7.500V19l-4-2v-4.500z"/>',
  plus: '<path fill="none" d="M12 5v14M5 12h14"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.500 2h-15z"/><path fill="none" d="M10 21h4"/>',
  right: '<path fill="none" d="M9 6l6 6-6 6"/>',
  left: '<path fill="none" d="M15 6l-6 6 6 6"/>',
  down: '<path fill="none" d="M6 9l6 6 6-6"/>',
  up: '<path fill="none" d="M6 15l6-6 6 6"/>',
  sort: '<path fill="none" d="M8 5v14M4.500 8.500L8 5l3.500 3.500M16 19V5M12.500 15.500L16 19l3.500-3.500"/>',
  x: '<path fill="none" d="M6 6l12 12M18 6L6 18"/>',
  check: '<path fill="none" d="M5 12.500l4.500 4.500L19 7.500"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  pencil:
    '<path d="M4 20l1-4.200L16.300 4.500a2.200 2.200 0 0 1 3.200 3.200L8.200 19z"/><path fill="none" d="M14.500 6.500l3 3"/>',
  more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path fill="none" d="M8.300 12.300l2.500 2.500 4.900-5.300"/>',
  alert:
    '<path d="M12 4l9 16H3z"/><path fill="none" d="M12 10v4.500M12 17.200v.100"/>',
  no: '<circle cx="12" cy="12" r="9"/><path fill="none" d="M9 9l6 6M15 9l-6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path fill="none" d="M12 11v5.500M12 7.700v.100"/>',
  pause: '<circle cx="12" cy="12" r="9"/><path fill="none" d="M8 12h8"/>',
  columns:
    '<rect x="3" y="4" width="18" height="16" rx="3"/><path fill="none" d="M9 4v16M15 4v16"/>',
  send: '<path d="M21 3l-7 18-3.500-7.500L3 10z"/><path fill="none" d="M21 3L10.500 13.500"/>',
  box: '<path d="M4 8l8-4.500L20 8v8.500L12 21l-8-4.500z"/><path fill="none" d="M4 8l8 4.500L20 8M12 12.500V21M8 5.800l8 4.500"/>',
  receipt:
    '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path fill="none" d="M9 8h6M9 12h6"/>',
  userplus:
    '<circle cx="10" cy="8" r="3.5"/><path d="M3.500 20c0-3.500 2.900-6 6.500-6 1.600 0 3 .500 4.100 1.300V20z"/><path fill="none" d="M18.500 14v6M15.500 17h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.500c0-4 3.600-6.500 8-6.500s8 2.500 8 6.500z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path fill="none" d="M3.500 7.500l8.500 6 8.500-6"/>',
  phone:
    '<rect x="7" y="2.500" width="10" height="19" rx="2.5"/><path fill="none" d="M11 18.500h2"/>',
  menu: '<path fill="none" d="M4 7h16M4 12h16M4 17h16"/>',
  spark:
    '<path d="M12 3l1.900 5.100L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900z"/><path fill="none" d="M19 16v4M17 18h4"/>',
  print:
    '<rect x="4" y="9" width="16" height="9" rx="2.5"/><path fill="none" d="M7 9V4h10v5M7 15h10v5H7z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path fill="none" d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z"/>',
  award:
    '<circle cx="12" cy="9" r="6"/><path fill="none" d="M8.500 14l-1.500 7 5-3 5 3-1.500-7"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18c1.400 0 2-1 2-2 0-1.600-1-1.800-1-3s1-2 2.500-2H18a3 3 0 0 0 3-3c0-4.400-4-8-9-8z"/><circle cx="7.500" cy="11.500" r="1" fill="currentColor"/><circle cx="10" cy="7.500" r="1" fill="currentColor"/><circle cx="15" cy="7.500" r="1" fill="currentColor"/>',
  camera:
    '<path d="M4 8.500A2.500 2.500 0 0 1 6.500 6H8l1.500-2h5L16 6h1.500A2.500 2.500 0 0 1 20 8.500v8a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 16.500z"/><circle cx="12" cy="12.500" r="3.2"/>',
  link: '<path fill="none" d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  bolt: '<path d="M13 2.500L5 13.500h6l-1 8 8-11h-6z"/>',
  bus: '<rect x="4" y="4" width="16" height="13" rx="3"/><path fill="none" d="M4 11h16M8 17v2.500M16 17v2.500M8 14h.100M16 14h.100"/>',
  heart:
    '<path d="M12 20s-7.500-4.500-7.500-10A4.300 4.300 0 0 1 12 7.300 4.300 4.300 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z"/>',
  trash:
    '<path d="M7 7l1 13h8l1-13z"/><path fill="none" d="M4.500 7h15M9 7V4.500h6V7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path fill="none" d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2.5"/><path fill="none" d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  signout:
    '<path d="M13 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6z"/><path fill="none" d="M10 12h10M16.500 8.500L20 12l-3.500 3.500"/>',
  pin: '<path d="M12 21s-6.500-6-6.500-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.3"/>',
} as const;

export type IconName = keyof typeof paths;
export const iconNames = Object.keys(paths) as IconName[];

export function Icon({
  name,
  size = 18,
  className = "",
  label,
}: {
  name: IconName;
  size?: number;
  className?: string;
  /** Give a label only when the icon is the only content of a control. */
  label?: string;
}) {
  return (
    <svg
      className={"ax-icon " + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      // Static, trusted markup from this file only.
      dangerouslySetInnerHTML={{ __html: paths[name] }}
    />
  );
}
