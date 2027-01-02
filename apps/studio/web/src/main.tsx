import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Her stylesheet first (the canvas classes), then the shared look of the demo apps (@spatialtimber/ui, request Q4: its
// tokens, the frame's and the header's classes, the components, the dark theme's tokens and the plan colours), then the
// studio's own (copied from the old studio's src/styles) and the rebuilt studio's. The ui's sheets are taken one by one, not its
// styles.css: that one also brings its web fonts, which the studio does not take (the studio's type stays as it was).
// The frame's sheet (app.css) comes before the components so the body keeps the components' type size.
import "./styles/engine.css";   // her sheet, in the cascade layer "engine" so its bare element rules never beat ui or the studio
import "@spatialtimber/ui/src/styles/tokens.css";
import "@spatialtimber/ui/src/styles/app.css";
import "@spatialtimber/ui/src/styles/components.css";
import "@spatialtimber/ui/src/styles/theme-dark.css";
import "@spatialtimber/ui/src/styles/plan.css";
import "./styles/studio.css";
import "./styles/brief.css";
import "./styles/design.css";
import "./styles/table.css";
import "./styles/editor.css";
import "./styles/research.css";   // the research sheet (AP69, H167)
import "./styles/steps.css";   // the step bar and the panel of steps 3 and 4 (T022, H226)
import "./styles/round2.css";   // the layout of review round 2: the bar, the two panels, the chat line (IN79, H288)
import "./styles/theme.css";   // the dark theme (default) and the light one (IN79, H288)
import "./styles/ribbon.css";   // the ribbon: the steps as linked functions (IN83, H316)
import "./styles/options.css";   // Options over the plan (IN83, H316)
import "./styles/brieftab.css";   // the brief holds the building: the Brief button, the Building tab (IN88, H320)
import "./styles/layers.css";   // the building's layers: the Building tab's rows and the layer over the plan (IN93, H328)
import "./styles/pipeline.css";   // the one-button pipeline: step bar, settings cards, Run (T028, H341)
import "./styles/runstage.css";   // what the canvas shows while a step of a Run works (T028, H352)
import "./styles/briefui.css";   // the Design Brief in one visual language: the tabs' entries, switches, standard sentence (IN121, H355)
import "./styles/stepbar.css";   // D3 round 1: the project button, the step bar in clay with the Run block, the switches
import "./styles/panels.css";   // D3 round 2: the Design Brief and Performance panels, the generator's steppers
import "./styles/caution.css";   // 2026-12-15: the studio's lines in ui's caution colour (an outline too large, storeys over 5)
import { applyTheme as uiApplyTheme } from "@spatialtimber/ui";
import { applyTheme, readTheme } from "./studio/theme";
import { reportHoldUrl } from "./studio/urls";
import { Root } from "./ui/Root";

applyTheme(readTheme());
uiApplyTheme(readTheme());   // the shared header's own key holds the studio's theme too (request Q4)

// two pages beside the studio, for the report's PDF (report/PrintPage.tsx): the sheets alone, which the server's Edge prints, and
// what a new tab shows until the file is there. The first asks at once for the picture that holds its loading.
const asked = new URLSearchParams(window.location.search);
const report = asked.get("report"), id = asked.get("id") ?? "";
if (report === "print") {
  new Image().src = reportHoldUrl(id);
  applyTheme("light");
}
const root = createRoot(document.getElementById("root")!);
if (report === "print" || report === "wait")
  void import("./report/PrintPage").then(({ PrintPage, WaitPage }) => root.render(report === "print" ? <PrintPage id={id} /> : <WaitPage />));
else
  root.render(
    <StrictMode>
      <Root />
    </StrictMode>,
  );
