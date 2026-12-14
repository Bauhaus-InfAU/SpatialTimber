/** @jsxRuntime automatic */
// The one brief of the project (AP10), set like a marked-up specification sheet over the canvas: the four design
// files as tabs, each tab a list of the lines' titles with their tick boxes in the margin (DP22); a click on a title
// opens the line: its sentence with the numbers as editable dimensions, and its whole text (title and sentence)
// editable; "expand all" and "collapse all" for each tab (copied from
// studio/src/ui/BriefPanel.tsx and changed here only: one brief for all apartments, no message to the designer, no copy
// between apartments; "back to the master copy" instead). Every change is written to the files at once; lines the studio
// agent changed in its last answer are highlighted. IN75 (H269): the sheet (`BriefSheet`) shows the files it is given:
// the drawer of the design knowledge goals, strategies and measures, step 1's rail the criteria; over each file the line
// whether it follows the repo's standard or was changed in the project, with the lines that differ, "take the standard
// over", and the project's notices of the standard. IN121 (H355): an entry is switched on and off by a small switch
// (IN124 3a, the off ones in muted text), the actions name what they add ("Add a goal", never "a line"), no ruled
// margin, and over a file one plain sentence only where the project differs from the standard ("Use the standard").
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ENTRY, FILE_HINT, fileLabel, rowFacts, KNOWLEDGE_FILES, changeKey, tableOf, cleanTitle, editSource, itemView, joinNumber, noticesOf, sections, setAllOpen, splitNumber, standardSentence, toggleOpen } from "../brief/model";
import type { FileId, Item, LineCheck } from "../brief/model";
import { CheckBadge } from "./CheckBadge";
import type { BriefCtl } from "./useBrief";
import { useSettings } from "./useSettings";

const X = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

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
        <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={() => void save()} disabled={busy || !title.trim() || !sentence.trim()}>{saveLabel}</button>
      </div>
    </div>
  );
}

function ItemRow({ file, it, b, flash, open, onToggle, compact = false, met = null, check = null }: { file: FileId; it: Item; b: BriefCtl; flash: boolean; open: boolean; onToggle: () => void; compact?: boolean; met?: { met: number; of: number } | null; check?: LineCheck | null }) {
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
  return (
    <li className={`bp-item${it.ticked ? " on" : ""}${flash ? " flash" : ""}${open ? " open" : ""} o-${it.origin}`}>
      {/* IN124 3a: a small switch; the off ones in muted text */}
      <label className="st-toggle bp-tick bp-switch" title={it.ticked ? `On: click to switch this ${one} off` : `Off: click to switch this ${one} on`}>
        <input type="checkbox" role="switch" checked={it.ticked} disabled={lock} aria-label={`${v.title}: ${it.ticked ? "on" : "off"}`} onChange={(e) => void b.edit({ op: "tick", file, id: it.id, ticked: e.target.checked })} />
        <span className="track" />
      </label>
      <div className="bp-body-col">
        <button type="button" className="bp-ititle" onClick={onToggle} aria-expanded={open} title={open ? "Close the details" : "Open the details"}>
          <span className={`bp-caret${open ? " open" : ""}`} aria-hidden="true">›</span>
          <span className={`bp-title-text${v.titled ? "" : " derived"}`}>{v.title}</span>
        </button>
        {compact && !open && (() => {
          const f = rowFacts(it);
          return (
            <span className="bp-row-facts" onClick={onToggle}>
              {f.chips.map((c, k) => (
                <span key={k} className="bp-chip">{c}</span>
              ))}
              <span className="bp-scope">{f.scope}</span>
            </span>
          );
        })()}
        {check && <CheckBadge c={check} b={b} />}
        {compact && it.ticked && met && (
          <span className="bp-met">{met.of ? <><b>{met.met} of {met.of}</b> interiors meet it</> : "applies to none of the interiors"}</span>
        )}
        {open && !editing && (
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
        {open && editing && (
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
      </div>
      <span className="bp-meta">
        {it.origin === "own" && <span className="bp-origin own" title={`A ${one} added in this project, not in the standard`}>own</span>}
        {it.origin === "changed" && (
          <span className="bp-origin changed" title={`The standard: ${(it.master_text ?? "").replace(/\*\*/g, "")}`}>
            changed
          </span>
        )}
        {open && !editing && (
          <button type="button" className="bp-edit" disabled={lock} onClick={() => setEditing(true)} title="Edit the title and the sentence">
            edit text
          </button>
        )}
        <button
          type="button"
          className={`bp-remove${confirm ? " confirm" : ""}`}
          disabled={lock}
          onClick={() => (confirm ? void b.edit({ op: "remove", file, id: it.id }) : setConfirm(true))}
          title={confirm ? `Click again to remove the ${one}` : `Remove this ${one}`}
          aria-label={confirm ? `confirm removing the ${one}` : `remove the ${one}`}
        >
          {confirm ? "remove?" : X}
        </button>
      </span>
    </li>
  );
}

function AddEntry({ file, section, b }: { file: FileId; section: string | null; b: BriefCtl }) {
  const [open, setOpen] = useState(false);
  const one = ENTRY[file].one;
  if (!open)
    return (
      <button type="button" className="bp-add" onClick={() => setOpen(true)} disabled={b.running} title={section ? `Add a ${one} to ${section}` : `Add a ${one}`}>
        <span>+</span> {`Add a ${one}`}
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

export function Reset({ b, files }: { b: BriefCtl; files: readonly FileId[] }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!ask) return;
    const t = setTimeout(() => setAsk(false), 5000);
    return () => clearTimeout(t);
  }, [ask]);
  return ask ? (
    <span className="bp-copy-ask">
      Replace {files.length === 1 ? "the file" : `these ${files.length} files`} with the standard?
      <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={() => { setAsk(false); void b.reset(files); }}>Replace</button>
      <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={() => setAsk(false)}>Keep</button>
    </span>
  ) : (
    <button type="button" className="sn-linkbtn" onClick={() => setAsk(true)} disabled={b.running} title="The replaced files are kept in brief/.history">
      Use the standard
    </button>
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
              <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={() => setAsk(false)}>Keep</button>
            </span>
          ) : (
            <button type="button" className="sn-linkbtn" onClick={() => setAsk(true)} disabled={b.running}>Use the standard</button>
          )}
          {s && s.state === "changed" && s.differs.length > 0 && (
            <>
              {" · "}
              <button type="button" className="sn-linkbtn quiet" onClick={() => setShow((x) => !x)} aria-expanded={show}>{show ? "hide" : "what differs"}</button>
            </>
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
        <button type="button" className="sn-linkbtn quiet" onClick={() => setNotes((x) => !x)} aria-expanded={notes}>
          {notes ? "hide what the standard changed here" : `what the standard changed here (${ns.length})`}
        </button>
      )}
      {notes && ns.slice(0, 3).map((n, i) => (
        <p key={`${n.at}-${i}`} className="sn-standard-notice"><span className="num">{n.at.replace("T", " ")}</span> {n.line}</p>
      ))}
    </div>
  );
}

/** The files `files` of the brief as tabs, each a sheet of its lines (the drawer and step 1 share it). */
/** A paragraph between the lines; a Markdown table drawn as a table in its own scrolling box (H278). */
export function Para({ text }: { text: string }) {
  const t = tableOf(text);
  if (!t) return <li className="bp-para">{text}</li>;
  return (
    <li className="bp-para bp-tablebox">
      <div className="bp-table st-scroll">
        <table>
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
    </li>
  );
}

export function BriefSheet({ b, files, touched, compact = false, metBy = null }: { b: BriefCtl; files: readonly FileId[]; touched: Set<string>; compact?: boolean; metBy?: Record<string, { met: number; of: number }> | null }) {
  const S = useSettings();
  const v = b.view;
  const tab = files.includes(b.tab) ? b.tab : files[0];
  const file = v?.files?.[tab];
  const secs = useMemo(() => (file ? sections(file) : []), [file]);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  if (b.error) return <div className="st-alert st-alert--warning">{b.error}</div>;
  if (!v) return <p className="bp-empty">Reading the {files.length === 1 ? fileLabel(files[0], S.names).toLowerCase() : S.names.knowledge} ...</p>;
  const missing = (v.missing ?? []).filter((m) => files.some((f) => m === `${f}.md`));
  return (
    <>
      {files.length > 1 && (
        <div className="st-tabs bp-tabs" role="tablist">
          {files.map((f) => {
            const c = v.files?.[f]?.counts;
            return (
              <button key={f} role="tab" aria-selected={tab === f} className={`st-tab${tab === f ? " active" : ""}`} onClick={() => b.setTab(f)}>
                {fileLabel(f, S.names)}
                {c && <span className="bp-count">{c.ticked}/{c.total}</span>}
              </button>
            );
          })}
        </div>
      )}
      <div className="bp-sheet st-scroll" role="tabpanel">
        {file && (
          <>
            <StandardBar b={b} file={tab} />
            <div className="bp-about">
              <button type="button" className="bp-about-toggle" onClick={() => setAboutOpen((x) => !x)} aria-expanded={aboutOpen}>
                <span className="bp-eyebrow">{tab === "measures" ? fileLabel("measures", S.names) : file.title}</span>
                <span className="bp-about-hint">{FILE_HINT[tab]} · {aboutOpen ? "hide" : "about this file"}</span>
              </button>
              <span className="bp-expand">
                <button type="button" className="sn-linkbtn" onClick={() => setOpen((o) => setAllOpen(o, tab, file, true))}>expand all</button>
                <button type="button" className="sn-linkbtn" onClick={() => setOpen((o) => setAllOpen(o, tab, file, false))}>collapse all</button>
              </span>
              {aboutOpen && file.intro.map((p, i) => <p key={i} className="bp-intro">{p}</p>)}
            </div>
            {secs.map((sec, k) => (
              <section key={`${sec.heading}-${k}`} className="bp-sec">
                {sec.heading && <h3 className="bp-sec-head">{sec.heading}</h3>}
                <ol className="bp-list">
                  {sec.blocks.map((bl, i) =>
                    bl.kind === "item" ? (
                      <ItemRow
                        key={bl.id}
                        file={tab}
                        it={bl}
                        b={b}
                        flash={touched.has(changeKey(tab, bl.id))}
                        open={open.has(changeKey(tab, bl.id))}
                        onToggle={() => setOpen((o) => toggleOpen(o, changeKey(tab, bl.id)))}
                        compact={compact}
                        met={metBy?.[bl.id] ?? null}
                        check={tab === "criteria" && bl.id ? (v.checks?.lines?.[bl.id] ?? null) : null}
                      />
                    ) : bl.kind === "para" ? (
                      <Para key={`p${i}`} text={bl.text} />
                    ) : null,
                  )}
                </ol>
                <AddEntry file={tab} section={sec.heading} b={b} />
              </section>
            ))}
            {secs.length === 0 && <AddEntry file={tab} section={null} b={b} />}
            {missing.length > 0 && <div className="st-alert st-alert--warning">Missing in the folder: {missing.join(", ")}. Set the file back to the standard.</div>}
          </>
        )}
      </div>
    </>
  );
}

/** The design knowledge in step 1's left bar (IN76, H272: the drawer of the brief went into the left bar): the reset of
 *  the files, a line while the studio agent answers, and the sheet of goals, strategies and measures. */
export function KnowledgeBody({ b, touched }: { b: BriefCtl; touched: Set<string> }) {
  return (
    <>
      {b.running && (
        <div className="bp-busy">
          <span className="bp-pulse" /> The studio agent is answering; your own edits wait until it has.
        </div>
      )}
      <BriefSheet b={b} files={KNOWLEDGE_FILES} touched={touched} />
    </>
  );
}
