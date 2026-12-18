// The try-out page of the plan editor (EDITOR.md section 6, package P3): a thin shell around the editor layer
// (ui/editor/EditorLayer.tsx), built from the app's own parts, for the architect to try the feel on a copy of their project before
// it replaces the paint editing in the app. The project from `?folder=` (none: the list of projects to open), its
// current subdivision drawn on the Apartment Mix's canvas with the accepted designs as the app draws them, a minimal selection (a
// click selects an apartment, Shift adds), and the editor layer, which gets every pointer and key event first, as the
// app's Select tool will hand them to it (P6: `inSelect`, `select`, `zoomTo`, given here as the shell's own). A saved
// variant is previewed on its apartment with Accept beside it (`accept`). Pan with the right or middle button and zoom
// with the wheel are hers; two fingers pan and zoom through the editor. From the rooms' level on the walls are drawn as
// in the app (W1, WALLS.md 5; studio/walls.ts): each floor's timber panels as one solid shape, the facade's layers
// outside, no line inside it (AP51); the floors handed down to the editor through WallsContext.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { textsIn, useTexts } from "@spatialtimber/ui/lang";
import { api, call } from "../api";
import { boundingBox, floorStackOffset, polygonCentroid } from "../building/her";
import type { Point2D } from "../building/her";
import { Canvas } from "../building/herCanvas";
import type { ViewerTransform } from "../building/herCanvas";
import type { BuildingInputs } from "../building/model";
import { exportDocOf, floorLayoutsOf } from "../building/subdivision";
import { isPlaced, ringsPath } from "../design/model";
import type { Placed, XY } from "../design/model";
import { LABEL, aptIdAt, cellPx, detailOf, drawnEntrance, furnitureOf, furniturePath } from "../studio/canvasDraw";
import type { Detail } from "../studio/canvasDraw";
import { hitAt } from "../studio/anchor";
import type { CanvasModel } from "../studio/anchor";
import { drawingOf } from "../studio/apartment";
import { pick } from "../studio/context";
import type { AptDesigns, ProjectListItem, SelectionItem, SubdivisionDoc } from "../studio/contract";
import { normDesigns } from "../studio/normalize";
import { parseProjectAnswer, versionOf } from "../studio/project";
import type { OpenedProject } from "../studio/project";
import { linkFolder, setProjectsRoot, shownFolder } from "../studio/folderShown";
import { fitBox } from "../studio/editor/gestures";
import { editorLayer, useEditorApartment } from "../ui/editor/EditorLayer";
import type { EditorView, SaveAnswer, WallsSaveAnswer } from "../ui/editor/EditorLayer";
import { PlanBody, PlanDoors, PlanLabels, WallsContext, WallsSvg } from "../ui/editor/PlanSvg";
import type { WallsCtx } from "../ui/editor/PlanSvg";
import { floorShapes, panelOf } from "../studio/walls";
import type { FloorInput, FloorUnit, WallsLook } from "../studio/walls";
import type { DoorMark } from "../studio/canvasDraw";
import { fitTransform, viewBoxOf } from "../ui/fit";
import { FloorTags } from "../ui/FloorTags";
import { layoutsColoured } from "../studio/settings";
import { SettingsContext, useSettings, useSettingsLoad } from "../ui/useSettings";
import { EDITOR } from "../texts/editor";
import { saidError, useSaid } from "../texts/server";

const xyRings = (rings: Point2D[][]): XY[][] => rings.map((r) => r.map((q) => [q.x, q.y] as XY));
/** A failed call in words: the server's refusal in the language shown where it has a code, else the error's message. */
const errText = (e: unknown) => saidError(e);

/** The project folder in the address (`?folder=`), or null. */
export function folderOfUrl(search: string): string | null {
  const f = new URLSearchParams(search).get("folder");
  return f && f.trim() ? f.trim() : null;
}

export function Shell() {
  const folder = folderOfUrl(window.location.search);
  // the settings of the studio (H087): no chat polls here, so the route is asked every 4 s
  const { settings } = useSettingsLoad();
  useSaid();   // the server's sentences in German are read once German is shown (texts/server.ts)
  return <SettingsContext.Provider value={settings}>{folder ? <Project folder={folder} /> : <Projects />}</SettingsContext.Provider>;
}

function Projects() {
  const t = useTexts(EDITOR);
  const [list, setList] = useState<ProjectListItem[] | null>(null);
  const [root, setRoot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.projects().then((r) => { setRoot(r.root ?? null); setProjectsRoot(r.root ?? null); setList(r.projects ?? []); }, (e) => setError(errText(e)));
  }, []);
  return (
    <main className="ex-page ex-pick">
      <h1>{t.tryOut}</h1>
      <p>{t.tryOutIntro}</p>
      {error && <p className="ex-err">{error}</p>}
      {list === null && !error && <p>{t.readingProjects}</p>}
      {list && !list.length && <p>{t.noProjectYet}</p>}
      {list && list.length > 0 && (
        <ul>
          {list.map((p) => (
            <li key={p.folder}>
              <a href={`?folder=${encodeURIComponent(linkFolder(p.folder, root))}`}>{p.name}</a> <span className="num">{shownFolder(p.folder, root)}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

type Loaded = { opened: OpenedProject; sid: string; sub: SubdivisionDoc; building: BuildingInputs };

/** After a walls save: what the page says when `S<n+1>` opens, and the jobs of the designs carried there (measured on
 *  the worker, then accepted by the server). */
type After = { note: string; jobs: string[] };

function Project({ folder }: { folder: string }) {
  const t = useTexts(EDITOR);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [after, setAfter] = useState<After | null>(null);
  const open = useCallback(async () => {
    try {
      const o = parseProjectAnswer(await api.projectOpen(folder));
      const sid = o.current;
      if (!sid || !o.subdivision) throw new Error(textsIn(EDITOR).noSubdivisionChosen);
      const ref = o.subdivisions.find((x) => x.id === sid);
      const building = o.buildings.find((v) => v.id === versionOf(ref))?.building ?? null;
      if (!building) throw new Error(textsIn(EDITOR).noBuildingInputs);
      setLoaded({ opened: o, sid, sub: o.subdivision, building });
    } catch (e) {
      setError(errText(e));
    }
  }, [folder]);
  useEffect(() => {
    void open();
  }, [open]);
  if (error) return <main className="ex-page ex-pick"><h1>{t.tryOut}</h1><p className="ex-err">{error}</p><p><a href="?">{t.otherProjects}</a></p></main>;
  if (!loaded) return <main className="ex-page ex-pick"><p>{t.openingFolder(shownFolder(folder, null))}</p></main>;
  // a walls save made S<n+1> current: the project is opened again and the new subdivision shown (EDITOR.md 3.7)
  const onWallsSaved = (r: WallsSaveAnswer, words: string) => {
    setAfter({ note: words, jobs: (r.carried ?? []).map((c) => c.job) });
    void open();
  };
  return <Stage key={loaded.sid} loaded={loaded} after={after} onWallsSaved={onWallsSaved} />;
}

type Saved = { apt: string; r: SaveAnswer; state: string };

function Stage({ loaded, after, onWallsSaved }: { loaded: Loaded; after: After | null; onWallsSaved: (r: WallsSaveAnswer, words: string) => void }) {
  const { opened, sid, sub, building } = loaded;
  const folder = opened.folder;
  // the settings of the studio (H087): the zoom levels, the doors' drawn widths, the type colours
  const S = useSettings();
  const t = useTexts(EDITOR);
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 700 });
  const [transform, setTransform] = useState<ViewerTransform>(() => fitTransform(building.shapes, building.program.floors));
  const [designs, setDesigns] = useState<Record<string, AptDesigns>>({});
  /** the designs have been read once (until then the page says it is loading them, not that there are none) */
  const [designsRead, setDesignsRead] = useState(false);
  const [selection, setSelection] = useState<SelectionItem[]>([]);
  const [drafts, setDrafts] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Saved | null>(null);
  const [note, setNote] = useState<string | null>(after?.note ?? null);
  const [cursor, setCursor] = useState("");
  const inside = useEditorApartment();
  const ownClick = useRef(false);

  const loadDesigns = useCallback(async () => {
    try {
      setDesigns(normDesigns(await api.designs(folder, sid)));
    } catch (e) {
      setNote(errText(e));
    } finally {
      setDesignsRead(true);
    }
  }, [folder, sid]);
  useEffect(() => {
    void loadDesigns();
  }, [loadDesigns]);
  // the designs carried by a walls save: read again once their jobs are measured (the server accepts them then)
  useEffect(() => {
    const jobs = after?.jobs ?? [];
    if (!jobs.length) return;
    let gone = false;
    (async () => {
      for (let i = 0; i < 240 && !gone; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        const j = await call<{ jobs: { id: string; state: string }[] }>("jobs", { folder }).catch(() => null);
        const states = jobs.map((id) => j?.jobs.find((x) => x.id === id)?.state);
        if (states.every((x) => x === "done" || x === "failed")) {
          if (gone) return;
          await loadDesigns();
          const failed = jobs.filter((_, k) => states[k] === "failed").length;
          const tx = textsIn(EDITOR);
          // the mark is the walls save's own (studio/editor/check.ts `savedWords`); taken off in either language
          setNote(`${(after?.note ?? "").replace(textsIn(EDITOR, "en").beingMeasuredMark, "").replace(tx.beingMeasuredMark, "")}${failed ? tx.notMeasuredJobs(failed) : tx.measuredAccepted}`);
          return;
        }
      }
    })();
    return () => {
      gone = true;
    };
  }, [after, folder, loadDesigns]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 1000, h: el.clientHeight || 700 }));
    ro.observe(el);
    const sz = { w: el.clientWidth || 1000, h: el.clientHeight || 700 };
    setSize(sz);
    // the whole stack of floors in view at the start
    const pts = building.shapes.flatMap((x) => x.points);
    if (pts.length) {
      const bb = boundingBox(pts);
      const stack = floorStackOffset(pts) * (building.program.floors - 1);
      setTransform(fitBox({ minX: bb.minX, minY: bb.minY, maxX: bb.maxX, maxY: bb.maxY + stack }, sz, 0.04));
    }
    return () => ro.disconnect();
  }, [building]);

  const designsKey = useMemo(() => JSON.stringify(Object.entries(designs).map(([k, d]) => [k, d.accepted, d.fits !== false]).sort()), [designs]);
  // every unit in its type's colour of the settings, her entrance at the entrance's drawn width
  const layouts = useMemo(
    () => layoutsColoured(floorLayoutsOf(sub, building.types), S).map((fl) => ({ ...fl, units: fl.units.map((x) => (x.entrance ? { ...x, entrance: drawnEntrance(x.entrance, S.doors) } : x)) })),
    [sub, building.types, S],
  );
  const offset = useMemo(() => floorStackOffset(building.shapes.flatMap((x) => x.points)), [building.shapes]);
  const box = useMemo(() => {
    const pts = building.shapes.filter((s) => s.kind === "contour").flatMap((s) => s.points);
    return pts.length ? boundingBox(pts) : null;
  }, [building.shapes]);

  // what each apartment shows: a saved variant previewed, else its accepted design (faded when it no longer fits)
  const shown = useMemo(() => {
    const out: Record<string, { design: string | null; drawing: Placed | null; fits: boolean; preview: boolean }> = {};
    for (const a of sub.apartments) {
      const d = designs[a.id];
      if (saved && saved.apt === a.id && saved.state === "done") {
        const dr = drawingOf(d, saved.r.design);
        if (dr) {
          out[a.id] = { design: saved.r.design, drawing: dr, fits: true, preview: true };
          continue;
        }
      }
      if (d?.accepted) out[a.id] = { design: d.accepted, drawing: isPlaced(d.drawing) ? d.drawing : null, fits: d.fits !== false, preview: false };
    }
    return out;
  }, [designs, saved, sub.apartments]);

  const model: CanvasModel = useMemo(
    () => ({ layouts, offset, apartments: sub.apartments, shown: Object.fromEntries(Object.entries(shown).map(([k, v]) => [k, { design: v.design, drawing: v.drawing }])), box }),
    [box, layouts, offset, shown, sub.apartments],
  );
  const placed = useMemo(() => {
    const out: Record<string, { rings: XY[][]; dy: number; c: XY; top: XY }> = {};
    layouts.forEach((fl, fi) => {
      const dy = offset * fi;
      for (const u of fl.units) {
        const a = sub.apartments.find((x) => x.floor === fl.floor && x.unitId === u.id);
        if (!a || !u.rings[0]) continue;
        const bb = boundingBox(u.rings[0]);
        const c = polygonCentroid(u.rings[0]);
        out[a.id] = { rings: xyRings(u.rings), dy, c: [c.x, c.y + dy], top: [bb.maxX, bb.minY + dy] };
      }
    });
    return out;
  }, [layouts, offset, sub.apartments]);

  const vb = viewBoxOf(transform, size.w, size.h);
  const u = (px: number) => (px * transform.metresAcross) / size.w;
  const toScreen = (p: Point2D) => ({ x: ((p.x - vb[0]) / vb[2]) * size.w, y: ((p.y - vb[1]) / vb[3]) * size.h });
  const detailRef = useRef<Detail | null>(null);
  const detail = detailOf(cellPx(transform.metresAcross, size.w), detailRef.current, S.zoom);
  detailRef.current = detail;

  function worldOf(e: { clientX: number; clientY: number }): Point2D | null {
    const svg = wrap.current?.querySelector("svg.viewer-grid") as SVGSVGElement | null;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const w = pt.matrixTransform(m.inverse());
    return { x: w.x, y: w.y };
  }

  // a saved variant: listed once its job is done (at once when the worker had measured this very plan), then previewed
  const onSaved = useCallback(
    async (apt: string, r: SaveAnswer) => {
      setSaved({ apt, r, state: r.state });
      setNote(textsIn(EDITOR).savedNote(r.variant, r.summary));
      let state = r.state;
      for (let i = 0; i < 240 && state !== "done" && state !== "failed"; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        const j = await call<{ jobs: { id: string; state: string }[] }>("jobs", { folder }).catch(() => null);
        state = j?.jobs.find((x) => x.id === r.job)?.state ?? state;
      }
      await loadDesigns();
      setSaved({ apt, r, state });
      if (state === "failed") setNote(textsIn(EDITOR).notMeasured(r.variant));
    },
    [folder, loadDesigns],
  );

  const accept = async () => {
    if (!saved) return;
    try {
      await api.accept(folder, [saved.r.design]);
      setNote(textsIn(EDITOR).acceptedFor(saved.r.variant, saved.apt));
      setSaved(null);
      await loadDesigns();
    } catch (e) {
      setNote(errText(e));
    }
  };

  const view: EditorView = {
    model,
    settings: S,
    subdivision: sid,
    selection,
    tool: "select",
    size,
    worldOf,
    toScreen,
    u,
    folder,
    select: (items) => setSelection(items),
    zoomTo: (b) => setTransform(fitBox(b, size)),
    transform,
    setTransform: (t) => setTransform(t),
    sourceOf: (apt) => {
      const x = shown[apt];
      return { design: x?.design ?? null, drawing: x?.drawing ?? null, fits: x ? x.fits : true };
    },
    setCursor,
    onDraft: (apt, kept) =>
      setDrafts((d) => {
        const n = new Set(d);
        if (kept) n.add(apt);
        else n.delete(apt);
        return n;
      }),
    onSaved: (apt, r) => void onSaved(apt, r),
    acceptedOf: (apt) => ({ design: designs[apt]?.accepted ?? null, fits: designs[apt]?.fits !== false }),
    designsKey,
    designsRead,
    exportDoc: () => exportDocOf(building, sub),
    onWallsSaved,
  };
  const live = useRef(view);
  live.current = view;

  const ignored = (e: { target: EventTarget | null }) => !!(e.target as HTMLElement | null)?.closest?.(".sn-hit-ignore");
  const pointer = (name: "onPointerDown" | "onPointerMove" | "onPointerUp") => (e: ReactPointerEvent) => {
    if (ignored(e)) return;
    const used = editorLayer[name]!(e, view);
    if (used) {
      e.stopPropagation();
      if (name === "onPointerDown") ownClick.current = true;
    } else if (name === "onPointerDown") ownClick.current = false;
  };

  function onClickCapture(e: ReactMouseEvent) {
    if (ownClick.current) {
      ownClick.current = false;
      return;
    }
    if (ignored(e)) return;
    const w = worldOf(e);
    if (!w) return;
    const hit = hitAt(w, model);
    if (inside) {
      if (hit?.apartment === inside) return;
      editorLayer.onClickOutside(view);   // a click on another apartment leaves and selects it; elsewhere it leaves too
      setSelection(hit ? [{ apartment: hit.apartment, room: null, design: hit.design }] : []);
      return;
    }
    setSelection(pick(selection, hit ? { apartment: hit.apartment, room: null, design: hit.design } : null, e.shiftKey));
  }

  function onDoubleClick(e: ReactMouseEvent) {
    if (ignored(e)) return;
    editorLayer.onDoubleClick(e, view);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (t?.closest?.(".ex-list") && e.key !== "Escape") return;
      if (editorLayer.onKey!(e, live.current)) return;
      if (e.key === "Escape") setSelection([]);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hidden = editorLayer.hidden!(view);
  const hiddenKey = [...hidden].sort().join(",");
  // the walls from the rooms' level on, as the app draws them (W1): the fitting designs in the floor's solid shape, a
  // design that no longer fits with its own thin walls; an apartment the editor draws is left to it
  const contourRings = useMemo(() => building.shapes.filter((s) => s.kind === "contour").map((s) => s.points.map((q) => [q.x, q.y] as XY)), [building.shapes]);
  // the stair cores the corridors open onto without a wall (IN113, H344)
  const coreRings = useMemo(() => building.shapes.filter((s) => s.kind === "core").map((s) => s.points.map((q) => [q.x, q.y] as XY)), [building.shapes]);
  const look: WallsLook = useMemo(
    () => ({ panel: panelOf(Object.values(shown).map((x) => x.drawing)), insulation: S.walls.insulation, cladding: S.walls.cladding }),
    [shown, S.walls.insulation, S.walls.cladding],
  );
  const wallFloors = useMemo(() => {
    const hid = new Set(hiddenKey ? hiddenKey.split(",") : []);
    return layouts.map((fl, fi) => {
      const units: FloorUnit[] = [];
      for (const x of fl.units) {
        const a = sub.apartments.find((q) => q.floor === fl.floor && q.unitId === x.id);
        if (!a) continue;
        const sh = shown[a.id];
        const e = x.entrance;
        units.push({ apt: a.id, rings: xyRings(x.rings), hidden: hid.has(a.id), plan: sh?.drawing && sh.fits ? sh.drawing : null, entrance: e ? { a: [e.a.x, e.a.y], b: [e.b.x, e.b.y] } : null });
      }
      const input: FloorInput = { contours: contourRings, units, corridors: (fl.corridors ?? []).map((r) => r.map((q) => [q.x, q.y] as XY)), cores: coreRings };
      return { dy: offset * fi, input };
    });
  }, [contourRings, coreRings, hiddenKey, layouts, offset, shown, sub.apartments]);
  const roomsShown = detail > 0;
  const walls = useMemo(() => (roomsShown ? wallFloors.map((f) => ({ dy: f.dy, ...floorShapes(f.input, look, S.doors) })) : []), [roomsShown, wallFloors, look, S.doors]);
  const wallDoors = useMemo(() => Object.assign({}, ...walls.map((f) => f.doors)) as Record<string, DoorMark[]>, [walls]);
  const wallsCtx: WallsCtx = useMemo(() => ({ floors: wallFloors, look, widths: S.doors }), [wallFloors, look, S.doors]);
  const drawing = editorLayer.render!(view);
  const selApts = selection.filter((x) => !x.room).map((x) => x.apartment);
  const perPx = transform.metresAcross / size.w;
  const ids = useMemo(() => {
    const uu = (px: number) => px * perPx;
    const out: Record<string, XY | null> = {};
    for (const a of sub.apartments) {
      const p = placed[a.id];
      const drawn = !!shown[a.id]?.drawing;
      if (!p || (drawn && detail > 0)) continue;
      out[a.id] = aptIdAt(a.id, p.rings.map((r) => r.map((q) => [q[0], q[1] + p.dy] as XY)), p.c, uu, !drawn);
    }
    return out;
  }, [detail, perPx, placed, shown, sub.apartments]);

  return (
    <main className="ex-page">
      <header className="ex-top">
        <b>{t.tryOut}</b>
        <span>{opened.project.name}</span>
        <span className="num">{sid}</span>
        <span className="ex-top-hint">{inside ? t.insideHint(inside) : t.outsideHint}</span>
        <span className="ex-sp" />
        {note && <span className="ex-note">{note}</span>}
        <a href={`/`} title={t.studioLinkTitle}>{t.studioLink}</a>
      </header>
      <div
        className="sd-viewer viewer-surface sn-canvas t-select ex-canvas"
        ref={wrap}
        style={cursor ? { cursor } : undefined}
        onClickCapture={onClickCapture}
        onDoubleClick={onDoubleClick}
        onPointerDownCapture={pointer("onPointerDown")}
        onPointerMoveCapture={pointer("onPointerMove")}
        onPointerUpCapture={pointer("onPointerUp")}
        onPointerCancelCapture={pointer("onPointerUp")}
      >
        <Canvas
          shapes={building.shapes}
          floors={building.program.floors}
          floorLayouts={layouts}
          draft={null}
          tool="select"
          drawMode="rectangle"
          orthoMode
          snapMode
          selectedId={null}
          transform={transform}
          onTransform={setTransform}
          onDraftPoint={() => undefined}
          onDraftCursor={() => undefined}
          onCloseDraft={() => undefined}
          onSelect={() => undefined}
          onUpdateShape={() => undefined}
          corridorWidth={building.program.corridorWidth}
          supportPoints={building.supportPoints}
          selectedSupportId={null}
          overSpacedIds={new Set()}
          supportCoverage={null}
          onSelectSupport={() => undefined}
          onMoveSupport={() => undefined}
          onAddSupport={() => undefined}
          onDeleteSupport={() => undefined}
        />
        <FloorTags transform={transform} shapes={building.shapes} floors={building.program.floors} layouts={layouts} />
        <svg className="sd-overlay" viewBox={vb.join(" ")} aria-hidden="true">
          <WallsContext.Provider value={wallsCtx}>
          {Object.entries(shown).map(([apt, x]) => {
            const p = placed[apt];
            if (!p || !x.drawing || hidden.has(apt)) return null;
            return (
              <g key={`${apt}:${x.design}`} className={`${!x.fits ? "faded" : ""}${x.preview ? " preview" : ""}`}>
                <path d={ringsPath(p.rings, p.dy)} className="dz-ground" fillRule="evenodd" />
                <PlanBody d={x.drawing} dy={p.dy} u={u} detail={detail} furniture={detail > 1 ? furniturePath(furnitureOf(x.drawing), p.dy) : null} className={!x.fits ? "faded" : ""} walls={x.fits ? "none" : "thin"} />
              </g>
            );
          })}
          {detail > 0 ? (
            <g className="dz-lod">
              {walls.map((f) => (
                <WallsSvg key={`w${f.dy}`} s={f.shapes} dy={f.dy} u={u} detail={detail} />
              ))}
            </g>
          ) : (
            <path
              d={sub.apartments.filter((a) => placed[a.id] && !hidden.has(a.id)).map((a) => ringsPath(placed[a.id].rings, placed[a.id].dy)).join(" ")}
              className="dz-apt"
              strokeWidth={u(2.4)}
              fillRule="evenodd"
            />
          )}
          {Object.entries(shown).map(([apt, x]) => {
            const p = placed[apt];
            if (!p || !x.drawing || hidden.has(apt)) return null;
            return <PlanDoors key={`d${apt}:${x.design}`} d={x.drawing} dy={p.dy} u={u} detail={detail} className={!x.fits ? "faded" : ""} walls={x.fits ? "none" : "thin"} onPanels={x.fits ? wallDoors[apt] ?? null : null} />;
          })}
          {Object.entries(shown)
            .filter(([, x]) => x.preview)
            .map(([apt]) => {
              const p = placed[apt];
              return p ? <path key={`pv${apt}`} d={ringsPath(p.rings, p.dy)} className="sn-preview-ring" strokeWidth={u(2.4)} strokeDasharray={`${u(2.5)} ${u(4)}`} fillRule="evenodd" /> : null;
            })}
          {selApts.map((a) => {
            const p = placed[a];
            return p && !hidden.has(a) ? <path key={`s${a}`} d={ringsPath(p.rings, p.dy)} className={`sd-sel-ring${shown[a]?.drawing ? " has-design" : ""}`} strokeWidth={u(3)} fillRule="evenodd" /> : null;
          })}
          {detail > 0 &&
            Object.entries(shown).map(([apt, x]) => {
              const p = placed[apt];
              if (!p || !x.drawing || hidden.has(apt)) return null;
              return <PlanLabels key={`l${apt}:${x.design}`} d={x.drawing} dy={p.dy} u={u} className={!x.fits ? "faded" : ""} />;
            })}
          <g className="dz-labels">
            {sub.apartments.map((a) => {
              const at = ids[a.id];
              return at && !hidden.has(a.id) ? <text key={`id${a.id}`} x={at[0]} y={at[1]} fontSize={u(LABEL.id)} className="dz-aptid">{a.id}</text> : null;
            })}
          </g>
          {drawing?.svg}
          </WallsContext.Provider>
        </svg>
        <div className="sn-layer">
          {sub.apartments
            .filter((a) => placed[a.id] && !hidden.has(a.id) && (drafts.has(a.id) || (saved?.apt === a.id && saved.state === "done")))
            .map((a) => {
              const at = toScreen({ x: placed[a.id].top[0], y: placed[a.id].top[1] });
              const sv = saved?.apt === a.id && saved.state === "done" ? saved : null;
              return (
                <span key={`t${a.id}`} className="ex-tag sn-hit-ignore" style={{ left: at.x, top: at.y }}>
                  {sv ? (
                    <>
                      <span>{t.previewOf(sv.r.variant)}</span>
                      <button type="button" className="st-btn st-btn--sm st-btn--primary" onClick={() => void accept()} title={t.acceptTitle(sv.r.variant, a.id)}>{t.accept}</button>
                      <button type="button" className="sn-linkbtn" onClick={() => setSaved(null)} title={t.showAcceptedAgain}>{t.closeLink}</button>
                    </>
                  ) : (
                    <span title={t.draftTitle}>{t.draft}</span>
                  )}
                </span>
              );
            })}
          {drawing?.html}
        </div>
        {!inside && !designsRead && <p className="sn-canvas-hint ex-quiet">{t.loadingDesigns}</p>}
        {!inside && designsRead && selection.length === 0 && Object.keys(shown).length === 0 && (
          <p className="sn-canvas-hint">{t.noDesignYet}</p>
        )}
      </div>
    </main>
  );
}
