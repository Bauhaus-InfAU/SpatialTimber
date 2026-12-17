// Acting on what is selected: info and options for a selected element (rotate, mirror, add, delete). Two parts that work together:
// the selection bar, a small pill beside the selection with its name, its key figures and the common actions (the
// studio's selection bar, apps/studio site/SelectionBar.tsx), and the context menu, opened by a right click on an element
// or by the bar's "more": its information, then every action in groups, each with its key.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { Icon } from "./brand";
import type { IconName } from "./brand";
import { say, useLang, withGerman } from "./lang";

/** One action of a menu or bar. `keys` is its shortcut as shown ("R", "Del", "Ctrl D"); `danger` for a destructive
 *  one (Delete), drawn in clay and kept last; `checked` for a toggle shown with a tick. */
export type MenuAction = { id: string; label: string; icon?: IconName; keys?: string; danger?: boolean; disabled?: boolean; checked?: boolean };
/** A menu's entries: actions, "-" a separator, or a group title { title }. */
export type MenuEntry = MenuAction | "-" | { title: string };

/** The context menu at (x, y) in px inside a positioned container (the stage): a header with the element's name and
 *  kind, its facts as label and value, then the entries. It stays inside the container, moves the focus with the arrow
 *  keys, picks with Enter, closes on Escape or a click outside.
 *  `look` "icons" (the default: slim, based on icons, a tooltip on hover): one slim row of icon
 *  buttons, groups split by a thin line, each with a tooltip of its name and key; the title and facts come only as the
 *  info button's tooltip. An entry with no icon shows its label as a small chip. "list": the full menu with a header. */
// How the last input came: a menu opened from the keyboard focuses its first entry (and shows its tooltip); one opened
// by the mouse focuses only the menu itself, so no tooltip stands over the plan (furnisher, 2026-12-12).
let lastKeyboard = false;
if (typeof document !== "undefined") {
  document.addEventListener("keydown", () => { lastKeyboard = true; }, true);
  document.addEventListener("pointerdown", () => { lastKeyboard = false; }, true);
}

export function ContextMenu({ x, y, title, sub, facts, entries, onPick, onClose, look = "icons" }: { x: number; y: number; title: string; sub?: string; facts?: [string, ReactNode][]; entries: MenuEntry[]; onPick: (id: string) => void; onClose: () => void; look?: "icons" | "list" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  // onClose in a ref, subscribed once: a re-render during a key press must not swap the listener out before it runs
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current, box = el?.offsetParent as HTMLElement | null;
    if (!el || !box) return setPos({ x, y });
    const w = el.offsetWidth, h = el.offsetHeight, W = box.clientWidth, H = box.clientHeight;
    setPos({ x: x + w + 8 > W ? Math.max(8, x - w) : x, y: y + h + 8 > H ? Math.max(8, H - h - 8) : y });
  }, [x, y]);
  useEffect(() => {
    const items = (): HTMLButtonElement[] => (ref.current ? Array.from(ref.current.querySelectorAll<HTMLButtonElement>("button[role=menuitem]:not(:disabled)")) : []);
    if (lastKeyboard) items()[0]?.focus(); else ref.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close.current(); return; }
      const next = e.key === "ArrowDown" || e.key === "ArrowRight", prev = e.key === "ArrowUp" || e.key === "ArrowLeft";
      if (!next && !prev) return;
      e.preventDefault();
      const all = items(), i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[i < 0 ? (next ? 0 : all.length - 1) : (i + (next ? 1 : -1) + all.length) % all.length]?.focus();
    };
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down, true);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down, true); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (look === "icons") {
    const tipOf = (e: MenuAction) => (e.keys ? `${e.label} · ${e.keys}` : e.label);
    return (
      <div ref={ref} className="st-ctx st-ctx--icons" role="menu" tabIndex={-1} aria-label={title} style={{ left: pos.x, top: pos.y }} onContextMenu={(ev) => ev.preventDefault()}>
        {entries.map((e, i) => e === "-" ? <span key={i} className="st-ctx-div" />
          : "title" in e ? null
          : (
            <button key={e.id} type="button" role="menuitem" className={"st-ctx-icon" + (e.danger ? " danger" : "") + (e.icon ? "" : " chip")} disabled={e.disabled} aria-checked={e.checked} aria-label={tipOf(e)}
              data-tip={e.id === "info" && facts?.length ? `${title}${sub ? " · " + sub : ""}\n${facts.map(([k, v]) => `${k}  ${typeof v === "string" ? v : ""}`).join("\n")}` : tipOf(e)}
              onClick={() => { onPick(e.id); onClose(); }}>
              {e.icon ? <Icon name={e.icon} /> : e.label}
            </button>
          ))}
      </div>
    );
  }
  return (
    <div ref={ref} className="st-ctx" role="menu" tabIndex={-1} aria-label={title} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      <div className="st-ctx-head">
        <b>{title}</b>
        {sub ? <span>{sub}</span> : null}
      </div>
      {facts?.length ? <dl className="st-ctx-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      <div className="st-ctx-list">
        {entries.map((e, i) => e === "-" ? <hr key={i} className="st-ctx-sep" />
          : "title" in e ? <div key={i} className="st-ctx-title">{e.title}</div>
          : (
            <button key={e.id} type="button" role="menuitem" className={"st-ctx-item" + (e.danger ? " danger" : "")} disabled={e.disabled} aria-checked={e.checked}
              onClick={() => { onPick(e.id); onClose(); }}>
              <span className="st-ctx-ico">{e.checked ? <Icon name="check" /> : e.icon ? <Icon name={e.icon} /> : null}</span>
              <span className="st-ctx-label">{e.label}</span>
              {e.keys ? <kbd>{e.keys}</kbd> : null}
            </button>
          ))}
      </div>
    </div>
  );
}

/** The selection bar: a pill beside what is selected, centred on `x` and `y` px above it (inside the stage), with its
 *  name, a few figures and the common actions as icon buttons; `onMore` adds the "more" button that opens the context
 *  menu. A danger action (Delete) comes last, after a divider. */
export function SelectionBar({ x, y, title, facts, actions, onPick, onMore }: { x: number; y: number; title: string; facts?: string[]; actions: MenuAction[]; onPick: (id: string) => void; onMore?: (e: ReactMouseEvent<HTMLButtonElement>) => void }) {
  const safe = actions.filter((a) => !a.danger), danger = actions.filter((a) => a.danger);
  const lang = useLang();
  const btn = (a: MenuAction) => (
    <button key={a.id} type="button" className={"st-selbar-btn" + (a.danger ? " danger" : "")} disabled={a.disabled} title={a.keys ? `${a.label} (${a.keys})` : a.label} aria-label={a.label} onClick={() => onPick(a.id)}>
      {a.icon ? <Icon name={a.icon} /> : a.label}
    </button>
  );
  return (
    <div className="st-selbar" role="toolbar" aria-label={title} style={{ left: x, top: y }}>
      <b className="st-selbar-name">{title}</b>
      {facts?.map((f) => <span key={f} className="st-selbar-fact">{f}</span>)}
      <span className="st-selbar-div" />
      {safe.map(btn)}
      {onMore ? <button type="button" className="st-selbar-btn" title={say("More", "Mehr", lang)} aria-label={say("More", "Mehr", lang)} aria-haspopup="menu" onClick={onMore}><Icon name="more" /></button> : null}
      {danger.length ? <span className="st-selbar-div" /> : null}
      {danger.map(btn)}
    </div>
  );
}

/** Where a context menu is open and for what: `openAt` from an onContextMenu (or a click on the bar's "more"), with the
 *  position taken inside the stage `stage` (the positioned element the menu is drawn in); `close` from the menu. */
export function useContextMenu<T>() {
  const [menu, setMenu] = useState<{ x: number; y: number; target: T } | null>(null);
  const openAt = useCallback((e: ReactMouseEvent, target: T, stage?: HTMLElement | null) => {
    e.preventDefault();
    const r = (stage ?? (e.currentTarget as HTMLElement)).getBoundingClientRect();
    setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, target });
  }, []);
  const close = useCallback(() => setMenu(null), []);
  return { menu, openAt, close };
}

/** The actions most elements of a plan share, in the menu's order, with the studio's keys: a piece of furniture, a
 *  door, a window, a room. Take what applies and add the element's own. */
export const PLAN_ACTIONS = {
  rotate: { id: "rotate", label: "Rotate 90°", icon: "rotate", keys: "R" },
  mirror: { id: "mirror", label: "Mirror left to right", icon: "mirror", keys: "H" },
  mirrorV: { id: "mirrorV", label: "Mirror top to bottom", icon: "mirrorV", keys: "V" },
  duplicate: { id: "duplicate", label: "Duplicate", icon: "duplicate", keys: "Ctrl D" },
  replace: { id: "replace", label: "Replace with…", icon: "swap" },
  edit: { id: "edit", label: "Edit size…", icon: "edit" },
  lock: { id: "lock", label: "Lock in place", icon: "lock", keys: "L" },
  info: { id: "info", label: "Show the rules it follows", icon: "info", keys: "I" },
  delete: { id: "delete", label: "Delete", icon: "bin", keys: "Del", danger: true },
} satisfies Record<string, MenuAction>;
withGerman(PLAN_ACTIONS.rotate, { label: "Um 90° drehen" });
withGerman(PLAN_ACTIONS.mirror, { label: "Links und rechts spiegeln" });
withGerman(PLAN_ACTIONS.mirrorV, { label: "Oben und unten spiegeln" });
withGerman(PLAN_ACTIONS.duplicate, { label: "Duplizieren", keys: "Strg D" });
withGerman(PLAN_ACTIONS.replace, { label: "Ersetzen durch…" });
withGerman(PLAN_ACTIONS.edit, { label: "Größe ändern…" });
withGerman(PLAN_ACTIONS.lock, { label: "Fixieren" });
withGerman(PLAN_ACTIONS.info, { label: "Die Regeln zeigen, denen es folgt" });
withGerman(PLAN_ACTIONS.delete, { label: "Löschen", keys: "Entf" });
