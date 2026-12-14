// Her bare imports (react, react-dom, polygon-clipping) resolve to the page's own node_modules in the node tests too,
// as `resolve.dedupe` does in the build (vite.config.ts): the tests never read studio/node_modules.
import { register } from "node:module";

register("./dedupe-hooks.mjs", import.meta.url);
