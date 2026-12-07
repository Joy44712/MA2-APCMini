// Local web server for the 自訂網頁. Listens on this computer only.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const FONT = "font/woff2";
const CSS = "text/css; charset=utf-8";
// ui/ holds the design tokens and fonts shared with the settings window.
const FILES = {
  "/": ["web/index.html", "text/html; charset=utf-8"],
  "/web.js": ["web/web.js", "text/javascript; charset=utf-8"],
  "/ma2apc.css": ["ui/ma2apc.css", CSS],
  "/icon.svg": ["ui/icon.svg", "image/svg+xml"],
  "/fonts/fonts.css": ["ui/fonts/fonts.css", CSS],
  "/fonts/inter-latin-400-normal.woff2": ["ui/fonts/inter-latin-400-normal.woff2", FONT],
  "/fonts/inter-latin-500-normal.woff2": ["ui/fonts/inter-latin-500-normal.woff2", FONT],
  "/fonts/inter-latin-600-normal.woff2": ["ui/fonts/inter-latin-600-normal.woff2", FONT],
  "/fonts/jetbrains-mono-latin-400-normal.woff2": ["ui/fonts/jetbrains-mono-latin-400-normal.woff2", FONT],
};
const LIVE_MS = 200;
const BODY_MAX = 1_000_000;

/**
 * getState(): settings the page shows. getLive(): what the APC shows right now.
 * act(action): carry out a change, throwing an Error whose message is for the user.
 * exportFile(name): { filename, text }.
 * input(what): 滑鼠操作, a key or fader worked from the page. onLeave(): a page went away.
 */
export function startWeb({ port, getState, getLive, act, exportFile, input, onLeave }) {
  const clients = new Set();
  let lastLive = "";

  const json = (res, code, body) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const event = (res, name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);

  const server = createServer(async (req, res) => {
    const own = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
    // Refuse requests made through another site's name or page: only our own page may talk to us.
    if (!own.includes(req.headers.host)) return json(res, 403, { error: "forbidden" });
    if (req.headers.origin && !own.map((h) => `http://${h}`).includes(req.headers.origin)) {
      return json(res, 403, { error: "forbidden" });
    }
    const url = new URL(req.url, "http://localhost");
    try {
      if (req.method === "GET" && FILES[url.pathname]) {
        const [name, type] = FILES[url.pathname];
        res.writeHead(200, {
          "Content-Type": type,
          "Cache-Control": "no-store",
          // The design's markup carries inline styles; scripts still have to be our own file.
          "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'",
        });
        return res.end(await readFile(path.join(root, name)));
      }
      if (req.method === "GET" && url.pathname === "/api/state") {
        return json(res, 200, { state: getState(), live: getLive() });
      }
      if (req.method === "GET" && url.pathname === "/api/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        clients.add(res);
        req.on("close", () => { clients.delete(res); onLeave(); });
        event(res, "state", getState());
        return event(res, "live", getLive());
      }
      if (req.method === "GET" && url.pathname === "/api/export") {
        const { filename, text } = exportFile(url.searchParams.get("name"));
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        });
        return res.end(text);
      }
      if (req.method === "POST" && url.pathname === "/api/input") {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1000) return json(res, 413, { error: "too large" });
        }
        input(JSON.parse(body));
        return json(res, 200, {});
      }
      if (req.method === "POST" && url.pathname === "/api/act") {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > BODY_MAX) return json(res, 413, { error: "檔案太大" });
        }
        const result = await act(JSON.parse(body));
        return json(res, 200, { state: getState(), result: result ?? null });
      }
      return json(res, 404, { error: "not found" });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  });

  const timer = setInterval(() => {
    if (!clients.size) return;
    const live = getLive();
    const text = JSON.stringify(live);
    if (text === lastLive) return;
    lastLive = text;
    for (const res of clients) event(res, "live", live);
  }, LIVE_MS);

  return new Promise((resolve, reject) => {
    server.once("error", (e) => {
      // The usual port is taken, or Windows has reserved it: take any free one.
      if (e.code !== "EADDRINUSE" && e.code !== "EACCES") return reject(e);
      server.once("error", reject);
      server.listen(0, "127.0.0.1");
    });
    server.once("listening", () => resolve({
      url: `http://127.0.0.1:${server.address().port}/`,
      /** Tell every open page that the settings changed. */
      broadcast() {
        for (const res of clients) event(res, "state", getState());
      },
      close() {
        clearInterval(timer);
        for (const res of clients) res.end();
        server.close();
      },
    }));
    server.listen(port, "127.0.0.1");
  });
}
