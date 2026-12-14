// The sketch of a comment and the documents of a message (T018 H063, STEP2.md sections 1 and 7, AP24): stroke
// simplification (Ramer-Douglas-Peucker, 0.05 m), the limits of a sketch, Ctrl+Z, a press against a drag, the floor's own
// frame, the path drawn, the body sent, the chip's words; the files the paperclip takes or refuses; filling the chat box
// from another part (studio/fill.ts); sending a message while a comment is still open (studio/sendDraft.ts, H065).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { XY } from "../src/design/model";
import { MAX_POINTS, MAX_STROKES, addStroke, commentLabel, commentTitle, isDrag, pointCount, simplify, sketchApartments, sketchBody, strokesPath, toFloorFrame, undoStroke } from "../src/studio/sketch";
import { PER_MESSAGE, REFUSED, checkFile, pastedName, pickFiles, uploadOpenUrl, researchOpenUrl, kindWords, sizeWords } from "../src/studio/documents";
import { fillChat, onFillChat } from "../src/studio/fill";
import { notStoredText, sendWithOpenComment, storeThrough, withComment } from "../src/studio/sendDraft";
import type { StoreResult } from "../src/studio/sendDraft";
import type { CanvasContext, Comment } from "../src/studio/contract";

test("simplify keeps the ends and the corners, drops points within 5 cm of the line", () => {
  const line: XY[] = Array.from({ length: 101 }, (_, i) => [i * 0.1, (i % 2) * 0.02] as XY);   // a zig-zag of 2 cm along 10 m
  assert.deepEqual(simplify(line), [[0, 0], [10, 0]]);
  const corner: XY[] = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]];
  assert.deepEqual(simplify(corner), [[0, 0], [2, 0], [2, 2]]);
  const wiggle: XY[] = [[0, 0], [1, 0.2], [2, 0]];
  assert.deepEqual(simplify(wiggle), wiggle);
  assert.deepEqual(simplify([[1, 1], [1, 1], [1, 1]]), [[1, 1]]);
});

test("a stroke is added simplified; a dot, a 21st stroke or more than 2000 points are refused; Ctrl+Z takes the last back", () => {
  let st: XY[][] = [];
  let r = addStroke(st, [[0, 0], [0.5, 0.01], [1, 0]]);
  assert.equal(r.refused, null);
  st = r.strokes;
  assert.deepEqual(st, [[[0, 0], [1, 0]]]);
  r = addStroke(st, [[3, 3], [3, 3]]);
  assert.equal(r.refused, "too short to be a stroke");
  assert.equal(r.strokes.length, 1);
  const many: XY[][] = Array.from({ length: MAX_STROKES }, (_, i) => [[i, 0], [i, 1]] as XY[]);
  assert.match(addStroke(many, [[0, 0], [1, 1]]).refused ?? "", /at most 20 strokes/);
  const zig = (n: number) => Array.from({ length: n }, (_, i) => [i, (i % 2) * 5] as XY);
  const big = [zig(1500)];
  assert.equal(pointCount(big), 1500);
  assert.match(addStroke(big, zig(600)).refused ?? "", new RegExp(`at most ${MAX_POINTS} points`));
  assert.deepEqual(undoStroke([[[0, 0], [1, 1]], [[2, 2], [3, 3]]]), [[[0, 0], [1, 1]]]);
  assert.deepEqual(undoStroke([]), []);
});

test("a press that moves less than 4 px is a click; strokes go into the floor's own frame and back onto its copy", () => {
  assert.equal(isDrag({ x: 10, y: 10 }, { x: 12, y: 12 }), false);
  assert.equal(isDrag({ x: 10, y: 10 }, { x: 14, y: 10 }), true);
  const floorFrame = toFloorFrame([{ x: 1.23456, y: 52.5 }, { x: 2, y: 60 }], 50);
  assert.deepEqual(floorFrame, [[1.235, 2.5], [2, 10]]);
  assert.equal(strokesPath([floorFrame], 50), "M 1.235 52.5 L 2 60");
  assert.equal(strokesPath([[[0, 0], [1, 1]], [], [[2, 2], [3, 3]]]), "M 0 0 L 1 1 M 2 2 L 3 3");
  const body = sketchBody(1, [floorFrame], { "F2-03": "J7/F2-03/A", "F2-04": null });
  assert.deepEqual(body, { floor: 1, strokes: [[[1.235, 2.5], [2, 10]]], shown: { "F2-03": "J7/F2-03/A", "F2-04": null } });
  assert.notEqual(body.strokes[0], floorFrame);   // a copy: the draft may change on
});

const sketchComment = (text: string): Comment => ({
  id: "C7",
  text,
  created: "",
  subdivision: "S1",
  anchor: { x: 0, y: 0, floor: 1, apartment: "F2-03", room: null, design: null, outline_key: null },
  status: "open",
  sketch: {
    floor: 1,
    strokes: [[[0, 0], [1, 1]]],
    resolved: {
      floor: 1,
      outside: 0,
      apartments: [
        { id: "F2-03", share: 0.7, encloses: false, design: "J7/F2-03/A", rooms: [{ key: "l", name: "Living room", crossed: true, enclosed: false }] },
        { id: "F2-04", share: 0.3, encloses: true, design: null, rooms: [] },
      ],
    },
  },
});

test("a comment's chip and tooltip: its words, else the places of its sketch", () => {
  assert.equal(commentLabel(sketchComment("")), "C7 sketch F2-03, F2-04");
  assert.equal(commentLabel(sketchComment("move this wall")), "C7 move this wall");
  assert.equal(commentTitle(sketchComment("move this wall")), "move this wall\nSketch across F2-03 (Living room), F2-04");
  assert.deepEqual(sketchApartments(sketchComment("").sketch), ["F2-03", "F2-04"]);
  assert.equal(commentTitle({ ...sketchComment("plain"), sketch: null }), "plain");
});

test("the paperclip takes pictures, PDF and texts up to 20 MB, ten per message; Office files are refused", () => {
  const MB = 1024 * 1024;
  for (const name of ["a.png", "b.JPG", "c.jpeg", "d.webp", "e.gif", "f.pdf", "g.txt", "h.md", "i.csv", "j.json"]) assert.equal(checkFile({ name, size: 10 }), null, name);
  for (const name of ["plan.docx", "sheet.xlsx", "deck.pptx", "old.doc", "x.exe", "noext"]) assert.equal(checkFile({ name, size: 10 }), `${name}: ${REFUSED}`, name);
  assert.equal(checkFile({ name: "image", size: 10, type: "image/png" }), null);
  assert.match(checkFile({ name: "big.pdf", size: 20 * MB + 1 }) ?? "", /larger than 20 MB/);
  assert.equal(checkFile({ name: "ok.pdf", size: 20 * MB }), null);
  assert.match(checkFile({ name: "empty.txt", size: 0 }) ?? "", /empty/);
  const files = Array.from({ length: 12 }, (_, i) => ({ name: `p${i}.png`, size: 5 }));
  const r = pickFiles([{ name: "x.docx", size: 5 }, ...files], 3);
  assert.equal(r.take.length, PER_MESSAGE - 3);
  assert.equal(r.refused.length, 1 + 12 - 7);
  assert.match(r.refused[0], /save it as PDF/);
  assert.match(r.refused[1], /at most 10 files/);
  assert.equal(pastedName("image/png", 2), "pasted-2.png");
  assert.equal(pastedName("image/jpeg", 3), "pasted-3.jpg");
  assert.equal(kindWords({ kind: "pdf", pages: 1 }), "PDF, 1 page");
  assert.equal(kindWords({ kind: "picture" }), "picture");
  assert.equal(sizeWords(2048), "2 kB");
  assert.equal(sizeWords(3 * MB), "3.0 MB");
});

test("Open shows a readable form, never the original", () => {
  assert.equal(uploadOpenUrl("C:/p", { id: "U2", files: ["text.md", "pages/p001.png"] }), "/api/studio/upload_file?folder=C%3A%2Fp&id=U2&path=text.md");
  assert.equal(uploadOpenUrl("C:/p", { id: "U1", files: ["image.png"] }), "/api/studio/upload_file?folder=C%3A%2Fp&id=U1&path=image.png");
  assert.equal(uploadOpenUrl("C:/p", { id: "U3", files: [] }), null);
  assert.equal(researchOpenUrl("C:/p", "N1"), "/api/studio/research_text?folder=C%3A%2Fp&id=N1");
});

test("another part fills the chat box through the chat's own way in; false when the chat does not take it", () => {
  const target = new EventTarget();
  assert.equal(fillChat("nobody listens", target), false);
  let box = "";
  let waiting = false;
  const stop = onFillChat((t) => {
    if (waiting) return false;
    box = t;
    return true;
  }, target);
  assert.equal(fillChat("Ask for an analytics job on hall share", target), true);
  assert.equal(box, "Ask for an analytics job on hall share");
  waiting = true;
  assert.equal(fillChat("later", target), false);
  assert.equal(box, "Ask for an analytics job on hall share");
  stop();
  waiting = false;
  assert.equal(fillChat("after stop", target), false);
});

// ── sending a message while a comment is still open on the canvas (H065) ──

const ctx = (comments: string[] = ["C1"]): CanvasContext => ({ subdivision: "S1", selection: [], comments, sheet: null });

test("sending with a comment open: store, then attach, then send (in that order), and the message carries the comment", async () => {
  const steps: string[] = [];
  let sent: CanvasContext | null = null;
  const r = await sendWithOpenComment({
    store: async () => {
      steps.push("store");
      return { kind: "stored", id: "C7" };
    },
    attach: (id) => steps.push(`attach ${id}`),
    send: async (id) => {
      steps.push(`send ${id}`);
      sent = withComment(ctx(), id);
      return true;
    },
  });
  assert.deepEqual(steps, ["store", "attach C7", "send C7"]);
  assert.deepEqual(r, { sent: true, error: null });
  assert.deepEqual(sent!.comments, ["C1", "C7"]);
});

test("the attach waits for the store and the send waits for the attach (a slow store does not let the message overtake it)", async () => {
  const steps: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  const done = sendWithOpenComment({
    store: async () => {
      steps.push("store begins");
      await gate;
      steps.push("store ends");
      return { kind: "stored", id: "C2" };
    },
    attach: () => steps.push("attach"),
    send: async () => {
      steps.push("send");
      return true;
    },
  });
  await new Promise((res) => setTimeout(res, 5));
  assert.deepEqual(steps, ["store begins"]);
  release();
  await done;
  assert.deepEqual(steps, ["store begins", "store ends", "attach", "send"]);
});

test("when storing fails nothing is attached and nothing is sent, and the reason is returned (a thrown error too)", async () => {
  for (const store of [
    async (): Promise<StoreResult> => ({ kind: "failed", error: "the server is not answering" }),
    async (): Promise<StoreResult> => {
      throw new Error("the server is not answering");
    },
  ]) {
    let attached = 0;
    let sends = 0;
    const r = await sendWithOpenComment({
      store,
      attach: () => attached++,
      send: async () => {
        sends++;
        return true;
      },
    });
    assert.deepEqual(r, { sent: false, error: "the server is not answering" });
    assert.equal(attached, 0);
    assert.equal(sends, 0);
  }
  assert.equal(notStoredText("the server is not answering"), "Not stored: the server is not answering. Your message was not sent.");
});

test("with no comment open nothing changes: no attach, the message goes with the context it had, also without a canvas", async () => {
  for (const store of [async (): Promise<StoreResult> => ({ kind: "none" }), null]) {
    let attached = 0;
    let got: string | null | undefined;
    const base = ctx();
    const r = await sendWithOpenComment({
      store,
      attach: () => attached++,
      send: async (id) => {
        got = id;
        assert.equal(withComment(base, id), base);
        return true;
      },
    });
    assert.deepEqual(r, { sent: true, error: null });
    assert.equal(attached, 0);
    assert.equal(got, null);
  }
});

test("a comment stored for a message whose sending then fails stays attached and the error is not a store error", async () => {
  const steps: string[] = [];
  const r = await sendWithOpenComment({
    store: async () => ({ kind: "stored", id: "C9" }),
    attach: (id) => steps.push(`attach ${id}`),
    send: async () => false,
  });
  assert.deepEqual(steps, ["attach C9"]);
  assert.deepEqual(r, { sent: false, error: null });
});

test("withComment adds the stored comment once, leaves the context alone otherwise and does not change its input", () => {
  const base = ctx(["C1"]);
  assert.deepEqual(withComment(base, "C4").comments, ["C1", "C4"]);
  assert.deepEqual(base.comments, ["C1"]);
  assert.equal(withComment(base, "C1"), base);
  assert.equal(withComment(base, null), base);
  assert.deepEqual(withComment({ ...base, comments: [] }, "C4").comments, ["C4"]);
});

test("the chat reaches the canvas's store through a ref: nothing open when the canvas registered none, its answer when it did", async () => {
  const ref: { current: (() => Promise<StoreResult>) | null } = { current: null };
  const store = storeThrough(ref);
  assert.deepEqual(await store(), { kind: "none" });
  ref.current = async () => ({ kind: "stored", id: "C3" });
  assert.deepEqual(await store(), { kind: "stored", id: "C3" });
  ref.current = null;
  assert.deepEqual(await store(), { kind: "none" });
});
