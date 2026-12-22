// The tree of variants (T022, H278; IN2, IN76 choice 3b; docs/integration/LAYOUT_proposal_H268.html, its part on the
// variants): the page's half of the server part `variants` (stc_studio.variants). The server keeps every
// variant by itself (a fill, an accept, a structure run, a new subdivision or building version) and answers the whole
// tree (`project_tree`); the page shows it in place of the plan, opened by the small arrow of a done step, with the steps
// as columns and one variant per row (`layout`), each as a small plan (`planOf`); a click goes back to a variant
// (`variant_open`), two ticked are compared in the list on the right (`compare`), a click on a name changes it
// (`variant_name`). No React here.

import { textsIn } from "@spatialtimber/ui/lang";
import { TREE } from "../texts/tree";
import type { Code } from "../texts/server";
import type { Recorded } from "./variantRecord";

const tx = () => textsIn(TREE);

export type TreeKind = "building" | "subdivision" | "interiors" | "structure";
export type PlanUnit = { apartment: string | null; type: string | null; rings: [number, number][][] };
export type PlanShape = { kind: "contour" | "core"; points: [number, number][] };
export type TreeNode = {
  id: string;
  kind: TreeKind;
  /** the step the variant belongs to (the server's numbers): 1 a building version (Building), 2 a subdivision (Floor), 3
   *  interiors (Apartments), 4 a structure run (Walls), 5 an edit (the former Refine; IN78: editing has no step) */
  step: number;
  parent: string | null;
  at?: string | null;
  by?: Record<string, unknown> | null;
  /** the name made from what made it, the name shown (the user's own when they gave one) */
  auto: string;
  /** the code of `auto`, so the page says it in the language shown (a name the architect gave has none) */
  auto_code?: Code;
  name: string;
  named: boolean;
  in_use: boolean;
  subdivision?: string;
  building?: string;
  run?: string;
  numbers?: Record<string, number | string | null | undefined>;
  designs?: Record<string, string>;
  /** every storey's units (H294: subdivisions and interiors) */
  plan?: { building?: PlanShape[]; units?: PlanUnit[]; floors?: { floor: number; units: PlanUnit[] }[] };
  brief?: { stamp?: string | null; older?: boolean };
  /** who made it, in words (H294: the fill, an agent, the architect) */
  words?: string | null;
  words_code?: Code;
  /** the numbers recorded when it was made (H294; studio/variantRecord.ts), absent on a variant made before */
  recorded?: Recorded;
  fixed?: boolean;
};
export type Tree = { nodes: TreeNode[]; current: string | null; path: string[]; brief: string | null };

/** The columns of the tree: the steps that have variants of their own (step 0, the building's site, has one). */
const column = (step: number) => ({ step, get name() { return tx().column(step); } });      // the name in the language shown when it is read
export const TREE_STEPS: readonly { step: number; name: string }[] = [column(1), column(2), column(3), column(4), column(5)];
/** The column a step's arrow opens the tree at: step 0 has no column of its own and opens at the first. */
export const columnOf = (step: number): number => Math.max(0, TREE_STEPS.findIndex((s) => s.step === Math.max(1, step)));

/** The answer of `project_tree` as the page holds it; an answer it cannot read is an empty tree. */
export function parseTree(x: unknown): Tree {
  const o = x && typeof x === "object" ? (x as Partial<Tree>) : {};
  const nodes = Array.isArray(o.nodes) ? o.nodes.filter((n): n is TreeNode => !!n && typeof n === "object" && typeof (n as TreeNode).id === "string") : [];
  return { nodes, current: typeof o.current === "string" ? o.current : null, path: Array.isArray(o.path) ? o.path.filter((s) => typeof s === "string") : [], brief: typeof o.brief === "string" ? o.brief : null };
}

export type Placed = { node: TreeNode; row: number; col: number; parent: { row: number; col: number } | null };

/** One variant per row, a parent before its children, children in the order they were made (the path in use first
 *  among them, so the variant in use reads top down); the column is the variant's step. */
export function layout(t: Tree): Placed[] {
  const byId = new Map(t.nodes.map((n) => [n.id, n] as const));
  const kids = new Map<string | null, TreeNode[]>();
  for (const n of t.nodes) {
    const k = n.parent && byId.has(n.parent) ? n.parent : null;
    kids.set(k, [...(kids.get(k) ?? []), n]);
  }
  const on = new Set(t.path);
  const order = (a: TreeNode, b: TreeNode) => Number(on.has(b.id)) - Number(on.has(a.id)) || String(a.at ?? "").localeCompare(String(b.at ?? "")) || a.id.localeCompare(b.id, undefined, { numeric: true });
  const out: Placed[] = [];
  const where = new Map<string, { row: number; col: number }>();
  const seen = new Set<string>();
  const walk = (n: TreeNode) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    const col = columnOf(n.step);
    const row = out.length;
    where.set(n.id, { row, col });
    out.push({ node: n, row, col, parent: n.parent ? where.get(n.parent) ?? null : null });
    for (const c of [...(kids.get(n.id) ?? [])].sort(order)) walk(c);
  };
  for (const r of [...(kids.get(null) ?? [])].sort(order)) walk(r);
  return out;
}

/** What a variant stands for, read through its parents: its subdivision and building, the apartments, how many have a
 *  design and which, and the highest load of its structure run (its own, or the newest run made on it). */
export type Facts = { subdivision: string | null; building: string | null; key: string | null; apartments: number | null; designed: number | null; designs: Record<string, string> | null; peak: number | null; share: number | null };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function factsOf(t: Tree, id: string): Facts {
  const byId = new Map(t.nodes.map((n) => [n.id, n] as const));
  const n = byId.get(id);
  const out: Facts = { subdivision: null, building: null, key: null, apartments: null, designed: null, designs: null, peak: null, share: null };
  if (!n) return out;
  const sub = n.kind === "subdivision" ? n : n.subdivision ? byId.get(n.subdivision) ?? null : null;
  out.building = n.kind === "building" ? n.id : sub?.building ?? null;
  out.subdivision = sub?.id ?? null;
  out.key = sub ? String(sub.numbers?.key ?? "") || null : null;
  out.apartments = num(sub?.numbers?.apartments);
  const inner = n.kind === "interiors" ? n : n.kind === "structure" && n.parent ? byId.get(n.parent) ?? null : null;
  if (inner && inner.kind === "interiors") {
    out.designs = inner.designs ?? {};
    out.designed = Object.keys(out.designs).length;
  } else if (n.kind === "subdivision") out.designed = num(n.numbers?.designed);
  const run = n.kind === "structure" ? n : inner ? [...t.nodes].filter((x) => x.kind === "structure" && x.parent === inner.id).sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")))[0] ?? null : null;
  out.peak = num(run?.numbers?.peak);
  out.share = num(run?.numbers?.share);
  return out;
}

const pc = (x: number | null): string | null => (x === null ? null : tx().share(x));

export type CompareRow = { label: string; a: string; b: string; differs: boolean };
/** Two variants side by side: their facts row by row, those that differ marked, and the apartments whose design
 *  differs between them (when both hold designs). */
export function compare(t: Tree, a: string, b: string): { a: TreeNode | null; b: TreeNode | null; rows: CompareRow[]; differ: string[] | null } {
  const byId = new Map(t.nodes.map((n) => [n.id, n] as const));
  const fa = factsOf(t, a);
  const fb = factsOf(t, b);
  const rows: CompareRow[] = [];
  const add = (label: string, x: string | number | null, y: string | number | null) => {
    if (x === null && y === null) return;
    const sx = x === null ? "-" : String(x);
    const sy = y === null ? "-" : String(y);
    rows.push({ label, a: sx, b: sy, differs: sx !== sy });
  };
  const w = tx();
  add(w.rowBuilding, fa.building, fb.building);
  add(w.rowSubdivision, fa.subdivision, fb.subdivision);
  add(w.rowOption, fa.key, fb.key);
  add(w.rowApartments, fa.apartments, fb.apartments);
  add(w.rowDesigned, fa.designed, fb.designed);
  add(w.rowPeak, pc(fa.peak), pc(fb.peak));
  add(w.rowShare, pc(fa.share), pc(fb.share));
  let differ: string[] | null = null;
  if (fa.designs && fb.designs && fa.subdivision === fb.subdivision) {
    const da = fa.designs;
    const db = fb.designs;
    differ = [...new Set([...Object.keys(da), ...Object.keys(db)])].filter((x) => da[x] !== db[x]).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  }
  return { a: byId.get(a) ?? null, b: byId.get(b) ?? null, rows, differ };
}

/** The small plan of a variant: a building version's outline and cores; else the first floor of its subdivision, each
 *  apartment filled when it has a design in this variant (a subdivision: its designs in use now; a structure run: those
 *  it was run with) and marked when its design differs from the variant in use. */
export type SmallPlan = { kind: "building"; shapes: PlanShape[] } | { kind: "units"; units: (PlanUnit & { filled: boolean; differs: boolean })[] } | null;

export function planOf(t: Tree, id: string): SmallPlan {
  const byId = new Map(t.nodes.map((n) => [n.id, n] as const));
  const n = byId.get(id);
  if (!n) return null;
  if (n.kind === "building") return n.plan?.building?.length ? { kind: "building", shapes: n.plan.building } : null;
  const sub = n.kind === "subdivision" ? n : n.subdivision ? byId.get(n.subdivision) : undefined;
  const units = sub?.plan?.units ?? [];
  if (!units.length) return null;
  const f = factsOf(t, id);
  const now = t.current ? factsOf(t, t.current) : null;
  const mine = f.designs;
  const theirs = now && now.subdivision === f.subdivision ? now.designs : null;
  return {
    kind: "units",
    units: units.map((u) => ({
      ...u,
      filled: mine ? !!(u.apartment && mine[u.apartment]) : n.kind === "subdivision" ? (num(n.numbers?.designed) ?? 0) > 0 : false,
      differs: !!(mine && theirs && u.apartment && mine[u.apartment] !== theirs[u.apartment]),
    })),
  };
}

/** The box of a small plan [minX, minY, maxX, maxY], or null. */
export function planBox(p: SmallPlan): [number, number, number, number] | null {
  if (!p) return null;
  const pts = p.kind === "building" ? p.shapes.flatMap((s) => s.points) : p.units.flatMap((u) => u.rings.flat());
  if (!pts.length) return null;
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const BY_RUN = "by Run";      // not-text: the server's words, compared, never shown
/** Who made a variant, in the language shown: the server's words by their code; "by Run", which it writes without one
 *  for a variant the Run button made, by the page's own pair. Null for none. */
export function madeByWords(n: Pick<TreeNode, "words" | "words_code">, say: (text: string, code?: TreeNode["words_code"]) => string): string | null {
  return !n.words ? null : n.words === BY_RUN && !n.words_code?.code ? tx().byRun : say(n.words, n.words_code);
}

/** The one line of numbers under a variant's name. */
export function numbersLine(t: Tree, n: TreeNode): string {
  const f = factsOf(t, n.id);
  const w = tx();
  if (n.kind === "building") return w.subdivisions(n.numbers?.subdivisions ?? 0, n.fixed === false);
  const bits: string[] = [];
  if (n.kind !== "structure" && f.apartments !== null) bits.push(w.designed(f.designed ?? 0, f.apartments));
  if (n.kind === "structure" && f.peak !== null) bits.push(w.highest(pc(f.peak)));
  if (n.kind === "structure" && f.share !== null) bits.push(w.needNotCarry(pc(f.share)));
  if (n.brief?.older) bits.push(w.briefChanged);
  // H341 (IN104): a variant the Run button made says so
  if (n.by && (n.by as { run?: unknown }).run === true) bits.push(w.byRun);
  return bits.join(" · ");
}
