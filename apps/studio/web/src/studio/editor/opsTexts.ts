// The editor's logic words (texts/editorOps.ts) in the language shown, or in one asked for: a step's words are kept
// with the draft and the saved design, so they are written in English whatever the page shows, with the German beside
// them (`history.push`), and each reader shows its own language. `inLang` runs a wording function in one language; the
// editor's modules read their texts through `opsTexts`, so every sentence a step's words are made of follows it.
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { EDITOR_OPS } from "../../texts/editorOps";

let asked: Lang | null = null;

/** The editor's logic texts: in the language `inLang` asks for while it runs, else in the language shown. */
export const opsTexts = () => textsIn(EDITOR_OPS, asked ?? getLang());
/** The language the editor's words are written in now (`inLang`'s, else the one shown). */
export const opsLang = (): Lang => asked ?? getLang();

/** `f` with the editor's logic words in language `l` (nested calls keep the outer language on return). */
export function inLang<T>(l: Lang, f: () => T): T {
  const was = asked;
  asked = l;
  try {
    return f();
  } finally {
    asked = was;
  }
}

/** A stored step's words in the language shown: its German when the page shows German and the step holds it (steps
 *  stamped since 2026-12-18), else its `words` (English; a step stamped before holds the language shown then). */
export function stepShown(o: { words?: unknown; words_de?: unknown } | null | undefined, l: Lang = getLang()): string | undefined {
  if (!o) return undefined;
  if (l === "de" && typeof o.words_de === "string" && o.words_de) return o.words_de;
  return typeof o.words === "string" ? o.words : undefined;
}
