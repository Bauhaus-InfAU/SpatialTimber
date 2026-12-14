// The Apartment Archive's own links for About and How it works (ui's content format, bdd5590). Code is on GitHub
// (org Bauhaus-InfAU); a repository not yet public is "coming". The CAADRIA 2027 paper is accepted, not yet published.
import type { Link } from "@spatialtimber/ui";

export const ARCHIVE_LINKS: Link[] = [
  { kind: "data", title: "The interior archive: plans, measures and provenance", address: "[ARCHIVE REPOSITORY]", state: "coming" },
  { kind: "rules", title: "The design criteria the interiors were checked against", address: "github.com/Bauhaus-InfAU/SpatialTimber", state: "coming" },
  { kind: "code", title: "The library that designs, checks and measures the interiors", address: "github.com/Bauhaus-InfAU/SpatialTimber", state: "coming" },
  { kind: "code", title: "The Furnisher engine, which places the furniture", address: "github.com/Bauhaus-InfAU/SpatialTimber-Furnisher", state: "coming" },
];

/** The project paper this tool belongs to: on How it works only (About shows every project paper through ui's PROJECT_LINKS). */
export const ARCHIVE_PAPER: Link = { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" };
