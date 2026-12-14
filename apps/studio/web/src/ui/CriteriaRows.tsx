/** @jsxRuntime automatic */
// The criteria as rows (R15, H288; section 2 of the proposal of round 2): per criterion one row with its tick, its name,
// its numbers as chips, the sentence on a grey line (clamped to two lines) and, when the page knows it, how many of the
// interiors in use meet it; a click folds the full text out with its numbers editable (ui/BriefPanel.tsx `ItemRow`).
// The same data as the brief files and the checks hold; the room table stays a table in its own scrolling box, and the
// panel widens over the plan when dragged wider (2A). Over the rows the last criteria change and its archive count, and
// per row what enforces the line (ui/CheckBadge.tsx; IN108, H343).
import { BriefSheet } from "./BriefPanel";
import type { MetBy } from "./DesignBrief";
import type { BriefCtl } from "./useBrief";

export function CriteriaRows({ b, touched, metBy }: { b: BriefCtl; touched: Set<string>; metBy: MetBy | null }) {
  // IN108, IN109 (H343): the last criteria change and the archive check under it; the lines no check enforces yet
  const st = b.view?.checks?.state;
  const un = st?.unchecked ?? [];
  return (
    <div className="sn-criteria">
      {(st?.words || un.length > 0) && (
        <p className="sn-crit-state" data-crit-stamp={st?.stamp ?? ""}>
          {st?.words ?? ""}
          {st?.words && un.length > 0 ? ". " : ""}
          {un.length > 0 ? `${un.length} ${un.length === 1 ? "criterion" : "criteria"} not checked yet (never counted as met): ${un.map((x) => x.title ?? x.id).join(", ")}` : ""}
        </p>
      )}
      {metBy && metBy.counted > 0 && <p className="sn-quiet">Counted over the {metBy.counted} interiors in use.</p>}
      <BriefSheet b={b} files={["criteria"]} touched={touched} compact metBy={metBy?.lines ?? null} />
    </div>
  );
}
