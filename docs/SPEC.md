# MA2-APCMini 規格

用 Akai APC Mini MK2 操作 grandMA2 onPC（3.9.60.68）的 Executor，並以燈號顯示狀態的 Windows 桌面程式。用語定義見 [CONTEXT.md](../CONTEXT.md)。

本文件記錄 2026-12-06 與使用者逐題確認的決定。實作進度見 [README](../README.md)。

## 做法

- 重新寫，使用 Electron。只沿用 [ArtGateOne/ma2apcmini](https://github.com/ArtGateOne/ma2apcmini)（ISC 授權）的 Web Remote 通訊方式。
- 舊程式放在 `C:\Projects\ma2apcmini\`（含已改成讀 `login.json` 的版本與免安裝 Node 14），保留到新程式能取代它為止。兩者不可同時執行，會搶 APC。

## APC 上的配置

| APC 位置 | 用途 |
|---|---|
| 上面 6 排 Pad（48 顆） | 同位置的按鍵 Executor，不可自訂 |
| 第 7、8 排 Pad（功能列，16 顆） | 每顆可個別指定。預設：上排左 5 顆是按鍵頁 1–5 的頁碼鍵，下排左 5 顆是推桿頁 1–5 的頁碼鍵，每排右 3 顆是自訂指令鍵 |
| 推桿上方 8 顆小按鍵 | 推桿 Executor 的第一顆按鍵（Go）；該推桿等待追上時閃爍 |
| 推桿 1–8 | 目前推桿頁、目前欄段的推桿 Executor |
| 第 9 支推桿 | Grand Master |
| 側鍵（8 顆） | 每顆可個別指定。預設：最上面兩顆是左段、右段的欄段鍵，其餘不使用 |
| Shift | 按住時暫時顯示並控制另一個欄段，放開回到原欄段 |

功能列與側鍵每顆可指定的用途：頁碼鍵（按鍵頁或推桿頁、第幾頁）、欄段鍵（左段或右段）、自訂指令鍵（名稱、指令、顏色）、不使用。側鍵是單色燈，沒有顏色選項。

## 行為

- **欄段**：grandMA2 一頁 15 欄，左段是第 1–8 欄，右段是第 9–15 欄（APC 最右一欄空著）。
- **對應關係**：按鍵 Executor 一頁是 101–190，6 排 × 15 欄，第 r 排第 c 欄是 `101 + (r-1)×15 + (c-1)`。推桿 Executor 是 1–15。
- **頁碼**：按鍵頁與推桿頁各自獨立，APC 各記一個頁碼。
- **頁碼綁定**：預設關閉，可在桌面視窗切換。打開時是雙向（APC 換頁帶動 onPC，onPC 換頁帶動 APC）。若讀不到 onPC 目前頁碼，退回只有 APC 帶動 onPC，並在開關旁註明。
- **推桿**：9 支都是追上才接手。
- **Shift 暫看**：範圍是整個欄段（Pad、小按鍵、推桿）。按住某顆 Pad 時放開 Shift，放開訊號仍送給原本按下的 Executor。
- **Pad 燈號**：使用 grandMA2 的外觀顏色。沒存東西不亮，有存但沒執行為暗，執行中全亮。沒設外觀顏色的用白色。暗階亮度可調。
- **按法**：外掛只傳按下與放開，Go、Toggle、Temp 由 grandMA2 裡各 Executor 的按鍵設定決定。
- **黑場鍵**：不提供。
- **目前頁的頁碼鍵呼吸**（2026-12-08 實機看過後改定）：目前所在頁的頁碼鍵維持原色緩慢呼吸，其他頁的頁碼鍵一律維持暗、不動。側鍵是單色燈，目前頁恆亮。原本「別頁有東西在跑就讓那頁的頁碼鍵呼吸」的做法已取消。
- **指令回饋含引號**（2026-12-07 決定）：grandMA2 不會跳脫回饋裡的引號，整包不是合法 JSON。外掛改用寬鬆方式把每一行讀出來，並在紀錄檔記一筆；自訂指令可以照常使用引號。
- **啟動與連線**：手動啟動。grandMA2 或 APC 連不上、中途斷線時，每隔幾秒自動重試，連上後自動恢復。
- **斷線提示**：grandMA2 連線中或斷線期間，APC 其他燈全熄，最上排有一條彩色光條由左往右跑。
- **連上提示**：grandMA2 連上時，64 顆 Pad 全亮，彩虹由左往右跑兩遍（約 3 秒），之後回到正常顯示。
- **結束**：關閉外掛時熄掉 APC 所有燈。

## 介面

- **桌面視窗**（簡單設定）：grandMA2 帳號、密碼、連線位址；grandMA2 與 APC 的連線狀態；頁碼綁定開關；配置下拉選單；開啟自訂網頁按鈕；開機時自動啟動（預設不勾）。關閉視窗後縮到系統匣。
- **自訂網頁**：APC 示意圖（即時顯示每顆對應的 Executor 名稱、顏色、狀態）；功能列與側鍵的用途指定；自訂指令與顏色；暗階亮度；配置管理。
- **配置**：可存多份、手動切換、匯出、匯入。不含登入資訊與頁碼綁定開關，匯出檔不含密碼。刪除配置前會自動以匯出檔的格式備份到設定資料夾的 `deleted` 資料夾，只留最近 10 份，用匯入救回（2026-12-07 決定）。
- **滑鼠操作**（2026-12-07 決定）：自訂網頁加一個開關，預設關、每次開啟網頁都回到關。打開後示意圖上的 Executor Pad、推桿上方小按鍵、功能列、側鍵可用滑鼠按，9 支推桿可用滑鼠拖。按住滑鼠等於按住實體鍵；網頁在按住時被關掉，外掛會自動放開。拖推桿是直接指定數值，之後實體推桿要重新追上。目前的樣子是暫用既有元件（開關、提示橫幅）拼的，正式樣式待 Claude Design 補規格。
- **視覺設計**：使用者以 Claude Design 製作，需求見 [design-brief.md](design-brief.md)。落地時遵守使用者的設計落地規則（照抄 DOM 與 class、共用 CSS 變數、疊圖比對）。

## 交付順序

每階段完成後由使用者實際操作、回饋，再進行下一階段。

1. **核心**：「APC 上的配置」與「行為」全部。沒有介面，設定寫在檔案裡。完成後取代舊程式。
2. **桌面視窗**。
3. **自訂網頁**與多份配置。

## 第一階段開頭要先實測的事實

Web Remote 是否讀得到以下資料，結果決定退路是否啟用：

| 資料 | 讀不到時的退路 |
|---|---|
| Grand Master 目前數值 | 以外掛最後送出的值為準；啟動後第 9 支推桿要先推到頂才接手 |
| onPC 目前的按鍵頁與推桿頁 | 頁碼綁定退回只有 APC 帶動 onPC |
| Executor 的名稱 | 自訂網頁的示意圖只顯示編號與顏色 |

Executor 的外觀顏色舊程式已有使用，應讀得到，仍需確認。

2026-12-06 實測結果（onPC 3.9.60.68）：

- Executor 的名稱（`tt.t`）與外觀顏色（`bdC`）讀得到。
- `playbacks` 回應的 `iPage` 只是把要求的頁碼（從 1 起算）送回來，不是 onPC 目前的頁碼。
- onPC 目前頁碼與 Grand Master 數值讀得到，但要繞路：用 `command` 送 `ListVar *PAGE`、`List SpecialMaster 2.1`，再用 `{"requestType":"commandHistory","cntCols":…,"cntRows":…,"offCol":0,"offRow":0}` 把指令回饋讀回來（最新的一行在最前面）。每個遠端連線有自己的指令回饋，不會出現在 onPC 的畫面上。外掛每秒讀一次，所以兩條退路都不啟用：頁碼綁定是雙向的，第 9 支推桿追上 Grand Master 的實際數值就接手。
- `$BUTTONPAGE`、`$FADERPAGE` 是登入使用者的頁碼；onPC 操作者與外掛用不同使用者登入時，頁碼綁定不會連動（這個情況未實測）。
- 2026-12-08 實機確認：onPC 與外掛用同一個使用者登入時，頁碼綁定兩個方向都會連動（外掛啟動時跟上 onPC 目前頁碼；在外掛換頁，onPC 畫面跟著換）。
- 沒登出就消失的連線可以接回：下次連線時送出同一個連線編號，grandMA2 會回同一個編號且仍是登入狀態。外掛把編號存在 `session.json`，啟動時先接回，所以不會累積佔用名額。grandMA2 不認得的編號會回 `session: 0`，此時再送 `{"session":0}` 可在同一條連線取得新編號。
- 用完的連線要送 `{"requestType":"close"}` 還回去，否則幾次之後 onPC 會回 `connections_limit_reached`，要重開 onPC 才恢復。

## 參考：APC Mini MK2 的 MIDI 編號

| 控制項 | 類型 | 編號 |
|---|---|---|
| 8×8 Pad | Note | 0–63，左下角是 0，往右、往上遞增 |
| 推桿 1–8 | CC | 48–55 |
| 第 9 支推桿 | CC | 56 |
| 推桿上方小按鍵 | Note | 100–107 |
| 側鍵 | Note | 112–119，由上到下 |
| Shift | Note | 122 |

Windows 上的裝置名稱：輸入與輸出都是 `APC mini mk2`。另有第二組埠 `MIDIIN2`／`MIDIOUT2`，不使用。

## 參考：Web Remote 通訊

以下取自舊程式 `ma2apcmini_mk2.js`，在本機 onPC 3.9.60.68 上已實際登入並觸發 Executor 成功；各訊息的完整欄位以該檔為準。

- 連線：WebSocket `ws://<位址>:80/`。前提是 grandMA2 的 Remotes 設為 Login Enabled。
- 交握：收到 `status: "server ready"` 後送 `{"session":0}`；收到 `forceLogin: true` 時記下 `session` 並送登入。
- 登入：`{"requestType":"login","username":…,"password":<密碼的 MD5 十六進位>,"session":…,"maxRequests":10}`。`session` 回 `-1` 代表帳號密碼錯誤或該使用者不可遠端登入。
- 讀取狀態：`{"requestType":"playbacks","startIndex":[100],"itemsCount":[90],"pageIndex":…}` 讀按鍵 Executor；`startIndex":[0]` 讀推桿 Executor。舊程式以固定間隔輪詢。
- 按鍵：`{"requestType":"playbacks_userInput","execIndex":…,"pageIndex":…,"buttonId":0,"pressed":true,"released":false,"type":0,…}`，放開時 `pressed` 與 `released` 對調。
- 推桿：同上但 `"type":1` 並帶 `"faderValue"`（0–1）。
- 指令列：`{"requestType":"command","command":"<grandMA2 指令>","session":…,"maxRequests":0}`。舊程式用它送 `ButtonPage N`、`Page N`、`SpecialMaster 2.1 At N`（Grand Master）。

`pageIndex` 與 `execIndex` 從 0 起算。
