/**
 * The Oak & Ivy mark (oak canopy, branching trunk, ivy tendril), the same
 * drawing as the school website. SVG so it stays crisp at every size.
 * `tile` puts it on a round badge, like the website header.
 */
export type TreePalette = {
  tile?: string;
  trunk: string;
  leaf: string;
  leafAlt: string;
  ivy: string;
};

/** The website colours (cobalt, sun, ink). */
export const oakIvyColours = {
  cobalt: "#2447d8",
  sun: "#ffc53d",
  ink: "#101a3d",
};

/** White tree with sun ivy on a cobalt badge: the app icon and logo. */
export const tilePalette: TreePalette = {
  tile: oakIvyColours.cobalt,
  trunk: "#ffffff",
  leaf: "#ffffff",
  leafAlt: "#dfe6ff",
  ivy: oakIvyColours.sun,
};

/** Cobalt tree for light backgrounds. */
export const lightPalette: TreePalette = {
  trunk: oakIvyColours.cobalt,
  leaf: oakIvyColours.cobalt,
  leafAlt: "#5b78ea",
  ivy: "#e09a00",
};

/** White tree with no badge, for dark backgrounds. */
export const darkPalette: TreePalette = {
  trunk: "#ffffff",
  leaf: "#ffffff",
  leafAlt: "#dfe6ff",
  ivy: oakIvyColours.sun,
};

export function oakIvySvg(palette: TreePalette) {
  const t = palette.trunk;
  const l = palette.leaf;
  const l2 = palette.leafAlt;
  const v = palette.ivy;
  const mark = `<path fill="${t}" d="M55.5 82 C55.5 96 54.5 105 50 113 L70 113 C65.5 105 64.5 96 64.5 82 Z"/><g fill="none" stroke="${t}" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="5" d="M60 86 C58 76 50 71 43 59 M60 86 C62 76 70 71 77 59 M60 86 L60 52"/><path stroke-width="3.4" d="M51 72 C43 71 35 69 27 63 M69 72 C77 71 85 69 93 63"/><path stroke="${v}" stroke-width="2.4" d="M38 114 C47 113 53 110 60 105 C66 101 69 97 66 93 C63 89 56 91 55 86"/></g><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(21.36 55.65) rotate(-75)"/><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(29.36 40.29) rotate(-50)"/><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(43.10 29.75) rotate(-25)"/><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(60.00 26.00) rotate(0)"/><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(76.90 29.75) rotate(25)"/><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(90.64 40.29) rotate(50)"/><path fill="${l}" d="M0,-14.25 C8.55,-7.60 9.03,4.75 0,12.35 C-9.03,4.75 -8.55,-7.60 0,-14.25 Z" transform="translate(98.64 55.65) rotate(75)"/><path fill="${l2}" d="M0,-11.10 C6.66,-5.92 7.03,3.70 0,9.62 C-7.03,3.70 -6.66,-5.92 0,-11.10 Z" transform="translate(45.03 54.30) rotate(-52)"/><path fill="${l2}" d="M0,-11.10 C6.66,-5.92 7.03,3.70 0,9.62 C-7.03,3.70 -6.66,-5.92 0,-11.10 Z" transform="translate(54.13 47.93) rotate(-18)"/><path fill="${l2}" d="M0,-11.10 C6.66,-5.92 7.03,3.70 0,9.62 C-7.03,3.70 -6.66,-5.92 0,-11.10 Z" transform="translate(65.87 47.93) rotate(18)"/><path fill="${l2}" d="M0,-11.10 C6.66,-5.92 7.03,3.70 0,9.62 C-7.03,3.70 -6.66,-5.92 0,-11.10 Z" transform="translate(74.97 54.30) rotate(52)"/><path fill="${v}" transform="translate(72.5 97) rotate(58) scale(0.66)" d="M0,7 C-2,4 -8,4 -8,-1 C-8,-4 -5,-6 -3,-4 C-4,-8 -1,-10 0,-10 C1,-10 4,-8 3,-4 C5,-6 8,-4 8,-1 C8,4 2,4 0,7 Z"/><path fill="${v}" transform="translate(47.5 107.5) rotate(-40) scale(0.6)" d="M0,7 C-2,4 -8,4 -8,-1 C-8,-4 -5,-6 -3,-4 C-4,-8 -1,-10 0,-10 C1,-10 4,-8 3,-4 C5,-6 8,-4 8,-1 C8,4 2,4 0,7 Z"/><path fill="${v}" transform="translate(33.5 113.5) rotate(-95) scale(0.5)" d="M0,7 C-2,4 -8,4 -8,-1 C-8,-4 -5,-6 -3,-4 C-4,-8 -1,-10 0,-10 C1,-10 4,-8 3,-4 C5,-6 8,-4 8,-1 C8,4 2,4 0,7 Z"/>`;
  return palette.tile
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="60" fill="${palette.tile}"/><g transform="translate(13 11) scale(0.78)">${mark}</g></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${mark}</svg>`;
}

export function svgDataUrl(svg: string) {
  return "data:image/svg+xml;base64," + btoa(svg);
}

/** The default school logo stored in branding (passes the logo rules). */
export const oakIvyLogo = svgDataUrl(oakIvySvg(tilePalette));
