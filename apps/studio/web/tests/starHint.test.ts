// The star beside an apartment's type (studio/starHint.ts): its sentence in both languages, and which apartment of the
// stacked floors lies under a point.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLang } from "@spatialtimber/ui/lang";
import { starWords, unitUnder } from "../src/studio/starHint";

const sq = (x: number, y: number, s: number) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];

test("the star says what was planned and what the area fits, nothing without a star", () => {
  assert.equal(starWords({ typeName: "3r", retypedFrom: "2r" }), "Planned as a 2-room apartment; the area corresponds to a 3-room apartment");
  setLang("de");
  try {
    assert.equal(starWords({ typeName: "3r", retypedFrom: "2r" }), "Geplant als 2-Zimmer-Wohnung; die Fläche entspricht einer 3-Zimmer-Wohnung");
  } finally {
    setLang("en");
  }
  for (const u of [null, undefined, { typeName: "3r" }, { typeName: "3r", retypedFrom: null }]) assert.equal(starWords(u), null);
});

test("the apartment under a point: its floor by the stack, holes and hidden floors left out", () => {
  const a = { id: "a", rings: [sq(0, 0, 10), sq(4, 4, 2)] }, b = { id: "b", rings: [sq(10, 0, 5)] }, c = { id: "c", rings: [sq(0, 0, 10)] };
  const floors = [{ units: [a, b] }, undefined, { units: [c] }];
  const at = (x: number, y: number, hide?: (f: number) => boolean) => unitUnder(floors, 20, { x, y }, hide)?.id ?? null;
  assert.equal(at(1, 1), "a");
  assert.equal(at(5, 5), null);
  assert.equal(at(12, 1), "b");
  assert.equal(at(1, 21), null);
  assert.equal(at(1, 41), "c");
  assert.equal(at(1, 41, (f) => f === 2), null);
});
