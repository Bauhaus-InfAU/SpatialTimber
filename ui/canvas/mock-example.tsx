// An example for ui/canvas/mock.cjs: two boards of an app frame drawn from the real package, nothing by hand.
// Try it: node ui/canvas/build.cjs && node ui/canvas/mock.cjs ui/canvas/mock-example.tsx <scratch dir>
// Copy this file into your app's folder (apps/<app>/mock/boards.tsx) and change the content, not the components.
import { AppShell, CanvasPill, ContextMenu, Icon, PLAN_ACTIONS, PlanDimension, PlanLabel, PlanWalls, RunLine, Section } from "@spatialtimber/ui";
import type { Pt } from "@spatialtimber/ui";

const rect = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const ROOMS = [rect(0, 0, 4.375, 3.75), rect(4.625, 0, 3.125, 3.75)];
const S = 60, k = 1 / S; // 60 px a metre: level 1 (37.5 px a cell)

function Plan() {
  return (
    <svg className="st-plan" viewBox="-1 -1 9.75 6.2" width={9.75 * S} height={6.2 * S}>
      {ROOMS.map((r, i) => <path key={i} className="st-plan-room" data-room={i ? "bedroom" : "living"} d={"M" + r.map((p) => p.join(" ")).join("L") + "Z"} />)}
      <PlanWalls rooms={ROOMS} />
      <PlanLabel x={2.19} y={1.87} name="Living" group="living" area="[n]" k={k} />
      <PlanLabel x={6.19} y={1.87} name="Bedroom" group="bedroom" area="[n]" k={k} />
      <PlanDimension a={[7.75, 3.75]} b={[0, 3.75]} offset={34} k={k} />
    </svg>
  );
}

function Frame({ menu }: { menu?: boolean }) {
  return (
    <div style={{ position: "relative", width: 1440, height: 900 }}>
      <AppShell app="layout" engine="ready" leftTitle="Input" rightTitle="Result" rightBadge="[n]"
        left={<Section title="Source"><div className="st-seg"><button className="active">From the archive</button><button>Draw an outline</button></div></Section>}
        right={<Section title="This result"><table className="st-table"><tbody><tr><td>Apartment area</td><td>[n] m²</td></tr></tbody></table></Section>}
        run={<RunLine message="[n] s on the GPU" action={<button className="st-btn st-btn--primary st-btn--sm">Generate</button>}><span className="st-chip st-chip--on">[apartment]</span></RunLine>}>
        <div className="st-stage-fill" style={{ display: "grid", placeItems: "center" }}><Plan /></div>
        <CanvasPill at="top-right" round><button aria-pressed>Rooms</button><button>Furniture</button><button aria-label="Fit the plan"><Icon name="fit" /></button></CanvasPill>
        <CanvasPill at="left"><button aria-label="Zoom in"><Icon name="plus" /></button><button aria-label="Zoom out"><Icon name="minus" /></button></CanvasPill>
        {menu ? <ContextMenu x={560} y={300} title="Bedroom" sub="Room" entries={[PLAN_ACTIONS.rotate, PLAN_ACTIONS.mirror, "-", PLAN_ACTIONS.info, PLAN_ACTIONS.delete]} onPick={() => {}} onClose={() => {}} /> : null}
      </AppShell>
    </div>
  );
}

export default [
  { file: "Example.dc.html", title: "Example: the frame", w: 1440, h: 900, body: <Frame /> },
  { file: "ExampleMenu.dc.html", title: "Example: a room selected, its context menu", w: 1440, h: 900, body: <Frame menu /> },
];
