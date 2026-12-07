// The core against a stand-in grandMA2 and a stand-in APC: what the operator relies on
// when working from the 自訂網頁 (滑鼠操作), and that the read-backs keep working.
// Needs --experimental-test-module-mocks (see "test" in package.json), so that no real
// MIDI device is touched.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";

// ---- stand-in APC: records what the lights show, lets the test move a fader ----

const apc = { pads: new Map(), keys: new Map(), history: [], handlers: null };
mock.module(new URL("../src/apc.js", import.meta.url).href, {
  namedExports: {
    createApc(handlers) {
      apc.handlers = handlers;
      setImmediate(handlers.onConnect);
      return {
        connected: true,
        setPad(note, rgb) { apc.pads.set(note, rgb); apc.history.push([note, rgb.join(",")]); },
        setKey(note, mode) { apc.keys.set(note, mode); },
        flush() {},
        close() {},
      };
    },
  },
});
mock.module(new URL("../src/keyout.js", import.meta.url).href, {
  namedExports: {
    KEY_CHANNEL: "16",
    createKeyOut: () => ({ ports: () => [], use() {}, send() {}, close() {} }),
  },
});
const { createCore } = await import("../src/core.js");
const { padNote } = await import("../src/layout.js");
const { WAVE_MS } = await import("../src/anim.js");

// ---- stand-in grandMA2 ----

/** `answer(msg, send, sendText)` is called for every request the core makes after logging in. */
function fakeMa(answer) {
  const sockets = new Set();
  const server = createServer();
  server.on("upgrade", (req, socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    const accept = createHash("sha1")
      .update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const sendText = (text) => {
      const body = Buffer.from(text);
      const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
      socket.write(Buffer.concat([head, body]));
    };
    const send = (obj) => sendText(JSON.stringify(obj));
    let rest = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      // Several frames can arrive in one chunk, and one frame in several.
      rest = Buffer.concat([rest, chunk]);
      for (;;) {
        if (rest.length < 2) return;
        let len = rest[1] & 0x7f, at = 2;
        if (len === 126) { if (rest.length < 4) return; len = rest.readUInt16BE(2); at = 4; }
        if (rest.length < at + 4 + len) return;
        const mask = rest.subarray(at, at + 4);
        const text = Buffer.from(rest.subarray(at + 4, at + 4 + len).map((b, i) => b ^ mask[i % 4])).toString();
        const opcode = rest[0] & 0x0f;
        rest = rest.subarray(at + 4 + len);
        if (opcode !== 1) continue;
        const msg = JSON.parse(text);
        if (!("requestType" in msg)) send({ session: 1, forceLogin: msg.session === 0 });
        else if (msg.requestType === "login") send({ responseType: "login", result: true });
        else answer(msg, send, sendText);
      }
    });
    send({ status: "server ready", appType: "gma2" });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({
    host: `127.0.0.1:${server.address().port}`,
    stop: () => { for (const s of sockets) s.destroy(); server.close(); },
  })));
}

const exec = (iExec, running = false, level = 0.5) => ({
  iExec, tt: { t: `E${iExec + 1}` }, isRun: running ? 1 : 0, bdC: "#FF0000", combinedItems: 1,
  executorBlocks: [{ fader: { v: level, min: 0, max: 1 } }],
});

/**
 * A show with Executor 117 on button page 1, something running on button page 2, and a
 * fader Executor 4 at 50%. `seen` collects every request; `feedback` is the raw
 * commandHistory answer.
 */
function show(seen, feedback) {
  return (msg, send, sendText) => {
    seen.push(msg);
    if (msg.requestType === "playbacks") {
      const button = msg.itemsType[0] === 3;
      const items = button ? [exec(116, msg.pageIndex === 1)] : [exec(3)];
      send({ responseType: "playbacks", responseSubType: button ? 3 : 2, iPage: msg.pageIndex + 1, itemGroups: [{ items: [items] }] });
    }
    if (msg.requestType === "commandHistory") sendText(feedback);
  };
}

const KEYS = {
  pageBinding: false, dimLevel: 0.4,
  functionRow: [{ type: "buttonPage", page: 1 }, { type: "buttonPage", page: 2 }, { type: "buttonPage", page: 3 }, ...Array(13).fill(null)],
  sideKeys: Array(8).fill(null),
};
const PAD_117 = padNote(1, 1); // second row, second pad
const GM_35 = '{"responseType":"commandHistory","data":[["SpecialMaster 2.1 Grand  35.00%"],["Executing : List SpecialMaster 2.1"]]}';

/** Starts a core on the show above; everything is taken down again when the test `ctx` ends. */
async function start(ctx, feedback = GM_35) {
  const seen = [];
  const server = await fakeMa(show(seen, feedback));
  const core = createCore({ login: { host: server.host, username: "u", password: "p" }, config: structuredClone(KEYS), onStatus: () => {} });
  const until = async (check, ms = 4000) => {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    return check();
  };
  ctx.after(() => { core.close(); server.stop(); });
  assert.ok(await until(() => core.snapshot().pads[9]?.rgb), "the show must be read first");
  const inputs = () => seen.filter((m) => m.requestType === "playbacks_userInput");
  return { core, seen, inputs, until };
}

test("a key held with the mouse presses the Executor shown there and lets go again", async (ctx) => {
  const t = await start(ctx);
  t.core.press("exec", 9, true); // second row, second pad: Executor 117
  t.core.press("exec", 9, false);
  assert.ok(await t.until(() => t.inputs().length === 2));
  const [down, up] = t.inputs();
  assert.deepEqual([down.execIndex, down.pageIndex, down.pressed, down.released], [116, 0, true, false]);
  assert.deepEqual([up.execIndex, up.pressed, up.released], [116, false, true]);
});

test("closing the page with the mouse still down does not leave the Executor held", async (ctx) => {
  const t = await start(ctx);
  t.core.press("exec", 9, true);
  t.core.releaseMouse();
  t.core.releaseMouse(); // a second page going away must not release again
  assert.ok(await t.until(() => t.inputs().length === 2));
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(t.inputs().map((m) => m.released), [false, true]);
});

test("a mouse release cannot let go of a key that is held on the APC itself", async (ctx) => {
  const t = await start(ctx);
  apc.handlers.onNote(PAD_117, true); // the same pad, pressed on the APC
  t.core.press("exec", 9, true);
  t.core.press("exec", 9, false);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(t.inputs().map((m) => m.released), [false], "only the APC's own press went out");
  apc.handlers.onNote(PAD_117, false);
});

test("dragging a fader on the page sets the level, and the real fader then has to catch up", async (ctx) => {
  const t = await start(ctx);
  for (let i = 0; i < 9; i++) apc.handlers.onFader(i, 1, true); // every physical fader at the top
  assert.ok(await t.until(() => t.core.snapshot().master.value === 0.35));
  t.core.slide(3, 0.8);
  assert.ok(await t.until(() => t.inputs().length === 1));
  assert.deepEqual([t.inputs()[0].execIndex, t.inputs()[0].faderValue, t.inputs()[0].type], [3, 0.8, 1]);
  t.core.slide(8, 0.5);
  assert.ok(await t.until(() => t.seen.some((m) => m.command === "SpecialMaster 2.1 At 50")));
  assert.equal(t.core.snapshot().master.waiting, true, "touching the real Grand Master fader must not make the level jump");
  t.core.slide(4, 0.8); // nothing is stored there
  t.core.slide(3, 7);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(t.inputs().length, 1, "an empty fader and a level out of range send nothing");
});

test("only the key of the page shown breathes; the other page keys stay dim and still", async (ctx) => {
  const t = await start(ctx);
  const note = (i) => 8 + i; // function row, top row: pads 8-15
  const levels = (i) => new Set(apc.history.filter(([n]) => n === note(i)).map(([, rgb]) => rgb));
  await new Promise((r) => setTimeout(r, WAVE_MS + 300)); // the rainbow shown on connecting has to be over
  apc.history.length = 0;
  await new Promise((r) => setTimeout(r, 1300)); // half a breath
  assert.ok(levels(0).size > 3, "the key of page 1, the page shown, must change brightness");
  // Page 2 has something running, page 3 has not: neither may draw the eye.
  for (const i of [1, 2]) {
    assert.ok(levels(i).size <= 1, "a key of another page must not change");
    assert.deepEqual(apc.pads.get(note(i)), [17, 0, 31], "and stays at the dim level");
  }
  t.core.press("fn", 1, true); // go to page 2
  t.core.press("fn", 1, false);
  apc.history.length = 0;
  await new Promise((r) => setTimeout(r, 1300));
  assert.ok(levels(1).size > 3, "after changing page the breathing moves to the new page");
  assert.ok(levels(0).size <= 1, "and the key of the page left goes still");
});

test("a quote in the feedback does not blind the Grand Master read-back", async (ctx) => {
  const quoted = '{"responseType":"commandHistory","data":[["SpecialMaster 2.1 Grand  62.00%"],["Executing : Go Macro "開場""]]}';
  assert.throws(() => JSON.parse(quoted));
  const t = await start(ctx, quoted);
  assert.ok(await t.until(() => t.core.snapshot().master.value === 0.62));
});
