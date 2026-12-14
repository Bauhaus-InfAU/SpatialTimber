// The Design Studio's own links on the About sheet and the How it works page (ui Link): its two folders in the project's
// public repository on GitHub (the repository itself is ui's shared code link). The project's links, its papers among
// them (the studio's own, Rooftop Chess at CAADRIA 2027, included), come from ui (PROJECT_LINKS) on every About sheet.
import type { Link } from "@spatialtimber/ui";

export const STUDIO_LINKS: Link[] = [
  { kind: "code", title: "The Design Studio's code", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/apps/studio", address: "github.com/Bauhaus-InfAU/SpatialTimber › apps/studio", state: "live" },
  { kind: "code", title: "The Design Studio's library", url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/stc", address: "github.com/Bauhaus-InfAU/SpatialTimber › stc", state: "live" },
];
