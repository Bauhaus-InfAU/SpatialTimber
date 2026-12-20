// The Apartment Archive's own links for About and How it works (ui's content format, bdd5590). Code is on GitHub
// (org Bauhaus-InfAU, public since 2026-12-14); a repository not yet public is "coming", with no address (a placeholder would be read by visitors). The archive repository is public since 2026-12-20 (CC BY 4.0). The CAADRIA 2027 paper is accepted, not yet published.
import type { Link } from "@spatialtimber/ui";

export const ARCHIVE_LINKS: Link[] = [
  { kind: "data", title: "The interior archive: plans, measures and provenance", titleDe: "Das Grundrissarchiv: Grundrisse, Kennwerte und Herkunft", url: "https://github.com/Bauhaus-InfAU/SpatialTimber-Apartment-Archive", address: "github.com/Bauhaus-InfAU/SpatialTimber-Apartment-Archive", state: "live" },
  { kind: "rules", title: "The design criteria the interiors were checked against", titleDe: "Die Entwurfskriterien, gegen die die Grundrisse geprüft wurden", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/blob/main/stc/floorplan-designer/design/criteria.md", address: "github.com/Bauhaus-InfAU/SpatialTimber · stc/floorplan-designer/design", state: "live" },
  { kind: "code", title: "The library that designs, checks and measures the interiors", titleDe: "Die Bibliothek, die die Grundrisse entwirft, prüft und misst", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/stc", address: "github.com/Bauhaus-InfAU/SpatialTimber · stc", state: "live" },
  { kind: "code", title: "The Furnisher engine, which places the furniture", titleDe: "Die Furnisher-Engine, die die Möbel stellt", url: "https://github.com/Bauhaus-InfAU/SpatialTimber-Furnisher", address: "github.com/Bauhaus-InfAU/SpatialTimber-Furnisher", state: "live" },
];

/** The project paper this tool belongs to (its published title, the same in German): on How it works only (About shows every project paper through ui's PROJECT_LINKS). */
export const ARCHIVE_PAPER: Link = { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" };
