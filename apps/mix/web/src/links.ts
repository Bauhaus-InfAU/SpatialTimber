// The Apartment Mix's own links on the About sheet and its How it works page (ui's template, 2026-12-13). The
// project's links, the three project papers and the repository root among them, come from ui (PROJECT_LINKS). These
// two point at the generator's pinned copy and at this tool's folder in the public repository.
import type { Link } from "@spatialtimber/ui";

export const MIX_LINKS: Link[] = [
  { kind: "code", title: "Apartment mix generator", titleDe: "Generator für den Wohnungsmix", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/engines/apartment-mix", state: "live" },
  { kind: "code", title: "Apartment Mix tool", titleDe: "Das Werkzeug Apartment Mix", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/apps/mix", state: "live" },
];

// The paper whose pipeline starts with this generator. About shows it through PROJECT_LINKS, so it is listed only
// among the How it works sources. Accepted: no link and no DOI until published.
export const MIX_PAPER: Link = { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" };
