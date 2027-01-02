# SpatialTimber User Guide

How to start the SpatialTimber demonstrator and how to use each of its tools. For colleagues who want to try the tools, show them to somebody or check a result. No programming is needed.

SpatialTimber is a research project in the Zukunft Bau programme. Its tools show how timber storeys can be added to existing roofs: from the building and its apartment mix to the rooms, the furniture and a first look at the structure.

## Where to begin

1. [Start the apps](start.md): start, stop, and what to do when something does not run.
2. [Home page](home.md): open the tools and see their state.

| Tool | What you use it for | Guide |
|---|---|---|
| Design Studio | the whole path, from a roof to a furnished and checked building | [studio.md](studio.md) (short version for now) |
| Apartment Mix | divide the floors of a building into apartments for a target mix | [mix.md](mix.md) |
| Apartment Archive | browse 1,804 designed apartments, or find one that fits your outline | [archive.md](archive.md) |
| Layout Generator | let a trained model draw room layouts into an outline | [layout.md](layout.md) |
| Furnisher | test whether the rooms of a plan can hold their furniture | [furnisher.md](furnisher.md) |
| Structure Check | estimate how hard the walls and slabs of a building work | [structure.md](structure.md) |

## The same in every tool

- **Header, right:** *Home* goes back to the home page. *How it works* explains the method, its sources and its limits in depth. *About* names the project, the team and the funding.
- **Language and light:** *EN* and *DE* switch the language, the sun symbol switches between light and dark.
- **Start over** brings a tool back to its opening state. What you drew or changed there is cleared; the tool asks first.
- **Panels:** the small arrow at the top of a side panel folds it away and opens it again. Drag the bar between a panel and the canvas to change its width.
- **Canvas:** the mouse wheel zooms at the pointer, dragging the empty canvas moves the view, *Fit* shows everything again.
- **The grid** is 0.625 m. Outlines snap to it.
- **Apartment types:** *1r* to *5r* are apartments with one to five rooms. The kitchen, the bathroom and the hall do not count as rooms.
- **Measures:** longer bars are better, unless the tool says otherwise. Click a measure to see it on the plan, and drag on its ramp to keep only a range.

The pictures show the English version in the dark theme. The yellow numbers are added for this guide and are not part of the tools.

## Something is wrong or missing

Please open an issue: https://github.com/Bauhaus-InfAU/SpatialTimber/issues/new/choose. One issue per point; a screenshot helps most.

## Keeping this guide up to date

The pictures are taken by a script from the running tools, so they can be taken again after a change: `node docs/guide/tools/shots.mjs`, or with the names of single tools, for example `node docs/guide/tools/shots.mjs mix archive`. What is photographed is listed in `tools/pictures.mjs`. Whoever changes what a visitor sees in a tool also checks that tool's page here. Each page says at its end when it was last checked.
