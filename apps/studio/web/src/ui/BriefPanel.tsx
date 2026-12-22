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
import { ChangedDot, FoldRow, Icon, IconButton, Tag, useTexts } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF } from "../texts/brief";
import { COMMON } from "../texts/common";
import { useSaid, useServerTexts } from "../texts/server";
import { entryTitle, nameSaid } from "../texts/titles";
import { cellSaid, paraSaid, sentenceSaid } from "../texts/long";
import { FILE_HINT, rowFacts, segmentsOf, changeKey, tableOf, cleanTitle, editSource, itemView, joinNumber, noticesOf, sections, splitNumber, standardSentence, toggleOpen } from "../brief/model";
import type { Block, DesignFile, FileId, Item, LineCheck } from "../brief/model";
import { noticeSaid } from "../brief/notice";
import { CheckBadge } from "./CheckBadge";
import type { BriefCtl } from "./useBrief";

/** A number in bold, shown as a dimension; a click turns it into a field (Enter or leaving it saves, Escape cancels). */
function NumberChip({ value, shown = value, disabled, onSave }: { value: string;
  /** the number as it reads in the sentence shown (a German sentence writes "3,75 m"); the field edits `value`, the file's */
  shown?: string; disabled: boolean; onSave: (v: string) => Promise<boolean> }) {
  const t = useTexts(BRIEF);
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
          aria-label={t.newValueFor(value)}
        />
        {parts?.post}
      </span>
    );
  }
  return (
    <button type="button" className="bp-num" onClick={start} disabled={disabled} title={disabled ? shown : t.clickToChange(shown)}>
      {shown}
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
  const t = useTexts(BRIEF), tc = useTexts(COMMON);
  const [title, setTitle] = useState(title0);
  const [sentence, setSentence] = useState(sentence0);
  const [bad, setBad] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const save = async () => {
    const ct = cleanTitle(title);
    if ("error" in ct) return setBad(ct.error);
    if (!sentence.trim()) return setBad(textsIn(BRIEF).writeSentence);
    if (/<!--|-->/.test(sentence)) return setBad(textsIn(BRIEF).noCommentMarks);
    if (await onSave(ct.ok, sentence.trim())) setBad(null);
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
        placeholder={t.titlePlaceholder}
        onChange={(e) => { setTitle(e.target.value); setBad(null); }}
        onKeyDown={keys}
        aria-label={t.titleAria}
      />
      <textarea
        rows={Math.min(12, Math.max(3, Math.ceil(sentence.length / 52)))}
        value={sentence}
        placeholder={t.sentencePlaceholder}
        onChange={(e) => { setSentence(e.target.value.replace(/[\r\n]+/g, " ")); setBad(null); }}
        onKeyDown={keys}
        aria-label={t.sentenceAria}
      />
      {bad && <div className="bp-editor-bad">{bad}</div>}
      <div className="bp-addrow">
        <span className="st-help" title={t.starsTitle}>{t.sayWhich}</span>
        <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onCancel}><Icon name="x" /> {tc.cancel}</button>
        <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={() => void save()} disabled={busy || !title.trim() || !sentence.trim()}>{saveLabel}</button>
      </div>
    </div>
  );
}

/** One entry of a file: a fold row with its switch. `tag` replaces the numbers in the summary (a goal: the measure it
 *  aims at). */
function Entry({ file, it, b, flash, open, onToggle, met = null, check = null, tag }: { file: FileId; it: Item; b: BriefCtl; flash: boolean; open: boolean; onToggle: () => void; met?: { met: number; of: number } | null; check?: LineCheck | null; tag?: ReactNode }) {
  const t = useTexts(BRIEF), tc = useTexts(COMMON);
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
  // the title in the language shown (texts/titles.ts); the editor below keeps the title as the file has it
  const title = entryTitle(file, it, v.title);
  const metWords = met ? t.metBy(met.met, met.of) : null;
  let bi = -1;
  const lock = b.running;
  // the sentence in the language shown (texts/long.ts): German while it is the standard's, its numbers the line's own.
  // Its bold pieces stand in the file's order, so the n-th is the file's n-th number, which is what a chip edits.
  const own = v.segments.flatMap((g) => ("b" in g ? [g.b] : []));
  const said = sentenceSaid(file, it.id, v.sentence);
  const german = said !== v.sentence;
  const segments = german ? segmentsOf(said) : v.segments;
  const chips = german ? segments.flatMap((g) => ("b" in g ? [g.b] : [])) : rowFacts(it).chips;
  return (
    <div className={`bp-entry${it.ticked ? "" : " off"}`} data-entry={it.id ?? ""} data-changed={flash ? "" : undefined}>
      <FoldRow
        title={<>{flash && <ChangedDot title={t.changedByAgent} />}{flash ? " " : ""}<span className={`bp-title-text${v.titled ? "" : " derived"}`}>{title}</span></>}
        summary={tag ?? chips.join(" · ")}
        summaryOpen={tag}
        open={open}
        onOpen={onToggle}
        control={
          <label className="st-toggle bp-switch" title={t.switchTitle(file, it.ticked)}>
            <input type="checkbox" role="switch" checked={it.ticked} disabled={lock} aria-label={t.switchAria(title, it.ticked)} onChange={(e) => void b.edit({ op: "tick", file, id: it.id, ticked: e.target.checked })} />
            <span className="track" />
          </label>
        }
      >
        {!editing && (
          <p className="bp-text">
            {segments.map((sg, i) => {
              if ("t" in sg) return <span key={i}>{sg.t}</span>;
              bi += 1;
              const index = bi;
              return <NumberChip key={`${i}:${sg.b}`} value={own[index] ?? sg.b} shown={sg.b} disabled={lock} onSave={(x) => b.edit({ op: "bold", file, id: it.id, index, value: x })} />;
            })}
            {!v.titled && <span className="bp-untitled">{t.noOwnTitle}</span>}
          </p>
        )}
        {editing && (
          <TextEditor
            title0={editSource(it).title}
            sentence0={editSource(it).sentence}
            busy={lock}
            saveLabel={tc.save}
            onCancel={() => setEditing(false)}
            onSave={async (title, text) => {
              const ok = await b.edit({ op: "text", file, id: it.id, title, text });
              if (ok) setEditing(false);
              return ok;
            }}
          />
        )}
        {check && <CheckBadge c={check} b={b} />}
        {it.ticked && met && metWords && <span className="bp-met">{met.of ? <><b>{metWords[0]}</b>{metWords[1]}</> : t.metByNone}</span>}
        <span className="bp-acts">
          {flash && <Tag tone="changed" title={t.changedTitle}>{t.changed}</Tag>}
          {it.origin === "own" && <Tag title={t.ownTitle(file)}>{t.own}</Tag>}
          {it.origin === "changed" && <Tag title={t.differsTitle((it.master_text ?? "").replace(/\*\*/g, ""))}>{t.differs}</Tag>}
          <span className="bp-acts-sp" />
          {!editing && (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={lock} onClick={() => setEditing(true)} title={t.editTextTitle}><Icon name="edit" />
              {t.editText}
            </button>
          )}
          {confirm ? (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={lock} onClick={() => void b.edit({ op: "remove", file, id: it.id })} title={t.removeAgainTitle(file)} aria-label={t.removeConfirmAria(file)}><Icon name="bin" />
              {t.removeAsk}
            </button>
          ) : (
            <IconButton icon="x" tone="danger" label={t.removeThis(file)} disabled={lock} onClick={() => setConfirm(true)} />
          )}
        </span>
      </FoldRow>
    </div>
  );
}

/** `section`: the group's heading as the file has it (what the server adds the line under); its name is shown in the
 *  language shown. */
function AddEntry({ file, section, b }: { file: FileId; section: string | null; b: BriefCtl }) {
  const t = useTexts(BRIEF);
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="st-btn st-btn--secondary st-btn--sm bp-addbtn" onClick={() => setOpen(true)} disabled={b.running} title={section ? t.addTo(file, nameSaid("briefgroup", section)) : t.addA(file)}><Icon name="plus" />
        {t.addA(file)}
      </button>
    );
  return (
    <TextEditor
      title0=""
      sentence0=""
      busy={b.running}
      saveLabel={t.add}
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
  const t = useTexts(BRIEF), say0 = useSaid(), lang = useServerTexts();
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
              {t.replaceAsk(file)}
              <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={use}>{t.useStandard}</button>
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => setAsk(false)}><Icon name="check" /> {t.keep}</button>
            </span>
          ) : (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setAsk(true)} disabled={b.running}><Icon name="reset" /> {t.useStandard}</button>
          )}
          {s && s.state === "changed" && s.differs.length > 0 && (
            <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setShow((x) => !x)} aria-expanded={show}><Icon name="info" /> {show ? t.hide : t.whatDiffers}</button>
          )}
        </p>
      )}
      {show && s && (
        <ul className="sn-standard-lines" aria-label={t.whatUseChanges}>
          {s.differs.map((c, i) => (
            <li key={`${c.id}-${c.change}-${i}`} title={t.hereAndStandard(c.before, c.after).replace(/\*\*/g, "")}>{say0(c.words, c.words_code)}</li>
          ))}
        </ul>
      )}
      {st?.measuring && <p>{t.measuringNewer}</p>}
      {ns.length > 0 && (
        <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setNotes((x) => !x)} aria-expanded={notes}><Icon name="info" />
          {notes ? t.hideStandardChanges : t.standardChanges(ns.length)}
        </button>
      )}
      {notes && ns.slice(0, 3).map((n, i) => (
        <p key={`${n.at}-${i}`} className="sn-standard-notice"><span className="num">{n.at.replace("T", " ")}</span> {noticeSaid(n, lang)}</p>
      ))}
    </div>
  );
}

/** A paragraph between the lines; a Markdown table drawn as a table in its own box that scrolls sideways (H278). */
export function Para({ text, file }: { text: string;
  /** the file the paragraph stands in: its German is found among that file's paragraphs (texts/long.ts) */
  file?: FileId }) {
  const t = tableOf(text);
  if (!t) return <p className="bp-para">{file ? paraSaid(file, "paras", text) : text}</p>;
  return (
    <div className="bp-table st-scroll">
      <table className="st-table">
        <thead>
          <tr>{t.head.map((c, i) => <th key={i}>{cellSaid(c)}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, k) => (
            <tr key={k}>{r.map((c, i) => <td key={i}>{cellSaid(c)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const isItem = (bl: Block): bl is Item => bl.kind === "item";

/** A file while its section is folded: "24 of 31 on"; null while it is not read yet. */
export function fileSummary(file: DesignFile | undefined): string | null {
  return file ? textsIn(BRIEF).onOf(file.counts.ticked, file.counts.total) : null;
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
  const t = useTexts(BRIEF);
  useServerTexts();      // the titles' German comes with the server's tables: drawn again once they are in
  const v = b.view;
  const f = v?.files?.[file];
  const secs = useMemo(() => (f ? sections(f) : []), [f]);
  const [open, setOpen] = useState<Set<string>>(() => new Set((opened ?? []).map((id) => changeKey(file, id))));
  const [about, setAbout] = useState(false);
  if (b.error) return <div className="st-alert st-alert--warning">{b.error}</div>;
  if (!v || !f) return <p className="bp-empty">{t.reading(file)}</p>;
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
      {list.map((bl, i) => (bl.kind === "para" ? <Para key={`p${i}`} text={bl.text} file={file} /> : null))}
    </>
  );
  return (
    <div className="bp-file" data-file={file}>
      <StandardBar b={b} file={file} />
      {f.intro.length > 0 && (
        <p className="bp-hint">
          {FILE_HINT[file]}
          {" · "}
          <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setAbout((x) => !x)} aria-expanded={about}><Icon name="info" /> {about ? t.hide : t.aboutFile}</button>
        </p>
      )}
      {about && f.intro.map((p, i) => <p key={i} className="bp-intro">{paraSaid(file, "intro", p)}</p>)}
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
          const sum = items.length ? t.onOfShort(on, items.length) : "";
          return (
            <FoldRow key={`${sec.heading}-${k}`} defaultOpen={items.some((x) => open.has(changeKey(file, x.id)))} title={<>{changed && <ChangedDot title={t.changedByAgent} />}{changed ? " " : ""}{nameSaid("briefgroup", sec.heading)}</>} summary={sum} summaryOpen={sum}>
              {blocks(sec.blocks)}
              {(items.length > 0 || !sec.blocks.length) && <AddEntry file={file} section={sec.heading} b={b} />}
            </FoldRow>
          );
        })}
      </div>
      {secs.length === 0 && <AddEntry file={file} section={null} b={b} />}
      {missing.length > 0 && <div className="st-alert st-alert--warning">{t.missingInFolder(missing.join(", "))}</div>}
    </div>
  );
}
