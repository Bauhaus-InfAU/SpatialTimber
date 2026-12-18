import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The try-out page of the plan editor (EDITOR.md section 6); its styles in one sheet of its own (page.css).
import "./page.css";
import { fixLang } from "@spatialtimber/ui/src/lang";
import { Shell } from "./Shell";

fixLang("en");   // English only, as the studio's page (src/main.tsx), until the studio's German is in (2026-12-18)
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);
