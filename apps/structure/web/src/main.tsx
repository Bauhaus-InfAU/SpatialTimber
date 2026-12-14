import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@spatialtimber/ui/styles.css";
import "./app.css";
import { applyTheme } from "@spatialtimber/ui";
import { App } from "./App";

applyTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);