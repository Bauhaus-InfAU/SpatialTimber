/** @jsxRuntime automatic */
// The lines of the studio's parts about a plan (EXTEND.md 3.4, E0; studio/planFlags.ts), shown beside the tools' check:
// in the job sheet under a plan's check, in an apartment's designs list under its row, in the edit bar under its
// verdict. Red for a line that counts against the plan, grey for information; the check's words stay the tools'. Its
// styles (styles/planflags.css) are imported by JobSheet.tsx: this module is imported by the node tests too (hence the
// automatic JSX runtime above).
import { useTexts } from "@spatialtimber/ui/lang";
import type { PlanFlag } from "../studio/planFlags";
import { DESIGNS } from "../texts/designs";
import { useSaid } from "../texts/server";

export function PlanFlags({ flags, where }: { flags: readonly PlanFlag[]; where: "sheet" | "list" | "bar" }) {
  const t = useTexts(DESIGNS);
  const say = useSaid();
  if (!flags.length) return null;
  return (
    <ul className={`pf-flags pf-${where}`} aria-label={t.flagsAria}>
      {flags.map((f, i) => (
        <li key={`${f.part}-${i}`} className={`pf-flag t-${f.tone}`} title={f.part ? t.fromPart(f.part) : undefined}>
          {say(f.words, f.words_code)}
        </li>
      ))}
    </ul>
  );
}
