// The plan of steps 0 to 2 (IN76, H272): the Apartment Mix's canvas (unchanged) with the floating tool bar (copied from
// studio/src/ui/CanvasPane.tsx and changed here only: no design overlay; on a fixed version of the building only Select
// and Fit, AP18). It draws the option of the list on the right while one is browsed, else the subdivision in use
// (`chosen`), else the building. Choosing an option is done in the list, generating by the step bar's pill, and the
// progress of a generation is the pill's (no browser bar, no progress box here).
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { bandOf, clipOf, shiftView } from "../studio/floorView";
import type { FloorShown } from "../studio/floorView";
import { useHerFloors } from "./herFloors";
import { FloorTags } from "./FloorTags";
import type { PointerEvent as ReactPointerEvent } from "react";
import { AddMenu, SelectionBar } from "../site/SelectionBar";
import { viewBoxOf } from "./fit";
import { revealOnce } from "../studio/still";
import { Canvas } from "../building/herCanvas";
import { floorLayoutsOf, repeatedCoverage } from "../building/subdivision";
import type { ChosenSubdivision } from "../building/subdivision";
import type { Shown } from "../studio/stages";
import type { Building } from "./useBuilding";
import { layoutsColoured } from "../studio/settings";
import { useSettings } from "./useSettings";
import { SiteLayer, useSiteView } from "../site/SiteLayer";
import type { SiteView } from "../site/SiteLayer";
import { RoofGuide, roofLabelBoxes } from "../site/RoofGuide";
import { GroundCredit, GroundMap } from "../site/GroundMap";
import { stackBand } from "../site/ground";
import type { KeepOut } from "../site/ground";
import { PlanGrid, PlanOverlay, outerOffOf, overallDimLines, placedOverall, planDimOff } from "./PlanMarks";
import { DimsSvg } from "./CanvasMarks";
import { floorStackOffset } from "../building/her";
import { frameOf } from "../studio/frame";
import { cellPx, detailOf } from "../studio/canvasDraw";
import { PANEL_M } from "../studio/walls";
import { trialFloors, trialTag } from "../studio/floorTrial";
import { useFloorTrial } from "./useFloorTrial";
import type { FloorLayout } from "../building/her";
import type { XY } from "../design/model";
import type { CSSProperties } from "react";
import { CanvasFoot } from "@spatialtimber/ui";
import { FOOT_PX, footDrawn, setCanvasHost } from "./canvasHost";
import { ZOOM_STEP, pxPerM, zoomAt } from "../studio/canvasNav";
import { useLang, useTexts } from "@spatialtimber/ui/lang";
import { CORE_LABEL_PX } from "../studio/coreLabel";
import { StarHint } from "./StarHint";
import { useCanvasWords } from "./useCanvasWords";
import { CANVAS, shapesSaid } from "../texts/canvas";
import { FullScreenButton } from "./FullScreen";

function BuildingCanvasDrawn({ hidden = false, plain = false, browse = true, s, shown, chosen = null, inUseFirst = false, chosenId = null, siteKey = "", start3d = false, say, v3: outer, readOnly = false, floor = null, meta = null }: { readOnly?: boolean; s: Building; shown: Shown | null; chosen?: ChosenSubdivision | null; inUseFirst?: boolean; chosenId?: string | null; siteKey?: string; start3d?: boolean; say?: (msg: string) => void; v3?: SiteView; hidden?: boolean; plain?: boolean; browse?: boolean; floor?: FloorShown | null; meta?: string | null }) {
  // the plan fades in once per page, not at every step (R25, H284)
  const [reveal] = useState(() => revealOnce("plan", "st-reveal d3"));
  const b = s.building;
  // H286: the 3D view of the site in the plan's area, behind one 2D/3D switch (src/site/)
  // H288: the page may hold the switch itself (the step bar's view switch, IN79 6B) and mount the scene over the whole
  // plan area, so it stays mounted across the steps; then this canvas draws neither the scene nor its own switch
  // H290: a building that has its site opens on it (focus), also when the page comes back to this step
  const own = useSiteView(siteKey, start3d && !b.site);
  const v3 = outer ?? own;
  // the page holds the switch and shows the city in 3D: the plan's tools and meta line are not drawn over it (finding D)
  const planOff = !!outer && v3.want === "3d";
  // an edit of the outlines just saved (H296): the subdivision in use shown, not the option browsed, until another is browsed
  // H300 (R36): `plain`, the Building step: the building's own canvas and tools, never the options of Floor over it
  // H316 (IN83): the option browsed is drawn only while Options previews it (`browse`); else the design in use
  const opt = inUseFirst || plain || !browse ? null : s.browsing;
  // her layouts with every unit in its type's colour of the settings (H087): the option browsed, else the one in use
  const S = useSettings();
  // While the generator places (`s.solving`), the real candidates as the Apartment Mix shows them (studio/floorTrial.ts):
  // every floor carries the candidate placed last for it, drawn by her canvas as an option's floor is; a floor without
  // one yet, or a second worker that gives nothing, is the bare slab
  const trial = useFloorTrial(!hidden && s.solving, { inputs: s.prepared.inputs, combos: s.prepared.combos, coreCount: s.prepared.activeCores.length }, s.progress, b.program.floors);
  const trialLayouts = useMemo(() => (trial ? trialFloors(trial, b.program.floors) : null), [trial, b.program.floors]);
  const floors = trialLayouts || inUseFirst || plain || !browse ? undefined : s.browseLayout?.floors;
  const inUse = useMemo(() => (!trialLayouts && !floors && chosen ? floorLayoutsOf(chosen, b.types) : null), [trialLayouts, floors, chosen, b.types]);
  const coloured = useMemo(
    // her canvas reads a floor without a layout as a bare floor (`floorLayouts?.[floor]`): the holes of a trial stay holes
    () => (trialLayouts ? (trialLayouts.map((l) => (l ? layoutsColoured([l], S)[0] : undefined)) as FloorLayout[]) : floors ? layoutsColoured(floors, S) : inUse ? layoutsColoured(inUse, S) : null),
    [trialLayouts, floors, inUse, S],
  );
  const tc = useTexts(CANVAS);
  const lang = useLang();
  const ver = tc.buildingVersion(shown ? String(shown.version) : null);
  // the building's overall length and depth as Apartments and Walls draw them (R45, H302; ui/PlanMarks.tsx): her own are
  // switched off (styles/studio.css `.sn-plan-dims`)
  // IN97 (H333): with the floor selector on one floor, that floor's layout is her canvas's only floor, at the first
  // floor's place over the map (every press works on it); while the pose moves, and with all, she draws the stack, its
  // groups moved and cut by their style (ui/herFloors.ts)
  const sel = coloured && floor ? floor : null;
  const nStack = coloured ? b.program.floors : 1;
  const one = sel && !sel.rolling && sel.pick !== "all" ? sel.pick : null;
  const herLayouts = useMemo(() => (coloured && one !== null ? [coloured[one]].filter(Boolean) : coloured), [coloured, one]);
  const herShapes = useMemo(() => shapesSaid(b.shapes, lang), [b.shapes, lang]);
  const restAll = !sel || (!sel.rolling && sel.pick === "all");
  const drawnFloors = coloured ? (restAll ? b.program.floors : 1) : 1;
  const coverage = plain || !browse ? null : repeatedCoverage(s.browseLayout?.supports ?? null, s.browseLayout?.floors.length ?? 0);
  const herCoverage = coverage && one !== null ? { ...coverage, hitOnFloor: [coverage.hitOnFloor[one] ?? []] } : coverage;
  const ofKind = (k: string) => b.shapes.filter((x) => x.kind === k).map((x) => x.points.map((q) => [q.x, q.y] as XY));
  const contours = ofKind("contour");
  const hasFrame = useMemo(() => !!frameOf(ofKind("contour"), ofKind("core"), b.supportPoints ?? []), [b.shapes, b.supportPoints]);
  const offset = useMemo(() => floorStackOffset(b.shapes.flatMap((x) => x.points)), [b.shapes]);
  const host = useRef<HTMLDivElement>(null);
  useCanvasWords(host);      // the engine's own words and numbers in German
  const [box, setBox] = useState({ w: 1000, h: 700 });
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth || 1000, h: el.clientHeight || 700 });
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, []);
  // D3 round 3: the shown canvas is the host of the foot Fit measures (ui/canvasHost.ts)
  useLayoutEffect(() => {
    const el = host.current;
    if (hidden || !el) return;
    setCanvasHost(el);
    return () => setCanvasHost(null, el);
  }, [hidden]);
  useLayoutEffect(() => {
    if (!hidden) footDrawn(host.current);
  });
  const ysAll = b.shapes.flatMap((x) => x.points.map((q) => q.y));
  const band = sel && sel.rolling && ysAll.length ? bandOf(sel.pose, nStack, Math.min(...ysAll), Math.max(...ysAll), offset) : null;
  const cut = band && sel ? clipOf(band, shiftView(s.transform, offset * sel.pose.f), box.w, box.h) : null;
  useHerFloors(host, sel && sel.rolling ? {
    clip: cut ? `inset(${cut.top.toFixed(1)}px 0 ${cut.bottom.toFixed(1)}px 0)` : null,
    hide: () => false,
    move: (i) => `translate(0px, ${(offset * (i - sel.pose.f)).toFixed(3)}px)`,
  } : null);
  // a floor's new candidate fades in briefly (styles/runstage.css `.sn-rs-cand`; no fade with reduced motion): her
  // canvas keeps the floor's group, so the class is set again on the floors whose candidate changed
  const candSeen = useRef<number[]>([]);
  useLayoutEffect(() => {
    if (!trial) {
      candSeen.current = [];
      return;
    }
    host.current?.querySelectorAll<SVGGElement>("svg.viewer-grid > g.floor").forEach((g, i) => {
      const f = one !== null ? one : i;
      const n = trial.cands[f]?.n ?? 0;
      const el = g.querySelector<SVGGElement>(".units-layer");
      if (!el || !n || candSeen.current[f] === n) return;
      el.classList.remove("sn-rs-cand");
      void el.getBoundingClientRect();
      el.classList.add("sn-rs-cand");
    });
    candSeen.current = trial.cands.map((c) => c?.n ?? 0);
  }, [trial, one]);
  // H326 round 2: the map keeps its labels off the roof and the outlines, and leaves the floors stacked below the first
  const keepOut = useMemo((): KeepOut => {
    const ys = b.shapes.flatMap((x) => x.points.map((q) => q.y));
    return {
      areas: [...(b.site ? [b.site.roof] : []), ...ofKind("contour").map((r) => [r])],
      band: ys.length && restAll ? stackBand(Math.min(...ys), Math.max(...ys), offset, drawnFloors) : null,
    };
  }, [b.shapes, b.site, offset, drawnFloors, restAll]);
  const outerOff = outerOffOf({ panel: PANEL_M, insulation: S.walls.insulation, cladding: S.walls.cladding });
  const noop = () => undefined;
  // IN93 (H328): once the building has an outline its elements are edited in their layers (ui/LayerOverlay.tsx), over
  // every step: her canvas only draws them (no selection, no handles that move anything, her own sizes switched off,
  // `.sn-own-dims`); before that it draws the outline by hand as before
  const ro = readOnly || s.locked;
  // H308 (IN82 part 2): Select is always on. A press is read before her canvas takes it: Shift adds to the selection, and
  // a click on an empty place of the roof selects the grid that lies on it
  const press = useRef<{ shift: boolean; x: number; y: number } | null>(null);
  const onPressCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget.getBoundingClientRect();
    const vb = viewBoxOf(s.transform, el.width || 1, el.height || 1);
    const ppm = (el.width || 1) / s.transform.metresAcross;
    press.current = { shift: e.shiftKey, x: vb[0] + (e.clientX - el.left) / ppm, y: vb[1] + (e.clientY - el.top) / ppm };
  };
  const onRoof = (): boolean => {
    const q = press.current;
    return !!q && !!b.site && b.site.roof.some((r) => inside(r, q.x, q.y));
  };
  return (
    <section className={`sd-col sd-centre sn-planlayer${hidden ? " sn-off" : ""} ${reveal}`} aria-hidden={hidden || undefined}>
      <div ref={host} className={`sd-viewer viewer-surface sn-pgrid-on sn-plan-dims st-zc${readOnly ? " sn-own-dims" : ""}${pxPerM(s.transform, box.w) < CORE_LABEL_PX ? " sn-core-small" : ""}`} style={{ "--st-foot": `${FOOT_PX}px` } as CSSProperties} onPointerDownCapture={onPressCapture}>
        {/* the map under the plan (H326, IN92): streets, plots, the buildings around */}
        {b.site && <GroundMap site={b.site} transform={s.transform} hidden={hidden} keepOut={keepOut} opacity={sel ? sel.pose.map : 1} />}
        <PlanGrid transform={s.transform} />
        <Canvas
          key={lang}
          shapes={herShapes}
          floors={one !== null ? 1 : coloured ? b.program.floors : 1}   // the floors are copies while drawing: one floor, every part editable
          floorLayouts={herLayouts}
          draft={s.draft}
          tool={s.tool}
          drawMode={s.drawMode}
          orthoMode={s.orthoMode}
          snapMode={s.snapMode}
          selectedId={ro ? null : s.selectedId}
          transform={s.transform}
          onTransform={s.setTransform}
          onDraftPoint={s.onDraftPoint}
          onDraftCursor={(cursor) => s.setDraft((d) => (d ? { ...d, cursor } : d))}
          onCloseDraft={s.onCloseDraft}
          onSelect={(id) => {
            if (ro) return;
            s.pickOnCanvas(id ? { shape: id } : { grid: onRoof() }, !!press.current?.shift);
          }}
          onUpdateShape={ro ? noop : s.onUpdateShape}
          corridorWidth={b.program.corridorWidth}
          supportPoints={b.supportPoints}
          selectedSupportId={ro ? null : s.selectedSupportId}
          overSpacedIds={s.overSpacedIds}
          supportCoverage={herCoverage}
          onSelectSupport={(id) => {
            if (ro) return;
            s.pickOnCanvas(id ? { support: id } : { grid: onRoof() }, !!press.current?.shift);
          }}
          onMoveSupport={ro ? noop : s.onMoveSupport}
          onAddSupport={ro ? noop : s.onAddSupport}
          onDeleteSupport={ro ? noop : s.onDeleteSupport}
        />
        {/* her floor captions in the language shown (hers are hidden): the floors she draws, moved and cut as her groups are */}
        <FloorTags transform={s.transform} shapes={b.shapes} floors={one !== null ? 1 : coloured ? b.program.floors : 1} layouts={herLayouts ?? null} clip={sel && sel.rolling && cut ? `inset(${cut.top.toFixed(1)}px 0 ${cut.bottom.toFixed(1)}px 0)` : null} move={sel && sel.rolling ? (i) => `translate(0px, ${(offset * (i - sel.pose.f)).toFixed(3)}px)` : undefined} />
        <PlanOverlay transform={s.transform}>
          {(u, width) => <DimsSvg dims={placedOverall(overallDimLines(contours, drawnFloors, offset, planDimOff(outerOff, hasFrame, detailOf(cellPx(s.transform.metresAcross, width), null, S.zoom), u), u), u, roofLabelBoxes(b.site, u))} u={u} className="dz-overall-dims" />}
        </PlanOverlay>
        {b.site && <RoofGuide site={b.site} transform={s.transform} />}
        {/* what an apartment's star means, where the pointer rests on it */}
        <StarHint host={host} transform={s.transform} layouts={herLayouts ?? null} offset={offset} off={hidden || planOff || !!s.draft || !!(sel && sel.rolling)} />
        {!planOff && plain && !readOnly && <SelectionBar s={s} transform={s.transform} onFind={v3.search} onGrid={v3.grid} />}
        {!outer && <SiteLayer v={v3} s={s} onPicked={say} />}

        {!planOff && <div className="sd-meta">
          <span className="e">{opt ? tc.optionsOf(shown ? String(shown.version) : null) : s.locked && !shown?.edit ? tc.buildingFixed(ver) : shown?.edit === "new" && !readOnly ? tc.buildingNewVersion(ver) : ver}</span>
          <span className={`t${s.solving || (opt && meta) ? " sn-rs-tag" : ""}`}>
            {trial
              ? trialTag(trial, one)
              : s.solving
              ? tc.generatingFloors
              : opt && meta
              ? meta
              : opt
              ? tc.optionTag(opt.key, !(s.ranking === "none" || s.ranking === "failed"), s.optionIndex + 1, s.options.length, s.ranking === "scoring")
              : inUse && chosenId
                ? tc.inUseTag(chosenId)
                : s.locked && !shown?.edit
                  ? tc.generateForOthers
                  : s.prepared.contours.length
                    ? tc.drawThenGenerate
                    : tc.drawOutlineFirst}
          </span>
        </div>}
        {/* D3 round 3: the map's attribution one small line under the foot's row (north, the scale and the zoom at
            the right), the chat bar over it */}
        {!planOff && b.site && <div className="sn-credit"><GroundCredit site={b.site} /></div>}
        {!planOff && !hidden && (
          <CanvasFoot
            pxPerM={pxPerM(s.transform, box.w)}
            level={tc.levelName(detailOf(cellPx(s.transform.metresAcross, box.w), null, S.zoom))}
            onOut={() => { s.touch(); s.setTransform(zoomAt(s.transform, box, { x: box.w / 2, y: box.h / 2 }, 1 / ZOOM_STEP)); }}
            onIn={() => { s.touch(); s.setTransform(zoomAt(s.transform, box, { x: box.w / 2, y: box.h / 2 }, ZOOM_STEP)); }}
            onFit={s.fitView}
            north={b.site?.northDeg}
            foot="strip"
          />
        )}

        {/* the plan's tools belong to the plan: not over the city while the page shows 3D (H294, finding D) */}
        {!planOff && (
        <div className="sd-toolbar" role="toolbar" aria-label={tc.toolsAria}>
          {!ro && (
            <>
              {/* H308 (IN82 part 2): no modes; one "+ Add", Rect and Lines only while an outline is drawn */}
              <AddMenu s={s} />
              {s.tool === "contour" && (
                <div className="st-seg">
                  <button className={s.drawMode === "rectangle" ? "active" : ""} onClick={() => s.setDrawMode("rectangle")} title={tc.rectTitle}>{tc.rect}</button>
                  <button className={s.drawMode === "lines" ? "active" : ""} onClick={() => s.setDrawMode("lines")} title={tc.linesTitle}>{tc.lines}</button>
                </div>
              )}
              <span className="sd-csep" />
              <label className="sd-switch st-toggle" title={tc.snapTitle}><input type="checkbox" checked={s.snapMode} onChange={() => s.setSnapMode((v) => !v)} /><span className="track" /> {tc.snap}</label>
              <label className="sd-switch st-toggle" title={tc.orthoTitle}><input type="checkbox" checked={s.orthoMode} onChange={() => s.setOrthoMode((v) => !v)} /><span className="track" /> {tc.ortho}</label>
              <span className="sd-csep" />
            </>
          )}
          <FullScreenButton />
          <span className="sd-csep" />
          {!outer && <div className="st-seg" aria-label={tc.view2d3d}>
            <button className={v3.want === "2d" ? "active" : ""} onClick={() => (b.site ? v3.focus() : v3.show("2d"))} title={tc.view2dTitle}>2D</button>
            <button className={v3.want === "3d" ? "active" : ""} onClick={() => v3.show("3d")} title={tc.view3dTitle}>3D</button>
          </div>}
        </div>
        )}

      </div>
    </section>
  );
}

/** Whether the point lies inside the ring (even-odd). */
function inside(ring: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// kept mounted under the design canvas in Apartments and Walls (R25, H294; studio/still.ts `planLayers`), and not drawn
// again while it stays hidden; shown again, it draws once with the props of the moment
export const BuildingCanvas = memo(BuildingCanvasDrawn, (a, b) => !!a.hidden && !!b.hidden);
