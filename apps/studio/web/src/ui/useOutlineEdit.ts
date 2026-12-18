// Editing the apartment outlines in the Floor step (H296; studio/outlines.ts): the page's side. A double click on an
// apartment of her plan in Floor starts the edit of the subdivision in use; the edit is on while that subdivision is in
// use, the step is Floor and the plan is shown, and ends with Done or Esc (ui/DesignCanvas.tsx `outlines`), with a step
// change, another view, or when another subdivision comes into use (the saved edit, S<n>, among them). After the save
// her canvas shows the new subdivision in use, not the option of the list browsed before, until another option is
// browsed. The structure run of the subdivision an edited one came from is read once, for the step bar's "outdated".
import { useCallback, useEffect, useState } from "react";
import type React from "react";
import { call } from "../api";
import type { ApartmentType, Point2D } from "../building/her";
import type { Apartment, ChosenSubdivision } from "../building/subdivision";
import { apartmentAt, outlineBlock, outlineLine } from "../studio/outlines";
import { notAnApartment, outlineEntry } from "../studio/buildingLayers";
import type { Step } from "../studio/steps";

export type OutlineEdit = {
  /** the outlines are edited now (the design canvas's floor editor shown in Floor) */
  on: boolean;
  /** the line on the plan while on */
  line: string;
  /** her canvas shows the subdivision in use (an edited one, just saved) and not the option browsed */
  showInUse: boolean;
  /** the subdivision the one in use came from had a structure run */
  parentStructure: boolean;
  /** the plan's double click (on the box of both canvases) */
  onDoubleClick: (e: React.MouseEvent<HTMLElement>) => void;
  /** H328: the plan's "Edit apartment outlines" (shown in Floor with a floor plan in use, no edit on): it starts the
   *  edit, or says in words why it cannot */
  entry: boolean;
  start: () => void;
  /** Done, Esc: the edit ends (saved or nothing to save) */
  done: () => void;
  /** a subdivision opened from the floor editor's save while on */
  saved: (id: string) => void;
};

/** The subdivision whose outlines are edited, held by the page above `useBuilding` (her canvas's keys are off while it
 *  is set: Ctrl+Z belongs to the floor editor then). */
export const useOutlineSid = () => useState<string | null>(null);

export function useOutlineEdit(o: {
  state: [string | null, (sid: string | null) => void];
  folder: string | null;
  current: string | null;
  from: string | null;
  sub: (ChosenSubdivision & { apartments: Apartment[] }) | null;
  types: ApartmentType[];
  points: Point2D[];
  step: Step;
  plan: boolean;
  herOn: boolean;
  running: boolean;
  shownKey: string | null;
  inUseKey: string | null;
  optionIndex: number;
  /** a building layer is open on the plan (IN93): its clicks are the layer's */
  layerOpen?: boolean;
  say: (msg: string, err?: boolean) => void;
}): OutlineEdit {
  const [sid, setSid] = o.state;
  const [pin, setPin] = useState<{ sid: string; idx: number } | null>(null);
  const [edited, setEdited] = useState<{ shownKey: string | null } | null>(null);
  const on = !!sid && sid === o.current && o.step === "apartments" && o.plan;
  useEffect(() => {
    if (sid && !on) setSid(null);
  }, [sid, on]);
  // the folder changes: nothing of the other project stays
  useEffect(() => {
    setSid(null);
    setPin(null);
  }, [o.folder]);

  const [parentStructure, setParentStructure] = useState(false);
  useEffect(() => {
    setParentStructure(false);
    if (!o.folder || !o.from) return;
    let gone = false;
    call<{ run?: string | null }>("structure_read", { folder: o.folder, subdivision: o.from })
      .then((r) => {
        if (!gone) setParentStructure(!!r?.run);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [o.folder, o.from]);

  // H328 (2026-12-04: "after generating the floor subdivision (step 1) i am not able to edit the subdivision"):
  // with the brief on its Building tab the canvas was in building mode (no apartments drawn, the double click silent),
  // and a double click off an apartment said nothing; now every refusal is said in words, and the plan has an entry
  const entryState = outlineEntry({ hasSubdivision: !!o.current, floorStep: o.step === "apartments" && o.herOn, layerOpen: !!o.layerOpen, editing: on, plan: o.plan });
  /** The edit started, or the words why not; true when it started. */
  const begin = (): boolean => {
    if (entryState.refuse) {
      o.say(entryState.refuse);
      return false;
    }
    if (!o.sub) {
      o.say(outlineBlock({ step: o.step, plan: o.plan, inUse: null, running: o.running }) ?? "");
      return false;
    }
    const why = outlineBlock({ step: o.step, plan: o.plan, inUse: o.current, running: o.running });
    if (why) {
      o.say(why);
      return false;
    }
    setEdited({ shownKey: o.shownKey });
    setSid(o.current);
    return true;
  };
  const onDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (on || !o.herOn || o.step !== "apartments" || !o.plan) return;
    if (o.layerOpen) {
      o.say(entryState.refuse ?? "");
      return;
    }
    if (o.sub) {
      const svg = e.currentTarget.querySelector("section.sn-planlayer:not(.sn-off) svg.viewer-grid") as SVGSVGElement | null;
      const m = svg?.getScreenCTM();
      if (!svg || !m) return;
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const w = pt.matrixTransform(m.inverse());
      if (!apartmentAt(o.sub, o.types, o.points, { x: w.x, y: w.y })) {
        o.say(notAnApartment());
        return;
      }
    }
    if (begin()) e.preventDefault();
  };
  const done = useCallback(() => setSid(null), [setSid]);
  const saved = useCallback(
    (id: string) => {
      setPin({ sid: id, idx: o.optionIndex });
      setSid(null);
    },
    [o.optionIndex, setSid],
  );
  const showInUse = !!pin && pin.sid === o.current && pin.idx === o.optionIndex;
  return {
    on,
    line: on && sid ? outlineLine(sid, showInUse ? null : edited?.shownKey ?? null, o.inUseKey) : "",
    showInUse,
    parentStructure,
    onDoubleClick,
    entry: entryState.show,
    start: () => void begin(),
    done,
    saved,
  };
}
