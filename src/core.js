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
import { FEEDBACK_COMMANDS, parseFeedback, parseRemotes } from "./feedback.js";
import { REMOTE_NAME, remoteCommands } from "./hardkeys.js";
import { createKeyOut, KEY_CHANNEL } from "./keyout.js";

const POLL_MS = 100;
const FEEDBACK_MS = 1000; // how often the Grand Master level and onPC's pages are read back
const SETTLE_MS = 2000; // after a change of ours, how long a read-back may still show the old value
const FRAME_MS = 66; // animation frame time
const KEY_DIM = 0.12; // unselected function-row keys; low so the selected page stands out
const BREATH_MS = 2400; // one slow rise and fall of a 頁碼鍵 whose page has something running
const OTHER_PAGES_MS = 1000; // how often the pages behind the other 頁碼鍵 are looked at
const OWN_MOVE_MS = 500; // how long a value change in grandMA2 is taken to be our own
const MASTER = 8; // index of the ninth fader
const PAGE_KEYWORD = { button: "ButtonPage", fader: "FaderPage" };
const PAGE_KIND = { buttonPage: "button", faderPage: "fader" }; // 頁碼鍵 type -> which page it sets
// Both kinds of page key share one colour, picked because Executor appearances rarely use it.
const PAGE_RGB = [140, 0, 255];
const REMOTE_LIST_MS = 300; // from asking grandMA2 to list its remotes to fetching what it printed
const KEY_RGB = { buttonPage: PAGE_RGB, faderPage: PAGE_RGB, segment: [255, 255, 255] };

/**
 * login: { host, username, password }. config: { pageBinding, keyPort, dimLevel, functionRow, sideKeys }.
 * keyPort: name of the MIDI port console keys go out on, "" for the first virtual one.
 * session / onSession: the grandMA2 session id to pick up again, and where to keep it (see ma.js).
 * onStatus is called with { ma: "connecting" | "connected" | "error", maMessage, maProblem, attempt, apc }
 * on every change. maProblem is "refused", "unreachable" or "other"; attempt counts failed tries in a row.
 */
export function createCore({ login, config, onStatus, session = 0, onSession = () => {}, onLog = () => {} }) {
  const pages = { button: 0, fader: 0 }; // APC 頁碼, zero-based
  let segment = "left";
  let shift = false;
  let waitingSince = Date.now(); // when grandMA2 was last lost
  let waveStart = -Infinity; // when grandMA2 last connected
  let quitting = false;
  let masterLevel = null; // Grand Master, 0-1: read back from grandMA2, or the last level sent
  let masterSentAt = 0;
  let pageChangedAt = 0; // when the APC last changed page itself
  const buttons = new Map(); // exec index -> { stored, running, rgb }
  const faders = new Map(); // exec index -> { stored, running, value }
  const held = new Map(); // note -> what to do on release
  const byMouse = new Set(); // notes held down from the 自訂網頁 (滑鼠操作), not on the APC
  // Pages other than the one shown, zero-based -> whether an Executor there is running.
  const runningElsewhere = { button: new Map(), fader: new Map() };
  const pickups = Array.from({ length: 9 }, () => ({ ...createPickup(), key: null, target: null, sentAt: 0 }));

  const view = () => (shift ? otherSegment(segment) : segment);
  const status = { ma: "connecting", maMessage: null, maProblem: null, attempt: 0, apc: false };
  const setStatus = (change) => { Object.assign(status, change); onStatus({ ...status }); };

  // ---- grandMA2 -> state ----

  function onPlaybacks(obj) {
    const store = obj.responseSubType === 3 ? buttons : obj.responseSubType === 2 ? faders : null;
    if (!store) return;
    const kind = store === buttons ? "button" : "fader";
    const items = obj.itemGroups?.[0]?.items?.flat() ?? [];
    // iPage echoes the page that was asked for (one-based). An answer for another page is
    // either one asked for by requestOtherPages or one for a page we have left.
    if (obj.iPage !== pages[kind] + 1) {
      const running = items.some((item) => item.isRun === 1);
      const changed = runningElsewhere[kind].get(obj.iPage - 1) !== running;
      runningElsewhere[kind].set(obj.iPage - 1, running);
      if (changed) render();
      return;
    }
    store.clear();
    for (const item of items) {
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

  /** Whether `fn` is a 頁碼鍵 for a page that is not shown and has an Executor running. */
  function runsElsewhere(fn) {
    const kind = PAGE_KIND[fn?.type];
    return Boolean(kind) && !isActive(fn) && runningElsewhere[kind].get(fn.page - 1) === true;
  }

  const pageKeys = () => [...config.functionRow, ...config.sideKeys].filter((fn) => PAGE_KIND[fn?.type]);

  function functionRgb(fn, note, now) {
    if (!fn || (fn.type === "command" && !fn.command)) return OFF;
    const rgb = fn.color ? hexToRgb(fn.color) : KEY_RGB[fn.type];
    if (isActive(fn) || held.has(note)) return rgb;
    // Breathes between the dim level and full, so a still key means nothing is running there.
    if (runsElsewhere(fn)) return scale(rgb, KEY_DIM + (1 - KEY_DIM) * (1 - Math.cos((now % BREATH_MS) / BREATH_MS * 2 * Math.PI)) / 2);
    return scale(rgb, KEY_DIM);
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
            : functionRgb(config.functionRow[(row - EXEC_ROWS) * COLUMNS + col], note, now);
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
      // A side key has one brightness only, so it blinks where a pad would breathe.
      apc.setKey(note, dark || !fn ? 0 : isActive(fn) || held.has(note) ? 1 : runsElsewhere(fn) ? 2 : 0);
    }
    apc.flush();
  }

  // ---- APC -> grandMA2 ----

  function requestPage(kind, pageIndex) {
    const common = { requestType: "playbacks", buttonsViewMode: 0, maxRequests: 1, pageIndex };
    if (kind === "button") ma.request({ ...common, startIndex: [100], itemsCount: [90], itemsType: [3], view: 3, execButtonViewMode: 2 });
    else ma.request({ ...common, startIndex: [0], itemsCount: [15], itemsType: [2], view: 2, execButtonViewMode: 1 });
  }

  function requestPlaybacks() {
    requestPage("button", pages.button);
    requestPage("fader", pages.fader);
  }

  /** Look at every page that has a 頁碼鍵 and is not the one shown, to tell whether something runs there. */
  function requestOtherPages() {
    const asked = new Set();
    for (const fn of pageKeys()) {
      const kind = PAGE_KIND[fn.type];
      const id = `${kind}:${fn.page}`;
      if (asked.has(id) || pages[kind] === fn.page - 1) continue;
      asked.add(id);
      requestPage(kind, fn.page - 1);
    }
  }

  /** `fromMa`: the page was changed on onPC and the APC is following, so nothing is sent back. */
  function setPage(kind, index, fromMa = false) {
    if (pages[kind] === index) return;
    const store = kind === "button" ? buttons : faders;
    // What the page being left looked like stands until it is next looked at.
    if (store.size) runningElsewhere[kind].set(pages[kind], [...store.values()].some((e) => e.running));
    pages[kind] = index;
    store.clear();
    syncPickups();
    if (!fromMa) {
      pageChangedAt = Date.now();
      if (config.pageBinding) ma.command(`${PAGE_KEYWORD[kind]} ${index + 1}`);
    }
    requestPlaybacks();
  }

  function requestFeedback() {
    ma.command(FEEDBACK_COMMANDS.grandMaster);
    if (config.pageBinding) ma.command(FEEDBACK_COMMANDS.pages);
    ma.request({ requestType: "commandHistory", cntCols: 120, cntRows: 60, offCol: 0, offRow: 0, maxRequests: 1 });
  }

  // ---- 控台實體鍵 ----
  // A key set to a console key sends its own note on a virtual MIDI port (keyout.js), and a
  // MIDI remote in grandMA2 maps that note to the console key. This part keeps those
  // remotes in step with the 配置.

  /** [[note, keycode], …] for every key of the 配置 that is a console key. */
  function wantedRemotes() {
    const at = (fn, note) => (fn?.type === "hardkey" ? [[note, fn.key]] : []);
    return [
      ...config.functionRow.flatMap((fn, i) => at(fn, padNote(EXEC_ROWS + Math.floor(i / COLUMNS), i % COLUMNS))),
      ...config.sideKeys.flatMap((fn, i) => at(fn, NOTE_SIDE + i)),
    ];
  }

  let remotesListed = false; // a listing was asked for and its answer is still to come
  let remotesSynced = null; // wantedRemotes() as last written to grandMA2, as text
  function syncRemotes() {
    if (!ma.connected) return;
    remotesListed = true;
    ma.command(FEEDBACK_COMMANDS.midiRemotes);
    setTimeout(() => ma.request({ requestType: "commandHistory", cntCols: 120, cntRows: 120, offCol: 0, offRow: 0, maxRequests: 1 }), REMOTE_LIST_MS);
  }

  /** `existing`: grandMA2's MIDI remotes. Rewrites ours to match the 配置 and leaves the rest untouched. */
  function writeRemotes(existing) {
    const wanted = wantedRemotes();
    const commands = remoteCommands(existing, wanted, KEY_CHANNEL);
    commands.forEach((text) => ma.command(text));
    if (commands.length) onLog("已更新 grandMA2 的 MIDI Remote（控台實體鍵）");
    // Someone else's remote on the same note and channel would fire along with ours.
    const notes = new Set(wanted.map(([note]) => note));
    const clash = existing.filter((r) => r.name !== REMOTE_NAME && r.type !== "None" && (r.channel === KEY_CHANNEL || r.channel === "All") && notes.has(r.note));
    if (clash.length) onLog(`注意：grandMA2 裡第 ${clash.map((r) => r.id).join("、")} 筆 MIDI Remote 也會被控台實體鍵觸發`);
  }

  function onHistory(obj) {
    if (remotesListed) {
      const remotes = parseRemotes(obj.data ?? []);
      if (remotes) {
        remotesListed = false;
        remotesSynced = JSON.stringify(wantedRemotes());
        writeRemotes(remotes);
      }
    }
    const seen = parseFeedback(obj.data ?? []);
    const now = Date.now();
    if (seen.grandMaster !== null && now - masterSentAt > SETTLE_MS && seen.grandMaster !== masterLevel) {
      // Changed on the grandMA2 side: the ninth fader has to catch up again.
      masterLevel = seen.grandMaster;
      retarget(pickups[MASTER], masterLevel);
    }
    if (config.pageBinding && now - pageChangedAt > SETTLE_MS) {
      if (seen.buttonPage !== null) setPage("button", seen.buttonPage - 1, true);
      if (seen.faderPage !== null) setPage("fader", seen.faderPage - 1, true);
    }
    render();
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
    else if (fn.type === "hardkey") {
      keyOut.send(note, true);
      held.set(note, () => keyOut.send(note, false));
    }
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
      if (index === MASTER) retarget(p, masterLevel ?? 1);
      else p.key = undefined; // forces syncPickups to re-aim
      syncPickups();
      return render();
    }
    if (index === MASTER) {
      // Should the level ever not be readable, the Grand Master is assumed to be at full.
      if (!ma.connected) { p.physical = position; return; }
      if (move(p, position, masterLevel ?? 1)) {
        masterLevel = position;
        masterSentAt = Date.now();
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
    runningElsewhere.button.clear();
    runningElsewhere.fader.clear();
    waitingSince = Date.now();
    const trying = { ma: "connecting", maMessage: null, maProblem: null, attempt: 0 };
    setStatus(trying);
    ma = createMa({
      host: login.host || "127.0.0.1",
      username: login.username,
      password: login.password,
      session,
      onSession: (id) => { session = id; onSession(id); },
      onConnect: () => { setStatus({ ...trying, ma: "connected" }); waveStart = Date.now(); requestPlaybacks(); requestFeedback(); syncRemotes(); },
      onDisconnect: () => { setStatus(trying); waitingSince = Date.now(); },
      onPlaybacks,
      onHistory,
      onError: (text, kind) => setStatus({ ma: "error", maMessage: text, maProblem: kind }),
      onAttempt: (attempt) => setStatus({ attempt }),
      onLog,
    });
  }
  connectMa(login);

  const keyOut = createKeyOut({ onLog });
  keyOut.use(config.keyPort ?? "");

  const apc = createApc({
    onNote,
    onFader,
    // setImmediate: the first connect happens inside createApc, before `apc` exists.
    onConnect: () => { setStatus({ apc: true }); setImmediate(render); },
    onDisconnect: () => quitting || setStatus({ apc: false }),
  });

  const pollTimer = setInterval(requestPlaybacks, POLL_MS);
  const feedbackTimer = setInterval(requestFeedback, FEEDBACK_MS);
  const otherPagesTimer = setInterval(requestOtherPages, OTHER_PAGES_MS);
  let animating = true;
  const frameTimer = setInterval(() => {
    // One extra frame after an animation ends puts the normal display back.
    const now = !ma.connected || Date.now() - waveStart < WAVE_MS || config.functionRow.some(runsElsewhere);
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
          physical: pickups[col].physical,
          waiting: Boolean(f?.stored) && !pickups[col].picked,
        });
      }
      return {
        buttonPage: pages.button + 1,
        faderPage: pages.fader + 1,
        segment: seg,
        pads,
        strips,
        master: { value: masterLevel, physical: pickups[MASTER].physical, waiting: !pickups[MASTER].picked },
      };
    },

    /**
     * 滑鼠操作: press (`down`) or release a key as if it were pressed on the APC.
     * `zone` and `index` follow snapshot(): "exec" 0-47 and "fn" 0-15 from the top-left,
     * "track" 0-7 from the left, "side" 0-7 from the top. Anything else is ignored.
     */
    press(zone, index, down) {
      const count = { exec: EXEC_ROWS * COLUMNS, fn: 2 * COLUMNS, track: COLUMNS, side: 8 }[zone];
      if (!count || !Number.isInteger(index) || index < 0 || index >= count) return;
      const note = zone === "exec" ? padNote(Math.floor(index / COLUMNS), index % COLUMNS)
        : zone === "fn" ? padNote(EXEC_ROWS + Math.floor(index / COLUMNS), index % COLUMNS)
        : (zone === "track" ? NOTE_TRACK : NOTE_SIDE) + index;
      if (down) {
        if (held.has(note)) return; // already held on the APC itself
        byMouse.add(note);
      } else if (!byMouse.delete(note)) return;
      onNote(note, down);
    },

    /** Let go of every key the mouse still holds, e.g. when the page is closed mid-press. */
    releaseMouse() {
      for (const note of byMouse) onNote(note, false);
      byMouse.clear();
    },

    /**
     * 滑鼠操作: set fader `index` (0-7, 8 for the Grand Master) to `value` (0-1) at once.
     * The physical fader then has to catch up again, as after any change made in grandMA2.
     */
    slide(index, value) {
      if (!ma.connected || typeof value !== "number" || !(value >= 0 && value <= 1)) return;
      if (index === MASTER) {
        masterLevel = value;
        masterSentAt = Date.now();
        retarget(pickups[MASTER], value);
        ma.command(`SpecialMaster 2.1 At ${Math.round(value * 100)}`);
        return render();
      }
      if (!Number.isInteger(index) || index < 0 || index >= COLUMNS) return;
      const exec = faderExecIndex(index, view());
      if (exec === null || !faders.get(exec)?.stored) return;
      ma.request({
        requestType: "playbacks_userInput", execIndex: exec, pageIndex: pages.fader,
        faderValue: value, type: 1, maxRequests: 0,
      });
    },

    /** MIDI ports a console key could be sent on (see keyout.js). */
    keyPorts: () => keyOut.ports(),

    /** Replace the 配置, 頁碼綁定 and console key port in use; takes effect at once. */
    setConfig(next) {
      config = next;
      keyOut.use(config.keyPort ?? "");
      if (JSON.stringify(wantedRemotes()) !== remotesSynced) syncRemotes();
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
      clearInterval(feedbackTimer);
      clearInterval(otherPagesTimer);
      clearInterval(frameTimer);
      for (let note = 0; note < 64; note++) apc.setPad(note, OFF);
      apc.flush();
      for (let i = 0; i < 8; i++) {
        apc.setKey(NOTE_TRACK + i, 0);
        apc.setKey(NOTE_SIDE + i, 0);
      }
      apc.close();
      keyOut.close();
      ma.close();
    },
  };
}
