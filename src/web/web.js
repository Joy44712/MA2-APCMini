// 自訂網頁: the design hand-off's script (customize.html) with its sample data replaced
// by the app. The markup it fills is index.html. Settings live in the app: every change
// is sent as an action (/api/act) and the app answers with the settings as they now are.
const XC = [["#FF3B30", "紅"], ["#FF9500", "橙"], ["#FFD60A", "黃"], ["#34C759", "綠"], ["#32D2F5", "青"], ["#2F6BFF", "藍"], ["#BF5AF2", "紫"], ["#F2F2EE", "白"]];
// Ready-made 自訂指令鍵: [name on the Pad, grandMA2 command]. Picking one fills both fields.
// Whole command lines only: grandMA2 runs each one at once, so a lone "At" or "Please" key cannot exist.
const PRESETS = [["Go+", "Go"], ["Go-", "GoBack"], ["Clear", "Clear"], ["Oops", "Oops"], ["Full", "At 100"]];
const KEY_HEX = { buttonPage: "#8C00FF", faderPage: "#8C00FF", segment: "#F2F2EE" };
const AREA = { fn: "functionRow", side: "sideKeys" };
const PAGE_MAX = 10000;
const NAME_MAX = 40;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (id) => document.getElementById(id);
/** Fill an element, unless it already shows exactly this: a redraw would swallow a click in progress. */
const shown = new Map();
const put = (id, html) => { if (shown.get(id) !== html) { shown.set(id, html); $(id).innerHTML = html; } };

let state = null; // settings: { activeProfile, profileNames, profile, pageBinding, status }
let live = null; // what the APC shows right now
let offline = false; // the app stopped answering
let sel = null; // { zone: "fn" | "side", i }
let saveState = "saved";
let play = false; // 滑鼠操作: the picture works the APC. Never remembered, so every visit starts with it off.

// ---- talking to the app ----

/** Changes typed or dragged but not sent yet, by kind ("key", "dim"). They are shown at once. */
const pending = new Map();
let flushTimer = null;
let sending = Promise.resolve();

function apply(a) {
  if (a.name !== state.activeProfile) return;
  if (a.action === "setKey") state.profile[a.area][a.index] = a.key;
  else state.profile.dimLevel = a.level;
}
function setState(next) {
  const switched = state && next.activeProfile !== state.activeProfile;
  state = next;
  pending.forEach(apply);
  if (switched) { sel = null; document.body.classList.remove("sheet-open"); }
  return switched;
}
async function post(action) {
  const res = await fetch("/api/act", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  setState(body.state);
  return body.result;
}
/** Send what is pending, in order, after anything already on its way. */
function flush() {
  clearTimeout(flushTimer);
  const todo = [...pending.values()];
  pending.clear();
  sending = sending.then(async () => {
    for (const action of todo) {
      try { await post(action); } catch (e) { toast(e.message); setState((await (await fetch("/api/state")).json()).state); }
    }
    if (todo.length && !pending.size) { setSaved("saved"); renderLive(); }
  });
  return sending;
}
/** Show a change now and send it shortly (at once when `now`), so typing is not one request per letter. */
function change(kind, action, now) {
  pending.set(kind, action);
  apply(action);
  setSaved("saving");
  clearTimeout(flushTimer);
  if (now) flush(); else flushTimer = setTimeout(flush, 400);
}
/** Carry out a 配置 action. Returns { result } or { error }. */
async function run(action) {
  await flush();
  try { const result = await post(action); renderAll(); return { result }; } catch (e) { return { error: e.message }; }
}

// ---- drawing ----

const key = () => state.profile[AREA[sel.zone]][sel.i];
const hex = (rgb) => "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
const darkInk = (h) => parseInt(h.slice(1, 3), 16) * 0.3 + parseInt(h.slice(3, 5), 16) * 0.59 + parseInt(h.slice(5, 7), 16) * 0.11 > 140;
const pct = (v) => Math.round(v * 100);

function describe(a) {
  if (!a) return null;
  if (a.type === "buttonPage" || a.type === "faderPage") { const button = a.type === "buttonPage"; return { top: button ? "按鍵頁" : "推桿頁", val: String(a.page), color: KEY_HEX[a.type], lit: live[button ? "buttonPage" : "faderPage"] === a.page }; }
  if (a.type === "segment") return { top: "欄段", val: a.segment === "left" ? "左段" : "右段", color: KEY_HEX.segment, lit: live.segment === a.segment };
  if (a.type === "hardkey") return { top: "實體鍵", val: (state.hardkeys.find((k) => k[0] === a.key) ?? [0, a.key])[1], color: a.color, lit: false };
  const nm = a.name || (a.command || "").slice(0, 10) || "未命名";
  return { top: "指令", val: nm, color: a.color, lit: false };
}
const dimHex = () => Math.round(state.profile.dimLevel * 255).toString(16).padStart(2, "0");
function padStyle(color, lit) {
  return lit ? `background:${color};color:${darkInk(color) ? "#121110" : "#fff"}` : `background:${color}${dimHex()};color:var(--text)`;
}

function renderConn() {
  const c = state.status;
  const ma = { ok: ["is-ok", "grandMA2 已連線"], retry: ["is-busy", c.attempt ? "grandMA2 重試中" : "grandMA2 連線中"], login: ["is-err", "grandMA2 登入失敗"] }[c.ma];
  const ap = { ok: ["is-ok", "APC 已連線"], missing: ["is-off", "APC 未偵測到"], lost: ["is-err", "APC 已中斷"] }[c.apc];
  $("conn-ma").innerHTML = `<span class="dot ${ma[0]}"></span>${ma[1]}`;
  $("conn-apc").innerHTML = `<span class="dot ${ap[0]}"></span>${ap[1]}`;
  const b = [];
  if (offline) b.push(`<div class="banner is-error" role="alert"><span class="banner-icon"><span class="ic-err"></span></span><span style="flex:1">和外掛的連線中斷了，外掛可能已經關閉。重新開啟外掛後會自動恢復。</span></div>`);
  if (c.ma === "retry") b.push(`<div class="banner is-busy" role="status"><span class="banner-icon"><span class="spinner"></span></span><span style="flex:1">${!c.attempt ? "正在連線到 grandMA2。" : c.detail ? `${esc(c.detail)}（第 ${c.attempt} 次）。` : `grandMA2 未連線，正在重新連線（第 ${c.attempt} 次）。`}Pad 燈號暫停更新，設定照樣可以改。</span>${c.attempt ? `<button class="btn btn-sm" id="retry-now">立即重試</button>` : ""}</div>`);
  if (c.ma === "login") b.push(`<div class="banner is-error" role="alert"><span class="banner-icon"><span class="ic-err"></span></span><span style="flex:1">grandMA2 拒絕登入。請到桌面視窗修改帳號或密碼。</span></div>`);
  if (c.apc === "missing") b.push(`<div class="banner is-warn" role="status"><span class="banner-icon"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="4" width="12" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 12v2M11 12v2" stroke="currentColor" stroke-width="1.4"/></svg></span><span style="flex:1">找不到 APC。圖上照常顯示 grandMA2 的狀態，接上 APC 後燈號會同步。</span></div>`);
  if (c.apc === "lost") b.push(`<div class="banner is-error" role="alert"><span class="banner-icon"><span class="ic-err"></span></span><span style="flex:1">APC 已斷線。重新插上 USB 會自動接回。</span></div>`);
  const playing = play ? `<div class="banner is-warn" role="status"><span class="banner-icon"><span class="dot is-busy"></span></span><span style="flex:1">滑鼠操作已開啟：在圖上按鍵、拖推桿會直接操作 grandMA2。要改按鍵用途請先關閉。</span></div>` : "";
  put("banners", b.slice(0, 1).join("") + playing);
  const r = $("retry-now"); if (r) r.onclick = () => post({ action: "retry" });
}
function renderStats() {
  const left = live.segment === "left";
  put("stats", `<div class="stat"><small>按鍵頁</small><b class="num">${live.buttonPage}</b></div><div class="stat"><small>推桿頁</small><b class="num">${live.faderPage}</b></div><div class="stat"><small>欄段 · 第 ${left ? "1–8" : "9–15"} 欄</small><b style="font-size:18px">${left ? "左段" : "右段"}</b></div><div class="stat"><small>頁碼綁定</small><b class="plain">${state.pageBinding ? "開啟" : "關閉"}</b></div>`);
}
function renderExec() {
  const empty = (title) => `<div class="pad exec" title="${title}" style="background:transparent;box-shadow:inset 0 0 0 1px var(--line)"></div>`;
  put("exec", live.pads.map((e, i) => {
    if (!e) return empty("這一欄沒有 Executor");
    const num = `${live.buttonPage}.${e.number}`;
    if (!e.rgb) return empty(`Executor ${num}：沒有內容`);
    const tip = esc(`Executor ${num}${e.name ? `：${e.name}` : ""}（${e.running ? "執行中" : "有存未執行"}）`);
    return `<div class="pad exec" data-x="${i}" data-tip="${tip}" title="${tip}" style="justify-content:flex-end;${padStyle(hex(e.rgb), e.running)}"><span class="nm clamp2">${esc(e.name)}</span></div>`;
  }).join(""));
}
function keyButtons(zone) {
  return state.profile[AREA[zone]].map((a, i) => {
    const d = describe(a), on = sel && sel.zone === zone && sel.i === i;
    const pos = zone === "fn" ? `功能列第 ${7 + Math.floor(i / 8)} 排，第 ${i % 8 + 1} 顆` : `側鍵 ${i + 1}`;
    const label = `${pos}：${d ? d.top + " " + d.val : "未指定"}`;
    if (zone === "fn") {
      if (!d) return `<button class="pad fnp is-unassigned${on ? " is-selected" : ""}" data-z="fn" data-i="${i}" aria-label="${esc(label)}" aria-pressed="${on}">＋</button>`;
      return `<button class="pad fnp${on ? " is-selected" : ""}" data-z="fn" data-i="${i}" aria-label="${esc(label)}" aria-pressed="${on}" title="${esc(label)}" style="${padStyle(d.color, d.lit)}"><span class="tp">${d.top}</span><span class="vl clamp2">${esc(d.val)}</span></button>`;
    }
    const led = d && d.lit ? "is-on" : "";
    return (i === 6 ? '<div class="side-gap" aria-hidden="true"></div>' : "") + `<button class="skey" data-z="side" data-i="${i}" aria-label="${esc(label)}" aria-pressed="${on}" title="${esc(label)}"><span class="led ${led}" ${d ? "" : 'style="border-style:dashed"'}></span><span class="t"><small>${d ? d.top : ""}</small><span ${d ? "" : 'class="muted"'} style="${d ? "" : "color:var(--muted)"}">${d ? esc(d.val) : "未指定"}</span></span></button>`;
  }).join("");
}
/** Redraw the keys, keeping keyboard focus on the one that had it. */
function renderKeys() {
  const f = document.activeElement?.dataset;
  put("fn", keyButtons("fn")); put("side", keyButtons("side"));
  if (f?.z) document.querySelector(`[data-z="${f.z}"][data-i="${f.i}"]`)?.focus({ preventScroll: true });
}
function renderFaders() {
  const span = 134;
  // value: where grandMA2 is (null: not read yet). physical: where the fader is (null: not moved yet).
  const one = (f, label, name, index) => {
    const v = pct(f.value ?? 0), at = f.physical === null ? null : pct(f.physical), wait = f.waiting && f.value !== null;
    const tip = !wait ? `推桿 ${label}：${f.value === null ? "還沒讀到數值" : `${v}%`}` : at === null ? `推桿 ${label}：grandMA2 目前 ${v}%，推到相同位置才接手` : `推桿 ${label}：grandMA2 目前 ${v}%，實體推桿在 ${at}%，推到相同位置才接手`;
    return `<div class="fd${wait ? " wait" : ""}" data-fd="${index}" title="${esc(tip)}"><div class="rail"><i class="bg"></i><i class="ma" style="height:${Math.round(v / 100 * span)}px"></i>${wait ? `<i class="ghost" style="bottom:${Math.round(v / 100 * span) + 2}px"></i>` : ""}${at === null ? "" : `<i class="cap" style="bottom:${Math.round(at / 100 * span)}px"></i>`}</div><span class="v num">${f.value === null ? "—" : `${v}%`}</span><span class="n">${esc(name || "—")}</span></div>`;
  };
  put("faders", `<div class="grid8">${live.strips.map((s, i) => (s ? one(s, `${live.faderPage}.${s.number}`, s.name, i) : '<div class="fd"></div>')).join("")}</div>${one(live.master, "GM", "總亮度", 8)}`);
  put("track", live.strips.map((s, i) => `<div ${s ? `data-t="${i}" ` : ""}class="${s?.waiting ? "blink" : s?.running ? "on" : ""}"></div>`).join(""));
}
const savedHtml = () => (saveState === "saving" ? '<span class="spinner"></span>儲存中' : `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3L9.5 3.8" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>已自動儲存到「${esc(state.activeProfile)}」`);
function renderAssign() {
  const cfg = state.profile;
  if (!sel) {
    const any = cfg.functionRow.some(Boolean) || cfg.sideKeys.some(Boolean);
    put("assign", any ? `<div class="empty"><h2>選一顆鍵來設定</h2><p>點 APC 圖上虛線框裡的功能列或側鍵，這裡會顯示它的用途。</p></div>`
      : `<div class="empty"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><rect x="2" y="2" width="16" height="16" rx="3" fill="none" stroke="#4D463D" stroke-width="1.5"/><rect x="22" y="2" width="16" height="16" rx="3" fill="none" stroke="#4D463D" stroke-width="1.5"/><rect x="2" y="22" width="16" height="16" rx="3" fill="none" stroke="#4D463D" stroke-width="1.5"/><rect x="22" y="22" width="16" height="16" rx="3" fill="rgba(242,169,59,.12)" stroke="#F2A93B" stroke-width="1.5" stroke-dasharray="3 3"/><path d="M30 26.5v7M26.5 30h7" stroke="#F2A93B" stroke-width="1.5"/></svg><h2>還沒有指定任何按鍵</h2><p>點 APC 圖上虛線框裡的任一顆鍵，就能設定它的用途：切換頁碼、切換欄段，或送出一條 grandMA2 指令。</p><div><button class="btn" data-act="import">從檔案匯入配置</button></div></div>`);
    return;
  }
  const a = key(), d = describe(a), isSide = sel.zone === "side";
  const pos = isSide ? `側鍵第 ${sel.i + 1} 顆` : `功能列第 ${7 + Math.floor(sel.i / 8)} 排，第 ${sel.i % 8 + 1} 顆`;
  const type = !a ? "none" : a.type === "segment" ? "segment" : a.type === "command" ? "cmd" : a.type === "hardkey" ? "hard" : "page";
  const types = [["page", "頁碼鍵"], ["segment", "欄段鍵"], ["hard", "控台實體鍵"], ["cmd", "自訂指令鍵"], ["none", "不使用"]];
  const desc = { page: "按下後切到指定的頁；目前所在的頁會亮。", segment: "切換 APC 顯示 grandMA2 的第 1–8 欄或第 9–15 欄。", cmd: "按下這顆時，送出下面這一條 grandMA2 指令。", hard: "等於按下 grandMA2 控台上的這顆鍵，可以和控台的其他鍵接著按。", none: "這顆鍵按了不會有反應。" }[type];
  const pv = d ? (isSide ? `background:var(--panel);color:var(--text)` : padStyle(d.color, d.lit)) : "background:transparent;border:1px dashed var(--line-strong);color:var(--muted)";
  let fields = "";
  if (type === "page") fields = `<div class="field"><span class="label" id="pg-t-l">哪一種頁</span><div class="seg" role="group" aria-labelledby="pg-t-l"><button data-f="type" data-v="buttonPage" aria-pressed="${a.type === "buttonPage"}">按鍵頁</button><button data-f="type" data-v="faderPage" aria-pressed="${a.type === "faderPage"}">推桿頁</button></div></div>
    <div class="field"><label class="label" for="pg-n">第幾頁</label><input id="pg-n" class="input num" type="number" inputmode="numeric" min="1" max="${PAGE_MAX}" value="${a.page}" aria-describedby="pg-err" style="width:140px"><div class="error-text" id="pg-err" hidden></div></div>`;
  if (type === "segment") fields = `<div class="field"><span class="label" id="sg-l">切到</span><div class="seg" role="group" aria-labelledby="sg-l"><button data-f="segment" data-v="left" aria-pressed="${a.segment === "left"}">左段（1–8 欄）</button><button data-f="segment" data-v="right" aria-pressed="${a.segment === "right"}">右段（9–15 欄）</button></div></div>`;
  const colors = () => (isSide ? `<p class="hint" style="margin:0">側鍵是單色綠燈，沒有顏色可選。</p>` : `<div class="field"><span class="label" id="col-l">Pad 顏色</span><div class="colors" role="group" aria-labelledby="col-l">${XC.map((c) => `<button data-f="color" data-v="${c[0]}" aria-label="${c[1]}" aria-pressed="${a.color === c[0]}" style="background:${c[0]}"></button>`).join("")}</div><div class="preview-pair"><span><i style="background:${a.color}${dimHex()}"></i>平常</span><span><i style="background:${a.color}"></i>按下時</span></div></div>`);
  if (type === "hard") fields = `<div class="col"><div class="field"><label class="label" for="hk">控台上的哪一顆鍵</label><div class="select-wrap"><select id="hk" class="input select" style="width:100%">${state.hardkeys.map((k) => `<option value="${k[0]}"${k[0] === a.key ? " selected" : ""}>${esc(k[1])}</option>`).join("")}</select><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></div><span class="hint">要先開著 loopMIDI，並把 onPC 的 MIDI In Device 選成它的虛擬埠才會有作用。</span></div></div>
    <div class="col">${colors()}</div>`;
  if (type === "cmd") fields = `<div class="col"><div class="field"><span class="label" id="ps-l">常用指令</span><div role="group" aria-labelledby="ps-l" style="display:flex;flex-wrap:wrap;gap:var(--space-2)">${PRESETS.map((p, i) => `<button class="btn btn-sm${a.name === p[0] && a.command === p[1] ? " is-active" : ""}" data-preset="${i}" aria-pressed="${a.name === p[0] && a.command === p[1]}">${p[0]}</button>`).join("")}</div><span class="hint">點一個就會填好名稱和指令，之後還可以再改。</span></div></div>
    <div class="col"><div class="field"><label class="label" for="c-name">名稱（顯示在 Pad 上）</label><input id="c-name" class="input" maxlength="40" value="${esc(a.name)}" autocomplete="off"></div></div>
    <div class="col"><div class="field"><label class="label" for="c-cmd">grandMA2 指令</label><textarea id="c-cmd" class="textarea code" rows="2" maxlength="500" spellcheck="false" style="max-height:140px">${esc(a.command)}</textarea><span class="hint">照 grandMA2 指令列的寫法輸入。</span></div>
    ${colors()}</div>`;
  put("assign", `<div class="assign"><div class="assign-head"><span class="pv" aria-hidden="true" style="${pv}">${isSide ? `<span class="led ${d && d.lit ? "is-on" : ""}"></span>` : esc(d ? d.val : "＋")}</span><div class="tt"><span class="hint">${pos}</span><b>${esc(d ? d.val : "未指定")}</b></div><button class="btn btn-icon sheet-close" id="sheet-close" aria-label="關閉" style="border-color:transparent;width:44px;height:44px"><svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></button></div>
    <div class="field"><div class="seg" role="group" aria-label="用途">${types.map((t) => `<button data-type="${t[0]}" aria-pressed="${type === t[0]}"${t[0] === "none" ? ' style="grid-column:1/-1"' : ""}>${t[1]}</button>`).join("")}</div><span class="hint">${desc}</span></div>
    <div class="assign-body">${fields}</div>
    <div class="saved ${saveState === "saving" ? "is-saving" : ""}" id="saved">${savedHtml()}</div></div>`);
}
function renderCfg() {
  $("cfg-name").textContent = state.activeProfile; $("cfg-btn").title = state.activeProfile;
  const one = state.profileNames.length <= 1;
  $("mng-delete").disabled = one; $("mng-delete").classList.toggle("is-disabled", one); $("mng-note").hidden = !one;
  const level = pct(state.profile.dimLevel);
  $("dim").value = level; $("dim-val").textContent = level + "%";
}
/** Everything that follows the app by itself. The panel being typed in is left alone. */
function renderLive() {
  if (!state || !live) return;
  renderConn(); renderStats(); renderExec(); renderKeys(); renderFaders(); renderCfg();
  if (!$("assign").contains(document.activeElement)) renderAssign();
}
function renderAll() { if (!state || !live) return; renderLive(); renderAssign(); }

function setSaved(s) { saveState = s; const el = $("saved"); if (!el) return; el.className = "saved" + (s === "saving" ? " is-saving" : ""); el.innerHTML = savedHtml(); }
let toastT; function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
const isPhone = () => matchMedia("(max-width:599px)").matches;

// ---- assigning a key ----

function select(zone, i) { flush(); sel = { zone, i }; renderKeys(); renderAssign(); if (isPhone()) document.body.classList.add("sheet-open"); const h = $("assign").querySelector(".seg button[aria-pressed=true]"); if (!isPhone() && h) h.focus({ preventScroll: true }); }
function deselect() { flush(); const back = sel; sel = null; document.body.classList.remove("sheet-open"); renderKeys(); renderAssign(); if (back) { const b = document.querySelector(`[data-z="${back.zone}"][data-i="${back.i}"]`); if (b) b.focus(); } }
/** Give the selected key the assignment `a`. `typing`: keep the panel as it is and send a little later. */
function setA(a, typing) {
  change("key", { action: "setKey", name: state.activeProfile, area: AREA[sel.zone], index: sel.i, key: a }, !typing);
  renderKeys();
  if (!typing) renderAssign();
}

// Right-click menu on a 功能列 or 側鍵 key: copy, paste, remove.
let menuKey = null, copied; // copied: undefined until something is copied
function keyMenu(action) {
  const { zone, i } = menuKey, area = AREA[zone], now = state.profile[area][i];
  if (action === "copy") { copied = structuredClone(now); toast("已複製這顆按鍵"); return; }
  flush();
  change("key", { action: "setKey", name: state.activeProfile, area, index: i, key: action === "paste" ? structuredClone(copied) : null }, true);
  renderKeys(); renderAssign();
  toast(action === "paste" ? "已貼上" : "已移除這顆的設定");
}
// The same three from the keyboard, on the key that has focus or else the selected one. Typing in a field is left alone.
document.addEventListener("keydown", (e) => {
  const action = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey ? { c: "copy", v: "paste" }[e.key.toLowerCase()] : e.key === "Delete" ? "clear" : null;
  const at = document.activeElement;
  if (!action || !state || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) || document.querySelector("dialog[open]")) return;
  if (action === "copy" && String(getSelection())) return; // copying text off the page
  const target = at.dataset.z ? { zone: at.dataset.z, i: +at.dataset.i } : sel;
  if (!target) return;
  const has = Boolean(state.profile[AREA[target.zone]][target.i]);
  if (action === "paste" ? !copied : !has) return;
  e.preventDefault(); menuKey = target; keyMenu(action);
});
document.addEventListener("contextmenu", (e) => {
  const k = e.target.closest("[data-z]"); if (!k || !state) return;
  e.preventDefault(); closeMenus();
  menuKey = { zone: k.dataset.z, i: +k.dataset.i };
  const m = $("key-menu"), has = Boolean(state.profile[AREA[menuKey.zone]][menuKey.i]);
  m.querySelector("[data-kact=copy]").disabled = !has; m.querySelector("[data-kact=clear]").disabled = !has; m.querySelector("[data-kact=paste]").disabled = !copied;
  m.hidden = false;
  m.style.left = Math.min(e.clientX, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(e.clientY, innerHeight - m.offsetHeight - 8) + "px";
  m.querySelector(".menu-item:not(:disabled)")?.focus();
});

// ---- 滑鼠操作 ----
// While it is on, the picture is the APC: a key is down for as long as the mouse button is,
// and dragging on a fader sets its level. Inputs go out one after another so that a
// release can never overtake its press.

let inputs = Promise.resolve();
const sendInput = (what) => { inputs = inputs.then(() => fetch("/api/input", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) })).catch(() => {}); };
const PLAY_TARGETS = "[data-x],[data-z],[data-t],.fd[data-fd]";
let pressed = null; // { zone, index } of the key the mouse holds
let drag = null; // { index, rect } of the fader being dragged
let slideNext = null, sliding = false; // newest level not sent yet; only the newest matters
async function slideTo(index, value) {
  slideNext = { kind: "slide", index, value };
  if (sliding) return;
  sliding = true;
  while (slideNext) { const what = slideNext; slideNext = null; sendInput(what); await inputs; }
  sliding = false;
}
const dragValue = (e) => Math.max(0, Math.min(1, (drag.rect.bottom - e.clientY) / drag.rect.height));
function setPlay(on) {
  play = on;
  $("play").setAttribute("aria-checked", on);
  document.body.classList.toggle("is-play", on);
  if (on) { if (sel) deselect(); closeMenus(); } else { pressed = drag = null; sendInput({ kind: "release" }); }
  renderConn();
}
$("play").onclick = () => setPlay(!play);
document.addEventListener("pointerdown", (e) => {
  if (!play || e.button !== 0) return;
  const fd = e.target.closest(".fd[data-fd] .rail");
  if (fd) { e.preventDefault(); drag = { index: +fd.parentElement.dataset.fd, rect: fd.getBoundingClientRect() }; slideTo(drag.index, dragValue(e)); return; }
  const k = e.target.closest("[data-x],[data-z],[data-t]"); if (!k) return;
  e.preventDefault();
  const d = k.dataset;
  pressed = d.x ? { zone: "exec", index: +d.x } : d.t ? { zone: "track", index: +d.t } : { zone: d.z, index: +d.i };
  sendInput({ kind: "press", ...pressed, down: true });
});
addEventListener("pointermove", (e) => { if (drag) slideTo(drag.index, dragValue(e)); });
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => {
  drag = null;
  if (pressed) sendInput({ kind: "press", ...pressed, down: false });
  pressed = null;
});
document.addEventListener("contextmenu", (e) => { if (play && e.target.closest(PLAY_TARGETS)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

document.addEventListener("click", (e) => {
  if (play && e.target.closest(PLAY_TARGETS)) return; // handled as a press above
  const ka = e.target.closest("[data-kact]"); if (ka) { closeMenus(); keyMenu(ka.dataset.kact); return; }
  const k = e.target.closest("[data-z]"); if (k) { const z = k.dataset.z, i = +k.dataset.i; (sel && sel.zone === z && sel.i === i) ? deselect() : select(z, i); return; }
  const ex = e.target.closest(".exec[data-tip]"); if (ex && isPhone()) { toast(ex.dataset.tip); return; }
  const ty = e.target.closest("[data-type]"); if (ty && sel) {
    const t = ty.dataset.type; if (ty.getAttribute("aria-pressed") === "true") return;
    setA(t === "page" ? { type: "buttonPage", page: 1 } : t === "segment" ? { type: "segment", segment: "left" } : t === "cmd" ? { type: "command", name: "", command: "", color: "#34C759" } : t === "hard" ? { type: "hardkey", key: state.hardkeys[0][0], color: "#34C759" } : null);
    const n = $("c-name"); if (n) n.focus(); return;
  }
  const ps = e.target.closest("[data-preset]"); if (ps && sel) { const [name, command] = PRESETS[ps.dataset.preset]; setA({ ...key(), name, command }); $("assign").querySelector(`[data-preset="${ps.dataset.preset}"]`)?.focus(); return; }
  const f = e.target.closest("[data-f]"); if (f && sel) { setA({ ...key(), [f.dataset.f]: f.dataset.v }); const again = $("assign").querySelector(`[data-f="${f.dataset.f}"][data-v="${f.dataset.v}"]`); if (again) again.focus(); return; }
  const act = e.target.closest("[data-act]"); if (act) { closeMenus(); doAct(act.dataset.act); return; }
  if (e.target.closest("[data-close]")) { e.target.closest("dialog").close(); return; }
  if (e.target.id === "sheet-close" || e.target.closest("#sheet-close") || e.target.id === "scrim-sheet") { deselect(); return; }
  if (!e.target.closest(".pop")) closeMenus();
});
document.addEventListener("change", (e) => { if (sel && e.target.id === "hk") { setA({ ...key(), key: e.target.value }); $("hk")?.focus(); } });
document.addEventListener("input", (e) => {
  if (!sel) return; const a = { ...key() };
  if (e.target.id === "c-name") { a.name = e.target.value; setA(a, true); const b = $("assign").querySelector(".tt b"); if (b) b.textContent = describe(a).val; const pv = $("assign").querySelector(".pv"); if (pv && sel.zone === "fn") pv.textContent = describe(a).val; }
  if (e.target.id === "c-cmd") { a.command = e.target.value; e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight + 2, 140) + "px"; setA(a, true); }
  if (e.target.id === "pg-n") { const v = e.target.value, n = Number(v), ok = v !== "" && Number.isInteger(n) && n >= 1 && n <= PAGE_MAX, err = $("pg-err"); e.target.classList.toggle("is-error", !ok); e.target.setAttribute("aria-invalid", !ok); err.hidden = ok; err.textContent = ok ? "" : `請輸入 1 到 ${PAGE_MAX} 的整數。`; if (ok) { a.page = n; setA(a, true); const b = $("assign").querySelector(".tt b"); if (b) b.textContent = String(n); } }
});
// Leaving a field: send at once, and redraw the panel now that nothing is being typed.
$("assign").addEventListener("focusout", () => setTimeout(() => { if (!$("assign").contains(document.activeElement)) { flush(); renderAssign(); } }));
$("dim").addEventListener("input", (e) => { change("dim", { action: "setDimLevel", name: state.activeProfile, level: e.target.value / 100 }); $("dim-val").textContent = e.target.value + "%"; renderExec(); renderKeys(); if (sel && !$("assign").contains(document.activeElement)) renderAssign(); });

// ---- menus ----

function closeMenus() { $("key-menu").hidden = true; for (const [b, m] of [["cfg-btn", "cfg-menu"], ["mng-btn", "mng-menu"]]) { $(m).hidden = true; $(b).setAttribute("aria-expanded", "false"); } }
let active = -1, filtered = [];
function renderCfgList() {
  const q = $("cfg-search").value.trim().toLowerCase(), names = state.profileNames, now = state.activeProfile;
  filtered = names.filter((n) => n.toLowerCase().includes(q));
  $("cfg-search-wrap").hidden = names.length <= 8;
  $("cfg-list").innerHTML = filtered.length ? filtered.map((n, i) => `<button class="menu-item${i === active ? " is-active" : ""}" role="option" aria-selected="${n === now}" data-cfg="${esc(n)}" title="${esc(n)}" style="min-height:36px;font-size:13px;${n === now ? "color:var(--accent)" : ""}"><span style="width:14px;flex-shrink:0">${n === now ? "✓" : ""}</span><span class="clamp1" style="flex:1">${esc(n)}</span></button>`).join("") : `<div style="padding:10px 12px;font-size:13px;color:var(--muted)">沒有符合「${esc(q)}」的配置</div>`;
  $("cfg-count").textContent = `共 ${names.length} 份配置`;
}
function openCfg() { closeMenus(); $("cfg-menu").hidden = false; $("cfg-btn").setAttribute("aria-expanded", "true"); $("cfg-search").value = ""; active = state.profileNames.indexOf(state.activeProfile); renderCfgList(); (state.profileNames.length > 8 ? $("cfg-search") : $("cfg-list").querySelector("[aria-selected=true]"))?.focus(); const a = $("cfg-list").querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" }); }
/** Run a 配置 action and say `done(result)` in a toast; a refusal is shown instead. */
async function manage(action, done) { const r = await run(action); toast(r.error ?? done(r.result)); return !r.error; }
function pickCfg(name) { closeMenus(); $("cfg-btn").focus(); manage({ action: "select", name }, () => `已切換到「${name}」`); }
$("cfg-btn").onclick = () => ($("cfg-menu").hidden ? openCfg() : closeMenus());
$("cfg-search").oninput = () => { active = 0; renderCfgList(); };
$("cfg-list").onclick = (e) => { const o = e.target.closest("[data-cfg]"); if (o) pickCfg(o.dataset.cfg); };
$("cfg-menu").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, Math.min(filtered.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))); renderCfgList(); const a = $("cfg-list").querySelector(".is-active"); if (a) { a.scrollIntoView({ block: "nearest" }); if (document.activeElement !== $("cfg-search")) a.focus(); } }
  if (e.key === "Enter" && filtered[active]) { e.preventDefault(); pickCfg(filtered[active]); }
});
$("mng-btn").onclick = () => { const open = $("mng-menu").hidden; closeMenus(); if (open) { $("mng-menu").hidden = false; $("mng-btn").setAttribute("aria-expanded", "true"); $("mng-menu").querySelector(".menu-item:not(:disabled)").focus(); } };
$("mng-menu").addEventListener("keydown", (e) => { if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; e.preventDefault(); const it = [...$("mng-menu").querySelectorAll(".menu-item:not(:disabled)")].filter((x) => x.offsetParent); const i = it.indexOf(document.activeElement); it[(i + (e.key === "ArrowDown" ? 1 : -1) + it.length) % it.length].focus(); });
document.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (!$("key-menu").hidden) { closeMenus(); return; } if (!$("cfg-menu").hidden || !$("mng-menu").hidden) { const b = !$("cfg-menu").hidden ? "cfg-btn" : "mng-btn"; closeMenus(); $(b).focus(); } else if (sel && !document.querySelector("dialog[open]")) deselect(); });

// ---- 配置 actions ----

let nameMode = "rename";
const uniq = (n, skip) => !state.profileNames.some((c) => c !== skip && c === n.trim());
function askName(mode) { nameMode = mode; $("dlg-name-t").textContent = mode === "new" ? "新增配置" : "重新命名配置"; $("name-ok").textContent = mode === "new" ? "建立配置" : "儲存名稱"; const i = $("name-in"); i.value = mode === "new" ? `新配置 ${state.profileNames.length + 1}` : state.activeProfile; checkName(); $("dlg-name").showModal(); i.select(); }
function checkName() { const v = $("name-in").value, skip = nameMode === "rename" ? state.activeProfile : null, err = $("name-err"); let m = ""; if (!v.trim()) m = "請輸入名稱。"; else if (!uniq(v, skip)) m = `已經有一份叫「${v.trim()}」的配置，請換個名稱。`; err.hidden = !m; err.innerHTML = m ? `<span class="ic-err" style="width:12px;height:12px;margin-top:3px"></span>${esc(m)}` : ""; $("name-in").classList.toggle("is-error", !!m); $("name-in").setAttribute("aria-invalid", !!m); $("name-ok").disabled = !!m; return !m; }
$("name-in").oninput = checkName;
$("form-name").onsubmit = async (e) => {
  e.preventDefault(); if (!checkName()) return; const v = $("name-in").value.trim();
  const ok = nameMode === "new" ? await manage({ action: "create", name: v }, () => `已建立「${v}」`) : await manage({ action: "rename", from: state.activeProfile, name: v }, () => "名稱已更新");
  if (ok) $("dlg-name").close();
};
function doAct(a) {
  if (a === "new") askName("new");
  if (a === "rename") askName("rename");
  if (a === "copy") { const tail = " 的副本", stem = state.activeProfile.slice(0, NAME_MAX - tail.length - 3) + tail; let n = stem, k = 2; while (!uniq(n)) n = `${stem} ${k++}`; manage({ action: "copy", from: state.activeProfile, name: n }, () => `已複製成「${n}」`); }
  if (a === "delete" && state.profileNames.length > 1) { $("del-t").textContent = `刪除「${state.activeProfile}」？`; $("dlg-del").showModal(); }
  if (a === "export") flush().then(() => { location.href = `/api/export?name=${encodeURIComponent(state.activeProfile)}`; });
  if (a === "import") { const d = document.querySelector("dialog[open]"); if (d) d.close(); $("import-file").value = ""; $("import-file").click(); }
}
$("del-ok").onclick = async () => { const n = state.activeProfile; $("dlg-del").close(); manage({ action: "delete", name: n }, () => `已刪除「${n}」，備份在 deleted 資料夾，可用匯入救回`); };
$("import-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const r = await run({ action: "import", text: await f.text() });
  if (!r.error) return toast(`已匯入「${r.result}」`);
  $("imp-t").textContent = `無法匯入「${f.name}」`; $("imp-why").textContent = r.error; $("dlg-imp").showModal();
};

// ---- phone tabs ----

document.body.dataset.tab = "pads";
for (const [id, t] of [["tab-pads", "pads"], ["tab-faders", "faders"]]) $(id).onclick = () => { document.body.dataset.tab = t; $("tab-pads").setAttribute("aria-pressed", t === "pads"); $("tab-faders").setAttribute("aria-pressed", t === "faders"); $("tab-pads").setAttribute("aria-selected", t === "pads"); $("tab-faders").setAttribute("aria-selected", t === "faders"); };

// ---- live updates ----

const events = new EventSource("/api/events");
events.addEventListener("state", (e) => { const first = !state, switched = setState(JSON.parse(e.data)); if (first || switched) renderAll(); else renderLive(); });
events.addEventListener("live", (e) => { const first = !live; live = JSON.parse(e.data); if (first) renderAll(); else renderLive(); });
events.onerror = () => { offline = true; if (state) renderConn(); };
events.onopen = () => { offline = false; if (state) renderConn(); };
