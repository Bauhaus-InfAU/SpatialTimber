// The project as the page reads it (stc-studio-project@2): a project and the open answer are checked, a project of
// the current studio is refused with a plain reason; the versions of the building (AP18): a version is fixed once a
// subdivision is chosen on it, a project from before the versions reads as B1, the strip groups the subdivisions by version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inputsFromExport } from "../src/building/io";
import { aptCount, currentVersion, draftOf, nextVersionId, parseNextProject, parseProjectAnswer, parseSubdivision, parseVersions, refix, slug, stripGroups, subLabel, versionOf } from "../src/studio/project";

const ref = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "engines", "apartment-mix", "reference");
const building = inputsFromExport(JSON.parse(readFileSync(path.join(ref, "inputs", "bar-25x12.json"), "utf8")), { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 });

const project = (over: Record<string, unknown> = {}) => ({
  format: "stc-studio-project@2",
  version: 1,
  id: "p-1",
  name: "Haus A",
  created: "2026-10-17T10:00:00",
  updated: "2026-10-17T11:00:00",
  generator: { repo: "r", commit: "c" },
  building,
  building_locked: false,
  subdivisions: [],
  current: null,
  next: { job: 1, comment: 1, card: 1 },
  ...over,
});

test("a project from before the versions: its building reads as B1, not fixed, no subdivision", () => {
  const p = parseNextProject(JSON.parse(JSON.stringify(project())));
  assert.equal(p.name, "Haus A");
  assert.deepEqual(p.buildings, [{ id: "B1", from: null, created: "2026-10-17T10:00:00", building, fixed: false, subdivisions: [] }]);
  assert.equal(draftOf(p.buildings)?.id, "B1");
  assert.equal(p.current, null);
  assert.equal(parseNextProject(project({ building_locked: true })).buildings[0].fixed, true);
});

test("a new project of today: one version B1 without a building yet", () => {
  const p = parseNextProject(project({ building: undefined, building_locked: undefined, buildings: [{ id: "B1", created: "t", from: null, building: null }] }));
  assert.deepEqual(p.buildings, [{ id: "B1", from: null, created: "t", building: null, fixed: false, subdivisions: [] }]);
  assert.throws(() => parseNextProject(project({ buildings: [] })), /no building/);
});

test("a project from before the versions with subdivisions: B1 fixed by them, current subdivision", () => {
  const subs = [{ id: "S1", key: "G1-3", chosen: "2026-10-17T10:30:00", apartments: 24 }, { id: "S2", key: "G2-1", chosen: "2026-10-17T10:40:00", apartments: 22 }];
  const p = parseNextProject(project({ subdivisions: subs, current: "S2" }));
  assert.deepEqual(p.buildings.map((v) => [v.id, v.fixed, v.subdivisions]), [["B1", true, ["S1", "S2"]]]);
  assert.equal(draftOf(p.buildings), null);
  assert.deepEqual(p.subdivisions.map((s) => versionOf(s)), ["B1", "B1"]);
  assert.equal(currentVersion(p.buildings, p.subdivisions, "S2"), "B1");
  assert.equal(p.current, "S2");
  assert.deepEqual(p.subdivisions.map((s) => [subLabel(s), aptCount(s)]), [["S1 · G1-3", 24], ["S2 · G2-1", 22]]);
});

test("a project written before rebuild R7 (format stc-studio-next-project@1) opens as one of today's", () => {
  for (const format of ["stc-studio-next-project@1", "stc-studio-next-project"]) {
    const p = parseNextProject({ ...project(), format });
    assert.equal(p.format, "stc-studio-project@2", format);
    assert.equal(p.name, parseNextProject(project()).name);
  }
});

test("other files are refused with a plain reason", () => {
  assert.throws(() => parseNextProject({ format: "stc-studio-project", version: 1 }), /current studio/);
  assert.throws(() => parseNextProject({ format: "apartment-mix-layouts" }), /not a studio project/);
  assert.throws(() => parseNextProject(project({ version: 2 })), /version/);
  assert.throws(() => parseNextProject(project({ building: { shapes: [] } })), /building/);
});

test("the open answer: folder, current subdivision and its geometry", () => {
  const sub = { key: "G1-3", combo: 0, rank: 2, score: 1, selection: { combo: 0, floors: [] }, floors: [{ floor: 0, units: [], corridors: [] }], supports: { served: [], unserved: [], awkward: [] }, generator: { commit: "c" }, chosenAt: "t", apartments: [{ id: "F1-01", floor: 0, unitId: "u1", typeName: "2r", area: 50, plannedAs: null }], from: null };
  const a = parseProjectAnswer({ folder: "C:/p/Haus_A", project: project({ subdivisions: [{ id: "S1", key: "G1-3", apartments: 1 }], current: "S1" }), subdivisions: [{ id: "S1", key: "G1-3", apartments: 1, accepted: 0 }], current: "S1", subdivision: sub });
  assert.equal(a.folder, "C:/p/Haus_A");
  assert.equal(a.current, "S1");
  assert.equal(a.subdivisions[0].accepted, 0);
  assert.equal(a.subdivision?.apartments[0].id, "F1-01");
  assert.equal(parseProjectAnswer({ folder: "f", project: project() }).subdivision, null);
  assert.equal(parseSubdivision({ nothing: 1 }), null);
  assert.throws(() => parseProjectAnswer({ project: project() }), /folder/);
});

test("folder names are safe", () => {
  assert.equal(slug("Haus A / Weimar"), "Haus_A_Weimar");
  assert.equal(slug("   "), "project");
});

test("versions of the building: B2 and B3 from B1, the version not fixed yet, the strip's groups", () => {
  const b2 = { ...building, program: { ...building.program, floors: 5 } };
  const subs = [
    { id: "S1", key: "G1-3", apartments: 24, building: "B1" },
    { id: "S2", key: "G2-1", apartments: 22, building: "B1" },
    { id: "S3", key: "G1-3", apartments: 30, building: "B2" },
  ];
  const raw = project({ building: undefined, building_locked: undefined, subdivisions: subs, current: "S3", buildings: [
    { id: "B1", created: "t1", from: null, building },
    { id: "B2", created: "t2", from: "B1", building: b2 },
    { id: "B3", created: "t3", from: "B1", building },
  ] });
  const p = parseNextProject(raw);
  assert.deepEqual(p.buildings.map((v) => [v.id, v.from, v.fixed, v.subdivisions]), [["B1", null, true, ["S1", "S2"]], ["B2", "B1", true, ["S3"]], ["B3", "B1", false, []]]);
  assert.deepEqual(p.buildings[1].building, b2);
  assert.equal(draftOf(p.buildings)?.id, "B3");
  assert.equal(currentVersion(p.buildings, p.subdivisions, "S3"), "B2");
  assert.equal(currentVersion(p.buildings, p.subdivisions, "S1"), "B1");
  assert.equal(currentVersion(p.buildings, p.subdivisions, null), "B3");
  assert.equal(nextVersionId(p.buildings), "B4");
  assert.deepEqual(stripGroups(p.buildings, p.subdivisions).map((g) => [g.version.id, g.subdivisions.map((s) => s.id)]), [["B1", ["S1", "S2"]], ["B2", ["S3"]], ["B3", []]]);
  // once B3 is fixed too, no group is empty
  const fixed = parseVersions(p.buildings, [...subs, { id: "S4", key: "G1-1", apartments: 20, building: "B3" }]);
  assert.equal(draftOf(fixed), null);
  assert.deepEqual(stripGroups(fixed, [...subs, { id: "S4", key: "G1-1", apartments: 20, building: "B3" }]).map((g) => g.version.id), ["B1", "B2", "B3"]);
  // after a choice the page marks the version fixed and keeps its building as it is (no copy: the drawing is not reloaded)
  const after = refix(p.buildings, [...subs, { id: "S4", key: "G1-1", apartments: 20, building: "B3" }]);
  assert.deepEqual(after.map((v) => [v.id, v.fixed, v.subdivisions]), [["B1", true, ["S1", "S2"]], ["B2", true, ["S3"]], ["B3", true, ["S4"]]]);
  assert.equal(after[2].building, p.buildings[2].building);
  // the open answer: its `buildings` and the subdivisions' versions (one from before the versions is B1)
  const a = parseProjectAnswer({ folder: "f", project: raw, subdivisions: [{ id: "S1", key: "G1-3", apartments: 24, accepted: 2 }, { id: "S3", key: "G1-3", apartments: 30, accepted: 0, building: "B2" }], current: "S3",
    buildings: [{ id: "B1", from: null, created: "t1", building, fixed: true, subdivisions: ["S1"] }, { id: "B2", from: "B1", created: "t2", building: b2, fixed: true, subdivisions: ["S3"] }] });
  assert.deepEqual(a.subdivisions.map((s) => [s.id, s.building]), [["S1", "B1"], ["S3", "B2"]]);
  assert.deepEqual(a.buildings.map((v) => [v.id, v.fixed, v.subdivisions]), [["B1", true, ["S1"]], ["B2", true, ["S3"]]]);
  assert.equal(versionOf({ building: "x" }), "B1");
});
