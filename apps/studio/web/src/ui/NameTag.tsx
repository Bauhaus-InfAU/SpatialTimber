/** @jsxRuntime automatic */
// The name of a selected room on the overview as a handle (H084, backlog items 20d and 20e; EDITOR.md 3.1, 3.2;
// studio/nameTag.ts): `Bedroom 2 ▾ · 12.5 m²`, whose list holds the nine room types named as on the canvas (a pick enters
// the apartment with the change as the editor's first step), and a small design sheet icon when a design sheet exists
// for the room's design (it opens that sheet). The selected apartment's tag is the walls level's chip
// (ui/editor/FloorLevel.tsx), which carries the same icon (`SheetIcon`). Beside the icon both carry the designs button
// (AP64, `DesignsButton`): the number of the apartment's designs, which opens and closes its list. The tag sits above the room's outline, or at
// the top of the canvas when there is no room above it (AP51, H135; studio/boxPlace.ts), never over the room's middle.
// Screen pixels of the canvas. No other control.
import { useTexts } from "@spatialtimber/ui/src/lang";
import { roomFill } from "../design/model";
import { roomTypeItems } from "../studio/nameTag";
import type { SheetLink } from "../studio/nameTag";
import { ChipSvg } from "./editor/Chips";
import { boxAbove } from "../studio/boxPlace";
import { designsButtonTitle } from "../studio/apartment";
import type { ScreenBox } from "../studio/boxPlace";
import { EDITOR } from "../texts/editor";

/** The small design sheet icon beside a name tag: a page with lines; opens the task's design sheet at the design. */
export function SheetIcon({ link, onOpen }: { link: SheetLink; onOpen: (link: SheetLink) => void }) {
  return (
    <button type="button" className="ex-chip sn-sheet-icon" title={link.title} aria-label={link.title} onPointerDown={(e) => e.stopPropagation()} onClick={() => onOpen(link)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6.5 3.5h7.5l4 4v13h-11.5Z M14 3.5v4h4 M9.5 12h5.5 M9.5 15h5.5 M9.5 18h3.5" />
      </svg>
    </button>
  );
}

/** What the designs button needs (AP64): the apartment, its number of designs, whether its list is open, and the toggle. */
export type DesignsToggle = { apartment: string; count: number; open: boolean; onToggle: () => void };

/** The designs button beside the design sheet icon (AP64): a stack of sheets and the number of the apartment's designs;
 *  a click opens its list of designs, a second click closes it; pressed while the list is open. */
export function DesignsButton({ apartment, count, open, onToggle }: DesignsToggle) {
  const title = designsButtonTitle(apartment, count, open);
  return (
    <button type="button" className={`ex-chip sn-designs-btn${open ? " on" : ""}`} title={title} aria-label={title} aria-pressed={open} onPointerDown={(e) => e.stopPropagation()} onClick={onToggle}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M8 7.5h11v12.5h-11Z M5 16.5v-12h11" />
      </svg>
      <span className="num">{count}</span>
    </button>
  );
}

/** The width the designs button adds to a tag (its gap included), 0 without one. */
export const designsButtonWidth = (d: { count: number } | null | undefined) => (d && d.count > 0 ? 42 + 7 * String(d.count).length : 0);

/** A selected room's tag on the overview: its name, its type list and the design sheet icon, above the room (`box`, its
 *  outline's box on screen). */
export function RoomNameTag({ box, size, name, area, type, open, onToggle, onRetype, sheet, onOpenSheet, editable, designs, lock = null }: {
  box: ScreenBox;
  size: { w: number; h: number };
  name: string;
  area: string;
  type: string;
  open: boolean;
  onToggle: () => void;
  onRetype: (type: string) => void;
  sheet: SheetLink | null;
  onOpenSheet: (link: SheetLink) => void;
  /** false for a design that no longer fits its outline: it cannot be entered, so its tag lists no types */
  editable: boolean;
  /** the designs button of the room's apartment (AP64), or null when it has no design */
  designs?: DesignsToggle | null;
  /** H350: the room's lock (L), or null where rooms cannot be locked (no interior in use) */
  lock?: { locked: boolean; title: string; onLock: () => void } | null;
}) {
  const t = useTexts(EDITOR);
  const width = Math.max(120, (name.length + area.length) * 7.2 + 64) + (sheet ? 36 : 0) + designsButtonWidth(designs) + (lock ? 30 : 0);
  const place = boxAbove(box, size, width);
  return (
    <div className={`ex-chips ex-roomchip sn-nametag sn-hit-ignore${place.top > size.h - 360 ? " up" : ""}`} style={{ left: place.left, top: place.top }}>
      {editable ? (
        <button type="button" className={`ex-label-chip${open ? " on" : ""}`} title={t.retypeRoomEnter} aria-expanded={open} onPointerDown={(e) => e.stopPropagation()} onClick={onToggle}>
          <span className="n">{name}</span>
          <ChipSvg name="chevron" />
          <span className="a">· {area}</span>
        </button>
      ) : (
        <span className="ex-label-chip" title={t.noLongerFitsTag}>
          <span className="n">{name}</span>
          <span className="a">· {area}</span>
        </span>
      )}
      {sheet && <SheetIcon link={sheet} onOpen={onOpenSheet} />}
      {designs && designs.count > 0 && <DesignsButton {...designs} />}
      {lock && (
        <button type="button" className={`ex-chip-act sn-lockbtn${lock.locked ? " on" : ""}`} title={lock.title} aria-label={lock.title} aria-pressed={lock.locked} onPointerDown={(e) => e.stopPropagation()} onClick={lock.onLock}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
            <path d={lock.locked ? "M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3" : "M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2"} />
          </svg>
        </button>
      )}
      {open && editable && (
        <div className="ex-list" role="menu" aria-label={t.roomType} onPointerDown={(e) => e.stopPropagation()}>
          <div className="ex-list-head">{t.roomType}</div>
          {roomTypeItems(type).map(({ value, label, tag, on }) => (
            <button key={value} type="button" role="menuitem" className={`ex-list-item${on ? " on" : ""}`} disabled={on} onClick={() => onRetype(value)}>
              <i style={{ background: roomFill(value) }} />
              {label}
              {tag && <span className="ex-zone">{tag}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
