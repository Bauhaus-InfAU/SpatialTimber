/** @jsxRuntime automatic */
// A compliance table on the canvas (the chat's card `compliance`; studio/complyMarks.ts, ui/useComplyOverlay.ts): the
// table shown, all its rules or one, as a measure of the Performance panel is shown. At the apartments' level every
// failing apartment is tinted and outlined in the warning colour, with one tag (its id and the reason, or how many
// fail); from the rooms' level on the failing rooms carry ui's hatch of a measure's poor part (PlanRoomMark "bad") in a
// warning outline, each with a tag of the measured number and its limit ("Hall 12.5 m², at most 11"), and the
// apartment keeps a thin warning outline. An apartment that passes stays as it is. An apartment that was not checked
// keeps the canvas's own look (the no-design hatch) and gets the tag "not checked".
// A tag is a reference: a click selects its room (or apartment) for the chat, Shift adds; pointing at it lights its
// shape and its row in the card, and pointing at a failing row of the card lights its tags.
// A layer that lives in Select with no tool, no key and no handlers: render only. It draws nothing while a measure of
// the Performance panel is on the plan (a measure pointed at there is previewed in the table's place). Its styles
// (styles/perfoverlay.css) are imported by ui/DesignCanvas.tsx: this module is imported by the node tests too.
import { PlanRoomMark } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { COMPLY } from "../texts/comply";
import { roomWord } from "../texts/canvas";
import type { ReactNode } from "react";
import { complyMarks } from "../studio/complyMarks";
import type { AptMark, ComplyMarks, ComplyShown, RoomMark } from "../studio/complyMarks";
import type { CanvasLayer, LayerView } from "../studio/layers";
import { labelWidth, selectionFor, spreadLabels } from "../studio/perfOverlay";
import type { XY } from "../studio/perfOverlay";
import { perfCanvasNow } from "./PerfLayer";
import { complyNow, hoverCompliance, shownNow } from "./useComplyOverlay";
import type { ComplyState } from "./useComplyOverlay";

const ringsD = (rings: readonly XY[][]): string => rings.map((r) => `M${r.map((q) => `${+q[0].toFixed(4)} ${+q[1].toFixed(4)}`).join("L")}Z`).join("");
const TAG_H = 18;
/** A room's tag stands under the room's name and area (two lines at its label point), in screen px. */
const ROOM_TAG_DY = 29;

/** A tag over the canvas (screen pixels): what it says, where its shape's own point lies, what a click selects. */
export type ComplyTag = { key: string; apartment: string; room: { key: string; name: string } | null; design: string | null; words: string; kind: "fail" | "unchecked"; at: XY; dy: number; /** its own hover words (the always-on mark's reasons); else what a click does */ title?: string };

/** The tags of the marks at a level of detail: zoomed out one a failing apartment (its id and the reason) and "not
 *  checked"; from the rooms' level on one a failing room, and one an apartment for the reasons no room carries. */
export function complyTags(m: ComplyMarks, detail: number): ComplyTag[] {
  const out: ComplyTag[] = [];
  const apt = (a: AptMark, words: string, k = ""): ComplyTag => ({ key: `a:${a.key}${k}`, apartment: a.apartment, room: null, design: null, words, kind: a.state, at: detail === 0 ? a.at : a.state === "fail" ? a.top : a.at, dy: detail === 0 ? 34 : a.state === "fail" ? 16 : 30 });
  if (detail >= 1) for (const r of m.rooms) out.push({ key: `r:${r.key}`, apartment: r.apartment, room: { key: r.room, name: r.name }, design: r.design, words: r.words, kind: "fail", at: r.at, dy: ROOM_TAG_DY });
  for (const a of m.apartments) {
    if (a.state === "unchecked") out.push(apt(a, a.words));
    else if (detail === 0) out.push(apt(a, a.words));
    else a.inside.forEach((w, i) => out.push(apt(a, `${a.apartment} · ${w}`, `:${i}`)));
  }
  return out;
}

const lit = (h: ComplyState["hover"], apartment: string, room: string | null): boolean => !!h && h.apartment === apartment && (h.room === null || room === null || h.room === room);

/** `quiet` (the always-on mark, ui/FailLayer.tsx): the outline alone, no tint and no hatch over the plan. */
export function Shapes({ m, view, hover, quiet = false }: { m: ComplyMarks; view: LayerView; hover: ComplyState["hover"]; quiet?: boolean }) {
  const u = view.u;
  const zoomedOut = (view.detail ?? 0) === 0 && !quiet;
  return (
    <g className={`cy-marks${zoomedOut ? " l0" : ""}${quiet ? " quiet" : ""}`} pointerEvents="none">
      {/* zoomed out a failing apartment carries the canvas's analysis hatch (the Performance overlay's, in its one ink)
          under the warning outline: a tint alone would read as one more type colour */}
      {zoomedOut && (
        <defs>
          <pattern id="cy-hatch" patternUnits="userSpaceOnUse" width={u(7)} height={u(7)} patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={u(7)} className="pf-area-line" strokeWidth={u(1.4)} />
          </pattern>
        </defs>
      )}
      {m.apartments
        .filter((a) => a.state === "fail")
        .map((a) => (
          <g key={a.key} className={`cy-apt-g${lit(hover, a.apartment, null) ? " lit" : ""}`}>
            {zoomedOut && <path d={ringsD(a.rings)} fillRule="evenodd" className="cy-apt-hatch" fill="url(#cy-hatch)" />}
            <path d={ringsD(a.rings)} fillRule="evenodd" className={`cy-apt${lit(hover, a.apartment, null) ? " lit" : ""}`} strokeWidth={u(zoomedOut || (quiet && (view.detail ?? 0) === 0) ? 2.6 : 1.6)} />
          </g>
        ))}
      {(view.detail ?? 0) !== 0 &&
        m.rooms.map((r: RoomMark) => (
          <g key={r.key} className={`cy-room${lit(hover, r.apartment, r.room) ? " lit" : ""}`}>
            <PlanRoomMark rings={r.rings as [number, number][][]} look="bad" k={u(1)} />
            <path d={ringsD(r.rings)} fillRule="evenodd" className="cy-room-line" strokeWidth={u(1.6)} strokeDasharray={`${u(4)} ${u(3)}`} />
          </g>
        ))}
    </g>
  );
}

export function Tags({ tags, view, hover }: { tags: ComplyTag[]; view: LayerView; hover: ComplyState["hover"] }) {
  const shown = tags
    .map((t) => {
      const p = view.toScreen({ x: t.at[0], y: t.at[1] });
      return { t, x: p.x, y: p.y + t.dy };
    })
    .filter(({ x, y }) => x >= -60 && y >= -20 && x <= view.size.w + 60 && y <= view.size.h + 20);
  const at = spreadLabels(shown.map(({ t, x, y }) => ({ x, y, w: labelWidth(t.words, 300), h: TAG_H })));
  return (
    <div className="cy-tags">
      {shown.map(({ t }, i) => (
        <button
          key={t.key}
          type="button"
          className={`cy-tag sn-hit-ignore ${t.kind}${lit(hover, t.apartment, t.room?.key ?? null) ? " lit" : ""}`}
          style={{ left: at[i].x, top: at[i].y }}
          data-apartment={t.apartment}
          data-room={t.room?.key}
          title={t.title ?? textsIn(COMPLY).tagTitle(t.apartment, t.room ? roomWord(t.room.name) : null)}
          onMouseEnter={() => hoverCompliance({ apartment: t.apartment, room: t.room?.key ?? null })}
          onMouseLeave={() => hoverCompliance(null)}
          onClick={(e) => {
            e.stopPropagation();
            view.select?.(selectionFor({ apartment: t.apartment, room: t.room }, t.design ?? view.model.shown[t.apartment]?.design ?? null, view.selection, e.shiftKey));
          }}
        >
          {t.words}
        </button>
      ))}
    </div>
  );
}

/** What the layer draws of `shown` (exported for the tests); null when nothing. */
export function complyDrawn(shown: ComplyShown | null, view: LayerView, hover: ComplyState["hover"] = null): { svg: ReactNode; html: ReactNode } | null {
  if (!shown) return null;
  const m = complyMarks(shown, view.model);
  if (!m.apartments.length && !m.rooms.length) return null;
  return { svg: <Shapes m={m} view={view} hover={hover} />, html: <Tags tags={complyTags(m, view.detail ?? 0)} view={view} hover={hover} /> };
}

/** The layer of the design canvas (registered in ui/canvasLayers.ts). */
export const complyLayer: CanvasLayer = {
  tool: "comply",
  key: "",
  get label() { return textsIn(COMPLY).layer; },
  get title() { return textsIn(COMPLY).layerTitle; },
  enabled: true,
  inSelect: true,
  render: (view) => (perfCanvasNow() ? null : complyDrawn(shownNow(), view, complyNow().hover)),
};
