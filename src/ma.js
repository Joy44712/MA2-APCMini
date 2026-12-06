// grandMA2 onPC Web Remote over WebSocket: logs in, keeps the session alive,
// and reconnects by itself when onPC goes away and comes back.
//
// Every way a connection can go bad ends in lost(), which throws the socket
// away and starts over from nothing after RETRY_MS. Nothing is carried from one
// attempt to the next, so a bad state cannot survive a retry.
import { createHash } from "node:crypto";

const RETRY_MS = 3000;
const KEEPALIVE_MS = 1000;
const SILENCE_MS = 5000; // grandMA2 answers the keepalive every second; longer than this means it is gone

const REFUSED = "grandMA2 拒絕登入：帳號或密碼錯誤，或該使用者不可遠端登入";

export function createMa({ host, username, password, onConnect, onDisconnect, onPlaybacks, onError }) {
  const url = `ws://${host.includes(":") ? host : `${host}:80`}/`;
  let ws = null;
  let session = 0;
  let loggedIn = false;
  let closing = false;
  let retryTimer = null;
  let lastHeard = 0;
  let lastError = null;

  // Report each distinct problem once, not on every retry.
  const fail = (text) => {
    if (text !== lastError) onError(text);
    lastError = text;
  };

  const raw = (obj) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  };

  /** Give up on `socket` for the reason in `text` and schedule a fresh attempt. */
  function lost(socket, text) {
    if (ws !== socket) return;
    ws = null;
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    try { socket.close(); } catch {}
    if (loggedIn) {
      loggedIn = false;
      onDisconnect();
    } else if (text) {
      fail(text);
    }
    if (!closing) retryTimer = setTimeout(connect, RETRY_MS);
  }

  const watchdog = setInterval(() => {
    if (!ws) return;
    if (Date.now() - lastHeard > SILENCE_MS) return lost(ws, `grandMA2（${host}）沒有回應，稍後自動重試`);
    if (loggedIn) raw({ session });
  }, KEEPALIVE_MS);

  function connect() {
    retryTimer = null;
    // Always ask for a new session. grandMA2 forgets sessions when it restarts
    // and answers an id it does not know with session 0, not with a login prompt.
    session = 0;
    lastHeard = Date.now();
    const socket = new WebSocket(url);
    ws = socket;

    socket.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      lastHeard = Date.now();
      const obj = JSON.parse(e.data);
      if (obj.status === "server ready") return raw({ session: 0 });
      if (obj.session === -2 || "connections_limit_reached" in obj) {
        return lost(socket, "grandMA2 的遠端連線數已滿，稍後自動重試");
      }
      if (obj.session === -1) return lost(socket, REFUSED);
      // Session 0 after the handshake: grandMA2 does not know us (any more).
      if (obj.session === 0) return lost(socket, "grandMA2 沒有給連線編號，稍後自動重試");
      if (obj.session > 0) session = obj.session;
      if (obj.forceLogin) {
        return raw({
          requestType: "login",
          username,
          password: createHash("md5").update(password).digest("hex"),
          session,
          maxRequests: 10,
        });
      }
      if (obj.responseType === "login") {
        if (!obj.result) return lost(socket, REFUSED);
        loggedIn = true;
        lastError = null;
        return onConnect();
      }
      if (obj.responseType === "playbacks") onPlaybacks(obj);
    };

    const gone = () => lost(socket, `連不上 grandMA2（${host}），稍後自動重試`);
    socket.onerror = gone;
    socket.onclose = gone;
  }

  connect();

  return {
    get connected() { return loggedIn; },

    /** Send a request; the session id is filled in. Dropped while disconnected. */
    request(obj) {
      if (loggedIn) raw({ ...obj, session });
    },

    /** Type a line into the grandMA2 command line. */
    command(text) {
      this.request({ requestType: "command", command: text, maxRequests: 0 });
    },

    close() {
      closing = true;
      clearInterval(watchdog);
      clearTimeout(retryTimer);
      // Give the session back so repeated starts do not use up grandMA2's remote slots.
      if (loggedIn) raw({ requestType: "close", session, maxRequests: 0 });
      loggedIn = false;
      const socket = ws;
      ws = null; // so the close below is not reported as a lost connection
      socket?.close();
    },
  };
}
