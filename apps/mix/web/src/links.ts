// The Apartment Mix's own links on the About sheet and its How it works page (ui's template, 2026-12-13). The
// project's links, the three project papers among them, come from ui (PROJECT_LINKS). The code is in the project's
// joint GitHub repository; it stays "coming" until that repository is public.
import type { Link } from "@spatialtimber/ui";

export const MIX_LINKS: Link[] = [
  { kind: "code", title: "Apartment mix generator", address: "github.com/Bauhaus-InfAU/SpatialTimber", state: "coming" },
];

// The paper whose pipeline starts with this generator. About shows it through PROJECT_LINKS, so it is listed only
// among the How it works sources. Accepted: no link and no DOI until published.
export const MIX_PAPER: Link = { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027", state: "accepted" };
