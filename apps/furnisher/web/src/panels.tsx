// The two side panels. Left: where the plan comes from (an archive apartment, an empty drawing) and the image under it.
// Right: what the engine says (the apartment, its rooms, the selected room piece by piece).
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Icon, PlanWalls, Section, num, pct, rampColour, roomGroup } from "@spatialtimber/ui";
import { drawRooms, kindOfPlan, wallOpts } from "./walls";
import { WALL_SET, bounds, furnisherName, planOfCase, roomLabel } from "./model";
import { shortRow, tx } from "./texts";
import type { Backdrop, Case, Plan, RoomVerdict, WallSet } from "./model";
import type { Tool, Sel } from "./Canvas";
import type { Rules } from "./engine/types";
import { ApartmentCard, PieceDetail, RoomDetail, RoomList, ScoreHead } from "./score";

// ---- archive (rows grouped by room count, a room strip, the filters are the archive's histograms) ----
const caseArea = (c: Case) => c.rooms.reduce((s, r) => s + r.area, 0);
const scored = (c: Case) => c.rooms.filter((r) => r.furnisher && r.score != null);
const weakest = (c: Case) => scored(c).reduce<Case["rooms"][number] | null>((a, r) => (!a || (r.score ?? 0) < (a.score ?? 0) ? r : a), null);
const fmt1 = (v: number) => num(v, v % 1 ? 1 : 0);
const LO = 70;   // as the score panel: the rooms run 73 to 100

type Bin = { l: string; has: (c: Case) => boolean };
const binsOf = (of: (c: Case) => number, d: [number, number, string][]): Bin[] => d.map(([a, b, l]) => ({ l, has: (c) => { const v = of(c); return v >= a && v < b; } }));
const FILTERS: { key: string; label: () => string; bins: Bin[] }[] = [
  { key: "rooms", label: () => tx().fRooms, bins: ["1", "2", "3", "4", "5+"].map((l, i) => ({ l, has: (c: Case) => c.type === `${i + 1}r` })) },
  { key: "size", label: () => tx().fSize, bins: binsOf(caseArea, [[0, 50, "<50"], [50, 70, "50"], [70, 90, "70"], [90, 110, "90"], [110, 1e9, "110+"]]) },
  { key: "score", label: () => tx().fScore, bins: binsOf((c) => c.score ?? 0, [[0, 95, "<95"], [95, 97, "95"], [97, 99, "97"], [99, 99.995, "99"], [99.995, 1e9, "100"]]) },
  { key: "low", label: () => tx().fLow, bins: binsOf((c) => weakest(c)?.score ?? 100, [[0, 80, "<80"], [80, 85, "80"], [85, 90, "85"], [90, 99.995, "90"], [99.995, 1e9, "100"]]) },
];
type Range = [number, number] | null;   // bin indices, both ends in; null: every plan
const inRange = (r: Range, i: number) => !r || (i >= r[0] && i <= r[1]);

/** One filter: a histogram of the whole archive, five bars. Click a bar for that bin, drag across bars for a span, click the
 *  only chosen bar again to let every plan through. Clay: the bins let through. */
function Hist({ label, bins, cases, range, onRange }: { label: string; bins: Bin[]; cases: Case[]; range: Range; onRange: (r: Range) => void }) {
  const counts = bins.map((b) => cases.filter(b.has).length), mx = Math.max(1, ...counts);
  const down = useRef<number | null>(null);
  useEffect(() => { const up = () => { down.current = null; }; window.addEventListener("pointerup", up); return () => window.removeEventListener("pointerup", up); }, []);
  const val = !range ? tx().fAll : range[0] === range[1] ? bins[range[0]].l : `${bins[range[0]].l}–${bins[range[1]].l}`;
  return (
    <div className="fu-hist">
      <span className="fu-hist-label">{label}</span>
      <div className="fu-hist-bars" style={{ gridTemplateColumns: `repeat(${bins.length}, 1fr)` }} onPointerLeave={() => { /* a drag may leave and come back */ }}>
        {bins.map((b, i) => (
          <button key={b.l} className={"fu-hist-bin" + (inRange(range, i) ? " on" : "")} title={tx().binTip(label, b.l, counts[i])}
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
        <i key={r.id} className={lit === r.id ? "lit" : lit ? "dim" : ""} style={{ flex: r.area }} onPointerEnter={() => onLit(r.id)} title={`${roomLabel(r.type)} · ${num(r.area, 1)} m² · ${fmt1(r.score ?? 0)}`}>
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
  const any = Object.values(rg).some(Boolean), t = tx();
  return (
    <Section title={t.archive} tag={cases ? t.nPlans(cases.length) : undefined} fold summary={cases ? (current && all.some((c) => c.id === current) ? t.planId(current) : t.nPlans(cases.length)) : undefined}>
      {!cases ? <p className="fu-muted">{t.archiveLoading}</p> : (
        <>
          <div className="fu-filters">
            <div className="fu-filters-head"><b>{list.length}</b><span>{t.ofPlans(all.length)}</span><span className="fu-grow" />
              {any ? <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => setRg({})}><Icon name="x" /><span>{t.clear}</span></button> : null}</div>
            {FILTERS.map((f) => <Hist key={f.key} label={f.label()} bins={f.bins} cases={all} range={rg[f.key] ?? null} onRange={(r) => setRg({ ...rg, [f.key]: r })} />)}
          </div>
          {!list.length ? <p className="fu-muted">{t.noMatch}</p> : (
            <div className="fu-cases st-scroll">
              {groups.map((g) => (
                <div key={g.t} className="fu-group">
                  <div className="fu-group-head"><span>{t.groupHead(+g.t[0])}</span><i /><span>{g.cs.length}</span></div>
                  {g.cs.map((c) => { const wk = weakest(c), l = lit?.c === c.id ? lit.r : null; return (
                    <button key={c.id} className="fu-case st-row" data-selected={c.id === current ? "" : undefined} onClick={() => onPick(c)} aria-current={c.id === current ? "true" : undefined} title={t.loadPlan(c.id)}>
                      <Thumb c={c} lit={l} />
                      <span className="fu-case-text"><span className="st-row-title"><b>{num(caseArea(c), 0)} m²</b> <span className="fu-case-id">{c.id}</span></span>
                        <Strip c={c} lit={l} onLit={(r) => light(c, r)} />
                        {l ? (() => { const r = c.rooms.find((x) => x.id === l)!; return <span className="fu-case-lit">{roomLabel(r.type)} · {num(r.area, 1)} m² · <b>{fmt1(r.score ?? 0)}</b></span>; })() : null}
                      </span>
                      <span className="fu-case-score"><b>{c.score != null ? num(c.score, 1) : "–"}</b>
                        {wk ? <span>{(wk.score ?? 0) < 100 ? `${shortRow(wk.type)} ${fmt1(wk.score ?? 0)}` : t.all100}</span> : null}</span>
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
  const [v, setV] = useState(num(value, 2));
  useEffect(() => setV(num(value, 2)), [value]);
  const done = () => { const n = parseFloat(v.replace(",", ".")); if (isFinite(n) && n >= 0.05 && n <= 1) onChange(Math.round(n * 1000) / 1000); else setV(num(value, 2)); };
  return <label className="fu-thick"><span>{label}</span><input className="st-input mono" value={v} inputMode="decimal" onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); }} /><span className="fu-muted">m</span></label>;
}
export function WallsPanel({ walls, onChange }: { walls: WallSet; onChange: (w: WallSet) => void }) {
  return (
    <Section title={tx().walls} tag={tx().drawingOnly} fold defaultOpen={false} summary={`${num(walls.facade, 2)} · ${num(walls.boundary, 2)} · ${num(walls.inner, 2)} m`}>
      <div className="fu-thicks">
        <Thick label={tx().wFacade} value={walls.facade} onChange={(facade) => onChange({ ...walls, facade })} />
        <Thick label={tx().wBoundary} value={walls.boundary} onChange={(boundary) => onChange({ ...walls, boundary })} />
        <Thick label={tx().wInner} value={walls.inner} onChange={(inner) => onChange({ ...walls, inner })} />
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
  const t = tx();
  return (
    <Section title={t.draw} tag={image ? t.imageWide(image.w * image.m) : undefined} fold summary={image ? t.imageWide(image.w * image.m) : t.noImage}>
      <div className="fu-start">
        <button className="st-btn st-btn--secondary st-btn--sm" onClick={onEmpty}><Icon name="pen" /><span>{t.startEmpty}</span></button>
      </div>
      {!image ? (
        <label className={"fu-drop" + (drop ? " over" : "")} onDragOver={(e) => { e.preventDefault(); setDrop(true); }} onDragLeave={() => setDrop(false)} onDrop={(e) => { e.preventDefault(); setDrop(false); read(e.dataTransfer.files[0]); }}>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e: ChangeEvent<HTMLInputElement>) => { read(e.target.files?.[0]); e.target.value = ""; }} />
          <b>{t.upload}</b>
          <span>{t.uploadHint}</span>
        </label>
      ) : (
        <div className="fu-img">
          <div className="fu-img-row">
            <button className={"st-btn st-btn--sm " + (tool === "scale" ? "st-btn--primary" : "st-btn--secondary")} onClick={() => onTool(tool === "scale" ? "select" : "scale")}><Icon name="fit" /><span>{t.setScale}</span></button>
            <button className={"st-btn st-btn--sm " + (tool === "image" ? "st-btn--primary" : "st-btn--secondary")} onClick={() => onTool(tool === "image" ? "select" : "image")}><Icon name="select" /><span>{t.move}</span></button>
            <button className="st-btn st-btn--ghost st-btn--sm" onClick={onRemove}><Icon name="bin" /><span>{t.remove}</span></button>
          </div>
          <div className="st-slider-row">
            <span className="fu-muted">{t.opacity}</span>
            <input className="st-slider" type="range" min={0.1} max={1} step={0.05} value={image.opacity}
              onChange={(e) => onChange({ ...image, opacity: +e.target.value }, false)} onPointerUp={() => onChange(image, true)} />
            <span className="st-slider-val">{pct(image.opacity)}</span>
          </div>
        </div>
      )}
    </Section>
  );
}

/** The card over the canvas after a line was drawn along the image: its true length in metres. */
export function ScaleCard({ measured, onApply, onCancel }: { measured: number; onApply: (m: number) => void; onCancel: () => void }) {
  const [v, setV] = useState(num(measured, 2)), t = tx();
  const n = parseFloat(v.replace(",", "."));
  const ok = isFinite(n) && n > 0.1 && n < 200;
  return (
    <form className="fu-float fu-scalecard" data-ui onSubmit={(e) => { e.preventDefault(); if (ok) onApply(n); }}>
      <span className="st-sec"><span>{t.setScale}</span></span>
      <label className="fu-scale-row">{t.lineIs}
        <input className="st-input mono" autoFocus value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" />
        {t.mLong}</label>
      <span className="fu-muted">{t.scaleNow(measured)}</span>
      <div className="fu-img-row">
        <button type="submit" className="st-btn st-btn--primary st-btn--sm" disabled={!ok}>{t.apply}</button>
        <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={onCancel}>{t.cancel}</button>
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
    <Section title={tx().rooms} fold summary={tx().nRooms(furnished.length)}>
      <RoomList plan={plan} verdict={verdict} rules={rules} selId={room?.id ?? pRoom?.id ?? null} onSel={(id) => onSel({ kind: "room", id })} />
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
      {list}
    </>
  );
  return (
    <>
      {furnished.length ? <ScoreHead plan={plan} verdict={verdict} score={score} complete={complete} busy={busy} />
        : <p className="fu-muted fu-empty">{tx().noRoomYet}</p>}
      {list}
      {furnished.length ? <p className="fu-muted fu-small">{tx().resultHint}</p> : null}
    </>
  );
}

