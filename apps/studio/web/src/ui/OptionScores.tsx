// The three scores of one subdivision option (H274): furnishable, shape, structure, each with its reason as a title.
// Small and on its own, so the one list on the right (IN76, another round) shows it per row as it is.
import { scoreWords } from "../building/ranking";
import type { OptionScore } from "../building/ranking";

export function OptionScores({ score, rank, of }: { score: OptionScore | undefined; rank?: number; of?: number }) {
  const words = scoreWords(score);
  if (!words.length) return null;
  return (
    <span className="sd-scores" aria-label="Scores of this subdivision">
      {rank != null && (
        <span className="sd-score sd-score--rank" title={`rank ${rank} of ${of ?? "?"} by furnishable, shape and structure`}>
          #{rank}
        </span>
      )}
      {words.map((w) => (
        <span key={w.key} className={`sd-score${w.weak ? " sd-score--weak" : ""}`} title={w.title}>
          <i>{w.label}</i> <b className="num">{w.value}</b>
        </span>
      ))}
    </span>
  );
}
