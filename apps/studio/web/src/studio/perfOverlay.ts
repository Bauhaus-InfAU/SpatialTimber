// Design performance on the canvas (PERFORMANCE.md 5 and 8.3, decisions AP40 and AP46; packages P3 and H123): one row's
// overlay, from the answer of `performance_overlay` (contract `PerfOverlayAnswer`) to what the canvas draws, per zoom
// level (`canvasDraw.detailOf`):
// - the focus: while the row is shown its focus (the rooms, or apartments, the line is about) keeps its colour and
//   everything else fades; a hovered or held bar of the row's histogram lights its own units instead (`litOf`);
// - zoomed out (detail 0, apartments only) the apartments' values go into their tags (in dark grey: good and bad are
//   the panel's colours, not the plan's); no items;
// - zoomed in (rooms visible) the row's items in one dark grey: areas (the dark floor, the hall floor beyond the
//   depth) as a rounded hatch, lines (ways from the entrance with an arrow, a graph's edges, dashed through an opening,
//   the facade) with rounded corners, nodes, the entrance's square, corner dots, and the labels (a room's text, an
//   area's m², a node's doors from the entrance, an issue of the apartment as a whole); a label with an issue selects its
//   room for the chat.
// Every point of the answer is in the world metres of its floor (the brief's frame, as `studio.designs.drawing` places a
// plan); the canvas stacks the floors, so each apartment's items move by its floor's offset (`placeOf`), as the canvas
// moves a plan. The draft's swap (5.4): while the architect edits an apartment, `edit_state.overlay` (contract `EditOverlay`)
// brings the draft's items and focus of every row after each step; they take the place of the apartment's in the answer
// (`withDraft`), with the legend counted again as the server counts it (`legendWords`, overlay.py `legend_words`).
// Pure functions: the layer (ui/PerfLayer.tsx) and the canvas (ui/DesignCanvas.tsx) draw what they return; tests in
// tests/perfOverlay.test.ts on the golden answers (tests/fixtures/perf/overlay.json) and F1-04's (f1-04.json).
import type { Detail } from "./canvasDraw";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { PERF, dot } from "../texts/performance";
import { said } from "../texts/server";
import type { Code } from "../texts/server";
import { shownTitle } from "./perfView";
import type { EditOverlay, PerfAccess, PerfFocus, PerfIssue, PerfIssueKind, PerfOverlayAnswer, PerfOverlayApartment, PerfOverlayItem, PerfPoint, RoomRef } from "./contract";

export type XY = [number, number];

// ── where an apartment lies on the canvas ──────────────────────────────────────────────────────────────────────────

/** The slice of the canvas's model the placement needs (`anchor.CanvasModel` fits it). */
export type PlaceModel = {
  offset: number;
  layouts: readonly { floor: number; units: readonly { id: string; rings: readonly (readonly { x: number; y: number }[])[] }[] }[];
  apartments: readonly { id: string; floor: number; unitId: string }[];
};

/** An apartment on the canvas: its floor's offset in the stack, its outline (the stack's frame), its box, the point of
 *  its notes (the upper middle, inside) and its centre. */
export type AptPlace = { dy: number; rings: XY[][]; box: { minX: number; minY: number; maxX: number; maxY: number }; top: XY; centre: XY };

/** Where an apartment lies in the canvas's stack (as the canvas and the plan editor place it), or null when the open
 *  subdivision has no such apartment. */
export function placeOf(model: PlaceModel, apt: string): AptPlace | null {
  const a = model.apartments.find((x) => x.id === apt);
  if (!a) return null;
  const fi = model.layouts.findIndex((fl) => fl.floor === a.floor);
  if (fi < 0) return null;
  const u = model.layouts[fi].units.find((x) => x.id === a.unitId);
  if (!u || !u.rings.length || !u.rings[0].length) return null;
  const dy = model.offset * fi;
  const rings = u.rings.map((r) => r.map((q) => [q.x, q.y + dy] as XY));
  const pts = rings.flat();
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const box = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  return { dy, rings, box, top: [(box.minX + box.maxX) / 2, box.minY], centre: centreOf(rings[0]) };
}

/** The area centroid of a ring (its mean point for a degenerate one). */
function centreOf(r: XY[]): XY {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f;
    cx += (r[j][0] + r[i][0]) * f;
    cy += (r[j][1] + r[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  return [cx / (3 * a), cy / (3 * a)];
}

/** Every apartment of an answer placed, by id (an apartment the canvas does not hold is left out). */
export function placesOf(model: PlaceModel, apts: readonly string[]): Record<string, AptPlace> {
  const out: Record<string, AptPlace> = {};
  for (const a of apts) {
    const p = placeOf(model, a);
    if (p) out[a] = p;
  }
  return out;
}

// ── the legend and the draft's swap ────────────────────────────────────────────────────────────────────────────────

/** The legend chip's words, as the server counts them (`overlay.legend_words`): the Check counts the designs that are
 *  not valid, any other row the apartments with an issue. */
export function legendWords(title: string, line: string, apartments: readonly { value: unknown }[], issues: readonly { apartment: string }[]): string {
  if (line === "check") {
    return textsIn(PERF).legendCheck(title, apartments.filter((a) => a.value === false).length);
  }
  return textsIn(PERF).legendIssues(title, new Set(issues.map((i) => i.apartment)).size);
}

/** The legend chip's words in the language shown, the row by the name the panel shows it by: the server's by their code,
 *  with a draft swapped in the page's own count. Read when the canvas draws, so a switch of the language shows at once. */
export function legendSaid(ov: Pick<Overlay, "line" | "title" | "legend" | "legendCode" | "draft" | "apartments" | "issues">, l: Lang = getLang()): string {
  if (l === "en") return ov.legend;
  const title = shownTitle(ov.line, ov.title);
  if (ov.draft) return legendWords(title, ov.line, ov.apartments, ov.issues);
  const c = ov.legendCode;
  return said(ov.legend, c?.params && "title" in c.params ? { ...c, params: { ...c.params, title } } : c, l);
}

/** The overlay of one row after the draft's swap: the apartments, items, focus and issues to draw (each item's `issue`
 *  an index into `issues`), the legend, and the apartment whose items are the draft's. */
export type Overlay = {
  line: string;
  title: string;
  overlay: boolean;
  apartments: PerfOverlayApartment[];
  items: PerfOverlayItem[];
  focus: PerfFocus[];
  issues: PerfIssue[];
  /** the legend chip's words as the server sent them, in English, and their code; `legendSaid` says them */
  legend: string;
  legendCode?: Code;
  computing: number;
  stale: number;
  /** the apartment whose items are the editor's draft (swapped in), else null */
  draft: string | null;
  /** the ways from the entrance per apartment, with the rows that show them as the Archive does (contract `PerfAccess`) */
  access?: Record<string, PerfAccess>;
};

/** The answer as it is, no draft swapped in. */
export function overlayOf(a: PerfOverlayAnswer): Overlay {
  return { line: a.line, title: a.title, overlay: a.overlay, apartments: a.apartments, items: a.items, focus: a.focus ?? [], issues: a.issues, legend: a.legend, legendCode: a.legend_code ?? null, computing: a.computing, stale: a.stale, draft: null, ...(a.access ? { access: a.access } : {}) };
}

/** The draft's swap (PERFORMANCE.md 5.4): the edited apartment's items, focus, issues, value, words and mark of this row
 *  come from the editor's last check (`edit_state.overlay`), in place of the answer's; the other apartments as the
 *  answer has them; the legend counted again. Unchanged when there is no draft overlay, the row has none in it, or the
 *  edited apartment is not in the answer's scope. */
export function withDraft(a: PerfOverlayAnswer, edit: EditOverlay | null | undefined): Overlay {
  const base = overlayOf(a);
  if (!edit || !a.overlay) return base;
  const el = edit.lines?.[a.line];
  const apt = edit.apartment;
  if (!el || !a.scope.apartments.includes(apt) || !a.apartments.some((x) => x.apartment === apt)) return base;
  // the answer's issues of the other apartments keep their order; the draft's follow; every item's index follows its issue
  const keep: number[] = [];
  a.issues.forEach((x, i) => {
    if (x.apartment !== apt) keep.push(i);
  });
  const newIndex = new Map(keep.map((old, pos) => [old, pos] as const));
  const issues: PerfIssue[] = [...keep.map((i) => a.issues[i]), ...el.issues];
  const shift = keep.length;
  const items: PerfOverlayItem[] = [
    ...a.items.filter((it) => it.apartment !== apt).map((it) => ({ ...it, issue: it.issue === null ? null : newIndex.get(it.issue) ?? null })),
    ...el.items.map((it) => ({ ...it, apartment: apt, issue: it.issue === null ? null : it.issue + shift })),
  ];
  const focus: PerfFocus[] = [...base.focus.filter((f) => f.apartment !== apt), ...(el.focus ?? []).map((f) => ({ ...f, apartment: apt }))];
  const apartments = a.apartments.map((x) =>
    x.apartment === apt
      ? { ...x, design: "draft", state: el.value === null && !el.items.length && el.mark === "none" ? x.state : "ok", value: el.value, words: el.words, words_code: null, mark: el.mark, draft: true, preview: false, stale: false, issues: el.issues.length, why: null }
      : x,
  );
  // the ways from the entrance are the accepted design's: the draft's plan is being drawn, so it shows none
  const access = base.access ? Object.fromEntries(Object.entries(base.access).filter(([k]) => k !== apt)) : undefined;
  return { ...base, apartments, items, focus, issues, legend: legendWords(a.title, a.line, apartments, issues), draft: apt, ...(access ? { access } : {}) };
}

/** The Design performance line whose view is the daylight gradient (studio/daylight.ts DAYLIGHT_LINE, the measure's id). */
const DAYLIGHT_LINE = "daylight-depth";
const WALK_LINE = "walk-through-rooms";
const WET_LINE = "wet-rooms-outside-wall";

/** The overlay as the canvas draws it (AP62): the Daylight line's one view is the gradient with its hatch
 *  (ui/DaylightLayer.tsx), so for that line the measure's dark cells (its areas, and the labels they carry) are not drawn
 *  over it and nothing fades for its focus (a hovered or held bar still lights its units); the apartments' values
 *  zoomed out and the legend stay. Walk-through rooms and the wet rooms leave what ui's marks draw in their place (the
 *  shafts keep their items: ui/PerfLayer.tsx hands them to ui's shafts). Every other line as it is. */
export function canvasOverlay(o: Overlay, marks = true): Overlay {
  // the analyses the Archive has too are drawn in ui's marks, as the Archive draws them (ui/MeasureMarks.tsx,
  // 2026-12-15), so the studio's own drawing of the same thing steps aside; the labels stay. `marks` false: the second
  // measure beside the first (H294) keeps the studio's own drawing with the hatch the other way
  if (!marks) return o.line === DAYLIGHT_LINE ? { ...o, items: o.items.filter((it) => it.draw !== "area"), focus: [] } : o;
  if (o.line === WALK_LINE) return { ...o, items: o.items.filter((it) => it.draw !== "line" && it.draw !== "node" && it.draw !== "entrance") };
  if (o.line === WET_LINE) return { ...o, items: o.items.filter((it) => it.draw !== "line") };
  if (o.line !== DAYLIGHT_LINE) return o;
  return { ...o, items: o.items.filter((it) => it.draw !== "area"), focus: [] };
}

// ── what is lit ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A unit kept in colour on the canvas: a room of an apartment (its plan letter), or the whole apartment. */
export type Lit = { apartment: string; room: string | null };

/** What keeps its colour on the canvas while everything else fades (PERFORMANCE.md 8.3): a hovered or held bar's units
 *  (`bar`, even for a line without an overlay), else the shown row's focus; null when nothing fades (no row shown and
 *  no bar, or the row's answer not read yet). */
export function litOf(bar: readonly Lit[] | null, shown: Overlay | null): Lit[] | null {
  if (bar) return [...bar];
  if (!shown || !shown.overlay || shown.line === DAYLIGHT_LINE) return null;   // the Daylight line fades nothing (AP62)
  return shown.focus.map((f) => ({ apartment: f.apartment, room: f.room?.key ?? null }));
}

/** The lit units by apartment: per apartment the lit rooms' letters, or "all" when the apartment as a whole is lit. */
export function litByApartment(lit: readonly Lit[]): Map<string, Set<string> | "all"> {
  const out = new Map<string, Set<string> | "all">();
  for (const x of lit) {
    if (x.room === null) out.set(x.apartment, "all");
    else {
      const cur = out.get(x.apartment);
      if (cur === "all") continue;
      const s = cur ?? new Set<string>();
      s.add(x.room);
      out.set(x.apartment, s);
    }
  }
  return out;
}

// ── what the canvas draws ──────────────────────────────────────────────────────────────────────────────────────────

/** How an apartment's tag reads for the row zoomed out (no colour: AP46): its value, or its state in words. */
export type DrawnApt = {
  apartment: string;
  /** the words for its tag zoomed out ("42 %", "valid", "measuring", "after saving"), null for none */
  words: string | null;
  /** the outline in the stack's frame */
  rings: XY[][];
  top: XY;
  /** drawn faded: a value of an older tool version, a design that no longer fits */
  faded: boolean;
  draft: boolean;
  preview: boolean;
  state: string;
  why: string | null;
};

/** An apartment's value in its tag in the language shown: the Check's verdict, the server's own words by their code
 *  (Shafts: "needs 2", the fewest shafts the apartment needs when it shares none), a number with the decimal comma in German. */
function wordsSaid(a: PerfOverlayApartment): string {
  const T = textsIn(PERF);
  if (getLang() === "en") return a.words ?? "";
  if (typeof a.value === "boolean") return a.value ? T.valid : T.notValid;
  return dot(said(a.words, a.words_code));
}

/** The words of an apartment's tag for the row (`after`: its walls were moved and not saved yet, so its interior is
 *  measured after saving). */
export function tagWords(a: PerfOverlayApartment, after = false): string | null {
  const T = textsIn(PERF);
  if (after) return T.afterSaving;
  switch (a.state) {
    case "ok":
      return a.words === null ? null : wordsSaid(a);
    case "not fitting":      // not-text: a state's id
      return T.noLongerFits;
    case "failed":
      return T.failed;
    case "computing":
      return T.measuring;
    case "not applicable":      // not-text: a state's id
      return T.notApplicableShort;
    default:
      return null;
  }
}

/** A drawing item placed in the stack's frame, with its issue (null for none) and whether it is drawn faded. */
export type DrawnItem = PerfOverlayItem & { faded: boolean; ref: PerfIssue | null };

/** A label on the canvas: a room's text, an area's m², a node's doors from the entrance, a ratio, an issue of the
 *  apartment as a whole. `at` is in the stack's frame; `nudge` moves it on screen off the room's own name and area
 *  (`below` the room label, `beside` it for a text along y, `node` beside a graph's node, `none` on an area). A label
 *  with an issue selects its room (or apartment) for the chat. */
export type DrawnLabel = {
  key: string;
  text: string;
  at: XY;
  angle: 0 | 90;
  nudge: "below" | "beside" | "node" | "none";
  kind: PerfIssueKind;
  apartment: string;
  room: RoomRef | null;
  issue: PerfIssue | null;
  /** the issue's index in the overlay's `issues` */
  index: number | null;
  faded: boolean;
};

export type Drawing = {
  detail: Detail;
  apartments: DrawnApt[];
  /** zoomed in only */
  items: DrawnItem[];
  labels: DrawnLabel[];
  legend: string;
};

export type DrawOptions = {
  /** apartments whose apartment walls were moved and not saved (their interiors are measured after saving) */
  after?: ReadonlySet<string>;
  /** apartments whose items are drawn faded: the edited one while a step is dragged or checked again (they return
   *  with the released step's check) */
  fade?: ReadonlySet<string>;
};

const shiftP = (p: PerfPoint, dy: number): PerfPoint => [p[0], p[1] + dy];
const shiftR = (rs: PerfPoint[][], dy: number): PerfPoint[][] => rs.map((r) => r.map((p) => shiftP(p, dy)));

/** An item moved into the stack's frame by its apartment's floor offset. */
export function placeItem(it: PerfOverlayItem, dy: number): PerfOverlayItem {
  switch (it.draw) {
    case "area":
      return { ...it, rings: shiftR(it.rings, dy), at: shiftP(it.at, dy) };
    case "line":
    case "dots":
      return { ...it, points: it.points.map((p) => shiftP(p, dy)) };
    case "node":
    case "entrance":
    case "label":
      return { ...it, at: shiftP(it.at, dy) };
    default:
      return { ...it };
  }
}

/** What the canvas draws of an overlay at a level of detail, the apartments placed by `places` (an apartment without
 *  a place is left out). */
export function drawingOf(ov: Overlay, places: Record<string, AptPlace>, detail: Detail, opt: DrawOptions = {}): Drawing {
  const after = opt.after ?? new Set<string>();
  const apartments: DrawnApt[] = [];
  const fadedApt = new Set<string>();
  for (const a of ov.apartments) {
    const p = places[a.apartment];
    if (!p) continue;
    const faded = a.stale || a.state === "not fitting" || !!opt.fade?.has(a.apartment);      // not-text: a state's id
    if (faded) fadedApt.add(a.apartment);
    apartments.push({ apartment: a.apartment, words: tagWords(a, after.has(a.apartment)), rings: p.rings, top: p.top, faded, draft: a.draft, preview: a.preview, state: a.state, why: a.why });
  }
  const legend = ov.legend;
  if (!ov.overlay) return { detail, apartments: [], items: [], labels: [], legend };
  if (detail === 0) return { detail, apartments, items: [], labels: [], legend };

  // zoomed in: the items of the apartments placed (not those measured after saving)
  const items: DrawnItem[] = [];
  for (const it of ov.items) {
    const p = places[it.apartment];
    if (!p || after.has(it.apartment)) continue;
    items.push({ ...placeItem(it, p.dy), faded: fadedApt.has(it.apartment), ref: it.issue === null ? null : ov.issues[it.issue] ?? null } as DrawnItem);
  }
  const labels: DrawnLabel[] = [];
  items.forEach((it, n) => {
    const ix = it.issue;
    const base = { kind: it.kind, apartment: it.apartment, room: it.room, issue: it.ref, index: ix, faded: it.faded };
    if (it.draw === "label") labels.push({ ...base, key: `l${n}`, text: it.text, at: [it.at[0], it.at[1]], angle: it.angle, nudge: it.angle === 90 ? "beside" : "below" });
    else if (it.draw === "area" && it.text) labels.push({ ...base, key: `a${n}`, text: it.text, at: [it.at[0], it.at[1]], angle: 0, nudge: "none" });
    else if (it.draw === "node" && it.text) labels.push({ ...base, key: `n${n}`, text: it.text, at: [it.at[0], it.at[1]], angle: 0, nudge: "node" });
    else if (it.draw === "apartment") {
      const p = places[it.apartment];
      if (p) labels.push({ ...base, key: `p${n}`, text: it.text, at: [p.top[0], p.top[1]], angle: 0, nudge: "below" });
    }
  });
  // apartments measured after saving, being measured or failed say so zoomed in too
  for (const a of apartments) {
    if ((a.state === "computing" || a.state === "failed" || after.has(a.apartment)) && a.words) {
      labels.push({ key: `s${a.apartment}`, text: after.has(a.apartment) ? textsIn(PERF).measuredAfterSaving : a.words, at: a.top, angle: 0, nudge: "below", kind: "note", apartment: a.apartment, room: null, issue: null, index: null, faded: a.faded });
    }
  }
  return { detail, apartments, items, labels, legend };
}

// ── rounded geometry (the generators of the approved mockups, `svg2.py` `rounded` and `smooth`) ─────────────────────

const f3 = (v: number) => String(Math.round(v * 1000) / 1000);
const cross = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);

/** The corners of a ring (closed, its last point not repeated), points in the middle of a straight run dropped. */
export function cornersOf(ring: readonly XY[]): XY[] {
  const out: XY[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    if (Math.abs(cross(a, b, c)) > 1e-12) out.push(b);
  }
  return out;
}

/** SVG path data of a closed ring with its corners rounded by `r` (quadratic, at most half of each side). */
export function roundedRing(ring: readonly XY[], r: number): string {
  const q = cornersOf(ring);
  const n = q.length;
  if (n < 3) return "";
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = q[(i - 1 + n) % n];
    const b = q[i];
    const c = q[(i + 1) % n];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const rr = Math.min(r, la / 2, lc / 2);
    const p1: XY = [b[0] + ((a[0] - b[0]) * rr) / la, b[1] + ((a[1] - b[1]) * rr) / la];
    const p2: XY = [b[0] + ((c[0] - b[0]) * rr) / lc, b[1] + ((c[1] - b[1]) * rr) / lc];
    parts.push(`${i ? "L" : "M"} ${f3(p1[0])} ${f3(p1[1])} Q ${f3(b[0])} ${f3(b[1])} ${f3(p2[0])} ${f3(p2[1])}`);
  }
  return `${parts.join(" ")} Z`;
}

/** SVG path data of an open line through `pts` with its inner corners rounded by `r` (at most half of each side). */
export function roundedLine(pts: readonly XY[], r: number): string {
  if (pts.length < 2) return "";
  const out = [`M ${f3(pts[0][0])} ${f3(pts[0][1])}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (la < 1e-9 || lc < 1e-9) continue;
    const rr = Math.min(r, la / 2, lc / 2);
    const p1: XY = [b[0] + ((a[0] - b[0]) * rr) / la, b[1] + ((a[1] - b[1]) * rr) / la];
    const p2: XY = [b[0] + ((c[0] - b[0]) * rr) / lc, b[1] + ((c[1] - b[1]) * rr) / lc];
    out.push(`L ${f3(p1[0])} ${f3(p1[1])} Q ${f3(b[0])} ${f3(b[1])} ${f3(p2[0])} ${f3(p2[1])}`);
  }
  const z = pts[pts.length - 1];
  out.push(`L ${f3(z[0])} ${f3(z[1])}`);
  return out.join(" ");
}

// ── labels on screen ───────────────────────────────────────────────────────────────────────────────────────────────

/** A label's box on screen (pixels): its centre and size. */
export type LabelBox = { x: number; y: number; w: number; h: number };

/** The width of a label on screen: its text at about 6.2 px a character plus its padding, at most `max` (it is cut with
 *  an ellipsis beyond). */
export const labelWidth = (text: string, max = 240): number => Math.min(max, Math.round(text.length * 6.2 + 16));

/** Labels spread so none covers another (each stays clickable): in their order (the issues' order, worst first, so the
 *  worse keep their place) each label takes its own place, else the nearest free place above or below in steps of its
 *  height, at most `tries` steps away; one that finds none keeps its own place. Returns the centres. */
export function spreadLabels(boxes: readonly LabelBox[], gap = 2, tries = 6): { x: number; y: number }[] {
  const placed: LabelBox[] = [];
  const hits = (b: LabelBox) => placed.some((p) => Math.abs(p.x - b.x) * 2 < p.w + b.w + gap && Math.abs(p.y - b.y) * 2 < p.h + b.h + gap);
  return boxes.map((b) => {
    let at = b;
    for (let k = 0; k <= 2 * tries; k++) {
      const step = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2);
      const c = { ...b, y: b.y + step * (b.h + gap) };
      if (!hits(c)) {
        at = c;
        break;
      }
    }
    placed.push(at);
    return { x: at.x, y: at.y };
  });
}

/** The selection a click on a label makes (AP13): its room of its apartment, or the apartment; Shift adds it to the
 *  selection (once). `design` is the design the apartment shows. */
export function selectionFor<T extends { apartment: string; room: RoomRef | null; design: string | null }>(
  l: { apartment: string; room: RoomRef | null },
  design: string | null,
  current: readonly T[],
  shift: boolean,
): { apartment: string; room: RoomRef | null; design: string | null }[] {
  const item = { apartment: l.apartment, room: l.room ? { key: l.room.key, name: l.room.name } : null, design };
  if (!shift) return [item];
  const same = (x: { apartment: string; room: RoomRef | null }) => x.apartment === item.apartment && (x.room?.key ?? null) === (item.room?.key ?? null);
  return current.some(same) ? current.map((x) => ({ apartment: x.apartment, room: x.room, design: x.design })) : [...current.map((x) => ({ apartment: x.apartment, room: x.room, design: x.design })), item];
}

// ── the request ────────────────────────────────────────────────────────────────────────────────────────────────────

export type OverlayScope = { apartments: string[] } | { floor: number } | { building: true };

/** The scope the overlay covers: the panel's (set through `usePerfOverlay.setScope`), else the selection's apartments,
 *  else the building, as the panel opens with. */
export function scopeFor(panel: OverlayScope | null, selection: readonly { apartment: string }[]): OverlayScope {
  if (panel) return panel;
  const apts = [...new Set(selection.map((s) => s.apartment))];
  return apts.length ? { apartments: apts } : { building: true };
}

/** The body of `performance_overlay` (contract `PerfOverlayBody`), or null when there is nothing to ask. */
export function overlayBody(a: {
  folder: string | null | undefined;
  subdivision: string | null | undefined;
  line: string | null;
  scope: OverlayScope;
  preview: { apartment: string; proposal: string } | null;
  draft: string | null;
}): { folder: string; subdivision: string; line: string; scope: OverlayScope; preview?: { apartment: string; design: string }; draft?: string } | null {
  if (!a.folder || !a.subdivision || !a.line) return null;
  return {
    folder: a.folder,
    subdivision: a.subdivision,
    line: a.line,
    scope: a.scope,
    ...(a.preview ? { preview: { apartment: a.preview.apartment, design: a.preview.proposal } } : {}),
    ...(a.draft ? { draft: a.draft } : {}),
  };
}

/** How soon to ask again: soon while values are computed or of an older tool version, else not (null). */
export function againMs(a: PerfOverlayAnswer | null): number | null {
  if (!a) return null;
  return a.computing > 0 || a.stale > 0 ? 1500 : null;
}
