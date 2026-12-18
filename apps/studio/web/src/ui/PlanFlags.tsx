/** @jsxRuntime automatic */
// The lines of the studio's parts about a plan (EXTEND.md 3.4, E0; studio/planFlags.ts), shown beside the tools' check:
// in the job sheet under a plan's check, in an apartment's designs list under its row, in the edit bar under its
// verdict. Red for a line that counts against the plan, grey for information; the check's words stay the tools'. Its
// styles (styles/planflags.css) are imported by JobSheet.tsx: this module is imported by the node tests too (hence the
// automatic JSX runtime above).
import type { PlanFlag } from "../studio/planFlags";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

export function PlanFlags({ flags, where }: { flags: readonly PlanFlag[]; where: "sheet" | "list" | "bar" }) {
  const t = useTexts(CANVAS);
  if (!flags.length) return null;
  return (
    <ul className={`pf-flags pf-${where}`} aria-label={t.planFlagsAria}>
      {flags.map((f, i) => (
        <li key={`${f.part}-${i}`} className={`pf-flag t-${f.tone}`} title={f.part ? t.planFlagFrom(f.part) : undefined}>
          {f.words}
        </li>
      ))}
    </ul>
  );
}
