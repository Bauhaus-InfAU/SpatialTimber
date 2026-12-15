/** @jsxRuntime automatic */
// The files of the brief in the panels (the panels' proposal C, 2026-12-15; before: a sheet per tab, AP10, DP22, IN75,
// IN121): Criteria and Strategies are sections of the Design Brief on the left, Goals and the Measures file stand in the
// Performance panel on the right, where measures are read. One file (`BriefFile`): over it, only where the project
// differs from the standard, one plain sentence with "Use the standard"; then one fold row per group of the file with
// "n of m on" as its summary, and in it one entry per line: ui's FoldRow with the switch as its control (on or off),
// its numbers as the summary; opened, the sentence with the numbers as editable dimensions, its whole text editable,
// what enforces a criterion (ui/CheckBadge.tsx) and how many interiors meet it. A table of the file (the room types) is
// a table in its own box that scrolls sideways. Every change is written to the files at once. What the studio agent
// changed in its last answer carries the changed mark (ui's ChangedDot before the title, a Tag in the opened entry), on
// the entry, its group and its section, so it shows while they are folded.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ChangedDot, FoldRow, Icon, IconButton, Tag } from "@spatialtimber/ui";
import { ENTRY, FILE_HINT, rowFacts, changeKey, tableOf, cleanTitle, editSource, itemView, joinNumber, noticesOf, sections, splitNumber, standardSentence, toggleOpen } from "../brief/model";
import type { Block, DesignFile, FileId, Item, LineCheck } from "../brief/model";
import { CheckBadge } from "./CheckBadge";
import type { BriefCtl } from "./useBrief";

/** A number in bold, shown as a dimension; a click turns it into a field (Enter or leaving it saves, Escape cancels). */
function NumberChip({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => Promise<boolean> }) {
  const parts = splitNumber(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [bad, setBad] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  const start = () => {
    if (disabled) return;
    setDraft(parts ? parts.num : value);
    setBad(false);
    setEditing(true);
  };
  const commit = async () => {
    const next = joinNumber(value, draft);
    if (next === null) {
      setBad(true);
      return;
    }
    if (next !== value && !(await onSave(next))) return;
    setEditing(false);
  };
  if (editing) {
    return (
      <span className={`bp-num editing${bad ? " bad" : ""}`}>
        {parts?.pre}
        <input
          ref={ref}
          value={draft}
          size={Math.max(2, draft.length + 1)}
          onChange={(e) => {
            setDraft(e.target.value);
            setBad(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void commit();
            if (e.key === "Escape") setEditing(false);
          }}
          onBlur={() => void commit()}
          aria-label={`new value for ${value}`}
        />
        {parts?.post}
      </span>
    );
  }
  return (
    <button type="button" className="bp-num" onClick={start} disabled={disabled} title={disabled ? value : `${value}: click to change`}>
      {value}
    </button>
  );
}

/** The editor of a line's whole text: its title and its sentence (numbers between two pairs of stars stay editable). */
function TextEditor({ title0, sentence0, busy, onSave, onCancel, saveLabel }: {
  title0: string;
  sentence0: string;
  busy: boolean;
  onSave: (title: string, sentence: string) => Promise<boolean>;
  onCancel: () => void;
  saveLabel: string;
}) {
  const [title, setTitle] = useState(title0);
  const [sentence, setSentence] = useState(sentence0);
  const [bad, setBad] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const save = async () => {
    const t = cleanTitle(title);
    if ("error" in t) return setBad(t.error);
    if (!sentence.trim()) return setBad("Write the sentence.");
    if (/<!--|-->/.test(sentence)) return setBad("The sentence cannot hold comment marks.");
    if (await onSave(t.ok, sentence.trim())) setBad(null);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") onCancel();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      void save();
    }
  };
  return (
    <div className="bp-addform bp-editor">
      <input
        ref={ref}
        className="bp-title-field"
        value={title}
        placeholder="A short title, for example: Wide bedrooms."
        onChange={(e) => { setTitle(e.target.value); setBad(null); }}
        onKeyDown={keys}
        aria-label="title"
      />
      <textarea
        rows={Math.min(12, Math.max(3, Math.ceil(sentence.length / 52)))}
        value={sentence}
        placeholder="One plain sentence or a few, with the numbers, for example: Every bedroom is at least 3.125 m wide."
        onChange={(e) => { setSentence(e.target.value.replace(/[\r\n]+/g, " ")); setBad(null); }}
        onKeyDown={keys}
        aria-label="sentence"
      />
      {bad && <div className="bp-editor-bad">{bad}</div>}
      <div className="bp-addrow">
        <span className="st-help" title="Numbers between two pairs of stars (**2.5 m**) stay editable on their own; in a sentence without stars every number becomes one.">Say which apartments it is for, if not all. Numbers stay editable.</span>
        <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onCancel}><Icon name="x" /> Cancel</button>
        <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={() => void save()} disabled={busy || !title.trim() || !sentence.trim()}>{saveLabel}</button>
      </div>
    </div>
  );
}

/** One entry of a file: a fold row with its switch. `tag` replaces the numbers in the summary (a goal: the measure it
 *  aims at). */
function Entry({ file, it, b, flash, open, onToggle, met = null, check = null, tag }: { file: FileId; it: Item; b: BriefCtl; flash: boolean; open: boolean; onToggle: () => void; met?: { met: number; of: number } | null; check?: LineCheck | null; tag?: ReactNode }) {
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 3200);
    return () => clearTimeout(t);
  }, [confirm]);
  useEffect(() => {
    if (!open) setEditing(false);
  }, [open]);
  const v = itemView(it);
  const one = ENTRY[file].one;
  let bi = -1;
  const lock = b.running;
  const chips = rowFacts(it).chips;
  return (
    <div className={`bp-entry${it.ticked ? "" : " off"}`} data-entry={it.id ?? ""} data-changed={flash ? "" : undefined}>
      <FoldRow
        title={<>{flash && <ChangedDot title="changed by the studio agent" />}{flash ? " " : ""}<span className={`bp-title-text${v.titled ? "" : " derived"}`}>{v.title}</span></>}
        summary={tag ?? chips.join(" · ")}
        summaryOpen={tag}
        open={open}
        onOpen={onToggle}
        control={
          <label className="st-toggle bp-switch" title={it.ticked ? `On: click to switch this ${one} off` : `Off: click to switch this ${one} on`}>
            <input type="checkbox" role="switch" checked={it.ticked} disabled={lock} aria-label={`${v.title}: ${it.ticked ? "on" : "off"}`} onChange={(e) => void b.edit({ op: "tick", file, id: it.id, ticked: e.target.checked })} />
            <span className="track" />
          </label>
        }
      >
        {!editing && (
          <p className="bp-text">
            {v.segments.map((sg, i) => {
              if ("t" in sg) return <span key={i}>{sg.t}</span>;
              bi += 1;
              const index = bi;
              return <NumberChip key={`${i}:${sg.b}`} value={sg.b} disabled={lock} onSave={(x) => b.edit({ op: "bold", file, id: it.id, index, value: x })} />;
            })}
            {!v.titled && <span className="bp-untitled"> (no title of its own yet)</span>}
          </p>
        )}
        {editing && (
          <TextEditor
            title0={editSource(it).title}
            sentence0={editSource(it).sentence}
            busy={lock}
            saveLabel="Save"
            onCancel={() => setEditing(false)}
            onSave={async (title, text) => {
              const ok = await b.edit({ op: "text", file, id: it.id, title, text });
              if (ok) setEditing(false);
              return ok;
            }}
          />
        )}
        {check && <CheckBadge c={check} b={b} />}
        {it.ticked && met && <span className="bp-met">{met.of ? <><b>{met.met} of {met.of}</b> interiors meet it</> : "applies to none of the interiors"}</span>}
        <span className="bp-acts">
          {flash && <Tag tone="changed" title="Changed by the studio agent in its last answer">changed</Tag>}
          {it.origin === "own" && <Tag title={`A ${one} added in this project, not in the standard`}>own</Tag>}
          {it.origin === "changed" && <Tag title={`The standard: ${(it.master_text ?? "").replace(/\*\*/g, "")}`}>differs</Tag>}
          <span className="bp-acts-sp" />
          {!editing && (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={lock} onClick={() => setEditing(true)} title="Edit the title and the sentence"><Icon name="edit" /> 
              Edit text
            </button>
          )}
          {confirm ? (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={lock} onClick={() => void b.edit({ op: "remove", file, id: it.id })} title={`Click again to remove the ${one}`} aria-label={`confirm removing the ${one}`}><Icon name="bin" /> 
              Remove?
            </button>
          ) : (
            <IconButton icon="x" tone="danger" label={`Remove this ${one}`} disabled={lock} onClick={() => setConfirm(true)} />
          )}
        </span>
      </FoldRow>
    </div>
  );
}

function AddEntry({ file, section, b }: { file: FileId; section: string | null; b: BriefCtl }) {
  const [open, setOpen] = useState(false);
  const one = ENTRY[file].one;
  if (!open)
    return (
      <button type="button" className="st-btn st-btn--secondary st-btn--sm bp-addbtn" onClick={() => setOpen(true)} disabled={b.running} title={section ? `Add a ${one} to ${section}` : `Add a ${one}`}><Icon name="plus" /> 
        {`Add a ${one}`}
      </button>
    );
  return (
    <TextEditor
      title0=""
      sentence0=""
      busy={b.running}
      saveLabel="Add"
      onCancel={() => setOpen(false)}
      onSave={async (title, text) => {
        const ok = await b.edit({ op: "add", file, title, text, section });
        if (ok) setOpen(false);
        return ok;
      }}
    />
  );
}

/** Over a file (IN75; IN121, H355): nothing while it follows the standard; where the project differs, one plain sentence
 *  in the normal text tone, "Use the standard" (asked once), and quietly what differs and what the standard changed. */
function StandardBar({ b, file }: { b: BriefCtl; file: FileId }) {
  const [show, setShow] = useState(false);
  const [ask, setAsk] = useState(false);
  const [notes, setNotes] = useState(false);
  const st = b.view?.standard;
  const s = st?.files?.[file];
  const say = standardSentence(s, file);
  const ns = noticesOf(st, file);
  if (!say && !st?.measuring && !ns.length) return null;
  const use = () => { setAsk(false); void (s?.state === "missing" ? b.reset([file]) : b.takeOver(file)); };
  return (
    <div className="sn-standard" role="note">
      {say && (
        <p className="sn-standard-say">
          {say.text}{" "}
          {ask ? (
            <span className="bp-copy-ask">
              Replace this project's {ENTRY[file].many} with the standard? Its own version is kept in brief/.history.
              <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={use}>Use the standard</button>
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => setAsk(false)}><Icon name="check" /> Keep</button>
            </span>
          ) : (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setAsk(true)} disabled={b.running}><Icon name="reset" /> Use the standard</button>
          )}
          {s && s.state === "changed" && s.differs.length > 0 && (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setShow((x) => !x)} aria-expanded={show}><Icon name="info" /> {show ? "hide" : "what differs"}</button>
          )}
        </p>
      )}
      {show && s && (
        <ul className="sn-standard-lines" aria-label="What using the standard would change">
          {s.differs.map((c, i) => (
            <li key={`${c.id}-${c.change}-${i}`} title={[c.before && `here: ${c.before}`, c.after && `standard: ${c.after}`].filter(Boolean).join("\n").replace(/\*\*/g, "")}>{c.words}</li>
          ))}
        </ul>
      )}
      {st?.measuring && <p>The interiors are being measured in the background for the newer file.</p>}
      {ns.length > 0 && (
        <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setNotes((x) => !x)} aria-expanded={notes}><Icon name="info" /> 
          {notes ? "hide what the standard changed here" : `what the standard changed here (${ns.length})`}
        </button>
      )}
      {notes && ns.slice(0, 3).map((n, i) => (
        <p key={`${n.at}-${i}`} className="sn-standard-notice"><span className="num">{n.at.replace("T", " ")}</span> {n.line}</p>
      ))}
    </div>
  );
}

/** A paragraph between the lines; a Markdown table drawn as a table in its own box that scrolls sideways (H278). */
export function Para({ text }: { text: string }) {
  const t = tableOf(text);
  if (!t) return <p className="bp-para">{text}</p>;
  return (
    <div className="bp-table st-scroll">
      <table className="st-table">
        <thead>
          <tr>{t.head.map((c, i) => <th key={i}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, k) => (
            <tr key={k}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const isItem = (bl: Block): bl is Item => bl.kind === "item";

/** A file while its section is folded: "24 of 31 on"; null while it is not read yet. */
export function fileSummary(file: DesignFile | undefined): string | null {
  return file ? `${file.counts.ticked} of ${file.counts.total} on` : null;
}

/** Whether the studio agent changed a line of this file in its last answer (the changed mark of its section). */
export function fileTouched(file: FileId, f: DesignFile | undefined, touched: ReadonlySet<string>): boolean {
  return !!f && f.blocks.some((bl) => isItem(bl) && touched.has(changeKey(file, bl.id)));
}

/** One file of the brief as rows (see the head of this file). `tagOf` gives an entry its tag (a goal: its measure);
 *  `metBy` how many interiors meet a criterion. */
export function BriefFile({ b, file, touched, metBy = null, tagOf, opened }: { b: BriefCtl; file: FileId; touched: ReadonlySet<string>; metBy?: Record<string, { met: number; of: number }> | null; tagOf?: (it: Item) => ReactNode;
  /** the ids of the entries open at first (none by default) */
  opened?: readonly string[] }) {
  const v = b.view;
  const f = v?.files?.[file];
  const secs = useMemo(() => (f ? sections(f) : []), [f]);
  const [open, setOpen] = useState<Set<string>>(() => new Set((opened ?? []).map((id) => changeKey(file, id))));
  const [about, setAbout] = useState(false);
  if (b.error) return <div className="st-alert st-alert--warning">{b.error}</div>;
  if (!v || !f) return <p className="bp-empty">Reading the {ENTRY[file].many} ...</p>;
  const missing = (v.missing ?? []).filter((m) => m === `${file}.md`);
  const entry = (bl: Item) => (
    <Entry
      key={bl.id}
      file={file}
      it={bl}
      b={b}
      flash={touched.has(changeKey(file, bl.id))}
      open={open.has(changeKey(file, bl.id))}
      onToggle={() => setOpen((o) => toggleOpen(o, changeKey(file, bl.id)))}
      met={metBy?.[bl.id ?? ""] ?? null}
      check={file === "criteria" && bl.id ? (v.checks?.lines?.[bl.id] ?? null) : null}
      tag={tagOf?.(bl)}
    />
  );
  const blocks = (list: Block[]) => (
    <>
      {list.some(isItem) && <div className="st-rows">{list.filter(isItem).map(entry)}</div>}
      {list.map((bl, i) => (bl.kind === "para" ? <Para key={`p${i}`} text={bl.text} /> : null))}
    </>
  );
  return (
    <div className="bp-file" data-file={file}>
      <StandardBar b={b} file={file} />
      {f.intro.length > 0 && (
        <p className="bp-hint">
          {FILE_HINT[file]}
          {" · "}
          <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setAbout((x) => !x)} aria-expanded={about}><Icon name="info" /> {about ? "hide" : "about this file"}</button>
        </p>
      )}
      {about && f.intro.map((p, i) => <p key={i} className="bp-intro">{p}</p>)}
      <div className="st-rows">
        {secs.map((sec, k) => {
          const items = sec.blocks.filter(isItem);
          if (!sec.heading)
            return (
              <div key={`s${k}`} className="bp-loose">
                {blocks(sec.blocks)}
                <AddEntry file={file} section={null} b={b} />
              </div>
            );
          // a file with one group (the goals): its entries stand in the file itself, the group's name over them
          if (secs.length === 1)
            return (
              <div key={`s${k}`} className="bp-loose" data-group={sec.heading}>
                {blocks(sec.blocks)}
                {(items.length > 0 || !sec.blocks.length) && <AddEntry file={file} section={sec.heading} b={b} />}
              </div>
            );
          const on = items.filter((x) => x.ticked).length;
          const changed = items.some((x) => touched.has(changeKey(file, x.id)));
          const sum = items.length ? `${on} of ${items.length} on` : "";
          return (
            <FoldRow key={`${sec.heading}-${k}`} defaultOpen={items.some((x) => open.has(changeKey(file, x.id)))} title={<>{changed && <ChangedDot title="changed by the studio agent" />}{changed ? " " : ""}{sec.heading}</>} summary={sum} summaryOpen={sum}>
              {blocks(sec.blocks)}
              {(items.length > 0 || !sec.blocks.length) && <AddEntry file={file} section={sec.heading} b={b} />}
            </FoldRow>
          );
        })}
      </div>
      {secs.length === 0 && <AddEntry file={file} section={null} b={b} />}
      {missing.length > 0 && <div className="st-alert st-alert--warning">Missing in the folder: {missing.join(", ")}. Set the file back to the standard.</div>}
    </div>
  );
}
