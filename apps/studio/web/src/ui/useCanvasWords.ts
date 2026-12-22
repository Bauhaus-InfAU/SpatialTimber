// The German words of the engine's drawing canvas inside `host` (studio/canvasWords.ts): set once it has drawn and kept
// while it redraws. Only texts are watched, so a pan or a zoom (attributes alone) costs nothing.
import { useEffect } from "react";
import type { RefObject } from "react";
import { textsIn, useLang } from "@spatialtimber/ui/lang";
import { canvasWordDe } from "../studio/canvasWords";
import { CANVAS } from "../texts/canvas";

export function useCanvasWords(host: RefObject<HTMLElement | null>): void {
  const lang = useLang();
  useEffect(() => {
    const svg = lang === "de" ? host.current?.querySelector("svg.viewer-grid") : null;
    if (!svg) return;
    svg.setAttribute("aria-label", textsIn(CANVAS, "de").drawingAria);
    const say = (n: Node) => {
      const de = canvasWordDe(n.nodeValue ?? "");
      if (de !== null) n.nodeValue = de;
    };
    const all = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) return say(root);
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) say(n);
    };
    all(svg);
    const o = new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "characterData") say(m.target);
        else m.addedNodes.forEach(all);
      }
    });
    o.observe(svg, { subtree: true, childList: true, characterData: true });
    return () => o.disconnect();
  }, [host, lang]);
}
