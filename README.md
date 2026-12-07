# MA2-APCMini

用 Akai APC Mini MK2 操作 grandMA2 onPC 的 Executor，並以燈號顯示狀態的 Windows 桌面程式。

目前狀態：第一階段（核心）已實機使用；第二階段（桌面視窗）與第三階段（自訂網頁、多份配置）功能已可用，兩個畫面已照設計稿落地（共用 `src/ui/` 的色票與字體）。

## 執行

- `npm start`：開啟桌面程式（設定視窗＋系統匣）。關閉視窗會縮到系統匣，從系統匣圖示右鍵選「結束」才是真的關掉，並熄掉 APC 的燈。
- 設定存在 `%APPDATA%ma2-apcminisettings.json`，密碼以 Windows 帳號加密。第一次啟動會帶入專案資料夾裡的 `login.json` 與 `config.json`。
- 自訂網頁：從設定視窗或系統匣選「開啟自訂網頁」，會在瀏覽器開啟，網址固定是 http://127.0.0.1:24802/（只有這台電腦連得到；該埠被別的程式佔用時才會改用其他埠，實際網址記在紀錄檔）。在這裡指定功能列與側鍵的用途、調暗階亮度、管理配置（新增、複製、重新命名、刪除、匯出、匯入）。
- `npm run headless`：不開視窗，直接用專案資料夾的 `login.json`、`config.json` 跑核心，按 Ctrl+C 結束。開發測試用。
- `npm test`：檢查 Pad 對應、追上才接手、grandMA2 斷線後自動連回、配置的規則。

- 紀錄檔：`%APPDATA%ma2-apcminilog.txt`，系統匣選「開啟紀錄檔」可直接打開。記錄啟動、結束、連線狀態變化、設定變更與程式錯誤，不含密碼。超過 1 MB 會另存成 `log.old.txt`。

grandMA2 只允許少數幾個遠端連線。外掛會記住自己的連線編號，就算被強制結束或當掉，下次啟動也會接回同一條連線，不會多佔名額。

同一時間只能開一個（桌面程式、headless、舊程式三者擇一），否則會搶 APC。

- [規格](docs/SPEC.md)
- [用語表](CONTEXT.md)
- [介面設計需求](docs/design-brief.md)
- [介面狀態與文字清單](docs/ui-states.md)
