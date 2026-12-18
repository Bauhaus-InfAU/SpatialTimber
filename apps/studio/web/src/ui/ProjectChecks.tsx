/** @jsxRuntime automatic */
// The verdicts of the project's tools serving a criteria line (project checks, STEP2.md 5.3, H068), shown beside the
// floorplan tools' check: in the job sheet under a plan's check and in the edit bar under its verdict. Each names the
// tool and its version ("the project's tool bedroom_size@1: met (18.75 m²)"); a tool that could not run says why in
// plain words in place of a verdict. The floorplan tools' check ("valid, target met") is never changed by them. Its
// styles (styles/ptools.css) are imported by JobSheet.tsx: this module is imported by the node tests too (hence the
// automatic JSX runtime above, which the node tests' loader needs).
import { useTexts } from "@spatialtimber/ui/lang";
import { projectTone } from "../studio/ptools";
import type { ProjectCheck } from "../studio/ptools";
import { BRIEF2 } from "../texts/brief2";
import { useServerTexts } from "../texts/server";
import { titleSaid } from "../texts/titles";

export function ProjectChecks({ checks, checking = false, error = null, where }: { checks: ProjectCheck[]; checking?: boolean; error?: string | null; where: "sheet" | "bar" }) {
  const t = useTexts(BRIEF2);
  useServerTexts();      // the line's German title comes with the server's tables
  if (!checks.length && !checking && !error) return null;
  return (
    <ul className={`pt-checks pt-${where}${checking ? " checking" : ""}`} aria-label={t.checksAria}>
      {checks.map((c, i) => (
        <li key={`${c.tool ?? "tool"}-${i}`} className={`pt-check t-${projectTone(c)}`} title={c.line.title ? t.criteriaLine(titleSaid("criterion", c.line.id, c.line.title)) : undefined}>
          {c.words}
        </li>
      ))}
      {checking && !checks.length && <li className="pt-check t-wait">{t.checkingTools}</li>}
      {error && <li className="pt-check t-off">{t.toolsFailed(error)}</li>}
    </ul>
  );
}
