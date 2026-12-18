// The chat lock in the header (LockButton through AppHeader's `lock`). The gallery plays the server's part: in this
// demo the PIN is 2027, three wrong tries wait 10 s (the studio's server waits about 30 s and counts it itself).
import { useEffect, useState } from "react";
import { AppHeader, Section } from "../src/index";
import type { LockState } from "../src/index";

export function LockDemo() {
  const [state, setState] = useState<LockState>("locked");
  const [wrong, setWrong] = useState(0);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  // the page's own key handler, as an app has one (the studio: Backspace takes out an apartment): it shows what reached
  // the page; while the lock is armed no digit, Backspace or Esc may arrive here
  const [page, setPage] = useState<string[]>([]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => setPage((p) => [...p.slice(-7), e.key]);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (state !== "waiting") return;
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) { setState("entering"); window.clearInterval(id); }
    }, 250);
    return () => window.clearInterval(id);
  }, [state, until]);
  const submit = (pin: string) => {
    setState("checking");
    window.setTimeout(() => {
      if (pin === "2027") { setWrong(0); setState("unlocked"); return; }
      const w = wrong + 1;
      if (w >= 3) { setWrong(0); setUntil(Date.now() + 10000); setNow(Date.now()); setState("waiting"); }
      else { setWrong(w); setState("wrong"); }
    }, 400);
  };
  return (
    <Section title="Chat lock" tag="LockButton" note={`State: ${state}. Click the lock (icon only, after About), type 2027 on the keyboard; Esc cancels; three wrong tries wait.`}>
      <div style={{ overflowX: "auto", borderRadius: 10 }}>
        <div style={{ width: 1280 }}>
          <AppHeader app="studio" onStartOver={() => {}} lock={{
            state, wait: (until - now) / 1000,
            onOpen: () => setState("entering"), onSubmit: submit,
            onCancel: () => setState("locked"), onLock: () => setState("locked"),
          }} />
        </div>
      </div>
      <p className="st-ly-note" data-lock-page>The page's own key handler got: {page.length ? page.join(" ") : "nothing yet"} <button type="button" onClick={() => setPage([])}>Clear</button></p>
    </Section>
  );
}
