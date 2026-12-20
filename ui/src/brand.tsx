import type { ReactNode } from "react";
import { GLYPH_ART } from "./glyphArt";

// The SpatialTimber mark, glyphs and icons, as drawn in the studio (Building_Composer studio-next/src/ui/Header.tsx).

function Slab({ y, top, left, right }: { y: number; top: string; left: string; right: string }) {
  const a = y, b = y + 12, c = y + 24, d = y + 30, e = y + 18;
  return (
    <>
      <polygon points={`50,${a} 75,${b} 50,${c} 25,${b}`} fill={top} />
      <polygon points={`25,${b} 50,${c} 50,${d} 25,${e}`} fill={left} />
      <polygon points={`50,${c} 75,${b} 75,${e} 50,${d}`} fill={right} />
      <path d={`M 25 ${b} L 50 ${c} M 75 ${b} L 50 ${c} M 50 ${c} L 50 ${d}`} fill="none" stroke="#141413" strokeWidth={1} strokeLinecap="round" />
      <path d={`M 50 ${a} L 75 ${b} L 75 ${e} L 50 ${d} L 25 ${e} L 25 ${b} Z`} fill="none" stroke="#141413" strokeWidth={3.8} strokeLinejoin="round" />
    </>
  );
}

/** The logomark: three stacked storeys, the top one in clay. */
export function Mark() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <Slab y={49} top="#FBFAF6" left="#D9D4C8" right="#ECE8DD" />
      <Slab y={35} top="#FBFAF6" left="#D9D4C8" right="#ECE8DD" />
      <g className="st-topplate">
        <Slab y={21} top="#D97757" left="#B85A3C" right="#CC6A49" />
      </g>
    </svg>
  );
}

/** The wordmark "SpatialTimber". */
export function Wordmark() {
  return (
    <span className="st-wm">
      <span className="s-spatial">Spatial</span>
      <span className="s-timber">Timber</span>
    </span>
  );
}

/** One glyph per app: isometric timber blocks (the Studio three floors
 *  assembling, the Layout Generator one floor with its rooms appearing, the Furnisher a bedroom, the Structure Check a slab
 *  on two walls; the Archive and the Mix from the first round). viewBox 42 x 42; art in glyphArt.ts, generated. */
const art = (name: keyof typeof GLYPH_ART, animated: boolean) => (
  <svg viewBox="0 0 42 42" aria-hidden="true" dangerouslySetInnerHTML={{ __html: GLYPH_ART[name][animated ? "anim" : "still"] }} />
);
export const glyphs = {
  studio: art("studio", false),
  archive: art("archive", false),
  mix: art("mix", false),
  layout: art("layout", false),
  furnisher: art("furnisher", false),
  structure: art("structure", false),
  home: art("home", false),
} satisfies Record<keyof typeof GLYPH_ART, ReactNode>;
export type GlyphName = keyof typeof glyphs;
/** An app glyph. `animated` plays its short loop (the launcher's tiles, a hover); `size` in px overrides the context's size. */
export const Glyph = ({ name, animated = false, size }: { name: GlyphName; animated?: boolean; size?: number }) => (
  <span className="st-glyph" data-anim={animated ? "" : undefined} style={size ? { width: size, height: size } : undefined}>{animated ? art(name, true) : glyphs[name]}</span>
);

const Ico = {
  plus: <path d="M12 5v14M5 12h14" />,
  open: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  swap: <path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />,
  lock: <path d="M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />,
  unlock: <path d="M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2" />,
  // the context menu and the selection bar (2026-12-11)
  rotate: <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5" />,
  mirror: <path d="M12 3v18M9 6 3 18h6ZM15 6l6 12h-6Z" />,
  mirrorV: <path d="M3 12h18M6 9 18 3v6ZM6 15l12 6v-6Z" />,
  duplicate: <path d="M8 8h12v12H8ZM16 8V4H4v12h4" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16ZM13.5 6.5l4 4" />,
  bin: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 10.5v6M13.5 10.5v6" />,
  prev: <path d="M15 18l-6-6 6-6" />,
  next: <path d="M9 18l6-6-6-6" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  select: <path d="M5 3l14 8-6 1.6L10 19Z" />,
  send: <path d="M5 12h13M12 5l7 7-7 7" />,
  stop: <path d="M7 7h10v10H7Z" />,
  play: <path d="M8 5.5v13l10-6.5Z" />,
  back: <path d="M10 6l-6 6 6 6M4 12h16" />,
  layers: <path d="M12 3l9 5-9 5-9-5Z M3 13l9 5 9-5" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  chevronUp: <path d="M6 15l6-6 6 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  refresh: <path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5M4 4.5v4h4M4 13a8 8 0 0 0 14.3 4.3L20 15.5M20 19.5v-4h-4" />,
  info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 11v5.5 M12 7.6v.2" />,
  sun: <path d="M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />,
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />,
  undo: <path d="M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="M15 14l5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  reset: <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 8.9 M4.5 4.5v4.4h4.4" />,
  download: <path d="M12 4v11 M7.5 10.5l4.5 4.5 4.5-4.5 M5 19.5h14" />,
  export: <path d="M12 14.5V4 M7.5 8.5L12 4l4.5 4.5 M5 13.5v6h14v-6" />,
  minus: <path d="M5 12h14" />,
  zoomIn: <path d="M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M15.5 15.5L20 20 M7.5 10.5h6 M10.5 7.5v6" />,
  zoomOut: <path d="M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M15.5 15.5L20 20 M7.5 10.5h6" />,
  // the outline editor and the wall kinds (archive, 2026-12-12): a wall as a band, its kind by what is beside it
  wallFacade: <path d="M3 13h18v6H3Z M3 8.5c1.5-3 3-3 4.5 0s3 3 4.5 0 3-3 4.5 0 3 3 4.5 0" />,
  wallParty: <path d="M3 5h6.5v14H3Z M14.5 5H21v14h-6.5Z M9.5 5h5v14h-5Z M12 8v8" />,
  wallCorridor: <path d="M3 5h18v5H3Z M4.5 17h13 M15 14l3 3-3 3" />,
  wallCore: <path d="M3 4h18v5H3Z M4 20h4v-3h4v-3h4v-3h4" />,
  entrance: <path d="M3 8h6 M15 8h6 M9 8v-.01M15 8v-.01 M12 20.5V12 M8.5 15.5 12 12l3.5 3.5" />,
  pen: <path d="M3 19.5l5-6.5 4.5 3 M13 14l7-7-2.5-2.5-7 7-.8 3.3Z" />,
  // a support point on a wall (PlanSupports): a ring on a line
  support: <path d="M3 15h5.5 M15.5 15H21 M12 18.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />,
  pointAdd: <path d="M3 18l7-6 9 3 M8.5 10.5h3v3h-3Z M18 3v6M15 6h6" />,
  pointRemove: <path d="M3 18l7-6 9 3 M8.5 10.5h3v3h-3Z M15 6h6" />,
  // the About sheet and the header
  qr: <path d="M4 4h6v6H4Z M14 4h6v6h-6Z M4 14h6v6H4Z M14 14h2.5v2.5H14Z M18 18h2v2h-2Z M14 19.5h2 M19.5 14v2" />,
  // the Design Studio panels (2026-12-15): the brief as a page with lines, a pin, a seal with a ribbon
  brief: <path d="M6 3h9l4 4v14H6Z M15 3v4h4 M9 11h7 M9 14.5h7 M9 18h4" />,
  pin: <path d="M9 3.5h6 M10 3.5v5L7 12.5h10L14 8.5v-5 M12 12.5V21" />,
  seal: <path d="M12 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z M9 13.2 7.5 21l4.5-2.5 4.5 2.5-1.5-7.8 M10 9l1.5 1.5L14.5 7.5" />,
  book: <path d="M12 6.5C10.5 5 8 4.5 4 4.5v14c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-14c-4 0-6.5.5-8 2Z M12 6.5v14" />,
};
export type IconName = keyof typeof Ico;
export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {Ico[name]}
  </svg>
);
