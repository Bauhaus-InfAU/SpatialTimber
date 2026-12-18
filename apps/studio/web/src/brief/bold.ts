// The bold pieces of a line of the brief: its title and its numbers (DP22). Split from brief/model.ts so that a tool
// outside the page (tools/mockApi.ts, read by the build configuration) takes this rule without the page's texts.

const TITLE_RE = /^\*\*((?=[^*]*[\p{L}\p{Nl}\p{No}])[^*]*[.?!])\*\*[ \t]*/u;
export const BOLD_RE = /\*\*([^*]+)\*\*/g;

/** The title of a line's text (or null) and the sentence after it. */
export function splitTitle(text: string): { title: string | null; sentence: string } {
  const m = TITLE_RE.exec(text ?? "");
  return m ? { title: m[1].trim(), sentence: text.slice(m[0].length) } : { title: null, sentence: text ?? "" };
}

/** The text after changing the `index`-th bold piece of the sentence (the title is never a number); null when there is
 * no such piece. The server's `set_bold` does the same on the file. */
export function setNumber(text: string, index: number, value: string): string | null {
  const { sentence } = splitTitle(text);
  const head = text.slice(0, text.length - sentence.length);
  let i = -1;
  let hit = false;
  const s = sentence.replace(BOLD_RE, (m) => {
    i += 1;
    if (i !== index) return m;
    hit = true;
    return `**${value}**`;
  });
  return hit ? head + s : null;
}
