/** @jsxRuntime automatic */
// The open chat window's size on the page (studio/talkWindow.ts): the hook that measures the canvas it stands on, keeps
// what the architect chose and says where the tasks are, and the grips at its top edge. While a grip is pulled the size
// is written to the window itself, so the page (two canvases) is not drawn again at every move; it is taken over when
// the grip is let go, and once in between where the tasks' column starts or stops to fit.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { useTexts } from "@spatialtimber/ui/lang";
import { clampTalk, dragTalk, keepSize, keepTalk, keyTalk, readTalk, talkMax, talkSize, tasksPlace, twoColumnsFit, TALK_MIN } from "../studio/talkWindow";
import type { Box, Grip, TasksPlace } from "../studio/talkWindow";
import { CHAT } from "../texts/chat";
import "../styles/talkwindow.css";

export type TalkWindowCtl = {
  /** the element of the window (the bar when closed); its parent is the canvas area */
  ref: (el: HTMLElement | null) => void;
  /** the open window's size; undefined while it is closed or not measured yet (the stylesheet has the default) */
  style: CSSProperties | undefined;
  size: Box | null;
  max: Box | null;
  tasks: TasksPlace;
  toggleTasks: () => void;
  showTasks: () => void;
  press: (e: PointerEvent<HTMLElement>, grip: Grip) => void;
  key: (e: KeyboardEvent<HTMLElement>) => void;
  reset: () => void;
};

export function useTalkWindow(open: boolean): TalkWindowCtl {
  const [canvas, setCanvas] = useState<Box | null>(null);
  const [kept, setKept] = useState(() => readTalk());
  // the tasks over the chat (a window too narrow for two columns): for this opening only, never kept
  const [over, setOver] = useState(false);
  // while a grip is pulled: whether two columns fit at the width pulled to
  const [fitsNow, setFitsNow] = useState<boolean | null>(null);
  useEffect(() => {
    if (!open) setOver(false);
  }, [open]);

  const el = useRef<HTMLElement | null>(null);
  const watched = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: HTMLElement | null) => {
    watched.current?.disconnect();
    watched.current = null;
    el.current = node;
    const host = node?.parentElement;
    if (!host || typeof ResizeObserver === "undefined") return;
    const read = () => setCanvas((c) => (c && c.w === host.clientWidth && c.h === host.clientHeight ? c : { w: host.clientWidth, h: host.clientHeight }));
    watched.current = new ResizeObserver(read);
    watched.current.observe(host);
    read();
  }, []);

  const size = canvas ? talkSize(kept, canvas) : null;
  const now = useRef({ size, canvas, kept });
  now.current = { size, canvas, kept };
  const keep = useCallback((next: typeof kept) => {
    keepTalk(next);
    setKept(next);
  }, []);

  const press = useCallback((e: PointerEvent<HTMLElement>, grip: Grip) => {
    const { size: from, canvas: on } = now.current;
    const win = el.current;
    if (e.button !== 0 || !from || !on || !win) return;
    e.preventDefault();      // no text is selected while it is pulled
    const target = e.currentTarget, id = e.pointerId, x = e.clientX, y = e.clientY;
    target.focus({ preventScroll: true });
    target.setPointerCapture(id);
    let to = from;
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== id) return;
      to = dragTalk(from, grip, m.clientX - x, m.clientY - y, on);
      win.style.width = `${to.w}px`;
      win.style.height = `${to.h}px`;
      setFitsNow(twoColumnsFit(to.w));
    };
    const end = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== id) return;
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
      setFitsNow(null);
      if (to.w !== from.w || to.h !== from.h) keep(keepSize(now.current.kept, from, to));
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
  }, [keep]);
  const reset = useCallback(() => keep({ ...now.current.kept, w: null, h: null }), [keep]);
  const key = useCallback((e: KeyboardEvent<HTMLElement>) => {
    const { size: from, canvas: on } = now.current;
    if (!from || !on || e.ctrlKey || e.metaKey || e.altKey) return;
    const to = e.key === "Enter" ? null : keyTalk(from, e.key, on);
    if (!to && e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (to) keep(keepSize(now.current.kept, from, to));
    else reset();
  }, [keep, reset]);

  const fits = fitsNow ?? (size ? twoColumnsFit(size.w) : true);
  const fitsRef = useRef(fits);
  fitsRef.current = fits;
  const toggleTasks = useCallback(() => {
    if (fitsRef.current) keep({ ...now.current.kept, folded: !now.current.kept.folded });
    else setOver((x) => !x);
  }, [keep]);
  const showTasks = useCallback(() => {
    if (!fitsRef.current) setOver(true);
    else if (now.current.kept.folded) keep({ ...now.current.kept, folded: false });
  }, [keep]);

  const w = size?.w, h = size?.h;
  const style = useMemo(() => (open && w !== undefined && h !== undefined ? { width: w, height: h } : undefined), [open, w, h]);
  return { ref, style, size, max: canvas ? clampTalk(talkMax(canvas), canvas) : null, tasks: tasksPlace(fits, kept.folded, over), toggleTasks, showTasks, press, key, reset };
}

/** The top edge (one stop of the keyboard, the arrow keys on it) and the two top corners. */
export function TalkGrips({ ctl }: { ctl: TalkWindowCtl }) {
  const t = useTexts(CHAT);
  const { size, max, press, reset } = ctl;
  return (
    <>
      <div
        className="sn-talkgrip sn-talkgrip-top"
        role="separator"
        aria-orientation="horizontal"
        tabIndex={0}
        aria-label={t.sizeAria}
        aria-valuemin={Math.min(TALK_MIN.h, max?.h ?? TALK_MIN.h)}
        aria-valuemax={max?.h}
        aria-valuenow={size?.h}
        aria-valuetext={size ? t.sizeNow(size.w, size.h) : undefined}
        title={t.sizeTitle}
        onPointerDown={(e) => press(e, "top")}
        onDoubleClick={reset}
        onKeyDown={ctl.key}
      />
      <div className="sn-talkgrip sn-talkgrip-corner left" aria-hidden="true" title={t.sizeTitle} onPointerDown={(e) => press(e, "left")} onDoubleClick={reset} />
      <div className="sn-talkgrip sn-talkgrip-corner right" aria-hidden="true" title={t.sizeTitle} onPointerDown={(e) => press(e, "right")} onDoubleClick={reset} />
    </>
  );
}
