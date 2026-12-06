// The core: ties the APC to grandMA2. Knows nothing about windows or files;
// whoever starts it passes the settings in and listens for status changes.
import { createApc } from "./apc.js";
import { createMa } from "./ma.js";
import {
  COLUMNS, EXEC_ROWS, NOTE_TRACK, NOTE_SIDE, NOTE_SHIFT,
  padCell, padNote, buttonExecIndex, faderExecIndex, otherSegment,
} from "./layout.js";
import { OFF, hexToRgb, scale, appearanceRgb } from "./color.js";
import { createPickup, retarget, move } from "./pickup.js";
import { WAVE_MS, chaseRgb, waveRgb } from "./anim.js";

const POLL_MS = 100;
const FRAME_MS = 66; // animation frame time
const KEY_DIM = 0.12; // unselected function-row keys; low so the selected page stands out
const OWN_MOVE_MS = 500; // how long a value change in grandMA2 is taken to be our own
const MASTER = 8; // index of the ninth fader
const PAGE_KEYWORD = { button: "ButtonPage", fader: "FaderPage" };
// Both kinds of page key share one colour, picked because Executor appearances rarely use it.
const PAGE_RGB = [140, 0, 255];
const KEY_RGB = { buttonPage: PAGE_RGB, faderPage: PAGE_RGB, segment: [255, 255, 255] };

/**
 * login: { host, username, password }. config: { pageBinding, dimLevel, functionRow, sideKeys }.
 * onStatus is called with { ma: "connecting" | "connected" | "error", maMessage, apc } on every change.
 */
export function createCore({ login, config, onStatus }) {
  const pages = { button: 0, fader: 0 }; // APC 頁碼, zero-based
  let segment = "left";
  let shift = false;
  let waitingSince = Date.now(); // when grandMA2 was last lost
  let waveStart = -Infinity; // when grandMA2 last connected
  let quitting = false;
  let masterSent = null; // last Grand Master level sent; grandMA2 does not report it back
  const buttons = new Map(); // exec index -> { stored, running, rgb }
  const faders = new Map(); // exec index -> { stored, running, value }
  const held = new Map(); // note -> what to do on release
  const pickups = Array.from({ length: 9 }, () => ({ ...createPickup(), key: null, target: null, sentAt: 0 }));

  const view = () => (shift ? otherSegment(segment) : segment);
  const status = { ma: "connecting", maMessage: null, apc: false };
  const setStatus = (change) => { Object.assign(status, change); onStatus({ ...status }); };

  // ---- grandMA2 -> state ----

  function onPlaybacks(obj) {
    const store = obj.responseSubType === 3 ? buttons : obj.responseSubType === 2 ? faders : null;
    if (!store) return;
    // iPage echoes the page that was asked for (one-based); drop answers for a page we have left.
    if (obj.iPage !== pages[store === buttons ? "button" : "fader"] + 1) return;
    store.clear();
    for (const item of obj.itemGroups?.[0]?.items?.flat() ?? []) {
      const fader = item.executorBlocks?.[0]?.fader;
      const entry = {
        name: item.tt?.t ?? "",
        stored: Boolean(item.oI?.t || item.tt?.t),
        running: item.isRun === 1,
        rgb: appearanceRgb(item.bdC ?? "#000000"),
        value: fader && fader.max > fader.min ? (fader.v - fader.min) / (fader.max - fader.min) : 0,
      };
      // An Executor wider than one column is reported once; fill every column it covers.
      for (let k = 0; k < (item.combinedItems || 1); k++) store.set(item.iExec + k, entry);
    }
    syncPickups();
    render();
  }

  /** Re-aim each fader's 追上才接手 state at the Executor it now points to. */
  function syncPickups() {
    for (let col = 0; col < COLUMNS; col++) {
      const p = pickups[col];
      const exec = faderExecIndex(col, view());
      const f = exec === null ? undefined : faders.get(exec);
      const key = f?.stored ? `${pages.fader}:${exec}` : null;
      const ours = Date.now() - p.sentAt < OWN_MOVE_MS;
      // Also re-aim when the level was changed from the grandMA2 side.
      if (key === p.key && (!key || ours || f.value === p.target)) continue;
      p.key = key;
      p.target = key ? f.value : null;
      if (key) retarget(p, f.value);
      else p.picked = false;
    }
  }

  // ---- state -> LEDs ----

  function isActive(fn) {
    if (fn.type === "buttonPage") return pages.button === fn.page - 1;
    if (fn.type === "faderPage") return pages.fader === fn.page - 1;
    if (fn.type === "segment") return view() === fn.segment;
    return false;
  }

  function functionRgb(fn, note) {
    if (!fn || (fn.type === "command" && !fn.command)) return OFF;
    const rgb = fn.type === "command" ? hexToRgb(fn.color) : KEY_RGB[fn.type];
    return isActive(fn) || held.has(note) ? rgb : scale(rgb, KEY_DIM);
  }

  function execRgb(row, col) {
    const exec = buttonExecIndex(row, col, view());
    const e = exec === null ? undefined : buttons.get(exec);
    if (!e?.stored) return OFF;
    return e.running ? e.rgb : scale(e.rgb, config.dimLevel);
  }

  function render() {
    const now = Date.now();
    const waving = now - waveStart < WAVE_MS;
    const dark = !ma.connected; // only the running bar on the top row shows
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < COLUMNS; col++) {
        const note = padNote(row, col);
        let rgb = OFF;
        if (dark) {
          if (row === 0) rgb = chaseRgb(now - waitingSince, col);
        } else if (waving) {
          rgb = waveRgb(now - waveStart, col);
        } else {
          rgb = row < EXEC_ROWS
            ? execRgb(row, col)
            : functionRgb(config.functionRow[(row - EXEC_ROWS) * COLUMNS + col], note);
        }
        apc.setPad(note, rgb);
      }
    }
    for (let col = 0; col < COLUMNS; col++) {
      const exec = faderExecIndex(col, view());
      const f = exec === null ? undefined : faders.get(exec);
      let mode = 0;
      if (!dark && f?.stored) mode = pickups[col].picked ? (f.running ? 1 : 0) : 2;
      apc.setKey(NOTE_TRACK + col, mode);
    }
    for (let i = 0; i < 8; i++) {
      const fn = config.sideKeys[i];
      const note = NOTE_SIDE + i;
      apc.setKey(note, !dark && fn && (isActive(fn) || held.has(note)) ? 1 : 0);
    }
    apc.flush();
  }

  // ---- APC -> grandMA2 ----

  function requestPlaybacks() {
    const common = { requestType: "playbacks", buttonsViewMode: 0, maxRequests: 1 };
    ma.request({ ...common, startIndex: [100], itemsCount: [90], pageIndex: pages.button, itemsType: [3], view: 3, execButtonViewMode: 2 });
    ma.request({ ...common, startIndex: [0], itemsCount: [15], pageIndex: pages.fader, itemsType: [2], view: 2, execButtonViewMode: 1 });
  }

  function setPage(kind, index) {
    if (pages[kind] === index) return;
    pages[kind] = index;
    (kind === "button" ? buttons : faders).clear();
    syncPickups();
    if (config.pageBinding) ma.command(`${PAGE_KEYWORD[kind]} ${index + 1}`);
    requestPlaybacks();
  }

  /** Press an Executor's first button; the release goes to the same Executor even if the view changes meanwhile. */
  function pressExec(note, execIndex, pageIndex) {
    if (execIndex === null) return;
    const input = (pressed) => ma.request({
      requestType: "playbacks_userInput", cmdline: "", execIndex, pageIndex,
      buttonId: 0, pressed, released: !pressed, type: 0, maxRequests: 0,
    });
    input(true);
    held.set(note, () => input(false));
  }

  function pressFunction(note, fn) {
    if (!fn) return;
    held.set(note, null);
    if (fn.type === "buttonPage") setPage("button", fn.page - 1);
    else if (fn.type === "faderPage") setPage("fader", fn.page - 1);
    else if (fn.type === "segment") { segment = fn.segment; syncPickups(); }
    else if (fn.type === "command" && fn.command) ma.command(fn.command);
  }

  function onNote(note, down) {
    if (note === NOTE_SHIFT) {
      shift = down;
      syncPickups();
    } else if (!down) {
      held.get(note)?.();
      held.delete(note);
    } else if (note < 64) {
      const { row, col } = padCell(note);
      if (row < EXEC_ROWS) pressExec(note, buttonExecIndex(row, col, view()), pages.button);
      else pressFunction(note, config.functionRow[(row - EXEC_ROWS) * COLUMNS + col]);
    } else if (note >= NOTE_TRACK && note < NOTE_TRACK + COLUMNS) {
      pressExec(note, faderExecIndex(note - NOTE_TRACK, view()), pages.fader);
    } else if (note >= NOTE_SIDE && note < NOTE_SIDE + 8) {
      pressFunction(note, config.sideKeys[note - NOTE_SIDE]);
    }
    render();
  }

  function onFader(index, position, initial) {
    const p = pickups[index];
    if (initial) {
      // Position reported when the APC connects: note it, send nothing.
      p.physical = position;
      if (index === MASTER) retarget(p, masterSent ?? 1);
      else p.key = undefined; // forces syncPickups to re-aim
      syncPickups();
      return render();
    }
    if (index === MASTER) {
      // Until the first move is sent the Grand Master is assumed to be at full.
      if (!ma.connected) { p.physical = position; return; }
      if (move(p, position, masterSent ?? 1)) {
        masterSent = position;
        ma.command(`SpecialMaster 2.1 At ${Math.round(position * 100)}`);
      }
      return;
    }
    const exec = faderExecIndex(index, view());
    const f = exec === null ? undefined : faders.get(exec);
    if (!f?.stored || !ma.connected) { p.physical = position; return; }
    if (move(p, position, f.value)) {
      p.sentAt = Date.now();
      ma.request({
        requestType: "playbacks_userInput", execIndex: exec, pageIndex: pages.fader,
        faderValue: position, type: 1, maxRequests: 0,
      });
    }
    render();
  }

  // ---- wiring ----

  let ma;
  function connectMa(login) {
    ma?.close();
    buttons.clear();
    faders.clear();
    waitingSince = Date.now();
    setStatus({ ma: "connecting", maMessage: null });
    ma = createMa({
      host: login.host || "127.0.0.1",
      username: login.username,
      password: login.password,
      onConnect: () => { setStatus({ ma: "connected", maMessage: null }); waveStart = Date.now(); requestPlaybacks(); },
      onDisconnect: () => { setStatus({ ma: "connecting", maMessage: null }); waitingSince = Date.now(); },
      onPlaybacks,
      onError: (text) => setStatus({ ma: "error", maMessage: text }),
    });
  }
  connectMa(login);

  const apc = createApc({
    onNote,
    onFader,
    // setImmediate: the first connect happens inside createApc, before `apc` exists.
    onConnect: () => { setStatus({ apc: true }); setImmediate(render); },
    onDisconnect: () => quitting || setStatus({ apc: false }),
  });

  const pollTimer = setInterval(requestPlaybacks, POLL_MS);
  let animating = true;
  const frameTimer = setInterval(() => {
    // One extra frame after an animation ends puts the normal display back.
    const now = !ma.connected || Date.now() - waveStart < WAVE_MS;
    if (now || animating) render();
    animating = now;
  }, FRAME_MS);

  return {
    get status() { return { ...status }; },

    /** What the APC shows and controls right now, for drawing a live picture of it. */
    snapshot() {
      const seg = view();
      const describe = (exec, e) => ({
        number: exec + 1,
        name: e?.name ?? "",
        rgb: e?.stored ? e.rgb : null,
        running: Boolean(e?.running),
      });
      const pads = [];
      for (let row = 0; row < EXEC_ROWS; row++) {
        for (let col = 0; col < COLUMNS; col++) {
          const exec = buttonExecIndex(row, col, seg);
          pads.push(exec === null ? null : describe(exec, buttons.get(exec)));
        }
      }
      const strips = [];
      for (let col = 0; col < COLUMNS; col++) {
        const exec = faderExecIndex(col, seg);
        const f = exec === null ? undefined : faders.get(exec);
        strips.push(exec === null ? null : {
          ...describe(exec, f),
          value: f?.value ?? 0,
          waiting: Boolean(f?.stored) && !pickups[col].picked,
        });
      }
      return {
        buttonPage: pages.button + 1,
        faderPage: pages.fader + 1,
        segment: seg,
        pads,
        strips,
        master: { value: masterSent, waiting: !pickups[MASTER].picked },
      };
    },

    /** Replace the 配置 and 頁碼綁定 in use; takes effect at once. */
    setConfig(next) {
      config = next;
      render();
    },

    /** Log in to grandMA2 again with a different account or address. */
    setLogin(next) {
      connectMa(next);
    },

    /** Turn every light off and let go of both devices. Allow ~200 ms before exiting. */
    close() {
      quitting = true;
      clearInterval(pollTimer);
      clearInterval(frameTimer);
      for (let note = 0; note < 64; note++) apc.setPad(note, OFF);
      apc.flush();
      for (let i = 0; i < 8; i++) {
        apc.setKey(NOTE_TRACK + i, 0);
        apc.setKey(NOTE_SIDE + i, 0);
      }
      apc.close();
      ma.close();
    },
  };
}
