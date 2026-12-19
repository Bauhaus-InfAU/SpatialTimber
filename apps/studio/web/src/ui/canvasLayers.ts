// The layers of the design canvas (ui/DesignCanvas.tsx; studio/layers.ts), in their order: the Sketch layer (its tool,
// disabled: a sketch is a kind of comment, AP24), the plan editor, which lives in the Select tool (EDITOR.md section
// 6, P6; AP26): no Edit or Walls tool on the bar any more, and Design performance's overlay (PERFORMANCE.md 5, P3), render
// only, last so its items lie over the plan the editor draws. Kept apart from the canvas so the node tests read the list
// the canvas uses. After them the layers of the studio's parts (EXTEND.md 3.4, E0: src/parts/index.ts, each guarded by
// studio/registries.ts `partLayers`, with a tool and a key of its own), in the parts' order. The daylight gradient
// (WINDOWS.md 5, D1; ui/DaylightLayer.tsx) lives in Select too, render only: it draws into the plans, under their walls.
// The windows on the facade (WINDOWS.md 1, W1; ui/WindowsLayer.tsx) live in Select before the plan editor: a press on a
// facade wall reaches them first, and they take it only once it moves along the wall (or lands on a window).
import type { CanvasLayer } from "../studio/layers";
import { partLayers } from "../studio/registries";
import { PAGE_PARTS } from "../parts/index";
import { daylightLayer } from "./DaylightLayer";
import { editorLayer } from "./editor/EditorLayer";
import { measurePaintLayer } from "./MeasurePaint";
import { perfLayer } from "./PerfLayer";
import { complyLayer } from "./ComplyLayer";
import { failLayer } from "./FailLayer";
import { sketchLayer } from "./SketchLayer";
import { windowsLayer } from "./WindowsLayer";

// The measure shown coloured unit by unit (IN95, H329; ui/MeasurePaint.tsx) lives in Select too, render only, into the
// plans under the daylight gradient.
// A compliance table of the chat shown on the plan (ui/ComplyLayer.tsx) lives in Select too, render only, beside the
// Performance overlay: one of the two is on the plan at a time.
// The always-on mark of an apartment whose interior in use does not comply (ui/FailLayer.tsx, 2026-12-20) lives in
// Select too, render only; it gives way to a compliance table and to a measure shown on the plan.
const OWN: readonly CanvasLayer[] = [sketchLayer, windowsLayer, editorLayer, perfLayer, complyLayer, failLayer, measurePaintLayer, daylightLayer];
export const CANVAS_LAYERS: readonly CanvasLayer[] = [...OWN, ...partLayers(PAGE_PARTS, OWN)];
