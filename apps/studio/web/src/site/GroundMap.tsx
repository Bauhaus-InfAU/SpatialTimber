// The map under the plan (H326, IN92; site/ground.ts): one canvas in the plan's box, under the grid and her canvas, in
// the plan's frame (turned by the site's bearing), redrawn when the view, the size or the theme changes. The colours are
// the theme's tokens (styles/site.css `--gm-*`, styles/round2.css and theme.css `--sn-canvas`, `--sn-ink-rgb`). No label
// is drawn on the plan, and nothing across the floors stacked below the first (`keepOut`, site/ground.ts `KeepOut`). The
// licence line and the words for a layer the server could not get are `GroundCredit`, which the canvases put into the
// plan's meta line at the top left, where the chat bar at the foot of the plan cannot cover them (H326 round 2). The drawing
// is spread over frames (groundRender.ts); the last frame's time is kept on the canvas (`data-ms`) for the proof of H326.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ViewerTransform } from "../building/herCanvas";
import type { SiteRef } from "./plan";
import { cityOfSite } from "./sites";
import { creditClass } from "./mapData";
import { fetchGround, groundPaths, screenTurnDeg, withoutPicked } from "./ground";
import { GroundRenderer } from "./groundRender";
import { NO_KEEP_OUT } from "./ground";
import type { GroundData, GroundTheme, KeepOut } from "./ground";
import { hexOf, look3d, onLook3d, over, parseCss } from "./look3d";
import { useTexts } from "@spatialtimber/ui/lang";
import { SITE } from "../texts/site";
import { said, useServerTexts } from "../texts/server";
import "../styles/site.css";

let pathsMade = 0;

function readTheme(el: Element): GroundTheme {
  const cs = getComputedStyle(el);
  const v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d;
  return {
    bg: v("--sn-canvas", "#F6F3EC"), ink: v("--sn-ink-rgb", "20, 20, 19"), street: v("--gm-street", "rgba(20,20,19,.075)"),
    walk: v("--gm-walk", "rgba(255,255,255,.75)"), green: v("--gm-green", "rgba(110,140,80,.17)"),
    tree: v("--gm-tree", "rgba(96,132,70,.3)"), play: v("--gm-play", "rgba(200,150,70,.12)"),
    dark: document.documentElement.getAttribute("data-theme") !== "light", sans: v("--st-sans", "Inter, sans-serif"), mono: v("--st-mono", "monospace"),
  };
}
/** H356: the crowns' fill made solid over the canvas (the rim is drawn under it, ground.ts), as the 3D view has it. */
function withSolidTree(T: GroundTheme): GroundTheme {
  const t = parseCss(T.tree);
  return { ...T, treeSolid: hexOf(over(t.rgb, t.a, parseCss(T.bg).rgb)) };
}
/** The trees' form of the 3D look (H356, IN125), followed as it changes. */
export function useTreeForm() {
  const [f, setF] = useState(() => look3d().tree);
  useEffect(() => onLook3d(() => setF(look3d().tree)), []);
  return f;
}

/** The theme's name, followed as it changes (studio/theme.ts sets `data-theme` on <html>). */
export function useThemeName(): string {
  const [t, setT] = useState(() => (typeof document === "undefined" ? "dark" : document.documentElement.getAttribute("data-theme") ?? "dark"));
  useEffect(() => {
    const el = document.documentElement;
    const o = new MutationObserver(() => setT(el.getAttribute("data-theme") ?? "dark"));
    o.observe(el, { attributes: true, attributeFilter: ["data-theme"] });
    return () => o.disconnect();
  }, []);
  return t;
}

/** `opacity` (IN97, H333): the map fades out while the floor selector shows every floor; at 0 it is not drawn. */
export function GroundMap({ site, transform, hidden: hiddenAsked = false, keepOut = NO_KEEP_OUT, opacity = 1 }: { site: SiteRef; transform: ViewerTransform; hidden?: boolean; keepOut?: KeepOut; opacity?: number }) {
  const hidden = hiddenAsked || opacity <= 0;
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { data } = useGround(site);
  const theme = useThemeName();
  const tree = useTreeForm();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, []);
  const roof = site.roof, anchor = site.anchor, bearing = site.bearingDeg;
  const paths = useMemo(() => (data ? { P: groundPaths(data, withoutPicked(data.bld, roof, anchor, bearing), tree), id: ++pathsMade } : null), [data, roof, anchor, bearing, tree]);
  const renderer = useRef<GroundRenderer | null>(null);
  useEffect(() => () => { renderer.current?.dispose(); renderer.current = null; }, []);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !data || !paths || hidden || !size.w || !size.h) return;
    const r = renderer.current ?? (renderer.current = new GroundRenderer(cv));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    r.set(data, paths.P, transform, size.w, size.h, dpr, withSolidTree(readTheme(cv)), anchor, bearing, screenTurnDeg(bearing), `${paths.id}|${theme}|${dpr}`, keepOut);
  }, [data, paths, transform, size, theme, hidden, anchor, bearing, keepOut]);
  return <canvas ref={ref} className="gm-map" aria-hidden="true" style={opacity < 1 ? { opacity: Math.max(0, opacity) } : undefined} />;
}

/** The site's ground as the page has it, in the city the building stands in (one request per box, shared: `fetchGround`), or why there is none. */
function useGround(site: SiteRef): { data: GroundData | null; failed: string | null } {
  const [data, setData] = useState<GroundData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { x, z } = site.anchor, city = cityOfSite(site.id);
  useEffect(() => {
    let live = true;
    setFailed(null);
    fetchGround(city, x, z).then((d) => { if (live) setData(d); }, (e: unknown) => { if (live) setFailed(String((e as Error)?.message ?? e)); });
    return () => { live = false; };
  }, [city, x, z]);
  return { data, failed };
}

/** The map's licence line and, when a layer is missing, the server's words for it: lines of the plan's meta line. */
export function GroundCredit({ site }: { site: SiteRef }) {
  const { data, failed } = useGround(site);
  const t = useTexts(SITE);
  const lang = useServerTexts();      // the server's sentences in the language shown (texts/server.ts)
  // the message's sentences stand side by side, a space between them (`ground.missing_words`)
  const note = failed ? t.noMap(failed) : data?.message ? said(data.message, data.message_codes, lang, " ") : null;
  if (!note && !data) return null;
  const credit = data ? said(data.licence, data.licence_codes, lang) : "";
  return (
    <span className="gm-foot">
      {note && <span className="gm-note" role="status">{note}</span>}
      {data && <span className={creditClass("gm-credit", credit)}>{credit}</span>}
    </span>
  );
}
