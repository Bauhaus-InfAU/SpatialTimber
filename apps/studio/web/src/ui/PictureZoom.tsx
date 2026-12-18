/** @jsxRuntime automatic */
// A picture of the design sheet shown large (H099; the rules in studio/zoom.ts). `PictureZoom` wraps the sheet's body
// (an element of its own with `display: contents`, so the sheet's layout stays) and shows the overlay; `Zoomable` is a
// picture's frame on the sheet, a button that opens it. Each picture names its block and how it is drawn large
// (`render`, given the room it has in pixels): the sheet's drawings are drawn again at that size with names, areas and
// furniture, a PNG is scaled to fit. The overlay lies over the whole window: in a root of its own on the body, so no
// stacking or transform of the drawer confines it (a root, not a portal: the portal's bare `react-dom` import would put
// a second piece of React in the studio's own chunk, tests/bundle.test.ts), with the page's settings handed on. While it
// is open it takes every key (Esc, the arrows) before the canvas does, the close button has the focus, and closing
// gives the focus back to the picture shown last. Its styles (styles/zoom.css) are imported by JobSheet.tsx, so the
// node tests render this module.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { JOBS } from "../texts/jobs";
import { bigFrame, fitSize, placeIn, zoomKey, zoomReduce } from "../studio/zoom";
import type { ZoomAt } from "../studio/zoom";
import { SettingsContext, useSettings } from "./useSettings";

/** A picture as the overlay shows it: the caption, a few lines under it, and how it is drawn in `frame` pixels. */
export type ZoomItem = { caption: string; lines?: (string | null | undefined)[]; render: (frame: [number, number]) => ReactNode };

type Reg = Map<string, { block: string; item: { current: ZoomItem } }>;
type Api = { reg: Reg; open: (block: string, id: string) => void };
const ZoomCtx = createContext<Api | null>(null);

/** The ids of a block's pictures in the order the page shows them. */
function idsOf(root: HTMLElement | null, block: string): string[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>("[data-zoom-block]"))
    .filter((el) => el.dataset.zoomBlock === block)
    .map((el) => el.dataset.zoomId ?? "")
    .filter(Boolean);
}

function useWindowFrame(): [number, number] {
  const get = (): [number, number] => (typeof window === "undefined" ? bigFrame(1280, 800) : bigFrame(window.innerWidth, window.innerHeight));
  const [f, setF] = useState<[number, number]>(get);
  useEffect(() => {
    const on = () => setF(get());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return f;
}

/** `node` drawn in a root of its own on the body while it is not null (the page's settings handed on); the root goes
 *  when it is null or the sheet closes, after the current commit. */
function useLayer(node: ReactNode | null) {
  const S = useSettings();
  const layer = useRef<{ el: HTMLDivElement; root: Root } | null>(null);
  const drop = () => {
    const l = layer.current;
    layer.current = null;
    if (l)
      setTimeout(() => {
        l.root.unmount();
        l.el.remove();
      }, 0);
  };
  useEffect(() => {
    if (node === null) return drop();
    if (!layer.current) {
      const el = document.createElement("div");
      el.className = "pz-layer";
      document.body.appendChild(el);
      layer.current = { el, root: createRoot(el) };
    }
    layer.current.root.render(<SettingsContext.Provider value={S}>{node}</SettingsContext.Provider>);
  });
  useEffect(() => drop, []);
}

/** The sheet's body with its pictures that open large. */
export function PictureZoom({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement | null>(null);
  const reg = useRef<Reg>(new Map()).current;
  const [at, dispatch] = useReducer(zoomReduce, null as ZoomAt);
  const shown = useRef<ZoomAt>(null);
  shown.current = at;
  const open = useCallback((block: string, id: string) => dispatch({ type: "open", block, id }), []);
  const close = useCallback(() => {
    const last = shown.current;
    dispatch({ type: "close" });
    // the focus back on the picture shown last
    const el = last && root.current ? Array.from(root.current.querySelectorAll<HTMLElement>("[data-zoom-id]")).find((x) => x.dataset.zoomId === last.id) : null;
    el?.focus();
  }, []);
  const step = useCallback((dir: 1 | -1) => {
    const cur = shown.current;
    if (cur) dispatch({ type: "step", dir, ids: idsOf(root.current, cur.block) });
  }, []);
  const entry = at ? reg.get(at.id) : undefined;
  // the picture went away (the sheet changed under it): closed
  useEffect(() => {
    if (at && !reg.has(at.id)) dispatch({ type: "close" });
  });
  useEffect(() => {
    if (!at) return;
    const onKey = (e: KeyboardEvent) => {
      // every key is the overlay's while it is open: the canvas and the sheet behind it do not see it
      e.stopImmediatePropagation();
      const k = zoomKey(e.key);
      if (!k) return;
      e.preventDefault();
      if (k === "close") close();
      else step(k === "next" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [at, close, step]);
  const frame = useWindowFrame();
  const ids = at ? idsOf(root.current, at.block) : [];
  useLayer(at && entry ? <ZoomView item={entry.item.current} place={placeIn(ids, at.id)} frame={frame} onClose={close} onStep={step} /> : null);
  const api = useMemo(() => ({ reg, open }), [reg, open]);
  return (
    <ZoomCtx.Provider value={api}>
      <div className="pz-root" ref={root}>
        {children}
      </div>
    </ZoomCtx.Provider>
  );
}

/** A picture's frame on the sheet: a button that opens it large (and does `onClick` as well, where the picture did
 *  something before, as a result's picture shows its plan on the canvas). Outside `PictureZoom` a plain frame. */
export function Zoomable({ block, item, className = "", title, onClick, children }: { block: string; item: ZoomItem; className?: string; title?: string; onClick?: () => void; children: ReactNode }) {
  const api = useContext(ZoomCtx);
  const t = useTexts(JOBS);
  const id = useId();
  const ref = useRef(item);
  ref.current = item;
  useEffect(() => {
    if (!api) return;
    api.reg.set(id, { block, item: ref });
    return () => {
      api.reg.delete(id);
    };
  }, [api, id, block]);
  if (!api) return <div className={className}>{children}</div>;
  return (
    <button
      type="button"
      className={`pz-thumb ${className}`}
      data-zoom-block={block}
      data-zoom-id={id}
      title={title ?? t.showLarge(item.caption)}
      aria-haspopup="dialog"
      onClick={() => {
        onClick?.();
        api.open(block, id);
      }}
    >
      {children}
    </button>
  );
}

/** The overlay: the picture at the largest size that fits, its caption and lines, its place in the block, the steps
 *  and the close button; a click outside the picture closes it. */
export function ZoomView({ item, place, frame, onClose, onStep }: {
  item: ZoomItem;
  place: { n: number; of: number; prev: boolean; next: boolean };
  frame: [number, number];
  onClose: () => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const closeBtn = useRef<HTMLButtonElement | null>(null);
  const t = useTexts(JOBS);
  useEffect(() => closeBtn.current?.focus(), []);
  const lines = (item.lines ?? []).filter((x): x is string => !!x && !!x.trim());
  return (
    <div className="pz-back" role="dialog" aria-modal="true" aria-label={item.caption} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <figure className="pz-fig">
        <div className="pz-pic">{item.render(frame)}</div>
        <figcaption className="pz-cap">
          <div className="pz-cap-text">
            <span className="pz-caption">{item.caption}</span>
            {lines.map((l, i) => (
              <span key={i} className="pz-line">{l}</span>
            ))}
          </div>
          <div className="pz-act">
            {place.of > 1 && (
              <>
                <button type="button" className="pz-btn" disabled={!place.prev} onClick={() => onStep(-1)} aria-label={t.prevPicture} title={t.prevPictureKey}>
                  <Arrow d="M15 6l-6 6 6 6" />
                </button>
                <span className="pz-n num">{t.nOf(place.n, place.of)}</span>
                <button type="button" className="pz-btn" disabled={!place.next} onClick={() => onStep(1)} aria-label={t.nextPicture} title={t.nextPictureKey}>
                  <Arrow d="M9 6l6 6-6 6" />
                </button>
              </>
            )}
            <button type="button" ref={closeBtn} className="pz-btn pz-close" onClick={onClose} aria-label={t.closePicture} title={t.closeEsc}>
              <Arrow d="M6 6l12 12M18 6L6 18" />
            </button>
          </div>
        </figcaption>
      </figure>
    </div>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** A PNG shown large: scaled to the largest size that fits `frame`, its aspect kept (its own size until it loads). */
export function BigImg({ src, alt, frame }: { src: string; alt: string; frame: [number, number] }) {
  const [nat, setNat] = useState<{ src: string; w: number; h: number } | null>(null);
  const size = nat && nat.src === src ? fitSize(nat.w, nat.h, frame[0], frame[1]) : null;
  return (
    <img
      className="pz-img"
      src={src}
      alt={alt}
      style={size ? { width: size[0], height: size[1] } : { maxWidth: frame[0], maxHeight: frame[1] }}
      onLoad={(e) => setNat({ src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
    />
  );
}
