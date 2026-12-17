// The one place for names, ports and credits. Apps never write these themselves.
import { getLang } from "./lang";
import type { Lang } from "./lang";

export const LAUNCHER_URL = "http://127.0.0.1:8760/";

export const APPS = {
  studio: { title: "Design Studio", port: 8765, line: "From a rooftop to a furnished, checked timber extension.", lineDe: "Vom Dach zur möblierten, geprüften Aufstockung in Holzbauweise." },
  archive: { title: "Apartment Archive", port: 8771, line: "The pool of designed and measured apartment interiors.", lineDe: "Der Bestand an entworfenen und bewerteten Wohnungsgrundrissen." },
  mix: { title: "Apartment Mix", port: 8772, line: "Floors subdivided into apartments for a target mix.", lineDe: "Geschosse, in Wohnungen aufgeteilt nach einem Ziel-Wohnungsmix." },
  layout: { title: "Layout Generator", port: 8773, line: "A trained model draws room layouts for an apartment.", lineDe: "Ein trainiertes Modell entwirft Grundrisse für eine Wohnung." },
  furnisher: { title: "Furnisher", port: 8774, line: "Automatic furnishing as a test of a floor plan.", lineDe: "Automatische Möblierung als Prüfung eines Grundrisses." },
  structure: { title: "Structure Check", port: 8775, line: "A learned estimate of the structural utilisation in an instant.", lineDe: "Die Ausnutzung des Tragwerks, von einem trainierten Modell in Sekundenbruchteilen geschätzt." },
} as const;
/** A tool's one line (or the project's, for "home") in language `l`. The tools' names stay English in both languages. */
export function appLine(app: AppName | "home", l: Lang = getLang()): string {
  if (app === "home") return l === "de" ? PROJECT.lineDe : PROJECT.line;
  return l === "de" ? APPS[app].lineDe : APPS[app].line;
}
export type AppName = keyof typeof APPS;

/** A person credited on the About sheet. */
export type Author = { name: string; role: string; roleDe?: string };
/** A research partner: the institution, its chair (linked to the chair's website) and its people. */
export type Partner = { institution: string; chair: string; chairDe?: string; url: string; lead?: boolean; authors: Author[] };

/** Shown on the About sheet of every app. Sources: the project page (`url`), the project's team
 *  slide (names, roles, chair names), the chairs' websites. Everyone named has agreed to be named. */
export const PROJECT = {
  name: "SpatialTimber",
  /** the project's full title, as on the project page */
  title: "Optimized Floorplan Solutions for Sustainable Timber Structures in Urban Densification",
  /** the project's German title, as TU Dresden's project page gives it (tu-dresden.de/bu/architektur/twp/forschung/forschungsprojekte, read by the orchestrator, 2026-12-17) */
  titleDe: "Optimierte Grundrisslösungen für nachhaltige Raumtragwerke zur Nachverdichtung im Wohnungsbau",
  line: "AI-based floor plan generation for timber spatial structures in vertical building extensions.",
  lineDe: "KI-gestützte Grundrissgenerierung für räumliche Holztragwerke in Aufstockungen.",
  /** the project page */
  url: "https://www.uni-weimar.de/en/university/faculties/architecture-and-urbanism/chairs/computer-science-in-architecture-and-urbanism/research/spatial-timber/",
  /** one line per partner, the lead first (kept for apps that show a short list) */
  partners: ["TU Dresden, Chair of Structural Design (lead)", "Bauhaus-Universität Weimar, Chair of Informatics in Architecture and Urbanism", "GWG München, housing association"],
  /** the research partners with their chairs and the project's authors, the lead first */
  research: [
    {
      institution: "Technische Universität Dresden",
      chair: "Chair of Structural Design",
      chairDe: "Professur für Tragwerksplanung",
      url: "https://tu-dresden.de/bu/architektur-landschaft/twp?set_language=en",
      lead: true,
      authors: [
        { name: "Prof. Dr.-Ing. Matthias Beckh", role: "Chair" },
        { name: "Patrick Schäferling", role: "Research associate" },
      ],
    },
    {
      institution: "Bauhaus-Universität Weimar",
      chair: "Chair of Informatics in Architecture and Urbanism (InfAU)",
      chairDe: "Professur Informatik in der Architektur und Urbanistik (InfAU)",
      url: "https://www.uni-weimar.de/en/university/faculties/architecture-and-urbanism/chairs/computer-science-in-architecture-and-urbanism/",
      authors: [
        { name: "Prof. Dr. Reinhard König", role: "Chair" },
        { name: "Dr. Martin Bielik", role: "Research associate" },
        { name: "Iuliia Osintseva", role: "Research associate" },
        { name: "Luyang Zhang", role: "Research associate" },
      ],
    },
  ] as Partner[],
  /** partners from practice */
  practice: [{ name: "GWG München", role: "Housing association", roleDe: "Wohnungsunternehmen" }],
  funding: "Funded by Zukunft Bau, a research programme of the Federal Ministry for Housing, Urban Development and Building (BMWSB), through the Federal Institute for Research on Building, Urban Affairs and Spatial Development (BBSR).",
  /** the acknowledgement the grant notice prescribes, in German only and verbatim (Bescheid Nr. 2.3 i, read by the org
   *  session, 2026-12-11). No official English wording exists: `funding` above is ours and is always shown with this. */
  fundingDe: "Dieses Projekt wurde gefördert vom Bundesinstitut für Bau-, Stadt- und Raumforschung im Auftrag des Bundesministeriums für Wohnen, Stadtentwicklung und Bauwesen aus Mitteln der Zukunft Bau Forschungsförderung.",
  /** the hub's licence (LICENSE and NOTICE at the hub root, 3e12bc4); the engines keep their authors' own */
  license: "Apache-2.0",
  /** the funding code (Aktenzeichen) */
  fundingCode: "10.08.18.7-24.50",
  /** the funder's logos, required together (Bescheid Nr. 2.3 i): Zukunft Bau only with the other two. Unmodified, never
   *  recoloured or cropped, on a light ground. `have: false` marks a logo not yet received: a marked place is shown,
   *  never a drawn stand-in. */
  funders: [
    { key: "bmwsb", name: "Federal Ministry for Housing, Urban Development and Building (BMWSB)", nameDe: "Bundesministerium für Wohnen, Stadtentwicklung und Bauwesen (BMWSB)", have: true },
    { key: "zukunftbau", name: "Zukunft Bau", have: true },
  ] as { key: "bmwsb" | "bbsr" | "zukunftbau"; name: string; nameDe?: string; have: boolean }[],
  duration: "October 2024 to January 2027",
  durationDe: "Oktober 2024 bis Januar 2027",
  /** project coordination */
  coordination: ["Martin Bielik"],
  /** supervision: the two chairs */
  supervision: ["Prof. Dr.-Ing. Matthias Beckh", "Prof. Dr. Reinhard König"],
};

declare const __ST_VERSION__: string | undefined;
/** The version of the ensemble: the date of the build, year.month.day (for example 2026.12.18). Set by the shared Vite
 *  config (`@spatialtimber/ui/vite`); "dev" where a page is built without it. */
export const VERSION: string = typeof __ST_VERSION__ === "string" ? __ST_VERSION__ : "dev";

/** The project's authors (the Research team on About lists them all). A tool credits only the people who worked on it
 *  (TOOL_CREDITS). The professors are credited as supervision, not as authors. */
export const TOOL_TEAM: string[] = ["Martin Bielik", "Iuliia Osintseva", "Patrick Schäferling", "Luyang Zhang"];

/** The lead author of each tool. */
export const TOOL_LEAD: Partial<Record<AppName, string>> = {
  layout: "Luyang Zhang",
  structure: "Patrick Schäferling",
  mix: "Iuliia Osintseva",
  furnisher: "Iuliia Osintseva",
  studio: "Martin Bielik",
  archive: "Martin Bielik",
};

/** One person on a tool's About: the name and what they did, in quiet words. */
export type ToolCredit = { name: string; lead?: boolean; roles: string[] };

/** Who worked on each tool (the project lead's form A, 2026-12-15): the lead first, then each co-author with their
 *  contributions; only the people who worked on that tool, not the whole team. */
export const TOOL_CREDITS: Partial<Record<AppName, ToolCredit[]>> = {
  studio: [{ name: "Martin Bielik", lead: true, roles: ["concept", "development"] }],
  archive: [{ name: "Martin Bielik", lead: true, roles: ["concept", "development"] }],
  mix: [{ name: "Iuliia Osintseva", lead: true, roles: ["concept", "development"] }, { name: "Martin Bielik", roles: ["concept", "development", "prototype", "interface"] }],
  furnisher: [{ name: "Iuliia Osintseva", lead: true, roles: ["concept", "development"] }, { name: "Martin Bielik", roles: ["concept", "development", "prototype", "interface"] }],
  layout: [{ name: "Luyang Zhang", lead: true, roles: ["concept", "development"] }, { name: "Martin Bielik", roles: ["concept", "prototype", "interface"] }],
  structure: [{ name: "Patrick Schäferling", lead: true, roles: ["concept", "development"] }, { name: "Martin Bielik", roles: ["prototype", "interface"] }],
};

/** A tool's credits: its lead author, its co-authors (only those who worked on it) and `people`, each with their
 *  contributions, the lead first; null where the app has none. */
export function toolCredits(app: AppName | "home"): { lead: string; coAuthors: string[]; people: ToolCredit[] } | null {
  const people = app === "home" ? undefined : TOOL_CREDITS[app];
  const lead = people?.find((p) => p.lead)?.name ?? (app === "home" ? undefined : TOOL_LEAD[app]);
  return people && lead ? { lead, coAuthors: people.filter((p) => p.name !== lead).map((p) => p.name), people } : null;
}

/** Every author of each tool, the lead first (kept from the first draft; see `toolCredits`). */
export const TOOL_AUTHORS: Partial<Record<AppName, string[]>> = Object.fromEntries(
  (Object.keys(TOOL_LEAD) as AppName[]).map((a) => { const c = toolCredits(a)!; return [a, [c.lead, ...c.coAuthors]]; }),
);
