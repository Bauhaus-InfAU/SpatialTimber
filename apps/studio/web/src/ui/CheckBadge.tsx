/** @jsxRuntime automatic */
// What enforces a criteria line (IN108, H343): the standard's check, an approved project check, or nothing ("not
// checked yet"). A line without a check gets one written by a studio agent at once; while it is written the line says so,
// and when it is tried on the archive the summary shows here (how many archive interiors comply, three that do not, the
// brief's archive count with the check) with Approve and Reject. A line "not checked yet" is never counted as met.
import { useState } from "react";
import { Icon, Tag } from "@spatialtimber/ui";
import { call } from "../api";
import type { LineCheck } from "../brief/model";
import type { BriefCtl } from "./useBrief";

const KIND: Record<string, string> = {
  added: "a criterion the project added",
  reworded: "reworded: the standard's check no longer holds",
  unread: "a number the checks cannot read",
  "no tool": "no check of the tools reads it",
};

export function CheckBadge({ c, b }: { c: LineCheck; b: BriefCtl }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const p = c.pending;
  const decide = async (decision: "approve" | "reject") => {
    if (!b.folder || !p) return;
    setBusy(true);
    setErr(null);
    try {
      await call("criteria_check_decide", { folder: b.folder, check: p.id, decision });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    b.reload();
  };
  const start = async () => {
    if (!b.folder) return;
    setBusy(true);
    setErr(null);
    try {
      await call("criteria_check_start", { folder: b.folder, id: c.id });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    b.reload();
  };
  if (c.state === "standard" && !p) return null;
  const s = p?.summary;
  return (
    <div className={`bp-check s-${c.state}`} data-check-state={c.state} data-pending={p?.state ?? ""}>
      {c.state === "project" && <Tag title={`Approved project check ${c.check ?? ""}`}>project check</Tag>}
      {c.state === "none" && c.ticked && (
        <Tag tone="warn" title={c.why ?? ""}>
          not checked yet{KIND[c.kind] ? ` · ${KIND[c.kind]}` : ""}
        </Tag>
      )}
      {p?.state === "writing" && <span className="bp-check-note"><span className="bp-pulse" /> A studio agent writes the check ({p.job}) and tries it on the archive.</span>}
      {p?.state === "failed" && (
        <span className="bp-check-note bad">
          The check {p.id} did not pass: {s?.words ?? "the job failed"}{" "}
          <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={busy} onClick={() => void start()}><Icon name="refresh" /> write it again</button>
        </span>
      )}
      {p?.state === "ready" && s && (
        <div className="bp-check-sum">
          <b>{s.words}</b>
          {s.words_brief && <span>{s.words_brief}.</span>}
          {s.fails && s.fails.length > 0 && (
            <span>
              Not met, for example:{" "}
              {s.fails.map((f, i) => (
                <span key={f.id}>
                  {i > 0 ? "; " : ""}
                  <code title={f.id}>{f.id.slice(0, 12)}</code> {f.apt_type ? `(${f.apt_type}) ` : ""}{f.value}
                </span>
              ))}
            </span>
          )}
          <span className="bp-check-acts">
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={busy} onClick={() => void decide("approve")}>Approve</button>
            <button type="button" className="st-btn st-btn--sm st-btn--secondary" disabled={busy} onClick={() => void decide("reject")}><Icon name="x" /> Reject</button>
          </span>
        </div>
      )}
      {c.state === "none" && c.ticked && !p && c.id && (
        <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={busy} onClick={() => void start()}><Icon name="pen" /> write a check</button>
      )}
      {err && <span className="bp-check-note bad">{err}</span>}
    </div>
  );
}
