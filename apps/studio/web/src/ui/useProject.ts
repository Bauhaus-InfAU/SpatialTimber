// The project on the server (DESIGN.md section 1): new, open (the last one is opened again on load), the building saved
// at every change into its version (AP18: a version is fixed once a subdivision is chosen on it; the first change of a
// fixed building makes the next version), choose, open another subdivision. No Save: the server writes every step.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { ExportDoc } from "../building/her";
import type { BuildingInputs } from "../building/model";
import { apartmentsOf } from "../building/subdivision";
import type { Apartment, ChosenSubdivision } from "../building/subdivision";
import type { Info, SubdivisionDoc, SubdivisionRef } from "../studio/contract";
import { draftOf, parseProjectAnswer, parseSubdivision, parseVersions, refix, versionOf, withBuilding } from "../studio/project";
import type { OpenedProject } from "../studio/project";
import { setProjectsRoot, shownFolder } from "../studio/folderShown";
import type { SaveTarget, Shown } from "../studio/stages";
import { LAST_PROJECT_KEY, readKey } from "../studio/storage";
import { afterBuildingChange, supportsOnly } from "../studio/chain";
import { precheck, precheckOf } from "../site/precheck";
import { textsIn } from "@spatialtimber/ui/lang";
import { FRAME } from "../texts/frame";
import { saidError } from "../texts/server";

/** the frame's texts in the language shown when a note is worded */
const tx = () => textsIn(FRAME);

const LAST = LAST_PROJECT_KEY;   // studio/storage.ts: the last project kept under the old name is taken over
const SAVE_DELAY_MS = 700;

function remember(folder: string | null) {
  try {
    if (folder) localStorage.setItem(LAST, folder);
    else localStorage.removeItem(LAST);
  } catch {
    /* storage may be blocked; the page works without it */
  }
}
function recalled(): string | null {
  try {
    return readKey(LAST);
  } catch {
    return null;
  }
}
const message = (e: unknown) => saidError(e);      // a refusal of the server in the language shown (texts/server.ts)

/** The project once a change of the building is saved into `version` (H300, studio/chain.ts): that version in use, the
 *  subdivision in use only when it lies on it. */
function inUseAfter(o: OpenedProject, version: string): OpenedProject {
  const u = afterBuildingChange({ building: o.buildingInUse, subdivision: o.current }, version, o.subdivisions);
  return u.subdivision === o.current && u.building === o.buildingInUse
    ? o
    : { ...o, buildingInUse: u.building, current: u.subdivision, subdivision: u.subdivision ? o.subdivision : null, project: { ...o.project, current: u.subdivision } };
}

export type Toast = { msg: string; err?: boolean; at: number };

export function useProject() {
  const [info, setInfo] = useState<Info | null>(null);
  const rootRef = useRef<string | null>(null);   // the projects folder, for a folder as shown (studio/folderShown.ts)
  const [infoError, setInfoError] = useState<string | null>(null);
  const [opened, setOpenedState] = useState<OpenedProject | null>(null);
  const [booting, setBooting] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);
  // the last error said, kept beside the state so a caller can read what a function it awaited said (a change card's
  // reason when the page's own control refused, studio/changeCommands.ts)
  const saidErr = useRef<Toast | null>(null);
  const say = useCallback((msg: string, err = false) => {
    const t = { msg, err, at: Date.now() };
    if (err) saidErr.current = t;
    setToast(t);
  }, []);
  /** The words of the last error said at or after `since` (ms), or null. */
  const lastError = useCallback((since: number): string | null => (saidErr.current && saidErr.current.at >= since ? saidErr.current.msg : null), []);
  // subdivision.json per id, as received this session (a fallback when an answer does not carry it)
  const docs = useRef<Record<string, SubdivisionDoc>>({});
  // the project as last set, at once (a save queued behind another one reads it before React renders)
  const openedRef = useRef<OpenedProject | null>(null);
  const setOpened = useCallback((fn: (o: OpenedProject | null) => OpenedProject | null) => {
    openedRef.current = fn(openedRef.current);
    setOpenedState(openedRef.current);
  }, []);
  /** The version this page made from its drawing (the first change of a fixed building) and the one it came from. */
  const created = useRef<{ id: string; from: string } | null>(null);

  const take = useCallback(
    (o: OpenedProject) => {
      if (o.current && o.subdivision) docs.current[o.current] = o.subdivision;
      setOpened(() => ({ ...o, subdivision: o.subdivision ?? (o.current ? docs.current[o.current] ?? null : null) }));
      remember(o.folder);
    },
    [setOpened],
  );

  const openProject = useCallback(
    async (folder: string) => {
      const o = parseProjectAnswer(await api.projectOpen(folder));
      docs.current = {};
      created.current = null;
      take(o);
      say(tx().projectOpened(o.project.name));
      return o;
    },
    [say, take],
  );

  const newProject = useCallback(
    async (name: string, building: BuildingInputs, folder?: string, fromStudio?: string) => {
      const o = parseProjectAnswer(await api.projectNew(name, folder, fromStudio));
      docs.current = {};
      created.current = null;
      const d = draftOf(o.buildings);
      if (!fromStudio && d && !d.building) {
        await api.projectBuilding(o.folder, building, d.id);
        take({ ...o, buildings: withBuilding(o.buildings, d.id, building) });
      } else take(o);
      say(tx().projectStarted(o.project.name, shownFolder(o.folder, rootRef.current)));
      return o;
    },
    [say, take],
  );

  /** Start over in a project with a kept start: a new empty one from it, remembered as the project to open when the page
   *  mounts anew (ui/App.tsx). A change of the building not sent yet belongs to the old project and is let go. */
  const startAgain = useCallback(async () => {
    const o = openedRef.current;
    if (!o) return;
    const pend = pending.current;
    if (pend.timer) clearTimeout(pend.timer);
    pending.current = { timer: null, building: null, target: null };
    const r = await api.projectStartOver(o.folder);
    remember(r.folder);
  }, []);

  const closeProject = useCallback(() => {
    setOpened(() => null);
    remember(null);
  }, [setOpened]);

  useEffect(() => {
    api
      .info()
      .then((i) => {
        precheck.on = precheckOf(i);   // Q2 (T032): the switch of the pre-check, before the state change renders
        rootRef.current = i.projects_root ?? null;
        setProjectsRoot(i.projects_root ?? null);
        setInfo(i);
        setInfoError(null);
      })
      .catch((e) => setInfoError(message(e)));
    const last = recalled();
    if (!last) {
      setBooting(false);
      return;
    }
    openProject(last)
      .catch(() => remember(null))
      .finally(() => setBooting(false));
    // once at start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── the building, saved after a short pause into its version; one save at a time, in order ──
  const pending = useRef<{ timer: ReturnType<typeof setTimeout> | null; building: BuildingInputs | null; target: SaveTarget | null }>({ timer: null, building: null, target: null });
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  /** Send the waiting change now; resolves false when it was not saved (it is kept and sent again with the next one). */
  const flushBuilding = useCallback((): Promise<boolean> => {
    const pend = pending.current;
    if (pend.timer) clearTimeout(pend.timer);
    pend.timer = null;
    const b = pend.building;
    const target = pend.target;
    pend.building = null;
    pend.target = null;
    if (!b || !target) return chain.current;
    chain.current = chain.current.then(async () => {
      const o = openedRef.current;
      if (!o) return false;
      try {
        // a first change of a fixed building makes a new version; a second change sent before the page knew it goes into
        // that version (H300: never into another version not fixed that is not in use)
        const made = created.current;
        const madeV = made && "from" in target && made.from === target.from ? o.buildings.find((v) => v.id === made.id && !v.fixed) ?? null : null;
        const version = "version" in target ? target.version : madeV?.id ?? null;
        if (version) {
          await api.projectBuilding(o.folder, b, version);
          setOpened((cur) => (cur && cur.folder === o.folder ? inUseAfter({ ...cur, buildings: withBuilding(cur.buildings, version, b) }, version) : cur));
        } else {
          const from = (target as { from: string }).from;
          // IN94 (H328): the server decides: a change of the supports keeps the design (a new version with a derived
          // floor plan, or written into the one a change of the supports made, or back to an equal version); any other
          // change is today's new version with the steps after it empty
          const r = await api.buildingEdit(o.folder, from, b);
          if (r.kept && r.subdivision) {
            const sid = r.subdivision;
            const subs = Array.isArray(r.subdivisions) ? (r.subdivisions as SubdivisionRef[]) : null;
            const doc = parseSubdivision(r.doc);
            if (doc) docs.current[sid] = doc;
            if (!r.unchanged) created.current = null;
            setOpened((cur) => {
              if (!cur || cur.folder !== o.folder) return cur;
              const ss = subs ?? cur.subdivisions;
              const vs = parseVersions(r.buildings, ss);
              return { ...cur, subdivisions: ss, project: { ...cur.project, subdivisions: ss, current: sid }, buildings: vs, buildingInUse: r.version, current: sid, subdivision: doc ?? docs.current[sid] ?? cur.subdivision };
            });
            if (r.returned) say(tx().buildingAgain(r.version, sid));
            else if (!r.merged && !r.unchanged) say(tx().buildingSupports(r.version, r.from, sid));
            if (r.structure?.run) say(tx().structureAgain(sid, r.structure.run));
            else if (r.structure?.error) say(tx().structureNotAgain(r.structure.error), true);
          } else {
            created.current = { id: r.version, from: r.from ?? from };
            setOpened((cur) => (cur && cur.folder === o.folder ? inUseAfter({ ...cur, buildings: withBuilding(parseVersions(r.buildings, cur.subdivisions), r.version, b) }, r.version) : cur));
            say(tx().buildingStarted(r.version, r.from ?? from));
          }
        }
        return true;
      } catch (e) {
        if (!pending.current.building) {
          pending.current.building = b;
          pending.current.target = target;
        }
        say(tx().buildingNotSaved(message(e)), true);
        return false;
      }
    });
    return chain.current;
  }, [say, setOpened]);
  const saveBuilding = useCallback(
    (b: BuildingInputs, target: SaveTarget | null) => {
      if (!openedRef.current || !target) return;
      // H300 (R35, R44): a change of the building empties the steps after it at once, before the server has it: a new
      // version (`from`) never has a subdivision; a version not fixed keeps one only when it lies on it
      const o = openedRef.current;
      // IN94 (H328): a change of the supports only keeps the floor plan and the design (the server derives it)
      const was = o.buildings.find((v) => v.id === o.buildingInUse)?.building ?? null;
      const keeps = ("version" in target && !!o.current && o.subdivisions.some((s) => s.id === o.current && versionOf(s) === target.version)) || ("from" in target && supportsOnly(was, b));
      if (o.current && !keeps) setOpened((cur) => (cur ? { ...cur, current: null, subdivision: null, project: { ...cur.project, current: null } } : cur));
      const p = pending.current;
      p.building = b;
      p.target = target;
      if (p.timer) clearTimeout(p.timer);
      p.timer = setTimeout(() => void flushBuilding(), SAVE_DELAY_MS);
    },
    [flushBuilding],
  );

  // ── subdivisions ─────────────────────────────────────────────────────────
  /** Choose `ch`, generated on the building `shown` shows (after its waiting change is saved: a first change has made
   *  the next version by then, and the subdivision belongs to that one); its version is fixed from now on. */
  const choose = useCallback(
    async (ch: ChosenSubdivision, doc: ExportDoc, ids: Record<string, string>, shown: Shown) => {
      if (!openedRef.current) throw new Error("no project is open");
      if (!(await flushBuilding())) throw new Error("the building was not saved, so no subdivision was chosen; try again");
      const o = openedRef.current;
      if (!o) throw new Error("no project is open");
      // the version the options were generated on: a first change made a new version from the one shown (H300: never
      // another version not fixed)
      const made = created.current;
      const version = shown.edit === "new" && made && made.from === shown.version ? made.id : shown.version;
      const r = await api.subdivisionChoose(o.folder, ch, doc, ids, version);
      const apartments: Apartment[] = Array.isArray(r.apartments) ? r.apartments : apartmentsOf(ch);
      const sub: SubdivisionDoc = { ...ch, apartments, from: null };
      docs.current[r.id] = sub;
      const vid = r.building ?? version;
      const ref: SubdivisionRef = { id: r.id, key: ch.key, chosen: ch.chosenAt, apartments: apartments.length, accepted: 0, building: vid };
      setOpened((cur) => {
        if (!cur) return cur;
        const subs = cur.subdivisions.some((s) => s.id === r.id) ? cur.subdivisions : [...cur.subdivisions, ref];
        return {
          ...cur,
          project: { ...cur.project, subdivisions: subs, current: r.id },
          subdivisions: subs,
          buildings: refix(cur.buildings, subs),
          current: r.id,
          subdivision: sub,
          buildingInUse: vid,
        };
      });
      say(r.again ? tx().subdivisionAgain(r.id, ch.key, vid) : tx().subdivisionChosen(r.id, ch.key, vid, apartments.length));
      return r.id;
    },
    [flushBuilding, say, setOpened],
  );

  const openSubdivision = useCallback(
    async (id: string) => {
      const o = openedRef.current;
      if (!o) return;
      await flushBuilding();
      const r = await api.subdivisionOpen(o.folder, id);
      const doc = parseSubdivision(r.subdivision) ?? docs.current[id] ?? null;
      if (doc) docs.current[id] = doc;
      const vid = r.building ?? versionOf(o.subdivisions.find((s) => s.id === id));
      setOpened((cur) => (cur ? { ...cur, current: r.current ?? id, project: { ...cur.project, current: r.current ?? id }, subdivision: doc, buildingInUse: vid } : cur));
      if (!doc) say(tx().noDrawing(id), true);
    },
    [flushBuilding, say, setOpened],
  );

  /** Re-read the project (the subdivisions' counts of accepted designs); the versions' buildings stay as this page saved them. */
  const refresh = useCallback(async () => {
    const opened0 = openedRef.current;
    if (!opened0) return;
    try {
      const o = parseProjectAnswer(await api.projectOpen(opened0.folder));
      setOpened((cur) => {
        if (!cur || cur.folder !== o.folder) return cur;
        const known = new Set(cur.buildings.map((v) => v.id));
        const vs = [...cur.buildings, ...o.buildings.filter((v) => !known.has(v.id))];
        return { ...cur, subdivisions: o.subdivisions, buildings: refix(vs, o.subdivisions), project: { ...cur.project, name: o.project.name } };
      });
    } catch {
      /* keep what is shown */
    }
  }, [setOpened]);

  return { info, infoError, opened, booting, toast, say, lastError, openProject, newProject, closeProject, startAgain, saveBuilding, flushBuilding, created, choose, openSubdivision, refresh };
}

export type ProjectCtl = ReturnType<typeof useProject>;
