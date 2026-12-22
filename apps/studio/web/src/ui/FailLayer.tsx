/** @jsxRuntime automatic */
// The always-on mark of an apartment whose interior in use does not comply with the criteria (2026-12-20;
// studio/failMarks.ts): a run of Apartments places the nearest interior where none complies, so the plan says which
// apartments those are without a compliance table being opened. Each such apartment carries the warning outline of the
// compliance marks (ui/ComplyLayer.tsx, without the tint and the hatch: the plan under it stays readable) and one
// short tag with its id and how many reasons ("F3-01 · 4 fail"); pointing at the tag says every reason ("F3-01 does
// not comply: no WC; ..."). The reasons stand on the plan only for a selected apartment: one tag a reason, and from
// the rooms' level on its failing rooms' own tags with the measured number and its limit ("Hall 12.5 m², at most 11").
// A layer that lives in Select with no tool, no key and no handlers: render only. It draws nothing while a compliance
// table or a measure of the Performance panel is on the plan: those say more about the same apartments.
import type { ReactNode } from "react";
import { textsIn } from "@spatialtimber/ui/lang";
import { COMPLY } from "../texts/comply";
import { failLines, failMarks, failTag, failTitle, failUnits } from "../studio/failMarks";
import type { AptFails } from "../studio/contract";
import type { CanvasLayer, LayerView } from "../studio/layers";
import { Shapes, Tags } from "./ComplyLayer";
import type { ComplyTag } from "./ComplyLayer";
import { perfCanvasNow } from "./PerfLayer";
import { complyNow, shownNow } from "./useComplyOverlay";
import type { ComplyState } from "./useComplyOverlay";

/** A room's tag stands under the room's name and area, as a table's does. */
const ROOM_TAG_DY = 29;

/** The height one tag takes in a list of an apartment's reasons. */
const LINE_DY = 20;

/** The tags at a level of detail: one short tag a failing apartment at every level (under its name zoomed out, at its
 *  top edge from the rooms' level on). Only a selected apartment says its reasons on the plan: one tag a reason in
 *  place of the short one, and from the rooms' level on one a failing room. */
export function failTags(fails: Readonly<Record<string, AptFails>>, view: Pick<LayerView, "model" | "detail" | "selection">): ComplyTag[] {
  const m = failMarks(fails, view.model);
  const units = new Map(failUnits(fails).map((f) => [f.apartment, f] as const));
  const detail = view.detail ?? 0;
  const out: ComplyTag[] = [];
  const picked = new Set(view.selection.map((s) => s.apartment));
  if (detail >= 1) for (const r of m.rooms) if (picked.has(r.apartment)) out.push({ key: `fr:${r.key}`, apartment: r.apartment, room: { key: r.room, name: r.name }, design: r.design, words: r.words, kind: "fail", at: r.at, dy: ROOM_TAG_DY });
  for (const a of m.apartments) {
    const f = units.get(a.apartment);
    if (!f) continue;
    const words = picked.has(a.apartment) ? failLines(f) : [failTag(f)];
    words.forEach((w, i) => out.push({ key: `fa:${a.key}${i ? `:${i}` : ""}`, apartment: a.apartment, room: null, design: null, words: w, kind: "fail", at: detail === 0 ? a.at : a.top, dy: (detail === 0 ? 34 : 16) + i * LINE_DY, title: failTitle(f) }));
  }
  return out;
}

/** What the layer draws (exported for the tests); null when no apartment shown fails. */
export function failDrawn(fails: Readonly<Record<string, AptFails>> | undefined, view: LayerView, hover: ComplyState["hover"] = null): { svg: ReactNode; html: ReactNode } | null {
  if (!fails || !Object.keys(fails).length) return null;
  const m = failMarks(fails, view.model);
  if (!m.apartments.length) return null;
  return { svg: <Shapes m={m} view={view} hover={hover} quiet />, html: <Tags tags={failTags(fails, view)} view={view} hover={hover} /> };
}

/** The layer of the design canvas (registered in ui/canvasLayers.ts). */
export const failLayer: CanvasLayer = {
  tool: "fails",
  key: "",
  get label() { return textsIn(COMPLY).failLayer; },
  get title() { return textsIn(COMPLY).failLayerTitle; },
  enabled: true,
  inSelect: true,
  render: (view) => (perfCanvasNow() || shownNow() ? null : failDrawn(view.fails, view, complyNow().hover)),
};
