// Read-only probe: logs in to the grandMA2 Web Remote and dumps response shapes.
// Usage: node scripts/probe.mjs [buttonPage] [faderPage]   (1-based, default 1 1)
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const login = JSON.parse(readFileSync(new URL("../login.json", import.meta.url)));
const buttonPage = Number(process.argv[2] ?? 1) - 1;
const faderPage = Number(process.argv[3] ?? 1) - 1;
const ws = new WebSocket(`ws://${login.host ?? "127.0.0.1"}:80/`);
let session = 0;
const seen = {};

const send = (o) => ws.send(JSON.stringify({ ...o, session }));

ws.onmessage = (e) => {
  const obj = JSON.parse(e.data);
  if (obj.status === "server ready") return ws.send('{"session":0}');
  if (obj.forceLogin) {
    session = obj.session;
    return send({
      requestType: "login",
      username: login.username,
      password: createHash("md5").update(login.password).digest("hex"),
      maxRequests: 10,
    });
  }
  if (obj.session > 0) session = obj.session;
  const key = `${obj.responseType ?? "?"}:${obj.responseSubType ?? ""}`;
  if (!seen[key]) {
    seen[key] = obj;
    console.log("MSG", key, Object.keys(obj).join(","));
  }
  if (obj.responseType === "login") {
    console.log("LOGIN", obj.result);
    if (!obj.result) process.exit(1);
    send({ requestType: "playbacks", startIndex: [100], itemsCount: [90], pageIndex: buttonPage, itemsType: [3], view: 3, execButtonViewMode: 2, buttonsViewMode: 0, maxRequests: 1 });
    send({ requestType: "playbacks", startIndex: [0], itemsCount: [15], pageIndex: faderPage, itemsType: [2], view: 2, execButtonViewMode: 1, buttonsViewMode: 0, maxRequests: 1 });
    send({ requestType: "getdata", data: "set,clear,solo,high", maxRequests: 1 });
  }
};
ws.onerror = () => { console.log("WS ERROR"); process.exit(1); };

setTimeout(() => {
  if (seen["login:"]) {
    writeFileSync(new URL("../probe-out.json", import.meta.url), JSON.stringify(seen, null, 1));
    console.log("saved probe-out.json");
  }
  // Give the session back; grandMA2 only allows a few remote sessions at once.
  send({ requestType: "close", maxRequests: 0 });
  ws.close();
  setTimeout(() => process.exit(0), 200);
}, 2500);
