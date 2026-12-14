/** @jsxRuntime automatic */
// The strip of floor plans while Floor's options are scored (T028, H352; proposal H337 v3, section 05, Floor): the first
// six in the order now, small, over the left of the plan; each keeps its place by its key and slides when the order
// changes (a CSS transition of its offset, no layout work), the first is drawn large on the plan by her canvas; under the
// strip the count of the scores in. Real plans only: every small plan is an option the generator made, drawn from her
// catalog (the first floor of each, in its types' colours). Light by design (H352, "the strip must not slow the
// ranking"): a plan is drawn once per option and kept (`thumbs`), a re-sort only moves the six boxes.
import { memo, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { assembleLayout } from "../building/her";
import type { Catalog } from "../building/her";
import type { OptionRef } from "../building/subdivision";
import { typeColour } from "../studio/settings";
import { useSettings } from "./useSettings";

const W = 132;
const H = 64;
const GAP = 6;

type Thumb = { d: { path: string; fill: string }[]; vb: string };

function thumbOf(cat: Catalog, o: OptionRef, colour: (u: { typeName?: string; typeId?: string; color: string }) => string): Thumb | null {
  const lay = assembleLayout(cat, o.selection);
  const fl = lay?.floors[0];
  if (!fl || !fl.units.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const d = fl.units.map((u) => {
    const path = u.rings
      .map((r) => {
        for (const q of r) {
          minX = Math.min(minX, q.x);
          minY = Math.min(minY, q.y);
          maxX = Math.max(maxX, q.x);
          maxY = Math.max(maxY, q.y);
        }
        return `M${r.map((q) => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join("L")}Z`;
      })
      .join("");
    return { path, fill: colour(u as { typeName?: string; typeId?: string; color: string }) };
  });
  const pad = Math.max(maxX - minX, maxY - minY) * 0.04;
  return { d, vb: `${(minX - pad).toFixed(2)} ${(minY - pad).toFixed(2)} ${(maxX - minX + 2 * pad).toFixed(2)} ${(maxY - minY + 2 * pad).toFixed(2)}` };
}

export type StripItem = { key: string; structure: boolean };

function FloorStripDrawn({ catalog, options, items, words }: { catalog: Catalog | null; options: readonly OptionRef[]; items: StripItem[]; words: string }) {
  const S = useSettings();
  // a plan is drawn once per option of this catalog (a new Generate starts a new cache)
  const cache = useRef<{ cat: Catalog | null; m: Map<string, Thumb | null> }>({ cat: null, m: new Map() });
  if (cache.current.cat !== catalog) cache.current = { cat: catalog, m: new Map() };
  const byKey = useMemo(() => new Map(options.map((o) => [o.key, o])), [options]);
  const colour = (u: { typeName?: string; typeId?: string; color: string }) => typeColour(S, u);
  const thumb = (k: string): Thumb | null => {
    const m = cache.current.m;
    if (!m.has(k)) {
      const o = byKey.get(k);
      m.set(k, catalog && o ? thumbOf(catalog, o, colour) : null);
    }
    return m.get(k) ?? null;
  };
  // the boxes in key order (stable DOM), each placed at its rank: a re-sort moves them, React keeps them
  const keys = [...items].map((x) => x.key).sort();
  const rank = new Map(items.map((x, i) => [x.key, i]));
  return (
    <div className="sn-rs-strip" role="status" aria-label="The floor plans as they are scored" style={{ "--n": items.length } as CSSProperties}>
      <div className="lst" style={{ height: items.length * (H + GAP) }}>
        {keys.map((k) => {
          const i = rank.get(k)!;
          const it = items[i];
          const t = thumb(k);
          return (
            <div key={k} className={`it${i === 0 ? " first" : ""}${it.structure ? " scored" : ""}`} style={{ transform: `translateY(${i * (H + GAP)}px)` }} title={`${k}: ${i === 0 ? "first now" : `place ${i + 1}`}${it.structure ? "" : ", its structure score still to come"}`}>
              <span className="rk">{i + 1}</span>
              {t ? (
                <svg viewBox={t.vb} width={W} height={H} aria-hidden="true" preserveAspectRatio="xMidYMid meet">
                  {t.d.map((u, j) => (
                    <path key={j} d={u.path} fill={u.fill} className="u" vectorEffect="non-scaling-stroke" />
                  ))}
                </svg>
              ) : (
                <span className="no" />
              )}
              <span className="ky">{k}</span>
            </div>
          );
        })}
      </div>
      <p className="ct">{words}</p>
    </div>
  );
}

export const FloorStrip = memo(FloorStripDrawn);
