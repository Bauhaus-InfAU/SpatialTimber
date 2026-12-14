// The ribbon (T022, IN83, R49; H316; IN88, H320): the steps are buttons that call functions, never views. The Brief
// button first (the building's inputs are the brief's Building tab since IN88), then Floor, Apartments and Walls,
// numbered 1 to 3 and joined by link icons. Linked steps share one frame and one run button ("Run
// all three", "Run both"); a click on a link breaks or joins it; a step on its own keeps its verb (Generate, Fill,
// Optimise). All three start linked, and the links are kept per project in this browser. Only run buttons compute: the
// canvas shows the design in use as far as it exists (`canvasStep`), never the step last clicked.
// No React here: the groups the links make (`groupsOf`), what a group's button runs (`groupRun`), the state and line of
// each step (`chainStates`), the step the canvas stands for (`canvasStep`), and where the links are kept (`readLinks`,
// `keepLinks`).
import { stepN, stepName } from "./steps";
import type { Run, Step } from "./steps";

/** The two links of the chain: Floor to Apartments, Apartments to Walls. */
export type Links = readonly [boolean, boolean];
export const ALL_LINKED: Links = [true, true];
/** The three steps that make the design, in order. */
export const CHAIN: readonly Step[] = ["apartments", "interiors", "structure"];
/** The verb of a step on its own (IN83: Generate, Fill, Optimise). */
export const VERB: Readonly<Record<Step, string>> = { building: "Select", apartments: "Generate", interiors: "Fill", structure: "Optimise" };
/** The small word above a step's name: what kind of function it is. */
export const KIND: Readonly<Record<Step, string>> = { building: "select", apartments: "generate", interiors: "generate", structure: "optimise" };

/** The groups the links make, in order: linked steps share one group. */
export function groupsOf(links: Links): Step[][] {
  const out: Step[][] = [[CHAIN[0]]];
  for (let i = 0; i < links.length; i++) {
    if (links[i]) out[out.length - 1].push(CHAIN[i + 1]);
    else out.push([CHAIN[i + 1]]);
  }
  return out;
}

/** The link `i` broken or joined. */
export const toggleLink = (links: Links, i: 0 | 1): Links => (i === 0 ? [!links[0], links[1]] : [links[0], !links[1]]);

/** The words of a group's run button: the verb of a step on its own, "Run both", "Run all three". */
export const runLabel = (group: readonly Step[]): string => (group.length === 1 ? VERB[group[0]] : group.length === 2 ? "Run both" : "Run all three");

export type GroupRun = {
  steps: Step[];
  arrive: Step;
  /** the first step is made already and runs again */
  again: boolean;
  /** something of the group is not made or out of date: the button is lit */
  lit: boolean;
  /** why the button cannot run now (a step before the group is not made or out of date), or null */
  blocked: string | null;
  title: string;
};

/** What a group's button runs: its steps in order, Floor with its top-ranked plan when more follow. It is blocked while
 *  a step before the group is not made or out of date (that step's own button is lit), and while anything runs. */
export function groupRun(group: readonly Step[], made: number, stale: Partial<Record<Step, boolean>>, running: Step | null = null, needs: string | null = null): GroupRun {
  const first = group[0];
  const n = stepN(first);
  const before = CHAIN.filter((s) => stepN(s) < n);
  const missing = before.find((s) => stepN(s) > made || stale[s]) ?? null;
  const lit = group.some((s) => stepN(s) > made || !!stale[s]);
  // IN88: a group with Floor waits while the building is not complete (`needs`: "needs the supports: Brief, Building")
  const floorNeeds = group.includes("apartments") ? needs : null;
  const blocked = running ? `${stepName(running)} is running: stop it first` : floorNeeds ? floorNeeds : missing ? `${stepName(missing)} first: ${stepN(missing) > made ? "it is not made yet" : "it is out of date"}` : null;
  const names = group.map(stepName).join(", ");
  const title = blocked ?? (group.length === 1 ? `${VERB[first]}: ${names}` : `Run ${names} in order (Floor takes its top-ranked plan)`);
  return { steps: [...group], arrive: group[group.length - 1], again: n <= made, lit, blocked, title };
}

export type ChainState = "done" | "stale" | "next" | "ahead" | "run" | "wait" | "needs";
export type ChainStep = { id: Step; n: number; name: string; kind: string; state: ChainState; line: string };

/** Why a made step is out of date, in words. */
const STALE_WHY: Readonly<Record<Step, string>> = {
  building: "out of date",
  apartments: "out of date: the building changed",
  interiors: "out of date: the floor changed",
  structure: "out of date: an interior changed",
};

/** What Floor's line takes over from the Building block of before (IN88): what the building still needs ("needs the
 *  supports", the words of `studio/briefButton.ts` `needsOf`) and the version of the building changed but not used yet
 *  ("B2"). */
export type FloorFacts = { needs?: string | null; changed?: string | null };

/** Each step of the chain with its state and one line: running, waited for by a run, out of date (amber), done with what
 *  it holds, next to make, or ahead ("after Apartments"). Floor not made says what the building still needs (state
 *  `needs`; the ribbon adds the link "Brief, Building"), else that the building changed ("out of date: the building
 *  changed (B2)") when a changed version is not used yet. */
export function chainStates(
  made: number,
  stale: Partial<Record<Step, boolean>>,
  lines: Partial<Record<Step, string | null>>,
  running: { step: Step } | null,
  run: Run | null,
  runWords: string | null = null,
  busy: Partial<Record<Step, string | null>> = {},
  floor: FloorFacts = {},
): ChainStep[] {
  return CHAIN.map((id) => {
    const n = stepN(id);
    const isRun = running?.step === id;
    const waits = !!run && run.steps.indexOf(id) > run.at;
    let state: ChainState;
    let line: string;
    if (isRun) {
      state = "run";
      line = runWords || "running";
    } else if (waits) {
      state = "wait";
      line = "waits for the run";
    } else if (id === "apartments" && n > made && floor.needs) {
      state = "needs";
      line = floor.needs;
    } else if (id === "apartments" && floor.changed && (n > made || stale[id])) {
      state = "stale";
      line = `${STALE_WHY[id]} (${floor.changed})`;
    } else if (n <= made && stale[id]) {
      state = "stale";
      line = STALE_WHY[id];
    } else if (n <= made) {
      state = "done";
      line = busy[id] || lines[id] || "done";
    } else if (n === made + 1) {
      state = stale[id] ? "stale" : "next";
      line = stale[id] ? STALE_WHY[id] : "not made yet";
    } else {
      state = stale[id] ? "stale" : "ahead";
      line = stale[id] ? STALE_WHY[id] : `after ${stepName(CHAIN[CHAIN.indexOf(id) - 1])}`;
    }
    if (!isRun && !waits && busy[id]) line = busy[id]!;
    return { id, n, name: stepName(id), kind: KIND[id], state, line };
  });
}

/** The step the canvas stands for (IN83: the canvas shows the design in use as far as it exists): the building while it
 *  is being set up (IN88: the brief open on its Building tab, `studio/briefButton.ts` `buildingMode`), or while no floor
 *  plan is in use; the floor plan while no apartment has an interior; the
 *  interiors; the walls once a current structure run exists. */
export function canvasStep(f: { buildingOpen: boolean; hasSubdivision: boolean; interiors: boolean; structureCurrent: boolean }): Step {
  if (f.buildingOpen || !f.hasSubdivision) return "building";
  if (!f.interiors) return "apartments";
  return f.structureCurrent ? "structure" : "interiors";
}

// ── the links, kept per project in this browser ──
type Store = Pick<Storage, "getItem" | "setItem"> | null;
export const linksKey = (project: string): string => `sn.links.${project}`;

/** The links kept for a project; all three linked when none are kept (or the storage refuses). */
export function readLinks(store: Store, project: string): Links {
  if (!store || !project) return ALL_LINKED;
  try {
    const raw = store.getItem(linksKey(project));
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "boolean")) return [v[0] as boolean, v[1] as boolean];
  } catch {
    /* a broken entry reads as the start */
  }
  return ALL_LINKED;
}

export function keepLinks(store: Store, project: string, links: Links): void {
  if (!store || !project) return;
  try {
    store.setItem(linksKey(project), JSON.stringify(links));
  } catch {
    /* a browser that refuses storage keeps them for this page only */
  }
}

/** The browser's storage, or null where there is none. */
export const browserStore = (): Store => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
