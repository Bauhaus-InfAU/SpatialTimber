// The registries of the page's parts (EXTEND.md 3.4, E0; T018 H107). A feature of the studio brings its
// canvas layers, its chips for the chat's context and its blocks for the sheet as one `PagePart` in a file of its own
// under src/parts/ and names it in src/parts/index.ts; the canvas (ui/canvasLayers.ts), the chat's chips (ui/App.tsx)
// and the sheet (ui/JobSheet.tsx) take them from here, so no other file of the page changes for it. The settings reach
// a part as everywhere (ui/useSettings.ts `SettingsContext`; a layer's `LayerView.settings`).
// Every call into a part is guarded: a layer handler that throws counts as not used, a render that throws draws nothing,
// chips or a block that throw are left out, and the rest of the page goes on. A part never takes over another part's
// tool or key: a layer's tool is `part:<name>` (or `part:<name>:<more>`), and a key the canvas uses (V, C, S) or a key
// of another layer is refused (`partProblems`, `partLayers`).
// Sealed for studio changes (extend/scope.py `SEALED_FILES`): a part's own files and the list are not.
import type { ReactNode } from "react";
import type { Chip } from "./context";
import type { JobSheet, JobView, SelectionItem, SheetPlan } from "./contract";
import type { CanvasLayer, LayerTool } from "./layers";

/** A chip a part adds to what goes with the next message: `words` is the sentence the studio agent reads (the server's
 *  `chat._context` takes it as `context.parts`), `label` and `title` what the architect sees. */
export type PartChip = { key: string; label: string; title?: string; words: string };
/** What a part's chips are made from (the part keeps its own state, e.g. the window selected). */
export type PartChipInput = { subdivision: string | null; selection: readonly SelectionItem[] };
/** What a sheet block is drawn from: the job's sheet, its job, the plan whose details are open (or null: the job). */
export type SheetBlockView = { sheet: JobSheet; job: JobView | null; plan: SheetPlan | null; folder: string | null };
/** A block of a part in the sheet: under the result (`where: "job"`) or in a plan's details (`"plan"`). */
export type SheetBlock = { id: string; where: "job" | "plan"; title?: string; render: (v: SheetBlockView) => ReactNode | null };
/** The page's half of a feature (its server half is a part of `stc_studio` with the same name). */
export type PagePart = {
  /** the part's name, as on the server (windows) */
  name: string;
  /** its canvas layers, after the studio's own (Sketch, the plan editor, Design performance) */
  layers?: readonly CanvasLayer[];
  /** its chips for the chat's context */
  chips?: (input: PartChipInput) => readonly PartChip[];
  /** The architect removed one of its chips (its cross): the part may deselect what the chip named */
  onRemoveChip?: (key: string) => void;
  /** its blocks in the sheet */
  sheetBlocks?: readonly SheetBlock[];
};
export type PartChipOut = Extract<Chip, { kind: "part" }>;

export const PART_NAME_RE = /^[a-z][a-z0-9_]{0,40}$/;
/** keys the canvas itself uses (Select V, Comment C) and the studio's own layers (Sketch S) */
export const RESERVED_KEYS: readonly string[] = ["v", "c", "s"];
export const MAX_CHIPS = 12;
export const MAX_CHIP_WORDS = 400;

/** The tool of a part's layer. */
export const partTool = (name: string, more?: string): LayerTool => (more ? `part:${name}:${more}` : `part:${name}`);
const ownsTool = (name: string, tool: string) => tool === `part:${name}` || tool.startsWith(`part:${name}:`);

const warned = new Set<string>();
function warn(part: string, what: string, e: unknown): void {
  const k = `${part}:${what}`;
  if (warned.has(k)) return;
  warned.add(k);
  if (typeof console !== "undefined") console.warn(`the part ${part}: ${what} failed`, e);
}

/** What is wrong with a list of parts, in words (none: every part is taken). */
export function partProblems(parts: readonly PagePart[], own: readonly CanvasLayer[] = []): string[] {
  const out: string[] = [];
  const names = new Set<string>();
  const keys = new Set<string>([...RESERVED_KEYS, ...own.map((l) => l.key.toLowerCase()).filter(Boolean)]);
  const tools = new Set<string>(own.map((l) => l.tool));
  for (const p of parts) {
    if (!PART_NAME_RE.test(p?.name ?? "")) {
      out.push(`a part needs a name such as windows (not ${JSON.stringify(p?.name)})`);   // not-text: a developer's message (the tests, the console)
      continue;
    }
    if (names.has(p.name)) out.push(`the part ${p.name} is named twice`);   // not-text: a developer's message (the tests, the console)
    names.add(p.name);
    for (const l of p.layers ?? []) {
      if (!ownsTool(p.name, l.tool)) out.push(`the part ${p.name}: a layer's tool must be part:${p.name} (not ${l.tool})`);   // not-text: a developer's message (the tests, the console)
      else if (tools.has(l.tool)) out.push(`the part ${p.name}: the tool ${l.tool} is used twice`);   // not-text: a developer's message (the tests, the console)
      tools.add(l.tool);
      const k = (l.key ?? "").toLowerCase();
      if (k && keys.has(k)) out.push(`the part ${p.name}: the key ${k.toUpperCase()} is taken`);   // not-text: a developer's message (the tests, the console)
      if (k) keys.add(k);
    }
    const ids = new Set<string>();
    for (const b of p.sheetBlocks ?? []) {
      if (!b.id || ids.has(b.id)) out.push(`the part ${p.name}: a sheet block needs an id of its own (${JSON.stringify(b.id)})`);   // not-text: a developer's message (the tests, the console)
      ids.add(b.id);
      if (b.where !== "job" && b.where !== "plan") out.push(`the part ${p.name}: a sheet block goes under the job or a plan (not ${JSON.stringify(b.where)})`);   // not-text: a developer's message (the tests, the console)
    }
  }
  return out;
}

/** The parts a page takes: every part with a name of the right form, named once (a later one of the same name is left
 *  out). */
export function takenParts(parts: readonly PagePart[]): PagePart[] {
  const seen = new Set<string>();
  return parts.filter((p) => {
    if (!PART_NAME_RE.test(p?.name ?? "") || seen.has(p.name)) return false;
    seen.add(p.name);
    return true;
  });
}

/** A part's layer with every handler guarded: a handler that throws counts as not used, a render that throws draws
 *  nothing, `hidden` that throws hides nothing. */
export function guardLayer(part: string, l: CanvasLayer): CanvasLayer {
  const g = <A extends unknown[], R>(what: string, f: ((...a: A) => R) | undefined, none: R) =>
    f
      ? (...a: A): R => {
          try {
            return f(...a);
          } catch (e) {
            warn(part, what, e);
            return none;
          }
        }
      : undefined;
  return {
    ...l,
    onPointerDown: g("onPointerDown", l.onPointerDown, false),
    onPointerMove: g("onPointerMove", l.onPointerMove, false),
    onPointerUp: g("onPointerUp", l.onPointerUp, false),
    onKey: g("onKey", l.onKey, false),
    onDoubleClick: g("onDoubleClick", l.onDoubleClick, false),
    onSelectClick: g("onSelectClick", l.onSelectClick, false),
    render: g("render", l.render, null),
    hidden: g("hidden", l.hidden, new Set<string>() as ReadonlySet<string>),
  };
}

/** The canvas layers of the parts, in the parts' order, guarded; a layer whose tool is not its part's, or whose key
 *  the canvas or an earlier layer uses, is left out. `own`: the studio's own layers (their tools and keys stay theirs). */
export function partLayers(parts: readonly PagePart[], own: readonly CanvasLayer[] = []): CanvasLayer[] {
  const out: CanvasLayer[] = [];
  const keys = new Set<string>([...RESERVED_KEYS, ...own.map((l) => l.key.toLowerCase()).filter(Boolean)]);
  const tools = new Set<string>(own.map((l) => l.tool));
  for (const p of takenParts(parts)) {
    for (const l of p.layers ?? []) {
      const k = (l.key ?? "").toLowerCase();
      if (!ownsTool(p.name, l.tool) || tools.has(l.tool) || (k && keys.has(k))) {
        warn(p.name, `the layer ${l.tool}`, "left out: its tool or key is not its own");   // not-text: a developer's message (the tests, the console)
        continue;
      }
      tools.add(l.tool);
      if (k) keys.add(k);
      out.push(guardLayer(p.name, l));
    }
  }
  return out;
}

/** The chips of the parts for the chat's context: `part:<name>:<key>`, at most `MAX_CHIPS` per part, the words cut to
 *  `MAX_CHIP_WORDS`; chips the architect removed for this message (`excluded`) are left out. */
export function partChips(parts: readonly PagePart[], input: PartChipInput, excluded: ReadonlySet<string> = new Set()): PartChipOut[] {
  const out: PartChipOut[] = [];
  for (const p of takenParts(parts)) {
    if (!p.chips) continue;
    let got: readonly PartChip[] = [];
    try {
      got = p.chips(input) ?? [];
    } catch (e) {
      warn(p.name, "chips", e);
      continue;
    }
    const seen = new Set<string>();
    for (const c of got.slice(0, MAX_CHIPS)) {
      const words = typeof c?.words === "string" ? c.words.replace(/\s+/g, " ").trim().slice(0, MAX_CHIP_WORDS) : "";
      if (!c || typeof c.key !== "string" || !c.key || !words || seen.has(c.key)) continue;
      seen.add(c.key);
      const key = `part:${p.name}:${c.key}`;
      if (excluded.has(key)) continue;
      out.push({ key, kind: "part", label: String(c.label || c.key), title: String(c.title || c.label || words), part: p.name, partKey: c.key, words });
    }
  }
  return out;
}

/** The architect removed a part's chip: the part hears of it (it may deselect what the chip named). */
export function partChipRemoved(parts: readonly PagePart[], chip: PartChipOut): void {
  const p = takenParts(parts).find((x) => x.name === chip.part);
  try {
    p?.onRemoveChip?.(chip.partKey);
  } catch (e) {
    warn(chip.part, "onRemoveChip", e);
  }
}

/** The parts' blocks of the sheet for `where`, drawn: `[{key, title, node}]`; a block that throws or draws nothing is
 *  left out. */
export function partSheetBlocks(parts: readonly PagePart[], where: "job" | "plan", v: SheetBlockView): { key: string; part: string; title: string | null; node: ReactNode }[] {
  const out: { key: string; part: string; title: string | null; node: ReactNode }[] = [];
  for (const p of takenParts(parts)) {
    for (const b of p.sheetBlocks ?? []) {
      if (b.where !== where) continue;
      let node: ReactNode = null;
      try {
        node = b.render(v);
      } catch (e) {
        warn(p.name, `the sheet block ${b.id}`, e);   // not-text: a developer's message (the tests, the console)
        continue;
      }
      if (node === null || node === undefined || node === false) continue;
      out.push({ key: `${p.name}:${b.id}`, part: p.name, title: b.title ?? null, node });
    }
  }
  return out;
}

// A part whose chips follow its own state tells the page to make them again (ui/App.tsx listens).
const changed = new Set<() => void>();
export function onPartsChanged(f: () => void): () => void {
  changed.add(f);
  return () => {
    changed.delete(f);
  };
}
export function partsChanged(): void {
  for (const f of changed) f();
}
