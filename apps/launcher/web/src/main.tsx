import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@spatialtimber/ui/styles.css";
import { applyTheme } from "@spatialtimber/ui";
import { App } from "./App";

// The control panel opens expanded by default.
// TODO(ui): AppShell has no prop for a panel's opening state; this seeds the panel's stored state instead. The seed
// mark makes the change reach browsers that stored the folded panel before; after it, folding is remembered as usual.
try {
  const key = "spatialtimber.home.panel.right";
  const seed = "spatialtimber.home.panel.seed";
  if (localStorage.getItem(seed) !== "open") {
    const was = JSON.parse(localStorage.getItem(key) ?? "{}");
    localStorage.setItem(key, JSON.stringify({ width: 400, ...was, open: true }));
    localStorage.setItem(seed, "open");
  }
} catch { /* private mode: the panel starts open */ }

applyTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
