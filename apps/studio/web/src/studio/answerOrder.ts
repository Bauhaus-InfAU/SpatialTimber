// H372: answers taken in the order their questions were sent. The page asks the server for the same thing again and
// again (the designs of the subdivision after a job ends, after the fill ends, after an accept; the steps' state every
// 2 s while a run works), and the server answers each one in its own time: a question sent before the fill put its
// designs in use can be answered after one sent later (the designs route reads the designs first, then draws them; with
// eleven drawings to make, the older answer, which saw none in use, came last). Taken as it came, the older answer
// replaced the newer one, and the page said "0 of 12 placed" until the next question, at the end of Walls.
// The rule: an answer is taken unless an answer to a question sent later has been taken already. A newer answer that is
// still on its way does not hold an older one back (with a poll every 2 s and answers slower than that, waiting for the
// newest would never take any).

export type AnswerOrder = {
  /** a question is sent: its number */
  send: () => number;
  /** its answer came: take it (true) or drop it, an answer to a later question has been taken already (false) */
  take: (n: number) => boolean;
  /** another subject (another subdivision): every answer on its way is dropped */
  reset: () => void;
};

export function answerOrder(): AnswerOrder {
  let sent = 0;
  let taken = 0;
  return {
    send: () => ++sent,
    take: (n) => {
      if (n <= taken) return false;
      taken = n;
      return true;
    },
    reset: () => {
      taken = sent;
    },
  };
}

/** H372: a read asked for at a moment (its number `need`, 0: none asked) is in once the highest answered reaches it. */
export const readIn = (need: number, settled: number): boolean => need <= 0 || settled >= need;
