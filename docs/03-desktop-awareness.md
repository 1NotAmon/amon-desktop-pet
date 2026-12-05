# 03 · 桌面感知系統設計

v1.1 的桌寵不再只是「浮在最上層的動畫」，而是會看情況讓路的桌面鄰居：開全螢幕遊戲時自動退場、鎖定螢幕時消失、你離開座位時自己打瞌睡。這一節說明感知服務的架構、資料來源、隱私邊界與可見性決策。

## 1. 模組分工

```
             ┌────────────────────────────────────────────┐
             │ main process                               │
             │                                            │
  koffi ────▶│ winapi.js  foreground()                    │
             │   ├ GetForegroundWindow                    │
             │   ├ DwmGetWindowAttribute(9) → 可見矩形     │
             │   ├ GetWindowThreadProcessId → 行程 exe 名  │
             │   └ GetClassNameW                          │
             │            │                               │
  powerMonitor│ awareness.js ── 1 秒輪詢 ──▶ state        │
  screen ────▶│   ├ lock-screen / unlock-screen            │
             │   ├ suspend / resume                       │
             │   ├ user-did-become-active（立即補一次輪詢） │
             │   └ display-added/removed/metrics-changed  │
             │            │ 'change'                      │
             │            ▼                               │
             │ syncVisibility() → hiddenReasons 集合       │
             │            │                               │
             │            ├─ win.hide() / showInactive()   │
             │            └─ webContents.send('pet:pause') │
             └────────────────────────────────────────────┘
```

- `src/winapi.js`：唯一的原生層。使用 `koffi`（FFI）直接呼叫 `user32.dll` / `dwmapi.dll` / `kernel32.dll` 的幾個唯讀函式。載入失敗（非 Windows、缺少 DLL）時 `available = false`，其餘功能照常運作。
- `src/awareness.js`：感知服務本體，是 `EventEmitter`。對外只暴露 `start()`、`stop()`、`snapshot()`、`simulate()`。
- `src/main.js`：把感知狀態翻譯成視窗行為（隱藏、恢復、暫停渲染），並負責多螢幕的位置調整。

## 2. 全螢幕偵測

判定條件：**前景視窗的 DWM 可見矩形，與該視窗中心點所在螢幕的 `bounds` 相差不超過 2px**。

使用 `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS = 9)` 而不是 `GetWindowRect`，因為後者在 Windows 10/11 會把看不見的陰影與邊框算進去，導致邊緣多出 7–8px 而誤判。2px 容差則用來吸收縮放與邊框計算的誤差。

排除條件：

- 視窗屬於桌寵自己（`electron.exe` / 目前 `process.execPath` 的檔名）。
- 視窗類別是 shell 元件（`Progman`、`WorkerW`、`Shell_TrayWnd`、`Windows.UI.Core.CoreWindow` 等），避免把桌面或開始功能表當成全螢幕。

結果寫入 `state.fullscreen` 與 `state.fullscreenApp`（只保留 exe 名稱，用於除錯與設定介面顯示）。

## 3. 前景視窗感知與「指定程式隱藏」

每秒只讀取 **exe 檔名** 與 **視窗類別名**，不讀取視窗標題、不讀取檔案路徑、不讀取命令列。設定中的 `hideApps` 是 exe 小寫名稱清單（例如 `powerpnt.exe`），符合時加入隱藏原因 `app`。

清單上限 50 筆、自動去除空白與大小寫差異；在設定中心以「每行一個」的文字框編輯。

## 4. 鎖定與睡眠

使用 Electron `powerMonitor` 的事件，而不是輪詢：

| 事件 | 處理 |
|---|---|
| `lock-screen` | `state.locked = true` → 加入隱藏原因 `locked` |
| `unlock-screen` | `state.locked = false` → 解除，並立即重新輪詢 |
| `suspend` | `state.suspended = true` → 停止渲染（`pauseOnSleep` 開啟時） |
| `resume` | 解除暫停，重新輪詢並重建可見性 |
| `user-did-become-active` | 立即補一次輪詢，縮短「剛回到座位」的反應延遲 |

鎖定或睡眠期間，輪詢函式直接跳過 Win32 呼叫（`if (!locked && !suspended)`），計時器仍在但工作量趨近於零；`stop()` 會移除所有監聽器並清除計時器。

## 5. 滑鼠閒置

資料來源是 `powerMonitor.getSystemIdleTime()`，回傳「距離上次任何輸入的秒數」，由作業系統維護。**這不是鍵盤記錄**：程式只拿到一個整數秒數，拿不到按了什麼、打了什麼字。

- 每 5 秒為一桶（bucket），跨桶才發出 `idle` 事件，避免每秒觸發渲染器邏輯。
- 閒置秒數 ≥ `idleSeconds`（預設 60 秒）時，渲染器依 `idleAction` 播放坐下／打哈欠／睡覺／熟睡。
- 閒置秒數歸零（使用者回來）時，播放「醒來」流程並恢復自主行為。
- 可在設定中關閉（`idleDetect = false`）。

## 6. 多螢幕

`screen.getAllDisplays()` 的結果被正規化成 `{ id, label, bounds, workArea, scaleFactor, primary }` 陣列，並在以下事件發生時更新：

- `display-added`、`display-removed`、`display-metrics-changed`

更新後：

1. 以 `hiddenReasons` 重新計算可見性（例如原本的螢幕被拔掉，角色要移回主螢幕）。
2. 依角色目前位置找所在螢幕，若找不到（螢幕已移除）就夾回主螢幕工作區。
3. 通知渲染器新的螢幕清單，走路邊界與跨螢幕判斷同步更新。

DPI：位置與尺寸全部使用 Electron 的 DIP 座標，`scaleFactor` 只用於顯示資訊與除錯；不同縮放比例的螢幕之間移動時，視窗大小維持 DIP 不變，視覺大小因此一致。

跨螢幕移動的兩種方式：

- **拖曳**：拖到另一顆螢幕放開即可，落點依該螢幕工作區夾住。
- **走路**：走到螢幕左右邊緣後，若隔壁有螢幕且高度重疊，會「走過去」從另一側出現。

## 7. 可見性決策：`hiddenReasons`

隱藏不是單一布林值，而是一個原因集合：

```js
reasons = {}
if (hideOnFullscreen && awareness.fullscreen) reasons.add('fullscreen')
if (hideOnLock && awareness.locked)           reasons.add('locked')
if (hideApps.includes(awareness.foreground.exe)) reasons.add('app')
if (userHidden)                               reasons.add('user')
if (reasons.size) hide() else showInactive()
```

這樣設計解決了 v1.0 常見的「恢復錯亂」：例如全螢幕遊戲中又鎖定螢幕，解鎖後遊戲仍在前景，角色會保持隱藏，而不是錯誤地跳出來；使用者手動隱藏（系統匣「隱藏」）也不會被感知事件覆蓋。

恢復時使用 `showInactive()`，避免搶走目前視窗的焦點。

## 8. 效能

- 只有 **一個 1 秒計時器**；沒有 `setInterval` 滿天飛、沒有視窗掛鉤、沒有 `SetWinEventHook`。
- 每次輪詢的 Win32 呼叫量固定為 4 次左右，實測 `lastPollMs` 通常為 0–2ms。
- 狀態沒變化就不發事件（以 signature 比對），渲染器不會被無意義的通知喚醒。
- 視窗隱藏時渲染迴圈停止；恢復時才重新啟動 `requestAnimationFrame`。
- `stop()` 完整釋放監聽器、計時器與狀態。

## 9. 隱私與安全

| 資料 | 是否取得 | 說明 |
|---|---|---|
| 視窗矩形 | 是 | 只用於全螢幕判定 |
| 行程執行檔名 | 是 | 只用於指定程式清單比對 |
| 視窗類別 | 是 | 只用於排除 shell 元件 |
| 視窗標題 | 否 | 完全沒有呼叫 `GetWindowText` |
| 鍵盤／滑鼠內容 | 否 | 只用系統閒置秒數 |
| 螢幕畫面 | 否 | 沒有 `desktopCapturer`、沒有截圖 |
| 網路 | 否 | 主程式與渲染器都沒有連網需求 |

所有感知資料只存在記憶體中，程式關閉即消失；寫入磁碟的只有設定檔。

## 10. 測試方式

`src/awareness.js` 內建 `simulate(patch)` 與 `resetSimulation()`，可在不開真實遊戲、不鎖定螢幕的情況下，把任何狀態塞進服務：

```js
awareness.simulate({ fullscreen: true })   // 模擬全螢幕
awareness.simulate({ locked: true })       // 模擬鎖定
awareness.simulate({ idleSeconds: 120 })   // 模擬閒置兩分鐘
awareness.resetSimulation()                // 回到真實探針
```

`npm test` 中「全螢幕隱藏／恢復」「鎖定與解鎖」「閒置與醒來」「指定程式隱藏」「多螢幕 API 一致性」等測項都是靠這個鉤子驅動；另有一項「真實桌面感知（Win32 探針）」直接比對目前真實前景視窗，確保原生層與服務狀態一致。
