// A stand-in grandMA2 that misbehaves in each way seen or imaginable, to check
// that the connection always recovers by itself. Run: node --test scripts/
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { createMa } from "../src/ma.js";

/** Minimal WebSocket server: `behave(send, message, drop)` is called per client text message ("open" first). */
function fakeMa(behave) {
  const sockets = new Set();
  const server = createServer();
  server.on("upgrade", (req, socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    const accept = createHash("sha1")
      .update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const send = (obj) => {
      const body = Buffer.from(JSON.stringify(obj));
      const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
      socket.write(Buffer.concat([head, body]));
    };
    const drop = () => socket.destroy();
    socket.on("data", (buf) => {
      // Client frames are masked and, in this test, always short and whole.
      if ((buf[0] & 0x0f) !== 1) return;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) { len = buf.readUInt16BE(2); at = 4; }
      const mask = buf.subarray(at, at + 4);
      const text = Buffer.from(buf.subarray(at + 4, at + 4 + len).map((b, i) => b ^ mask[i % 4])).toString();
      behave(send, JSON.parse(text), drop);
    });
    behave(send, "open", drop);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({
    host: `127.0.0.1:${server.address().port}`,
    stop: () => { for (const s of sockets) s.destroy(); server.close(); },
  })));
}

/** A grandMA2 that works, and forgets every session each time `restart()` is called. */
function healthy() {
  let known = new Set(), next = 1;
  const behave = (send, msg) => {
    if (msg === "open") return send({ status: "server ready", appType: "gma2" });
    if (!("requestType" in msg)) {
      if (msg.session === 0) { known.add(next); return send({ session: next++, forceLogin: true }); }
      return send({ session: known.has(msg.session) ? msg.session : 0 }); // what the real one does
    }
    if (msg.requestType === "login") return send({ responseType: "login", result: known.has(msg.session) });
  };
  behave.restart = () => { known = new Set(); };
  behave.sessions = () => known.size;
  return behave;
}

function client(host, session = 0, onSession = () => {}) {
  const events = [];
  const ma = createMa({
    host, username: "u", password: "p", session, onSession,
    onConnect: () => events.push("up"),
    onDisconnect: () => events.push("down"),
    onPlaybacks: () => {},
    onError: () => {},
  });
  const until = async (count, ms) => {
    const end = Date.now() + ms;
    while (events.filter((e) => e === "up").length < count && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    return events.filter((e) => e === "up").length;
  };
  return { ma, events, until };
}

test("comes back after grandMA2 restarts and has forgotten the session", async () => {
  const behave = healthy();
  let dropAll = () => {};
  const server = await fakeMa((send, msg, drop) => { if (msg === "open") dropAll = drop; behave(send, msg); });
  const c = client(server.host);
  assert.equal(await c.until(1, 2000), 1);
  behave.restart();
  dropAll(); // the restart cuts the connection
  assert.equal(await c.until(2, 6000), 2, "must log in again without help");
  assert.deepEqual(c.events, ["up", "down", "up"]);
  c.ma.close(); server.stop();
});

test("comes back when grandMA2 forgets the session but keeps the connection open", async () => {
  const behave = healthy();
  const server = await fakeMa(behave);
  const c = client(server.host);
  assert.equal(await c.until(1, 2000), 1);
  behave.restart(); // keepalive now gets session 0
  assert.equal(await c.until(2, 8000), 2);
  c.ma.close(); server.stop();
});

test("comes back when grandMA2 accepts the connection and then says nothing", async () => {
  let attempts = 0;
  const behave = healthy();
  const server = await fakeMa((send, msg) => {
    if (msg === "open") attempts++;
    if (attempts > 1) behave(send, msg); // the first connection is a black hole
  });
  const c = client(server.host);
  assert.equal(await c.until(1, 12000), 1, "must give up on the silent connection and try again");
  c.ma.close(); server.stop();
});

test("keeps trying while the login is refused and gets in once it is accepted", async () => {
  let refuse = true;
  const behave = healthy();
  const server = await fakeMa((send, msg) => {
    if (refuse && msg.requestType === "login") return send({ responseType: "login", result: false });
    behave(send, msg);
  });
  const c = client(server.host);
  assert.equal(await c.until(1, 4000), 0);
  refuse = false;
  assert.equal(await c.until(1, 6000), 1);
  c.ma.close(); server.stop();
});

test("a start after a crash takes its old session back and does not use up another", async () => {
  const behave = healthy();
  const server = await fakeMa(behave);
  let kept = 0;
  const first = client(server.host, 0, (id) => { kept = id; });
  assert.equal(await first.until(1, 2000), 1);
  assert.ok(kept > 0, "the session id must be handed out for safekeeping");
  // The first program dies without logging out; a new one starts with the id it kept.
  const second = client(server.host, kept);
  assert.equal(await second.until(1, 2000), 1);
  assert.equal(behave.sessions(), 1, "grandMA2 has a limited number of sessions");
  first.ma.close(); second.ma.close(); server.stop();
});

test("a clean exit forgets the session id, since grandMA2 has freed it", async () => {
  const server = await fakeMa(healthy());
  let kept = -1;
  const c = client(server.host, 0, (id) => { kept = id; });
  assert.equal(await c.until(1, 2000), 1);
  c.ma.close();
  assert.equal(kept, 0);
  server.stop();
});
