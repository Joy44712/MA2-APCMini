// Fills the settings window from the app's state and sends changes back.
const $ = (id) => document.getElementById(id);
const MA_TEXT = { connecting: "連線中…", connected: "已連線", error: "連不上，自動重試中" };

function showStatus(status) {
  $("ma-status").textContent = MA_TEXT[status.ma];
  $("ma-status").className = status.ma === "connected" ? "ok" : status.ma === "error" ? "bad" : "";
  $("ma-message").textContent = status.maMessage ?? "";
  $("ma-message").hidden = !status.maMessage;
  $("apc-status").textContent = status.apc ? "已連線" : "找不到 APC mini mk2，自動重試中";
  $("apc-status").className = status.apc ? "ok" : "bad";
}

function show(state) {
  $("notice").textContent = state.notice ?? "";
  $("notice").hidden = !state.notice;
  $("host").value = state.login.host;
  $("username").value = state.login.username;
  $("password").value = "";
  $("password").placeholder = state.login.hasPassword ? "已儲存，留空表示不更改" : "";
  $("page-binding").checked = state.pageBinding;
  $("auto-start").checked = state.autoStart;
  $("profile").replaceChildren(...state.profileNames.map((name) => new Option(name, name, false, name === state.activeProfile)));
  $("web-url").textContent = state.webUrl ? `網址：${state.webUrl}` : "";
  showStatus(state.status);
}

$("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  show(await window.app.saveLogin({ host: $("host").value, username: $("username").value, password: $("password").value }));
});
$("page-binding").addEventListener("change", async (e) => show(await window.app.setPageBinding(e.target.checked)));
$("auto-start").addEventListener("change", async (e) => show(await window.app.setAutoStart(e.target.checked)));
$("profile").addEventListener("change", async (e) => show(await window.app.setProfile(e.target.value)));

$("open-web").addEventListener("click", () => window.app.openWeb());

// Settings changed from the 自訂網頁: keep what is being typed in the login form.
window.app.onState((state) => {
  const typed = { host: $("host").value, username: $("username").value, password: $("password").value };
  show(state);
  Object.entries(typed).forEach(([id, value]) => { $(id).value = value; });
});
window.app.onStatus(showStatus);
window.app.getState().then(show);
