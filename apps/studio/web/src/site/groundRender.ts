// The map's drawing within a frame (H326): drawing every shape of the map at every pan or zoom costs 17 to 110 ms
// (measured in Chrome at 60 to 800 m across, 900 x 700 px; the building outlines and the dashed plot lines cost most), so
// the shapes are drawn into a picture larger than the view (a margin of `MARGIN` on each side), a slice of at most
// `SLICE_MS` per frame, and every frame shows the last finished picture moved and scaled to the view, with the labels
// drawn on top (they stay sharp, upright and apart, and off the plan: `KeepOut`). The band of the floors stacked below the
// first is cleared at every frame, since the map lines up with the first floor only. A new picture is begun at once when the view leaves the picture or
// zooms past `MAX_SCALE`, else once the view has been still for `SETTLE_MS`; until it is finished the old one is shown.
import { NO_KEEP_OUT, drawLabels, groundMatrix, groundSteps, labelBlocked, visibleBox } from "./ground";
import type { GroundData, GroundPaths, GroundTheme, KeepOut, PlanView } from "./ground";
import type { XZ } from "./plan";

export const MARGIN = 0.35;
export const SLICE_MS = 5;
export const SETTLE_MS = 140;
export const MAX_SCALE = 1.6;
/** Draw the pictures on the processor (true) or the graphics card (false). */
export const PICTURE = { cpu: true };

/** What a picture shows: the plan point at its middle, its pixels per metre, its size in CSS pixels. */
export type Shot = { cx: number; cy: number; ppm: number; w: number; h: number };

/** The picture for a view of `w` x `h` CSS pixels: the same middle and scale, `margin` of the view's size more on each side. */
export function shotFor(view: PlanView, w: number, h: number, margin = MARGIN): Shot {
  return { cx: view.centerX, cy: view.centerY, ppm: w / view.metresAcross, w: Math.ceil(w * (1 + 2 * margin)), h: Math.ceil(h * (1 + 2 * margin)) };
}

/** Where the picture goes on the view: its top left and its size in CSS pixels (drawImage). */
export function placeShot(s: Shot, view: PlanView, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const ppm = w / view.metresAcross, k = ppm / s.ppm;
  return { x: w / 2 + (s.cx - view.centerX) * ppm - (s.w / 2) * k, y: h / 2 + (s.cy - view.centerY) * ppm - (s.h / 2) * k, w: s.w * k, h: s.h * k };
}

/** Does the picture hold the whole view, at a scale within `maxScale` of the view's? */
export function shotServes(s: Shot, view: PlanView, w: number, h: number, maxScale = MAX_SCALE): boolean {
  const ppm = w / view.metresAcross, k = ppm / s.ppm;
  if (!(k <= maxScale && k >= 1 / maxScale)) return false;
  const p = placeShot(s, view, w, h);
  return p.x <= 0.5 && p.y <= 0.5 && p.x + p.w >= w - 0.5 && p.y + p.h >= h - 0.5;
}

/** Is the picture exactly the view's (same scale and middle), so nothing is left to sharpen? */
export const shotExact = (s: Shot, view: PlanView, w: number): boolean =>
  Math.abs(w / view.metresAcross - s.ppm) < 1e-9 && Math.abs(s.cx - view.centerX) < 1e-9 && Math.abs(s.cy - view.centerY) < 1e-9;

type Pic = { shot: Shot; canvas: HTMLCanvasElement; key: string };
type Job = { shot: Shot; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; steps: Generator<void, void, void>; key: string };

/** One map canvas's drawing: `set` gives it the data, the view, the size and the theme; it draws within frames. */
export class GroundRenderer {
  private front: Pic | null = null;
  private job: Job | null = null;
  private spare: HTMLCanvasElement[] = [];
  private raf = 0;
  private settle: ReturnType<typeof setTimeout> | null = null;
  private st: { d: GroundData; P: GroundPaths; view: PlanView; w: number; h: number; dpr: number; T: GroundTheme; anchor: XZ; bearing: number; turn: number; key: string; keep: KeepOut } | null = null;
  /** the last frames' times (ms): what showing the picture and the labels took, and the slices */
  readonly times = { frame: [] as number[], slice: [] as number[], image: [] as number[], labels: [] as number[] };

  constructor(private readonly cv: HTMLCanvasElement) {}

  set(d: GroundData, P: GroundPaths, view: PlanView, w: number, h: number, dpr: number, T: GroundTheme, anchor: XZ, bearing: number, turn: number, key: string, keep: KeepOut = NO_KEEP_OUT): void {
    this.st = { d, P, view, w, h, dpr, T, anchor, bearing, turn, key, keep };
    if (this.front && this.front.key !== key) this.front = null;           // other data, theme or pixels: draw anew
    if (this.job && this.job.key !== key) this.dropJob();
    this.plan();
    this.frame();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    if (this.settle) clearTimeout(this.settle);
    this.front = null;
    this.job = null;
    this.spare = [];
    this.st = null;
  }

  private dropJob(): void {
    if (this.job) this.spare.push(this.job.canvas);
    this.job = null;
  }

  /** Begin a new picture when the one shown no longer serves; sharpen it once the view is still. */
  private plan(): void {
    const s = this.st;
    if (!s) return;
    if (this.settle) { clearTimeout(this.settle); this.settle = null; }
    const serves = (p: { shot: Shot } | null) => !!p && shotServes(p.shot, s.view, s.w, s.h);
    if (!serves(this.front)) {
      if (!serves(this.job)) this.begin();
      return;
    }
    if (!shotExact(this.front!.shot, s.view, s.w))
      this.settle = setTimeout(() => {
        this.settle = null;
        const t = this.st;
        if (t && this.front && !shotExact(this.front.shot, t.view, t.w) && !(this.job && shotExact(this.job.shot, t.view, t.w))) {
          this.begin();
          this.frame();
        }
      }, SETTLE_MS);
  }

  private begin(): void {
    const s = this.st!;
    this.dropJob();
    const shot = shotFor(s.view, s.w, s.h);
    const canvas = this.spare.pop() ?? document.createElement("canvas");
    const W = Math.round(shot.w * s.dpr), H = Math.round(shot.h * s.dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    // drawn on the processor, so a slice's time is its real cost (a canvas on the graphics card draws later, at once)
    const ctx = canvas.getContext("2d", { willReadFrequently: PICTURE.cpu });
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const m = groundMatrix({ metresAcross: shot.w / shot.ppm, centerX: shot.cx, centerY: shot.cy }, shot.w, shot.h, s.anchor, s.bearing);
    this.job = { shot, canvas, ctx, steps: groundSteps(ctx, s.P, m, visibleBox(m, shot.w, shot.h), s.dpr, s.T), key: s.key };
  }

  private frame(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.tick();
    });
  }

  private tick(): void {
    const s = this.st;
    if (!s) return;
    // a slice of the picture in the making
    if (this.job) {
      const t0 = performance.now();
      let done = false;
      while (performance.now() - t0 < SLICE_MS) {
        if (this.job.steps.next().done) { done = true; break; }
        // a canvas records its drawing and paints it later, at once: reading one pixel makes it paint this step now
        if (PICTURE.cpu) this.job.ctx.getImageData(0, 0, 1, 1);
      }
      push(this.times.slice, performance.now() - t0);
      if (done) {
        if (this.front) this.spare.push(this.front.canvas);
        this.front = { shot: this.job.shot, canvas: this.job.canvas, key: this.job.key };
        this.job = null;
        this.plan();
      }
    }
    // the view: the last picture moved and scaled, the labels on top
    const t1 = performance.now();
    const ctx = this.cv.getContext("2d");
    if (!ctx) return;
    const W = Math.round(s.w * s.dpr), H = Math.round(s.h * s.dpr);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (this.front) {
      const p = placeShot(this.front.shot, s.view, s.w, s.h);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.front.canvas, p.x * s.dpr, p.y * s.dpr, p.w * s.dpr, p.h * s.dpr);
    }
    const t2 = performance.now();
    push(this.times.image, t2 - t1);
    const blocked = (X0: number, Y0: number, X1: number, Y1: number) => labelBlocked(X0, Y0, X1, Y1, s.view, s.w, s.h, s.keep);
    drawLabels(ctx, s.d, groundMatrix(s.view, s.w, s.h, s.anchor, s.bearing), s.turn, s.w, s.h, s.dpr, s.T, blocked);
    if (s.keep.band) {
      const ppm = s.w / s.view.metresAcross;
      const Y0 = Math.max(0, s.h / 2 + (s.keep.band[0] - s.view.centerY) * ppm), Y1 = Math.min(s.h, s.h / 2 + (s.keep.band[1] - s.view.centerY) * ppm);
      if (Y1 > Y0) ctx.clearRect(0, Math.floor(Y0 * s.dpr), W, Math.ceil((Y1 - Y0) * s.dpr));
    }
    push(this.times.labels, performance.now() - t2);
    push(this.times.frame, performance.now() - t1);
    this.cv.dataset.ms = (performance.now() - t1).toFixed(2);
    this.cv.dataset.slice = (this.times.slice[this.times.slice.length - 1] ?? 0).toFixed(2);
    this.cv.dataset.ready = this.job ? "drawing" : this.front ? "yes" : "no";
    if (this.job) this.frame();
  }
}

function push(a: number[], v: number) {
  a.push(v);
  if (a.length > 200) a.shift();
}
