// A stand-in of the /api/studio routes for `npm run dev:mock` only (vite.config.ts, mode "mock"): an in-memory
// project, a scripted studio agent that proposes a job for the selection, jobs that move through their states in a few
// seconds and end with plans drawn on their apartments. It lets the page be looked at before the server parts (WP1,
// WP2) exist. It is never part of the build, writes nothing to disk and is not the contract: src/studio/contract.ts is.
// A studio change (AP31 layer 2, H098): words naming the studio, windows or bold propose one ("bold" or "fail": its
// quick check fails); confirmed, it prepares, builds and is checked in about 20 s; Update records version 8 (restart
// pending), Go back the version before, Not now drops it. `MOCK_STUDIO_PREVIEW=X1` makes this server a preview (the
// band); `MOCK_STUDIO_PREVIEW_URL` is the preview's address the card links to.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import polygonClipping from "polygon-clipping";
import { setNumber } from "../src/brief/bold";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type XY = [number, number];

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = "C:\\mock\\STC_studio_projects";
// local time without a zone, as the server writes it (time.strftime("%Y-%m-%dT%H:%M:%S"))
const now = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
};
const slug = (s: string) => (s.trim().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "project").slice(0, 60);

function vendor() {
  try {
    const m = JSON.parse(readFileSync(path.join(here, "..", "..", "..", "..", "engines", "apartment-mix", "manifest.json"), "utf8"));
    return { repo: m.repo, commit: m.commit, commit_date: m.commit_date, commit_subject: m.commit_subject };
  } catch {
    return { repo: null, commit: null, commit_date: null, commit_subject: null };
  }
}

// ── the brief: four small files as the panel reads them ──
const LINES: Record<string, [string, boolean, string][]> = {
  criteria: [["min-bedroom-width", true, "**Wide bedrooms.** Every bedroom is at least **2.75 m** wide."], ["bath-window", false, "**Bathroom with a window.** The bathroom has a window."], ["loggia", false, "A loggia for every apartment."]],
  goals: [["quiet-bedrooms", true, "**Quiet bedrooms.** Bedrooms face the quiet side."], ["daylight-living", true, "**Daylit living room.** The living room gets daylight from **2** sides."]],
  strategies: [["wet-core", true, "**One shaft.** Group the bathroom and kitchen around one shaft."]],
  measures: [["net-area", true, "**Net area.** Net area in **m²**."], ["furniture", true, "Furniture fit score."]],
};
function briefView(b: J) {
  const files: J = {};
  for (const f of Object.keys(b)) {
    const items = b[f].map(([id, ticked, text]: [string, boolean, string], i: number) => ({
      kind: "item",
      id,
      ticked,
      text,
      segments: text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x: string) => (x.startsWith("**") ? { b: x.slice(2, -2) } : { t: x })),
      line: i + 3,
      origin: "master",
    }));
    files[f] = { title: f[0].toUpperCase() + f.slice(1), intro: [`The ${f} of the project (mock).`], blocks: [{ kind: "heading", level: 2, text: "Lines" }, ...items], counts: { ticked: items.filter((x: J) => x.ticked).length, total: items.length } };
  }
  return { exists: true, files, missing: [], stamp: JSON.stringify(b).length.toString(36) + Date.now().toString(36), chat_running: false };
}

// ── drawings: the apartment's outline cut into rooms ──
function drawingOf(unit: J, storey: number, seed: number) {
  const ring: XY[] = unit.rings[0].map((p: J) => [p.x, p.y]);
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const wide = x1 - x0 >= y1 - y0;
  const cuts = seed % 2 ? [0, 0.45, 0.7, 1] : [0, 0.3, 0.62, 1];
  const names = seed % 2 ? [["Living room", "living room"], ["Bedroom", "bedroom 1"], ["Bathroom", "bathroom"]] : [["Bedroom", "bedroom 1"], ["Living room", "living room"], ["Kitchen", "kitchen"]];
  const rooms = [];
  for (let i = 0; i < 3; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    const strip: XY[] = wide
      ? [[x0 + (x1 - x0) * a, y0], [x0 + (x1 - x0) * b, y0], [x0 + (x1 - x0) * b, y1], [x0 + (x1 - x0) * a, y1]]
      : [[x0, y0 + (y1 - y0) * a], [x1, y0 + (y1 - y0) * a], [x1, y0 + (y1 - y0) * b], [x0, y0 + (y1 - y0) * b]];
    const out = polygonClipping.intersection([ring] as never, [strip] as never) as unknown as XY[][][];
    const rings = out.flatMap((poly) => poly.map((r) => r.slice(0, -1)));
    if (!rings.length) continue;
    const pts = rings[0];
    const label: XY = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    rooms.push({ key: "abc"[i], type: names[i][0], name: names[i][1], area_m2: 10, cells: 26, rings, label });
  }
  const doors = unit.entrance ? [{ room: "a", from: "corridor", entrance: true, a: [unit.entrance.a.x, unit.entrance.a.y], b: [unit.entrance.b.x, unit.entrance.b.y] }] : [];
  return { placed: true, storey, rooms, doors, grid_m: 0.625 };
}
function svgOf(d: J) {
  if (!d?.rooms?.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#FAF9F5"/></svg>`;
  const pts = d.rooms.flatMap((r: J) => r.rings.flat()) as XY[];
  const [x0, x1, y0, y1] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const col: J = { "Living room": "#EBC9B7", Bedroom: "#C6D8EA", Kitchen: "#CDD5C0", Bathroom: "#C2CDD5" };
  const paths = d.rooms.map((r: J) => `<path d="${r.rings.map((g: XY[]) => "M" + g.map((p) => p.join(" ")).join("L") + "Z").join("")}" fill="${col[r.type] ?? "#E3DACC"}" stroke="#141413" stroke-width="0.06"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0 - 0.5} ${y0 - 0.5} ${x1 - x0 + 1} ${y1 - y0 + 1}"><rect x="${x0 - 0.5}" y="${y0 - 0.5}" width="${x1 - x0 + 1}" height="${y1 - y0 + 1}" fill="#FAF9F5"/>${paths}</svg>`;
}

// ── the projects ──
const projects = new Map<string, J>();
let limit = 3;

// ── the studio's changes and versions (H098), for the whole mock server ──
const STUDIO_LINE = "Up to 2 hours of work, then a quick check (1 to 2 minutes); the complete tests run at night. It may change the studio's page and its server parts; never the archive, the design tools, your projects or what agents may do. Nothing changes in your studio before you click Update the studio.";
const studio: J = {
  changes: new Map<string, J>(),
  next: 1,
  served: 7,
  versions: [
    { v: 6, parent: null, commit: "1a2b3c4d", at: "2026-10-19T18:10:00", by: { development: true, handovers: ["H084"] }, note: "Interface A: the names you read", state: "verified", words: [], what_changed: ["Design Knowledge, Tasks and design sheet as names"], files: { count: 12, areas: { page: 9, tests: 3 } }, checks: [{ kind: "complete", id: "N1", at: "2026-10-19T23:40:00", result: "passed", seconds: 2100 }] },
    { v: 7, parent: 6, commit: "4f1c2e9a", at: "2026-10-20T09:30:00", by: { development: true, handovers: ["H085", "H086"] }, note: "Interface B: the design sheet on one page", state: "quick", words: [], what_changed: ["Attempts with a picture each", "The settings from the chat"], files: { count: 20, areas: { page: 12, server: 3, tests: 5 } }, checks: [{ kind: "quick", id: "Q9", at: "2026-10-20T09:20:00", result: "passed", seconds: 104 }] },
  ],
  restart: null as J | null,
  busy: null as J | null,
};
const studioPreview = process.env.MOCK_STUDIO_PREVIEW ?? null;
function studioStage(j: J): string {
  const ch = studio.changes.get(j.change);
  if (!ch) return "preparing";
  if (ch.final) return ch.final;
  if (j.stopped) return "stopped";
  if (j.startedAt === undefined) return "preparing";
  const el = Date.now() / 1000 - j.startedAt;
  if (el < 4) return "preparing";
  if (el < 12) return "working";
  if (el < 20) return "checking";
  return ch.fail ? "failed" : "checked";
}
function changeView(ch: J): J {
  const j = ch.jobRef as J;
  const st = studioStage(j);
  const ended = ["checked", "failed"].includes(st) || !!ch.final;
  const pass = !ch.fail;
  const check = ended && st !== "stopped" && st !== "dropped"
    ? pass
      ? { id: "Q12", result: "passed", words: "Checked quickly: 312 server tests passed, the page tests and its build, a start on a copy of your project (1 min 38 s); the complete tests follow later", seconds: 98.4, counts: { passed: 312, failed: 0 }, failures: [], accepted: [{ test: "apps/studio/web/tests/look.test.ts", why: "the editor's tool list has one more entry, Window" }], notes: ["1 timing-sensitive file left to tonight"] }
      : { id: "Q13", result: "failed", words: "The quick check failed (2 problems). Nothing changed in your studio.", seconds: 61, counts: { passed: 266, failed: 2 }, failures: ["the page tests failed (new form): canvasDraw.test.ts > room names fit inside their room\nAssertionError: expected 3 labels, got 1\n    at tests/canvasDraw.test.ts:212\n    at Array.forEach", "a change without a new test is refused"], accepted: [], notes: [] }
    : st === "checking" ? { id: "Q12", result: "running", words: "Checking what it changed (1 to 2 minutes)", failures: [], accepted: [], notes: [] } : null;
  const previewUrl = process.env.MOCK_STUDIO_PREVIEW_URL ?? null;
  const pv = ch.previewStopped ? { state: "stopped", port: 8766, url: null, project: `${ch.projectName} (preview ${ch.id})` } : ended && previewUrl && st !== "dropped" ? { state: "running", port: 8766, url: previewUrl, project: `${ch.projectName} (preview ${ch.id})` } : null;
  const words: J = { preparing: "Making a copy of the studio", working: "The agent is building", checking: "Checking what it changed", checked: pv?.url ? `Checked quickly; preview ready: ${pv.url}` : "Checked quickly; the preview is ready", failed: "The change did not pass. Nothing changed in your studio.", updating: "Updating: recording the new version of the studio", updated: `Update recorded as version ${ch.version}; the studio switches at the next restart`, dropped: "Dropped. Nothing changed in your studio.", stopped: "Stopped. Nothing changed in your studio." };
  const busy = !!studio.busy;
  return {
    id: ch.id, project: ch.projectName, folder: ch.folder, job: j.id, title: j.title, state: st, words: words[st] ?? st, architect_words: ch.words,
    agent: j.agent ?? null, time_min: 120, base: { version: ch.baseVersion, commit: "4f1c2e9a" }, branch: `studio-change/${ch.id}`, head: ended ? "77aa88bb" : null,
    check, preview: pv,
    report: ended ? (pass
      ? { summary: "You can now place windows on facade walls in the plan editor. Each window is stored with the project and drawn on the canvas.", what_changed: ["A Window tool in the plan editor, on facade walls only", "Windows drawn on the design canvas", "Windows stored in windows/B1.json of the project"], try_it: ["Open a floor, choose Select, double-click a facade wall and pick Window."], tests_added: ["apps/studio/web/tests/windows.test.ts", "tests/integration/test_studio_windows.py"], changed_tests: [{ test: "apps/studio/web/tests/look.test.ts", why: "the editor's tool list has one more entry, Window" }], settings_added: ["windows.drawn_width_m"], needs_development: [] }
      : { summary: "Room names are drawn in bold.", what_changed: ["Room names in bold on the canvas"], try_it: ["Zoom in on a floor."], tests_added: [], changed_tests: [], settings_added: [], needs_development: [] }) : null,
    files: ended ? (pass ? { count: 4, areas: { page: 2, server: 0, tests: 2, "texts agents read": 0, other: 0 } } : { count: 1, areas: { page: 1 } }) : null,
    version: ch.version ?? null,
    actions: { update: st === "checked" && pass && !busy, drop: ["checked", "failed", "needs development", "stopped", "asking"].includes(st) && !busy, fix: st === "failed" && (ch.fixes ?? 0) < 2, preview_start: st === "checked" && !!ch.previewStopped, preview_stop: !!pv && pv.state === "running" },
    error: null, at: now(), updated_at: now(),
  };
}
function versionsView(): J {
  const s = studio.versions.find((x: J) => x.v === studio.served);
  const line = s?.by.go_back_to != null ? `The studio is back at version ${s.by.go_back_to} (version ${s.v}).` : s?.by.change ? `The studio is now version ${s.v} (${s.note}).` : null;
  const open = [...studio.changes.values()].find((c: J) => !["updated", "dropped", "stopped"].includes(studioStage(c.jobRef)));
  return {
    versions: [...studio.versions].reverse().map((r: J) => ({ ...r, row: `${r.v} · ${r.note}` })),
    served: studio.served,
    last_verified: 6,
    running: { commit: "4f1c2e9a", version: 7 },
    restart: studio.restart,
    busy: studio.busy,
    line,
    can_go_back: !studio.busy && studio.versions.length > 1,
    preview: studioPreview ? { change: studioPreview, project: "Test design studio (preview " + studioPreview + ")" } : null,
    open_change: open?.id ?? null,
  };
}
function studioRecord(v: J) {
  studio.versions.push(v);
  studio.served = v.v;
  studio.restart = { to: v.v, commit: v.commit, copy: null, why: v.note, at: now(), by: v.by.go_back_to != null ? "go back" : "update", pending: true };
}

function answer(p: J) {
  const subs = p.subs.map((s: J) => ({ id: s.id, key: s.doc.key, chosen: s.doc.chosenAt, apartments: s.doc.apartments.length, accepted: Object.values(s.accepted).filter(Boolean).length }));
  const cur = p.subs.find((s: J) => s.id === p.project.current);
  return { folder: p.folder, project: { ...p.project, subdivisions: subs }, subdivisions: subs, current: p.project.current, subdivision: cur ? cur.doc : null };
}
function sub(p: J, id?: string) {
  return p.subs.find((s: J) => s.id === (id ?? p.project.current));
}
function unitOf(s: J, apt: string) {
  const a = s.doc.apartments.find((x: J) => x.id === apt);
  const fl = s.doc.floors.find((f: J) => f.floor === a?.floor);
  return a && fl ? { a, u: fl.units.find((u: J) => u.id === a.unitId) } : null;
}

const STEPS = [
  ["waiting", 0],
  ["working", 2],
  ["reviewing", 9],
  ["measuring", 12],
  ["done", 14],
] as const;

function tick(p: J) {
  const t = Date.now() / 1000;
  let running = 0;
  const order = p.jobs.filter((j: J) => j.confirmed && !j.stopped && !j.endedAt).sort((a: J, b: J) => a.confirmedAt - b.confirmedAt);
  for (const j of order) {
    if (j.startedAt === undefined) {
      if (running < limit) j.startedAt = t;
      else continue;
    }
    running += 1;
    const el = t - j.startedAt;
    if (j.kind === "studio") {
      if (el >= 20) j.endedAt = j.startedAt + 20;
      continue;
    }
    if (j.kind !== "brief" && el >= 14) finish(p, j);
    if (j.kind === "brief" && el >= 6) finish(p, j);
  }
}
function finish(p: J, j: J) {
  j.endedAt = Date.now() / 1000;
  j.cost = Math.round((0.6 + j.apartments.length * 1.1) * 100) / 100;
  if (j.kind === "design" || j.kind === "archive") {
    const s = sub(p, j.subdivision);
    j.plans = [];
    j.apartments.forEach((x: J, i: number) => {
      const r = unitOf(s, x.id);
      if (!r) return;
      const keys = j.kind === "archive" ? ["A", "B"] : ["A"];
      keys.forEach((k, n) => j.plans.push({ proposal: `${j.id}/${x.id}/${k}`, apartment: x.id, drawing: drawingOf(r.u, r.a.floor, i + n + Number(j.id.slice(1))), concept: n ? "The archive's second candidate, turned." : "Living room on the facade, bedrooms in a row.", valid: true, furniture_score: 80 + 5 * ((i + n) % 3), verdict: (i + n) % 2 ? "accepted with remarks" : "accepted", lines_differ: (i + n) % 2 }));
    });
    for (const c of p.comments) if (j.comments.includes(c.id) && c.status === "open") Object.assign(c, { status: "used", used_by: j.id, archived: now() });
  }
  if (j.withOptions) p.cards.push({ id: `O${p.next.card++}`, question: "Which of the archive's candidates should be adapted?", options: [{ key: "A", title: "Candidate A", text: "From project B17, mirrored." }, { key: "B", title: "Candidate B", text: "From project C03, as it is." }], about: { apartments: j.apartments.map((a: J) => a.id) }, job: j.id, turn: null, at: now(), chosen: null });
}
function stateOf(j: J) {
  if (j.dismissed) return "dismissed";
  if (!j.confirmed) return "proposed";
  if (j.stopped) return "stopped";
  if (j.endedAt) return "done";
  if (j.startedAt === undefined) return "waiting";
  const el = Date.now() / 1000 - j.startedAt;
  if (j.kind === "brief" || j.kind === "studio") return "working";
  return [...STEPS].reverse().find(([, s]) => el >= s)![0];
}
function jobView(p: J, j: J) {
  const st = stateOf(j);
  if (j.kind === "studio") return studioJobView(j, st);
  const el = j.startedAt !== undefined ? (j.endedAt ?? Date.now() / 1000) - j.startedAt : null;
  const waiting = p.jobs.filter((x: J) => stateOf(x) === "waiting").sort((a: J, b: J) => a.confirmedAt - b.confirmedAt);
  const act: J = { working: `checking a drawing of ${j.apartments[0]?.id ?? "the brief"}`, reviewing: `reviewing the plan of ${j.apartments[0]?.id ?? ""}`, measuring: "measuring the plans" };
  return {
    id: j.id,
    kind: j.kind,
    title: j.title,
    subdivision: j.subdivision,
    apartments: j.apartments,
    summary: j.summary,
    instructions: j.instructions,
    comments: j.comments,
    review: true,
    suggested: j.suggested,
    agent: j.agent ?? null,
    state: st,
    proposed: { turn: j.turn, at: j.at },
    confirmed: j.confirmed ? { at: now() } : null,
    dismissed: j.dismissed ? { at: now(), why: "dismissed by the architect" } : null,
    activity: act[st] ?? null,
    tokens: ["working", "reviewing", "measuring"].includes(st) ? Math.round((el ?? 0) * 3100) : null,
    cost_usd: st === "done" ? j.cost : st === "reviewing" || st === "measuring" ? 0.84 : null,
    seconds: el,
    started: null,
    finished: null,
    position: st === "waiting" ? waiting.indexOf(j) + 1 : null,
    error: null,
    plans: j.plans?.length ?? null,
  };
}

function studioJobView(j: J, st: string) {
  const ch = j.change ? studio.changes.get(j.change) : null;
  const stage = ch ? studioStage(j) : null;
  const el = j.startedAt !== undefined ? (j.endedAt ?? Date.now() / 1000) - j.startedAt : null;
  const iso = (x: number) => new Date(x * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  return {
    id: j.id, kind: "studio", title: j.title, subdivision: null, apartments: [], summary: j.summary, instructions: j.instructions, comments: [],
    suggested: j.suggested, agent: j.agent ?? null, state: st,
    proposed: { turn: j.turn, at: j.at }, confirmed: j.confirmed ? { at: now() } : null, dismissed: j.dismissed ? { at: now(), why: "dismissed by the architect" } : null,
    activity: stage === "working" ? "editing apps/studio/web/src/ui/editor/WindowTool.tsx" : stage === "preparing" ? "making a copy of the studio" : stage === "checking" ? "the quick check" : null,
    tokens: st === "working" ? Math.round((el ?? 0) * 2100) : null, cost_usd: st === "done" ? 3.42 : null, seconds: el,
    started: null, finished: j.endedAt ? iso(j.endedAt) : null, position: null, error: null, plans: null,
    studio: { change: j.change ?? null, state: ch ? stage : "proposed", words: ch ? changeView(ch).words : STUDIO_LINE, time_min: 120, architect_words: j.architectWords, preview_url: null },
  };
}

function propose(p: J, turn: J, ctx: J, text: string) {
  const s = sub(p);
  const sel = (ctx?.selection ?? []).map((x: J) => x.apartment);
  const apts = [...new Set<string>(sel.length ? sel : s.doc.apartments.slice(0, 2).map((a: J) => a.id))];
  const brief = /rule|brief|line/i.test(text);
  const archive = /archive|similar/i.test(text);
  const id = `J${p.next.job++}`;
  if (/studio|window|bold/i.test(text)) {
    p.jobs.push({
      id,
      kind: "studio",
      title: /bold/i.test(text) ? "Room names in bold" : "Windows, step 1: draw windows on the facade",
      subdivision: null,
      apartments: [],
      summary: /bold/i.test(text) ? "The architect wants the room names in bold on the canvas." : "The architect wants windows on the facade; this first step lets them place, move and delete them, on facade walls only.",
      instructions: "What to build, in the orchestrator's words: an aid for the coding agent.",
      comments: [],
      suggested: { agent: "claude-code", model: "opus", effort: "high", why: "page and server feature, effort high" },
      turn: turn.n,
      at: now(),
      fail: /bold|fail/i.test(text),
      architectWords: [{ turn: turn.n, text }],
    });
    turn.jobs.push(id);
    return;
  }
  const kind = brief ? "brief" : archive ? "archive" : "design";
  p.jobs.push({
    id,
    kind,
    title: brief ? "A new line for the brief" : archive ? `Archive candidates for ${apts.join(", ")}` : `Designs for ${apts.join(", ")}`,
    subdivision: s.id,
    apartments: brief ? [] : apts.map((a) => ({ id: a, start: s.accepted[a] ? "accepted" : "new" })),
    summary: `The architect asked: "${text.slice(0, 140)}"`,
    instructions: `Full instructions for the job agent. The architect's words: "${text}".`,
    comments: ctx?.comments ?? [],
    suggested: { agent: "claude-code", model: apts.length > 2 ? "fable" : "opus", why: apts.length > 2 ? "many apartments, one idea" : "a careful layout on a hard outline" },
    turn: turn.n,
    at: now(),
    withOptions: archive,
  });
  turn.jobs.push(id);
  if (/option|choose/i.test(text)) {
    const cid = `O${p.next.card++}`;
    p.cards.push({ id: cid, question: "Which direction should the living rooms take?", options: [{ key: "A", title: "To the courtyard", text: "Quiet, morning light." }, { key: "B", title: "To the street", text: "Evening light, more noise." }], about: { apartments: apts }, job: null, turn: turn.n, at: now(), chosen: null });
    turn.cards.push(cid);
  }
}

function startTurn(p: J, text: string, ctx: J, auto = false) {
  const n = p.turns.length + 1;
  const t: J = { n, at: now(), user: text, auto, state: "running", reply: null, changes: [], restored: [], jobs: [], cards: [], refused: [], cost_usd: null, duration_s: null, context: ctx };
  p.turns.push(t);
  for (const c of p.comments) if ((ctx?.comments ?? []).includes(c.id)) c.sent_in = [...(c.sent_in ?? []), n];
  p.running = { n, since: now(), t0: Date.now(), text, ctx };
  return t;
}
function settle(p: J) {
  const r = p.running;
  if (!r || Date.now() - r.t0 < 3500) return;
  const t = p.turns.find((x: J) => x.n === r.n);
  p.running = null;
  if (!t) return;
  t.state = "done";
  t.duration_s = (Date.now() - r.t0) / 1000;
  t.cost_usd = 0.12;
  if (/rule|brief|line/i.test(r.text)) {
    t.changes.push({ file: "criteria", id: "bath-window", change: "ticked", before: "- [ ] The bathroom has a window.", after: "- [x] The bathroom has a window." });
    p.brief.criteria = p.brief.criteria.map((l: J) => (l[0] === "bath-window" ? [l[0], true, l[2]] : l));
  }
  const sel = (r.ctx?.selection ?? []).map((x: J) => x.room ? `${x.apartment} (${x.room.name})` : x.apartment);
  t.reply = r.text.startsWith("The architect chose")
    ? "Noted. I propose to go on with that choice; confirm the job below."
    : `I read your words${sel.length ? ` about ${sel.join(", ")}` : ""}${r.ctx?.comments?.length ? ` and comments ${r.ctx.comments.join(", ")}` : ""}. I propose one job for it below; it starts when you confirm.`;
  propose(p, t, r.ctx, r.text);
}

function designs(p: J, sid: string) {
  const s = sub(p, sid);
  const out: J = {};
  for (const a of s.doc.apartments) {
    const acc = s.accepted[a.id] ?? null;
    const plans = p.jobs.filter((j: J) => j.subdivision === s.id).flatMap((j: J) => (j.plans ?? []).map((x: J) => ({ ...x, job: j.id })));
    const accPlan = plans.find((x: J) => x.proposal === acc);
    out[a.id] = {
      accepted: acc,
      drawing: accPlan?.drawing ?? null,
      fits: true,
      outline_key: `ok${a.id.replace(/\W/g, "")}`,
      history: [],
      proposals: plans.filter((x: J) => x.apartment === a.id && x.proposal !== acc && !s.history.includes(x.proposal)).map((x: J) => ({ id: x.proposal, job: x.job, drawing: x.drawing })),
      working: p.jobs.filter((j: J) => j.subdivision === s.id && ["working", "reviewing", "measuring", "waiting"].includes(stateOf(j)) && j.apartments.some((x: J) => x.id === a.id)).map((j: J) => j.id),
    };
  }
  return { apartments: out };
}

function sheet(p: J, j: J) {
  const s = sub(p, j.subdivision) ?? sub(p);
  const acc = s?.accepted ?? {};
  const v = jobView(p, j);
  const plans = (j.plans ?? []).map((x: J) => ({ ...x, picture: `/api/studio/job_picture?folder=${encodeURIComponent(p.folder)}&job=${j.id}&path=${encodeURIComponent(`plans/${x.apartment}/${x.proposal.split("/").pop()}.png`)}`, accepted: acc[x.apartment] === x.proposal }));
  const details: J = {};
  for (const x of plans)
    details[x.proposal.split("/").slice(1).join("/")] = {
      design: { concept: x.concept, outcome: "done", strategy: "Start from the entrance, wet rooms at the core.", worked: ["The bedrooms fit the quiet side."], did_not_work: [], items: [{ file: "criteria", id: "min-bedroom-width", status: "met" }] },
      review: { verdict: x.verdict, summary: "Checked with the tools.", items: [{ file: "criteria", id: "min-bedroom-width", verdict: x.lines_differ ? "not met" : "met", how: "tool", tool: "measure" }] },
      compare: { n_differ: x.lines_differ, differ: x.lines_differ ? [{ file: "criteria", id: "min-bedroom-width", design: "met", design_how: null, review: "not met", review_how: "tool", agree: false }] : [], lines: [] },
      measures: [{ id: "net-area", name: "Net area", section: "Basic", value: "74.4 m²", detail: null, state: "computed" }, { id: "furniture", name: "Furniture fit", section: "Quality", value: `${x.furniture_score}`, detail: null, state: "computed" }],
      lines: { "criteria:min-bedroom-width": "Every bedroom is at least 2.75 m wide." },
      rooms: {},
    };
  const done = v.state === "done";
  return {
    head: { id: j.id, kind: j.kind, title: j.title, state: v.state, agent: j.agent ?? null, reviewer: j.kind === "design" || j.kind === "archive" ? { name: "claude-code", model: "opus" } : null, seconds: v.seconds, cost_usd: v.cost_usd, steps: {}, error: null, candidates: j.kind === "archive" },
    result: {
      plans,
      lines: j.kind === "brief" && done ? [{ file: "criteria", id: "loggia", change: "ticked", before: "- [ ] A loggia for every apartment.", after: "- [x] A loggia for every apartment.", conflict: false }, { file: "goals", id: "daylight-living", change: "number", before: "The living room gets daylight from **2** sides.", after: "The living room gets daylight from **3** sides.", conflict: true }] : [],
      report_md: null,
      pictures: [],
      card: null,
    },
    inputs: {
      summary: j.summary,
      instructions: j.instructions,
      apartments: j.apartments,
      comments: p.comments.filter((c: J) => j.comments.includes(c.id)).map((c: J) => ({ id: c.id, text: c.text, place: c.anchor.apartment })),
      agent: j.agent,
      suggested: j.suggested,
      brief: { files: { criteria: "# Criteria\n\n## Lines\n\n" + p.brief.criteria.map((l: J) => `- [${l[1] ? "x" : " "}] ${l[2]} <!-- id: ${l[0]} -->`).join("\n") }, differ: ["criteria:min-bedroom-width"] },
    },
    report: done
      ? { asked: j.summary, done: j.apartments.map((a: J) => ({ apartment: a.id, what: "a new plan", plans: ["A"] })), worked: ["Every bedroom on the quiet side."], did_not_work: [{ what: "a wider entrance", why: "the core leaves 1.25 m" }], summary: `${plans.length} plans.` }
      : {},
    details,
  };
}

function studioRoute(name: string, b: J): [number, J] | null {
  for (const p of projects.values()) tick(p);
  const byId = (cid: string | undefined) => (cid ? studio.changes.get(cid) : undefined);
  switch (name) {
    case "studio_versions":
      return [200, versionsView()];
    case "studio_change": {
      const ch = byId(b.change) ?? [...studio.changes.values()].find((c: J) => c.jobRef.id === b.job && c.folder === b.folder);
      const open = [...studio.changes.values()].find((c: J) => !["updated", "dropped", "stopped"].includes(studioStage(c.jobRef)));
      return [200, { change: ch ? changeView(ch) : null, open: open ? changeView(open) : null }];
    }
    case "studio_update": {
      const ch = byId(b.change);
      if (!ch) return [400, { error: `no studio change ${b.change}` }];
      if (studioStage(ch.jobRef) !== "checked" || ch.fail) return [400, { error: `${ch.id} is not checked: only a change whose quick check passed can update the studio` }];
      ch.final = "updating";
      studio.busy = { what: "update", change: ch.id, since: now(), words: `recording ${ch.id} as a new version` };
      setTimeout(() => {
        const v = studio.versions.length ? Math.max(...studio.versions.map((x: J) => x.v)) + 1 : 1;
        studioRecord({ v, parent: studio.served, commit: "77aa88bb", at: now(), by: { change: ch.id, project: ch.projectName, job: ch.jobRef.id }, note: ch.jobRef.title, state: "quick", words: ch.words, what_changed: changeView(ch).report?.what_changed ?? [], files: { count: 4, areas: { page: 2, tests: 2 } }, checks: [{ kind: "quick", id: "Q12", at: now(), result: "passed", seconds: 98.4 }] });
        ch.version = v;
        ch.final = "updated";
        ch.previewStopped = true;
        studio.busy = null;
      }, 3000);
      return [200, { change: changeView(ch), words: "Updating: recording the new version of the studio" }];
    }
    case "studio_change_drop": {
      const ch = byId(b.change);
      if (!ch) return [400, { error: `no studio change ${b.change}` }];
      ch.final = "dropped";
      return [200, { change: changeView(ch), words: "Dropped. Nothing changed in your studio." }];
    }
    case "studio_change_fix": {
      // "Let the agent fix it": the same change builds and is checked again (at most twice); the scripted fix passes
      const ch = byId(b.change);
      if (!ch) return [400, { error: `no studio change ${b.change}` }];
      if (studioStage(ch.jobRef) !== "failed") return [400, { error: `${ch.id} is ${studioStage(ch.jobRef)}; only a change that failed its check can be fixed` }];
      if ((ch.fixes ?? 0) >= 2) return [400, { error: `${ch.id} was given to the agent to fix 2 times already; drop it, or ask in the chat` }];
      ch.fixes = (ch.fixes ?? 0) + 1;
      ch.fail = false;
      ch.jobRef.endedAt = undefined;
      ch.jobRef.startedAt = Date.now() / 1000 - 4;
      return [200, { change: changeView(ch), words: "The agent fixes it; the quick check then runs again." }];
    }
    case "studio_preview": {
      const ch = byId(b.change);
      if (!ch) return [400, { error: `no studio change ${b.change}` }];
      ch.previewStopped = b.action === "stop";
      return [200, { change: changeView(ch), words: b.action === "stop" ? "The preview is stopped." : "Preview ready" }];
    }
    case "studio_go_back": {
      const cur = studio.versions.find((x: J) => x.v === studio.served);
      const to = typeof b.to === "number" ? b.to : cur?.by.go_back_to != null ? studio.versions.find((x: J) => x.v === cur.by.go_back_to)?.parent : cur?.parent;
      if (to == null || !studio.versions.some((x: J) => x.v === to) || to === studio.served) return [400, { error: "there is no version to go back to" }];
      studio.busy = { what: "go back", change: null, since: now(), words: `going back to version ${to}` };
      setTimeout(() => {
        const v = Math.max(...studio.versions.map((x: J) => x.v)) + 1;
        studioRecord({ v, parent: studio.served, commit: "4f1c2e9b", at: now(), by: { go_back_to: to }, note: `Go back to version ${to}`, state: "quick", words: [], what_changed: [], files: null, checks: [] });
        studio.busy = null;
      }, 2500);
      return [200, { words: `Going back to version ${to}; the studio switches at the next restart.`, busy: studio.busy, versions: versionsView() }];
    }
  }
  return null;
}

async function body(req: IncomingMessage): Promise<J> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const t = Buffer.concat(chunks).toString("utf8");
  return t ? JSON.parse(t) : {};
}

function route(name: string, b: J, q: URLSearchParams): [number, J | string, string?] {
  const p = projects.get(b.folder ?? q.get("folder") ?? "");
  if (p) {
    tick(p);
    settle(p);
  }
  const studioAnswer = studioRoute(name, b);
  if (studioAnswer) return studioAnswer;
  switch (name) {
    case "info":
      return [200, { vendor: vendor(), projects_root: ROOT, built: false }];
    case "projects":
      return [200, { root: ROOT, projects: [...projects.values()].map((x) => ({ folder: x.folder, name: x.project.name, updated: now(), subdivisions: x.subs.length })) }];
    case "project_new": {
      const folder = b.folder || `${ROOT}\\${slug(b.name ?? "")}`;
      if (projects.has(folder)) return [400, { error: `${folder} holds a project already` }];
      const np: J = { folder, project: { format: "stc-studio-project@2", version: 1, id: `p-${Date.now().toString(36)}`, name: b.name, created: now(), generator: { repo: null, commit: null }, building: null, building_locked: false, subdivisions: [], current: null }, subs: [], brief: JSON.parse(JSON.stringify(LINES)), turns: [], cards: [], comments: [], jobs: [], running: null, next: { job: 1, comment: 1, card: 1 } };
      projects.set(folder, np);
      return [200, answer(np)];
    }
  }
  if (!p) return [400, { error: "no such project (the mock keeps projects in memory until the dev server stops)" }];
  const s = sub(p);
  switch (name) {
    case "project_open":
      return [200, answer(p)];
    case "project_building":
      if (p.project.building_locked) return [400, { error: "the building is fixed once a subdivision exists" }];
      p.project.building = b.building;
      return [200, { saved: true }];
    case "subdivision_choose": {
      const id = `S${p.subs.length + 1}`;
      const apartments = (b.subdivision.floors as J[]).flatMap((fl) => fl.units.map((u: J, i: number) => ({ id: `F${fl.floor + 1}-${String(i + 1).padStart(2, "0")}`, floor: fl.floor, unitId: u.id, typeName: u.typeName, area: u.area, plannedAs: u.plannedAs ?? null })));
      p.subs.push({ id, doc: { ...b.subdivision, apartments, from: null }, accepted: {}, history: [] });
      p.project.current = id;
      p.project.building_locked = true;
      return [200, { id, apartments }];
    }
    case "subdivision_open": {
      const t = sub(p, b.id);
      if (!t) return [400, { error: `no subdivision ${b.id}` }];
      p.project.current = t.id;
      return [200, { current: t.id, subdivision: t.doc }];
    }
    case "brief_read":
      return [200, briefView(p.brief)];
    case "brief_edit": {
      if (p.running) return [409, { error: "the studio agent is answering" }];
      const f = p.brief[b.file];
      if (b.op === "tick") p.brief[b.file] = f.map((l: J) => (l[0] === b.id ? [l[0], b.ticked, l[2]] : l));
      if (b.op === "bold") p.brief[b.file] = f.map((l: J) => (l[0] !== b.id ? l : [l[0], l[1], setNumber(l[2], b.index, b.value) ?? l[2]]));
      if (b.op === "text") p.brief[b.file] = f.map((l: J) => (l[0] !== b.id ? l : [l[0], l[1], b.title ? `**${b.title}** ${b.text}` : b.text]));
      if (b.op === "add") f.push([`own-${Date.now().toString(36)}`, true, b.title ? `**${b.title}** ${b.text}` : b.text]);
      if (b.op === "remove") p.brief[b.file] = f.filter((l: J) => l[0] !== b.id);
      return [200, { done: {}, brief: briefView(p.brief) }];
    }
    case "brief_reset":
      p.brief = JSON.parse(JSON.stringify(LINES));
      return [200, { brief: briefView(p.brief) }];
    case "chat_state":
      return [200, { running: !!p.running, live: p.running ? { n: p.running.n, since: p.running.since, texts: ["Reading the view and the brief ..."], tools: ["reading view/apartments.md", "reading brief/criteria.md"], changes: [] } : null, turns: p.turns, cards: p.cards, session: "mock" }];
    case "chat_send":
      if (p.running) return [409, { error: "a turn is running" }];
      if (!String(b.text ?? "").trim()) return [400, { error: "empty message" }];
      return [200, { turn: startTurn(p, b.text, b.context) }];
    case "chat_stop":
      if (p.running) {
        const t = p.turns.find((x: J) => x.n === p.running.n);
        if (t) Object.assign(t, { state: "stopped", error: "stopped" });
        p.running = null;
      }
      return [200, { stopped: true }];
    case "chat_new":
      p.turns.push({ n: p.turns.length + 1, at: now(), user: null, state: "new-conversation" });
      return [200, { ok: true }];
    case "option_choose": {
      const c = p.cards.find((x: J) => x.id === b.card);
      if (!c || c.chosen) return [400, { error: "no such open card" }];
      if (p.running) return [409, { error: "a turn is running" }];
      c.chosen = b.key;
      const o = c.options.find((x: J) => x.key === b.key);
      return [200, { turn: startTurn(p, `The architect chose ${b.key} ("${o?.title}") on "${c.question}"${c.job ? ` (job ${c.job})` : ""}.`, { subdivision: p.project.current, selection: [], comments: [], sheet: null }, true) }];
    }
    case "card_picture":
      return [404, { error: "no picture in the mock" }];
    case "comments":
      return [200, { comments: p.comments.filter((c: J) => !b.subdivision || c.subdivision === b.subdivision).filter((c: J) => b.archived || !c.archived) }];
    case "comment_add": {
      if (!String(b.text ?? "").trim()) return [400, { error: "empty comment" }];
      const c = { id: `C${p.next.comment++}`, text: b.text, created: now(), subdivision: b.subdivision ?? p.project.current, anchor: b.anchor, status: "open", sent_in: [], used_by: null, archived: null, why: null };
      p.comments.push(c);
      return [200, { comment: c }];
    }
    case "comment_edit": {
      const c = p.comments.find((x: J) => x.id === b.id);
      if (!c) return [400, { error: "no such comment" }];
      c.text = b.text;
      return [200, { comment: c }];
    }
    case "comment_archive": {
      const c = p.comments.find((x: J) => x.id === b.id);
      if (!c) return [400, { error: "no such comment" }];
      Object.assign(c, { archived: now(), why: "archived by the architect" });
      return [200, { comment: c }];
    }
    case "jobs":
      return [200, { jobs: p.jobs.map((j: J) => jobView(p, j)), queue: { limit, running: p.jobs.filter((j: J) => ["working", "reviewing", "measuring"].includes(stateOf(j))).length, waiting: p.jobs.filter((j: J) => stateOf(j) === "waiting").length }, agents: [{ name: "claude-code", label: "Claude Code", models: ["opus", "fable", "sonnet", "haiku"], default_model: "opus", needs_confirmation: false }, { name: "codex", label: "Codex", models: ["gpt-6-astra"], default_model: "gpt-6-astra", needs_confirmation: true, kinds: ["design", "archive"] }] }];
    case "job_confirm": {
      const j = p.jobs.find((x: J) => x.id === b.job);
      if (!j || j.confirmed || j.dismissed) return [400, { error: "not a proposed job" }];
      if (b.agent === "codex" && !b.confirm) return [409, { error: "Codex needs the second confirmation", needs_confirmation: true }];
      if (j.kind === "studio") {
        const open = [...studio.changes.values()].find((c: J) => !["updated", "dropped", "stopped"].includes(studioStage(c.jobRef)));
        if (open) return [400, { error: `a studio change is open (${open.id}, ${open.jobRef.id} in ${open.projectName}): update or drop it first` }];
        const cid = `X${studio.next++}`;
        studio.changes.set(cid, { id: cid, jobRef: j, folder: p.folder, projectName: p.project.name, words: j.architectWords, fail: j.fail, baseVersion: studio.served });
        j.change = cid;
      }
      Object.assign(j, { confirmed: true, confirmedAt: Date.now() / 1000, agent: { name: b.agent, model: b.model, effort: b.effort ?? "high" } });
      tick(p);
      return [200, { job: jobView(p, j) }];
    }
    case "job_dismiss": {
      const j = p.jobs.find((x: J) => x.id === b.job);
      if (!j || j.confirmed) return [400, { error: "only a proposed job can be dismissed" }];
      j.dismissed = true;
      return [200, { job: jobView(p, j) }];
    }
    case "job_stop": {
      const j = p.jobs.find((x: J) => x.id === b.job);
      if (!j) return [400, { error: "no such job" }];
      j.stopped = true;
      return [200, { job: jobView(p, j) }];
    }
    case "job_limit":
      limit = Math.max(1, Math.min(12, Number(b.limit) || 3));
      return [200, { limit }];
    case "job_sheet": {
      const j = p.jobs.find((x: J) => x.id === b.job);
      return j ? [200, sheet(p, j)] : [400, { error: "no such job" }];
    }
    case "job_picture": {
      const j = p.jobs.find((x: J) => x.id === q.get("job"));
      const m = /plans\/([^/]+)\/([A-Z])\.png$/.exec(q.get("path") ?? "");
      const plan = j?.plans?.find((x: J) => m && x.proposal === `${j.id}/${m[1]}/${m[2]}`);
      return plan ? [200, svgOf(plan.drawing), "image/svg+xml"] : [404, { error: "no picture" }];
    }
    case "designs":
      return [200, designs(p, b.subdivision ?? p.project.current)];
    case "accept": {
      const ids: string[] = b.all ? (p.jobs.find((x: J) => x.id === b.job)?.plans ?? []).map((x: J) => x.proposal) : b.proposals ?? [];
      for (const id of ids) {
        const [, apt] = id.split("/");
        if (s.accepted[apt]) s.history.push(s.accepted[apt]);
        s.accepted[apt] = id;
        for (const c of p.comments) if (c.anchor?.apartment === apt && c.anchor?.design && c.anchor.design !== id && c.status === "open") Object.assign(c, { status: "outdated", archived: now() });
      }
      return [200, designs(p, s.id)];
    }
    case "accept_brief":
      return [200, { applied: b.lines === "all" ? ["loggia"] : b.lines, conflicts: b.lines === "all" ? ["daylight-living"] : [] }];
  }
  return [404, { error: `no route ${name}` }];
}

/** The vite plugin: answers /api/studio/<name> in dev mode "mock". */
export function mockApi(): Plugin {
  return {
    name: "studio-mock-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const m = /^\/api\/studio\/([a-z_]+)$/.exec(url.pathname);
        if (!m) return next();
        try {
          const b = req.method === "POST" ? await body(req) : {};
          const [status, out, type] = route(m[1], b, url.searchParams);
          res.statusCode = status;
          res.setHeader("Content-Type", type ?? "application/json");
          res.end(typeof out === "string" ? out : JSON.stringify(out));
        } catch (e) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
        }
      });
    },
  };
}
