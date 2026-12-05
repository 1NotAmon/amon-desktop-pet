# 06 · Discord Rich Presence 整合

v1.2 加入 Discord Rich Presence：啟動桌寵後，Discord 個人檔案會顯示「正在遊玩 Amon Desktop Pet」，並隨角色的動作切換活動文字。

![Discord 整合設定頁](images/settings_discord.png)

## 1. 為什麼選這條路

| 方案 | 結論 |
|---|---|
| `discord-rpc`（舊官方 JS 套件） | **已棄用**，不採用 |
| Discord Social SDK（現行官方） | 只有 C / C++ / C# / Unity 綁定，沒有 JavaScript 版本；本專案是 Electron + JavaScript，無法直接使用 |
| 官方文件「Rich Presence without authentication」 | **採用**。直接與執行中的 Discord 桌面版透過本機 RPC 溝通，不需登入、Bot Token 或 OAuth |

Discord 官方文件（Social SDK → Setting Rich Presence）明確寫道：Rich Presence 可以「透過直接與執行中的 Discord 用戶端 RPC 通訊」設定，不需要驗證，唯一要求是桌面版有在執行，且應用程式已在 Discord 註冊並有 Application ID。這正是 Social SDK 內部對桌面版使用的傳輸方式，因此本專案自行實作這個小型、有公開文件（RPC 文件）的框架協定，而不是依賴已退役的套件。

> 需求原本提到「C# / .NET WPF」，但本專案是 Electron（JavaScript），沒有 C# 執行環境；因此改以同一個官方 RPC 傳輸在 Node/Electron 實作，功能與 Social SDK 的免驗證 Rich Presence 等價。

## 2. 協定實作（`src/discord.js`）

```
frame = int32 op | int32 length | JSON payload        (little endian)

op 0 HANDSHAKE   {v:1, client_id}
op 1 FRAME       {cmd:'SET_ACTIVITY', args:{pid, activity}, nonce}
op 2 CLOSE       op 3 PING   op 4 PONG
```

連線流程：

1. 依序嘗試 `\\.\pipe\discord-ipc-0` … `discord-ipc-9`（Discord 會依同時開啟的用戶端數量選用不同編號）。
2. 連上後送出 HANDSHAKE，等待 `READY`（含使用者名稱與 id），8 秒沒回應視為失敗。
3. 之後用 `SET_ACTIVITY` 更新活動；`activity: null` 清除活動。
4. 讀取時處理分片（TCP 風格串流），以 8 byte 標頭長度切出完整 JSON。

## 3. 活動內容

| 欄位 | 值 |
|---|---|
| 活動名稱（第一行） | 由 Discord 應用程式名稱決定，請在開發者入口命名為 **Amon Desktop Pet** |
| Details | 陪伴你的桌面小夥伴 |
| State | 依桌寵狀態切換（見下表） |
| 大圖 | `amon_pet`（large_text：Amon Desktop Pet） |
| 小圖 | `amon_icon`（small_text：Amon） |
| 時間 | 設定 `timestamps.start`，顯示活動持續時間（可關閉） |

圖片 key 必須在 Discord 開發者入口 → Rich Presence → Art Assets 上傳（建議 1024×1024），key 會自動轉小寫；未上傳時活動仍會顯示，只是沒有圖片。

v1.3 起，Details、State、大圖與小圖 key 都可以在設定中心修改（`discordDetails`、`discordState`、`discordLargeImage`、`discordSmallImage`）。State 留空時仍依桌寵狀態自動切換；小圖 key 留空則不顯示小圖。修改後會立即以 `force` 推送一次活動。

## 4. 狀態對應

| 桌寵動作（clip） | Discord 狀態 |
|---|---|
| idle、lookaround、sit、crouch、yawn、stretch | 正在桌面休息 |
| walk、run | 正在桌面散步 |
| sleep、sleepdeep | 正在睡覺 |
| happy（點擊反應） | 心情很好 |
| dance | 正在跳舞 |
| drag、fall、recover，或使用者觸發的 wave／peek | 正在和主人互動 |

對應邏輯是純函式 `moodFor(clip, interacting)`，渲染器每次 clip 改變時透過 `pet:state` 回報 `{clip, interacting}`（`interacting` = 拖曳中或 3.5 秒內有互動）。

## 5. 更新頻率

- 狀態改變才送出，且**最多每 15 秒更新一次**（`MIN_UPDATE_MS`），中間的變化合併成「待送活動」，時間到再送最後一個狀態。
- 連線成功、重新連線、按下「測試連線」時會強制立即送一次。
- 清除活動（停用、結束程式）不受節流限制。

## 6. 例外處理

| 情況 | 行為 |
|---|---|
| Discord 沒有開啟 | 找不到任何管道 → 狀態顯示「連線失敗：找不到執行中的 Discord」，依 3/5/10/20/30 秒退避重試，程式照常運作 |
| Discord 中途關閉 | socket 關閉 → 活動清除（Discord 端自然消失）、狀態改為錯誤並自動重試 |
| Discord 重新開啟 | 重試迴圈找到管道 → READY → 自動推送目前活動 |
| 使用者停用 Rich Presence | 立即清除活動並斷線，不再重試 |
| 程式結束 | `before-quit` 呼叫 `destroy()`：送出 `activity: null` 後關閉 socket |
| 握手逾時 | 8 秒沒有 READY → 斷線並重試 |

所有錯誤都只記錄在狀態與日誌，不會拋出到主程序，也不會讓桌寵崩潰。

## 7. 隱私

只傳送：Application ID、固定的活動文字、兩個圖片 key、行程 ID。
不要求 Discord 密碼、Bot Token 或 OAuth；不讀取好友、頻道、訊息；不連上任何第三方伺服器。所有通訊都只在使用者電腦上的命名管道內。

## 8. 設定與測試

設定欄位（存於 `pet-settings.json`）：`discordEnabled`、`discordAppId`、`discordAutoConnect`、`discordShowElapsed`、`discordDetails`、`discordState`、`discordLargeImage`、`discordSmallImage`。

- `npm test` 內含 4 項 Discord 測項：狀態映射、設定儲存與重載、真實連線與活動同步、停用時清除與重新連線（Discord 未執行時標記 skipped）。
- `node tools/discord-check.js 1578623709843824772`：對真實 Discord 依序推送六種狀態，確認沒有 ERROR 框架。
- `node tools/discord-reconnect-test.js`：用模擬的 Discord 管道（index 7）驗證「關閉 → 停止活動 → 重新開啟 → 自動重連 → 結束時清除」。
