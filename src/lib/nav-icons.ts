/**
 * Menyikoner som saknas i Hugeicons-paketet, ritade i samma format som TEKNIK_NAV_ICON så att de
 * fungerar i <HugeiconsIcon>. Syftet: varje menyval har en egen ikon. Tidigare delade fyra
 * ekonomi-/projektval portföljikonen och tre personval samma gruppikon, vilket gjorde menyn
 * svårläst. 24x24, linjestil, samma streckbredd som övriga ikoner.
 */
function icon(...paths: string[]) {
  return paths.map((d, i) => [
    "path",
    { d, stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", fill: "none", key: String(i) },
  ]);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NavIcon = any;

/** Mynt med dollartecken: Ekonomi & Avgift. */
export const EKONOMI_NAV_ICON: NavIcon = icon(
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  "M14.6 9.3C14.1 8.4 13.2 8 12 8c-1.5 0-2.6.7-2.6 1.9 0 2.6 5.2 1.4 5.2 4 0 1.2-1.2 2-2.7 2-1.2 0-2.2-.5-2.7-1.4",
  "M12 6.5V8M12 16v1.5",
);

/** Stapeldiagram: Ekonomi – översikt. */
export const EKONOMI_OVERSIKT_NAV_ICON: NavIcon = icon("M4 20V11M10 20V4M16 20v-7M2.5 20h19");

/** Mätare: Budgetuppföljning. */
export const BUDGET_NAV_ICON: NavIcon = icon("M12 21a9 9 0 1 1 9-9M12 12l4.5-4.5M12 12h.01");

/** Skiftnyckel: Underhållsplan. */
export const UNDERHALL_NAV_ICON: NavIcon = icon(
  "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.2-.6-.6-2.2 2.3-2.5z",
);

/** Jordklot: Hemsidechatt (chatten på den publika sajten). */
export const HEMSIDA_NAV_ICON: NavIcon = icon(
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  "M3 12h18",
  "M12 3c2.5 2.5 3.8 5.5 3.8 9S14.5 18.5 12 21c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
);

/** Två pilar: Andrahand (överlåtelse). */
export const ANDRAHAND_NAV_ICON: NavIcon = icon("M7 7h13l-3-3M17 17H4l3 3");

/** Tvättmaskin: Tvättstugekod. */
export const TVATTSTUGA_NAV_ICON: NavIcon = icon("M6 3.5h12a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z", "M5 8h14", "M12 18.2a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M8 5.75h.01M10.5 5.75h.01");

/** Bil: Parkeringskö. */
export const PARKERING_NAV_ICON: NavIcon = icon("M5 16V11l1.7-4.2A2 2 0 0 1 8.6 5.5h6.8a2 2 0 0 1 1.9 1.3L19 11v5", "M3.5 16h17", "M7.5 16v2M16.5 16v2", "M7.5 12.5h.01M16.5 12.5h.01");

/** Skyddshjälm: Entreprenörer. */
export const ENTREPRENOR_NAV_ICON: NavIcon = icon("M4 18h16", "M5.5 18v-2a6.5 6.5 0 0 1 13 0v2", "M10 9.5V6h4v3.5");

/** En person: Kontakter. */
export const KONTAKT_NAV_ICON: NavIcon = icon("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4.5 20c0-3.3 3.4-6 7.5-6s7.5 2.7 7.5 6");

/** Mapp med bock: Ekonomisk förvaltning. */

export const SYNPUNKTER_NAV_ICON: NavIcon = icon("M5 4.5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4.5 4v-4H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z", "M8 8.5h8M8 11.5h5");

/** Klocka: Stämpla in/ut (anställdas egen sida). */
export const STAMPLA_NAV_ICON: NavIcon = icon("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 7.5V12l3 2");

/** Två personer med klocka: Personal & tid (admin). */
export const PERSONAL_NAV_ICON: NavIcon = icon("M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11z", "M3 19.5c0-3 2.7-5 6-5s6 2 6 5", "M17.5 9.5a2.6 2.6 0 1 0 0-5.2", "M18.5 14.6c1.7.5 2.9 1.9 2.9 4.2");

export const NOTISER_NAV_ICON: NavIcon = icon("M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z", "M10 20.5a2 2 0 0 0 4 0");
