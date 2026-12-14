/** @jsxRuntime automatic */
// The building checks in the selection card of the site step (variant A, the project lead's pick of 2026-12-14;
// site/precheck.ts pickChecks, checkRows): every check measured as a row, a check mark or a cross (ui's Icon) and its
// words; when one fails, "Cannot be built on here" above the rows (SiteScene then shows no "Use this building").
// No three.js here, so the card's rows render in the page tests.
import { Icon } from "@spatialtimber/ui";
import { CANNOT_BUILD, checkRows } from "./precheck";
import type { PickCheck } from "./precheck";

export function SelectionChecks({ checks }: { checks: readonly PickCheck[] }) {
  const { refused, rows } = checkRows(checks);
  if (!rows.length) return null;
  return (
    <>
      {refused && <span className="ss-no" role="alert">{CANNOT_BUILD}</span>}
      <ul className="ss-checks" aria-label="Building checks">
        {rows.map((c) => (
          <li key={c.key} className={c.ok ? "ok" : "no"} data-check={c.key}>
            <Icon name={c.ok ? "check" : "x"} />
            <span>{c.words}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
