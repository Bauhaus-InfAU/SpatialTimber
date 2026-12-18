// The chat lock's keys (lock.tsx lockKey): while armed, every key without Ctrl, Meta or Alt is the lock's, except Tab
// and the function keys; before and after, every key is the page's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lockKey } from "../src/lock";

test("armed: every plain key is taken from the page in every armed state, Tab and F-keys pass", () => {
  for (const s of ["entering", "checking", "wrong", "waiting"] as const) {
    for (const key of ["0", "7", "Backspace", "Escape", "Delete", "x", "Enter", "ArrowLeft", " "]) assert.equal(lockKey({ key }, s, "").take, true, `${s} ${key}`);
    for (const key of ["Tab", "F5", "F12"]) assert.equal(lockKey({ key }, s, "").take, false, `${s} ${key}`);
    assert.deepEqual(lockKey({ key: "Delete" }, s, "12"), { take: true });
    assert.equal(lockKey({ key: "1", ctrlKey: true }, s, "").take, false);
    assert.equal(lockKey({ key: "1", metaKey: true }, s, "").take, false);
  }
});

test("locked and unlocked: every key is the page's", () => {
  for (const s of ["locked", "unlocked"] as const) for (const key of ["0", "Backspace", "Escape", "x"]) assert.deepEqual(lockKey({ key }, s, ""), { take: false });
});

test("typing: digits fill, Backspace takes one back, the fourth submits, Esc cancels", () => {
  assert.deepEqual(lockKey({ key: "2" }, "entering", ""), { take: true, entry: "2" });
  assert.deepEqual(lockKey({ key: "Backspace" }, "entering", "20"), { take: true, entry: "2" });
  assert.deepEqual(lockKey({ key: "7" }, "wrong", "202"), { take: true, entry: "2027", submit: "2027" });
  assert.deepEqual(lockKey({ key: "5" }, "entering", "2027"), { take: true });
  assert.deepEqual(lockKey({ key: "Escape" }, "waiting", "12"), { take: true, entry: "", cancel: true });
  assert.deepEqual(lockKey({ key: "3" }, "checking", "2027"), { take: true });
  assert.deepEqual(lockKey({ key: "3" }, "waiting", ""), { take: true });
});
