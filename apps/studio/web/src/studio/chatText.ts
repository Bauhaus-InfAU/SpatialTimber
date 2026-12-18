// An agent's answer in the chat, read into what the chat draws (ui/ChatText.tsx): the studio agent writes plain
// sentences (orchestrator_rules.md: "No tables, no headings"), yet marks a word in bold with `**` and lists with "- "
// or "* " at a line's start, which stood in the chat as those characters. Read here, and nothing else: `**bold**` as
// bold, lines that start with "- " or "* " as a list, paragraphs between blank lines; every other character is plain
// text (a `#`, a `|`, a backtick, an angle bracket are the letters they are). No library and no HTML: the reading
// gives pieces of text, and React draws them as text. A research document, which may hold tables and links, is drawn
// by studio/markdown.ts in the research sheet, not here.

/** A piece of a line: plain (`t`) or bold (`b`). */
export type Inline = { t: string } | { b: string };
/** A paragraph (its lines, a line break between them) or a list (its items). */
export type Block = { kind: "p"; lines: Inline[][] } | { kind: "list"; items: Inline[][] };

// `**words**`: at least one character that is no space at either end, on one line. An unmatched `**` stays as it is.
const BOLD = /\*\*(?=\S)([^\n]*?\S)\*\*/g;
const ITEM = /^[ \t]*[-*][ \t]+(\S.*)$/;

/** One line's pieces: its bold parts and the plain text between them. */
export function inlineOf(line: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of line.matchAll(BOLD)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ t: line.slice(at, i) });
    out.push({ b: m[1] });
    at = i + m[0].length;
  }
  if (at < line.length) out.push({ t: line.slice(at) });
  return out;
}

/** The answer's blocks, in their order: paragraphs between blank lines, and the runs of list lines as lists (a list
 *  ends the paragraph before it and a plain line ends the list). Empty text: no blocks. */
export function blocksOf(text: string | null | undefined): Block[] {
  const out: Block[] = [];
  let cur: Block | null = null;
  const end = () => {
    if (cur) out.push(cur);
    cur = null;
  };
  for (const raw of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/[ \t]+$/, "");
    if (!line.trim()) {
      end();
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      if (cur?.kind !== "list") {
        end();
        cur = { kind: "list", items: [] };
      }
      (cur as Extract<Block, { kind: "list" }>).items.push(inlineOf(item[1]));
    } else {
      if (cur?.kind !== "p") {
        end();
        cur = { kind: "p", lines: [] };
      }
      (cur as Extract<Block, { kind: "p" }>).lines.push(inlineOf(line));
    }
  }
  end();
  return out;
}
