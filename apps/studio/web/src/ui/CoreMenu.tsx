/** @jsxRuntime automatic */
// IN133 (H366): the menu a click on a core opens on the plan (the Cores layer open, or no layer open, where the click
// opens the Cores layer and this menu): the core's name, its type (her two, studio/coreMenu.ts), its width and depth in
// grid steps within the Cores layer's limits (IN103), Rotate 90° (ui's rule: a core on the outline keeps its face on its facade, a loose one turns
// about its centre, on the grid: coreRotateEdit) and Delete. A change is for that core alone, adjusted by hand
// (IN102), one step of the one undo (`useBuilding.editCore`); one that would leave the outline or overlap another core
// is refused with the reason in the plan's message line (and in the menu). It stands beside the core, not over it where
// there is room, always wholly on the screen (studio/coreMenu.ts `menuPlace`); Esc or a click elsewhere closes it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { CORE_TYPES, GRID_STEP } from "../building/her";
import type { CoreTypeId, Shape } from "../building/her";
import { CORE_SIZE_MAX, CORE_SIZE_MIN } from "../site/chain";
import { coreDims, coreRotateEdit, coreSizeEdit, coreTypeEdit, menuPlace, typeSizeWords, typeTitle } from "../studio/coreMenu";
import type { CoreEdit } from "../studio/coreMenu";
import { dimText } from "../studio/dims";
import type { Building } from "./useBuilding";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CANVAS, coreName } from "../texts/canvas";
import { COMMON } from "../texts/common";

export function CoreMenu({ s, core, svg, dy, onClose, say }: { s: Building; core: Shape; svg: RefObject<SVGSVGElement | null>; dy: number; onClose: () => void; say: (msg: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const tc = useTexts(CANVAS);
  const common = useTexts(COMMON);
  const name = coreName(core.name);
  const [why, setWhy] = useState<string | null>(null);
  const contours = s.building.shapes.filter((x) => x.kind === "contour");
  const dims = coreDims(core, contours);
  const type: CoreTypeId = core.coreType ?? "stair-wrap";
  const locked = s.locked;
  // whether a turn fits, for the entry's tooltip (a click works it out again on the building as it is then)
  const turn = coreRotateEdit(s.building, core.id);
  const close = useRef(onClose);
  close.current = onClose;

  // beside the core on the screen, on every render (a change of the core, a zoom or a pan of the plan)
  useLayoutEffect(() => {
    const el = ref.current, sv = svg.current;
    const m = sv?.getScreenCTM();
    if (!el || !sv || !m) return;
    const p = sv.createSVGPoint();
    const at = core.points.map((q) => {
      p.x = q.x;
      p.y = q.y + dy;
      return p.matrixTransform(m);
    });
    const box = { left: Math.min(...at.map((q) => q.x)), right: Math.max(...at.map((q) => q.x)), top: Math.min(...at.map((q) => q.y)), bottom: Math.max(...at.map((q) => q.y)) };
    const r = el.getBoundingClientRect();
    const pos = menuPlace(box, r.width, r.height, { width: window.innerWidth, height: window.innerHeight });
    el.style.left = `${Math.round(pos.left)}px`;
    el.style.top = `${Math.round(pos.top)}px`;
    el.style.visibility = "visible";
  });

  // a press anywhere else closes it (the press then does what it does: a drag of a core, a click on another one)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close.current();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);

  const apply = (r: CoreEdit, done: string) => {
    if ("refuse" in r) {
      setWhy(r.refuse);
      say(r.refuse);
      return;
    }
    setWhy(null);
    s.editCore(core.id, r);
    say(tc.takesBack(done));
  };
  const setType = (t: CoreTypeId) => {
    if (t === type || locked) return;
    apply(coreTypeEdit(s.building, core.id, t), tc.coreTypeNow(name, t, typeSizeWords(t)));
  };
  const step = (which: "width" | "depth", n: number) => {
    if (locked) return;
    const v = dims[which] + n * GRID_STEP;
    apply(coreSizeEdit(s.building, core.id, which, n), tc.coreSizeNow(name, dimText(v), which === "width"));
  };

  const stepper = (which: "width" | "depth", label: string) => (
    <div className="ly-pr">
      <span className="ly-pl">{label}</span>
      <span className="ly-stepper" role="group" aria-label={tc.coreStepAria(name, which === "width")}>
        <button type="button" onClick={() => step(which, -1)} disabled={locked || dims[which] <= CORE_SIZE_MIN + 1e-6} aria-label={tc.coreStepLess(name, which === "width")}>−</button>
        <span className="v">{dimText(dims[which])} m</span>
        <button type="button" onClick={() => step(which, 1)} disabled={locked || dims[which] >= CORE_SIZE_MAX - 1e-6} aria-label={tc.coreStepMore(name, which === "width")}>+</button>
      </span>
    </div>
  );

  // beside the overlay's <svg> (ui/LayerOverlay.tsx), fixed to the window, so it can stand beyond the plan's edges
  return (
    <div ref={ref} className="ly-menu" role="dialog" aria-label={tc.coreMenuAria(name)} style={{ visibility: "hidden" }} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="ly-menu-h">
        <b>{name}</b>
        <button type="button" className="ly-menu-x" onClick={onClose} aria-label={tc.closeMenu} title={tc.closeEsc}>×</button>
      </div>
      <div className="ly-pr">
        <span className="ly-pl">{tc.type}</span>
        <span className="bf-seg ly-types" role="group" aria-label={tc.coreTypeAria(name)}>
          {CORE_TYPES.map((t) => (
            <button key={t.id} type="button" className={type === t.id ? "on" : ""} aria-pressed={type === t.id} disabled={locked} onClick={() => setType(t.id)} title={typeTitle(t.id)}>
              {tc.coreTypeBare(t.id)}
            </button>
          ))}
        </span>
      </div>
      {stepper("width", tc.width)}
      {stepper("depth", tc.depth)}
      {why && <p className="ly-menu-why" role="status">{why}</p>}
      <div className="ly-menu-f">
        <button
          type="button"
          className="st-btn st-btn--sm st-btn--secondary"
          disabled={locked}
          title={"refuse" in turn ? turn.refuse : tc.coreTurnTitle(name)}
          onClick={() => {
            if (!locked) apply(coreRotateEdit(s.building, core.id), tc.coreTurned(name));
          }}
        >
          {tc.rotate90}
        </button>
        <button
          type="button"
          className="st-btn st-btn--sm st-btn--secondary"
          disabled={locked}
          onClick={() => {
            s.deleteShape(core.id);
            say(tc.coreDeleted(name));
            onClose();
          }}
        >
          {common.delete}
        </button>
      </div>
    </div>
  );
}
