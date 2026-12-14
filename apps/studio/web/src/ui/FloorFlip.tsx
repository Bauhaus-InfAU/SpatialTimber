/** @jsxRuntime automatic */
// The score card over the plan while Floor scores its options (H371, the architect's pick C): the option the canvas shows now
// with its own numbers as the server sent them (furnishable, shape, structure; "..." for a score still to come), a
// short bar under each, and the count of the scoring. When every score is in, the card names the best and why for
// the rest before Floor takes it (`studio/scoringLive.ts`). Each new option flips the card in (a CSS animation keyed by
// the option), nothing else moves.
import { memo } from "react";
import type { FlipCard } from "../studio/scoringLive";

function FloorFlipDrawn({ card, mode, count, why, taking = false }: { card: FlipCard; mode: "scoring" | "best"; count: string; why: string | null; taking?: boolean }) {
  return (
    <div className={`sn-flip m-${mode}`} role="status" aria-live="off" aria-label={mode === "best" ? "The best floor plan" : "The floor plan scored now"} data-key={card.key}>
      <p className="hd">{mode === "best" ? (taking ? "taking the best" : "selecting the best") : count}</p>
      <div className="cd" key={`${mode}|${card.key}`}>
        <p className="ky">
          <b>{card.key}</b>
          <span>{card.rank ?? card.head}</span>
        </p>
        <ul>
          {card.parts.map((p) => (
            <li key={p.key} className={p.waiting ? "wait" : ""}>
              <span className="l">{p.label}</span>
              <span className="v">{p.value}</span>
              <span className="b" aria-hidden="true">
                <i style={{ width: `${Math.round(Math.max(0, Math.min(1, p.frac ?? 0)) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
        {why && <p className="why">{why}</p>}
      </div>
    </div>
  );
}

export const FloorFlip = memo(FloorFlipDrawn);
