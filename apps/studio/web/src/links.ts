// The Design Studio's own links on the About sheet and the How it works page (ui Link): its two folders in the project's
// public repository on GitHub (the repository itself is ui's shared code link). The project's links, its papers among
// them (the studio's own, Rooftop Chess at CAADRIA 2027, included), come from ui (PROJECT_LINKS) on every About sheet.
// A link carries its title in both languages (`title`, `titleDe`: ui shows the one of the language in force), from the
// table texts/how.ts.
import type { Link } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { HOW } from "./texts/how";

export function studioLinks(): Link[] {
  const en = textsIn(HOW, "en"), de = textsIn(HOW, "de");
  return [
    { kind: "code", title: en.linkCode, titleDe: de.linkCode, url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/apps/studio", address: "github.com/Bauhaus-InfAU/SpatialTimber › apps/studio", state: "live" },
    { kind: "code", title: en.linkLibrary, titleDe: de.linkLibrary, url: "https://github.com/Bauhaus-InfAU/SpatialTimber/tree/main/stc", address: "github.com/Bauhaus-InfAU/SpatialTimber › stc", state: "live" },
  ];
}
/** The licence of Munich's map data, which asks for its link beside the credit: in the sources of How it works where the
 *  server offers Munich (the credit itself stands under the map). */
export function munichDataLink(): Link {
  return { kind: "data", title: textsIn(HOW, "en").linkMunichData, titleDe: textsIn(HOW, "de").linkMunichData, url: "https://creativecommons.org/licenses/by/4.0/", address: "creativecommons.org/licenses/by/4.0", state: "live" };
}
export const STUDIO_LINKS: Link[] = studioLinks();
