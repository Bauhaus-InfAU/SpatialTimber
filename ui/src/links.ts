// Links on the About sheet and on the How it works page. ui owns the
// type and the project's own links; every app owns its tool's links (TOOL_LINKS in apps/<name>/web/src/links.ts).
// People are never named here: they stay in the credits of About.
import { PROJECT } from "./project";
import { getLang } from "./lang";
import type { Lang } from "./lang";

export type LinkKind = "paper" | "code" | "model" | "website" | "rules" | "data";
/** live: opens, with a QR code. accepted, in press, submitted: the paper exists, no public address yet. coming: not public yet.
 *  reference: a source that is not online (a printed catalogue). */
export type LinkState = "live" | "accepted" | "in press" | "submitted" | "coming" | "reference";
export type Link = {
  kind: LinkKind;
  /** up to 100 characters (a paper's title plus its venue can need them); papers: the title, then " · " and the venue short, as "Title · eCAADe 2026" */
  title: string;
  /** the title in German, where it differs (a paper keeps its published title: leave it out) */
  titleDe?: string;
  /** only when live: what opens, and what the QR code carries */
  url?: string;
  /** shown where the url is too long to read or there is none yet; "[GROUP]" marks a placeholder */
  address?: string;
  state: LinkState;
};

/** The project's own links, on every About sheet under "Project links": every paper of the project, newest first, so an
 *  app never lists one of them itself. Only what is public is listed; a paper that is
 *  submitted but not yet accepted is added once it may be named in public. An address still
 *  missing (the project website) stays "coming" until it exists. */
export const PROJECT_LINKS: Link[] = [
  { kind: "website", title: "Project page at Bauhaus-Universität Weimar", titleDe: "Projektseite an der Bauhaus-Universität Weimar", url: PROJECT.url, state: "live" },
  { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" },
  { kind: "paper", title: "Modular Cross-scale Residential Layout Generation with Performance-aware Control · eCAADe 2026", url: "https://doi.org/10.52842/conf.ecaade.2026.1.261", state: "live" },
  { kind: "paper", title: "Bridging the Gap: Enhancing AI-Generated Floor Plans with Multi-Modal Data Integration · CAAD Futures 2025", address: "Springer CCIS 2941", state: "in press" },
  { kind: "code", title: "The project's code", titleDe: "Der Quellcode des Projekts", url: "https://github.com/Bauhaus-InfAU/SpatialTimber", state: "live" },
  { kind: "website", title: "Project website", titleDe: "Website des Projekts", address: "[DOMAIN]", state: "coming" },
];

/** A link's title in language `l`: its German where it has one, else its own. */
export function linkTitle(l: Link, lang: Lang = getLang()): string { return lang === "de" ? l.titleDe ?? l.title : l.title; }
/** The words for a link's kind and state, in German (English shows the ids themselves). */
export const LINK_KIND_DE: Record<LinkKind, string> = { paper: "Publikation", code: "Code", model: "Modell", website: "Website", rules: "Regelwerk", data: "Daten" };
export const LINK_STATE_DE: Record<LinkState, string> = { live: "online", accepted: "angenommen", "in press": "im Druck", submitted: "eingereicht", coming: "folgt", reference: "Quelle" };

/** The address a link shows: its own, else its url without the scheme. */
export function linkAddress(l: Link): string {
  return l.address ?? (l.url ? l.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "");
}
