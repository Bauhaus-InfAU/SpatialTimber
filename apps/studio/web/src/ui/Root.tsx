/** @jsxRuntime automatic */
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, useTexts } from "@spatialtimber/ui";
import { App } from "./App";
import { FRAME } from "../texts/frame";
// Start over (ui's template, the architect approved the design canvas 2026-12-13): the studio's opening state is what a visitor
// sees when the page first loads with no project remembered: no project open, the New project dialog. App saves the
// building's waiting change, closes the project (the browser forgets it; nothing on disk is touched) and asks this root
// to mount it anew, so every panel, selection and the undo history start as on a first load. The services and any run
// on the server go on. The header's own "Started over" note goes with the old header, so this root shows the same note
// (ui's class `st-startover-done`) over the new one.

const NOTE_MS = 2600;   // as ui's AppHeader shows its note

export function Root() {
  const t = useTexts(FRAME);      // read at the root: on a language switch the whole page below draws again (ui README, "Language")
  const [gen, setGen] = useState(0);
  const [note, setNote] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restart = useCallback(() => {
    setGen((g) => g + 1);
    setNote(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(false), NOTE_MS);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <>
      <App key={gen} onRestart={restart} />
      {note ? <div className="st-startover-done" role="status"><Icon name="check" />{t.startedOver}</div> : null}
    </>
  );
}
