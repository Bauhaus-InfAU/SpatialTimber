// The walls card of a job (step 3; STEP3.md sections 4.1, 4.3 to 4.5, W3; AP14, AP27): when a design job the architect allowed
// to move the walls between its apartments ends done with at least one option, its card appears in the chat as a
// message of the job at the job's end (placed like the tool cards). "J9 proposes new walls · F2-03, F2-04 · 2 options";
// per option a tile (the changed floor's picture, the areas after with their change, the agent's reason folded to its
// first sentence, the designs' check, "outside the mix range" where it applies; "today's walls" for an option that
// keeps them), a click on it shows the option over the plan (ui/WallsProposalLayer.tsx); "Accept B" per option and one
// "Not now". Accept makes a new subdivision from the job's (S3 from S2) and takes the option's designs; Not now changes
// nothing but the recorded choice; nothing changes before the architect's click (AR35). The same options head the job's sheet
// (`WallsOptionsBlock`). `useWallsCards` reads `walls_proposal` for every done job with `walls`.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, call } from "../api";
import type { JobView, WallsAcceptAnswer, WallsChoice, WallsLetter } from "../studio/contract";
import { afterAccept, barRows, cardActions, cardHead, normChoice, normProposal, tile, wallsCard } from "../studio/wallsProposal";
import type { ViewChoice, WallsCardModel } from "../studio/wallsProposal";
import "../styles/wallsproposal.css";
import { BigImg, Zoomable } from "./PictureZoom";

const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

/** The walls cards of the project's jobs and the architect's two clicks on them. */
export type WallsCtl = {
  cards: WallsCardModel[];
  byJob: Record<string, WallsCardModel>;
  /** the job whose card waits for the server */
  busy: string | null;
  /** per job: why the last click did not go through */
  notes: Record<string, string>;
  reload: (job?: string) => Promise<void>;
  /** Accept: the new subdivision (or the designs taken), or null with the reason in `notes` */
  accept: (job: string, option: WallsLetter) => Promise<WallsAcceptAnswer | null>;
  /** Not now: true when the choice was recorded */
  dismiss: (job: string) => Promise<boolean>;
};

/** Reads `walls_proposal` for every job that may move walls and ended done (again when it ends again); a job whose agent
 *  left no option has no card. */
export function useWallsCards(folder: string | null, jobs: JobView[]): WallsCtl {
  const [byJob, setByJob] = useState<Record<string, WallsCardModel>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const seen = useRef<Record<string, string>>({});
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const walled = useMemo(() => jobs.filter((j) => j.walls === true && j.state === "done"), [jobs]);
  const stamp = walled.map((j) => `${j.id}@${j.finished ?? ""}`).join(",");

  const load = useCallback(async (job: string) => {
    const f = folderRef.current;
    if (!f) return;
    try {
      const raw = await call<unknown>("walls_proposal", { folder: f, job });
      if (folderRef.current !== f) return;
      const c = wallsCard(normProposal(raw, f), jobsRef.current.find((j) => j.id === job) ?? null);
      setByJob((m) => {
        const next = { ...m };
        if (c) next[job] = c;
        else delete next[job];
        return next;
      });
    } catch {
      /* not a walls job after all, or the part is not on this server: no card */
    }
  }, []);

  useEffect(() => {
    setByJob({});
    setNotes({});
    seen.current = {};
  }, [folder]);
  useEffect(() => {
    for (const j of walled) {
      const key = j.finished ?? "";
      if (seen.current[j.id] === key) continue;
      seen.current[j.id] = key;
      void load(j.id);
    }
    // the stamp names every done walls job with its end
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, folder, load]);

  const reload = useCallback(async (job?: string) => {
    const ids = job ? [job] : Object.keys(seen.current);
    await Promise.all(ids.map((id) => load(id)));
  }, [load]);

  const note = (job: string, t: string | null) =>
    setNotes((n) => {
      const next = { ...n };
      if (t) next[job] = t;
      else delete next[job];
      return next;
    });

  const accept = useCallback(async (job: string, option: WallsLetter) => {
    const f = folderRef.current;
    if (!f) return null;
    setBusy(job);
    note(job, null);
    try {
      const r = await call<WallsAcceptAnswer>("walls_accept", { folder: f, job, option });
      setByJob((m) => (m[job] ? { ...m, [job]: afterAccept(m[job], option, r) } : m));
      void load(job);
      return r;
    } catch (e) {
      note(job, `Not accepted: ${errText(e)}`);
      return null;
    } finally {
      setBusy(null);
    }
  }, [load]);

  const dismiss = useCallback(async (job: string) => {
    const f = folderRef.current;
    if (!f) return false;
    setBusy(job);
    note(job, null);
    try {
      const r = await call<WallsChoice>("walls_dismiss", { folder: f, job });
      const choice = normChoice(r);
      setByJob((m) => (m[job] ? { ...m, [job]: { ...m[job], choice: choice.state === "open" ? { state: "set_aside", at: new Date().toISOString() } : choice } } : m));
      void load(job);
      return true;
    } catch (e) {
      note(job, errText(e));
      return false;
    } finally {
      setBusy(null);
    }
  }, [load]);

  const cards = useMemo(() => Object.values(byJob), [byJob]);
  return { cards, byJob, busy, notes, reload, accept, dismiss };
}

/** One option's tile: a click shows it over the plan; Accept beside it. */
function Tile({ card, letter, shown, busy, onShow, onAccept, onOpen }: {
  card: WallsCardModel;
  letter: WallsLetter;
  shown: boolean;
  busy: boolean;
  onShow: () => void;
  onAccept: () => void;
  onOpen: (sid: string) => void;
}) {
  const o = card.options.find((x) => x.option === letter)!;
  const t = tile(o);
  const act = cardActions(card).accept.find((a) => a.option === letter)!;
  return (
    <li className={`wp-tile${shown ? " on" : ""}${t.today ? " today" : ""}`}>
      <button type="button" className="wp-tile-main" onClick={onShow} title={`${t.line}: show it over the plan`} aria-pressed={shown}>
        <span className="wp-pic">
          {t.picture ? <img src={t.picture} alt={`Option ${letter}: the changed floor`} /> : <span className="wp-pic-none">{t.today ? "walls as today" : "no picture"}</span>}
          <span className="wp-letter">{letter}</span>
        </span>
        <span className="wp-tile-body">
          {t.today ? (
            <span className="wp-today">today's walls</span>
          ) : (
            <span className="wp-facts">
              {t.facts.map((f) => (
                <span key={f.id} className={`wp-fact${f.outside ? " out" : ""}`}>
                  <span className="i">{f.id}</span>
                  <span className="a num">{f.area}</span>
                  <span className={`d num${f.delta.startsWith("−") ? " minus" : ""}`}>{f.delta}</span>
                </span>
              ))}
            </span>
          )}
          {t.why && <span className="wp-why" title={t.whyAll ?? undefined}>{t.why}</span>}
          <span className="wp-check">{t.check}</span>
          {t.outside && <span className="wp-out">{t.outside}</span>}
        </span>
      </button>
      {act.opens ? (
        <button type="button" className="st-btn st-btn--sm st-btn--secondary wp-accept" onClick={() => onOpen(act.opens!)} title={`${act.opens} was made from these walls: open it`}>
          {act.label}
        </button>
      ) : (
        <button type="button" className="st-btn st-btn--sm st-btn--primary wp-accept" disabled={busy} onClick={onAccept} title={act.title}>
          {act.label}
        </button>
      )}
    </li>
  );
}

/** The walls card in the chat. */
export function WallsCardView({ card, ctl, shown, onShow, onAccept, onNotNow, onOpen }: {
  card: WallsCardModel;
  ctl: Pick<WallsCtl, "busy" | "notes">;
  /** the option the canvas shows now, when it shows this card's proposal */
  shown: ViewChoice | null;
  onShow: (option: ViewChoice) => void;
  onAccept: (option: WallsLetter) => void;
  onNotNow: () => void;
  onOpen: (sid: string) => void;
}) {
  const act = cardActions(card);
  const busy = ctl.busy === card.job;
  return (
    <div className={`wp-card s-${card.choice.state}`} aria-label={`Walls proposed by ${card.job}`}>
      <span className="wp-from">{card.job} · walls · from {card.from}</span>
      <p className="wp-head">{cardHead(card)}</p>
      <ul className="wp-tiles">
        {card.options.map((o) => (
          <Tile key={o.option} card={card} letter={o.option} shown={shown === o.option} busy={busy} onShow={() => onShow(o.option)} onAccept={() => onAccept(o.option)} onOpen={onOpen} />
        ))}
      </ul>
      <div className="wp-act">
        {act.status && (
          <span className="wp-status">
            {act.status}
            {act.opens && (
              <>
                {" · "}
                <button type="button" className="sn-linkbtn" onClick={() => onOpen(act.opens!)}>open</button>
              </>
            )}
          </span>
        )}
        {act.notNow && (
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={busy} onClick={onNotNow} title="Changes nothing; you can still accept an option here later">
            Not now
          </button>
        )}
      </div>
      {ctl.notes[card.job] && <p className="wp-note" role="alert">{ctl.notes[card.job]}</p>}
    </div>
  );
}

/** The options at the head of the job's sheet (STEP3.md section 4.3): per option its picture, the apartments' areas
 *  before and after with the mix range, the reasons, "Show on the canvas" and "Accept B". Its plans follow as the
 *  sheet's plan rows (an option's plan is accepted with its option). */
export function WallsOptionsBlock({ card, ctl, shown, onShow, onAccept, onOpen }: {
  card: WallsCardModel;
  ctl: Pick<WallsCtl, "busy" | "notes">;
  shown: ViewChoice | null;
  onShow: (option: ViewChoice) => void;
  onAccept: (option: WallsLetter) => void;
  onOpen: (sid: string) => void;
}) {
  const act = cardActions(card);
  const busy = ctl.busy === card.job;
  return (
    <div className="wp-sheet">
      <p className="wp-sheet-head">
        {card.options.length === 1 ? "One option" : `${card.options.length} options`} for the walls between {card.apartments.join(", ")}; each is accepted as a whole, its walls with its designs.
      </p>
      {act.status && <p className="wp-status">{act.status}</p>}
      {card.options.map((o) => {
        const t = tile(o);
        const a = act.accept.find((x) => x.option === o.option)!;
        return (
          <section key={o.option} className={`wp-opt${shown === o.option ? " on" : ""}`} aria-label={`Option ${o.option}`}>
            <div className="wp-opt-head">
              <span className="wp-letter">{o.option}</span>
              <span className="wp-opt-title">{t.today ? "today's walls" : "new walls"} · {t.check}</span>
            </div>
            {t.picture && (
              <Zoomable block="walls" className="wp-opt-zoom" item={{ caption: `Option ${o.option}: the changed floor`, lines: [`${t.today ? "today's walls" : "new walls"} · ${t.check}`, o.why], render: (f) => <BigImg src={t.picture!} alt={`Option ${o.option}: the changed floor`} frame={f} /> }}>
                <img className="wp-opt-pic" src={t.picture} alt={`Option ${o.option}: the changed floor`} />
              </Zoomable>
            )}
            {o.why && <p className="wp-opt-why">{o.why}</p>}
            <ul className="wp-rows">
              {barRows(o).map((r) => (
                <li key={r.id} className={r.outside ? "out" : ""}>
                  <span className="num">{r.text}</span>
                  {r.outside && <span className="wp-outside">outside the mix range</span>}
                  {r.changed && <span className="w">{r.changed}</span>}
                  {(r.before || r.after) && (
                    <span className="w">
                      {r.after ? `design ${r.after}` : "no design"}
                      {r.before ? `; today ${r.before}` : ""}
                    </span>
                  )}
                  {r.why && <span className="w wp-reason">{r.why}</span>}
                </li>
              ))}
            </ul>
            <div className="wp-opt-act">
              <button type="button" className="sn-linkbtn" onClick={() => onShow(o.option)}>Show on the canvas</button>
              {a.opens ? (
                <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => onOpen(a.opens!)}>{a.label}</button>
              ) : (
                <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={busy} title={a.title} onClick={() => onAccept(o.option)}>{a.label}</button>
              )}
            </div>
          </section>
        );
      })}
      {ctl.notes[card.job] && <p className="wp-note" role="alert">{ctl.notes[card.job]}</p>}
    </div>
  );
}
