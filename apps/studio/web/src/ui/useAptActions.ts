// Delete and L on the plan (T028, H342; the approved proposal H337 v3, section 06): take the interiors of the selected
// apartments out (a variant of its own, `apartments_take_out`) and lock or unlock them by hand (`apartments_lock`). Each
// is one step of the studio's one undo (studio/undo.ts, domain "apartments"): Ctrl+Z after a take-out goes back to the
// variant before it (`variant_open`; nothing is deleted, the taken-out node stays in the tree), Ctrl+Y to it again; a
// lock's step sets the hand locks back as they were.
import { useEffect, useRef } from "react";
import { call } from "../api";
import { aptList, lockChange, roomLockChange, takeOutOf } from "../studio/aptMarks";
import type { AptMark } from "../studio/aptMarks";
import type { ApartmentsState, SelectionItem } from "../studio/contract";
import { studioUndo } from "../studio/undo";
import type { Entry, Outcome } from "../studio/undo";

type TakeOutAnswer = { node: string | null; before: string | null; taken: string[]; skipped: string[]; state: ApartmentsState };
type LockAnswer = { before: Record<string, boolean | null>; state: ApartmentsState };
type RoomsAnswer = { before: string[]; room_locks: string[]; state: ApartmentsState };
type Data =
  | { kind: "take_out"; folder: string; sid: string; before: string | null; node: string | null; taken: string[] }
  | { kind: "rooms"; folder: string; sid: string; before: Record<string, Record<string, boolean>>; after: Record<string, Record<string, boolean>> }
  | { kind: "lock"; folder: string; sid: string; before: Record<string, boolean | null>; after: Record<string, boolean | null> };

export type AptActionsDeps = {
  folder: string | null;
  sid: string | null;
  marks: Record<string, AptMark>;
  /** a variant made the one in use again (the page's goBack without its words): the project, the designs, the steps */
  goTo: (id: string) => Promise<boolean>;
  /** the designs and the steps read again after a change */
  reload: () => void;
  say: (msg: string, err?: boolean) => void;
};

const DOMAIN = "apartments";

export function useAptActions(d: AptActionsDeps) {
  const ref = useRef(d);
  ref.current = d;

  useEffect(() => {
    const act = async (which: "undo" | "redo", e: Entry): Promise<Outcome> => {
      const x = e.data as Data | undefined;
      const now = ref.current;
      if (!x || x.folder !== now.folder) return "gone";
      if (x.kind === "take_out") {
        const id = which === "undo" ? x.before : x.node;
        if (!id) return { refused: "the variant before it is not known" };
        return (await now.goTo(id)) ? "done" : { refused: `${id} could not be made the one in use` };
      }
      if (x.kind === "rooms") {
        // H350: each apartment's rooms set back (or again) as they were
        for (const [apt, rooms] of Object.entries(which === "undo" ? x.before : x.after))
          await call<RoomsAnswer>("rooms_lock", { folder: x.folder, subdivision: x.sid, apartment: apt, rooms });
        now.reload();
        return "done";
      }
      await call<LockAnswer>("apartments_lock", { folder: x.folder, subdivision: x.sid, apartments: which === "undo" ? x.before : x.after });
      now.reload();
      return "done";
    };
    return studioUndo.register(DOMAIN, { undo: (e) => act("undo", e), redo: (e) => act("redo", e) });
  }, []);

  /** Delete: the interiors of `apts` taken out (those with one). */
  const takeOut = async (apts: string[]): Promise<void> => {
    const { folder, sid, marks, say, reload } = ref.current;
    if (!folder || !sid) return;
    const go = takeOutOf(apts, marks);
    if (!go.length) {
      say(`${aptList(apts)} ${apts.length === 1 ? "has" : "have"} no interior to take out`, true);
      return;
    }
    try {
      const r = await call<TakeOutAnswer>("apartments_take_out", { folder, subdivision: sid, apartments: go });
      studioUndo.record(DOMAIN, sid, `taking out ${aptList(r.taken)}`, { kind: "take_out", folder, sid, before: r.before, node: r.node, taken: r.taken } satisfies Data);
      reload();
      say(`Taken out: ${aptList(r.taken)}. The next run of Apartments places ${r.taken.length === 1 ? "it" : "them"} again; Ctrl+Z brings ${r.taken.length === 1 ? "it" : "them"} back`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), true);
    }
  };

  /** L: lock the selection, or unlock it when every one is locked. True when the locks were changed. */
  const toggleLock = async (apts: string[]): Promise<boolean> => {
    const { folder, sid, marks, say, reload } = ref.current;
    if (!folder || !sid) return false;
    const change = lockChange(apts, marks);
    if (!change) return false;
    try {
      const r = await call<LockAnswer>("apartments_lock", { folder, subdivision: sid, apartments: change });
      const locking = Object.values(change).some((v) => v);
      const names = Object.keys(change);
      studioUndo.record(DOMAIN, sid, `${locking ? "locking" : "unlocking"} ${aptList(names)}`, { kind: "lock", folder, sid, before: r.before, after: change } satisfies Data);
      reload();
      say(locking ? `Locked: ${aptList(names)}. Every step keeps ${names.length === 1 ? "it" : "them"} as ${names.length === 1 ? "it is" : "they are"}` : `Unlocked: ${aptList(names)}`);
      return true;
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), true);
      return false;
    }
  };

  /** H350, L on selected rooms: lock them, or unlock them when every one is locked (one call per apartment). */
  const toggleRoomLock = async (sel: SelectionItem[]): Promise<void> => {
    const { folder, sid, marks, say, reload } = ref.current;
    if (!folder || !sid) return;
    const change = roomLockChange(sel, marks);
    if (!change) {
      say("Only rooms of an interior in use can be locked", true);
      return;
    }
    const before: Record<string, Record<string, boolean>> = {};
    try {
      for (const [apt, rooms] of Object.entries(change)) {
        const r = await call<RoomsAnswer>("rooms_lock", { folder, subdivision: sid, apartment: apt, rooms });
        before[apt] = Object.fromEntries(Object.keys(rooms).map((k) => [k, r.before.includes(k)]));
      }
    } catch (e) {
      reload();
      say(e instanceof Error ? e.message : String(e), true);
      return;
    }
    const names = sel.filter((x) => x.room && change[x.apartment]?.[x.room.key] !== undefined).map((x) => `${x.room!.name} (${x.apartment})`);
    const locking = Object.values(change).some((m) => Object.values(m).some((v) => v));
    studioUndo.record(DOMAIN, sid, `${locking ? "locking" : "unlocking"} ${names.join(", ")}`, { kind: "rooms", folder, sid, before, after: change } satisfies Data);
    reload();
    say(locking ? `Locked: ${names.join(", ")}. Its walls, doors and furniture stay when the apartment is placed again` : `Unlocked: ${names.join(", ")}`);
  };

  return { takeOut, toggleLock, toggleRoomLock };
}
