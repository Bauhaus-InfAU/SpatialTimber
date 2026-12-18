// The card of a tool an agent proposed for the project (DP23; STEP2.md section 5.3, WP5), shown in the chat as a message
// of its job: the title, the plain explanation, the line it serves (new or existing), the tests (the design's picture,
// the agent's value worked out by hand, the script's value), the automatic checks, the script folded; "Add to toolbox"
// and "Not now". No Add when a check failed; no review step (AP23). The architect's click adds it and the studio computes it
// for every design. Also: the script of an agent's own run, opened from the job sheet (`ScriptRun`).
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../api";
import { cardActions, cardStatus, lineWords, normToolCards, scriptFileUrl, testRows, toolTag } from "../studio/toolcard";
import type { ScriptMark, ToolCard } from "../studio/toolcard";
import "../styles/toolcard.css";
import { useSettings } from "./useSettings";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../texts/chat";

/** The project's tool cards, read again when `stamp` changes (the jobs list) and after a click. */
export function useToolCards(folder: string, stamp: unknown) {
  const [cards, setCards] = useState<ToolCard[]>([]);
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const load = useCallback(async () => {
    if (!folder) return;
    try {
      const r = await call<{ cards: unknown[] }>("tools", { folder });
      if (folderRef.current === folder) setCards(normToolCards(r));
    } catch {
      /* the toolbox part may be missing on an older server: no cards */
    }
  }, [folder]);
  useEffect(() => {
    setCards([]);
  }, [folder]);
  useEffect(() => {
    void load();
  }, [load, stamp]);
  return { cards, reload: load };
}

export function ToolCardView({ card, folder, onChanged }: { card: ToolCard; folder: string; onChanged: () => void }) {
  const S = useSettings();
  const t = useTexts(CHAT);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [checksOpen, setChecksOpen] = useState(!card.ok);
  const act = cardActions(card);
  const rows = testRows(card);
  const click = async (route: "tool_add" | "tool_dismiss") => {
    setBusy(true);
    setNote(null);
    try {
      const r = await call<{ message?: string }>(route, { folder, card: card.id });
      if (r.message) setNote(r.message);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <div className={`tc-card s-${card.state}${card.ok ? "" : " failed"}`}>
      <span className="tc-from">
        {t.toolFrom(card.id, card.job, card.job_title)}
      </span>
      <p className="tc-title">
        {t.toolFor} <b>{card.title ?? card.name}</b> <span className="tc-tag">{toolTag(card.name, card.added?.v ?? card.version)}</span>
      </p>
      {card.explains && <p className="tc-explains">{card.explains}</p>}
      <p className="tc-line">{lineWords(card)}</p>
      {rows.length > 0 && (
        <table className="tc-tests">
          <thead>
            <tr>
              <th>{t.thDesign}</th>
              <th>{t.thAgent}</th>
              <th>{t.thScript}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.design} className={r.ok ? "ok" : "off"} title={r.why ?? undefined}>
                <td className="d">
                  {r.picture ? <img src={r.picture} alt="" /> : null}
                  <span>{r.design}</span>
                </td>
                <td>{r.agent}</td>
                <td>
                  {r.script}
                  {!r.ok && <span className="tc-miss"> {t.notMet}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="sn-linkbtn" onClick={() => setChecksOpen((x) => !x)}>
        {t.checksLine(cardStatus(card), card.designs, checksOpen)}
      </button>
      {checksOpen && (
        <ul className="tc-checks">
          {card.checks.map((c) => (
            <li key={c.id} className={c.ok ? "ok" : "off"}>
              <span className="m">{t.checkOk(c.ok)}</span> {c.title}
              {c.detail && !c.ok ? <span className="w">: {c.detail}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {card.script && (
        <>
          <button type="button" className="sn-linkbtn" onClick={() => setScriptOpen((x) => !x)}>
            {t.scriptToggle(scriptOpen)}
          </button>
          {scriptOpen && <pre className="tc-script">{card.script}</pre>}
        </>
      )}
      {(act.add || act.notNow) && (
        <div className="tc-act">
          {act.add && (
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={busy} onClick={() => void click("tool_add")}
              title={t.addToolTitle(S.names.performance, S.names.tasks)}>
              {t.addToToolbox}
            </button>
          )}
          {act.notNow && (
            <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={busy} onClick={() => void click("tool_dismiss")}>
              {t.notNow}
            </button>
          )}
        </div>
      )}
      {note && <p className="tc-note">{note}</p>}
    </div>
  );
}

/** One number an agent's own script computed, with the script and its output on a click (the job sheet). */
export function ScriptRun({ m, folder, job }: { m: ScriptMark; folder: string; job: string }) {
  const t = useTexts(CHAT);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<{ script: string; output: string } | null>(null);
  useEffect(() => {
    if (!open || text || !m.ok || m.run === null) return;
    void (async () => {
      const get = async (f: "script.py" | "output.txt") => {
        try {
          const r = await fetch(scriptFileUrl(folder, job, m.name, m.run as number, f));
          return r.ok ? await r.text() : `(${r.status})`;
        } catch (e) {
          return String(e);
        }
      };
      setText({ script: await get("script.py"), output: await get("output.txt") });
    })();
  }, [open, text, m, folder, job]);
  return (
    <li className={`tc-mark${m.ok ? "" : " off"}`}>
      <span className="p">{m.plan}</span> <span className="w">{m.what}</span>: {m.words}
      {m.ok && (
        <button type="button" className="sn-linkbtn" onClick={() => setOpen((x) => !x)}>
          {t.scriptRunToggle(open)}
        </button>
      )}
      {open && text && (
        <>
          <pre className="tc-script">{text.script}</pre>
          <pre className="tc-script out">{text.output}</pre>
        </>
      )}
    </li>
  );
}
