/** @jsxRuntime automatic */
// The running task as a small pill in the chat and task bar (IN82 part 5, H310; studio/talkBar.ts): a spinner, its name,
// its seconds and how many more run; a click opens the task list. The seconds come from the one shared clock
// (ui/useSecond.ts), which runs only while something counts.
import type { PillInput } from "../studio/talkBar";
import { pillOf, pillTicks } from "../studio/talkBar";
import type { Furnishing } from "./editor/EditorLayer";
import { useSecond } from "./useSecond";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../texts/chat";

export type TaskPillProps = Omit<PillInput, "furnishing"> & { furnishing: Furnishing | null; onOpen: () => void };

export function TaskPill({ run, agent, jobs, furnishing, onOpen }: TaskPillProps) {
  const t = useTexts(CHAT);
  const fu = furnishing ? { n: furnishing.apartments.length, secs: 0 } : null;
  const tick = useSecond(pillTicks({ run, agent, jobs, furnishing: fu }));
  const perfNow = tick || (typeof performance !== "undefined" ? performance.now() : 0);
  const input: PillInput = { run, agent, jobs, furnishing: furnishing ? { n: furnishing.apartments.length, secs: Math.max(0, Math.floor((perfNow - furnishing.since) / 1000)) } : null };
  const p = pillOf(input, Date.now());
  if (!p) return null;
  return (
    <button type="button" className={`sn-pill${p.spin ? " busy" : ""}`} onClick={onOpen} title={t.pillClickTitle(p.title)} aria-label={t.pillAria(p.text, p.more)}>
      {p.spin ? <i className="spin" aria-hidden="true" /> : <i className="dot" aria-hidden="true" />}
      <span className="t">{p.text}</span>
      {p.more > 0 && <span className="more">+{p.more}</span>}
    </button>
  );
}
