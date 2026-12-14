// The outline editor, live (useOutlineEditor on a fixed view): hover, click a side or point, drag the side's handle,
// slide a point, drag the entrance ends, double-click to add or remove a point, right-click for the outline menu,
// Draw outline, Shapes and an app's own tool (tools, hint) in the pill.
import { useRef, useState } from "react";
import { ContextMenu, OutlineTools, useContextMenu, useOutlineEditor } from "../src/index";
import type { EditOutline, OutlineShape, Pt } from "../src/index";

const RECT: EditOutline = { points: [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], kinds: ["facade", "facade", "party", "facade"], entrance: { seg: 2, t0: 3.75, t1: 6.25 } };
const SHAPES: OutlineShape[] = [
  { id: "rect", title: "Rectangle", sub: "11.25 × 7.50", outline: RECT },
  { id: "l", title: "L-shape", sub: "3r · 72 m²", outline: { points: [[0, 0], [10, 0], [10, 5], [5.625, 5], [5.625, 8.75], [0, 8.75]], kinds: ["facade", "facade", "party", "facade", "facade", "facade"], entrance: null } },
  { id: "step", title: "Step", sub: "2r · 58 m²", outline: { points: [[0, 0], [10, 0], [10, 6.25], [8.125, 6.25], [8.125, 7.5], [0, 7.5]], kinds: ["facade", "facade", "facade", "party", "facade", "facade"], entrance: null } },
];
const S = 40, X0 = -3, Y0 = -11;   // px per metre; the view's top-left in canvas metres (y down)
export function EditorDemo() {
  const [o, setO] = useState<EditOutline>(RECT);
  const [placed, setPlaced] = useState(false);
  const [tool, setTool] = useState(false);
  const ed = useOutlineEditor({ value: o, onChange: setO });
  const ctx = useContextMenu<"canvas">();
  const stage = useRef<HTMLDivElement>(null);
  const W = 720, H = 520, k = 1 / S, view = { s: S, tx: -X0 * S, ty: -Y0 * S };
  const at = (e: { clientX: number; clientY: number }): Pt => { const r = stage.current!.getBoundingClientRect(); return [X0 + (e.clientX - r.left) / S, Y0 + (e.clientY - r.top) / S]; };
  return (
    <div ref={stage} className="st-canvas" style={{ position: "relative", width: W, height: H, overflow: "hidden", borderRadius: 12, cursor: ed.drawing ? "crosshair" : undefined }}
      onContextMenu={(e) => { e.preventDefault(); if (ed.drawing || (e.target as Element).closest(".st-ctx, .st-pill")) return; ed.select(null); ctx.openAt(e, "canvas", stage.current); }}>
      <svg className="st-plan" width={W} height={H} viewBox={`${X0} ${Y0} ${W / S} ${H / S}`} style={{ display: "block" }}
        onPointerDown={(e) => ed.pointer("down", at(e), k, e)} onPointerMove={(e) => ed.pointer("move", at(e), k, e)} onPointerUp={(e) => ed.pointer("up", at(e), k, e)}
        onDoubleClick={(e) => ed.doubleClick(at(e), k)}>
        {placed ? <path className="st-plan-room" data-room="living" d={"M" + o.points.map((p) => `${p[0]} ${-p[1]}`).join("L") + "Z"} /> : null}
        {ed.layer(k, { placed })}
      </svg>
      {ed.menu(view, { w: W, h: H })}
      <OutlineTools editor={ed} shapes={SHAPES} note="three shapes for the demo" tools={[{ id: "supports", label: "Support points · 2", icon: "support", pressed: tool, onClick: () => setTool(!tool), title: "An app's own tool (OutlineTools tools)" }]} hint={tool ? "click an outer wall to place a point · Esc to finish" : undefined} />
      {ctx.menu ? <ContextMenu look="list" x={ctx.menu.x} y={ctx.menu.y} title="Your outline" facts={[["Corners", String(o.points.length)]]} entries={ed.outlineEntries(SHAPES)} onPick={(id) => ed.pickOutline(id, SHAPES)} onClose={ctx.close} /> : null}
      <label style={{ position: "absolute", right: 10, top: 10, fontSize: 12 }}><input id="editor-placed" type="checkbox" checked={placed} onChange={(e) => setPlaced(e.target.checked)} /> plan placed</label>
      <pre id="editor-outline" style={{ position: "absolute", right: 8, bottom: 4, margin: 0, fontSize: 10, opacity: .6 }}>{JSON.stringify({ n: o.points.length, e: o.entrance })}</pre>
    </div>
  );
}
