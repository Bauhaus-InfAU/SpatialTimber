/** @jsxRuntime automatic */
// The sheets are paper: ui's light tokens, also while the page is dark. ui's tokens stand on `:root` and its dark theme
// sets them anew there, so the same sheet is set once more on the report's sheets: ui's own file, no copy of a colour.
import tokens from "@spatialtimber/ui/src/styles/tokens.css?inline";

const css = tokens.replace(/:root\b/g, ".rp-sheet");
export function LightTokens() {
  return <style>{css}</style>;
}
