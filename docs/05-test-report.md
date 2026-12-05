# 05 · 測試報告（v1.1 – v1.3.3）

測試環境：Windows 11（10.0.26300），單螢幕 1920×1080（工作區 1920×1032，縮放 100%），
Electron 33.4.11，Node 18+，`koffi` 原生探針可用。

## 1. 自動化測試（`npm test`）

執行方式：`electron . --test --software`，由 `src/testkit.js` 驅動，結果寫入 `test-shots/test-report.json`。

**結果：49 passed, 0 failed**（v1.1 的 32 項 + v1.2 的 4 項 Discord + v1.3 的 8 項設定與角色測項 + v1.3.2 的 3 項 Skin 建置器測項 + v1.3.3 的 2 項滑鼠測項；另以 `PET_UI_TEST` 驗證 11 頁 UI 互動）。

| # | 測項 | 驗證內容 | 結果 |
|---|---|---|---|
| 1 | 真實桌面感知（Win32 探針） | 原生探針可用，全螢幕狀態與桌寵可見性一致 | PASS |
| 2 | 啟動後顯示桌寵 | 視窗可見、動作為 `idle` | PASS |
| 3–16 | 14 組動畫逐一播放 | wave、dance、sit、sleepdeep、peek、yawn、stretch、lookaround、crouch、recover、happy、sitedge、sleep、fall | PASS |
| 17 | 奔跑動作 | walk 剪輯 + 視窗水平移動 | PASS |
| 18 | 一次性動畫結束後回到待機 | 揮手播完回到 `idle` | PASS |
| 19 | 動畫優先級 | 跳舞中，低優先的哈欠／跳躍無法中斷 | PASS |
| 20 | 閒置動作與喚醒 | 閒置觸發睡覺，使用者回來後醒來 | PASS |
| 21 | 全螢幕時自動隱藏 / 恢復 | 隱藏 + 渲染暫停，離開後恢復 | PASS |
| 22 | 鎖定畫面時隱藏 / 解鎖恢復 | 隱藏與恢復 | PASS |
| 23 | 睡眠時暫停動畫 | `suspend` 暫停、`resume` 恢復 | PASS |
| 24 | 指定程式隱藏清單 | `notepad.exe` 在前景時隱藏，離開後恢復 | PASS |
| 25 | 螢幕變更後夾回工作區 | 角色移到工作區外後自動夾回 | PASS |
| 26 | 多螢幕查詢與跨螢幕移動 API | 單螢幕時 `nextDisplay` 正確回傳 `null` | PASS |
| 27 | 邊緣探頭 | 視窗移出螢幕邊緣再歸位 | PASS |
| 28 | 設定儲存與重新載入 | 寫入磁碟後重新載入，24 個欄位一致 | PASS |
| 29 | 設定即時套用到渲染器 | 修改 FPS 後渲染器立即套用 | PASS |
| 30 | 自主行為引擎 | 在關閉外部干擾下自主觸發動作 | PASS |
| 31 | 自主行為可被使用者中斷 | 使用者點擊後立即切換為跳躍 | PASS |
| 32 | 隱藏時停止渲染 | `requestAnimationFrame` 已取消 | PASS |
| 33 | Discord 狀態映射 | idle / walk / sleep / happy / dance / interaction 對應正確 | PASS |
| 34 | Discord 設定儲存與重新載入 | 開關與自動連線寫入並讀回；自訂 Application ID 會被內建值覆寫 | PASS |
| 35 | Discord 連線與活動同步 | 真實 Discord READY，跳舞時活動為「正在跳舞」 | PASS |
| 36 | Discord 停用時清除活動與斷線 | 停用後斷線且無活動，重新啟用後自動重連 | PASS |

### v1.3 新增測項

| # | 測項 | 驗證內容 | 結果 |
|---|---|---|---|
| 37 | v1.3 設定欄位驗證（sanitize） | 透明度／音量夾限、非法動作退回預設、圖片 key 過濾、文字去空白、布林轉型 | PASS |
| 38 | 透明度即時套用到桌寵視窗 | `BrowserWindow.getOpacity()` 與渲染器設定同步 | PASS |
| 39 | 快速暫停 / 恢復 | 暫停時渲染停止、視窗仍可見；恢復後迴圈重啟 | PASS |
| 40 | 顯示 / 隱藏桌寵（使用者） | 使用者隱藏後視窗消失，恢復後重新顯示 | PASS |
| 41 | 低效能模式限制 FPS 與 DPI | `S.dpr === 1`，關閉後恢復 | PASS |
| 42 | 音效與點擊反應設定 | 音量與點擊動作推送到渲染器、`pet:sfx` 不報錯 | PASS |
| 43 | 角色切換即時套用 | 切換角色後視窗尺寸、`pet:character`、系統匣選單同步更新 | PASS |
| 44 | 非法角色 ID 自動回退 | 不存在的 `characterId` 退回第一個角色 | PASS |
| 45 | Skin 匯入（內建 JS 建置器） | 64×64 Skin → cell 128×160、57 張圖集，約 1.5 秒 | PASS |
| 46 | 不支援的 Skin 尺寸會被拒絕 | 32×32 拋出「不支援的 Skin 尺寸」，不留檔案 | PASS |
| 47 | Skin 匯入端到端 | 走正式 `importSkinFile()`：建置到使用者目錄、切換角色、寫入設定、57 組動作 | PASS |

### v1.3.3 新增測項

| # | 測項 | 驗證內容 | 結果 |
|---|---|---|---|
| 48 | 游標推送切換滑鼠穿透（不需滑鼠移動） | 主程序推送游標位置後，透明處與視窗外為穿透、角色不透明像素為可點擊 | PASS |
| 49 | 拖曳結束事件會解除拖曳鎖定 | 收到 `pet:dragEnd` 後 `dragging` 回到 `false`，之後仍可正常點擊 | PASS |

| UI | 設定中心互動（`PET_UI_TEST`） | 11 頁切換、開關、滑桿、下拉、文字、音效試聽、動畫預覽全部寫入真實設定 | PASS |

> 測項 1 的日誌中可能出現 `fullscreen=true app=petitplanet.exe`：那是執行測試時使用者桌面上真實的全螢幕程式，桌寵正確地保持隱藏，測試比對的是「感知狀態與可見性一致」，因此仍為 PASS。

截圖：`test-shots/01-idle.png`、`02-dance.png`、`02-peek.png`、`02-sitedge.png`、`02-sleepdeep.png`、`03-sleep.png`、`04-peek.png`、`05-final.png`。

## 2. 長時間執行穩定度

執行方式：`PET_SOAK=600`（10 分鐘），每 30 秒以 `app.getAppMetrics()` 取樣，
期間每 25 秒隨機觸發一次動作（含走動、跳舞、睡覺等），模擬正常使用。

| 指標 | 結果 |
|---|---|
| CPU 使用率 | 最低 0%，最高 1.5%，平均 **0.9%** |
| 記憶體 | 起始 297MB → 第 4.5 分鐘 315MB → 之後穩定於 312–314MB |
| 記憶體成長 | 前段 16.6MB 為快取暖機，之後 5.5 分鐘無持續上升（無洩漏跡象） |
| 程序 | 10 分鐘後正常退出，無錯誤訊息 |

原始資料：`test-shots/soak.json`。

## 3. 打包驗證

| 產物 | 結果 |
|---|---|
| `dist/win-unpacked/Amon Desktop Pet.exe` | 啟動正常，自我測試 49/49 |
| `dist/Amon-DesktopPet-1.3.3.exe`（portable） | 解壓啟動正常，自我測試 49/49 |

### 3-3. 真實滑鼠點擊驗證（v1.3.3）

用 `SetCursorPos` 直接移動實體游標（**不產生任何滑鼠移動事件**，模擬「滑鼠靜止、角色走過來」的情境），
再以 `GetWindowLongPtr(GWL_EXSTYLE)` 檢查 `WS_EX_TRANSPARENT` 位元：

| 游標位置 | 預期 | 結果 |
|---|---|---|
| 角色身上（不透明像素） | 可點擊（`WS_EX_TRANSPARENT` 關閉） | PASS |
| 角色周圍透明處 | 穿透 | PASS |
| 視窗外（螢幕角落） | 穿透 | PASS |

### 3-2. 設定中心驗證（v1.3）

| 項目 | 方式 | 結果 |
|---|---|---|
| 11 個頁面可切換 | `PET_UI_TEST` 依序點擊 Sidebar | PASS |
| 開關／滑桿／下拉／文字 | 點擊後讀取主程序設定值 | PASS（置頂、縮放、透明度、Discord 文字、閒置動作） |
| 即時生效 | 透明度套用到視窗、音量與動作推送到渲染器 | PASS |
| 保存與重啟 | 設定檔為 v3，重新啟動後欄位保留 | PASS |
| 版面 | 各頁截圖（`test-shots/settings_*.png`），內容可捲動不被裁切 | PASS |
| 桌寵不卡頓 | 測試期間無渲染器錯誤，隱藏時仍停止渲染 | PASS |

## 3-1. Discord 實機驗證（v1.2）

| 驗證項目 | 方式 | 結果 |
|---|---|---|
| Discord 顯示正在遊玩 Amon Desktop Pet | 使用者開啟個人檔案卡片 | 通過 |
| 活動圖片（`amon_pet` / `amon_icon`） | 使用者目視 | 通過 |
| 活動文字（Details / State） | 使用者目視 | 通過 |
| 狀態同步 | 自動化測項 35（跳舞 → 正在跳舞） | 通過 |
| 關閉桌寵後清除活動 | 桌寵 12 秒後正常結束，使用者確認活動消失 | 通過 |
| Discord 重新啟動後重連 | 使用者完全關閉並重啟 Discord，程式日誌 `connected → disconnected → connected`，活動在 30 秒內回來 | 通過 |
| 模擬 Discord 關閉／重啟 | `tools/discord-reconnect-test.js`（模擬管道 index 7） | PASS |

打包過程注意事項：

- electron-builder 解壓 `winCodeSign` 時需要建立 macOS 符號連結，一般使用者權限會失敗。
  解法是先以 7-Zip 的 `-snld` 參數手動解壓到 `.tmp/eb-cache/winCodeSign/winCodeSign-2.6.0`，再重新執行打包。
- 未設定程式碼簽章憑證，因此 exe 未簽章，首次執行會出現 SmartScreen 提示（「更多資訊 → 仍要執行」）。

## 4. 未能在本機完整驗證的項目

| 項目 | 原因 | 目前做法 |
|---|---|---|
| 多螢幕跨螢幕移動 | 測試機只有一顆螢幕 | 程式邏輯完成，API 在單螢幕下正確回傳 `null`；選單項目自動停用 |
| 真實全螢幕遊戲的隱藏 | 測試時桌面上剛好有全螢幕程式，已驗證隱藏行為 | 已由測項 1 與 21 覆蓋（模擬 + 真實探針） |
| 真實鎖定畫面 | 自動化無法鎖定使用者的工作階段 | 以 `powerMonitor` 事件 + `simulate({locked:true})` 驗證流程 |
| 不同 DPI 縮放 | 測試機為 100% 縮放 | 座標全部使用 DIP，`scaleFactor` 只做顯示；建議在 125%/150% 螢幕上再確認 |
