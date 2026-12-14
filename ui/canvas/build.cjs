const esbuild = require("esbuild");
const fs = require("fs"), path = require("path");
const D = __dirname, S = path.join(__dirname, "../src/styles/");
const shim = { name: "react-global", setup(b) {
  b.onResolve({ filter: /^react(\/jsx-runtime|\/jsx-dev-runtime)?$|^react-dom(\/client)?$/ }, (a) => ({ path: a.path, namespace: "rg" }));
  b.onLoad({ filter: /.*/, namespace: "rg" }, (a) => {
    if (a.path.startsWith("react-dom")) return { contents: "module.exports = window.ReactDOM;", loader: "js" };
    if (a.path.includes("jsx")) return { contents: `const R = window.React; function mk(t,p,k){const {children,...r}=p||{}; if(k!==undefined) r.key=k; return children===undefined?R.createElement(t,r):R.createElement(t,r,children);} function mks(t,p,k){const {children,...r}=p||{}; if(k!==undefined) r.key=k; return R.createElement(t,r,...(children||[]));} module.exports={jsx:mk,jsxs:mks,jsxDEV:mk,Fragment:R.Fragment};`, loader: "js" };
    return { contents: "module.exports = window.React;", loader: "js" };
  });
} };
esbuild.build({ entryPoints: [path.join(D, "ssr.tsx")], bundle: true, platform: "node", format: "cjs", outfile: path.join(D, "out/ssr.cjs"), jsx: "automatic", loader: { ".svg": "dataurl" }, target: "node18", define: { "process.env.NODE_ENV": '"production"' }, tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } } }).then(() => esbuild.build({ entryPoints: [path.join(D, "entry.tsx")], bundle: true, format: "iife", outfile: path.join(D, "out/st.js"), jsx: "automatic", loader: { ".svg": "dataurl" }, plugins: [shim], minify: true, target: "es2020", define: { "process.env.NODE_ENV": '"production"' }, tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } } }).then(() => {
  let css = ["tokens.css", "components.css", "theme-dark.css", "plan.css", "app.css"].map((f) => `/* ${f} */\n` + fs.readFileSync(S + f, "utf8")).join("\n");
  css = css.split("\n").map((l) => {
      let m = l.match(/^:root\[data-theme="dark"\] (?!\{)(.*)$/);
      if (m) return '@scope ([data-theme="dark"]) to ([data-theme="light"]) { ' + l.replace(/:root\[data-theme="dark"\] /g, ":scope ") + " }";
      m = l.match(/^:root:not\(\[data-theme="dark"\]\) (?!\{)(.*)$/);
      if (m) return '@scope ([data-theme="light"]) to ([data-theme="dark"]) { ' + l.replace(/:root:not\(\[data-theme="dark"\]\) /g, ":scope ") + " }";
      return l; }).join("\n");
  css = css.replace(/:root\[data-theme="dark"\]/g, '[data-theme="dark"]')
    .replace(/:root:not\(\[data-theme="dark"\]\)/g, '[data-theme="light"]')
    .replace(/:root\s*\{/g, ':root, [data-theme="light"] {')
    .replace(/html, body, #root \{/, "html, body {")
    .replace(/(^|\n)body\s*\{/g, "$1body, .st-root {");
  css = `/* @spatialtimber/ui for the design canvas: the package CSS with the themes scoped to any element with data-theme. Generated from ui/src/styles. */\n:root { --st-sans: "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif; --st-mono: "JetBrains Mono", "Cascadia Mono", "Consolas", ui-monospace, monospace; }\n` + css + `\n:root { --st-sans: "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif; --st-mono: "JetBrains Mono", "Cascadia Mono", "Consolas", ui-monospace, monospace; }\n.st-root { background: var(--st-paper); color: var(--st-ink); }\n`;
  fs.writeFileSync(path.join(D, "out/st.css"), css);
  console.log("ok", fs.statSync(path.join(D, "out/st.js")).size, css.length);
}));
