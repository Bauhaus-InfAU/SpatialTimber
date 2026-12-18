/** @jsxRuntime automatic */
// The tree of variants in place of the plan (T022, H278; IN76 choice 3b; studio/tree.ts): the steps as columns, one
// variant per row with its small plan, its name and one line of numbers; the path in use marked, the other branches
// open. A click anywhere on a variant picks it for the preview beside the tree (H294, the coordinator's finding B: a
// click on the name used to start renaming); a double click on the name or its small pencil changes the name (Enter
// keeps it, Escape leaves it; an empty name gives the variant its own name back). No toolbar, no
// filters, no settings: the step bar's arrow opens and closes it, a press on a step or Escape returns to the plan.
import { useEffect, useMemo, useRef, useState } from "react";
import { TREE_STEPS, layout, numbersLine, planBox, planOf } from "../studio/tree";
import type { SmallPlan, Tree, TreeNode } from "../studio/tree";
import { typeColour } from "../studio/settings";
import { useSettings } from "./useSettings";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { TREE } from "../texts/tree";
import { useSaid } from "../texts/server";

/** The name a variant shows: the architect's own as typed, else its own name in the language shown (`auto_code`). */
export const variantName = (n: TreeNode, say: ReturnType<typeof useSaid>): string => (n.named ? n.name : say(n.name, n.auto_code));

/** the narrowest column; a wider plan area shares its width among the five columns */
export const COL_W = 170;
export const ROW_H = 62;
const PAD = 8;

export type TreeViewProps = {
  tree: Tree | null;
  error: string | null;
  /** the column of the step whose arrow opened the tree */
  focus: number;
  busy: string | null;
  ticked: readonly string[];
  onTick: (id: string) => void;
  onGoBack: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onClose: () => void;
};

export function TreeView(p: TreeViewProps) {
  const tt = useTexts(TREE);
  const placed = useMemo(() => (p.tree ? layout(p.tree) : []), [p.tree]);
  const body = useRef<HTMLDivElement | null>(null);
  const [colW, setColW] = useState(COL_W);
  useEffect(() => {
    const el = body.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setColW(Math.max(COL_W, Math.floor((el.clientWidth - 8) / TREE_STEPS.length))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) p.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.onClose]);
  useEffect(() => {
    const el = body.current;
    if (el && typeof el.scrollTo === "function") el.scrollTo({ left: Math.max(0, p.focus * colW - 24) });
  }, [p.focus, p.tree !== null]);
  const on = new Set(p.tree?.path ?? []);
  const w = TREE_STEPS.length * colW;
  const h = Math.max(1, placed.length) * ROW_H;
  return (
    <section className="sd-col sd-centre sn-tree st-card" aria-label={tt.theVariants}>
      <div className="sn-tree-scroll st-scroll" ref={body}>
        <div className="sn-tree-cols" style={{ width: w }}>
          {TREE_STEPS.map((s, i) => (
            <span key={s.step} className={`sn-tree-col${i === p.focus ? " on" : ""}`} style={{ width: colW }}>
              <b>{s.step}</b> {s.name}
            </span>
          ))}
        </div>
        {p.error && <p className="sn-quiet sn-warn sn-tree-note">{tt.notRead(p.error)}</p>}
        {!p.error && !p.tree && <p className="sn-quiet sn-tree-note">{tt.reading}</p>}
        {p.tree && !placed.length && <p className="sn-quiet sn-tree-note">{tt.none}</p>}
        <div className="sn-tree-rows" style={{ width: w, height: h }}>
          <svg className="sn-tree-lines" width={w} height={h} aria-hidden="true">
            {placed.map((x) => {
              if (!x.parent) return null;
              const px = x.parent.col * colW + PAD + 10;
              const py = x.parent.row * ROW_H + ROW_H - PAD;
              const cy = x.row * ROW_H + ROW_H / 2;
              const cx = x.col >= x.parent.col ? x.col * colW + PAD : x.col * colW + colW - PAD;
              const used = on.has(x.node.id) && on.has(x.node.parent ?? "");
              return <path key={x.node.id} d={`M ${px} ${py} V ${cy} H ${cx}`} className={used ? "on" : ""} />;
            })}
          </svg>
          {placed.map((x) => (
            <Card key={x.node.id} t={p.tree!} n={x.node} left={x.col * colW + PAD} top={x.row * ROW_H + PAD} width={colW - 2 * PAD} {...p} />
          ))}
        </div>
      </div>
      <p className="sn-tree-foot">{tt.foot}</p>
    </section>
  );
}

/** What a variant's card does (H294): a click anywhere picks it for the preview (a second click leaves it picked, so a
 *  double click on the name does not drop it); a double click on the name or a press on the pencil starts renaming,
 *  and neither reaches the card. */
export function cardActs(id: string, picked: boolean, onTick: (id: string) => void, startEdit: () => void) {
  const rename = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    startEdit();
  };
  return { card: () => (picked ? undefined : onTick(id)), nameDouble: rename, pencil: rename };
}

function Card({ t, n, left, top, width, busy, ticked, onTick, onRename }: { t: Tree; n: TreeNode; left: number; top: number; width: number } & TreeViewProps) {
  const tt = useTexts(TREE);
  const say = useSaid();
  const [edit, setEdit] = useState<string | null>(null);
  const isTicked = ticked.includes(n.id);
  const current = t.current === n.id;
  const line = numbersLine(t, n);
  const act = cardActs(n.id, isTicked, onTick, () => setEdit(n.name));
  return (
    <div className={`sn-tnode${n.in_use ? " used" : ""}${current ? " now" : ""}${isTicked ? " ticked" : ""}`} style={{ left, top, width, height: ROW_H - 2 * PAD }} onClick={edit === null ? act.card : undefined} title={tt.showTitle(n.id, n.words ? say(n.words, n.words_code) : null)}>
      <button type="button" className="sn-tnode-go" aria-pressed={isTicked} aria-label={tt.show(n.id)}>
        <SmallPlanSvg plan={planOf(t, n.id)} />
      </button>
      <span className="sn-tnode-text">
        <span className="sn-tnode-top">
          <b className="id">{n.kind === "structure" ? n.run ?? n.id : n.id}</b>
          {edit === null ? (
            <>
              <span className="sn-tnode-name" onDoubleClick={act.nameDouble} title={n.named ? tt.yourName(say(n.auto, n.auto_code)) : tt.renameHint}>
                {variantName(n, say)}
              </span>
              <button type="button" className="sn-tnode-pen" onClick={act.pencil} aria-label={tt.renameOf(n.id)} title={tt.rename}>
                <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2 10 L2.4 8 L8.4 2 L10 3.6 L4 9.6 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
              </button>
            </>
          ) : (
            <input
              className="sn-tnode-input"
              autoFocus
              value={edit}
              maxLength={60}
              onChange={(e) => setEdit(e.target.value)}
              onBlur={() => setEdit(null)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  onRename(n.id, edit);
                  setEdit(null);
                } else if (e.key === "Escape") setEdit(null);
              }}
              aria-label={tt.nameOf(n.id)}
            />
          )}
        </span>
        <small>
          {busy === n.id ? tt.goingBack : current ? tt.inUse : ""}
          {(busy === n.id || current) && line ? " · " : ""}
          {line}
        </small>
      </span>
    </div>
  );
}

export function SmallPlanSvg({ plan }: { plan: SmallPlan }) {
  const S = useSettings();
  const box = planBox(plan);
  if (!plan || !box) return <svg className="sn-tplan" viewBox="0 0 10 6" aria-hidden="true" />;
  const [x0, y0, x1, y1] = box;
  const m = Math.max(x1 - x0, y1 - y0) * 0.04;
  const vb = `${x0 - m} ${-(y1 + m)} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`;
  const d = (pts: [number, number][]) => `M ${pts.map((q) => `${q[0]} ${-q[1]}`).join(" L ")} Z`;
  return (
    <svg className="sn-tplan" viewBox={vb} preserveAspectRatio="xMidYMid meet" aria-hidden="true">{/* not-text: the SVG keyword of the fit */}
      {plan.kind === "building"
        ? plan.shapes.map((s, i) => <path key={i} d={d(s.points)} className={s.kind === "core" ? "core" : "contour"} vectorEffect="non-scaling-stroke" />)
        : plan.units.map((u, i) => (
            <path
              key={i}
              d={u.rings.map(d).join(" ")}
              className={`unit${u.filled ? " filled" : ""}${u.differs ? " differs" : ""}`}
              style={u.filled ? { fill: typeColour(S, { typeName: u.type }) } : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}
    </svg>
  );
}

/** The comparison of the two variants ticked, for the list on the right while the tree is open; with fewer ticked, the
 *  variant in use and how to compare. */
export function TreeCompare({ tree, ticked, rows, differ, onUntick }: { tree: Tree | null; ticked: readonly string[]; rows: { label: string; a: string; b: string; differs: boolean }[] | null; differ: string[] | null; onUntick: (id: string) => void }) {
  const tt = useTexts(TREE);
  const say = useSaid();
  const byId = new Map((tree?.nodes ?? []).map((n) => [n.id, n] as const));
  const cur = tree?.current ? byId.get(tree.current) : undefined;
  if (ticked.length < 2 || !rows) {
    return (
      <>
        <div className="sn-lab">{tt.theVariants}</div>
        {cur && (
          <div className="sn-row">
            <span>
              {tt.inUseLabel} <b className="id">{cur.id}</b> {variantName(cur, say)}
            </span>
          </div>
        )}
        <p className="sn-quiet">{ticked.length === 1 ? tt.oneTicked(ticked[0]) : tt.tickTwo}</p>
      </>
    );
  }
  const [a, b] = ticked;
  return (
    <>
      <div className="sn-lab">{tt.comparing}</div>
      <div className="sn-cmp">
        <span />
        {[a, b].map((id) => (
          <button key={id} type="button" className="sn-cmp-head" onClick={() => onUntick(id)} title={tt.untick(id)}>
            <b className="id">{id}</b> {byId.get(id) ? variantName(byId.get(id)!, say) : ""}
          </button>
        ))}
        {rows.map((r) => (
          <div key={r.label} className={`sn-cmp-row${r.differs ? " differs" : ""}`}>
            <span>{r.label}</span>
            <b>{r.a}</b>
            <b>{r.b}</b>
          </div>
        ))}
      </div>
      {differ && <p className="sn-quiet">{differ.length ? tt.differs(differ.length, differ) : tt.sameDesigns}</p>}
      {!rows.some((r) => r.differs) && !differ?.length && <p className="sn-quiet">{tt.nothingDiffers}</p>}
    </>
  );
}
