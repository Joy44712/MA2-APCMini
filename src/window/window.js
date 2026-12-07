// Settings window: the design hand-off's script (window.html) with its sample data
// replaced by the app's state. The markup it fills is index.html, unchanged.
const $ = (id) => document.getElementById(id);
const api = window.app;
const C = { ok: "var(--ok)", busy: "var(--busy)", err: "var(--err)", off: "var(--muted)", idle: "var(--line-strong)" };
const st = (ic, txt, col) => `<span class="${ic}" style="color:${col}"></span><span style="color:${col}">${txt}</span>`;
let timer = null;

function render(s) {
  // attempt 0: still on the first try, nothing has failed yet.
  const trying = s.attempt ? st("spinner", `重試中（第 ${s.attempt} 次）`, C.busy) : st("spinner", "連線中", C.busy);
  const ma = { ok: [st("ic-ok", "已連線", C.ok), C.ok, false], retry: [trying, C.busy, true], login: [st("ic-err", "登入失敗", C.err), C.err, false] }[s.ma];
  const ap = { ok: [st("ic-ok", "已連線", C.ok), C.ok, false], missing: [st("ic-off", "未偵測到", C.off), C.idle, true], lost: [st("ic-err", "已中斷", C.err), C.err, true] }[s.apc];
  $("ma-st").innerHTML = ma[0]; $("apc-st").innerHTML = ap[0];
  const l1 = $("seg1"), l2 = $("seg2");
  l1.className = "seg-line" + (ma[2] ? " dash" : ""); l1.style.background = ma[1]; l1.style.borderColor = ma[1];
  l2.className = "seg-line" + (ap[2] ? " dash" : ""); l2.style.background = ap[1]; l2.style.borderColor = ap[1];
  const retrying = s.ma === "retry" && s.attempt > 0;
  let m = "兩邊都連上了，APC 的燈號會跟著 grandMA2 更新。";
  if (s.apc === "missing") m = "沒有偵測到 APC mini mk2。接上 USB 後會自動連線，不用重開程式。";
  if (s.apc === "lost") m = "APC 剛剛斷線了。重新插上後會自動接回，頁碼和配置都會保留。";
  if (s.ma === "login") m = "有連到 grandMA2，但登入被拒絕。改好下面的帳號或密碼，再按「重新連線」。";
  if (s.ma === "retry") m = `正在連線到 ${s.host} 上的 grandMA2。`;
  if (retrying) m = s.detail ?? `連不到 ${s.host} 上的 grandMA2。請確認 grandMA2 onPC 已經開啟，程式會自動再試。`;
  $("msg").textContent = m;
  $("retry-row").hidden = !retrying;
  clearInterval(timer);
  if (retrying) { let left = Math.ceil(s.nextRetryMs / 1000); const tick = () => { $("retry-in").textContent = left > 0 ? `${left} 秒後自動再試` : "正在重試"; left--; }; tick(); timer = setInterval(tick, 1000); }
  const bad = s.ma === "login";
  $("login-grp").classList.toggle("is-error", bad); $("login-err").hidden = !bad;
  $("login-err-t").textContent = "帳號或密碼不正確，請對照 grandMA2 裡的使用者設定。";
  $("reconnect").className = "btn btn-sm " + (bad ? "btn-primary" : "btn-text");
  for (const id of ["user", "pass"]) $(id).setAttribute("aria-invalid", bad);
}
function bindText(on) { $("bind-d").textContent = on ? "目前開啟：在 grandMA2 切頁時，APC 跟著切；在 APC 切頁時，grandMA2 畫面也會切。" : "目前關閉：APC 自己切頁，不會改動 grandMA2 畫面。開啟後兩邊頁碼同步。"; }
const ipHint = () => { $("ip-hint").hidden = $("ip").value.trim() !== "127.0.0.1"; };

/** Everything except the login fields, which may be half typed. */
function show(s) {
  $("notice").hidden = !s.notice; $("notice-t").textContent = s.notice ?? "";
  // The saved password stays in the app; an empty field means "keep it".
  $("pass").placeholder = s.login.hasPassword ? "已儲存，留空表示不更改" : "";
  $("autostart").checked = s.autoStart;
  $("cfg").replaceChildren(...s.profileNames.map((name) => { const o = new Option(name, name, false, name === s.activeProfile); o.title = name; return o; }));
  // The saved port stays listed while it is missing (loopMIDI not started yet), so the choice is not lost.
  const ports = s.keyPort && !s.keyPorts.includes(s.keyPort) ? [...s.keyPorts, s.keyPort] : s.keyPorts;
  $("port").replaceChildren(new Option("自動", "", false, !s.keyPort), ...ports.map((name) => { const o = new Option(s.keyPorts.includes(name) ? name : `${name}（找不到）`, name, false, name === s.keyPort); o.title = name; return o; }));
  $("bind").setAttribute("aria-checked", s.pageBinding); bindText(s.pageBinding);
  render(s.status);
}
function showLogin(s) { $("ip").value = s.login.host; $("user").value = s.login.username; $("pass").value = ""; ipHint(); show(s); }

$("ip").oninput = ipHint;
$("eye").onclick = () => { const p = $("pass"), on = p.type === "password"; p.type = on ? "text" : "password"; $("eye").setAttribute("aria-pressed", on); $("eye").setAttribute("aria-label", on ? "隱藏密碼" : "顯示密碼"); };
$("login").onsubmit = async (e) => { e.preventDefault(); showLogin(await api.saveLogin({ host: $("ip").value, username: $("user").value, password: $("pass").value })); };
$("retry-now").onclick = () => api.retryNow();
$("cfg").onchange = async (e) => show(await api.setProfile(e.target.value));
$("port").onchange = async (e) => show(await api.setKeyPort(e.target.value));
$("bind").onclick = async () => show(await api.setPageBinding($("bind").getAttribute("aria-checked") !== "true"));
$("autostart").onchange = async (e) => show(await api.setAutoStart(e.target.checked));
$("open-web").onclick = () => api.openWeb();
$("btn-min").onclick = () => api.minimize(); $("btn-close").onclick = () => api.hideToTray();

api.onState(show);
api.onStatus(render);
api.getState().then(showLogin);
new ResizeObserver(([entry]) => api.fit(entry.target.offsetHeight)).observe(document.querySelector(".win"));
