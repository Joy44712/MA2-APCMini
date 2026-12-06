# MA2 APC 外掛

用 Akai APC Mini MK2 操作 grandMA2 onPC 的 Executor，並以燈號顯示 Executor 狀態的小軟體。

## Language

**按鍵頁**:
grandMA2 中按鍵 Executor（101–190）目前所在的頁碼，對應 MA2 的 Button Page。
_Avoid_: Page（未指明是哪一種時）

**推桿頁**:
grandMA2 中推桿 Executor（1–15）目前所在的頁碼，對應 MA2 的 Fader Page，與按鍵頁各自獨立。
_Avoid_: Page（未指明是哪一種時）

**APC 頁碼**:
APC 目前控制並顯示的頁碼，按鍵頁與推桿頁各有一個，由外掛自己記錄。

**欄段**:
一頁 15 欄 Executor 橫切後 APC 一次顯示的那一段；共兩段，左段是第 1–8 欄，右段是第 9–15 欄。
_Avoid_: Bank、Wing

**功能列**:
APC 上介於按鍵 Executor 區與推桿之間的 2 排共 16 顆 Pad，每顆的用途可在外掛介面個別指定。

**側鍵**:
APC 右側直排的 8 顆單色按鍵，每顆的用途可在外掛介面個別指定。
_Avoid_: 右側 Pad、Scene 鍵

**頁碼鍵**:
按下後把 APC 頁碼切到指定頁的鍵，並以燈號標示目前所在的頁。

**自訂指令鍵**:
按下後送出一條使用者指定的 grandMA2 指令的鍵，與任何 Executor 無關。
_Avoid_: 巨集鍵、快捷鍵

**追上才接手**:
推桿的實體位置必須先推到與 grandMA2 目前數值相同處，之後才開始控制該數值的規則；九支推桿都適用。
_Avoid_: Pickup、軟接管

**配置**:
一組具名的自訂內容，包含功能列與側鍵每顆的用途、自訂指令、顏色與亮度；可存多份、手動切換、匯出與匯入。不含 grandMA2 登入資訊。
_Avoid_: Profile、設定檔、Preset

**頁碼綁定**:
APC 頁碼與 onPC 畫面的頁碼是否保持一致的設定。預設為不綁定，可在外掛介面切換。
_Avoid_: 同步、連動
