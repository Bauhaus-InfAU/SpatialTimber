// The two side panels. Left: where the plan comes from (an archive apartment, an empty drawing) and the image under it.
// Right: what the engine says (the apartment, its rooms, the selected room piece by piece).
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Icon, PlanWalls, Section, rampColour, roomGroup } from "@spatialtimber/ui";
import { drawRooms, kindOfPlan, wallOpts } from "./walls";
import { ROOM_TYPES, WALL_SET, area, bounds, furnisherName, pieceName, planOfCase, roomLabel } from "./model";
import type { Backdrop, Case, Plan, RoomVerdict, WallSet } from "./model";
import type { Tool, Sel } from "./Canvas";
import type { Rules } from "./engine/types";
import { ApartmentCard, PieceDetail, RoomDetail, RoomList, ScoreHead } from "./score";

// ---- archive (rows grouped by room count, a room strip, the filters are the archive's histograms) ----
const caseArea = (c: Case) => c.rooms.reduce((s, r) => s + r.area, 0);
const scored = (c: Case) => c.rooms.filter((r) => r.furnisher && r.score != null);
const weakest = (c: Case) => scored(c).reduce<Case["rooms"][number] | null>((a, r) => (!a || (r.score ?? 0) < (a.score ?? 0) ? r : a), null);
const fmt1 = (v: number) => v.toFixed(v % 1 ? 1 : 0);
const LO = 70;   // as the score panel: the rooms run 73 to 100
const shortLabel = (t: string) => ({ "Open kitchen": "Kitchen", "Living room": "Living", Children: "Children" } as Record<string, string>)[t] ?? roomLabel(t).split(" ")[0].replace(/.s$/, "");

type Bin = { l: string; has: (c: Case) => boolean };
const binsOf = (of: (c: Case) => number, d: [number, number, string][]): Bin[] => d.map(([a, b, l]) => ({ l, has: (c) => { const v = of(c); return v >= a && v < b; } }));
const FILTERS: { key: string; label: string; bins: Bin[] }[] = [
  { key: "rooms", label: "Rooms", bins: ["1", "2", "3", "4", "5+"].map((l, i) => ({ l, has: (c: Case) => c.type === `${i + 1}r` })) },
  { key: "size", label: "Size m²", bins: binsOf(caseArea, [[0, 50, "<50"], [50, 70, "50"], [70, 90, "70"], [90, 110, "90"], [110, 1e9, "110+"]]) },
  { key: "score", label: "Score", bins: binsOf((c) => c.score ?? 0, [[0, 95, "<95"], [95, 97, "95"], [97, 99, "97"], [99, 99.995, "99"], [99.995, 1e9, "100"]]) },
  { key: "low", label: "Lowest room", bins: binsOf((c) => weakest(c)?.score ?? 100, [[0, 80, "<80"], [80, 85, "80"], [85, 90, "85"], [90, 99.995, "90"], [99.995, 1e9, "100"]]) },
];
type Range = [number, number] | null;   // bin indices, both ends in; null: every plan
const inRange = (r: Range, i: number) => !r || (i >= r[0] && i <= r[1]);

/** One filter: a histogram of the whole archive, five bars. Click a bar for that bin, drag across bars for a span, click the
 *  only chosen bar again to let every plan through. Clay: the bins let through. */
function Hist({ label, bins, cases, range, onRange }: { label: string; bins: Bin[]; cases: Case[]; range: Range; onRange: (r: Range) => void }) {
  const counts = bins.map((b) => cases.filter(b.has).length), mx = Math.max(1, ...counts);
  const down = useRef<number | null>(null);
  useEffect(() => { const up = () => { down.current = null; }; window.addEventListener("pointerup", up); return () => window.removeEventListener("pointerup", up); }, []);
  const val = !range ? "all" : range[0] === range[1] ? bins[range[0]].l : `${bins[range[0]].l}–${bins[range[1]].l}`;
  return (
    <div className="fu-hist">
      <span className="fu-hist-label">{label}</span>
      <div className="fu-hist-bars" style={{ gridTemplateColumns: `repeat(${bins.length}, 1fr)` }} onPointerLeave={() => { /* a drag may leave and come back */ }}>
        {bins.map((b, i) => (
          <button key={b.l} className={"fu-hist-bin" + (inRange(range, i) ? " on" : "")} title={`${label} ${b.l}: ${counts[i]} plan${counts[i] === 1 ? "" : "s"}`}
            onPointerDown={(e) => { e.preventDefault(); down.current = i; onRange(range && range[0] === i && range[1] === i ? null : [i, i]); }}
            onPointerEnter={() => { if (down.current !== null) onRange([Math.min(down.current, i), Math.max(down.current, i)]); }}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRange(range && range[0] === i && range[1] === i ? null : [i, i]); } }}>
            <i style={{ height: `${Math.max(2, Math.round((counts[i] / mx) * 18))}px` }} /><span>{b.l}</span>
          </button>
        ))}
      </div>
      <span className="fu-hist-val">{val}</span>
    </div>
  );
}

/** The plan small, at level 1 (APP_RULES 11: the facade at a glance): rooms in their colour, the walls by kind (PlanWalls,
 *  solid), from the archive's own wall kinds. A room hovered in the strip is lit, the others fade. */
function Thumb({ c, lit }: { c: Case; lit?: string | null }) {
  const plan = useMemo(() => planOfCase(c), [c]);
  const R = useMemo(() => drawRooms(plan), [plan]), opts = useMemo(() => wallOpts(WALL_SET, kindOfPlan(plan)), [plan]);
  const b = bounds(plan.rooms.flatMap((r) => r.polygon)), m = 0.45, w = b.x1 - b.x0 + 2 * m, h = b.y1 - b.y0 + 2 * m;
  const k = Math.max(w / 54, h / 40);   // metres per screen px at the archive row's size
  return (
    <svg viewBox={`${b.x0 - m} ${-b.y1 - m} ${w} ${h}`} className="fu-thumb st-plan" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {plan.rooms.map((r, i) => <path key={r.id} className="st-plan-room" data-room={roomGroup(r.type)} d={"M" + R[i].map((p) => p.join(" ")).join("L") + "Z"} opacity={lit && r.id !== lit ? 0.35 : 1} />)}
      <PlanWalls rooms={R} {...opts} detail="solid" k={k} />
      {lit ? (() => { const i = plan.rooms.findIndex((r) => r.id === lit); return i >= 0 ? <path className="st-plan-selected" d={"M" + R[i].map((p) => p.join(" ")).join("L") + "Z"} /> : null; })() : null}
    </svg>
  );
}

/** The plan's furnished rooms as a strip: width the floor area, a thin cap in the room's plan colour (its type), the bar in its
 *  score colour. Hovering a room names it and lights it in the thumbnail and, for the open plan, on the canvas. */
function Strip({ c, lit, onLit }: { c: Case; lit: string | null; onLit: (id: string | null) => void }) {
  return (
    <span className="fu-strip" onPointerLeave={() => onLit(null)}>
      {scored(c).map((r) => (
        <i key={r.id} className={lit === r.id ? "lit" : lit ? "dim" : ""} style={{ flex: r.area }} onPointerEnter={() => onLit(r.id)} title={`${roomLabel(r.type)} · ${r.area.toFixed(1)} m² · ${fmt1(r.score ?? 0)}`}>
          <b data-room={roomGroup(r.type)} /><b style={{ background: rampColour(r.score ?? 0, LO, 100.01) }} />
        </i>
      ))}
    </span>
  );
}

export function ArchivePanel({ cases, current, onPick, onLit }: { cases: Case[] | null; current: string | null; onPick: (c: Case) => void; onLit: (roomId: string | null) => void }) {
  const [rg, setRg] = useState<Record<string, Range>>({});
  const [lit, setLit] = useState<{ c: string; r: string } | null>(null);
  const all = cases ?? [];
  const pass = (c: Case, skip?: string) => FILTERS.every((f) => f.key === skip || !rg[f.key] || f.bins.some((b, i) => inRange(rg[f.key], i) && b.has(c)));
  const list = all.filter((c) => pass(c));
  const groups = ["1r", "2r", "3r", "4r", "5r"].map((t) => ({ t, cs: list.filter((c) => c.type === t).sort((a, b) => caseArea(a) - caseArea(b)) })).filter((g) => g.cs.length);
  const light = (c: Case, r: string | null) => { setLit(r ? { c: c.id, r } : null); onLit(c.id === current ? r : null); };
  const any = Object.values(rg).some(Boolean);
  return (
    <Section title="Archive" tag={cases ? `${cases.length} plans` : undefined} fold summary={cases ? (current && all.some((c) => c.id === current) ? `plan ${current}` : `${cases.length} plans`) : undefined}>
      {!cases ? <p className="fu-muted">Loading the archive…</p> : (
        <>
          <div className="fu-filters">
            <div className="fu-filters-head"><b>{list.length}</b><span>of {all.length} plans</span><span className="fu-grow" />
              {any ? <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => setRg({})}><Icon name="x" /><span>Clear</span></button> : null}</div>
            {FILTERS.map((f) => <Hist key={f.key} label={f.label} bins={f.bins} cases={all} range={rg[f.key] ?? null} onRange={(r) => setRg({ ...rg, [f.key]: r })} />)}
          </div>
          {!list.length ? <p className="fu-muted">No plan matches. Widen a filter or clear them.</p> : (
            <div className="fu-cases st-scroll">
              {groups.map((g) => (
                <div key={g.t} className="fu-group">
                  <div className="fu-group-head"><span>{g.t[0]}-ROOM</span><i /><span>{g.cs.length}</span></div>
                  {g.cs.map((c) => { const wk = weakest(c), l = lit?.c === c.id ? lit.r : null; return (
                    <button key={c.id} className="fu-case st-row" data-selected={c.id === current ? "" : undefined} onClick={() => onPick(c)} aria-current={c.id === current ? "true" : undefined} title={`Load plan ${c.id}`}>
                      <Thumb c={c} lit={l} />
                      <span className="fu-case-text"><span className="st-row-title"><b>{caseArea(c).toFixed(0)} m²</b> <span className="fu-case-id">{c.id}</span></span>
                        <Strip c={c} lit={l} onLit={(r) => light(c, r)} />
                        {l ? (() => { const r = c.rooms.find((x) => x.id === l)!; return <span className="fu-case-lit">{roomLabel(r.type)} · {r.area.toFixed(1)} m² · <b>{fmt1(r.score ?? 0)}</b></span>; })() : null}
                      </span>
                      <span className="fu-case-score"><b>{c.score != null ? c.score.toFixed(1) : "–"}</b>
                        {wk ? <span>{(wk.score ?? 0) < 100 ? `${shortLabel(wk.type)} ${fmt1(wk.score ?? 0)}` : "all 100"}</span> : null}</span>
                    </button>); })}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Section>
  );
}

// ---- walls (drawing only) -------------------------------------------------------------------------------------------
function Thick({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [v, setV] = useState(value.toFixed(2));
  useEffect(() => setV(value.toFixed(2)), [value]);
  const done = () => { const n = parseFloat(v.replace(",", ".")); if (isFinite(n) && n >= 0.05 && n <= 1) onChange(Math.round(n * 1000) / 1000); else setV(value.toFixed(2)); };
  return <label className="fu-thick"><span>{label}</span><input className="st-input mono" value={v} inputMode="decimal" onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); }} /><span className="fu-muted">m</span></label>;
}
export function WallsPanel({ walls, onChange }: { walls: WallSet; onChange: (w: WallSet) => void }) {
  return (
    <Section title="Walls" tag="drawing only" fold defaultOpen={false} summary={`${walls.facade.toFixed(2)} · ${walls.boundary.toFixed(2)} · ${walls.inner.toFixed(2)} m`}>
      <div className="fu-thicks">
        <Thick label="Facade" value={walls.facade} onChange={(facade) => onChange({ ...walls, facade })} />
        <Thick label="Boundary" value={walls.boundary} onChange={(boundary) => onChange({ ...walls, boundary })} />
        <Thick label="Inner" value={walls.inner} onChange={(inner) => onChange({ ...walls, inner })} />
      </div>
    </Section>
  );
}

// ---- background image ---------------------------------------------------------------------------------------------
export function DrawPanel({ image, tool, onTool, onLoad, onChange, onRemove, onEmpty }: { image: Backdrop | null; tool: Tool; onTool: (t: Tool) => void; onLoad: (src: string, w: number, h: number) => void; onChange: (b: Backdrop, commit: boolean) => void; onRemove: () => void; onEmpty: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [drop, setDrop] = useState(false);
  const read = (f: File | undefined) => {
    if (!f || !f.type.startsWith("image/")) return;
    const fr = new FileReader();
    fr.onload = () => { const src = String(fr.result); const im = new Image(); im.onload = () => onLoad(src, im.naturalWidth, im.naturalHeight); im.src = src; };
    fr.readAsDataURL(f);
  };
  return (
    <Section title="Draw" tag={image ? `image ${(image.w * image.m).toFixed(1)} m wide` : undefined} fold summary={image ? `image ${(image.w * image.m).toFixed(1)} m wide` : "no image"}>
      <div className="fu-start">
        <button className="st-btn st-btn--secondary st-btn--sm" onClick={onEmpty}><Icon name="pen" /><span>Start an empty drawing</span></button>
      </div>
      {!image ? (
        <label className={"fu-drop" + (drop ? " over" : "")} onDragOver={(e) => { e.preventDefault(); setDrop(true); }} onDragLeave={() => setDrop(false)} onDrop={(e) => { e.preventDefault(); setDrop(false); read(e.dataTransfer.files[0]); }}>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e: ChangeEvent<HTMLInputElement>) => { read(e.target.files?.[0]); e.target.value = ""; }} />
          <b>Upload a floor plan image</b>
          <span>or drop it here; set its scale, then trace the rooms over it with the tools above the canvas</span>
        </label>
      ) : (
        <div className="fu-img">
          <div className="fu-img-row">
            <button className={"st-btn st-btn--sm " + (tool === "scale" ? "st-btn--primary" : "st-btn--secondary")} onClick={() => onTool(tool === "scale" ? "select" : "scale")}><Icon name="fit" /><span>Set scale</span></button>
            <button className={"st-btn st-btn--sm " + (tool === "image" ? "st-btn--primary" : "st-btn--secondary")} onClick={() => onTool(tool === "image" ? "select" : "image")}><Icon name="select" /><span>Move</span></button>
            <button className="st-btn st-btn--ghost st-btn--sm" onClick={onRemove}><Icon name="bin" /><span>Remove</span></button>
          </div>
          <div className="st-slider-row">
            <span className="fu-muted">Opacity</span>
            <input className="st-slider" type="range" min={0.1} max={1} step={0.05} value={image.opacity}
              onChange={(e) => onChange({ ...image, opacity: +e.target.value }, false)} onPointerUp={() => onChange(image, true)} />
            <span className="st-slider-val">{Math.round(image.opacity * 100)} %</span>
          </div>
        </div>
      )}
    </Section>
  );
}

/** The card over the canvas after a line was drawn along the image: its true length in metres. */
export function ScaleCard({ measured, onApply, onCancel }: { measured: number; onApply: (m: number) => void; onCancel: () => void }) {
  const [v, setV] = useState(measured.toFixed(2));
  const n = parseFloat(v.replace(",", "."));
  const ok = isFinite(n) && n > 0.1 && n < 200;
  return (
    <form className="fu-float fu-scalecard" data-ui onSubmit={(e) => { e.preventDefault(); if (ok) onApply(n); }}>
      <span className="st-sec"><span>Set scale</span></span>
      <label className="fu-scale-row">This line is
        <input className="st-input mono" autoFocus value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" />
        m long</label>
      <span className="fu-muted">Now {measured.toFixed(2)} m on the image. The image is scaled around the line's first end.</span>
      <div className="fu-img-row">
        <button type="submit" className="st-btn st-btn--primary st-btn--sm" disabled={!ok}>Apply</button>
        <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// ---- result -------------------------------------------------------------------------------------------------------

// The right panel, as the boards lay it out : nothing selected (R1) the apartment's
// score, the blocks by area and every room; a room selected (R3) the apartment small, then the room's score and what does
// not fit; a piece selected (R5) the piece and its room's pieces, every room below.
export function ResultPanel({ plan, verdict, score, complete, sel, onSel, onType, busy, rules, apt, onExplain, onRules, moved }: {
  plan: Plan; verdict: Record<string, RoomVerdict>; score: number | null; complete: boolean; sel: Sel; busy: boolean; rules: Rules | null; apt: number;
  onSel: (s: Sel) => void; onType: (id: string, t: string) => void; onExplain: () => void; onRules: (roomId: string) => void; moved: (room: string, i: number) => boolean;
}) {
  const furnished = plan.rooms.filter((r) => furnisherName(r.type));
  const room = sel?.kind === "room" ? plan.rooms.find((r) => r.id === sel.id) : null;
  const pc = sel?.kind === "piece" ? sel : null, pRoom = pc ? plan.rooms.find((r) => r.id === pc.room) : null, pv = pRoom ? verdict[pRoom.id] : undefined;
  const list = furnished.length ? (
    <Section title="Rooms" fold summary={`${furnished.length} room${furnished.length === 1 ? "" : "s"}`}>
      <RoomList plan={plan} verdict={verdict} selId={room?.id ?? pRoom?.id ?? null} onSel={(id) => onSel({ kind: "room", id })} />
    </Section>
  ) : null;
  if (room) return (
    <>
      <ApartmentCard score={score} complete={complete} onAll={() => onSel(null)} />
      <RoomDetail room={room} v={verdict[room.id]} rules={rules} apt={apt} onType={(t) => onType(room.id, t)} onRules={() => onRules(room.id)} onExplain={onExplain} />
    </>
  );
  if (pc && pRoom && pv) return (
    <>
      <PieceDetail room={pRoom} v={pv} i={pc.i} moved={moved(pRoom.id, pc.i)} broken={pv.broken?.find((b) => b.name === pc.name)?.rules} />
      <div className="fu-grow" />
      {list}
    </>
  );
  return (
    <>
      {furnished.length ? <ScoreHead plan={plan} verdict={verdict} score={score} complete={complete} busy={busy} />
        : <p className="fu-muted fu-empty">No room to furnish yet. Load an apartment from the archive, or draw a room on the canvas.</p>}
      {list}
      {furnished.length ? <p className="fu-muted fu-small">Select a room to see what does not fit and why, a piece to place it by hand. Drag a wall's centre line to change the rooms; the furniture follows.</p> : null}
    </>
  );
}

// ---- why this score (a card on the selected room) ---------------------------------------
const pct = (w: number) => `${Math.round(w * 100)} %`;
export function ScoreCard({ room, v, onClose, onExplain }: { room: { type: string }; v: RoomVerdict; onClose: () => void; onExplain: () => void }) {
  const ss = v.out.stepScores ?? [];
  const name = roomLabel(room.type);
  const pen = v.out.fallback?.penaltyPoints ?? 0;
  return (
    <div className="fu-float fu-scorecard" data-ui role="dialog" aria-label={`Why the ${name.toLowerCase()} scores ${v.score}`}>
      <div className="fu-sc-head"><i className="fu-swatch" data-room={roomGroup(room.type)} /><b>{v.ok ? `Why the ${name.toLowerCase()} scores ${v.score.toFixed(0)}` : `Why the ${name.toLowerCase()} is not furnished`}</b>
        <button className="st-iconbtn fu-x" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
      <span className="fu-muted fu-small">The hatched areas are the free areas the pieces need, in front of them.</span>
      <div className="fu-sc-grid">
        <span /><span className="fu-sc-th">Piece</span><span className="fu-sc-th">Positions</span><span className="fu-sc-th">× Weight</span><span className="fu-sc-th num">Points</span>
        {ss.map((x, i) => {
          const n = x.usedFallback ? x.fallbackCount : x.preferredCount;
          const step = v.out.steps[i];
          return [
            <span key={i + "n"} className="fu-sc-i">{i + 1}</span>,
            <span key={i + "p"}><b>{pieceName(x.furnitureName)}</b>{x.usedFallback ? <span className="fu-sc-sub">only the smaller variant fits</span> : step?.replaces ? <span className="fu-sc-sub">smaller piece, instead of {pieceName(step.replaces).toLowerCase()}</span> : null}</span>,
            <span key={i + "c"} className="fu-mono-s">{n === 0 ? "none" : `${n} found`}</span>,
            <span key={i + "w"} className="fu-mono-s">{x.nodeScore.toFixed(2)} × {pct(x.levelWeight)}</span>,
            <span key={i + "s"} className="fu-mono-s num"><b>{(x.nodeScore * x.levelWeight * 100).toFixed(0)}</b></span>,
          ];
        })}
      </div>
      {pen ? <div className="fu-sc-pen"><span>{v.out.fallback!.label}</span><span className="fu-mono-s">−{pen}</span></div> : null}
      <div className="fu-sc-total"><b>Room score</b><span className="fu-sc-big">{v.ok ? v.score.toFixed(0) : "–"}</span></div>
      <button className="st-btn st-btn--secondary st-btn--sm" onClick={onExplain}><Icon name="info" /><span>How scoring works</span></button>
    </div>
  );
}

