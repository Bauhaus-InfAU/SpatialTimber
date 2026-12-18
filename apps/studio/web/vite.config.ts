import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { buildVersion, faviconPlugin } from "@spatialtimber/ui/vite";
import { mockApi } from "./tools/mockApi";

const here = path.dirname(fileURLToPath(import.meta.url));

// The shared SpatialTimber tokens and components of the local server (src/stc/serve/static/common), found by walking
// up from this folder (as the current studio does).
function commonDir(): string {
  return path.resolve(here, "..", "server", "src", "stc_studio", "static", "common");
}

// The shared look of the demo apps (@spatialtimber/ui, the hub's ui/ folder; request Q4): taken from this checkout's own
// ui/ (the hub root two levels up), so a worktree builds with its own copy. Its stylesheets are imported one by one
// (src/main.tsx) as `@spatialtimber/ui/src/styles/...`.
const uiDir = path.resolve(here, "..", "..", "..", "ui");

// Her app is imported from its one copy, studio/vendor/apartment-mix-app (AP7, DESIGN.md section 6).
const vendorDir = path.resolve(here, "..", "..", "..", "engines", "apartment-mix", "apartment-mix-app");

/** Records every module of the pages' bundle and its chunks (the entry of each page, what each chunk imports), so
 *  tests/bundle.test.ts can prove one React (from apps/studio/web/node_modules) shared by both pages. */
function bundleRecord(): Plugin {
  return {
    name: "studio-bundle-record",
    apply: "build",
    generateBundle(_opts, bundle) {
      const modules: string[] = [];
      const chunks: { file: string; entry: string | null; modules: string[]; imports: string[] }[] = [];
      for (const chunk of Object.values(bundle))
        if (chunk.type === "chunk") {
          modules.push(...Object.keys(chunk.modules));
          chunks.push({ file: chunk.fileName, entry: chunk.isEntry ? chunk.facadeModuleId : null, modules: Object.keys(chunk.modules), imports: chunk.imports });
        }
      const out = path.join(here, "node_modules", ".tmp");
      mkdirSync(out, { recursive: true });
      writeFileSync(path.join(out, "bundle-modules.json"), JSON.stringify({ root: here, modules, chunks }, null, 1));
    },
  };
}

// The studio is served by `python -m stc_studio serve` at / from dist/ (built by `python -m stc_studio build`; request Q6: the old
// address /studio-next/ answers 301 there).
// Everything is bundled: nothing is fetched from outside the local server at run time.
// `npm run dev:mock` serves the page with an in-memory stand-in of the routes (tools/mockApi.ts), for looking at the
// page before the server parts exist; it is never part of the build.
export default defineConfig(({ mode }) => ({
  base: "/",
  // the tab icon (ui 229f342, direction E): a pencil drawing a plan, on both pages; it replaces /common/logo.svg
  plugins: [react(), faviconPlugin("studio"), bundleRecord(), ...(mode === "mock" ? [mockApi()] : [])],
  resolve: {
    alias: [
      { find: "@stc-common", replacement: commonDir() },
      { find: /^@spatialtimber\/ui$/, replacement: path.join(uiDir, "src", "index.ts") },
      { find: /^@spatialtimber\/ui\/lang$/, replacement: path.join(uiDir, "src", "langEntry.ts") },
      { find: /^@spatialtimber\/ui\/building\/cores$/, replacement: path.join(uiDir, "src", "building", "cores.ts") },
      { find: /^@spatialtimber\/ui\/src\//, replacement: path.join(uiDir, "src") + "/" },
    ],
    // her bare imports resolve to the page's own node_modules, so one React runs (and studio/node_modules is not needed)
    dedupe: ["react", "react-dom", "polygon-clipping"],
  },
  // the version on the About sheet: the date of the build (ui/vite.shared.mjs)
  define: { __ST_VERSION__: JSON.stringify(buildVersion()) },
  server: { fs: { allow: [here, vendorDir, commonDir(), uiDir, path.resolve(here, "..", "..", "..", "node_modules")] } },
  worker: { format: "es" },
  // two pages: the studio (index.html) and the try-out page of the plan editor (editor/index.html, served at
  // /editor/; EDITOR.md section 6), sharing one React
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { main: path.resolve(here, "index.html"), editor: path.resolve(here, "editor", "index.html") } },
  },
}));
