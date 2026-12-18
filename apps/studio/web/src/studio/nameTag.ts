// The name of a selected apartment or room on the canvas as a handle (H084, the architect's list of 2026-10-19, backlog items
// 20d and 20e; EDITOR.md 2.5, 3.1, 3.2): its tag opens a list of types (an apartment: the mix's types with their area
// ranges as information, the walls level's type step; a room: the nine room types named as the canvas names them, the
// change entering the apartment as the editor's first step), and a small design sheet icon opens the design sheet of
// the task whose design the apartment shows when there is one. No React here; the tags are drawn by ui/NameTag.tsx and
// the walls level (ui/editor/FloorLevel.tsx).
import type { AptDesigns } from "./contract";
import { typeItems } from "./editor/check";
import { TYPES9 } from "./editor/plan";
import { settingsNow } from "./settings";
import type { Names } from "./settings";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

/** A design sheet to open: the task (`J<n>`) at one of its designs, and its words on the icon. */
export type SheetLink = { job: string; design: string; title: string };

const JOB_OF = /^(J\d+)\//;

/**
 * The design sheet of a design of an apartment: the task that made it, from the apartment's list of designs (AP20),
 * else from the design's id (`J7/F2-03/A`). Null without a design or when no task made it.
 */
export function sheetOf(d: AptDesigns | undefined, design: string | null | undefined, names: Names = settingsNow().names): SheetLink | null {
  if (!design) return null;
  const row = d?.designs?.find((r) => r.id === design);
  const job = row?.job || JOB_OF.exec(design)?.[1] || null;
  if (!job) return null;
  const variant = row?.variant ?? `${job}-${design.split("/").pop()}`;
  return { job, design, title: textsIn(CANVAS).openSheetOf(names.sheet, variant, names.task, job) };
}

/** The design sheet a selected apartment's tag offers: that of its accepted design. */
export const aptSheet = (d: AptDesigns | undefined, names: Names = settingsNow().names): SheetLink | null => sheetOf(d, d?.accepted ?? null, names);

/** The design sheet a selected room's tag offers: that of the design the room belongs to (the one the canvas showed when
 *  it was selected), else of the apartment's accepted design. */
export const roomSheet = (d: AptDesigns | undefined, design: string | null | undefined, names: Names = settingsNow().names): SheetLink | null => sheetOf(d, design ?? d?.accepted ?? null, names);

/** The list of a room's tag from the overview: the nine room types, named as the canvas names them, the current one
 *  marked (a zone type, such as a loggia, is listed once the apartment is entered, where the brief's zones are read). */
export function roomTypeItems(current: string | null): { value: string; label: string; tag: string | null; on: boolean }[] {
  return typeItems(TYPES9, []).map((x) => ({ ...x, on: x.value === current }));
}

/** What a pick in a room's list does: nothing for the current type, else the retype that enters the apartment with it
 *  as the editor's first step (`op: "retype"`, ui/editor/EditorLayer.tsx `enterRetyping`). */
export function roomPick(room: string, current: string | null, type: string): { op: "retype"; room: string; type: string } | null {
  return type === current ? null : { op: "retype", room, type };
}
