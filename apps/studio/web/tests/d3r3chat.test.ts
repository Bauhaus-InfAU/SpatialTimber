// D3 round 3: the chat bar on one line (board Chat) and the 3D view's storey picker in the plan's words (board Views).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TALK_BAR_PX, TALK_BOTTOM_PX, TALK_TOP_FREE_PX, TALK_WORD } from "../src/studio/talkBar";
import { talkDefault, talkMax } from "../src/studio/talkWindow";
import { storeyPicks } from "../src/site/storeys";

const css = readFileSync(new URL("../src/styles/talkbar.css", import.meta.url), "utf8");
const chat = readFileSync(new URL("../src/ui/Chat.tsx", import.meta.url), "utf8");

test("the bar: a pill 62 px high, 72 px above the lower edge (over the foot's row), the open window leaves the top 100 px free", () => {
  assert.equal(TALK_BAR_PX, 62);
  assert.equal(TALK_BOTTOM_PX, 72);
  assert.equal(TALK_TOP_FREE_PX, 100);
  const high = (h: number) => talkDefault({ w: 1180, h }).h;
  assert.equal(high(624), 420, "at 1366 x 768 (canvas 624 px high) at least 420 px, under the top 100 px");
  assert.equal(high(380), 208, "a canvas 380 px high: all but the top 100 px and the foot");
  assert.equal(high(936), 580, "at 1920 x 1080 more than half of the canvas (it was a third)");
  assert.equal(talkMax({ w: 1180, h: 300 }).h, 300 - TALK_BOTTOM_PX - TALK_TOP_FREE_PX, "a low canvas: never into the top");
  assert.equal(high(50), 0);
});

test("the bar's stylesheet keeps one line at every width and the numbers of studio/talkBar.ts", () => {
  const last = css.slice(css.indexOf("D3 round 3"));
  assert.match(last, /\.sn-tbar-row \{[^}]*flex-wrap: nowrap/, "the row never wraps");
  assert.match(last, /\.sn-chips \{[^}]*flex-wrap: nowrap[^}]*overflow-x: auto/, "the chips scroll sideways, never a second line");
  assert.match(last, /\.bc-input \{[^}]*min-width: 0/, "the field gives way instead of pushing Chat onto a second line");
  assert.match(last, new RegExp(`bottom: var\\(--sn-talk-bottom, ${TALK_BOTTOM_PX}px\\)`));
  assert.match(last, new RegExp(`max-height: calc\\(100% - ${TALK_TOP_FREE_PX}px - var\\(--sn-talk-bottom, ${TALK_BOTTOM_PX}px\\)\\)`), "the open history's cap");
  assert.match(last, new RegExp(`min-height: ${TALK_BAR_PX - 2}px`), "the row plus the bar's 1 px border is TALK_BAR_PX");
});

test("the bar's order: chips, the field with attach at its end, Send as an arrow, the pill, Chat", () => {
  const row = chat.slice(chat.indexOf('className="sn-tbar-row"'));
  const at = (s: string) => row.indexOf(s);
  assert.ok(at('className="sn-chips"') < at("<textarea") && at("<textarea") < at('className="bc-clip"') && at('className="bc-clip"') < at('className="bc-send"'));
  assert.ok(at('className="bc-send"') < at("{props.pill}") && at("{props.pill}") < at("sn-openchat"));
  assert.match(row.slice(at('className="bc-send"'), at("{props.pill}")), /<Icon name="send" \/>/, "Send is the arrow, named for screen readers");
  assert.equal(TALK_WORD, "Chat");
  assert.doesNotMatch(row, /"Open chat"|"Close chat"/);
});

test("the 3D storey picker: All, then the top storey down to 1, as the plan's floor picker", () => {
  const storeys = [{ index: 0, floor: 0 }, { index: 1, floor: 1 }, { index: 2, floor: 2 }];
  const all = storeyPicks(storeys, null);
  assert.deepEqual(all.map((x) => x.label), ["All", "3", "2", "1"]);
  assert.deepEqual(all.map((x) => x.index), [null, 2, 1, 0]);
  assert.deepEqual(all.map((x) => x.on), [true, false, false, false]);
  assert.deepEqual(storeyPicks(storeys, 1).map((x) => x.on), [false, false, true, false]);
  assert.ok(all.every((x) => !/^F\d/.test(x.label)), "no F3 F2 F1");
  assert.equal(all[1].title, "Storey 3: in full, the ones above lifted away");
  assert.deepEqual(storeyPicks([], null).map((x) => x.label), ["All"]);
});
