/**
 * The Senior School Demo crest (a shield with an open book), the default logo
 * in its branding. Stored as a data URL so it passes the same rules as an
 * uploaded logo.
 */
const crest = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
<path d="M60 6 104 20v34c0 30-19 50-44 60C35 104 16 84 16 54V20Z" fill="#006600" stroke="#ffff00" stroke-width="5" stroke-linejoin="round"/>
<path d="M30 46c11-6 22-6 30 2 8-8 19-8 30-2v36c-11-5-22-5-30 2-8-7-19-7-30-2Z" fill="#ffffff"/>
<path d="M60 48v36" stroke="#006600" stroke-width="3"/>
<path d="M60 22l4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1Z" fill="#ffff00"/>
</svg>`;

export const seniorSchoolLogo =
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(crest);
