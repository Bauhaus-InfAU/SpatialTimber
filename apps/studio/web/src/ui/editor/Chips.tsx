/** @jsxRuntime automatic */
// The chips of the editor (EDITOR.md 3.2): small round buttons with an icon and a tooltip that names their key, set
// beside the selected object (never over it, kept on the canvas), gone with the selection. A selected room's label
// becomes a chip with its type list; a room a new wall just divided off shows its name in the accent with that list
// open (N1, EDITOR2.md 3.7: its type waits for a click, a click elsewhere keeps it). Since N4 (EDITOR2.md 3.4, 4.5) a
// wall or a marked stretch of one has an open chip (a dashed line: a room line, no wall, no door) and, where it is open
// or carries a door, a wall chip (a solid wall again). Besides the edit card they are the only controls the editor adds.
// Screen pixels of the canvas.
import type { ReactNode } from "react";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { roomFill } from "../../design/model";
import { typeItems } from "../../studio/editor/check";
import { boxAbove } from "../../studio/boxPlace";
import type { ScreenBox } from "../../studio/boxPlace";
import { EDITOR } from "../../texts/editor";

const P: Record<string, ReactNode> = {
  door: <path d="M6 20V5.5L14 4v16M14 20h4M6 20H4M11 12.5v.5" />,
  // a piece of wall opened (a room line, drawn dashed) and made a wall again (N4)
  open: <path d="M3 8v8M21 8v8M5.5 12h3M10.5 12h3M15.5 12h3" />,
  wall: <path d="M3 8v8M21 8v8M3 10.5h18v3H3Z" />,
  split: <path d="M12 3v18M7 8l-3 4 3 4M17 8l3 4-3 4" />,
  remove: <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5.5M13.5 11v5.5" />,
  turn: <path d="M19 12a7 7 0 1 1-2.05-4.95M19 4v4h-4" />,
  flip: <path d="M12 3v18M9 7L4 17h5ZM15 7l5 10h-5Z" />,
  program: <path d="M4 9h16v8H4ZM7 17v3M17 17v3M8 9V6.5h8V9" />,
  chevron: <path d="M7 10l5 5 5-5" />,
  // the door's two arrows (AP30): along the opening (the hinge to the other end) and across it (the other side)
  arrowsH: <path d="M3.5 12h17M7.5 8l-4 4 4 4M16.5 8l4 4-4 4" />,
  arrowsV: <path d="M12 3.5v17M8 7.5l4-4 4 4M8 16.5l4 4 4-4" />,
  // a door set by hand back to its automatic direction (AP60): an A
  auto: <path d="M6.5 19.5L12 4.5l5.5 15M8.6 14h6.8" />,
  undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
};
export type ChipIcon = keyof typeof P;

export const ChipSvg = ({ name }: { name: ChipIcon }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {P[name]}
  </svg>
);

/** One chip: an icon, its tooltip naming the key; Shift with the click does the key's Shift variant. */
export function Chip({ icon, title, onClick, tone = "" }: { icon: ChipIcon; title: string; onClick: (shift: boolean) => void; tone?: string }) {
  return (
    <button type="button" className={`ex-chip ${tone}`} title={title} aria-label={title} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => onClick(e.shiftKey)}>
      <ChipSvg name={icon} />
    </button>
  );
}

const CHIP = 30;
const GAP = 6;
const PAD = 8;
/** The size of a row of `n` chips on screen, in pixels (what `chipPlace` places), for what must keep clear of it. */
export const chipRowSize = (n: number): { w: number; h: number } => ({ w: n * CHIP + (n - 1) * GAP, h: CHIP });

/** Where a row of `n` chips goes beside a point: to the side `side` of it, `off` pixels away, kept inside the canvas. */
export function chipPlace(at: { x: number; y: number }, n: number, side: "right" | "above" | "below" | "left", off: number, size: { w: number; h: number }, width?: number): { left: number; top: number } {
  const w = width ?? n * CHIP + (n - 1) * GAP;
  const h = CHIP;
  let left = side === "right" ? at.x + off : side === "left" ? at.x - off - w : at.x - w / 2;
  let top = side === "above" ? at.y - off - h : side === "below" ? at.y + off : at.y - h / 2;
  left = Math.max(PAD, Math.min(size.w - w - PAD, left));
  top = Math.max(PAD, Math.min(size.h - h - PAD, top));
  return { left, top };
}

export function ChipRow({ place, children, label }: { place: { left: number; top: number }; children: ReactNode; label: string }) {
  return (
    <div className="ex-chips sn-hit-ignore" style={{ left: place.left, top: place.top }} role="toolbar" aria-label={label}>
      {children}
    </div>
  );
}

/** The list of types: the nine room types and the ticked zone types, each named as the canvas labels it (the open
 *  kitchen, a Kitchen on the canvas, tagged "open"); the current one marked. */
export function TypeList({ types, zones, current, onPick, title }: { types: string[]; zones: string[]; current: string | null; onPick: (t: string) => void; title: string }) {
  return (
    <div className="ex-list" role="menu" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
      <div className="ex-list-head">{title}</div>
      {typeItems(types, zones).map(({ value, label, tag }) => (
        <button key={`${tag === "zone" ? "z" : "r"}${value}`} type="button" role="menuitem" className={`ex-list-item${value === current ? " on" : ""}`} onClick={() => onPick(value)}>
          <i style={{ background: roomFill(value) }} />
          {label}
          {tag && <span className="ex-zone">{tag}</span>}
        </button>
      ))}
    </div>
  );
}

/** A selected room's label as a chip: `Bedroom 2 ▾ · 12.5 m²`; its list changes the type; a remove chip beside it.
 *  `fresh`: a room just divided off, its name in the accent while its type waits (`listTitle` the list's head). Above
 *  the room (`box`, its outline's box on screen), or at the top of the canvas when there is no room above it (AP51,
 *  studio/boxPlace.ts). */
export function RoomChip({ box, size, name, area, open, onToggle, types, zones, current, onPick, onRemove, fresh = false, listTitle }: {
  box: ScreenBox;
  size: { w: number; h: number };
  name: string;
  area: string;
  open: boolean;
  onToggle: () => void;
  types: string[];
  zones: string[];
  current: string | null;
  onPick: (t: string) => void;
  onRemove: (shift: boolean) => void;
  fresh?: boolean;
  listTitle?: string;
}) {
  const t = useTexts(EDITOR);
  const width = Math.max(120, (name.length + area.length) * 7.2 + 64) + CHIP + GAP;
  const place = boxAbove(box, size, width, CHIP);
  return (
    <div className={`ex-chips ex-roomchip sn-hit-ignore${place.top > size.h - 360 ? " up" : ""}`} style={{ left: place.left, top: place.top }}>
      <button type="button" className={`ex-label-chip${open ? " on" : ""}`} title={t.retypeRoom} aria-expanded={open} onPointerDown={(e) => e.stopPropagation()} onClick={onToggle}>
        <span className="n" style={fresh ? { color: "var(--st-clay-dark)" } : undefined}>{name}</span>
        <ChipSvg name="chevron" />
        <span className="a">· {area}</span>
      </button>
      <Chip icon="remove" title={t.removeRoom} onClick={onRemove} tone="warn" />
      {open && <TypeList types={types} zones={zones} current={current} onPick={onPick} title={listTitle ?? t.roomType} />}
    </div>
  );
}
