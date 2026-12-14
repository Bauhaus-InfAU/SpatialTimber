/** @jsxRuntime automatic */
// The page's half of the example part (EXTEND.md 3.4, E0; T018 H107; its server half is
// tests/integration/studio_fakes/example_part.py): marks the architect pins on an apartment. It uses every registry of
// the page and nothing else, so it proves that a feature of the studio needs no sealed file of the page: a canvas
// layer living in Select (a dot on every marked apartment, a click on one selects its mark), a chip for the chat (the
// mark selected, with the sentence the studio agent reads), and a sheet block in a plan's details (the marks of its
// apartment). Its state is its own; `partsChanged` tells the chat to make the chips again. Copied to
// src/parts/examplePart.tsx and named in src/parts/index.ts it would be a feature of its own.
import type { CanvasLayer, LayerView } from "../src/studio/layers";
import { partTool, partsChanged } from "../src/studio/registries";
import type { PagePart, PartChip, PartChipInput, SheetBlockView } from "../src/studio/registries";

export type Mark = { id: string; apartment: string; words: string; at: [number, number] };

let marks: Mark[] = [];
let selected: string | null = null;

export const exampleState = {
  set(next: Mark[]): void {
    marks = next;
    if (selected && !marks.some((m) => m.id === selected)) selected = null;
    partsChanged();
  },
  select(id: string | null): void {
    selected = id;
    partsChanged();
  },
  get selected(): string | null {
    return selected;
  },
  reset(): void {
    marks = [];
    selected = null;
  },
};

/** The mark under a world point (within 0.5 m), or null. */
function markAt(view: LayerView, e: { clientX: number; clientY: number }): Mark | null {
  const w = view.worldOf(e);
  if (!w) return null;
  return marks.find((m) => Math.hypot(m.at[0] - w.x, m.at[1] - w.y) <= 0.5) ?? null;
}

export const exampleLayer: CanvasLayer = {
  tool: partTool("example_part"),
  key: "",
  label: "Marks",
  title: "The marks of the example part",
  enabled: true,
  inSelect: true,
  onPointerDown: (e, view) => {
    const m = markAt(view, e);
    if (!m) return false;
    exampleState.select(m.id);
    return true;
  },
  render: (view) => ({
    svg: (
      <g className="ex-marks">
        {marks.map((m) => (
          <circle key={m.id} cx={m.at[0]} cy={m.at[1]} r={view.u(5)} className={m.id === selected ? "on" : ""} />
        ))}
      </g>
    ),
  }),
};

function chips(input: PartChipInput): PartChip[] {
  const m = marks.find((x) => x.id === selected);
  if (!m || (input.selection.length > 0 && !input.selection.some((s) => s.apartment === m.apartment))) return [];
  return [{ key: m.id, label: `${m.id} · ${m.words}`, title: `The mark ${m.id} on ${m.apartment}`, words: `the mark ${m.id} on ${m.apartment}: ${m.words}` }];
}

function MarksBlock({ v }: { v: SheetBlockView }) {
  const apt = v.plan?.apartment;
  const mine = marks.filter((m) => m.apartment === apt);
  if (!mine.length) return null;
  return (
    <ul className="ex-marks-list">
      {mine.map((m) => (
        <li key={m.id}>
          {m.id}: {m.words}
        </li>
      ))}
    </ul>
  );
}

export const examplePart: PagePart = {
  name: "example_part",
  layers: [exampleLayer],
  chips,
  onRemoveChip: (key) => {
    if (selected === key) exampleState.select(null);
  },
  sheetBlocks: [
    {
      id: "marks",
      where: "plan",
      title: "Marks",
      render: (v) => (marks.some((m) => m.apartment === v.plan?.apartment) ? <MarksBlock v={v} /> : null),
    },
  ],
};
