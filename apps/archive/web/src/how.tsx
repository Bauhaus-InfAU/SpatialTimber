// The Apartment Archive's How it works page, in detail: inputs and outputs drawn, every step on one real interior of
// the archive (howExample.json: its row, plan, measures and furniture as this app's server gives them), drawn with the
// same parts as the app; the detail sits in ui's `more` slots under the seven sections.
import { CannotDo, DaylightUnder, EfficiencyUnder, FactsTable, FurnitureLayer, HowFigure, HowFigureRow, HowList, HowSub, HowText, IoFigure, MEASURE_RAMP, MeasureOverlay, PlanDrawing, Walkthrough, WindowsUnder, measureFill, withClearRooms } from "@spatialtimber/ui";
import { num, roomName } from "@spatialtimber/ui";
import type { HowItWorks, Lang } from "@spatialtimber/ui";
import type { ReactNode } from "react";
import type { Furniture, MeasureDetail, Plan, Row } from "./api";
import { ARCHIVE_LINKS, ARCHIVE_PAPER } from "./links";
import EX from "./howExample.json";

const ex = EX as unknown as { row: Row; plan: Plan; detail: MeasureDetail; furniture: Furniture };
const PLAN_EN = withClearRooms(ex.plan as never, ex.furniture as never) as unknown as Plan;
/** The example's rooms named in German by their type (ui `roomName`, the glossary). */
const PLAN_DE = { ...PLAN_EN, rooms: PLAN_EN.rooms.map((r) => ({ ...r, name: roomName(r.type, "de") })) } as Plan;
const R = MEASURE_RAMP;

// ---------------------------------------------------------------- the example, drawn as the app draws it
type Show = "outline" | "rooms" | "furniture" | "eff" | "day" | "win" | "walk" | "shafts" | "wet";
const W = 13.125, H = 6.25, PAD = 0.6;

/** The example interior (13.1 x 6.25 m, 3 rooms) in one of its states, `px` wide; its labels in language `lang`. */
export function Example({ show, px = 400, label, at, lang = "en" }: { show: Show; px?: number; label: string; at?: { x: number; y: number; h: number }; lang?: Lang }) {
  const vw = W + 2 * PAD, vh = H + 2 * PAD, k = vw / px, PLAN = lang === "de" ? PLAN_DE : PLAN_EN;
  const m = show === "eff" || show === "day" || show === "win" || show === "walk" || show === "shafts" || show === "wet" ? show : null;
  const fill = m ? measureFill(PLAN as never, m, ex.row as never) : undefined;
  const under = show === "day" ? <DaylightUnder plan={PLAN as never} detail={ex.detail as never} k={k} />
    : show === "eff" ? <EfficiencyUnder plan={PLAN as never} detail={ex.detail as never} k={k} />
    : show === "win" ? <WindowsUnder plan={PLAN as never} k={k} /> : undefined;
  return (
    <svg className={at ? undefined : "st-canvas"} role="img" aria-label={label} viewBox={`${-PAD} ${-H - PAD} ${vw} ${vh}`} x={at?.x} y={at?.y} width={px} height={at ? at.h : Math.round(vh / k)} style={at ? undefined : { display: "block", maxWidth: "100%", height: "auto", borderRadius: 8 }}>
      {show === "outline" ? <Outline k={k} lang={lang} /> : (
        <PlanDrawing plan={PLAN as never} k={k} dims={false} fill={fill} under={under}
          score={show === "furniture" ? (id) => { const r = PLAN.rooms.find((q) => q.id === id); return r?.score != null ? num(r.score, 0, lang) : undefined; } : undefined}>
          {show === "furniture" || m ? <FurnitureLayer furniture={ex.furniture as never} look={m ? "analysis" : undefined} /> : null}
          {m === "walk" || m === "shafts" || m === "wet" ? <MeasureOverlay plan={PLAN as never} detail={ex.detail as never} measure={m} k={k} /> : null}
        </PlanDrawing>
      )}
    </svg>
  );
}

const KIND: Record<string, { dash?: string; w: number }> = { facade: { w: 0.3 }, party: { dash: "0.25 0.18", w: 0.18 }, core: { dash: "0.08 0.12", w: 0.18 } };
/** The outline's labels, in both languages (the drawing of the brief). */
const OUTLINE_WORDS = {
  en: { entrance: "entrance, 1.25 m", south: "facade, south · 13.125 m", east: "facade, east", neighbour: "wall to the neighbour", core: "stair core", head: "3 rooms · 82 m² · grid 0.625 m" },
  de: { entrance: "Wohnungseingang, 1,25 m", south: "Fassade, Süd · 13,125 m", east: "Fassade, Ost", neighbour: "Wand zum Nachbarn", core: "Treppenhauskern", head: "3 Zimmer · 82 m² · Raster 0,625 m" },
};
/** The brief as the designer gets it: the outline on the grid, its sides by kind, the entrance. */
function Outline({ k, lang }: { k: number; lang: Lang }) {
  const w = OUTLINE_WORDS[lang];
  const t = { font: `600 ${11 * k}px var(--st-sans)`, fill: "var(--st-ink-2)" } as const;
  const e = ex.plan.doors.find((d) => d.entrance)!.at;
  const line = { stroke: "var(--st-ink-2)", strokeWidth: k * 0.6, opacity: 0.3 };
  return (
    <g>
      {Array.from({ length: Math.round(W / 0.625) + 1 }, (_, i) => <line key={"x" + i} x1={i * 0.625} y1={-H} x2={i * 0.625} y2={0} {...line} />)}
      {Array.from({ length: Math.round(H / 0.625) + 1 }, (_, i) => <line key={"y" + i} x1={0} y1={-i * 0.625} x2={W} y2={-i * 0.625} {...line} />)}
      {ex.plan.walls.map((w, i) => { const s = KIND[w.kind] ?? KIND.party; return <line key={i} x1={w.a[0]} y1={-w.a[1]} x2={w.b[0]} y2={-w.b[1]} stroke="var(--st-ink)" strokeWidth={s.w} strokeDasharray={s.dash} />; })}
      <rect x={e[0] - 0.625} y={-e[1] - 0.2} width={1.25} height={0.4} fill={R[8]} />
      <text x={e[0] + 0.85} y={-e[1] + 0.55} style={t}>{w.entrance}</text>
      <text x={W / 2} y={0.5} textAnchor="middle" style={t}>{w.south}</text>
      <text x={W - 0.3} y={-H / 2} textAnchor="end" style={t}>{w.east}</text>
      <text x={8} y={-H - 0.22} textAnchor="middle" style={t}>{w.neighbour}</text>
      <text x={1.56} y={-H - 0.22} textAnchor="middle" style={t}>{w.core}</text>
      <text x={W / 2} y={-H / 2 + 0.6} textAnchor="middle" style={{ ...t, font: `600 ${13 * k}px var(--st-sans)`, fill: "var(--st-ink)" }}>{w.head}</text>
    </g>
  );
}

// ---------------------------------------------------------------- the detail, in ui's parts (e135d2a)
const ex1 = (show: Show, label: string) => <Example show={show} label={label} />;

// 2 Inputs and outputs, in detail
const IO_MORE = (
  <>
    <HowSub>One entry of the archive, drawn</HowSub>
    <HowText>Every entry is one apartment interior. Below is a real one: a 3-room apartment of 82 m², designed on 2 December 2026. The designer received the outline on the left and drew the plan on the right.</HowText>
    <IoFigure
      inputs={[{ title: "The brief", caption: "The apartment's outline on the 0.625 m grid, each side marked by what lies behind it, and where the entrance must be.", drawing: ex1("outline", "The outline of the example"),
        facts: [{ label: "Outline", value: "13.125 × 6.25 m" }, { label: "Type", value: "3 rooms" }, { label: "Facade", value: "south and east" }, { label: "To differ from", value: "2 existing designs" }] }]}
      engine={{ kind: "Learned model + rule engine", title: "AI designer, then the checks", detail: "Claude Opus, then 24 criteria",
        facts: [{ label: "Run", value: "1.2 minutes" }, { label: "Tokens", value: "155,698" }, { label: "Recorded cost", value: "US$ 0.35" }] }}
      outputs={[{ title: "The interior", caption: "The rooms, doors and openings on the grid; windows on every straight piece of outside wall of at least 1.25 m.", drawing: ex1("rooms", "The plan of the example"),
        facts: [{ label: "Rooms and zones", value: "6" }, { label: "Criteria met", value: "24 of 24" }, { label: "Furniture score", value: "97.6" }] }]}
    />
    <HowSub>What one entry keeps</HowSub>
    <FactsTable rows={[
      { label: "The plan", value: "rooms on the grid", note: "every 0.625 m square given to a room, with its doors and openings; in the example living room, open kitchen, bedroom, children's room, bath and hall" },
      { label: "The outline", value: "the kind of each side", note: "facade, neighbour, stair core or public corridor" },
      { label: "The check", value: "24 of 24 met", note: "furniture score 97.6" },
      { label: "The measures", value: "6, shown in this app", note: "efficiency 85 %, daylight 89 %, 0.49 windows per 10 m², 3 walk-through rooms, wet rooms 0 of 1, 1 shaft" },
      { label: "Who designed it", value: "Claude Opus", note: "in Claude Code; model, tool, reasoning effort (here low), the prompt as sent and the brief" },
      { label: "The run", value: "1.2 minutes", note: "155,698 tokens, US$ 0.35 recorded cost" },
    ]} />
    <HowSub>What a visitor puts in and gets out</HowSub>
    <FactsTable rows={[
      { label: "Ranges", value: "on the plot or a card", note: "every interior inside all ranges, best furnished first, as a grid of plans" },
      { label: "A click on a plan", value: "the interior opens", note: "its plan with furniture, where its area goes, and every measure against all interiors of its type" },
      { label: "A measure picked", value: "the plan coloured by it", note: "shows where the value comes from" },
      { label: "An outline drawn", value: "Match an outline", note: "interiors of the same outline at once; others stretched to fit, placed and judged live" },
    ]} />
  </>
);

// 3 How it works, step by step on the example
const STEPS_MORE = (n: SetNames) => (
  <>
    <HowSub>How one interior was made, step by step</HowSub>
    <Walkthrough stages={[
      { title: "A brief", by: "Procedure", figure: ex1("outline", "The brief of the example"),
        text: "A script gives the AI model one apartment outline, the type (here 3 rooms), the project's design files (24 criteria, 2 goals and 4 strategies in force) and a table of the smallest room sizes in grid squares. When the outline already has interiors, the task is an alternative: the new plan must follow a different idea. The example had 2 existing designs to differ from." },
      { title: "An AI model designs it", by: "Learned model", figure: ex1("rooms", "The plan as handed in"),
        text: "The model works alone in a folder of its own and may run only the tools it is given. The prompt forbids relaxing or inventing a requirement. The example: Claude Opus in Claude Code at low reasoning effort, 1.2 minutes.",
        steps: ["Read the brief and the design files.", "Sum up how much outside wall the rooms that need a window take.", "Draw the plan as a grid of letters, one letter per room.", "Run the project's check on it; at most 5 different drawings.", "Hand in the first that passes, with a short concept and its own judgement of the lines no tool covers."] },
      { title: "The check", by: "Rule engine",
        text: "The project's checker judges the plan against every ticked line of the criteria (listed below). A plan that fails a line is not taken. It also compares the plan with the existing designs of the same outline, mirror images included: with 85 % or more of the squares the same, it is the same design, not an alternative.",
        measured: [{ label: "Criteria met", value: "24 of 24" }, { label: "Agreement with E1, E2", value: "41 % at most", note: "below the 85 % limit" }] },
      { title: "The furniture test", by: "Rule engine", figure: ex1("furniture", "The Furnisher's pieces in the example"),
        text: "The Furnisher engine places the standard furniture of each room type along the walls, keeping doors, windows and clearances free. The apartment's score is the room scores averaged by area; it must be at least 90, with every piece placed.",
        steps: ["Each required piece scores 0 (no place for it), 0.75 (one place) or 1 (two or more places).", "Times 0.85 when it fits only in a fallback variant.", "The pieces' scores, weighted (a bedroom's two pieces 0.6 and 0.4, a children's room's 0.7 and 0.3, elsewhere equally), give the room 0 to 100.", "The rooms, averaged by area, give the apartment's score."],
        measured: [{ label: "Living room", value: "92.5" }, { label: "Other rooms", value: "100" }, { label: "Apartment", value: "97.6" }] },
      { title: "Into the archive", by: "Procedure",
        text: "At import the plan is judged again under the rule set and furniture set in force, and only then written to the archive with everything about its making. Nothing in the archive is overwritten. Then the project's code measures it (below)." },
    ]} />
    <HowSub>{`The 24 design criteria of the criteria set “${n.std}”: met by 1,762 of the 1,804 interiors`}</HowSub>
    <HowText>From the project's design files; the numbers are the project's own.</HowText>
    <FactsTable rows={[
      { label: "Rooms", value: "the type's rooms, 1 kitchen", note: "minimum areas: living room 14.7 m², bedroom 9.0, children's room 7.2, kitchen 5.3, bathroom 3.4, WC 2.5, hall 0.7; widths of 2.35 m for living and sleeping rooms; the bedroom is the largest sleeping room" },
      { label: "Loggia", value: "on a facade", note: "entered from the living room" },
      { label: "Room shape", value: "at most 8 corners", note: "one piece; no holes or pinch points; living and sleeping rooms at most 2.5 times as long as wide" },
      { label: "Light", value: "1.25 m of outside wall", note: "for every living room, studio, bedroom, children's room and separate kitchen; no hall on the facade" },
      { label: "Kitchen", value: "open over at least 2.5 m", note: "a kitchen reached only from the living room is open to it" },
      { label: "Access", value: "from the hall", note: "or the living room or studio; from 2 rooms the entrance opens into a hall; no bedroom reached only through the living room or kitchen" },
      { label: "Doors and openings", value: "1.25 m wide", note: "every door and opening; the entrance on the given wall; bedrooms and bathrooms enclosed; 1.1 m beside a free-standing wall" },
      { label: "Furniture", value: "score ≥ 90", note: "the full standard set in every room except the hall" },
    ]} />
    <HowText>{`The 42 interiors designed for a project with the criteria set “${n.bav}” were judged under the 29 criteria of this set as well: 38 meet it. None of the 1,762 meets it; each fails the criterion on the rooms of its apartment type.`}</HowText>
    <HowSub>How each measure is computed</HowSub>
    <HowText>All by the project's own code, the same code the Design Studio uses, read from the plan's grid squares. On the example:</HowText>
    <HowFigureRow items={[
      { figure: ex1("eff", "Efficiency on the example"), caption: "Efficiency: 1 minus the hall's share of the floor. The hall (hatched) takes 15 % here: 85 %." },
      { figure: ex1("day", "Daylight on the example"), caption: "Daylight: the share of the day rooms' floor (living, sleeping and kitchen, measured inside the walls) within 3.75 m of a window, in straight lines inside the room; an open kitchen counts as part of the living room it opens onto. 6.7 m² of the living room and its kitchen lie farther: 89 %." },
      { figure: ex1("win", "Windows on the example"), caption: "Windows per 10 m²: a window is every straight piece of a room's outside wall of at least 1.25 m. 4 windows on 82 m²: 0.49." },
    ]} />
    <HowFigureRow items={[
      { figure: ex1("walk", "Walk-through rooms on the example"), caption: "Walk-through rooms: reached through a living, sleeping room or separate kitchen. The engine judges spaces: the hall is open to the living room, so 3 count." },
      { figure: ex1("wet", "Wet rooms on the example"), caption: "Wet rooms on the facade: the share of bathrooms and WCs with outside wall. The bath lies inside: 0 of 1." },
      { figure: ex1("shafts", "Shafts on the example"), caption: "Shafts: the fewest the apartment needs, each at a wall, every pipe within reach (WC 2.5 m, others 4 m, along walls). 1 here." },
    ]} />
  </>
);

// 4 Where it comes from, in detail
const ORIGIN_MORE = (n: SetNames) => (
  <>
    <HowSub>Who designed the 1,804 interiors</HowSub>
    <HowText>Counted from the archive's own record of each design run. A cured or door-moved interior counts for the model that designed the plan it was made from.</HowText>
    <FactsTable rows={[
      { label: "Claude Opus", value: "1,489", note: "Anthropic, in Claude Code; 42 of them in the Design Studio" },
      { label: "gpt-6-astra", value: "229", note: "OpenAI, in Codex CLI" },
      { label: "Claude Fable 5.1", value: "78", note: "Anthropic, in Claude Code as a subagent" },
      { label: "Claude Opus 5.5", value: "3", note: "Anthropic, in Claude Code" },
      { label: "Claude Sonnet", value: "2", note: "Anthropic, in Claude Code" },
      { label: "Not recorded", value: "3" },
    ]} />
    <HowSub>How they came in</HowSub>
    <FactsTable rows={[
      { label: "Designed new", value: "639", note: "the first interior for its outline in the run" },
      { label: "Designed as an alternative", value: "761", note: "a different idea for an outline that already had interiors" },
      { label: "Cured by a script", value: "175", note: "an earlier plan that failed one rule, mended without AI: door form 95, kitchen zone moved 51, open kitchen 23, room labels swapped 23" },
      { label: "Doors moved", value: "175", note: "an earlier plan whose doors a script moved to where the rules now ask for them" },
      { label: "Design Studio jobs", value: "9", note: "designed in a Design Studio project and confirmed there by a person" },
      { label: "Other", value: "3", note: "analysis runs" },
      { label: "Added from the Design Studio", value: "42", note: `designed for a project with the criteria set “${n.bav}”, on 18 and 19 December 2026: 38 meet this set, 4 meet no criteria set and show only under All plans` },
    ]} />
    <HowText>The archive's design runs ran from 23 November to 8 December 2026: 1,403 runs, a median of 1.9 minutes and about 202,000 tokens each, 58 hours and US$ 774 of recorded cost in all. The cured and door-moved interiors come from the project's earlier design archives of October 2026, designed mostly by gpt-6-astra and Claude Fable 5.1. 291 interiors were designed for outlines from Design Studio projects (inferred from the project their brief names).</HowText>
    <HowSub>The counts</HowSub>
    <FactsTable rows={[
      { label: "1 room (studio)", value: "235" }, { label: "2 rooms", value: "340" }, { label: "3 rooms", value: "475" }, { label: "4 rooms", value: "489" }, { label: "5 rooms", value: "265" },
      { label: "Outlines", value: "604", note: "1 to 29 interiors share one; 229 outlines have a single interior" },
      { label: "Floor area", value: "27 to 146 m²", note: "median 84 m²" },
      { label: "Furniture score", value: "78 to 100", note: `median 97; 90 or more for every interior that meets the criteria set “${n.std}”` },
    ]} />
  </>
);

// 5 How to read the result, in detail
const READ_MORE = (
  <>
    <HowSub>The plot and the ranges</HowSub>
    <HowText>Each line is one interior; each upright axis is one measure, and where a line crosses an axis is that interior's value. Up is always better: for walk-through rooms and shafts fewer is better, so those axes run downwards.</HowText>
    <HowList items={[
      "Drag along an axis for a range: lines outside it fade, and the grid of plans keeps only the interiors inside every range.",
      "Or open a measure's card in the right panel and drag on its ramp: the same range, set where the value is explained. The grey columns show how the interiors of this type spread; the triangle marks this interior.",
      "Click a line or a plan to open that interior: its plan with furniture, where its area goes (one square = 1 m²) and its measures.",
      "Point at a measure to colour the plan by it; click to keep it. The plans in the grid take the same colours.",
      "Each bar says how good this interior is on that measure; longer is better. \"Better than 57 % of 3r\" means 57 % of the 3-room interiors do worse.",
    ]} />
    <HowSub>The axes</HowSub>
    <FactsTable rows={[
      { label: "Type", value: "1 to 5 rooms" }, { label: "Area", value: "m²" },
      { label: "Rooms", value: "count", note: "all rooms and zones, hall and bath included" },
      { label: "Furniture", value: "score", note: "the Furnisher's score; the plot shows 90 to 100" },
      { label: "Efficiency", value: "%", note: "the floor that is rooms, not hall" },
      { label: "Windows", value: "per 10 m²" },
      { label: "Daylight", value: "% daylit", note: "the day rooms' floor, kitchens included, within 3.75 m of a window" },
      { label: "Walk-through", value: "rooms", note: "fewer is better" },
      { label: "Kitchen", value: "open or separate", note: "a choice, not a performance" },
      { label: "Wet on facade", value: "share", note: "bathrooms and WCs with outside wall" },
      { label: "Shafts", value: "count", note: "fewer is better" },
    ]} />
  </>
);

// 6 Limits, in detail
const LIMITS_MORE = (
  <CannotDo items={[
    { title: "No architect's review", text: "The designs were accepted by the checks alone. Only the 9 designs from Design Studio jobs were confirmed by a person." },
    { title: "Walk-through counts spaces", text: "A hall open to the living room makes every room off it count, as in the example." },
    { title: "Windows are not designed", text: "Every straight piece of outside wall of at least 1.25 m counts as a window." },
    { title: "Walls follow the grid", text: "Wall thicknesses come from the grid (a 0.15 m panel), not a design; areas are the clear room areas." },
    { title: "Daylight is a distance", text: "The distance to a window in straight lines, not a lighting simulation: orientation and shading are not counted." },
    { title: "An uneven pool", text: "Some outlines have up to 29 interiors, 229 have one; types and sizes follow the project's buildings." },
  ]} />
);

/** The criteria sets' names as stc names them (`criteriaset`, `criteriaset_long`), in the language of the document. */
export interface SetNames { std: string; stdLong: string; bav: string; bavLong: string }

export const archiveHow = (n: SetNames): HowItWorks => ({
  headline: "1,804 apartment interiors: designed by AI, checked against criteria",
  kind: "Collection",
  does: `A pool of 1,804 apartment interiors, each designed by an AI model inside a given outline, judged under the criteria sets the archive holds and measured by the project's own code. 1,762 meet all 24 criteria of the criteria set “${n.std}”, furniture test included: the page opens on these. 42, designed in the Design Studio for a project with the criteria set “${n.bavLong}”, are judged under this set as well. Narrow the plot to the interiors you want, or draw an outline and see which fit it.`,
  io: {
    inputs: [{ title: "Ranges", detail: "on any measure in the plot" }, { title: "Criteria met", detail: "a criteria set, or all plans" }, { title: "An outline", detail: "drawn on a 0.625 m grid" }],
    engine: { kind: "Collection", title: "Interior archive", detail: "1,804 checked interiors" },
    outputs: [{ title: "Interiors", detail: "ranked by furniture score" }, { title: "Measures", detail: "drawn on the plan" }],
  },
  steps: [
    { title: "Brief", text: "A script gives an AI model one apartment outline, its type and the project's design files." },
    { title: "Design", text: "The model draws the plan on a 0.625 m grid and checks it, at most 5 drawings, handing in the first that passes." },
    { title: "Check", text: `The archive's own runs keep a plan only if it meets all 24 criteria of the criteria set “${n.std}”, a furniture score of 90 or more included. Plans added from the Design Studio are judged under every criteria set the archive holds.` },
    { title: "Measure", text: "The project's code measures efficiency, daylight, windows, walk-through rooms, wet rooms and shafts." },
  ],
  origin: {
    kind: "collection",
    facts: [{ value: "1,804", label: "interiors" }, { value: "604", label: "apartment outlines" }, { value: "1,762", label: `meet all 24 criteria: ${n.std}` }, { value: "≥ 90", label: `furniture score of every interior that meets the criteria set “${n.std}”` }],
    text: `Designed by AI models, each in a run of its own: Claude Opus 1,489, gpt-6-astra 229, Claude Fable 5.1 78, others 8. The archive's own runs kept a plan only after it passed every criterion of the criteria set “${n.std}”; the 42 added from the Design Studio carry the criteria sets they meet. Who made each one, and from which brief, is kept with it.`,
  },
  reading: {
    figure: (
      <HowFigure label="The example interior coloured by daylight: the rooms at the windows daylit, the far part of the living room and its inner kitchen dark" legend={{ lo: "dark", hi: "daylit" }}>
        <Example show="day" px={380} at={{ x: 10, y: 2, h: 196 }} label="The example coloured by daylight" />
      </HowFigure>
    ),
    points: [
      "Each line in the plot is one interior; drag along an axis to keep a range.",
      "Pick a measure in the panel: the plan shows where its value comes from.",
      "The bars compare with every interior of the same type: longer is better.",
      `The plot's menu chooses the criteria set the plans must meet, or all plans; it opens on the criteria set “${n.std}”.`,
    ],
  },
  limits: [
    "Every design was judged by the checks; no architect reviewed each one.",
    "Interiors are drawn on a 0.625 m grid; walls and windows follow the grid.",
    `The measures and criteria are the project's own, not a building code check. The criteria set “${n.bav}” is the project's interpretation of those rules, not an official check.`,
    "Most outlines have one interior, so a freely drawn outline often has none.",
  ],
  sources: [...ARCHIVE_LINKS, ARCHIVE_PAPER],
  more: { 2: IO_MORE, 3: STEPS_MORE(n), 4: ORIGIN_MORE(n), 5: READ_MORE, 6: LIMITS_MORE },
});
