/** @jsxRuntime automatic */
// The design sheet on one page (H085; the architect, backlog 20c: "i want to also see the inputs (graphical input, e.g. the
// outline or the previous version of the design which needs to be adapted) with task description and the results on
// single page"). The task block: the architect's words as the task card quoted them (the summary, the instructions as sent
// folded open on demand), the agent with its model and effort, and per apartment its inputs as pictures: the outline on
// the grid with its entrance wall and fixed parts, the design it starts from (or must differ from), and for a task that
// may move walls each option's new outline over today's. Then the conditions, the comments and the design knowledge
// as used (folded). The agent's report folds open below the result (`ReportFold`). Each input's picture opens large on
// a click (H099, ui/PictureZoom.tsx).
import { useState } from "react";
import type { ReactNode } from "react";
import type { JobSheet } from "../studio/contract";
import { fold, fromWords, inputPictures, startText } from "../studio/sheet";
import type { Field as FieldRow, ReportRow, UsedLine } from "../studio/sheet";
import type { FileId } from "../brief/model";
import { useSettings } from "./useSettings";
import { Field } from "./PlanTabs";
import { FRAME, OutlineThumb, PlanThumb } from "./SheetPictures";
import { Zoomable } from "./PictureZoom";
import type { ZoomItem } from "./PictureZoom";
import "../styles/sheet.css";

/** Long text folded to its head, opened and closed on a click. */
export function Fold({ text, max = 240, className = "ds-quote" }: { text: string; max?: number; className?: string }) {
  const [open, setOpen] = useState(false);
  const f = fold(text, max);
  return (
    <p className={className}>
      {open || !f.cut ? text : f.head}
      {f.cut && (
        <button type="button" className="sn-linkbtn sn-more" onClick={() => setOpen((x) => !x)}>
          {open ? "less" : "more"}
        </button>
      )}
    </p>
  );
}

/** An input's picture with its caption; it opens large on a click (H099) when `item` says how it is drawn so. */
function Pic({ caption, item, children }: { caption: string; item?: ZoomItem; children: ReactNode }) {
  return (
    <figure className="sn-in-pic">
      {item ? <Zoomable block="inputs" className="sn-in-frame" item={item}>{children}</Zoomable> : <div className="sn-in-frame">{children}</div>}
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** An outline's type and area in words, under its picture shown large. */
const outlineLine = (o: { type: string | null; area_m2: number | null }) => [o.type, o.area_m2 !== null ? `${o.area_m2.toFixed(1)} m²` : null].filter(Boolean).join(" · ") || null;

/** The inputs of each apartment as pictures; each opens large on a click (H099). */
export function InputsPictures({ sh }: { sh: JobSheet }) {
  const rows = inputPictures(sh);
  if (!rows.length) return null;
  return (
    <div className="sn-inputs">
      {rows.map((r) => (
        <div key={r.apartment} className="sn-in">
          <div className="sn-in-head">
            <b className="num">{r.apartment}</b>
            {r.start && <span>{startText(r.start)}</span>}
            {r.outline && (
              <span className="sn-in-meta num">
                {r.outline.type ?? ""}
                {r.outline.area_m2 !== null ? ` · ${r.outline.area_m2.toFixed(1)} m²` : ""}
              </span>
            )}
          </div>
          <div className="sn-in-pics">
            {r.outline ? (
              <Pic caption="outline and entrance wall" item={{ caption: `${r.apartment}: the outline and its entrance wall`, lines: [outlineLine(r.outline)], render: (f) => <OutlineThumb o={r.outline!} frame={f} exact title={`outline of ${r.apartment}`} /> }}>
                <OutlineThumb o={r.outline} frame={FRAME.input} title={`outline of ${r.apartment}`} />
              </Pic>
            ) : r.from.length === 0 ? (
              <span className="ds-none">no picture of the outline</span>
            ) : null}
            {r.from.map((f, i) => (
              <Pic key={`f${i}`} caption={fromWords(f)} item={f.drawing ? { caption: `${r.apartment}: ${fromWords(f)}`, lines: [f.concept], render: (fr) => <PlanThumb d={f.drawing!} frame={fr} labels detail={2} exact title={fromWords(f)} /> } : undefined}>
                {f.drawing ? <PlanThumb d={f.drawing} frame={FRAME.input} labels={false} title={fromWords(f)} /> : <span className="ds-none">no picture</span>}
              </Pic>
            ))}
            {r.options.map((o) => (
              <Pic key={o.option} caption={`option ${o.option}: new outline`} item={{ caption: `${r.apartment}: option ${o.option}, the new outline over today's (dashed)`, lines: [outlineLine(o.outline)], render: (f) => <OutlineThumb o={o.outline} ghost={r.outline} frame={f} exact title={`option ${o.option}, new outline of ${r.apartment}`} /> }}>
                <OutlineThumb o={o.outline} ghost={r.outline} frame={FRAME.input} title={`option ${o.option}, new outline of ${r.apartment}`} />
              </Pic>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

type EditInputs = { from: string | null; variant: string | null; note: string; steps: { n: number; words: string | null; t: string | null }[] };
type Used = { file: FileId; label: string; lines: UsedLine[]; differ: number };

/** The task: the architect's words, the agent, the inputs as pictures, then the conditions, comments and knowledge as used. */
export function TaskBlock({ sh, summary, fields, edit, wallsLine, used }: { sh: JobSheet; summary: string; fields: FieldRow[]; edit: EditInputs | null; wallsLine: string | null; used: Used[] }) {
  const S = useSettings();
  const [usedOpen, setUsedOpen] = useState(false);
  const instr = fields.find((f) => f.k === "Instructions as sent");
  const agent = fields.filter((f) => f.k === "Agent" || f.k.startsWith("Suggested"));
  const rest = fields.filter((f) => f !== instr && !agent.includes(f) && f.k !== "Apartments");
  const hasPictures = inputPictures(sh).length > 0;
  const apartments = fields.find((f) => f.k === "Apartments");
  return (
    <section className="sn-sec sn-task">
      <h3 className="sn-h">{edit ? "Your edit" : "Task"}</h3>
      {wallsLine && <p className="sn-job-walls">{wallsLine}</p>}
      {summary && <p className="sn-summary">{summary}</p>}
      {instr && instr.v.trim() !== summary.trim() && (
        <Field k={instr.k}>
          <Fold text={instr.v} />
        </Field>
      )}
      {agent.length > 0 && (
        <p className="sn-task-agent">
          {agent.map((f, i) => (
            <span key={i}>
              <span className="k">{f.k}</span> {f.v}
            </span>
          ))}
        </p>
      )}
      {edit && (
        <Field k={edit.variant ? `Started from ${edit.variant}` : "Started from one room"}>
          <ol className="ds-ul sn-edit-steps">{edit.steps.map((x) => <li key={x.n}>{x.words}</li>)}</ol>
        </Field>
      )}
      {hasPictures ? <InputsPictures sh={sh} /> : apartments && (
        <Field k={apartments.k}>
          <p className="ds-quote">{apartments.v}</p>
        </Field>
      )}
      {rest.map((f, i) => (
        <Field key={i} k={f.k}>
          <Fold text={f.v} max={180} />
        </Field>
      ))}
      {used.length > 0 && (
        <div className="sn-used">
          <button type="button" className="sn-linkbtn" onClick={() => setUsedOpen((x) => !x)}>
            {usedOpen ? "hide" : "show"} the {S.names.knowledge} as used{used.some((f) => f.differ) ? ` · ${used.reduce((n, f) => n + f.differ, 0)} lines differ from today's` : ""}
          </button>
          {usedOpen &&
            used.map((f) => (
              <div key={f.file} className="sn-used-file">
                <span className="bp-eyebrow">{f.label}</span>
                <ul>
                  {f.lines
                    .filter((l) => l.heading || l.ticked || l.differs)
                    .map((l, i) => (
                      <li key={i} className={`${l.heading ? "h" : ""}${l.differs ? " differs" : ""}${l.ticked === false ? " off" : ""}`}>{l.text}</li>
                    ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

/** The agent's report, folded under its summary; opens on a click. */
export function ReportFold({ rows, empty }: { rows: ReportRow[]; empty: string }) {
  const [open, setOpen] = useState(false);
  const summary = rows.find((r) => r.k === "Summary")?.v ?? null;
  return (
    <section className="sn-sec sn-report">
      <h3 className="sn-h">Report</h3>
      {rows.length === 0 && <p className="ds-none">{empty}</p>}
      {summary && <Fold text={summary} max={200} className="sn-report-sum" />}
      {rows.length > 0 && (
        <button type="button" className="sn-linkbtn" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          {open ? "hide the agent's report" : `show the agent's report (${rows.map((r) => r.k.toLowerCase()).join(", ")})`}
        </button>
      )}
      {open &&
        rows.map((r) => (
          <Field key={r.k} k={r.k}>
            {r.v && <p className="ds-quote">{r.v}</p>}
            {r.items && <ul className={`ds-ul${r.k.startsWith("What did not") ? " no" : r.k === "What worked" ? " ok" : ""}`}>{r.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
          </Field>
        ))}
    </section>
  );
}
