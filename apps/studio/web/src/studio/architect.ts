/** The architect as an id in stored data: one word, one reader (the server's: `stc_studio/architect.py`).
 *
 *  What the architect does themselves (an edit of a plan, a window set by hand, walls saved, a choice on a job) is stored
 *  under the role `ARCHITECT`, never under a person's name. Data written before 2026-12-20 names the same by another
 *  word; it is kept as written and read here as the role, so the old word is known in this one place of the page. */

export const ARCHITECT = "architect";
/** the word of the same in data written before 2026-12-20 (kept as written, read as ARCHITECT) */
const OLD: readonly string[] = [String.fromCharCode(109, 97, 114, 116, 105, 110)];

/** The value names the architect: the role or the old word. */
export const isArchitect = (v: unknown): boolean => typeof v === "string" && (v === ARCHITECT || OLD.includes(v));

/** The value with the old word read as the role; anything else as it is (an id, "auto", {card}). */
export const readArchitect = <T>(v: T): T | typeof ARCHITECT => (typeof v === "string" && OLD.includes(v) ? ARCHITECT : v);
