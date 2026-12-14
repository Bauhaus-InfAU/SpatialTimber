// The left bar of steps 1 and 2 (IN76, H272): the building inputs as numbered sections (kit "Define the extension";
// copied from studio/src/ui/InputsRail.tsx and changed here only: a version of the building is read-only once a
// subdivision is chosen on it, AP18; "Change the building" opens it for a change, whose first edit starts the next
// version). Step 1, the brief, shows every section; step 2 only what generating the apartments reads (`sections`).
// Generating is the step bar's pill (no button here). IN75 (H269, review R1): the criteria are part of the brief and
// are shown and edited here, with the sheet of the design knowledge (`BriefSheet`); the design knowledge (goals,
// strategies, measures) is the last section of step 1, where the drawer of the brief went.
import { useState } from "react";
import { boundingBox, CORE_TYPES, polygonArea } from "../building/her";
import type { CoreTypeId, Shape, ToolId } from "../building/her";
import type { BuildingVersion } from "../studio/contract";
import { versionNote } from "../studio/stages";
import type { Shown } from "../studio/stages";
import { Icon } from "./Header";
import type { Building as Studio } from "./useBuilding";
import { typeColour } from "../studio/settings";
import { useSettings } from "./useSettings";
import { BriefSheet, KnowledgeBody } from "./BriefPanel";
import { BRIEF_FILES } from "../brief/model";
import type { BriefCtl } from "./useBrief";

const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "–");

function Num({ value, onChange, step = 1, min, max, width = 64, label }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; width?: number; label: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      className="st-input mono sd-num"
      style={{ width }}
      type="number"
      aria-label={label}
      step={step}
      min={min}
      max={max}
      value={text ?? String(value)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== null) {
          const v = Number(text);
          if (Number.isFinite(v)) onChange(v);
          setText(null);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function Stepper({ value, set, min, max, label }: { value: number; set: (v: number) => void; min: number; max: number; label: string }) {
  return (
    <div className="sd-stepper" role="group" aria-label={label}>
      <button aria-label={`fewer ${label}`} onClick={() => set(Math.max(min, value - 1))}>
        −
      </button>
      <span className="val">{value}</span>
      <button aria-label={`more ${label}`} onClick={() => set(Math.min(max, value + 1))}>
        +
      </button>
    </div>
  );
}

function Step({ n, title, hint, done, children, open, locked, onToggle }: { n: string; title: string; hint: string; done: boolean; children: React.ReactNode; open: boolean; locked: boolean; onToggle: () => void }) {
  return (
    <section className={`sd-step${open ? " open" : ""}`}>
      <button className="sd-step-head" onClick={onToggle} aria-expanded={open}>
        <span className="n">{n}</span>
        <span className="st-body">
          <span className="st-title">{title}</span>
          <span className="st-hint">{hint}</span>
        </span>
        <span className={`dot ${done ? "done" : "todo"}`} />
      </button>
      {open && (
        <fieldset className="sd-step-body" disabled={locked}>
          {children}
        </fieldset>
      )}
    </section>
  );
}

function ToolButton({ s, tool, children, disabled }: { s: Studio; tool: ToolId; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button className={`st-btn st-btn--sm ${s.tool === tool ? "st-btn--ink" : "st-btn--secondary"}`} disabled={disabled} onClick={() => s.selectTool(s.tool === tool ? "select" : tool)}>
      {children}
    </button>
  );
}

function ShapeRow({ s, shape }: { s: Studio; shape: Shape }) {
  const sel = s.selectedId === shape.id;
  return (
    <div className={`sd-shape${sel ? " sel" : ""}`}>
      <button className="sd-shape-name" onClick={() => { s.selectTool("select"); s.setSelectedId(shape.id); }}>
        {shape.name}
      </button>
      <span className="num">{fmt(polygonArea(shape.points))} m²</span>
      {shape.kind === "core" && (
        <select className="st-select sd-coretype" value={shape.coreType ?? "stair-wrap"} onChange={(e) => s.setCoreType(shape.id, e.target.value as CoreTypeId)} aria-label="Core type">
          {CORE_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      <button className="sd-x" title={shape.kind === "core" ? "Make it a contour" : "Make it a core"} onClick={() => s.convertShape(shape.id)}>
        <Icon name="swap" />
      </button>
      <button className="sd-x" title="Delete" onClick={() => s.deleteShape(shape.id)}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** The sections of the bar: 01 outline, 02 cores, 03 floors and access, 04 apartment mix, 05 support points, 06 criteria,
 *  07 design knowledge. */
export type RailSection = "01" | "02" | "03" | "04" | "05" | "06" | "07";
export const BRIEF_SECTIONS: readonly RailSection[] = ["01", "02", "03", "04", "05", "06", "07"];
export const GENERATE_SECTIONS: readonly RailSection[] = ["03", "04"];
/** The Building step's inputs over the plan (IN78, H288): the outline, the cores, the floors and the supports; the
 *  apartment mix went into the Design Brief. */
export const BUILDING_SECTIONS: readonly RailSection[] = ["01", "02", "03", "05"];
/** The storeys and the apartment mix, the first tab of the Design Brief (IN80, IN81; H288), with the access (apartments
 *  per core, corridor): the Building step's own inputs are the tool list on the plan (src/site/BuildingTools.tsx, H290),
 *  which holds the building, outline, grid, cores and supports only. */
export const MIX_SECTIONS: readonly RailSection[] = ["03", "04"];

export function InputsRail({ s, shown, buildings, onChangeBuilding, criteria, knowledge, touched, sections = BRIEF_SECTIONS, first = "04", title = "Building" }: { s: Studio; shown: Shown | null; buildings: BuildingVersion[]; onChangeBuilding: () => void; criteria?: BriefCtl; knowledge?: BriefCtl; touched?: Set<string>; sections?: readonly RailSection[]; first?: RailSection; title?: string }) {
  // the type colours of the settings (H087); the project keeps its own
  const S = useSettings();
  const [open, setOpen] = useState<string>(first);
  const has = (k: RailSection) => sections.includes(k);
  const t = (k: string) => () => setOpen((o) => (o === k ? "" : k));
  const { contours, cores, activeCores, mix, footprintArea } = s.prepared;
  const b = s.building;
  const box = contours.length ? boundingBox(contours.flatMap((c) => c.points)) : null;
  const shareSum = b.types.reduce((x, y) => x + y.share, 0);
  const ready = s.blockers.length === 0;
  const note = versionNote(shown, buildings);
  const many = buildings.length > 1 || shown?.edit === "new";
  return (
    <aside className="sd-col sd-left st-reveal d2">
      <div className="sd-railhead">
        <span className="sd-eyebrow">
          {title} <b>inputs</b>
          {shown && many ? ` · ${shown.version}` : ""}
        </span>
        {!note.change && !many ? (
          <span className="sd-railsub">{note.text}</span>
        ) : (
          <div className="sn-version" role="note">
            <span>{note.text}</span>
            {note.change && (
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onChangeBuilding} disabled={s.solving} title="Change the outline, cores, floors or support points: your first change starts a new version">
                Change the building
              </button>
            )}
          </div>
        )}
      </div>
      {!ready && <p className="sd-gen-note sn-blockers">{s.blockers.join(" ")}</p>}
      <div className="sd-scroll st-scroll">
        {has("01") && (<Step n="01" title="Outline" hint={box ? `${fmt(box.maxX - box.minX, 2)} × ${fmt(box.maxY - box.minY, 2)} m · ${fmt(footprintArea)} m²` : "draw the building footprint"} done={contours.length > 0} open={open === "01"} locked={s.locked} onToggle={t("01")}>
          <div className="sd-row">
            <ToolButton s={s} tool="contour" disabled={contours.length > 0}>Draw outline</ToolButton>
            <div className="st-seg">
              <button className={s.drawMode === "rectangle" ? "active" : ""} onClick={() => s.setDrawMode("rectangle")}>Rect</button>
              <button className={s.drawMode === "lines" ? "active" : ""} onClick={() => s.setDrawMode("lines")}>Lines</button>
            </div>
          </div>
          {contours.map((c) => <ShapeRow key={c.id} s={s} shape={c} />)}
          <p className="st-help">One building at a time. Drag a wall or corner to edit; Delete removes the selected shape.</p>
        </Step>)}

        {has("02") && (<Step n="02" title="Cores" hint={`${activeCores.length} inside the outline${cores.length > activeCores.length ? `, ${cores.length - activeCores.length} outside` : ""}`} done={activeCores.length > 0} open={open === "02"} locked={s.locked} onToggle={t("02")}>
          <div className="sd-row">
            <ToolButton s={s} tool="core">Draw core</ToolButton>
          </div>
          {cores.map((c) => <ShapeRow key={c.id} s={s} shape={c} />)}
          <p className="st-help">Drag a core by its body to move it; the type sets its size.</p>
        </Step>)}

        {has("03") && (<Step n="03" title="Access" hint={`${b.program.apartmentsPerCore} per core · corridor ${fmt(b.program.corridorWidth, 2)} m`} done={b.program.apartmentsPerCore > 0} open={open === "03"} locked={s.locked} onToggle={t("03")}>
          <div className="sd-kv"><span>Apartments per core</span><Stepper value={b.program.apartmentsPerCore} set={(v) => s.setProgram({ apartmentsPerCore: v })} min={1} max={12} label="apartments per core" /></div>
          <div className="sd-kv"><span>Corridor width</span><span><Num value={b.program.corridorWidth} step={0.125} min={0.5} max={4} onChange={(v) => s.setProgram({ corridorWidth: v })} label="corridor width" /> m</span></div>
          <label className="st-toggle sd-kv">
            <span>Different mix per floor</span>
            <input type="checkbox" checked={b.diversifyFloors} onChange={(e) => s.setDiversify(e.target.checked)} />
            <span className="track" />
          </label>
        </Step>)}

        {has("04") && (<Step n="04" title="Storeys and apartment mix" hint={`${b.program.floors} storeys · ${mix.totalUnits} apartments · ${fmt(mix.netArea, 0)} m² net · shares ${fmt(shareSum, 1)} %`} done={Math.abs(shareSum - 100) < 0.05 && mix.totalUnits > 0} open={open === "04"} locked={s.locked} onToggle={t("04")}>
          {/* the number of storeys belongs to the brief with the mix (IN81, 2026-12-01) */}
          <div className="sd-kv"><span>Storeys</span><Stepper value={b.program.floors} set={(v) => s.setProgram({ floors: v })} min={1} max={40} label="storeys" /></div>
          <div className="sd-mixhead"><span>Type</span><span>Share %</span><span>Target m²</span><span>Range m²</span><span>Count</span><span /></div>
          {b.types.map((ty) => {
            const res = mix.perType.find((r) => r.type.id === ty.id);
            return (
              <div className="sd-mixrow" key={ty.id}>
                <span className="sd-type"><span className="swatch" style={{ background: typeColour(S, ty) }} />{ty.name}</span>
                <span className="sd-share">
                  <Num value={ty.share} step={1} min={0} max={100} width={52} onChange={(v) => s.setShare(ty.id, v)} label={`share of ${ty.name}`} />
                  <button className={`sd-lock${ty.locked ? " on" : ""}`} title={ty.locked ? "Locked: other rows do not change it" : "Lock this share"} onClick={() => s.updateType(ty.id, { locked: !ty.locked })}>
                    <Icon name={ty.locked ? "lock" : "unlock"} />
                  </button>
                </span>
                <Num value={ty.targetArea} step={1} min={ty.minArea} max={ty.maxArea} width={52} onChange={(v) => s.updateType(ty.id, { targetArea: v })} label={`target area of ${ty.name}`} />
                <span className="sd-range">
                  <Num value={ty.minArea} step={1} min={1} width={44} onChange={(v) => s.updateType(ty.id, { minArea: v })} label={`minimum area of ${ty.name}`} />
                  <Num value={ty.maxArea} step={1} min={1} width={44} onChange={(v) => s.updateType(ty.id, { maxArea: v })} label={`maximum area of ${ty.name}`} />
                </span>
                <span className="num sd-count">{res ? `${res.count} × ${fmt(res.adjustedSize)}` : "–"}</span>
                <button className="sd-x" title="Remove this type" onClick={() => s.removeType(ty.id)} disabled={b.types.length <= 1}><Icon name="x" /></button>
              </div>
            );
          })}
          <div className="sd-stackbar" aria-hidden="true">
            {b.types.map((ty) => <span key={ty.id} style={{ flexGrow: Math.max(0, ty.share), background: typeColour(S, ty) }} />)}
          </div>
          <div className="sd-row">
            <button className="st-btn st-btn--sm st-btn--secondary" onClick={s.addType}>Add type</button>
            <button className="st-btn st-btn--sm st-btn--secondary" onClick={s.balanceMix} disabled={Math.abs(shareSum - 100) < 0.05}>Balance to 100 %</button>
          </div>
          {mix.warnings.length > 0 && <div className="st-alert st-alert--warning">{mix.warnings.join(" ")}</div>}
        </Step>)}

        {has("05") && (<Step n="05" title="Support points" hint={`${b.supportPoints.length} columns on the facade${s.overSpacedIds.size ? ` · ${s.overSpacedIds.size} over 6.25 m apart` : ""}`} done={b.supportPoints.length > 0} open={open === "05"} locked={s.locked} onToggle={t("05")}>
          <div className="sd-row">
            <button className="st-btn st-btn--sm st-btn--secondary" disabled={!contours.length} onClick={() => s.generateSupports()}>Generate</button>
            <ToolButton s={s} tool="support" disabled={!contours.length}>Place</ToolButton>
            <button className="st-btn st-btn--sm st-btn--ghost" disabled={!b.supportPoints.length} onClick={s.clearSupports}>Clear</button>
          </div>
          <p className="st-help">Optional. Place clicks along a facade; drag a column to slide it; select it and press Delete to remove it.</p>
        </Step>)}

        {criteria && has("06") && (
          <section className={`sd-step${open === "06" ? " open" : ""}`}>
            <button className="sd-step-head" onClick={t("06")} aria-expanded={open === "06"}>
              <span className="n">06</span>
              <span className="st-body">
                <span className="st-title">Criteria</span>
                <span className="st-hint">
                  {criteria.view?.files?.criteria ? `${criteria.view.files.criteria.counts.ticked} of ${criteria.view.files.criteria.counts.total} in force · must hold, yes or no` : "must hold, yes or no"}
                  {criteria.view?.standard?.files?.criteria?.state === "changed" ? " · changed in this project" : ""}
                </span>
              </span>
              <span className={`dot ${criteria.view?.files?.criteria ? "done" : "todo"}`} />
            </button>
            {open === "06" && (
              <div className="sd-step-body sn-rail-criteria">
                <BriefSheet b={criteria} files={BRIEF_FILES} touched={touched ?? new Set()} />
              </div>
            )}
          </section>
        )}
        {knowledge && has("07") && (
          <section className={`sd-step${open === "07" ? " open" : ""}`}>
            <button className="sd-step-head" onClick={t("07")} aria-expanded={open === "07"}>
              <span className="n">07</span>
              <span className="st-body">
                <span className="st-title">{S.names.knowledge}</span>
                <span className="st-hint">goals, strategies, {S.names.performance.toLowerCase()}: what the studio agent works by</span>
              </span>
              <span className={`dot ${knowledge.view ? "done" : "todo"}`} />
            </button>
            {open === "07" && (
              <div className="sd-step-body sn-rail-criteria">
                <KnowledgeBody b={knowledge} touched={touched ?? new Set()} />
              </div>
            )}
          </section>
        )}
        {has("01") && (<div className="sd-railfoot">
          <button className="st-btn st-btn--sm st-btn--ghost" onClick={s.startFromTemplate} disabled={s.locked} title="Replace the drawing with the starting building (undoable)">Start from the template</button>
          <button className="st-btn st-btn--sm st-btn--ghost" onClick={s.clearDrawing} disabled={s.locked}>Clear the drawing</button>
        </div>)}
      </div>
    </aside>
  );
}
