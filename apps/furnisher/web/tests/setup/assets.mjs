// Node runs the page's own logic in tests; ui modules import pictures and styles as Vite does. Those load as an empty
// URL / nothing here, so a test reaches the logic it checks without a bundler.
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
  export async function load(url, context, next) {
    if (/\\.(svg|png|jpe?g|webp|css)(\\?.*)?$/.test(url)) return { format: "module", source: "export default '';", shortCircuit: true };
    return next(url, context);
  }`));
// tsx compiles the ui files outside this package with the classic JSX transform, and ui/brand.tsx renders at import
import * as React from "react";
globalThis.React = React;
