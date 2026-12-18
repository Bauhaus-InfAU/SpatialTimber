/** @jsxRuntime automatic */
// The mixer of Floor's and Apartments' cards with its criteria chosen (T028, H364; IN132, option A of the page "Mixer
// Criteria Picker"): the bar (ui/MixBar.tsx, keyboard as before), one row per criterion with a × to take it out (not on
// the last one), and "+ Add criterion" under the rows: a short list with a search, grouped by theme, each entry with one
// line on what it measures and its cost (stored, per run). At most five; an added criterion starts at 15 taken from the
// others in proportion, a removed one gives its share back the same way (studio/criteria.ts). Esc closes the list first,
// then the card; the focus goes back to "+ Add criterion".
import { useEffect, useId, useRef, useState } from "react";
import { COST_TITLES, COST_WORDS, MAX_CRITERIA, addCriterion, addList, colourOf, criterionOf, dropCriterion, groupName, lineOf, nameOf } from "../studio/criteria";
import { useServerTexts } from "../texts/server";
import type { Mix, MixItem, MixStep } from "../studio/criteria";
import { MixBar } from "./MixBar";
import { useTexts } from "@spatialtimber/ui/lang";
import { STEPS as T } from "../texts/steps";

export function CriteriaMix({ step, mix, onChange, barStep = 1, big = 5, nameAt = 16, points }: {
  step: MixStep;
  mix: Mix;
  onChange: (m: MixItem[]) => void;
  /** the bar's smallest move (Floor 1, Apartments 5) and the move with Shift */
  barStep?: number;
  big?: number;
  nameAt?: number;
  /** a row's points on the first floor plan (Floor), or null */
  points?: (id: string) => { text: string; title: string } | null;
}) {
  const t = useTexts(T);
  useServerTexts();      // the criteria's German names come with the server's tables (studio/criteria.ts `nameOf`)
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const addRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();
  const full = mix.length >= MAX_CRITERIA;
  const groups = open ? addList(step, mix, q) : [];
  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);
  const close = () => {
    setOpen(false);
    setQ("");
    addRef.current?.focus();
  };
  const add = (id: string) => {
    onChange(addCriterion(step, mix, id, barStep));
    close();
  };
  return (
    <>
      <div className="c4m">
        <MixBar
          parts={mix.map((x) => ({ key: x.id, name: nameOf(step, x.id), value: x.share, cls: colourOf(step, x.id) }))}
          step={barStep}
          big={big}
          nameAt={mix.length > 3 ? Math.max(nameAt, 24) : nameAt}
          onChange={(v) => onChange(mix.map((x, i) => ({ id: x.id, share: v[i] })))}
        />
      </div>
      <div className={`c4g c4g-pick${points ? " pts" : ""}`}>
        {mix.map((x) => {
          const c = criterionOf(step, x.id);
          const pt = points?.(x.id) ?? null;
          return (
            <div key={x.id} className="gl">
              <span className={`dot ${colourOf(step, x.id)}`} />
              <b>{nameOf(step, x.id)}</b>
              <span className="gv">{x.share}</span>
              {points && (
                <span className="gp" title={pt?.title}>
                  {pt?.text ?? ""}
                </span>
              )}
              <span className="gt">{c ? lineOf(c) : ""}</span>
              {mix.length > 1 ? (
                <button type="button" className="gx" aria-label={t.takeOutAria(nameOf(step, x.id))} title={t.takeOutTitle} onClick={() => onChange(dropCriterion(mix, x.id, barStep))}>
                  ×
                </button>
              ) : (
                <span />
              )}
            </div>
          );
        })}
      </div>
      <div className="c4add">
        <button ref={addRef} type="button" className="addbtn" aria-expanded={open} aria-controls={open ? listId : undefined} disabled={full && !open} onClick={() => (open ? close() : setOpen(true))}>
          {t.addCriterion}
        </button>
        {full && <span className="note">{t.criteriaFull(MAX_CRITERIA)}</span>}
      </div>
      {open && (
        <div
          className="pickpop"
          id={listId}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
        >
          <input ref={searchRef} type="search" placeholder={t.searchMeasures} value={q} aria-label={t.searchMeasures} onChange={(e) => setQ(e.target.value)} />
          {groups.length ? (
            groups.map((g) => (
              <div key={g.group} role="group" aria-label={groupName(g.group)}>
                <div className="grp">{groupName(g.group)}</div>
                {g.items.map((c) => (
                  <button key={c.id} type="button" className="item" disabled={full} onClick={() => add(c.id)}>
                    <b>{nameOf(step, c.id)}</b>
                    <span className={`badge ${c.cost}`} title={COST_TITLES[c.cost]}>
                      {COST_WORDS[c.cost]}
                    </span>
                    <span className="d">{lineOf(c)}</span>
                  </button>
                ))}
              </div>
            ))
          ) : (
            <div className="note">{q ? t.noMeasureMatches : t.everyCriterionInUse}</div>
          )}
        </div>
      )}
    </>
  );
}
