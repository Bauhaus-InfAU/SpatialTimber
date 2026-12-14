// Writes the design system artifact's cards (components/<Comp>/preview.html) for Start over, About with links and QR,
// How it works and the diagram language E4: `node ui/canvas/ds-previews.cjs <out dir>`. Each card carries ui's own
// stylesheets inline, dark theme as in the apps; the funder logos point at the system's assets/ files.
const fs = require("fs"), path = require("path"), esbuild = require("esbuild");
const D = __dirname, OUT = process.argv[2];
if (!OUT) { console.error("usage: node ds-previews.cjs <out dir>"); process.exit(1); }
const S = path.join(D, "../src/styles");
const css = ["tokens.css", "components.css", "theme-dark.css", "plan.css", "app.css"].map((f) => fs.readFileSync(path.join(S, f), "utf8")).join("\n")
  + `\n:root { --st-sans: "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif; --st-mono: "JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, monospace; }`
  + `\nbody { margin: 0; background: var(--st-paper); color: var(--st-ink); font-family: var(--st-sans); }`;
const LOGOS = { zukunftbau: "../../assets/zukunftbau_logo.svg", bmwsb: "../../assets/bmwsb_logo.svg" };

const META = {
  StartOver: { group: "App frame", height: 260, subtitle: "Header button; asks only while work would be lost", wrap: (h) => `<div style="padding-bottom:170px">${h}</div>` },
  AboutLinks: { group: "App frame", height: 820, subtitle: "Compact About: folds, links, a QR for every live link", wrap: (h) => `<div style="position:relative;height:820px;transform:translateZ(0)">${h}</div>` },
  QrCode: { group: "App frame", height: 260, subtitle: "Byte mode, level M, own encoder", wrap: (h) => `<div style="padding:24px;display:flex;gap:24px;align-items:center"><div style="background:#fff;padding:12px;border-radius:12px">${h}</div><p style="max-width:260px;color:var(--st-gray)">Black on white always, also in the dark theme; quiet zone 4 modules.</p></div>` },
  HowItWorks: { group: "How it works", height: 900, subtitle: "Seven sections, one content format per tool", wrap: (h) => `<div style="position:relative;height:900px;transform:translateZ(0)">${h}</div>` },
  DiagramE4: { group: "How it works", height: 820, subtitle: "Technical line, curved and open: in and out, steps, flowchart, structure", wrap: (h) => `<div style="padding:24px;background:var(--st-paper)">${h}</div>` },
};

esbuild.build({ entryPoints: [path.join(D, "ds-previews.tsx")], bundle: true, platform: "node", format: "cjs", outfile: path.join(D, "out/ds-previews.cjs"), jsx: "automatic", loader: { ".svg": "dataurl" }, target: "node18", define: { "process.env.NODE_ENV": '"production"' }, tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } } }).then(() => {
  const { cards } = require(path.join(D, "out/ds-previews.cjs"));
  for (const [name, markup] of Object.entries(cards())) {
    let h = markup;
    h = h.replace(/src="data:image\/svg\+xml[^"]*"/g, (m) => `src="${/width=&quot;336/.test(m) ? LOGOS.zukunftbau : LOGOS.bmwsb}"`);
    if (/data:image\/svg\+xml/.test(h)) console.warn(name + ": an inline svg data url is left");
    const m = META[name];
    const doc = `<!-- @dsCard group="${m.group}" height=${m.height} subtitle="${m.subtitle}" -->\n<!DOCTYPE html>\n<html data-theme="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"><style>${css}</style></head>\n<body>${m.wrap(h)}<script>document.documentElement.setAttribute("data-theme","dark")</script></body></html>\n`;
    fs.mkdirSync(path.join(OUT, name), { recursive: true });
    fs.writeFileSync(path.join(OUT, name, "preview.html"), doc);
    console.log(name, (doc.length / 1024).toFixed(0) + " KB");
  }
});
