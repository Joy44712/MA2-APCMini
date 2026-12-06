// 自訂網頁: draws the APC from the live state and edits the 配置 in use.
const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const MA_TEXT = { connecting: "連線中…", connected: "已連線", error: "連不上" };
const SEGMENT_TEXT = { left: "左段", right: "右段" };
const KEY_DIM = 0.3;
const PAGE_RGB = [140, 0, 255];

let state = null; // settings: { activeProfile, profileNames, profile, pageBinding, status }
let live = null; // what the APC shows right now
let selected = null; // { area: "functionRow" | "sideKeys", index }

// ---- talking to the app ----

function showError(text) {
  $("error").textContent = text ?? "";
  $("error").hidden = !text;
}

async function act(action) {
  const res = await fetch("/api/act", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
  const body = await res.json();
  if (!res.ok) return showError(body.error);
  showError(null);
  state = body.state;
  draw();
}

// ---- drawing ----

const css = (rgb, level = 1) => `rgb(${rgb.map((v) => Math.round(v * level)).join(",")})`;
const readable = (rgb) => (rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 > 140 ? "#111" : "#fff");
const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function paint(node, rgb, level) {
  node.style.background = rgb ? css(rgb, level) : "";
  node.style.color = rgb ? readable(rgb.map((v) => v * level)) : "";
}

/** Short label and whether the key is "on", for a function-row or side key. */
function describeKey(key) {
  if (!key || (key.type === "command" && !key.command)) return { label: "", active: false, rgb: null };
  if (key.type === "buttonPage") return { label: `按鍵頁 ${key.page}`, active: live.buttonPage === key.page, rgb: PAGE_RGB };
  if (key.type === "faderPage") return { label: `推桿頁 ${key.page}`, active: live.faderPage === key.page, rgb: PAGE_RGB };
  if (key.type === "segment") return { label: SEGMENT_TEXT[key.segment], active: live.segment === key.segment, rgb: [255, 255, 255] };
  return { label: key.name || key.command, active: false, rgb: hexToRgb(key.color) };
}

function keyButton(className, area, index) {
  const key = state.profile[area][index];
  const info = describeKey(key);
  const button = el("button", className, info.label || "—");
  button.type = "button";
  button.title = `${area === "sideKeys" ? "側鍵" : "功能列"} ${index + 1}${info.label ? `：${info.label}` : "（不使用）"}`;
  if (area === "sideKeys") button.classList.toggle("lit", info.active);
  else paint(button, info.rgb, info.active ? 1 : KEY_DIM);
  if (selected?.area === area && selected.index === index) button.classList.add("selected");
  button.addEventListener("click", () => { selected = { area, index }; draw(); });
  return button;
}

function drawApc() {
  const pads = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      if (row >= 6) {
        pads.push(keyButton("pad", "functionRow", (row - 6) * 8 + col));
        continue;
      }
      const exec = live.pads[row * 8 + col];
      const pad = el("div", "pad");
      if (exec) {
        pad.append(el("span", "number", exec.number), el("span", "", exec.name));
        pad.title = `Executor ${exec.number}${exec.name ? `：${exec.name}` : ""}`;
        paint(pad, exec.rgb, exec.running ? 1 : state.profile.dimLevel);
      }
      pads.push(pad);
    }
    pads.push(keyButton("side", "sideKeys", row));
  }
  $("pads").replaceChildren(...pads);

  const track = live.strips.map((strip) => {
    const node = el("div", "track");
    if (strip?.rgb && (strip.waiting || strip.running)) node.classList.add(strip.waiting ? "blink" : "lit");
    return node;
  });
  track.push(el("div", "shift", "Shift"));
  $("track").replaceChildren(...track);

  const fader = (title, name, value, waiting) => {
    const node = el("div", waiting ? "fader waiting" : "fader");
    const meter = el("meter");
    meter.value = value ?? 0;
    node.append(el("span", "", title), meter, el("span", "", name), el("span", "", waiting ? "等待追上" : `${Math.round((value ?? 0) * 100)}%`));
    node.title = `${title}${name ? `：${name}` : ""}`;
    return node;
  };
  const faders = live.strips.map((strip) => (strip ? fader(strip.number, strip.name, strip.value, strip.waiting) : el("div", "fader")));
  // The Grand Master level cannot be read back; it is known only after the fader has been moved.
  faders.push(live.master.value === null ? fader("GM", "", null, true) : fader("GM", "", live.master.value, live.master.waiting));
  $("faders").replaceChildren(...faders);
}

function drawHeader() {
  $("button-page").textContent = live.buttonPage;
  $("fader-page").textContent = live.faderPage;
  $("segment").textContent = SEGMENT_TEXT[live.segment];
  $("page-binding").textContent = state.pageBinding ? "開" : "關";
  $("ma-status").textContent = state.status.maMessage ?? MA_TEXT[state.status.ma];
  $("ma-status").className = state.status.ma === "connected" ? "ok" : state.status.ma === "error" ? "bad" : "";
  $("apc-status").textContent = state.status.apc ? "已連線" : "找不到";
  $("apc-status").className = state.status.apc ? "ok" : "bad";
}

function drawProfiles() {
  $("profile").replaceChildren(...state.profileNames.map((name) => new Option(name, name, false, name === state.activeProfile)));
  $("profile-delete").disabled = state.profileNames.length === 1;
  $("profile-delete").title = state.profileNames.length === 1 ? "至少要保留一份配置" : "";
  $("dim").value = state.profile.dimLevel;
  $("dim-value").textContent = `${Math.round(state.profile.dimLevel * 100)}%`;
}

function showFields() {
  const type = $("key-type").value;
  $("field-page").hidden = type !== "buttonPage" && type !== "faderPage";
  $("field-segment").hidden = type !== "segment";
  $("field-name").hidden = $("field-command").hidden = type !== "command";
  // Side keys are single-colour lights.
  $("field-color").hidden = type !== "command" || selected.area === "sideKeys";
}

let editing = null; // the key the form was last filled for, so live updates do not wipe what is being typed
function drawEditor() {
  $("editor-form").hidden = !selected;
  $("editor-empty").hidden = Boolean(selected);
  if (!selected) return;
  $("editor-title").textContent = `${selected.area === "sideKeys" ? "側鍵" : "功能列"} ${selected.index + 1} 的用途`;
  const key = state.profile[selected.area][selected.index];
  const id = `${state.activeProfile}/${selected.area}/${selected.index}/${JSON.stringify(key)}`;
  if (id === editing) return;
  editing = id;
  $("key-type").value = key?.type ?? "";
  $("key-page").value = key?.page ?? 1;
  $("key-segment").value = key?.segment ?? "left";
  $("key-name").value = key?.name ?? "";
  $("key-command").value = key?.command ?? "";
  $("key-color").value = (key?.color ?? "#FFFFFF").toLowerCase();
  showFields();
}

function draw() {
  if (!state || !live) return;
  drawHeader();
  drawApc();
  drawProfiles();
  drawEditor();
}

// ---- editing ----

$("key-type").addEventListener("change", showFields);
$("editor-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const type = $("key-type").value;
  let key = null;
  if (type === "buttonPage" || type === "faderPage") key = { type, page: Number($("key-page").value) };
  else if (type === "segment") key = { type, segment: $("key-segment").value };
  else if (type === "command") key = { type, name: $("key-name").value, command: $("key-command").value, color: $("key-color").value };
  act({ action: "setKey", name: state.activeProfile, ...selected, key });
});

$("profile").addEventListener("change", (e) => act({ action: "select", name: e.target.value }));
$("dim").addEventListener("input", (e) => { $("dim-value").textContent = `${Math.round(e.target.value * 100)}%`; });
$("dim").addEventListener("change", (e) => act({ action: "setDimLevel", name: state.activeProfile, level: Number(e.target.value) }));

const askName = (title, start) => window.prompt(title, start);
$("profile-new").addEventListener("click", () => {
  const name = askName("新配置的名稱", "");
  if (name !== null) act({ action: "create", name });
});
$("profile-copy").addEventListener("click", () => {
  const name = askName("複製成新配置，名稱", `${state.activeProfile} 複本`);
  if (name !== null) act({ action: "copy", from: state.activeProfile, name });
});
$("profile-rename").addEventListener("click", () => {
  const name = askName("新的名稱", state.activeProfile);
  if (name !== null) act({ action: "rename", from: state.activeProfile, name });
});
$("profile-delete").addEventListener("click", () => {
  if (window.confirm(`確定刪除配置「${state.activeProfile}」？刪除後無法復原。`)) act({ action: "delete", name: state.activeProfile });
});
$("profile-export").addEventListener("click", () => {
  window.location.href = `/api/export?name=${encodeURIComponent(state.activeProfile)}`;
});
$("profile-import").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) act({ action: "import", text: await file.text() });
});

// ---- live updates ----

const events = new EventSource("/api/events");
events.addEventListener("state", (e) => { state = JSON.parse(e.data); draw(); });
events.addEventListener("live", (e) => { live = JSON.parse(e.data); draw(); });
events.onerror = () => showError("和外掛的連線中斷了，外掛可能已經關閉。重新開啟外掛後會自動恢復。");
events.onopen = () => showError(null);
