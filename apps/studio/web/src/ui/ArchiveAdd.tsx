/** @jsxRuntime automatic */
// Adding an interior to the archive without the chat (studio/archive.ts holds the words): the Options panel and the
// design sheet ask the server for the same card the chat posts (`archive_ask`), show its check in place (what Add
// does with each design, where it came from; Add, Not now; no tick: a look-alike is added as a near duplicate), and
// read the card while it is adding. `useArchiveStatus` says of a set of designs which are in the archive (the tags
// "new" and "in archive"); it asks once per set and again after an addition.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../api";
import { cameFrom, canAdd, cardStateText, checkBody, checkCounts, checkHeading, checkSentence, checkWords, footLine, inArchiveText, variantOf } from "../studio/archive";
import type { ArchiveCard, ArchiveStatus } from "../studio/archive";

const NONE: Record<string, ArchiveStatus> = {};
const POLL_MS = 800;
const words = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Which of `designs` are in the archive: asked once per set of designs and again after `reload`; a design is missing
 *  from `by` while the answer is not there (no tag is shown then). */
export function useArchiveStatus(folder: string | null | undefined, designs: readonly string[]): { by: Record<string, ArchiveStatus>; reload: () => void } {
  const key = [...new Set(designs)].sort().join("|");
  const want = folder && key ? `${folder}|${key}` : "";
  const [got, setGot] = useState<{ key: string; by: Record<string, ArchiveStatus> }>({ key: "", by: NONE });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!folder || !key) return;
    let off = false;
    api
      .archiveStatus(folder, key.split("|"))
      .then((r) => {
        if (!off) setGot({ key: `${folder}|${key}`, by: Object.fromEntries(r.designs.map((d) => [d.design, d])) });
      })
      .catch(() => {
        // the archive side is not reachable: no tags, no offer to add
        if (!off) setGot({ key: `${folder}|${key}`, by: NONE });
      });
    return () => {
      off = true;
    };
  }, [folder, key, again]);
  return { by: want && got.key === want ? got.by : NONE, reload: () => setAgain((n) => n + 1) };
}

export type ArchiveAsk = {
  card: ArchiveCard | null;
  busy: boolean;
  error: string | null;
  /** ask the server for the check of these designs */
  ask: (designs: string[]) => void;
  /** Add: every row that can be added, the look-alikes as near duplicates */
  add: () => void;
  /** Not now: the card is dismissed, nothing was added */
  notNow: () => void;
};

/** One check at a time for `scope` (what the check is about: an interior, a floor plan). A change of the scope lets
 *  an open check go (the card is dismissed); `onChanged` is called when an addition has ended. */
export function useArchiveAsk(folder: string | null | undefined, scope: string, onChanged: () => void): ArchiveAsk {
  const [card, setCard] = useState<ArchiveCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef({ card, folder, onChanged });
  live.current = { card, folder, onChanged };
  useEffect(() => {
    return () => {
      const c = live.current.card;
      if (c && c.state === "open" && live.current.folder) void api.archiveDismiss(live.current.folder, c.id).catch(() => undefined);
      setCard(null);
      setError(null);
      setBusy(false);
    };
  }, [folder, scope]);
  // while the card is adding it is read again until it has ended
  const adding = card?.state === "adding" ? card.id : null;
  useEffect(() => {
    if (!folder || !adding) return;
    let off = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      api
        .archiveCard(folder, adding)
        .then((r) => {
          if (off) return;
          if (r.card.state === "adding") timer = setTimeout(read, POLL_MS);
          else {
            setCard(r.card);
            live.current.onChanged();
          }
        })
        .catch((e) => {
          if (!off) setError(words(e));
        });
    };
    timer = setTimeout(read, POLL_MS);
    return () => {
      off = true;
      if (timer) clearTimeout(timer);
    };
  }, [folder, adding]);
  const run = (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    f()
      .catch((e) => setError(words(e)))
      .finally(() => setBusy(false));
  };
  return {
    card,
    busy,
    error,
    ask: (designs) => {
      if (!folder || busy) return;
      run(async () => setCard((await api.archiveAsk(folder, designs)).card));
    },
    add: () => {
      if (!folder || !card || card.state !== "open" || busy) return;
      const body = checkBody(card);
      run(async () => {
        await api.archiveConfirm(folder, body.card, body.near);
        setCard({ ...card, state: "adding" });
      });
    },
    notNow: () => {
      if (!folder || !card || busy) return;
      const c = card;
      run(async () => {
        if (c.state === "open") await api.archiveDismiss(folder, c.id);
        setCard(null);
      });
    },
  };
}

/** The check of an add card, in place: the question, what Add does with each design and where it came from, then Add
 *  and Not now; while it is adding and after, its state in words. */
export function ArchiveCheck({ a, small = false }: { a: ArchiveAsk; small?: boolean }) {
  const c = a.card;
  if (!c) return null;
  const open = c.state === "open";
  const many = c.rows.length > 1;
  const state = cardStateText(c);
  const btn = `st-btn ${small ? "st-btn--sm " : ""}`;
  return (
    <div className="sn-archadd" data-state={c.state}>
      <b className="sn-archadd-q">{open ? checkHeading(c) : many ? `${c.rows.length} interiors` : c.rows[0]?.variant}</b>
      {open && many && <span className="sn-archadd-n">{checkCounts(c)}</span>}
      {open && (
        <ul className="sn-archadd-rows" data-many={many ? "" : undefined}>
          {c.rows.map((r) => (
            <li key={r.design} data-status={r.status}>
              {many && <b>{r.variant || variantOf(r.design)} · {r.apartment}</b>}
              <span>{many ? checkWords(r) : checkSentence(r)}</span>
              <span className="sn-archadd-from">{many ? cameFrom(r) : `Where it came from: ${cameFrom(r)}.`}</span>
            </li>
          ))}
        </ul>
      )}
      {!open && state && <span className="sn-archadd-state" role="status">{state}</span>}
      {a.error && <span className="sn-archadd-err" role="alert">{a.error}</span>}
      {open && (
        <span className="st-panel-foot-acts">
          <button type="button" className={`${btn}st-btn--ghost`} disabled={a.busy} onClick={a.notNow} title="Nothing is added; the check closes">Not now</button>
          {canAdd(c) && <button type="button" className={`${btn}st-btn--primary`} disabled={a.busy} onClick={a.add} title="Add to the archive what the check lists">Add</button>}
        </span>
      )}
    </div>
  );
}

/** What the Options panel's foot is about: one interior (the tile picked, else the one in use), or the interiors in use
 *  of the floor plan (nothing selected). */
export type ArchiveFootOf =
  | { kind: "interior"; design: string; generated: boolean }
  | { kind: "plan"; id: string; designs: readonly string[] }
  | null;

/** The archive part of the Options panel's foot, or null when there is nothing to say. One interior: a line that it is
 *  not in the archive and `Add to archive`; a floor plan: how many of its interiors are new and `Add all new (N)`. The
 *  click shows the check in place of the line. */
export function useArchiveFoot(folder: string | null | undefined, of: ArchiveFootOf, by: Record<string, ArchiveStatus>, reload: () => void): ReactNode | null {
  const scope = !of ? "" : of.kind === "interior" ? `i:${of.design}` : `p:${of.id}`;
  const a = useArchiveAsk(folder, scope, reload);
  if (!of || !folder) return null;
  if (a.card)
    return (
      <div className="st-panel-foot sn-optarch">
        <ArchiveCheck a={a} />
      </div>
    );
  let text: string;
  let label: string;
  let designs: string[];
  if (of.kind === "interior") {
    const line = footLine(variantOf(of.design), by[of.design], of.generated);
    if (!line) return null;
    text = line.text;
    label = line.add ? "Add to archive" : "";
    designs = [of.design];
  } else {
    designs = of.designs.filter((d) => by[d] && !by[d].in_archive);
    if (!designs.length) return null;
    text = `${designs.length} interior${designs.length === 1 ? "" : "s"} of this floor plan ${designs.length === 1 ? "is" : "are"} new.`;
    label = `Add all new (${designs.length})`;
  }
  return (
    <div className="st-panel-foot sn-optarch">
      <span className="st-panel-foot-note">
        {text}
        {a.error && <span className="sn-archadd-err" role="alert"> {a.error}</span>}
      </span>
      {label && (
        <span className="st-panel-foot-acts">
          <button type="button" className="st-btn st-btn--secondary" disabled={a.busy} onClick={() => a.ask(designs)} title="Shows what adding would do; nothing is added before you say Add">{label}</button>
        </span>
      )}
    </div>
  );
}

/** The design sheet's archive line for one design: "In the archive" when it is there, else the one button
 *  `Add to archive`, which shows the same check in place. Nothing while it is not known, and nothing for a design
 *  without measures. */
export function SheetArchive({ folder, design, measured, status, onChanged }: { folder: string | null | undefined; design: string; measured: boolean; status: ArchiveStatus | undefined; onChanged: () => void }) {
  const a = useArchiveAsk(folder, design, onChanged);
  if (!status || !folder) return null;
  if (a.card) return <ArchiveCheck a={a} small />;
  if (status.in_archive) return <span className="sn-inarchive">{inArchiveText(status)}</span>;
  if (!measured) return null;
  const line = footLine(variantOf(design), status, false);
  if (!line?.add) return line ? <span className="sn-inarchive" title={line.text}>cannot be added to the archive</span> : null;
  return (
    <>
      <button type="button" className="st-btn st-btn--sm st-btn--secondary" disabled={a.busy} onClick={() => a.ask([design])} title="Shows what adding would do; nothing is added before you say Add">Add to archive</button>
      {a.error && <span className="sn-archadd-err" role="alert">{a.error}</span>}
    </>
  );
}
