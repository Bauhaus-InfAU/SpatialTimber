// Mock-up boards from the real package, for any app: use the guideline, do not invent it.
// Run from the hub root:   node ui/canvas/build.cjs                       (once, makes ui/canvas/out/st.css)
//                          node ui/canvas/mock.cjs <boards.tsx> <out dir>
// <boards.tsx> (in your app's folder, e.g. apps/<app>/mock/boards.tsx) default-exports an array of boards:
//   { file: "Explorer.dc.html", title: "Explorer", w: 1440, h: 900, theme?: "dark" | "light", sub?: string, pad?: number,
//     head?: boolean (a title over the board; on by itself with sub), body: <AppShell ...>...</AppShell> }
// Import the components from "@spatialtimber/ui" as the app does. Each body is rendered with react-dom/server into a
// design-canvas board (.dc.html) that links the package CSS (ds/spatialtimber/st.css, copied into <out dir>), and a
// canvas.json lays the boards out in one row. Publish <out dir>/** as project/** to your design canvas (publish_files).
// Interaction does not run on a board (no effects, no state changes): render each state you want to show as its own board.
const esbuild = require("esbuild");
const fs = require("fs"), path = require("path");
const [entry, outDir] = process.argv.slice(2);
if (!entry || !outDir) { console.error("usage: node ui/canvas/mock.cjs <boards.tsx> <out dir>"); process.exit(2); }
const D = __dirname, CSS = path.join(D, "out/st.css");
if (!fs.existsSync(CSS)) { console.error("ui/canvas/out/st.css is missing: run node ui/canvas/build.cjs first"); process.exit(2); }
const OUT = path.resolve(outDir), tmp = path.join(OUT, ".mock-bundle.cjs");
fs.mkdirSync(path.join(OUT, "ds/spatialtimber"), { recursive: true });
fs.copyFileSync(CSS, path.join(OUT, "ds/spatialtimber/st.css"));

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const page = (b, markup) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(b.title)}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="ds/spatialtimber/st.css">
</head><body>
<x-dc>
<helmet><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500;600&amp;display=swap"><style>
body{margin:0;background:#151412}
.mk-h{margin:0;font:600 25px/1.15 var(--st-sans);letter-spacing:-.02em;color:var(--st-ink)}
.mk-sub{margin:4px 0 0;font-size:13.5px;line-height:1.5;color:var(--st-gray);max-width:860px}
</style></helmet>
<div data-theme="${b.theme || "dark"}" class="st-root" style="width:${b.w}px;min-height:${b.h}px;box-sizing:border-box;padding:${b.pad ?? 0}px;display:flex;flex-direction:column;gap:20px;position:relative">
${b.head || b.sub ? `<div><h1 class="mk-h">${esc(b.title)}</h1>${b.sub ? `<p class="mk-sub">${esc(b.sub)}</p>` : ""}</div>` : ""}
<div style="position:relative;flex:1;min-height:0">${markup}</div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${b.w},"height":${b.h}}}'>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body></html>
`;

// one bundle holds the boards and react-dom/server, so both use the same React
const wrap = `import list from ${JSON.stringify(path.resolve(entry).replace(/\\/g, "/"))}; import { renderToStaticMarkup } from "react-dom/server"; export const boards = list.map((b) => ({ ...b, markup: renderToStaticMarkup(b.body), body: undefined }));`;
esbuild.build({ stdin: { contents: wrap, resolveDir: D, loader: "tsx" }, nodePaths: [path.join(D, "../../node_modules")], bundle: true, platform: "node", format: "cjs", outfile: tmp, jsx: "automatic", loader: { ".svg": "dataurl", ".png": "dataurl", ".css": "empty" }, target: "node18", logLevel: "warning", define: { "process.env.NODE_ENV": '"production"' }, tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } } }).then(() => {
  const list = require(tmp).boards;
  if (!Array.isArray(list) || !list.length) throw new Error("the entry must default-export an array of boards");
  const boards = {}, order = []; let x = 0;
  for (const b of list) {
    if (!b.file || !b.file.endsWith(".dc.html")) throw new Error(`board ${b.title}: file must end in .dc.html`);
    fs.writeFileSync(path.join(OUT, b.file), page(b, b.markup));
    boards[b.file] = { w: b.w, h: b.h, title: b.title, x, y: 0 }; order.push(b.file); x += b.w + 80;
  }
  const canvasFile = path.join(OUT, "canvas.json");
  if (fs.existsSync(canvasFile)) console.log("canvas.json kept (it may hold a layout from the canvas); new boards are not added to it");
  else fs.writeFileSync(canvasFile, JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: new Date().toISOString().slice(0, 19) + "Z" }, title: path.basename(path.dirname(path.resolve(entry))) + " mock-ups", launch: { view: "canvas" }, pages: [], boards, order, notes: {}, designSystems: [] }));
  fs.rmSync(tmp, { force: true });
  console.log(order.length, "boards in", OUT);
}).catch((e) => { console.error(e.message || e); process.exit(1); });
