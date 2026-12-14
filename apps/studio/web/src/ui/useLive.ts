// The run shown while it runs (R10, H280; studio/live.ts): while a fill or a structure run works, its engine lines are read
// every half second (`fill_live`, `structure_live`, from the last line held on) and played onto the plan one step after
// the other at a pace a person can follow (`paceMs`); the frame goes to the canvas (parts/structureLayer.ts `live`) and
// back to the page (the interiors placed so far, the chat line's words). A run's lines are played to their end before
// the next run's (the structure run step 4 starts after a fill: R21, H284) begin; the last frame stays a moment, then the plan shows the result
// as read. Nothing waits for the playing: the run's own answers come as before. A server without the routes: nothing.
import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "../api";
import { addLines, liveFrame, paceAfter, paceMs, steadyFrame } from "../studio/live";
import type { LiveAnswer, LiveFeed, LiveFrame } from "../studio/live";
import { fillRunning, structureRunning } from "../studio/steps";
import type { Caller, Pending, StepsData } from "../studio/steps";
import { setStructure } from "../parts/structureLayer";

export const LIVE_POLL_MS = 500;
export const LIVE_HOLD_MS = 700;

export function useLive(folder: string | null, sid: string | null, data: StepsData, waiting: Pending, designsInUse: Readonly<Record<string, string>>, caller: Caller = call, hold = false): LiveFrame | null {
  const [feed, setFeed] = useState<LiveFeed | null>(null);
  const [at, setAt] = useState(0);
  const [missing, setMissing] = useState(false);
  const key = folder && sid ? `${folder}|${sid}` : "";
  useEffect(() => {
    setFeed(null);
    setAt(0);
  }, [key]);
  const want: "fill" | "structure" | null = fillRunning(data.fillState) || waiting.fill ? "fill" : structureRunning(data.structureState) || waiting.structure ? "structure" : null;
  const playing = !!feed && (!feed.ended || at < feed.steps.length);
  // the route read: the feed's own while it plays, else the one of the run that works now
  const source = playing ? feed!.source : want;
  const feedRef = useRef(feed);
  feedRef.current = feed;
  useEffect(() => {
    if (!folder || !sid || !source || missing) return;
    let alive = true;
    const read = async () => {
      const f = feedRef.current;
      const since = f && f.source === source ? f.last : -1;
      try {
        const a = await caller<LiveAnswer>(source === "fill" ? "fill_live" : "structure_live", { folder, subdivision: sid, since });
        if (!alive || !a || typeof a !== "object") return;
        // a feed held of an earlier run is never replaced by the newest run of its route while it still plays
        setFeed((cur) => {
          if (cur && cur.source === source && a.run !== cur.run && (!cur.ended || at < cur.steps.length)) return cur;
          if (!cur && a.state !== "running" && a.state !== "collecting" && a.state !== "choosing" && a.state !== "placing" && !want) return cur;
          const next = addLines(cur && cur.source === source ? cur : null, source, a);
          if (next !== cur && next && (!cur || cur.run !== next.run || cur.source !== next.source)) setAt(0);
          return next ?? cur;
        });
      } catch (e) {
        if (e && typeof e === "object" && (e as { status?: number }).status === 404) setMissing(true);
      }
    };
    void read();
    const t = setInterval(() => void read(), LIVE_POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, sid, source, missing, caller]);

  // the playing: one step after the other
  const waitingSteps = feed ? feed.steps.length - at : 0;
  // what the last step cost to draw (H294): from the step set to the paint after it, measured by the next animation
  // frame; the next step waits for at least three times that (studio/live.ts `paceAfter`)
  const stepSet = useRef<number | null>(null);
  const cost = useRef<number | null>(null);
  useEffect(() => {
    const t0 = stepSet.current;
    if (t0 === null || typeof requestAnimationFrame === "undefined") return;
    const id = requestAnimationFrame(() => {
      cost.current = performance.now() - t0;
      stepSet.current = null;
    });
    return () => cancelAnimationFrame(id);
  }, [at]);
  useEffect(() => {
    if (!feed) return;
    if (waitingSteps > 0) {
      const t = setTimeout(() => {
        stepSet.current = performance.now();
        setAt((x) => Math.min(x + 1, feed.steps.length));
      }, paceAfter(paceMs(waitingSteps, feed.ended), cost.current));
      return () => clearTimeout(t);
    }
    // H372: the last frame of a fill stays while the designs it put in use are being read (else the plan shows the
    // designs from before the fill, none on a new floor plan, for the seconds the read takes)
    if (feed.ended && !hold) {
      const t = setTimeout(() => {
        setFeed(null);
        setAt(0);
      }, LIVE_HOLD_MS);
      return () => clearTimeout(t);
    }
  }, [feed, waitingSteps, hold]);

  // a frame that draws what the one before drew is the one before (new lines arrived, nothing else): no new drawing
  const before = useRef<LiveFrame | null>(null);
  const frame = useMemo(() => {
    const next = steadyFrame(before.current, feed && feed.grid ? liveFrame(feed, at, designsInUse) : null);
    before.current = next;
    return next;
  }, [feed, at, designsInUse]);
  useEffect(() => {
    setStructure({ live: frame });
  }, [frame]);
  useEffect(() => () => setStructure({ live: null }), []);
  return frame;
}
