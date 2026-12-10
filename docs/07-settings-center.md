# 07 · 設定中心設計（v1.3）

v1.3 把原本五個分類的淺色設定頁重做成 **Premium Dark** 桌面軟體介面：左側固定 Sidebar、右側內容卡片、底部狀態列，共 11 個分類。所有控制項都連到既有的 JSON 設定服務與主程序 IPC，**即時生效、可保存、重啟後保留**，沒有假資料或示意圖。

![總覽](images/settings_overview.png)

## 1. 技術說明（與需求文件不同之處）

需求文件寫的是「C# + WPF + MVVM」。這個專案從 v1.0 起就是 **Electron 33 + JavaScript**（`src/main.js` 主程序、`src/renderer/*` 渲染程序、`src/settings.js` 設定服務），桌寵、桌面感知、Discord RPC 都以現有技術完成並通過驗收。因此本次**沿用既有技術實作同一套 UI/UX 規格**，而不是把整個桌寵改寫成 WPF：

| 需求概念 | 本專案對應實作 |
|---|---|
| WPF 主視窗 | `BrowserWindow`（1100×720，可縮放，最小 900×600） |
| XAML 頁面 + Sidebar | `settings.html` 的 `.page[data-page]` 與 `.nav-item[data-tab]` |
| ResourceDictionary | `settings.css` 的 CSS 變數（`--bg`、`--panel`、`--line`、`--text`、`--muted`、`--accent`、間距、字體） |
| MVVM / ViewModel | `settings.js` 的 `state` 物件 + `syncControls()` / `applyState()`；主程序是唯一資料來源 |
| JSON Settings Service | `src/settings.js`（DEFAULTS、sanitize、v1→v3 遷移、防抖存檔） |
| 共用 UserControl | `.switch`、`.field`、`.btn`、`.card`、`.row`、`.stat` 等共用元件樣式；JS 的 `bindControls()` 統一綁定 |
| `dotnet build` | 不適用（非 .NET 專案）；改以 `node --check`、42 項自動化測試、`PET_UI_TEST` 互動測試與 electron-builder 打包驗證 |

## 2. 版面架構

```
┌ titlebar（可拖曳，36px）──────────────────────────────────────────────┐
├ sidebar 228px ─────────┬ content（可捲動，最大 980px）───────────────┤
│ Logo / 11 個分類        │ 頁面標題、簡介、儲存狀態指示                  │
│                        │ 卡片：.rows 列 + 控制項                      │
│ 底部：運作狀態 / 版本    │                                             │
├────────────────────────┴ statusbar 34px：品牌 · 桌寵運作狀態 · 版本 ──┤
```

- 視窗小於 1040px 時總覽與外觀頁改為單欄；小於 900px 時 Sidebar 縮為 196px、滑桿縮短；高度小於 640px 時預覽區縮小。內容區可捲動，不會被裁切。
- 使用 CSS px 與系統字型，Electron 依 Windows DPI 縮放自動調整；低效能模式另把桌寵 DPI 固定為 1。
- 切換頁面有 180ms 淡入＋上移動畫；選取項目以左側 2px 銀白指示條＋背景高亮表示。
- 標題列使用 `titleBarStyle: hidden` + `titleBarOverlay`，保留 Windows 原生最小化／最大化／關閉按鈕。

## 3. 頁面與設定對照

| 頁面 | 控制項 | 設定欄位 |
|---|---|---|
| 總覽 | 角色預覽（精靈圖逐格播放）、目前動畫、陪伴時間、Discord 狀態、位置、隱藏原因、暫停／恢復、隱藏／顯示、揮手／跳舞、常用設定入口 | 讀取 `runtimeInfo()`，不新增欄位 |
| 桌寵設定 | 顯示開關、永遠置頂、滑鼠穿透、視窗焦點、縮放、透明度、回到桌面底部／中央、移動到螢幕 | `alwaysOnTop`、`clickThrough`、`focusable`、`scale`、`opacity` |
| 動畫管理 | 動畫速度、FPS 限制、隨機動畫開關、自主動作頻率、19 組動作預覽 | `animSpeed`、`animFps`、`autonomous`、`randomActionFreq` |
| 互動系統 | 點擊反應、雙擊行為、拖曳物理、滑鼠靠近反應、跟隨滑鼠、邊緣互動、說話泡泡、試播 | `clickAction`、`doubleClickAction`、`dragPhysics`、`mouseLook`、`followMouse`、`edgeInteract`、`speech` |
| 自主行為 | 自主行為、自主移動、自動休息、自動睡眠、邊緣互動、閒置時間／動作、隨機動作頻率 | `autonomous`、`wander`、`idleDetect`、`autoSleep`、`edgeInteract`、`idleSeconds`、`idleAction`、`randomActionFreq` |
| 桌面感知 | 即時狀態、全螢幕／鎖定／睡眠隱藏、閒置偵測與時間、排除清單、多螢幕、模擬測試 | `hideOnFullscreen`、`hideOnLock`、`pauseOnSleep`、`idleDetect`、`idleSeconds`、`idleAction`、`hideApps` |
| 外觀 | 角色預覽、大小、透明度、角色清單、Skin 匯入、重新掃描、開啟資料夾 | `characterId`、`scale`、`opacity` |
| 音效 | 音效開關、主音量、五種音效試聽 | `soundEnabled`、`masterVolume` |
| Discord | Rich Presence、連線狀態、測試／重連／清除、自動連線、持續時間、活動文字、圖片 Key（Application ID 為內建固定值，v1.3.3 起不提供輸入） | `discordEnabled`、`discordAutoConnect`、`discordShowElapsed`、`discordDetails`、`discordState`、`discordLargeImage`、`discordSmallImage`；`discordAppId` 恆為 `DISCORD_APP_ID` |
| 進階設定 | 低效能模式、FPS 上限、開機啟動、設定檔位置、匯出／匯入／重設、執行環境 | `lowPowerMode`、`animFps`、`launchAtLogin` |
| 關於 | 版本、品牌、更新資訊、實際使用授權（Electron / koffi / Pillow） | 唯讀 |

同一設定出現在兩頁（例如 `scale`、`idleSeconds`、`autonomous`）時共用同一個欄位，任一頁修改，另一頁會同步更新。

## 4. 設定檔 v3

`%APPDATA%\amon-desktop-pet\pet-settings.json`

| 欄位 | 型別／範圍 | 預設 |
|---|---|---|
| `opacity` | 0.2 – 1 | 1 |
| `clickAction` | `happy` / `wave` / `dance` / `none` | `happy` |
| `doubleClickAction` | `dance` / `wave` / `happy` / `none` | `dance` |
| `dragPhysics` | bool | `true` |
| `mouseLook` | bool | `true` |
| `autoSleep` | bool | `true` |
| `soundEnabled` | bool | `true` |
| `masterVolume` | 0 – 100 | 60 |
| `lowPowerMode` | bool | `false` |
| `launchAtLogin` | bool | `false` |
| `discordDetails` | 字串 ≤ 128 | `陪伴你的桌面小夥伴` |
| `discordAppId` | 唯讀，恆為 `1578623709843824772` | `1578623709843824772` |
| `discordState` | 字串 ≤ 128（空＝自動） | `''` |
| `discordLargeImage` | 英數底線 ≤ 64 | `amon_pet` |
| `discordSmallImage` | 英數底線 ≤ 64（空＝不顯示） | `amon_icon` |

`sanitize()` 會夾限數值、過濾非法值與執行檔名稱；v1 的 `sleepAfter` 會遷移成 `idleSeconds` + `idleAction`，舊檔案的其他欄位原樣保留。

## 5. IPC 一覽

| 頻道 | 方向 | 用途 |
|---|---|---|
| `settings:get` | invoke | 設定、感知快照、Discord 狀態、角色（含 clips/cell/anchor/dir）、動作清單、執行狀態、螢幕、版本與執行環境 |
| `settings:update` | send | 合併設定、寫檔、推送桌寵與其他視窗 |
| `settings:preview` | send | 在桌寵上播放動作（會先顯示桌寵） |
| `settings:runtime` | invoke | 可見性、暫停、隱藏原因、陪伴時間、動畫、位置、透明度、Discord 狀態 |
| `settings:visibility` / `settings:pause` | send / invoke | 顯示／隱藏、快速暫停 |
| `settings:sfx` | send | 請桌寵播放合成音效 |
| `settings:export` / `settings:import` | invoke | 匯出／匯入 JSON（含 `app`、`version`、`exportedAt`） |
| `settings:reset` | send | 恢復預設值（角色、位置一併重設） |
| `settings:openFolder` | send | 開啟設定檔或使用者素材資料夾（`%APPDATA%\amon-desktop-pet\characters`） |
| `characters:reload` | invoke | 重新掃描角色包 |
| `skin:import` | invoke | 選擇 Skin PNG → Worker 執行內建 JS 建置器 → 切換角色 |
| `pet:asset` / `pet:moveToDisplay` / `pet:center` | invoke | 讀取角色圖片、移動螢幕、置中 |
| `settings:changed` / `settings:awareness` / `settings:discord` | 事件 | 主程序推送狀態 |

## 6. 即時性與效能

- 設定變更 → `updateSettings()` 一次合併、驗證、寫檔（250ms 防抖），同步套用視窗透明度、置頂、開機啟動與 Discord 設定，再推送 `pet:settings` / `settings:changed`。
- 總覽的陪伴時間、動畫、可見性每秒輪詢一次 `settings:runtime`（含 Discord 狀態），其他頁面由推送事件更新。
- 滑桿只送出數值，不重建 DOM；清單（動畫、角色、螢幕）只在資料變更時重建。
- 文字欄位在失焦時才送出，避免中文輸入法組字被中斷。
- 音效由 Web Audio 即時合成（`tone()`），不載入檔案；主程序設定 `autoplay-policy=no-user-gesture-required`。

## 7. 驗證

| 項目 | 結果 |
|---|---|
| 11 個頁面切換 | PASS（`PET_UI_TEST` 逐頁點擊） |
| 開關／滑桿／下拉／文字寫入真實設定 | PASS（永遠置頂、縮放、透明度、Discord 文字、閒置動作） |
| 設定即時生效 | PASS（透明度套用到視窗、動畫與音量推送渲染器） |
| 重啟後保留 | PASS（設定檔 v3 內容確認） |
| 桌寵不卡頓 | 渲染器只接收設定差異；測試期間無掉幀或錯誤 |
| 記憶體／CPU | 設定中心關閉後不保留視窗；桌寵隱藏時停止渲染 |
| Windows 10/11 顯示 | Windows 11 實機截圖（本文件附圖） |

自動化測試共 **49 項全部通過**（v1.3 新增 9 項、v1.3.2 新增 3 項 Skin 建置器測項、v1.3.3 新增 2 項游標穿透與拖曳測項）。詳細結果見 [05 · 測試報告](05-test-report.md)。

## 8. 已知限制

- 不支援把設定中心縮到比 900×600 更小；再小會出現捲軸而不是裁切。
- Skin 匯入使用內建的 JavaScript 建置器，不需要 Python；只接受 64×64 或舊版 64×32 的 Minecraft Skin PNG，其他尺寸會顯示「不支援的 Skin 尺寸」。產生一次約 1.5–2.5 秒（19 組動作、57 張圖集）。
- 開機啟動使用 Electron 的 `setLoginItemSettings`，Windows 上寫入登錄檔 `Run` 機碼；免安裝版的路徑變更後需重新開關一次。
- 「全螢幕偵測」在桌面感知頁以狀態呈現，實際開關是「全螢幕時自動隱藏」，兩者共用同一個判定來源。
