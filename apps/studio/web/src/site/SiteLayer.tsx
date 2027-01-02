// The 3D view inside the plan's area (H286; DESIGN.md 5.1, 5.2): the one 2D/3D switch's state, and the 3D scene, whose
// code and packages are loaded only on the first switch to 3D (React.lazy; tests/bundle3d.test.ts) and which then stays
// mounted. A pick in 3D writes the site into the building inputs (src/site/apply.ts) and turns the view to the plan.
// The view rule of R25 holds: changing steps does not move the camera (the state lives here and in SiteScene's memory).
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { Building } from "../ui/useBuilding";
import type { BuildingInputs } from "../building/model";
import type { ViewerTransform } from "../building/herCanvas";
import { pickedWords, viewOfSite, withSite } from "./apply";
import type { P2, SiteRef } from "./plan";
import type { SiteMode } from "./SiteScene";
import { storeysStep } from "../studio/buildingLayers";
import { siteById, siteOfCity } from "./sites";
import type { CityId } from "./sites";
import { defaultCity, homeIn, useCities } from "./mapData";
import { postHome } from "./searchBus";
import { useStoreys } from "./storeysData";
import type { Step } from "../studio/steps";
import { textsIn, useLang } from "@spatialtimber/ui/lang";
import { SITE } from "../texts/site";
import "../styles/site.css";

const load3d = () => import("./SiteScene");
const SiteScene = lazy(load3d);

/** H370: the 3D view's code, the site model and the index of the streamed city fetched while the page is idle after a
 *  project opened, so "Pick another building" (or the 3D switch) does not wait for them: on a busy start the page's other
 *  calls fill the browser's six connections to the server, and the 3D view's files waited behind them (a blank view for
 *  up to a minute on v48). Once per page and site. */
const prefetched = new Set<string>();
export function prefetch3d(siteId?: string | null): void {
  const site = siteById(siteId);
  if (prefetched.has(site.id) || typeof window === "undefined") return;
  prefetched.add(site.id);
  void load3d().then((m) => m.preload3d(site), () => { prefetched.delete(site.id); });
}
/** `prefetch3d` once the page has been idle for a moment after `ready` turned true. */
export function usePrefetch3d(ready: boolean, siteId?: string | null): void {
  useEffect(() => {
    if (!ready || prefetched.has(siteById(siteId).id)) return;
    const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (n: number) => void };
    let idle = 0;
    const t = window.setTimeout(() => {
      if (w.requestIdleCallback) idle = w.requestIdleCallback(() => prefetch3d(siteId), { timeout: 3000 });
      else prefetch3d(siteId);
    }, 1200);
    return () => { window.clearTimeout(t); if (idle && w.cancelIdleCallback) w.cancelIdleCallback(idle); };
  }, [ready, siteId]);
}

export type View3d = "2d" | "3d";

/** The switch: the view asked for, the view shown (after a turn), whether the 3D scene was ever opened. `key` names
 *  the project and version: a new one starts in 3D when `start3d` (nothing drawn yet), else in 2D. */
export function useSiteView(key: string, start3d: boolean) {
  const [want, setWant] = useState<View3d>(start3d ? "3d" : "2d");
  const [shown, setShown] = useState<View3d>(start3d ? "3d" : "2d");
  const [mounted, setMounted] = useState(start3d);
  // IN81 (H290): SEARCH, the whole city and the address search; FOCUSED, the building in use (the plan, or 3D with
  // the city faded). A new project without a building starts in search, every other one in focus.
  const [mode, setMode] = useState<SiteMode>(start3d ? "search" : "focus");
  // the tool list's Grid: a counter the scene watches
  const [gridAsk, setGridAsk] = useState(0);
  // the city looked at in 3D instead of the building's own (the tab's choice, or an address of another city), while
  // another building is looked for; null: the city of the building in use, which stays in use until another is picked
  const [city, setCity] = useState<CityId | null>(null);
  useEffect(() => {
    setWant(start3d ? "3d" : "2d");
    setMode(start3d ? "search" : "focus");
    setCity(null);
    if (start3d) setMounted(true);
    // only when the project or version changes
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (v: View3d) => {
    if (v === "3d") setMounted(true);
    setWant(v);
  };
  /** "Find another building": the city in 3D with the search */
  const search = () => { setMode("search"); show("3d"); };
  /** back to the building in use: the plan (after a pick, or "Back to it") */
  const focus = () => { setCity(null); setMode("focus"); show("2d"); };
  /** the grid placed on the roof again, in 3D */
  const grid = () => { setCity(null); setMode("focus"); show("3d"); setGridAsk((n) => n + 1); };
  /** another city in 3D, in search; `home`: no building is picked there, so its view opens at the city's home. Null: the
   *  building's own city again. */
  const lookAt = (c: CityId | null, home = false) => {
    setCity(c);
    if (c === null) return;
    if (home) postHome(c);
    search();
  };
  return { want, shown, setShown, mounted, show, mode, search, focus, grid, gridAsk, city, lookAt };
}
export type SiteView = ReturnType<typeof useSiteView>;

/** The entry of the 3D view for any host (H286): the building inputs and her canvas's view in, the view asked for
 *  (`want`), and a pick out as the new building inputs with the plan's view to show them (`onChange`); `onShown` says
 *  when a turn has arrived. Place it over the plan, in the same box as her canvas (it fills its positioned parent);
 *  render it only from the first time 3D is asked for, then keep it mounted (its code is loaded on demand). */
export type Site3DProps = {
  building: BuildingInputs;
  view: ViewerTransform;
  want: View3d;
  locked: boolean;
  onChange: (building: BuildingInputs, view: ViewerTransform, words: string) => void;
  onShown?: (v: View3d) => void;
  /** H290, IN81: search or focus (useSiteView's `mode`), the Grid item's counter, "Find another building" and "Back
   *  to it" */
  mode?: SiteMode;
  gridAsk?: number;
  onFind?: () => void;
  onKeep?: () => void;
  /** H298 (IN16): the step shown; Floor, Apartments and Walls show the designed storeys (published by the design
   *  canvas, src/site/storeysData.ts) on the roof; `onLand` takes the 2D view the way back lands on */
  step?: Step;
  onLand?: (view: ViewerTransform) => void;
  /** R46 (H302): the site the 3D view stands in when the building shown has none of its own (a design made on a version
   *  of the building from before its site was picked): the project's, so the city shows around it as in Floor */
  citySite?: SiteRef | null;
  /** H328 package G: the design on the building in use; after another building replaces it, the message line says that it stays in Variants (H370) */
  design?: string | null;
  /** Design Brief > Building is being set up (outline, cores or supports open): the building in use stays in the clay
   *  pick, also where an extension stands */
  editing?: boolean;
  /** the city looked at instead of the building's own (useSiteView `city`) */
  city?: CityId | null;
};

export function Site3D({ building, view, want, locked, onChange, onShown, mode, gridAsk = 0, onFind, onKeep, step, onLand, citySite = null, design = null, editing = false, city = null }: Site3DProps) {
  useLang();      // drawn again when the language changes
  const site = building.site ?? citySite ?? null;
  // the scene of one city: another city is another scene (`key`), so nothing of the one before stays in it. A building in
  // use in another city is not in this scene; it stays the building in use until another is picked.
  const cities = useCities();
  const def = city ? siteOfCity(city) : site ? siteById(site.id) : siteOfCity(defaultCity(cities));
  const here = site && siteById(site.id).city.id === def.city.id ? site : null;
  const stood = useRef(false);
  useEffect(() => { stood.current = true; }, []);
  const shapes = building.shapes;
  const contours = useMemo(() => shapes.filter((k) => k.kind === "contour").map((c) => c.points.map((p) => [p.x, p.y] as P2)), [shapes]);
  const published = useStoreys(want === "3d");
  // IN100: no storeys while another building is searched for, so a click picks it (studio/buildingLayers.ts storeysStep)
  const storeyStep = storeysStep(step, mode ?? (site ? "focus" : "search"));
  const storeys = storeyStep ? published : null;
  // H370: one click on "Use this building" switches the building; the message line says what was placed and that one
  // Ctrl+Z brings the building before back with what was set on it (H318: the cores placed again say where)
  const onPick = (r: SiteRef) => {
    const a = withSite(building, r);
    onChange(a.building, viewOfSite(a.building), pickedWords(building, a, r, design));
  };
  return (
    <Suspense fallback={<div className="ss-layer loading"><div className="ss-hint">{textsIn(SITE).loading3d}</div></div>}>
      <SiteScene
        key={def.id} site={def} picked={here} home={homeIn(cities, def.city.id)} resume={stood.current} contours={contours} locked={locked} want={want} view={view} onPick={onPick} onShown={onShown ?? (() => undefined)}
        mode={mode ?? (site ? "focus" : "search")} gridAsk={gridAsk} onFind={onFind ?? (() => undefined)} onKeep={onKeep ?? (() => undefined)}
        storeys={storeys} step={storeyStep} storeyH={building.storeyHeight ?? 2.8} onLand={onLand} editing={editing}
      />
    </Suspense>
  );
}

/** The 3D view in her plan's area (ui/BuildingCanvas.tsx): a pick goes into the drawing and the view turns to the plan. */
/** `onFind`: "Find another building" on the canvas (the city in 3D in search mode; the page also opens the Building tab
 *  of the brief, where the one address search stands, IN118, H355); without it the view only turns to search. */
export function SiteLayer({ v, s, onPicked, step, citySite = null, design = null, onFind, editing = false }: { v: SiteView; s: Building; onPicked?: (words: string) => void; step?: Step; citySite?: SiteRef | null; design?: string | null; onFind?: () => void; editing?: boolean }) {
  if (!v.mounted) return null;
  return (
    <Site3D
      building={s.building}
      view={s.transform}
      want={v.want}
      locked={s.locked}
      onShown={v.setShown}
      mode={v.mode}
      gridAsk={v.gridAsk}
      onFind={onFind ?? v.search}
      onKeep={v.focus}
      step={step}
      citySite={citySite}
      design={design}
      editing={editing}
      city={v.city}
      onLand={s.setTransform}
      onChange={(next, view, words) => {
        s.setBuilding(() => next, () => {
          s.setTransform(view);
          v.focus();
          onPicked?.(words);
        });
      }}
    />
  );
}
