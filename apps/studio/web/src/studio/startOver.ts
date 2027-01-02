// Start over (ui's template, 2026-12-13; ui/Root.tsx): what the header asks while a project is open (ui's
// `startOverAsk`, one sentence on what goes). With no project open the studio is at its opening state and starts over
// at once.
import { textsIn } from "@spatialtimber/ui/lang";
import { FRAME } from "../texts/frame";

/** The question in the language shown now. `empties`: the project has a kept start (the server's `start_state`), so
 *  Start over makes it empty again for the next visitor and opens it, in place of closing it. */
export const startOverAsk = (empties = false): string => (empties ? textsIn(FRAME).startOverEmptyAsk : textsIn(FRAME).startOverAsk);
/** The English source (texts/frame.ts), for the template's test. */
export const START_OVER_ASK = textsIn(FRAME, "en").startOverAsk;

/** The projects as the start window lists them: those with a kept start first, each group in the server's order. */
export const startsFirst = <T extends { start?: boolean }>(ps: readonly T[]): T[] => [...ps.filter((p) => p.start), ...ps.filter((p) => !p.start)];
