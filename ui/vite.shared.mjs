import react from "@vitejs/plugin-react";
import { FAVICON_PORTS, faviconDataUrl } from "./favicons.mjs";

/** The version of the ensemble: the date of the build, year.month.day (2026.12.18). Shown on the About sheet. */
export function buildVersion(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${p(date.getMonth() + 1)}.${p(date.getDate())}`;
}

/** The app's tab icon (favicons.mjs, direction E), put into its page in place of any icon link the page has.
 *  @param {string} app */
export function faviconPlugin(app) {
  return {
    name: "spatialtimber-favicon",
    transformIndexHtml(html) {
      return {
        html: html.replace(/\s*<link[^>]*rel="(?:shortcut )?icon"[^>]*>/g, ""),
        tags: [{ tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: faviconDataUrl(app) }, injectTo: "head-prepend" }],
      };
    },
  };
}

/** The Vite setup every app shares. `port` is the app's port from docs/APP_CONTRACT.md: the app's own server listens there and
 *  serves the built page; `npm run dev` serves the page on port + 1000 and sends /api to the server. The app's tab icon
 *  comes with it, found by the port.
 *  @param {number} port @returns {import("vite").UserConfig} */
export function appConfig(port) {
  return {
    plugins: [react(), ...(FAVICON_PORTS[port] ? [faviconPlugin(FAVICON_PORTS[port])] : [])],
    define: { __ST_VERSION__: JSON.stringify(buildVersion()) },
    server: { host: "127.0.0.1", port: port + 1000, strictPort: true, proxy: { "/api": `http://127.0.0.1:${port}` } },
    preview: { host: "127.0.0.1", port: port + 1000, strictPort: true },
    build: { outDir: "dist", emptyOutDir: true, sourcemap: true },
  };
}
