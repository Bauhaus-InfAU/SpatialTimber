// The studio page's own texts, English and German (ui's language mechanism: APP_RULES 26 to 32, GLOSSARY.md).
//
// How this folder is laid out, so that the areas of the page can be written side by side:
//   - one file per area, each with its own table: common.ts (COMMON: the words every area uses), frame.ts (FRAME: the
//     header's project button, the step bar, the Run button, the project dialog, the frame's notes). An area that
//     comes later adds its own file (brief.ts, canvas.ts, designs.ts, chat.ts, ...) and touches no other;
//   - server.ts shows a sentence the server sent (`said`, `saidError`) in the language shown;
//   - a table is `texts({ key: [English, German] })`; English is the source and reads as it always did, a German not
//     written yet is `null` (never a copy of the English). A sentence with a value in it is a function in both
//     languages, so each language says it whole;
//   - a component reads `const t = useTexts(FRAME)`; code outside React (the logic under src/studio, a hook's note)
//     reads `textsIn(FRAME)` at the moment it words the sentence, never once at the top of a module: a module is read
//     once, the language can change after;
//   - numbers go through `num`, lists through `list` (ui), so German gets its decimal comma and "und".
//
// tests/german.test.ts keeps it: every table of this folder has its German, and the source files listed there as done
// carry no English of their own.
//
// The logic files import ui's language mechanism from "@spatialtimber/ui/src/lang" (no components, no styles), so the
// node tests stay light.
import { texts } from "@spatialtimber/ui/src/lang";

/** The words every area uses: the generic buttons and the short states. */
export const COMMON = texts({
  ok: ["OK", "OK"],
  cancel: ["Cancel", "Abbrechen"],
  close: ["Close", "Schließen"],
  save: ["Save", "Speichern"],
  delete: ["Delete", "Löschen"],
  retry: ["Retry", "Erneut versuchen"],
  open: ["Open", "Öffnen"],
  undo: ["Undo", "Rückgängig"],
  stop: ["Stop", "Stopp"],
  working: ["Working ...", "Wird bearbeitet ..."],
});
