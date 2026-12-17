// Lets a test import @spatialtimber/ui under node: its images, fonts and styles load as empty modules (vite serves them
// in the page). Registered with --import before tsx, so tsx compiles ui's files with ui's own tsconfig (JSX as ui writes it).
import { register } from "node:module";
import { fileURLToPath } from "node:url";

process.env.TSX_TSCONFIG_PATH ??= fileURLToPath(new URL("../../../../ui/tsconfig.json", import.meta.url));

register("data:text/javascript," + encodeURIComponent(`
  export async function load(url, context, next) {
    if (/\\.(svg|png|jpe?g|webp|woff2?|css)(\\?.*)?$/.test(url)) return { format: "module", source: "export default \\"\\";", shortCircuit: true };
    return next(url, context);
  }
`));
