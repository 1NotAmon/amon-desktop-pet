# Changelog

本專案遵循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/) 格式。

## [1.3.3] - 2026-12-05

### Fixed

- **桌寵有時候點不到、拖不動**：舊版只在 DOM 收到 `mousemove` 時才重新判斷滑鼠是否在角色身上並切換滑鼠穿透。
  但 Windows 在滑鼠完全靜止時不會送出移動事件，所以「角色自己走到游標底下」、「視窗被主程序搬動（跟隨滑鼠、螢幕邊緣、彈跳）」、
  以及「剛切換穿透狀態」這幾種情況，視窗會停在穿透狀態，游標明明在角色身上卻點不到，要晃一下滑鼠才恢復。
  現在主程序以 50ms 的間隔用 `GetCursorPos` 讀取游標位置，換算成視窗座標後推送到渲染器（只在位置變動時傳送），
  穿透狀態改由「游標在哪裡」決定，不再依賴滑鼠事件。
- **角色輪廓與手腳常常判成空白處**：命中判斷原本只取 1 個像素、透明度門檻 24，外框像素與細手臂容易被誤判成透明。
  現在改為在周圍 ±2 像素範圍取樣、門檻降到 8，並把整張畫布的座標換算回精靈像素，讓角色站姿、手腳、輪廓都能正確點到。
- **拖曳中途把游標甩出視窗會卡住拖曳狀態**：放開滑鼠時若游標已經離開視窗，渲染器收不到 `mouseup`，角色會一直黏在游標上。
  主程序在拖曳時會用 `GetAsyncKeyState` 檢查左鍵是否仍按住，一旦放開就主動結束拖曳並送出 `pet:dragEnd`；拖曳結束時拖曳鎖定也會正確解除。

### Changed

- **移除 Discord 自訂 Application ID 設定**：設定中心的 Discord 頁面不再顯示 Application ID 輸入欄位，
  程式固定使用內建的 `1578623709843824772`（`src/settings.js` 的 `DISCORD_APP_ID`）。舊設定檔中的自訂值在載入時會被覆寫，
  避免使用者填錯 ID 後 Discord 連不上或顯示成別人的應用程式。

### Tests

- 新增測項「游標推送切換滑鼠穿透（不需滑鼠移動）」與「拖曳結束事件會解除拖曳鎖定」，Discord 設定測試改為驗證自訂 ID 會被忽略。
  測試總數 **49 項全部通過**（dev 與打包版）。
- 用真實滑鼠位置（`SetCursorPos`，完全不產生滑鼠移動事件）驗證：游標在角色身上時視窗為 `WS_EX_TRANSPARENT = false`（可點擊），
  游標在角色外或透明處時為 `true`（穿透），結果全部符合預期。

## [1.3.2] - 2026-12-05

### Fixed

- **Skin 匯入在免安裝版完全不能用**：舊版會呼叫 `tools/build_one.py`，但打包設定只包含 `src/`、`assets/` 與 `package.json`，`tools/` 根本不在 exe 裡，
  按下「匯入 Minecraft Skin」只會得到「找不到 tools/build_one.py」。現在改成內建的純 JavaScript 建置器（`src/character-builder/`），在 Worker 中
  產生角色包，免安裝版不需安裝 Python、Pillow、numpy 也能匯入。
- 角色包原本寫進 `assets/characters/`，打包後是 asar 內的唯讀路徑（免安裝版則解壓到暫存資料夾，關掉就消失）。現在使用者角色一律存到
  `%APPDATA%\amon-desktop-pet\characters\<id>\`，與內建角色一起列出（同 ID 以使用者版本優先），重新啟動後仍在。
- 匯入失敗（例如 Skin 尺寸不支援）時會清掉半成品資料夾，不再留下壞掉的角色。
- 「開啟素材資料夾」與系統匣選單改為開啟使用者角色目錄。

### Changed

- 匯入過程顯示百分比進度與完成秒數（19 組動作、57 張圖集，約 1.5–2.5 秒），完成後自動切換角色。
- `tools/petrender/` 的 Python 管線保留為參考實作與文件圖產生器，輸出與新 JS 建置器逐位元一致（cell 128×160、anchor 60.3/136.1）。

### Tests

- 新增「Skin 匯入（內建 JS 建置器）」、「不支援的 Skin 尺寸會被拒絕」與「Skin 匯入端到端（走正式匯入流程）」三項，
  測試總數 **47 項全部通過**（dev 版）。

## [1.3.1] - 2026-12-05

### Fixed

- 修正從設定中心、系統匣或匯入設定切換角色時，桌寵沒有重新載入新角色素材的問題；現在會同步視窗大小、推送 `pet:character` 並重建系統匣選單。
- 修正角色切換後設定視窗仍顯示舊角色的問題（統一走 `updateSettings`，補送 `settings:changed`）。
- 修正匯入含不存在 `characterId` 的設定檔後，桌寵渲染器載入失敗的問題；不存在的角色會退回第一個角色。
- 修正「恢復預設值」後桌寵留在原位置的問題，重設後會移回預設位置。
- 修正重新掃描角色後，若目前角色已被刪除，設定檔沒有同步更新的問題。
- 自動隱藏（全螢幕／鎖定／指定程式）期間，「顯示桌寵」按鈕會停用並提示原因，不再出現按了沒反應的狀況。
- Skin 匯入找不到預設 Python 路徑時，改用系統 PATH 中的 `python`。

### Tests

- 新增「角色切換即時套用」與「非法角色 ID 自動回退」兩項，測試總數 **44 項全部通過**。

## [1.3.0] - 2026-12-05

### Added

- **設定中心全面重做**（`src/renderer/settings.html/css/js`）：Premium Dark 深色介面，左側固定 Sidebar 與 11 個分類（總覽、桌寵設定、動畫管理、互動系統、自主行為、桌面感知、外觀、音效、Discord、進階設定、關於），底部狀態列顯示版本、Amon Studio 與即時運作狀態。
- 總覽頁：角色預覽（實際精靈圖逐格播放）、目前動畫、陪伴時間、Discord 狀態、桌面位置、隱藏原因、快速暫停／顯示、揮手／跳舞、常用設定入口；資料全部來自主程序的實際狀態。
- 新設定欄位（設定檔 v3）：`opacity`、`clickAction`、`doubleClickAction`、`dragPhysics`、`mouseLook`、`autoSleep`、`soundEnabled`、`masterVolume`、`lowPowerMode`、`launchAtLogin`、`discordDetails`、`discordState`、`discordLargeImage`、`discordSmallImage`，含型別驗證與數值夾限。
- 合成音效：以 Web Audio 即時合成點擊、揮手、跳舞、落地、睡覺五種短音，音量與開關即時套用。
- 開機啟動（`app.setLoginItemSettings`）、設定匯出／匯入（JSON，含版本與時間）、恢復預設值、設定檔資料夾、角色素材重新掃描。
- Skin 匯入：在設定中心選擇 Minecraft Skin PNG，背景執行 `tools/build_one.py` 產生角色包並自動切換，不阻塞介面。
- 動畫列表即時預覽（19 組動作）、音效試聽、多螢幕清單與「移到此螢幕」、低效能模式、視窗透明度、快速暫停。
- Discord 活動文字與圖片 key 可在設定中心調整；State 留空時仍依桌寵狀態自動切換。
- 開發鉤子 `PET_UI_TEST`：自動點擊 11 個頁面與控制項並驗證真實設定寫入。

### Changed

- 角色「紅衣少年」改名為「阿孟」，「Q 版」為「阿孟（Q 版）」。
- 跟隨滑鼠行為重寫：280px 死區、停在游標前 130px、目標移動超過 220px 才改向、游標壓在角色上時停下、每次停下有 1.6–2.5 秒冷卻，走動中不再左右抖動。
- 點擊與雙擊反應改為可設定；拖曳物理可關閉（關閉後放開直接站好）。
- 滑鼠靠近時角色會依游標方向轉頭並微微傾身；游標輪詢只在「滑鼠靠近反應」或「跟隨滑鼠」開啟時執行。
- 自動睡眠：打瞌睡滿 2 分鐘後才進入熟睡，重新操作即醒來。
- 低效能模式：渲染上限 15 FPS、DPI 固定為 1。
- 版本升為 1.3.0。

### Fixed

- 修正跟隨滑鼠「太黏、太遠、左右擺動」的問題。
- 修正設定中心淺色介面在 Windows 深色模式下的閱讀性問題。
- 修正 Discord 連線狀態在設定視窗開啟後沒有即時更新的問題（執行狀態輪詢同步）。

### Tests

- 自動化測試擴充至 42 項，全部通過；新增設定驗證、透明度、快速暫停、顯示／隱藏、低效能模式、音效與點擊設定共 7 項。

## [1.2.0] - 2026-12-05

### Added

- **Discord Rich Presence**（`src/discord.js`）：以 Discord 官方文件所述的「免驗證本機 RPC」與執行中的 Discord 桌面版通訊，不需登入、Bot Token 或 OAuth，不使用已棄用的 `discord-rpc` 套件。
- 活動內容：Details「陪伴你的桌面小夥伴」、State 依狀態切換、活動持續時間、大圖 `amon_pet`、小圖 `amon_icon`。
- 六種狀態同步：正在桌面休息、正在桌面散步、正在睡覺、心情很好、正在跳舞、正在和主人互動；狀態改變才更新，最多每 15 秒一次。
- 自動連線與斷線重連：依 3/5/10/20/30 秒退避重試；Discord 重新開啟後自動恢復活動。
- 設定中心新增「Discord 整合」頁：啟用開關、Application ID、自動連線、顯示持續時間、連線狀態、目前活動、活動時間、測試連線、重新連線、清除活動。
- 設定欄位 `discordEnabled`、`discordAppId`、`discordAutoConnect`、`discordShowElapsed`，寫入原有 JSON 設定檔。
- 系統匣新增「Discord Rich Presence」開關。
- 測試工具：`tools/discord-check.js`（對真實 Discord 驗證六種活動）、`tools/discord-reconnect-test.js`（模擬 Discord 關閉與重啟）。
- 文件：`docs/06-discord-rich-presence.md`。

### Changed

- 桌寵渲染器在動作或互動狀態改變時，透過 `pet:state` 回報主程序，作為 Discord 活動來源。
- 版本升為 1.2.0。

### Fixed

- 修正啟動時重複建立 RPC 連線的問題（加入 `connecting` 狀態防護）。
- 修正管道掃描失敗時誤觸重試計時器的問題。

### Notes

- Discord Social SDK 目前只有 C/C++/C#/Unity 綁定，沒有 JavaScript 版；本專案為 Electron，故直接實作官方 RPC 傳輸。
- 活動圖片需在 Discord 開發者入口上傳 `amon_pet` 與 `amon_icon` 兩個 key，未上傳時活動仍可顯示，只是沒有圖片。
- 隱私：只傳送 Application ID、固定文字、圖片 key 與行程 ID，不讀取好友或訊息。

## [1.1.0] - 2026-12-05

### Added

- **桌面感知服務**（`src/awareness.js`）：單一 1 秒輪詢迴圈，整合全螢幕偵測、前景視窗、鎖定／睡眠事件、滑鼠閒置與螢幕熱插拔；鎖定或睡眠時停止輪詢以釋放資源。
- **Win32 唯讀探針**（`src/winapi.js`，koffi）：取得前景視窗矩形、行程執行檔名、視窗類別與所在螢幕，用於全螢幕判定與「指定程式自動隱藏」；不讀取視窗標題、不擷取畫面。
- **可見性決策**：以 `hiddenReasons` 集合合併多種隱藏原因（全螢幕／鎖定／指定程式／睡眠），任一成立即隱藏，全部解除才恢復，避免互相覆蓋。
- **多螢幕支援**：監聽 `display-added` / `display-removed` / `display-metrics-changed`，支援跨螢幕拖曳、走路撞邊緣換螢幕、螢幕移除後夾回工作區，系統匣可指定移動到哪顆螢幕。
- **12 組新動作**：Wave、Dance、Run、Crouch、Yawn、LookAround、Stretch、Fall、Recover、Peek、SitEdge、SleepDeep，加上原有 7 組共 19 組；新增哈欠臉、睡臉、閉眼貼圖。
- **動畫優先級系統**（`src/renderer/clips.js`）：每組動作有 `priority`、`loop`、`interruptible`；低優先動作不搶高優先動作，一次性動作結束後回到被中斷的動作。
- **自主行為引擎**（`src/renderer/behavior.js`）：張望、原地跳、坐下、走到邊緣、揮手、打哈欠、睡覺、伸懶腰、跳舞；每項有冷卻時間，決策間隔以隨機頻率為平均值上下浮動，使用者操作可立即中斷。
- **桌面互動**：滑鼠靠近時轉頭看滑鼠、可選跟隨滑鼠、螢幕左右邊緣停下並探頭／揮手／坐著休息、拖曳搖擺、放開後重力落下。
- **輕量物理**：跳躍與掉落、落地壓縮（squash）、移動慣性、拖曳搖擺，以時間積分實作，無物理引擎。
- **設定中心**（`src/renderer/settings.*`）：桌面感知、動畫、互動與行為、一般四個分類，即時生效並防抖存檔。
- **設定 v2 格式**（`src/settings.js`）：新增感知、動畫、行為相關欄位，含 v1 `sleepAfter` → `idleSeconds` + `idleAction` 遷移。
- **自動化測試**（`src/testkit.js`）：32 項測試，涵蓋感知、動畫切換與中斷、優先級、閒置、螢幕、設定儲存與重載、渲染暫停、截圖輸出。
- **文件**：`docs/03-desktop-awareness.md`、`docs/04-interaction-behavior.md`、動作總覽圖與設定中心截圖。

### Changed

- 素材管線 `anim.py` 改為 19 組動作，`make_test_char.py` 支援全部動作名稱，`build.py` 預覽列同步更新；三個角色包重建為每包 57 張雪碧圖。
- 桌寵渲染器 `pet.js` 重寫為狀態機：集中處理優先級、物理、邊緣互動、滑鼠互動與感知事件，並加入可調 FPS 上限。
- 視窗隱藏時停止 `requestAnimationFrame` 迴圈，CPU 回到接近 0。
- 系統匣選單擴充：動作清單、移動到螢幕、設定中心入口。
- `package.json` 版本升為 1.1.0，新增 `koffi` 依賴與 `npm test`、`build:characters` 指令。

### Fixed

- 修正隱藏後恢復時動畫不繼續的問題（`did-finish-load` 補送 `pet:pause` 狀態）。
- 修正探頭動作回報的位置與實際視窗位置不一致。
- 修正測試截圖使用 `capturePage` 在透明置頂視窗上取得舊畫面的問題，改用 canvas `toDataURL`。
- 修正測試中模擬感知狀態被下一次輪詢覆蓋的問題。
- 修正坐下時鞋子被腿部遮擋，調整腿部外張角度讓正面可看見。
- 修正蹲下與跳舞姿勢的幅度，使輪廓更清楚。

### Notes

- 隱私：不記錄視窗標題、輸入內容或操作歷史，不擷取螢幕，不上傳任何資訊。
- 多螢幕跨螢幕移動需兩顆以上螢幕才能完整驗證；單螢幕環境下相關入口自動停用。
- `koffi` 僅在 Windows 載入，其他平台自動跳過原生探針。

## [1.0.0] - 2026-12-05

### Added

- **Skin UV 解析**：`tools/petrender/skinparse.py`，支援 64×64 Modern Skin，拆解頭、身體、左右手臂、左右腿共 6 部位 × 6 面的 base 與 overlay 圖層。
- **盒模型與骨架**：`tools/petrender/model.py`，可切換 `classic`（1:1 原始比例）與 `chibi`（Q 版大頭）兩種體型，四肢以肩／髖關節為樞軸。
- **正交光線投射渲染器**：`tools/petrender/render.py`，支援 0° / −45° / 180° 三視角、逐面明暗、overlay 外擴與描邊。
- **7 組動作**：待機、走動、揮手、跳躍、睡眠（閉眼）、拖曳、眨眼；每組皆輸出三視角雪碧圖。
- **角色包格式**：`character.json`（cell / anchor / clips / palette），附 `red_boy`、`red_boy_chibi`、`test_slime` 三個角色。
- **桌寵主程式**：Electron 透明無邊框視窗、點擊穿透、拖曳與重力落下、隨機走動、閒置睡眠、對話泡泡、系統匣選單、縮放與角色切換、設定持久化。
- **測試角色**：程序化產生的史萊姆，用於在 Skin 素材完成前先驗證桌寵核心功能。
- **文件**：Skin UV 結構分析、素材管線說明、README 與文件圖表。

### Fixed

- 修正相機垂直軸換算遺漏畫面高度，導致模型只渲染出局部。
- 修正手臂旋轉樞軸位置，抬臂時不再與身體脫離。
- 修正氣泡為絕對定位時寬度被壓縮而換行的問題。
- 修正切換角色後因視窗高度改變而誤觸掉落動畫。
- 修正走動目標被螢幕邊界夾住時距離過短、幾乎不移動的問題。

### Notes

- 第二層（overlay）僅頭部有內容，與底層同為髮色，渲染後主要改變輪廓而非顏色。
- 側面採用 −45° 3/4 視角，避免純 90° 側面因模型厚度只有 4 texel 而顯得過窄。
