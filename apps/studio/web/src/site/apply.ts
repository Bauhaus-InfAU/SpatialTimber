// What a pick in 3D does to the building inputs (H286; DESIGN.md 5.3): the site is kept in `building.site`, the outline
// starts as the proposal (the roof moved inward to the first full grid line, IN7, and further by the Outline layer's
// offset, IN93) and replaces the outline drawn before; then the chain places the cores (H318, IN86; src/site/cores.ts:
// evenly spaced along the long facade facing north, as many as the Cores layer says, those that find no room left out)
// and the supports in the Supports layer's mode and span (IN93, H328; src/site/chain.ts). No three.js here.
import { coreAreaInside } from "../building/model";
import type { BuildingInputs } from "../building/model";
import { polygonArea } from "../building/her";
import type { Shape } from "../building/her";
import type { ViewerTransform } from "../building/herCanvas";
import { fitTransform } from "../ui/fit";
import { setbackProposal } from "./plan";
import { coreFacade, placedWords } from "./cores";
import { paramsOf, placeChain } from "./chain";
import { GRID_STEP } from "../building/her";
import type { SiteRef } from "./plan";
import { tooLargeWords } from "./precheck";

let counter = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}s${(++counter).toString(36)}`;

export type SiteApplied = { building: BuildingInputs; proposed: boolean; coresDropped: number; supportsDropped: number; /** where the cores went, in words ("" without cores) */ cores: string };

export function withSite(b: BuildingInputs, site: SiteRef): SiteApplied {
  const prm = paramsOf(b);
  const ring = setbackProposal(site.roof, GRID_STEP, prm.offset);
  if (!ring) return { building: { ...b, site }, proposed: false, coresDropped: 0, supportsDropped: 0, cores: "" };
  const contour: Shape = { id: newId("contour"), kind: "contour", name: "Contour 1", points: ring.map(([x, y]) => ({ x, y })) };
  const cores = b.shapes.filter((s) => s.kind === "core");
  const facade = coreFacade(contour.points, cores, site.northDeg);
  if (!facade) {
    // no facade to place them on (no axis-parallel long side): the cores that lie wholly inside stay, as before H318
    const kept = cores.filter((c) => coreAreaInside([contour], [c]) >= polygonArea(c.points) * 0.999);
    return { building: { ...b, site, shapes: [contour, ...kept], supportPoints: [] }, proposed: true, coresDropped: cores.length - kept.length, supportsDropped: b.supportPoints.length, cores: "" };
  }
  // IN93 (H328): a new building places everything from the parameters, in the chain outline, (grid), cores, supports;
  // nothing of the old building was adjusted on it, so no hand adjustment is kept
  const fresh: BuildingInputs = { ...b, site, shapes: [contour, ...cores.map((c) => { const { by: _b, ...r } = c as Shape & { by?: unknown }; return r; })], supportPoints: [] };
  const placed = placeChain(fresh, "cores", { params: prm });
  const n = placed.building.shapes.filter((s) => s.kind === "core").length;
  return {
    building: placed.building,
    proposed: true,
    coresDropped: Math.max(0, prm.cores - n),
    supportsDropped: 0,
    cores: placedWords({ building: placed.building, facade, placed: n, dropped: Math.max(0, prm.cores - n) }),
  };
}

/** The plan's view after a pick: the outline fitted as her canvas fits a loaded building (useBuilding `load`), so a
 *  reload of the version lands on the same view; without an outline, the roof. */
export function viewOfSite(b: BuildingInputs): ViewerTransform {
  if (b.shapes.length) return fitTransform(b.shapes, 1);
  const roof: Shape[] = (b.site?.roof ?? []).map((r, i) => ({ id: `roof-${i}`, kind: "contour", name: "", points: r.map(([x, y]) => ({ x, y })) }));
  return fitTransform(roof, 1);
}

/** What a change of building would redo of the work on the one in use (R29): an outline drawn or changed by hand,
 *  cores, supports; null when there is none (the card then does not ask). */
export function workOn(b: BuildingInputs): string | null {
  const contours = b.shapes.filter((k) => k.kind === "contour");
  const cores = b.shapes.filter((k) => k.kind === "core").length;
  const sup = b.supportPoints.length;
  const proposal = b.site ? setbackProposal(b.site.roof) : null;
  const same = (c: (typeof contours)[number]) => !!proposal && c.points.length === proposal.length && c.points.every((p, i) => Math.abs(p.x - proposal[i][0]) < 1e-3 && Math.abs(p.y - proposal[i][1]) < 1e-3);
  const hand = contours.length > 0 && !(contours.length === 1 && same(contours[0]));
  const parts = [hand ? "the outline" : "", cores ? `${cores} ${cores === 1 ? "core" : "cores"}` : "", sup ? `${sup} ${sup === 1 ? "support" : "supports"}` : ""].filter(Boolean);
  if (!parts.length) return null;
  const words = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The project's site (R46, H302): that of the newest version of the building that has one, or null. A design made on a
 *  version from before the site was picked stands in this city in 3D (site/SiteLayer.tsx `citySite`), as Floor shows it. */
export function citySiteOf(versions: readonly { building?: BuildingInputs | null }[]): SiteRef | null {
  for (let i = versions.length - 1; i >= 0; i--) {
    const s = versions[i].building?.site;
    if (s) return s;
  }
  return null;
}

/** The one line of the plan's message line after a pick (H370: one click on "Use this building" switches the building,
 *  no second question): what was placed on the new building, and that one Ctrl+Z brings back the building before with
 *  what was set on it (`workOn` of the building before); with a design in use, that it stays in Variants. */
export function pickedWords(before: BuildingInputs, a: SiteApplied, r: SiteRef, design: string | null = null): string {
  const dropped = [a.cores || (a.coresDropped ? `${a.coresDropped} core(s) outside the new outline removed` : ""), a.supportsDropped ? "the support points removed (+ Add, Supports places them again)" : ""].filter(Boolean).join(", ");
  const name = r.address ? `${r.address} picked` : "Building picked";
  // Q2 (T032, IN146): an outline the structure model cannot take is said at once (since 2026-12-15 nothing is refused:
  // the outline turns yellow in the plan and the structure is not checked)
  const large = a.proposed ? tooLargeWords(a.building.shapes.filter((x) => x.kind === "contour").flatMap((x) => x.points)) : null;
  const first = a.proposed ? `${name}: the outline starts on the first full grid line inside the roof${dropped ? `; ${dropped}` : ""}${large ? `; the outline is ${large}, so its structure is not checked` : ""}` : `${name}: no grid cell fits inside its roof, so the outline stays as it was`;
  const old = before.site;
  if (!old) return first;
  const work = workOn(before);
  const back = `Ctrl+Z brings back ${old.address ?? "the building before"}${work ? ` (${work.charAt(0).toLowerCase()}${work.slice(1)})` : ""}`;
  const variants = design ? `; Floor, Apartments and Walls start over, ${design.split(":")[0]} stays in Variants` : "";
  return `${first}${variants}. ${back}.`;
}
