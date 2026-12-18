// Start over (ui's template, 2026-12-13; ui/Root.tsx): what the header asks while a project is open (ui's
// `startOverAsk`, one sentence on what goes). With no project open the studio is at its opening state and starts over
// at once.
import { textsIn } from "@spatialtimber/ui/src/lang";
import { FRAME } from "../texts/frame";

/** The question in the language shown now. */
export const startOverAsk = (): string => textsIn(FRAME).startOverAsk;
/** The English source (texts/frame.ts), for the template's test. */
export const START_OVER_ASK = textsIn(FRAME, "en").startOverAsk;
