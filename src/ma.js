// grandMA2 onPC Web Remote over WebSocket: logs in, keeps the session alive,
// and reconnects by itself when onPC goes away and comes back.
//
// Every way a connection can go bad ends in lost(), which throws the socket
// away and tries again after RETRY_MS.
//
// grandMA2 allows only a few remote sessions and keeps one that was not logged
// out until onPC restarts. So the session id is remembered (onSession) and
// presented again on the next start: grandMA2 then hands the same session back
// instead of using up another one. An id it no longer knows is answered with
// session 0, and a new one is asked for.
import { createHash } from "node:crypto";
import { looseHistory } from "./feedback.js";

export const RETRY_MS = 3000;
const KEEPALIVE_MS = 1000;
const SILENCE_MS = 5000; // grandMA2 answers the keepalive every second; longer than this means it is gone

const REFUSED = "grandMA2 拒絕登入：帳號或密碼錯誤，或該使用者不可遠端登入";

export function createMa({
  host, username, password, session: remembered = 0, onSession = () => {},
  onConnect, onDisconnect, onPlaybacks, onHistory = () => {}, onError, onAttempt = () => {}, onLog = () => {},
}) {
  const url = `ws://${host.includes(":") ? host : `${host}:80`}/`;
  let ws = null;
  let session = remembered;
  let loggedIn = false;
  let closing = false;
  let retryTimer = null;
  let lastHeard = 0;
  let lastError = null;
  let failed = 0; // attempts in a row that did not get as far as logging in
  let looseLogged = false;

  // Report each distinct problem once, not on every retry.
  // `kind` says which problem it is: "refused", "unreachable" or "other".
  const fail = (text, kind) => {
    if (text !== lastError) onError(text, kind);
    lastError = text;
    onAttempt(++failed);
  };

  const remember = (id) => {
    if (id === session) return;
    session = id;
    onSession(id);
  };

  const raw = (obj) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  };

  /** Give up on `socket` for the reason in `text` and schedule a fresh attempt. */
  function lost(socket, text, kind = "other") {
    if (ws !== socket) return;
    ws = null;
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    try { socket.close(); } catch {}
    if (loggedIn) {
      loggedIn = false;
      onDisconnect();
    } else if (text) {
      fail(text, kind);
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
    lastHeard = Date.now();
    let presented = 0; // the session id this connection opened with
    let loginSent = false;
    const socket = new WebSocket(url);
    ws = socket;

    socket.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      lastHeard = Date.now();
      let obj;
      // grandMA2 does not escape quotes in command feedback, so a line with a " in it is not valid JSON.
      try { obj = JSON.parse(e.data); } catch {
        obj = looseHistory(e.data);
        if (!obj) return;
        if (!looseLogged) onLog("grandMA2 的指令回饋含引號，已改用寬鬆方式讀取");
        looseLogged = true;
      }
      if (obj.status === "server ready") {
        presented = session;
        return raw({ session });
      }
      if (obj.session === -2 || "connections_limit_reached" in obj) {
        return lost(socket, "grandMA2 的遠端連線數已滿，稍後自動重試");
      }
      if (obj.session === -1) return lost(socket, REFUSED, "refused");
      if (obj.session === 0) {
        if (presented === 0) return lost(socket, "grandMA2 沒有給連線編號，稍後自動重試");
        // grandMA2 no longer knows the session we came with (it was restarted): ask for a new one.
        presented = 0;
        loginSent = false;
        remember(0);
        if (loggedIn) {
          loggedIn = false;
          onDisconnect();
        }
        return raw({ session: 0 });
      }
      if (obj.session > 0) remember(obj.session);
      // Log in on a new session and on one picked up again alike; grandMA2 accepts both.
      if (obj.session > 0 && !loggedIn && !loginSent) {
        loginSent = true;
        return raw({
          requestType: "login",
          username,
          password: createHash("md5").update(password).digest("hex"),
          session,
          maxRequests: 10,
        });
      }
      if (obj.responseType === "login") {
        if (!obj.result) return lost(socket, REFUSED, "refused");
        loggedIn = true;
        lastError = null;
        failed = 0;
        return onConnect();
      }
      if (obj.responseType === "playbacks") onPlaybacks(obj);
      if (obj.responseType === "commandHistory") onHistory(obj);
    };

    const gone = () => lost(socket, `連不上 grandMA2（${host}），稍後自動重試`, "unreachable");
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
      if (loggedIn) {
        raw({ requestType: "close", session, maxRequests: 0 });
        remember(0);
      }
      loggedIn = false;
      const socket = ws;
      ws = null; // so the close below is not reported as a lost connection
      socket?.close();
    },
  };
}
