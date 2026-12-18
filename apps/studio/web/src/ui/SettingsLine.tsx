/** @jsxRuntime automatic */
// The line of a change of the studio's settings under the orchestrator's reply (AP31 layer 1, EXTEND.md 1.5; H087), in
// a file of its own so the page tests render it without the chat's styles.
import { useState } from "react";
import { settingsLineEnd } from "../studio/settings";
import type { SettingsCard } from "../studio/settings";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../texts/chat";
import { COMMON } from "../texts/common";

/** A change of the studio's settings under the orchestrator's reply (EXTEND.md 1.5; H087): its line in words, then Undo,
 *  or "undone" once it is undone, or the settings changed again since (no Undo left). The words are shown as text. */
export function SettingsLine({ c, onUndo }: { c: SettingsCard; onUndo?: (id: string) => Promise<void> }) {
  const t = useTexts(CHAT), tc = useTexts(COMMON);
  const [busy, setBusy] = useState(false);
  const end = settingsLineEnd(c);
  return (
    <p className={`bc-passed bc-settings${c.undone ? " undone" : ""}`} data-settings={c.id}>
      <span className="bc-settings-text">{c.text}</span>
      {end.undo && onUndo && (
        <>
          {" "}
          <button
            type="button"
            className="sn-linkbtn bc-settings-undo"
            disabled={busy}
            title={t.putBackTitle(c.id)}
            onClick={async () => {
              setBusy(true);
              try {
                await onUndo(c.id);
              } finally {
                setBusy(false);
              }
            }}
          >
            {tc.undo}
          </button>
        </>
      )}
      {end.note && (
        <>
          {" "}
          <em className="bc-settings-note">{end.note}</em>
        </>
      )}
    </p>
  );
}
