/** @jsxRuntime automatic */
// An agent's answer as the chat draws it (studio/chatText.ts reads it): bold words, lists and paragraphs, every
// piece a text node of React, so whatever the answer holds is shown as its letters and never runs.
import { Fragment } from "react";
import { blocksOf } from "../studio/chatText";
import type { Inline } from "../studio/chatText";

const pieces = (xs: Inline[]) => xs.map((x, i) => ("b" in x ? <b key={i}>{x.b}</b> : <Fragment key={i}>{x.t}</Fragment>));

/** `muted`: the words of a turn still running (the chat's live lines). */
export function ChatText({ text, muted }: { text: string; muted?: boolean }) {
  const cls = `bc-reply${muted ? " muted" : ""}`;
  return (
    <>
      {blocksOf(text).map((b, i) =>
        b.kind === "list" ? (
          <ul key={i} className={`${cls} bc-list`}>
            {b.items.map((it, k) => <li key={k}>{pieces(it)}</li>)}
          </ul>
        ) : (
          <p key={i} className={cls}>
            {b.lines.map((ln, k) => <Fragment key={k}>{k > 0 ? "\n" : null}{pieces(ln)}</Fragment>)}
          </p>
        ),
      )}
    </>
  );
}
