# MA2 APC

用一台 Akai APC mini mk2 操作 grandMA2 onPC 的 Executor。Pad 會亮出每個 Executor 在 grandMA2 裡的外觀顏色，一眼看得出哪些有存東西、哪些正在執行。

Windows 桌面程式，裝好後常駐在系統匣。

![自訂網頁：左邊是即時的 APC 示意圖，右邊是選取按鍵的用途設定](docs/images/customize.png)

自訂網頁。左邊是即時的 APC 示意圖，右邊是正在設定的那顆鍵。圖中的 Executor 名稱是示範資料。

## 可以做什麼

- **按鍵 Executor**：上面 6 排 Pad 對應 grandMA2 同位置的按鍵 Executor（101–190）。沒存東西不亮，有存未執行是暗的，執行中全亮。
- **推桿 Executor**：8 支推桿對應推桿 Executor，上方的小按鍵是該 Executor 的第一顆鍵。
- **Grand Master**：第 9 支推桿。
- **換頁**：按鍵頁與推桿頁各自獨立，目前所在頁的頁碼鍵會緩慢呼吸。
- **15 欄都摸得到**：grandMA2 一頁有 15 欄，APC 只有 8 欄，所以分成左段（1–8 欄）與右段（9–15 欄）。按住 Shift 可以暫時看另一段，放開就回來。
- **自訂按鍵**：下面兩排 Pad 和右側 8 顆側鍵，每顆都可以自己指定用途。
- **多份配置**：不同場合存不同的按鍵配置，可以匯出、匯入。

## 需要準備

- Windows 10 或 11
- grandMA2 onPC（在 3.9.60.68 上開發與測試，其他版本沒試過）
- Akai APC mini mk2（一代的 MIDI 編號不同，不能用）
- grandMA2 裡一個有設密碼的使用者

## 安裝

1. 到 [Releases](../../releases) 下載最新的 `MA2.APC.Setup.x.x.x.exe` 並執行。安裝檔沒有程式碼簽章，Windows 可能會跳出 SmartScreen 提示，選「其他資訊」再按「仍要執行」。
2. 在 grandMA2 onPC 開啟遠端登入：`Setup` → `Console` → `Global Settings`，把 `Remotes` 設成 `Login Enabled`。
3. 接上 APC，開啟 MA2 APC，在視窗裡填 grandMA2 的帳號、密碼與位址。onPC 在同一台電腦就填 `127.0.0.1`。
4. 連上時 APC 會跑兩遍彩虹，之後就顯示 Executor 的狀態。

關閉視窗只會縮到系統匣。要真的結束，請在系統匣圖示上按右鍵選「結束」，APC 的燈會一起熄掉。

## APC 上的配置

| APC 位置 | 用途 |
|---|---|
| 上面 6 排 Pad | 同位置的按鍵 Executor |
| 第 7、8 排 Pad（功能列） | 每顆可自訂。預設是按鍵頁 1–5、推桿頁 1–5 的頁碼鍵 |
| 推桿上方 8 顆小按鍵 | 推桿 Executor 的第一顆鍵；閃爍代表這支推桿還在等你追上 |
| 推桿 1–8 | 目前推桿頁、目前欄段的推桿 Executor |
| 第 9 支推桿 | Grand Master |
| 右側 8 顆側鍵 | 每顆可自訂。預設最上面兩顆是左段、右段 |
| Shift | 按住時暫時切到另一個欄段 |

Pad 只負責傳「按下」與「放開」。要當成 Go、Toggle、Flash 還是 Temp，由 grandMA2 裡各 Executor 自己的按鍵設定決定。

### 推桿為什麼要先「追上」

APC 的推桿沒有馬達。換頁之後，實體推桿的位置和 grandMA2 裡的數值通常不一樣，如果一碰就生效，亮度會瞬間跳掉。

所以每支推桿都要先推到和 grandMA2 目前數值相同的位置，才會開始控制。還沒追上的推桿，上方的小按鍵會閃爍。

## 自訂按鍵

從視窗或系統匣開啟「自訂網頁」，會在瀏覽器打開一張即時的 APC 示意圖。點功能列或側鍵的任一顆，就能指定它的用途：

| 用途 | 按下後 |
|---|---|
| 頁碼鍵 | 切到指定的按鍵頁或推桿頁 |
| 欄段鍵 | 切到左段或右段 |
| 自訂指令鍵 | 送出一條你寫的 grandMA2 指令，例如 `Go Macro 3` |
| 控台實體鍵 | 等於按下 grandMA2 控台上的一顆實體鍵，例如 Clear、Store、Please |
| 不使用 | 沒有反應 |

修改會立刻生效並自動儲存。這個網頁只有本機連得到。

### 控台實體鍵要多裝一個東西

控台實體鍵是透過 MIDI 送給 grandMA2 的，需要一個虛擬 MIDI 埠：

1. 安裝 [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html) 並新增一個埠。
2. 在 grandMA2 onPC 的 `Setup` → `Console` → `MIDI Show Control`，把 `MIDI In Device` 選成那個埠。

MA2 APC 會自己在 grandMA2 裡建立需要的 MIDI Remote（名稱都是 `APC`），不會動到你原本的。

### 滑鼠操作

自訂網頁右上角有一個「滑鼠操作」開關。打開後，示意圖上的 Pad、按鍵、推桿都可以直接用滑鼠操作，APC 沒帶或臨時故障時可以頂著用。

這個開關每次開啟網頁都會回到關閉，避免調整配置時誤觸現場的燈。

### 頁碼綁定

預設 APC 和 onPC 畫面各換各的頁。在視窗裡打開「頁碼綁定」後，任一邊換頁，另一邊會跟著換。

onPC 畫面和 MA2 APC 必須用同一個 grandMA2 使用者登入，綁定才會生效。

## 常見問題

**連不上 grandMA2**
確認 `Remotes` 已設成 `Login Enabled`，而且登入的使用者有設密碼。MA2 APC 會每隔幾秒自動重試，不用重開。

**APC 最上排一直有一條光在跑**
這是「grandMA2 還沒連上」的提示。連上之後會自動恢復。

**APC 沒有反應**
同一時間只能有一個程式使用 APC。請關掉其他會抓 APC 的軟體，例如 Ableton Live 或其他 MIDI 工具。

**出現「遠端連線數已滿」**
grandMA2 只允許少數幾條遠端連線。MA2 APC 會重複使用自己的那一條，正常不會佔滿；如果還是滿了，通常是別的遠端程式佔著，重開 onPC 可以清掉。

**不小心刪了配置**
刪除前會自動備份到 `%APPDATA%\ma2-apcmini\deleted`，保留最近 10 份。在自訂網頁用「匯入」選那個檔案就能救回。

**想回報問題**
系統匣選「開啟紀錄檔」，把內容附在 [Issue](../../issues) 裡。紀錄檔不含密碼。

## 從原始碼執行

需要 Node.js 24 以上。

```
npm install
npm start
```

`npm test` 會跑自動測試，用的是假的 grandMA2 與假的 APC，不需要接任何設備。`npm run dist` 打包安裝檔。

更多細節見[開發筆記](docs/DEVELOPMENT.md)、[規格](docs/SPEC.md)與[用語表](CONTEXT.md)。

## 致謝與授權

和 grandMA2 的 Web Remote 通訊方式參考自 [ArtGateOne/ma2apcmini](https://github.com/ArtGateOne/ma2apcmini)（ISC 授權）。

本專案以 [ISC 授權](LICENSE)釋出，著作權人為蘇昱弘 Joy。參考與隨附的他人作品列在[第三方聲明](NOTICE.md)。

grandMA2 是 MA Lighting 的商標，APC mini 是 Akai Professional 的商標。本專案與這兩家公司沒有關係。
