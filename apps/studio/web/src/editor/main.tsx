import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The try-out page of the plan editor (EDITOR.md section 6); its styles in one sheet of its own (page.css).
import "./page.css";
import { Shell } from "./Shell";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);
