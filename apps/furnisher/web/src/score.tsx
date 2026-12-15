// The right panel, "Furnishing score" : the apartment's score large
// and without a box (head A), the rooms as blocks by area in their score colour, every room with its score large
// (the room list, "score leads"), and for a selected room its score, what does not fit and why, drawn from the engine's
// own library. Every number and reason comes from the engine's answer and the pinned library; nothing is invented.
import { Icon, RankTable, Tag, inkOn, rampColour, roomGroup } from "@spatialtimber/ui";
import type { LibEntry, Pt, Rules, Variant } from "./engine/types";
import { ROOM_TYPES, area, bounds, furnisherName, pieceName, roomLabel } from "./model";
import type { Step } from "./engine/types";
import type { Plan, Room, RoomVerdict } from "./model";

const LO = 70;   // the rooms' scores run from 73 to 100 in the archive: the ramp from 70 so they differ
const fmt = (v: number) => v.toFixed(v % 1 ? 1 : 0);

// ---- the library: a room's category, a piece's variants -------------------------------------------------------------
const categoryOf = (engineName: string) => (engineName.startsWith("Children") ? "Children" : engineName === "Living room" ? "Livingroom" : engineName);
export function libEntry(rules: Rules | null, room: Room, name: string, apt: number): LibEntry | null {
  const en = furnisherName(room.type); if (!rules || !en) return null;
  return rules.library.furniture.find((e) => e.category === categoryOf(en) && e.furnitureName === name && e.apartmentType === apt) ?? null;
}
const ext = (pts: Pt[]) => { const b = bounds(pts); return [b.x1 - b.x0, b.y1 - b.y0] as const; };
const dims = (pts: Pt[]) => { const [w, h] = ext(pts); return `${w.toFixed(2)} × ${h.toFixed(2)}`; };
/** Does a w × h rectangle fit into the room's extents, in either orientation? (The archive's rooms lie along the axes.) */
const fits = (room: Room, pts: Pt[]) => { const [rw, rh] = ext(room.polygon), [w, h] = ext(pts), e = 1e-3; return (w <= rw + e && h <= rh + e) || (h <= rw + e && w <= rh + e); };
/** How much is missing across the room's narrower side, for the free area's narrower side. */
const shortBy = (room: Room, pts: Pt[]) => { const r = Math.min(...ext(room.polygon)), p = Math.min(...ext(pts)); return Math.max(0, p - r); };

// ---- the reasons (room list D) ----------------------------------------------------------------------------------------
/** One line per room, from the engine's answer: what keeps it below 100. */
export function reasonOf(v: RoomVerdict): string | null {
  if (v.out.error) return "The engine could not furnish it";
  if (v.broken?.length) return v.broken.map((b) => `The ${pieceName(b.name).toLowerCase()} placed by hand: ${b.rules.join(", ")}`).join(" · ");
  if (!v.ok) return `No place for ${v.missing.map((m) => pieceName(m).toLowerCase()).join(" and ")}`;
  const ss = v.out.stepScores ?? [], parts: string[] = [];
  const small = ss.filter((s) => s.usedFallback).map((s) => pieceName(s.furnitureName).toLowerCase());
  const one = ss.filter((s) => (s.usedFallback ? s.fallbackCount : s.preferredCount) === 1).map((s) => pieceName(s.furnitureName).toLowerCase());
  if (small.length) parts.push(`${cap(small.join(" and "))} ${small.length > 1 ? "fit" : "fits"} only in a smaller variant`);
  if (one.length) parts.push(`${cap(one.join(" and "))} ${one.length > 1 ? "fit" : "fits"} in one position only`);
  if (v.out.fallback) { const f = v.out.fallback.pieces[0]; parts.push(f ? `A smaller ${pieceName(f.furnitureName).toLowerCase()} instead of the ${pieceName(f.replaces).toLowerCase()}, ${v.out.fallback.penaltyPoints} points off` : `A smaller piece, ${v.out.fallback.penaltyPoints} points off`); }
  return parts.length ? parts.join(" · ") : null;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- the head (boards R1 and R9, head A without a box): the total large, what it says, and the rooms as blocks as wide
// as their floor area, in their score colour, each named under its block --------------------------------------------------
const SHORT: Record<string, string> = { "Living room": "Living", Children: "Children", "Open kitchen": "Open", Bathroom: "Bath" };
export function ScoreHead({ plan, verdict, score, complete, busy }: { plan: Plan; verdict: Record<string, RoomVerdict>; score: number | null; complete: boolean; busy: boolean }) {
  const furnished = plan.rooms.filter((r) => furnisherName(r.type));
  const failed = furnished.filter((r) => verdict[r.id] && !verdict[r.id].ok);
  const scored = furnished.filter((r) => verdict[r.id]);
  const total = scored.reduce((s, r) => s + area(r.polygon), 0);
  return (
    <div className="fu-head">
      <div className="fu-head-row">
        <div className="fu-head-num"><span className={"fu-head-big" + (complete ? "" : " warn")}>{score === null ? "–" : fmt(score)}</span><span className="fu-head-of">OF 100</span></div>
        <div className="fu-head-text">
          <b>{busy && score === null ? "Furnishing…" : complete ? "Every room furnished" : failed.length ? `${failed.length} of ${furnished.length} rooms cannot take their furniture` : "Furnishing…"}</b>
          <span className="fu-muted">Rooms weighted by their floor area</span>
        </div>
      </div>
      {scored.length ? (
        <div className="fu-areabar-wrap">
          <div className="fu-areabar" aria-label="Rooms by floor area, coloured by score">
            {scored.map((r) => { const v = verdict[r.id]; return <i key={r.id} title={`${roomLabel(r.type)} · ${area(r.polygon).toFixed(1)} m² · ${v.ok ? fmt(v.score) : "not furnished"}`} style={{ flex: area(r.polygon), background: v.ok ? rampColour(v.score, LO, 100.01) : "var(--st-warn)" }} />; })}
          </div>
          <div className="fu-areabar-names">{scored.map((r) => <span key={r.id} style={{ flex: area(r.polygon) }}>{SHORT[r.type] ?? roomLabel(r.type).split(" ")[0].replace(/'s$/, "")}</span>)}</div>
          <span className="fu-muted fu-small">Each block is a room, as wide as its floor area ({total.toFixed(1)} m²), coloured by its score.</span>
        </div>
      ) : null}
    </div>
  );
}

/** A room's score as a label in its ramp colour (the plan's score badge), "–" for a room that is not furnished. */
export function ScoreLabel({ v, furnished }: { v: RoomVerdict | undefined; furnished: boolean }) {
  if (!furnished) return <span className="fu-badge none">–</span>;
  if (!v) return <span className="fu-badge none">…</span>;
  if (!v.ok) return <span className="fu-badge bad">fails</span>;
  const bg = rampColour(v.score, LO, 100.01);
  return <span className="fu-badge" style={{ background: bg, color: inkOn(bg) }}>{Math.round(v.score)}</span>;
}

// ---- the room list (boards R1, R3, R5): every room, its plan colour, name, area and its score label. This replaces the "score leads" list. The engine's reason shows as the row's tooltip.
export function RoomList({ plan, verdict, selId, onSel }: { plan: Plan; verdict: Record<string, RoomVerdict>; selId: string | null; onSel: (id: string) => void }) {
  return (
    <div className="fu-rl st-rows">
      {plan.rooms.map((r) => {
        const v = verdict[r.id], f = !!furnisherName(r.type);
        return (
            <button key={r.id} className={"fu-rl-row st-row" + (f ? "" : " plain")} data-selected={selId === r.id ? "" : undefined} onClick={() => onSel(r.id)} title={v ? reasonOf(v) ?? undefined : undefined}>
              <i className="fu-swatch" data-room={roomGroup(r.type)} />
              <span className="fu-rl-name st-row-title">{roomLabel(r.type)}</span>
              <span className="fu-rl-area">{area(r.polygon).toFixed(1)} m²</span>
              <ScoreLabel v={v} furnished={f} />
            </button>
        );
      })}
    </div>
  );
}

/** The apartment, small, above a selected room (board R3), with the way back to every room. */
export function ApartmentCard({ score, complete, onAll }: { score: number | null; complete: boolean; onAll: () => void }) {
  return (
    <div className="fu-aptcard">
      <b className={complete ? "" : "warn"}>{score === null ? "–" : fmt(score)}</b>
      <span>Apartment · {complete ? "every room furnished" : "not every room furnished"}</span>
      <button className="fu-aptcard-all" onClick={onAll}>ALL ROOMS <Icon name="chevron" /></button>
    </div>
  );
}

// ---- a piece selected (board R5): the piece, its free area, its positions and its points; then every piece of the room ----
const ext2 = (pts: Pt[]) => { const b = bounds(pts); return `${(b.x1 - b.x0).toFixed(2)} × ${(b.y1 - b.y0).toFixed(2)}`; };
export function PieceDetail({ room, v, i, moved, broken }: { room: Room; v: RoomVerdict; i: number; moved: boolean; broken: string[] | undefined }) {
  const st: Step | undefined = v.out.steps[i], ss = v.out.stepScores ?? [], sc = ss[i];
  if (!st) return null;
  const pts = (x: typeof sc) => (x ? Math.round(x.nodeScore * x.levelWeight * 100) : 0);
  const pos = (x: typeof sc) => (x ? (x.usedFallback ? x.fallbackCount : x.preferredCount) : 0);
  return (
    <div className="fu-detail">
      <div className="fu-detail-head"><i className="fu-swatch" data-room={roomGroup(room.type)} /><b>{roomLabel(room.type)}</b><span className="fu-grow" /><ScoreLabel v={v} furnished /></div>
      <div className={"fu-piececard" + (broken?.length ? " bad" : "")}>
        <div className="fu-piececard-head"><b>{pieceName(st.furnitureName)}</b>{sc ? <span className="fu-mono-s">{pts(sc)} points</span> : null}</div>
        <dl>
          <dt>Piece</dt><dd>{ext2(st.smallBbox)} m</dd>
          <dt>With free area</dt><dd>{ext2(st.bbox)} m{sc?.usedFallback ? " (smaller variant)" : ""}</dd>
          {sc ? <><dt>Positions</dt><dd>{pos(sc)}{sc.usedFallback && !sc.preferredCount ? ", none with the full area" : ""}</dd>
            <dt>Value</dt><dd>{sc.nodeScore.toFixed(2)} × {Math.round(sc.levelWeight * 100)} % = {pts(sc)}</dd></> : null}
          <dt>Placed</dt><dd>{moved ? (broken?.length ? <span className="fu-warn-l">by hand: {broken.join(", ")}</span> : "by hand, keeps its points") : "by the engine"}</dd>
        </dl>
      </div>
      {ss.length ? (
        // the room's pieces in ui's RankTable (it carries the one selected mark); chips by value, the highest clay, as the score ramp
        <div className="fu-ptable"><RankTable lead="Piece" ramp="high" selected={String(i)}
          columns={[{ key: "pos", label: "Positions", sortable: false }, { key: "pts", label: "Pts", sortable: false }]}
          rows={ss.map((x, k) => ({ id: String(k), n: k + 1,
            lead: <span className="fu-ptable-name"><b>{pieceName(x.furnitureName)}</b>{x.usedFallback ? <span className="fu-warn-l">smaller variant only</span> : null}</span>, title: `${x.nodeScore.toFixed(2)} × ${Math.round(x.levelWeight * 100)} % = ${pts(x)} points`,
            values: { pos: pos(x), pts: pts(x) },
            text: { pos: String(pos(x)), pts: String(pts(x)) } }))} /></div>
      ) : null}
    </div>
  );
}


// ---- a piece drawn from the library: its free area dashed and hatched, its own linework -----------------------------------
export function VariantSvg({ v, w, h, warn = false }: { v: Variant; w: number; h: number; warn?: boolean }) {
  const pts = v.bboxBig.points, b = bounds(pts), pad = Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.07;
  const P = (p: Pt[]) => p.map((q) => `${q[0].toFixed(3)} ${(-q[1]).toFixed(3)}`).join("L");
  return (
    <svg className={"fu-var" + (warn ? " warn" : "")} width={w} height={h} viewBox={`${b.x0 - pad} ${-b.y1 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.y1 - b.y0 + 2 * pad}`}>
      <path className="fu-var-free" d={`M${P(pts)}Z`} />
      <path className="fu-var-wall" d={`M${P(v.linePlacement.points)}`} />
      {v.geometry.map((g, i) => <path key={i} className={g.closed ? "fu-var-piece" : "fu-var-line"} d={`M${P(g.points)}${g.closed ? "Z" : ""}`} />)}
    </svg>
  );
}

// ---- what does not fit, and why ---------------------------------------------------------------------------------------------
type Misfit = { name: string; failed: Variant; placed: Variant | null; placedNote: string; cause: "PIECE" | "FREE AREA" | "ORDER" | "SHAPE AND DOORS"; text: string };
export function misfitsOf(room: Room, v: RoomVerdict, rules: Rules | null, apt: number): Misfit[] {
  const out: Misfit[] = [], ss = v.out.stepScores ?? [];
  v.out.steps.forEach((st, i) => {
    const sc = ss[i], none = st.optionCount < 1, smaller = !!sc?.usedFallback, swapped = !!st.replaces;
    if (!none && !smaller && !swapped) return;
    const orig = st.replaces ?? st.furnitureName, e = libEntry(rules, room, orig, apt); if (!e) return;
    const vs = e.pieces[0]?.variants ?? []; if (!vs.length) return;
    const failed = vs[0];
    let placed: Variant | null = null, placedNote = "";
    if (!none && swapped) { const pe = libEntry(rules, room, st.furnitureName, apt); placed = pe?.pieces[0]?.variants[st.selectedVariant ?? 0] ?? null; placedNote = `Smaller piece, −${v.out.fallback?.penaltyPoints ?? 0}`; }
    else if (!none) { placed = vs[st.selectedVariant ?? 1] ?? vs[1] ?? null; placedNote = "Placed, ×0.85"; }
    const nm = pieceName(orig);
    let cause: Misfit["cause"], text: string;
    if (!fits(room, failed.bboxSmall.points)) { cause = "PIECE"; text = `The ${nm.toLowerCase()} itself (${dims(failed.bboxSmall.points)} m) is larger than the room.`; }
    else if (!fits(room, failed.bboxBig.points)) { const s = shortBy(room, failed.bboxBig.points); cause = "FREE AREA"; text = `The ${nm.toLowerCase()} itself fits (${dims(failed.bboxSmall.points)} m). Its free area needs ${Math.min(...ext(failed.bboxBig.points)).toFixed(2)} m across, the room is ${Math.min(...ext(room.polygon)).toFixed(2)} m${s > 0 ? `: ${Math.round(s * 100)} cm short` : ""}.`; }
    else if (i === 0) { cause = "SHAPE AND DOORS"; text = `The ${nm.toLowerCase()} with its free area (${dims(failed.bboxBig.points)} m) fits the room's size, but not its shape and doors: no wall long enough with the free area clear.`; }
    else { cause = "ORDER"; text = `The ${nm.toLowerCase()} with its free area (${dims(failed.bboxBig.points)} m) fits the empty room, not in what the pieces before it and the doors leave.`; }
    out.push({ name: nm, failed, placed, placedNote: none ? "" : placedNote, cause, text: none ? text + " No smaller variant fits either." : text });
  });
  return out;
}

export function RoomDetail({ room, v, rules, apt, onType, onRules, onExplain }: { room: Room; v: RoomVerdict | undefined; rules: Rules | null; apt: number; onType: (t: string) => void; onRules: () => void; onExplain: () => void }) {
  const f = furnisherName(room.type);
  const mis = v && f ? misfitsOf(room, v, rules, apt) : [];
  const ss = v?.out.stepScores ?? [];
  return (
    <div className="fu-detail">
      <div className="fu-detail-head"><i className="fu-swatch" data-room={roomGroup(room.type)} /><b>{roomLabel(room.type)}</b><span className="fu-mono-s fu-muted">{area(room.polygon).toFixed(1)} m²</span></div>
      <div className="fu-field"><span className="fu-muted">Type</span>
        <select className="st-select" value={room.type} onChange={(e) => onType(e.target.value)}>{ROOM_TYPES.map((t) => <option key={t.type} value={t.type}>{roomLabel(t.type)}</option>)}</select>
      </div>
      {!f ? <p className="fu-muted fu-small">A {roomLabel(room.type).toLowerCase()} is not furnished and not scored.</p> : !v ? <p className="fu-muted">Furnishing…</p> : (
        <>
          {v.out.error ? <div className="st-error"><span className="st-error-title">The engine could not furnish this room</span><span className="st-error-text">{v.out.error}</span></div> : null}
          <div className="fu-head-row">
            <div className="fu-head-num"><span className={"fu-head-big sm" + (v.ok ? "" : " warn")}>{v.ok ? fmt(v.score) : "–"}</span><span className="fu-head-of">OF 100</span></div>
            <div className="fu-head-text"><b>{!v.ok ? "Not furnished" : v.score >= 100 ? "Every piece fits, with choice" : "Furnished, with less choice"}</b><span className="fu-muted">{reasonOf(v) ?? "Every piece in its first variant, in two or more positions"}</span></div>
          </div>
          {mis.length ? (
            <div className="fu-mis">
              <span className="st-label">What does not fit</span>
              {mis.map((m, i) => (
                <div key={i} className="fu-mis-card">
                  <div className="fu-mis-title"><b>{m.name}</b><span className="fu-mono-s fu-warn-l">first variant: 0 positions</span></div>
                  <div className="fu-mis-pair">
                    <figure><VariantSvg v={m.failed} w={148} h={84} warn /><figcaption><span className="fu-warn-t">Does not fit</span><span className="fu-muted">free area {dims(m.failed.bboxBig.points)}</span></figcaption></figure>
                    {m.placed ? <figure><VariantSvg v={m.placed} w={148} h={84} /><figcaption><span>{m.placedNote}</span><span className="fu-muted">free area {dims(m.placed.bboxBig.points)}</span></figcaption></figure> : null}
                  </div>
                  <div className="fu-mis-why"><Tag tone="warn">{m.cause}</Tag><span>{m.text}</span></div>
                </div>
              ))}
            </div>
          ) : null}
          {ss.length && v.ok ? (
            <div className="fu-sum"><span className="fu-muted">{ss.map((s) => `${pieceName(s.furnitureName).toLowerCase()} ${s.nodeScore.toFixed(2)} × ${Math.round(s.levelWeight * 100)} %`).join(" + ")}{v.out.fallback?.penaltyPoints ? ` − ${v.out.fallback.penaltyPoints}` : ""}</span><b>{fmt(v.score)}</b></div>
          ) : null}
        </>
      )}
      <div className="fu-detail-actions">
        {f ? <button className="st-btn st-btn--secondary st-btn--sm" onClick={onRules}><Icon name="edit" /><span>{roomLabel(room.type)} rules</span></button> : null}
        {f ? <button className="st-btn st-btn--ghost st-btn--sm" onClick={onExplain}><Icon name="info" /><span>How scoring works</span></button> : null}
      </div>
    </div>
  );
}
