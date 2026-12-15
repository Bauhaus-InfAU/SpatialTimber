import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { MixResult } from "./mix";
import type { PlacementResult } from "./placement";
import type { FloorChoice, Selection, VariantSpace } from "./variants";
import { ENGINE_LABELS, ENGINES } from "./variants";
import { polygonArea } from "./geometry";
import type { ApartmentType, DrawMode, Program, Shape, SupportPoint, ToolId } from "./types";
import { CORE_TYPES, coreTypeOf } from "./corePlan";
import type { CoreTypeId } from "./corePlan";

type SidebarProps = {
  contours: Shape[];
  cores: Shape[];
  selectedId: string | null;
  tool: ToolId;
  drawMode: DrawMode;
  orthoMode: boolean;
  snapMode: boolean;
  types: ApartmentType[];
  program: Program;
  mix: MixResult;
  footprintArea: number;
  coreFootprintArea: number;
  onSelectTool: (tool: ToolId) => void;
  onSetDrawMode: (mode: DrawMode) => void;
  onToggleOrtho: () => void;
  onToggleSnap: () => void;
  onSelectShape: (id: string) => void;
  onDeleteShape: (id: string) => void;
  onConvertShape: (id: string) => void;
  onSetCoreType: (id: string, type: CoreTypeId) => void;
  /** Contours that sit inside another contour — probably meant to be cores. */
  suspectCoreIds: string[];
  supportPoints: SupportPoint[];
  /** How many support points currently sit more than 6.25 m from a neighbour. */
  overSpacedCount: number;
  onGenerateSupports: () => void;
  /** Same columns on both facades, facing each other. */
  onGenerateSupportsMirrored: () => void;
  onClearSupports: () => void;
  onClearAll: () => void;
  onFitView: () => void;
  onUpdateType: (id: string, patch: Partial<ApartmentType>) => void;
  onSetShare: (id: string, share: number) => void;
  onToggleLock: (id: string) => void;
  onBalanceMix: () => void;
  onAddType: () => void;
  onRemoveType: (id: string) => void;
  /** typeId → user-pinned unit count, shown pinned in the Program check table. */
  countOverrides: Record<string, number>;
  onOverrideCount: (typeId: string, count: number) => void;
  onResetCountOverrides: () => void;
  /** Every enumerated option: A floor groups, per floor B groupings × C orders. */
  space: VariantSpace;
  selection: Selection;
  onSetCombo: (combo: number) => void;
  onSetFloorChoice: (floor: number, patch: Partial<FloorChoice>) => void;
  /** Step to ranked building `k` of the current floor group. */
  onSetBuilding: (k: number) => void;
  /** Rank of the selection among the ranked buildings, −1 when hand-picked. */
  buildingRank: number;
  /** Browse-all mode: one index walks every (A, B, C, engine) tuple. */
  browseAll: boolean;
  onSetBrowseAll: (on: boolean) => void;
  browseIndex: number;
  browseTotal: number;
  onSetBrowseIndex: (index: number) => void;
  /** How long the last full build took, ms — null before the first Generate. */
  catalogMs: number | null;
  /** Options placed so far out of all — options are re-placed lazily after input changes. */
  catalogProgress: { done: number; total: number } | null;
  /** The options shown were ranked by a Generate (vs the unranked preview). */
  spaceRanked: boolean;
  /** The brief changed since that Generate — re-generate to re-rank. */
  spaceStale: boolean;
  /** Cores that actually overlap the contour — the rows in the combo preview. */
  activeCoreCount: number;
  diversifyFloors: boolean;
  onSetDiversifyFloors: (on: boolean) => void;
  sameFloors: boolean;
  onSetSameFloors: (on: boolean) => void;
  layout: PlacementResult | null;
  solving: boolean;
  /** Progress of the running Generate; null when idle. */
  progress: { stage: string; fraction: number } | null;
  onGenerate: () => void;
  /** Download every option of the last Generate as JSON. */
  onExport: () => void;
  exporting: boolean;
  canExport: boolean;
  /** Load the building (contour, cores, supports, floors, types) from an exported JSON. */
  onImport: (file: File) => void;
  onSetProgram: (program: Program) => void;
};

// ─── Step card ────────────────────────────────────────────────────────────────

function Step({
  number,
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  number: string;
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <div className={`pipeline-step${open ? " open" : ""}`}>
      <button className="step-header" type="button" onClick={onToggle}>
        <span className="step-number">{number}</span>
        <span className="step-title">{title}</span>
        {meta ? <span className="step-meta">{meta}</span> : null}
        <span className="step-toggle">{open ? "∧" : "∨"}</span>
      </button>
      {open && children ? <div className="step-body">{children}</div> : null}
    </div>
  );
}

function IconRect() {
  return (
    <svg width="9" height="9" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <rect x="1" y="2.5" width="11" height="8" rx="1" />
    </svg>
  );
}

function IconLines() {
  return (
    <svg width="9" height="9" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polygon points="1,9 3,1 9,2 12,7 7,12" />
    </svg>
  );
}

function Toggle({ label, active, onToggle }: { label: string; active: boolean; onToggle: () => void }) {
  return (
    <span className={`ortho-inline${active ? " active" : ""}`}>
      <span className="ortho-label">{label}</span>
      <button
        type="button"
        className={`ortho-toggle${active ? " active" : ""}`}
        onClick={onToggle}
        aria-pressed={active}
        aria-label={label}
      />
    </span>
  );
}

function DrawControls({
  drawMode,
  orthoMode,
  snapMode,
  onSetDrawMode,
  onToggleOrtho,
  onToggleSnap,
}: Pick<SidebarProps, "drawMode" | "orthoMode" | "snapMode" | "onSetDrawMode" | "onToggleOrtho" | "onToggleSnap">) {
  return (
    <div className="draw-controls">
      <div className="draw-mode-group">
        <button
          type="button"
          className={`draw-mode-btn${drawMode === "rectangle" ? " active" : ""}`}
          onClick={() => onSetDrawMode("rectangle")}
        >
          <IconRect /> Rectangle
        </button>
        <button
          type="button"
          className={`draw-mode-btn${drawMode === "lines" ? " active" : ""}`}
          onClick={() => onSetDrawMode("lines")}
        >
          <IconLines /> Lines
        </button>
      </div>
      <div className="toggle-row">
        <Toggle label="Snap" active={snapMode} onToggle={onToggleSnap} />
        <Toggle label="Ortho" active={orthoMode} onToggle={onToggleOrtho} />
      </div>
    </div>
  );
}

function ShapeList({
  shapes,
  selectedId,
  emptyLabel,
  suspectCoreIds,
  onSelectShape,
  onDeleteShape,
  onConvertShape,
  areaOf,
  onSetCoreType,
}: {
  shapes: Shape[];
  selectedId: string | null;
  emptyLabel: string;
  suspectCoreIds: string[];
  onSelectShape: (id: string) => void;
  onDeleteShape: (id: string) => void;
  onConvertShape: (id: string) => void;
  areaOf: (shape: Shape) => number;
  /** Cores: pick the stair/lift arrangement; the outline takes the type's size. */
  onSetCoreType?: (id: string, type: CoreTypeId) => void;
}) {
  if (shapes.length === 0) return <p className="step-description muted">{emptyLabel}</p>;
  return (
    <ul className="shape-list">
      {shapes.map((shape) => {
        const suspect = suspectCoreIds.includes(shape.id);
        return (
          <li
            key={shape.id}
            className={`shape-list-item${shape.id === selectedId ? " selected" : ""}${suspect ? " suspect" : ""}`}
            onClick={() => onSelectShape(shape.id)}
          >
            <span className={`shape-swatch ${shape.kind}`} />
            <span className="shape-list-name">{shape.name}</span>
            {shape.kind === "core" && onSetCoreType && (
              <select
                className="core-type-select"
                value={coreTypeOf(shape).id}
                title={coreTypeOf(shape).note}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onSetCoreType(shape.id, e.target.value as CoreTypeId)}
              >
                {CORE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} · {t.width.toFixed(2)} × {t.depth.toFixed(3)} m
                  </option>
                ))}
              </select>
            )}
            <span className="shape-list-area">{areaOf(shape).toFixed(1)} m²</span>
            <button
              type="button"
              className="icon-ghost"
              title={shape.kind === "contour" ? "Make this a core" : "Make this a contour"}
              onClick={(e) => {
                e.stopPropagation();
                onConvertShape(shape.id);
              }}
            >
              ⇄
            </button>
            <button
              type="button"
              className="icon-ghost danger"
              title="Delete"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteShape(shape.id);
              }}
            >
              ✕
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function NumberField({
  label,
  value,
  suffix,
  step = 1,
  min = 0,
  max,
  onChange,
}: {
  label: string;
  value: number;
  suffix?: string;
  step?: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="number-field">
      <span className="number-field-label">{label}</span>
      <span className="number-field-input">
        <input
          type="number"
          value={Number.isFinite(value) ? value : 0}
          step={step}
          min={min}
          max={max}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {suffix ? <span className="number-field-suffix">{suffix}</span> : null}
      </span>
    </label>
  );
}

// ─── Apartment type card ──────────────────────────────────────────────────────

function IconLock({ locked }: { locked: boolean }) {
  return (
    <svg width="11" height="12" viewBox="0 0 11 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="1.2" y="5" width="8.6" height="6.2" rx="1.4" />
      {locked ? (
        <path d="M3.2 5V3.4a2.3 2.3 0 0 1 4.6 0V5" />
      ) : (
        <path d="M3.2 5V3.4a2.3 2.3 0 0 1 4.5-.6" />
      )}
    </svg>
  );
}

function IconChevron({ open }: { open: boolean }) {
  return (
    <svg
      width="10"
      height="7"
      viewBox="0 0 10 7"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={open ? "chev open" : "chev"}
      aria-hidden
    >
      <path d="M1 1.5 5 5.5 9 1.5" />
    </svg>
  );
}

/**
 * The share figure in a type's header row — type over it directly.
 * Keeps a local draft while focused so clearing the box does not snap to 0
 * (and drag the rest of the mix with it) mid-keystroke.
 */
function ShareInput({
  type,
  onSetShare,
}: {
  type: ApartmentType;
  onSetShare: (id: string, share: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <span className="mix-item-share">
      <input
        type="number"
        min={0}
        max={100}
        step={0.5}
        value={draft ?? type.share}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const parsed = Number(raw);
          if (raw !== "" && Number.isFinite(parsed)) onSetShare(type.id, parsed);
        }}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        aria-label={type.name + " share"}
      />
      <span className="mix-item-share-unit">%</span>
    </span>
  );
}

/** Small labelled row inside an expanded type — "SHARE", "AREA", "TARGET". */
function MixField({ label, children, value }: { label: string; children: ReactNode; value?: ReactNode }) {
  return (
    <div className="mix-field">
      <span className="mix-field-label">{label}</span>
      <div className="mix-field-body">{children}</div>
      {value !== undefined ? <span className="mix-field-value">{value}</span> : null}
    </div>
  );
}

/**
 * One apartment type: a collapsed summary row that opens into share, area range
 * and target controls.
 */
function TypeRow({
  type,
  open,
  canRemove,
  onToggleOpen,
  onUpdateType,
  onSetShare,
  onToggleLock,
  onRemoveType,
}: {
  type: ApartmentType;
  open: boolean;
  canRemove: boolean;
  onToggleOpen: () => void;
  onUpdateType: (id: string, patch: Partial<ApartmentType>) => void;
  onSetShare: (id: string, share: number) => void;
  onToggleLock: (id: string) => void;
  onRemoveType: (id: string) => void;
}) {
  const [editingTarget, setEditingTarget] = useState(false);
  const [entry, setEntry] = useState("");
  const targetRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingTarget) targetRef.current?.select();
  }, [editingTarget]);

  const span = Math.max(1, type.maxArea - type.minArea);
  const clampedTarget = Math.min(type.maxArea, Math.max(type.minArea, type.targetArea));
  const targetFill = ((clampedTarget - type.minArea) / span) * 100;

  function openTargetEditor() {
    setEntry(String(type.targetArea));
    setEditingTarget(true);
  }

  function commitTarget() {
    const value = Number(entry);
    setEditingTarget(false);
    if (!Number.isFinite(value)) return;
    const rounded = Math.max(0, Math.round(value));
    // Typing outside the range widens it rather than silently clamping.
    onUpdateType(type.id, {
      targetArea: rounded,
      minArea: Math.min(type.minArea, rounded),
      maxArea: Math.max(type.maxArea, rounded),
    });
  }

  function setEnd(end: "minArea" | "maxArea", raw: number) {
    const value = Math.max(0, Math.round(raw));
    const next =
      end === "minArea"
        ? { minArea: Math.min(value, type.maxArea - 1) }
        : { maxArea: Math.max(value, type.minArea + 1) };
    const min = next.minArea ?? type.minArea;
    const max = next.maxArea ?? type.maxArea;
    onUpdateType(type.id, { ...next, targetArea: Math.min(max, Math.max(min, type.targetArea)) });
  }

  return (
    <div className={`mix-item${open ? " open" : ""}${type.locked ? " locked" : ""}`}>
      <div className="mix-item-head">
        <label className="color-dot" style={{ background: type.color }}>
          <input
            type="color"
            value={type.color}
            onChange={(e) => onUpdateType(type.id, { color: e.target.value })}
            aria-label={type.name + " colour"}
          />
        </label>

        {open ? (
          <input
            className="mix-item-name-input"
            value={type.name}
            onChange={(e) => onUpdateType(type.id, { name: e.target.value })}
            aria-label="Type name"
          />
        ) : (
          <button type="button" className="mix-item-name" onClick={onToggleOpen}>
            {type.name}
          </button>
        )}

        <span className="mix-item-range">
          {type.minArea}–{type.maxArea} m²
        </span>
        <ShareInput type={type} onSetShare={onSetShare} />

        <button
          type="button"
          className={`icon-ghost lock${type.locked ? " active" : ""}`}
          onClick={() => onToggleLock(type.id)}
          aria-pressed={type.locked}
          title={type.locked ? "Unlock share" : "Lock share — hold it while other rows rebalance"}
        >
          <IconLock locked={type.locked} />
        </button>
        <button
          type="button"
          className="icon-ghost"
          onClick={onToggleOpen}
          aria-expanded={open}
          title={open ? "Collapse" : "Expand"}
        >
          <IconChevron open={open} />
        </button>
      </div>

      {open && (
        <div className="mix-item-body">
          <MixField label="Share" value={`${type.share}%`}>
            <input
              className="mix-range share"
              type="range"
              min={0}
              max={100}
              step={0.5}
              value={type.share}
              style={{ "--fill": `${type.share}%`, "--dot": type.color } as React.CSSProperties}
              onChange={(e) => onSetShare(type.id, Number(e.target.value))}
              aria-label={type.name + " share"}
            />
          </MixField>

          <MixField label="Area" value="m²">
            <input
              className="mix-num"
              type="number"
              min={0}
              value={type.minArea}
              onChange={(e) => setEnd("minArea", Number(e.target.value))}
              aria-label={type.name + " minimum area"}
            />
            <span className="mix-dash">–</span>
            <input
              className="mix-num"
              type="number"
              min={0}
              value={type.maxArea}
              onChange={(e) => setEnd("maxArea", Number(e.target.value))}
              aria-label={type.name + " maximum area"}
            />
          </MixField>

          <MixField
            label="Target"
            value={
              editingTarget ? (
                <input
                  ref={targetRef}
                  className="mix-target-input"
                  type="number"
                  value={entry}
                  onChange={(e) => setEntry(e.target.value)}
                  onBlur={commitTarget}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitTarget();
                    if (e.key === "Escape") setEditingTarget(false);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="mix-target-value"
                  onDoubleClick={openTargetEditor}
                  title="Double-click to type an exact target"
                >
                  {type.targetArea} m²
                </button>
              )
            }
          >
            <input
              className="mix-range"
              type="range"
              min={type.minArea}
              max={type.maxArea}
              step={1}
              value={clampedTarget}
              style={{ "--fill": `${targetFill}%`, "--dot": type.color } as React.CSSProperties}
              onChange={(e) => onUpdateType(type.id, { targetArea: Number(e.target.value) })}
              onDoubleClick={openTargetEditor}
              aria-label={type.name + " target area"}
            />
          </MixField>

          <button type="button" className="mix-remove" disabled={!canRemove} onClick={() => onRemoveType(type.id)}>
            Remove type
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

export function Sidebar(props: SidebarProps) {
  const {
    contours,
    cores,
    selectedId,
    tool,
    types,
    program,
    mix,
    footprintArea,
    coreFootprintArea,
    onSelectTool,
    onSelectShape,
    onDeleteShape,
    onConvertShape,
    onSetCoreType,
    suspectCoreIds,
    supportPoints,
    overSpacedCount,
    onGenerateSupports,
    onGenerateSupportsMirrored,
    onClearSupports,
    onClearAll,
    onFitView,
    onUpdateType,
    onSetShare,
    onToggleLock,
    onBalanceMix,
    onAddType,
    onRemoveType,
    onSetProgram,
    countOverrides,
    onOverrideCount,
    onResetCountOverrides,
    space,
    selection,
    onSetCombo,
    onSetFloorChoice,
    onSetBuilding,
    buildingRank,
    browseAll,
    onSetBrowseAll,
    browseIndex,
    browseTotal,
    onSetBrowseIndex,
    catalogMs,
    catalogProgress,
    spaceRanked,
    spaceStale,
    activeCoreCount,
    diversifyFloors,
    onSetDiversifyFloors,
    sameFloors,
    onSetSameFloors,
    layout,
    solving,
    progress,
    onGenerate,
    onExport,
    exporting,
    canExport,
    onImport,
  } = props;
  const importRef = useRef<HTMLInputElement>(null);

  // TEMP: open at step 03 — steps 01–02 are pre-filled by the hard-coded
  // contour + cores seeded in App.tsx (tempSeedShapes). Revert to 1 when removed.
  const [openStep, setOpenStep] = useState<number | null>(3);
  const [openType, setOpenType] = useState<string | null>(null);
  const toggle = (n: number) => setOpenStep((cur) => (cur === n ? null : n));

  const shareSum = types.reduce((s, t) => s + t.share, 0);
  const shareOk = Math.abs(shareSum - 100) < 0.05;
  const lockedTypes = types.filter((t) => t.locked);
  const lockedCount = lockedTypes.length;
  const lockedShare = lockedTypes.reduce((s, t) => s + t.share, 0);

  const placedUnits = layout ? layout.floors.flatMap((f) => f.units) : [];
  const placedCount = placedUnits.length;
  const placedArea = placedUnits.reduce((s, u) => s + u.area, 0);
  const violationCount = placedUnits.filter((u) => u.violations.length > 0).length;

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <div className="sidebar-brand-row">
          <span className="sidebar-brand">Apartment Mix</span>
          <span className="sidebar-beta-badge">DRAFT</span>
        </div>
        <p className="sidebar-subtitle">Trace the building, place cores, set the brief.</p>
      </header>

      <div className="pipeline-steps">
        <div className="pipeline-steps-frame">
          {/* ── 1. Building contour ─────────────────────────────────────── */}
          <Step
            number="01"
            title="Building contour"
            meta={footprintArea > 0 ? `${program.floors} × ${footprintArea.toFixed(0)} m²` : undefined}
            open={openStep === 1}
            onToggle={() => toggle(1)}
          >
            <p className="step-description">
              Draw the buildable outline on the 0.625 m grid. Right-drag pans, scroll zooms.
            </p>
            <button
              type="button"
              className={`step-btn primary wide${tool === "contour" ? " active" : ""}`}
              onClick={() => onSelectTool(tool === "contour" ? "select" : "contour")}
              disabled={contours.length > 0}
              title={contours.length > 0 ? "One building per iteration — delete the contour to redraw it." : undefined}
            >
              {contours.length > 0 ? "Contour drawn" : tool === "contour" ? "Drawing contour…" : "Draw contour"}
            </button>
            <DrawControls {...props} />
            <ShapeList
              shapes={contours}
              selectedId={selectedId}
              emptyLabel="No contour yet."
              suspectCoreIds={suspectCoreIds}
              onSelectShape={onSelectShape}
              onDeleteShape={onDeleteShape}
              onConvertShape={onConvertShape}
              areaOf={(s) => areaOfShape(s)}
            />
            {suspectCoreIds.length > 0 && (
              <div className="inline-fix">
                <span>
                  {suspectCoreIds.length === 1 ? "A contour sits" : `${suspectCoreIds.length} contours sit`} inside
                  another one. Drawn with the wrong tool? As contours they add to the footprint instead of being cut
                  out of it.
                </span>
                <button
                  type="button"
                  className="step-btn secondary wide"
                  onClick={() => suspectCoreIds.forEach(onConvertShape)}
                >
                  Convert to core{suspectCoreIds.length > 1 ? "s" : ""}
                </button>
              </div>
            )}
            <div className="floors-field">
              <NumberField
                label="Floors"
                value={program.floors}
                min={1}
                max={40}
                onChange={(v) => onSetProgram({ ...program, floors: Math.min(40, Math.max(1, Math.round(v))) })}
              />
              <p className="step-description muted">
                The plan is repeated once per floor down the canvas. Editing the top plan updates them all.
              </p>
            </div>
            <div className="step-actions">
              <button type="button" className="step-btn secondary" onClick={onFitView}>
                Fit view
              </button>
              <button type="button" className="step-btn secondary" onClick={onClearAll}>
                Clear all
              </button>
            </div>
          </Step>

          {/* ── 2. Cores ────────────────────────────────────────────────── */}
          <Step
            number="02"
            title="Cores"
            meta={cores.length ? `${cores.length}` : undefined}
            open={openStep === 2}
            onToggle={() => toggle(2)}
          >
            <p className="step-description">
              Outline each stair / lift core. Apartments are grouped around them.
            </p>
            <button
              type="button"
              className={`step-btn primary wide${tool === "core" ? " active" : ""}`}
              onClick={() => onSelectTool(tool === "core" ? "select" : "core")}
            >
              {tool === "core" ? "Drawing core…" : "Draw core"}
            </button>
            <DrawControls {...props} />
            <ShapeList
              shapes={cores}
              selectedId={selectedId}
              emptyLabel="No cores yet."
              suspectCoreIds={[]}
              onSelectShape={onSelectShape}
              onDeleteShape={onDeleteShape}
              onConvertShape={onConvertShape}
              areaOf={(s) => areaOfShape(s)}
              onSetCoreType={onSetCoreType}
            />
            <p className="step-description muted">
              Type 1 is the deep reference core (5.00 × 6.25 m, L-stair round one lift). Type 2 is flat
              (6.25 × 3.125 m, two lifts beside a straight stair). Picking a type resizes the core on its
              facade edge; a core drawn by hand keeps its own size until a type is picked.
            </p>
            <NumberField
              label="Apartments per core, per floor"
              value={program.apartmentsPerCore}
              min={1}
              onChange={(v) => onSetProgram({ ...program, apartmentsPerCore: Math.max(1, Math.round(v)) })}
            />
            <NumberField
              label="Corridor width"
              suffix="m"
              step={0.1}
              value={program.corridorWidth}
              min={0}
              max={5}
              onChange={(v) => onSetProgram({ ...program, corridorWidth: Math.min(5, Math.max(0, v)) })}
            />
            <p className="step-description muted">
              Corridor allowance ≈ half the floor's long side × width — subtracted from the net like the
              cores. A placeholder rule until corridors are drawn for real.
            </p>
            {cores.length > 0 && (
              <p className="step-description muted">
                Core area {coreFootprintArea.toFixed(1)} m² per floor · capacity {mix.coreCapacity} units
              </p>
            )}
          </Step>

          {/* ── 3. Support points ───────────────────────────────────────── */}
          <Step
            number="03"
            title="Support points"
            meta={supportPoints.length ? `${supportPoints.length}` : undefined}
            open={openStep === 3}
            onToggle={() => toggle(3)}
          >
            <p className="step-description">
              Columns outside the existing facade carry the add-on floors. They sit on the 0.625 m grid
              along the upper and lower facades, 3.75–6.25 m apart on every floor.
            </p>
            <button
              type="button"
              className="step-btn primary wide"
              onClick={onGenerateSupports}
              disabled={contours.length === 0}
              title={contours.length === 0 ? "Draw the building contour first." : "Each facade gets its own spacing"}
            >
              {supportPoints.length > 0 ? "Regenerate points — independent facades" : "Generate points — independent facades"}
            </button>
            <button
              type="button"
              className="step-btn primary wide"
              onClick={onGenerateSupportsMirrored}
              disabled={contours.length === 0}
              title={contours.length === 0 ? "Draw the building contour first." : "The cores' facade is filled and the opposite facade takes the same positions"}
            >
              {supportPoints.length > 0 ? "Regenerate points — mirrored facades" : "Generate points — mirrored facades"}
            </button>
            <button
              type="button"
              className={`step-btn secondary wide${tool === "support" ? " active" : ""}`}
              onClick={() => onSelectTool(tool === "support" ? "select" : "support")}
              disabled={contours.length === 0}
            >
              {tool === "support" ? "Placing points…" : "Place more points"}
            </button>
            {supportPoints.length > 0 && (
              <>
                <p className="step-description muted">
                  Drag a point to slide it along its facade. Select one and hit its − button to remove it.
                </p>
                {overSpacedCount > 0 && (
                  <p className="step-description warning">
                    {overSpacedCount} point{overSpacedCount === 1 ? "" : "s"} sit more than 6.25 m from a
                    neighbour — move or add points until none are red.
                  </p>
                )}
                <div className="step-actions">
                  <button type="button" className="step-btn secondary" onClick={onClearSupports}>
                    Clear points
                  </button>
                </div>
              </>
            )}
          </Step>

          {/* ── 4. Apartment mix ────────────────────────────────────────── */}
          <Step
            number="04"
            title="Apartment mix"
            meta={`${types.length} types`}
            open={openStep === 4}
            onToggle={() => toggle(4)}
          >
            <div className="mix-list">
              {types.map((t) => (
                <TypeRow
                  key={t.id}
                  type={t}
                  open={openType === t.id}
                  canRemove={types.length > 1}
                  onToggleOpen={() => setOpenType((cur) => (cur === t.id ? null : t.id))}
                  onUpdateType={onUpdateType}
                  onSetShare={onSetShare}
                  onToggleLock={onToggleLock}
                  onRemoveType={onRemoveType}
                />
              ))}
            </div>

            <div className="mix-bar" role="img" aria-label="Mix proportions">
              {types.map((t) => (
                <span
                  key={t.id}
                  className="mix-bar-seg"
                  style={{ width: `${Math.min(100, t.share)}%`, background: t.color }}
                  title={`${t.name} ${t.share}%`}
                />
              ))}
            </div>

            <div className="mix-total">
              <span className="mix-total-label">Total share</span>
              <strong className={`mix-total-value${shareOk ? "" : " off"}`}>{shareSum.toFixed(1)}%</strong>
              {!shareOk && (
                <em className="mix-total-delta">
                  {shareSum > 100 ? "+" : "−"}
                  {Math.abs(shareSum - 100).toFixed(1)} {shareSum > 100 ? "over" : "under"}
                </em>
              )}
              {shareOk && lockedCount > 0 && (
                <em className="mix-total-delta muted">
                  {lockedCount} locked · {lockedShare.toFixed(1)}%
                </em>
              )}
              <button
                type="button"
                className="balance-btn"
                onClick={onBalanceMix}
                disabled={shareOk}
                title={shareOk ? "The mix already sums to 100%" : "Scale the unlocked shares to reach 100%"}
              >
                Balance to 100%
              </button>
            </div>

            <button type="button" className="step-btn secondary wide" onClick={onAddType}>
              + Add type
            </button>
          </Step>

          {/* ── 4. Program check ────────────────────────────────────────── */}
          <Step
            number="05"
            title="Program check"
            meta={mix.totalUnits > 0 ? `${mix.totalUnits} units` : undefined}
            open={openStep === 5}
            onToggle={() => toggle(5)}
          >
            <dl className="metric-grid">
              <Metric label="Footprint" value={`${footprintArea.toFixed(0)} m²`} />
              <Metric label="Gross (× floors)" value={`${mix.grossArea.toFixed(0)} m²`} />
              <Metric
                label="Cores (all floors)"
                value={mix.coreArea > 0.05 ? `−${mix.coreArea.toFixed(0)} m²` : "none"}
              />
              <Metric
                label="Corridors (est.)"
                value={mix.corridorArea > 0.05 ? `−${mix.corridorArea.toFixed(0)} m²` : "none"}
              />
              {mix.coreShadowArea > 0.5 && (
                <Metric
                  label="Behind cores"
                  value={`−${mix.coreShadowArea.toFixed(0)} m²`}
                  note="unreachable pockets"
                />
              )}
              <Metric label="Net for apartments" value={`${mix.netArea.toFixed(0)} m²`} />
              <Metric label="Units" value={`${mix.totalUnits}`} note={`over ${program.floors} floors`} />
            </dl>

            {mix.totalUnits > 0 && (
              <div className="fit-table">
                <div className="fit-head">
                  <span />
                  <span>Type</span>
                  <span>Count</span>
                  <span>Size</span>
                  <span>Area</span>
                </div>
                {mix.perType.map((r) => {
                  const pinned = Object.prototype.hasOwnProperty.call(countOverrides, r.type.id);
                  return (
                    <div className={`fit-row${pinned ? " pinned" : ""}`} key={r.type.id}>
                      <span className="color-dot static" style={{ background: r.type.color }} />
                      <span className="fit-name">{r.type.name}</span>
                      <span className="fit-count">
                        <button
                          type="button"
                          className="count-step"
                          disabled={r.count <= 0}
                          title="One unit fewer — pins this count, the other types recount"
                          onClick={() => onOverrideCount(r.type.id, r.count - 1)}
                        >
                          −
                        </button>
                        <span className="count-value" title={pinned ? "Pinned by you — other types recount around it" : undefined}>
                          {r.count}
                        </span>
                        <button
                          type="button"
                          className="count-step"
                          title="One unit more — pins this count, the other types recount"
                          onClick={() => onOverrideCount(r.type.id, r.count + 1)}
                        >
                          +
                        </button>
                      </span>
                      <span
                        className="fit-size"
                        title={
                          Math.floor(r.adjustedSize) !== r.type.targetArea
                            ? `wished ${r.type.targetArea} m², trued-up to fill the net area`
                            : undefined
                        }
                      >
                        {Math.floor(r.adjustedSize)} m²
                      </span>
                      <span className="fit-area">{r.area.toFixed(0)} m²</span>
                      <span className="fit-share">
                        {r.realizedSharePct.toFixed(1)}% <em>of {r.type.share}%</em>
                      </span>
                    </div>
                  );
                })}
                <div className="fit-row fit-sum">
                  <span />
                  <span className="fit-name">Total</span>
                  <span className="fit-count total">{mix.totalUnits}</span>
                  <span className="fit-size" />
                  <span className="fit-area">{mix.allocatedArea.toFixed(0)} m²</span>
                  <span className="fit-share">
                    <em>
                      {Math.abs(mix.leftoverArea) < 1
                        ? "sizes trued-up to fill the net area"
                        : mix.leftoverArea > 0
                          ? `${mix.leftoverArea.toFixed(0)} m² spare — types at max size`
                          : `${(-mix.leftoverArea).toFixed(0)} m² over — types at min size`}
                    </em>
                  </span>
                </div>
              </div>
            )}

            {Object.keys(countOverrides).length > 0 && (
              <div className="pin-note">
                <span>
                  {Object.keys(countOverrides).length} count{Object.keys(countOverrides).length > 1 ? "s" : ""} pinned —
                  the other types recount around them.
                </span>
                <button type="button" className="balance-btn" onClick={onResetCountOverrides}>
                  Reset to mix
                </button>
              </div>
            )}

            {mix.warnings.length > 0 && (
              <ul className="warning-list">
                {mix.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </Step>

          {/* ── 6. Variants ─────────────────────────────────────────────── */}
          <Step
            number="06"
            title="Variants"
            meta={browseTotal > 0 ? `${browseTotal} ${space.buildings ? "ranked" : ""} options` : undefined}
            open={openStep === 6}
            onToggle={() => toggle(6)}
          >
            <p className="step-description">
              Three independent choices. <strong>Floor groups</strong> decides which units land on which
              floor — changing it re-deals every floor. Per floor, <strong>cores</strong> gathers the units
              around the cores and <strong>order</strong> sets their sequence around each core; both leave
              the other floors alone. The engine turns the recipe into geometry.
            </p>
            {spaceStale ? (
              <p className="step-description warning">
                The brief changed since the last Generate — these options describe the old unit list.
                Re-generate to re-rank.
              </p>
            ) : spaceRanked ? (
              <p className="step-description muted">
                Ranked: Generate tried a wider set of candidates at each step and kept the five that place
                best (fewest band violations, then area drift and jagged outlines). Option 1 is the best.
              </p>
            ) : (
              <p className="step-description muted">
                Preview of the first candidates. Generate tries more and keeps the 25 best buildings per floor group.
              </p>
            )}

            {space.combos.length === 0 ? (
              <p className="step-description muted">Draw a contour and set the mix first.</p>
            ) : (
              <>
                <label className="diversify-row">
                  <input type="checkbox" checked={browseAll} onChange={(e) => onSetBrowseAll(e.target.checked)} />
                  <span>
                    <strong>Browse every option</strong> — one slider walks all {browseTotal}{" "}
                    {space.buildings ? "ranked buildings" : "combinations of the choices below"}
                  </span>
                </label>
                {browseAll && (
                  <div className="combo-variant-row">
                    <button type="button" className="step-arrow" onClick={() => onSetBrowseIndex(browseIndex - 1)}>
                      ‹
                    </button>
                    <input
                      type="range"
                      className="combo-variant-slider"
                      min={0}
                      max={Math.max(0, browseTotal - 1)}
                      step={1}
                      value={browseIndex}
                      onChange={(e) => onSetBrowseIndex(Number(e.target.value))}
                      aria-label="Option"
                    />
                    <button type="button" className="step-arrow" onClick={() => onSetBrowseIndex(browseIndex + 1)}>
                      ›
                    </button>
                    <span className="combo-variant-count">
                      {browseIndex + 1}/{browseTotal}
                    </span>
                  </div>
                )}

                <Stepper
                  label="Floor groups"
                  value={selection.combo}
                  count={space.combos.length}
                  disabled={browseAll}
                  onChange={onSetCombo}
                  note="which units land on which floor"
                />
                {space.buildings && (
                  <>
                    <Stepper
                      label="Ranked option"
                      value={Math.max(0, buildingRank)}
                      count={space.buildings[selection.combo]?.length ?? 0}
                      disabled={browseAll}
                      onChange={onSetBuilding}
                      note={
                        buildingRank >= 0
                          ? `floors placed and snapped together · ${space.buildings[selection.combo]?.[buildingRank]?.yellow ?? 0} amber, ${space.buildings[selection.combo]?.[buildingRank]?.unserved ?? 0} without a wall`
                          : "hand-picked floors below — not one of the ranked options"
                      }
                    />
                  </>
                )}

                <label className="diversify-row">
                  <input
                    type="checkbox"
                    checked={diversifyFloors}
                    onChange={(e) => onSetDiversifyFloors(e.target.checked)}
                  />
                  <span>Prefer different floors — floor groups whose floors differ from each other rank first</span>
                </label>
                <label className="diversify-row">
                  <input type="checkbox" checked={sameFloors} onChange={(e) => onSetSameFloors(e.target.checked)} />
                  <span>Same plan on every floor — one floor is planned and repeated; the mix is matched by that floor alone</span>
                </label>

                {space.combos[selection.combo]?.floors.map((floor, f) => {
                  const opts = space.floors[selection.combo]?.[f];
                  const ch = selection.floors[f] ?? { grouping: 0, order: 0, engine: "freeform" as const };
                  const groups = opts?.orders[ch.grouping]?.[ch.order] ?? opts?.groupings[ch.grouping] ?? [floor.units];
                  return (
                    <div className="combo-floor" key={floor.floor}>
                      <div className="combo-floor-head">
                        <span className="combo-floor-name">Floor {floor.floor + 1}</span>
                        <span className="combo-floor-meta">
                          {floor.units.length} units · {floor.unitArea.toFixed(0)}/{floor.targetArea.toFixed(0)} m²
                        </span>
                        <span className={`combo-floor-delta${Math.abs(floor.leftover) > 1 ? " off" : ""}`}>
                          Δ {floor.leftover >= 0 ? "" : "−"}
                          {Math.abs(floor.leftover).toFixed(1)}
                        </span>
                      </div>
                      <div className="floor-choice-row">
                        <Stepper
                          label="Cores"
                          value={ch.grouping}
                          count={opts?.groupings.length ?? 1}
                          disabled={browseAll || activeCoreCount === 0}
                          onChange={(v) => onSetFloorChoice(f, { grouping: v })}
                          compact
                        />
                        <Stepper
                          label="Order"
                          value={ch.order}
                          count={opts?.orders[ch.grouping]?.length ?? 1}
                          disabled={browseAll || activeCoreCount === 0}
                          onChange={(v) => onSetFloorChoice(f, { order: v })}
                          compact
                        />
                        <div className="engine-toggle" role="group" aria-label={`Floor ${floor.floor + 1} engine`}>
                          {ENGINES.map((e) => (
                            <button
                              key={e}
                              type="button"
                              className={`policy-btn${ch.engine === e ? " active" : ""}`}
                              disabled={browseAll}
                              onClick={() => onSetFloorChoice(f, { engine: e })}
                              title={
                                e === "freeform"
                                  ? "Apartments-first: whole floor carved as one space, corridor pruned to what access needs"
                                  : "Fragments: one fragment per core, 0.625 m stripes looped around the core"
                              }
                            >
                              {ENGINE_LABELS[e]}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="combo-frags">
                        {groups.map((group, ci) => (
                          <div
                            className="combo-frag"
                            key={ci}
                            title={activeCoreCount > 0 ? `Core ${ci + 1}` : "No cores placed — whole floor"}
                          >
                            <span className="combo-frag-tag">{activeCoreCount > 0 ? `C${ci + 1}` : "—"}</span>
                            {group.map((u) => (
                              <span className="combo-chip" key={u.key} style={{ background: u.color }}>
                                {u.name} <em>{u.area.toFixed(0)}</em>
                              </span>
                            ))}
                            {group.length === 0 && <span className="combo-chip empty">—</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {space.combos[selection.combo]?.warnings.length ? (
                  <ul className="warning-list">
                    {space.combos[selection.combo].warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </Step>

          {/* ── 7. Placement ────────────────────────────────────────────── */}
          <Step
            number="07"
            title="Placement"
            meta={placedCount > 0 ? `${placedCount} placed` : undefined}
            open={openStep === 7}
            onToggle={() => toggle(7)}
          >
            <p className="step-description">
              Generate places every candidate of step 06 with both engines, keeps the best floor plans, pairs them
              into whole buildings snapped to the support columns together, and keeps the 25 best per floor
              group. Stepping through the ranked options is instant and the whole set can be exported.
              {catalogMs !== null ? ` Last build: ${(catalogMs / 1000).toFixed(1)} s.` : ""}
            </p>
            {catalogProgress && catalogProgress.done < catalogProgress.total && (
              <p className="step-description muted">
                {catalogProgress.done} of {catalogProgress.total} options placed for the current inputs — the rest are
                placed as you view them, or all at once with Re-generate.
              </p>
            )}

            {layout && (
              <>
                <dl className="metric-grid">
                  <Metric label="Placed" value={`${placedCount}`} note={`of ${mix.totalUnits} in the mix`} />
                  <Metric label="Fragments" value={`${layout.fragmentCount}`} note={`cut along ${layout.axis}`} />
                  <Metric label="Placed area" value={`${placedArea.toFixed(0)} m²`} />
                  {layout.supports && layout.supports.served.length + layout.supports.unserved.length > 0 && (
                    <Metric
                      label="Columns"
                      value={`${layout.supports.served.length}/${layout.supports.served.length + layout.supports.unserved.length}`}
                      note={
                        `${layout.supports.moved} wall${layout.supports.moved === 1 ? "" : "s"} moved` +
                        (layout.supports.swapped > 0 ? `, ${layout.supports.swapped} pair${layout.supports.swapped === 1 ? "" : "s"} swapped` : "") +
                        (layout.supports.unserved.length > 0 ? ` · ${layout.supports.unserved.length} without a wall` : "")
                      }
                    />
                  )}
                  <Metric
                    label="Corridor"
                    value={`${layout.corridorArea.toFixed(0)} m²`}
                    note={
                      layout.passes && layout.passes > 1
                        ? `measured · ${layout.passes} passes`
                        : "per floor, drawn hatched"
                    }
                  />
                </dl>

                <div className="result-table">
                  {types.map((t) => {
                    const units = layout.floors.flatMap((f) => f.units).filter((u) => u.typeId === t.id);
                    if (units.length === 0) return null;
                    const area = units.reduce((s, u) => s + u.area, 0);
                    return (
                      <div className="result-row" key={t.id}>
                        <span className="color-dot static" style={{ background: t.color }} />
                        <span className="result-name">{t.name}</span>
                        <span className="result-count">{units.length}×</span>
                        <span className="result-share">
                          {((units.length / Math.max(1, placedCount)) * 100).toFixed(1)}%<em>/ {t.share}%</em>
                        </span>
                        <span className="result-area">{(area / units.length).toFixed(0)} m²</span>
                      </div>
                    );
                  })}
                </div>

                {placedUnits.some((u) => u.retypedFrom) && (
                  <p className="step-description muted">
                    {placedUnits.filter((u) => u.retypedFrom).length} unit(s) re-typed (marked *): their placed area
                    fell into another type's band, so they count as that type above.
                  </p>
                )}
                {violationCount > 0 && (
                  <p className="step-description muted">
                    {violationCount} unit(s) fall outside their area band — red label on the canvas: ▲ over the
                    type's maximum, ▼ under its minimum (hover for the numbers).
                  </p>
                )}

                {layout.warnings.length > 0 && (
                  <ul className="warning-list">
                    {layout.warnings.slice(0, 6).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}

                <p className="step-description muted">
                  Other options: step through floor groups, cores and order in step 06 — the plan follows instantly.
                </p>
              </>
            )}
          </Step>
        </div>
      </div>

      <footer className="sidebar-footer">
        <div className="footer-cta-text">
          <span className="footer-heading">
            {layout
              ? `${placedCount} apartments placed`
              : mix.totalUnits > 0
                ? `${mix.totalUnits} apartments`
                : "Draw a contour to start"}
          </span>
          <span className="footer-sub">
            {mix.totalUnits > 0
              ? `${mix.allocatedArea.toFixed(0)} m² allocated across ${program.floors} floors`
              : "Grid module 0.625 m"}
          </span>
        </div>
        <button
          className="furnish-button"
          type="button"
          disabled={contours.length === 0 || mix.totalUnits === 0 || activeCoreCount === 0 || solving}
          onClick={() => {
            setOpenStep(7);
            onGenerate();
          }}
        >
          {solving ? `Placing… ${progress ? Math.round(progress.fraction * 100) : 0}%` : layout ? "Re-generate layout" : "Generate layout"}
          <span className="furnish-arrow">→</span>
        </button>
        <button
          className="export-button"
          type="button"
          disabled={!canExport || exporting}
          onClick={onExport}
          title="Every option of the last Generate: building, cores with their plan drawing, support columns, every floor plan with unit outlines and front doors, and the option table"
        >
          {exporting ? `Exporting… ${progress ? Math.round(progress.fraction * 100) : 0}%` : "Export all options (JSON)"}
        </button>
        <button
          className="export-button"
          type="button"
          disabled={solving || exporting}
          onClick={() => importRef.current?.click()}
          title="Load the building of an exported JSON: contour, cores, support columns, floor count and apartment types. Replaces the current drawing; the mix shares stay as set."
        >
          Import building (JSON)
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImport(file);
            // Same file again must still fire a change.
            e.target.value = "";
          }}
        />
        <span className="version-label">grid 0.625 m</span>
      </footer>
    </aside>
  );
}

/** ‹ 2/5 › control for one of the variant choices. */
function Stepper({
  label,
  value,
  count,
  disabled,
  onChange,
  note,
  compact,
}: {
  label: string;
  value: number;
  count: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  note?: string;
  compact?: boolean;
}) {
  const max = Math.max(0, count - 1);
  const v = Math.min(value, max);
  return (
    <div className={`stepper${compact ? " compact" : ""}`}>
      <span className="stepper-label">{label}</span>
      <button type="button" className="step-arrow" disabled={disabled || count <= 1} onClick={() => onChange((v - 1 + count) % count)} aria-label={`Previous ${label}`}>
        ‹
      </button>
      <span className="stepper-count">
        {v + 1}/{count}
      </span>
      <button type="button" className="step-arrow" disabled={disabled || count <= 1} onClick={() => onChange((v + 1) % count)} aria-label={`Next ${label}`}>
        ›
      </button>
      {note ? <span className="stepper-note">{note}</span> : null}
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>
        {value}
        {note ? <em>{note}</em> : null}
      </dd>
    </div>
  );
}

function areaOfShape(shape: Shape) {
  return polygonArea(shape.points);
}
