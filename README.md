# Amon Desktop Pet

把一張 64×64 的 Minecraft Skin 變成會在你桌面上走動、跳舞、打瞌睡的 2D 桌寵。
v1.1 加入**桌面感知**（全螢幕 / 鎖定 / 閒置 / 多螢幕）、**19 組動畫**、**桌面互動與輕量物理**、**自主行為引擎**與**設定中心**。
v1.2 加入 **Discord Rich Presence**：在 Discord 個人檔案顯示「正在遊玩 Amon Desktop Pet」，並隨角色狀態切換。
v1.3 把**設定中心重做成深色桌面軟體介面**（11 個分類、全部接真實設定），加入合成音效、透明度、開機啟動與 Skin 匯入，並重寫跟隨滑鼠行為。

![桌寵示意](docs/images/app_screenshot.png)

**桌寵圖片不是把 Skin 貼圖直接放大。** 素材管線會先解析 Skin 的 UV 展開結構，把 6 個身體部位、每個部位的 6 個面（含第二層 overlay）重新貼回盒模型，再用正交光線投射渲染成正／側／背三視圖的精靈圖。三個視角都來自同一個模型，所以外觀一定一致，原始配色、服裝與五官完全保留。

![三視圖：正面 / 3/4 側面 / 背面](docs/images/turnaround.png)

![v1.1 全部動作](docs/images/v11_animations_red_boy.png)

---

## 功能總覽

### 桌面感知 Desktop Awareness

| 能力 | 做法 |
|---|---|
| 全螢幕偵測 | 每秒讀取一次前景視窗矩形，與該視窗所在螢幕的實體邊界比對（容差 2px），全螢幕時自動隱藏、離開後自動恢復 |
| 前景視窗感知 | 只讀取**執行檔名稱**與視窗類別；可在設定中列出要自動隱藏的程式（例如 `powerpnt.exe`） |
| 螢幕鎖定 | 監聽 `powerMonitor` 的 `lock-screen` / `unlock-screen`，鎖定時隱藏、解鎖後恢復 |
| 睡眠 | 監聽 `suspend` / `resume`，睡眠期間停止渲染迴圈 |
| 滑鼠閒置 | 使用 `powerMonitor.getSystemIdleTime()`（系統閒置秒數），不記錄任何按鍵或內容；閒置時間與閒置動作（坐下／打哈欠／睡覺／熟睡）皆可設定 |
| 多螢幕 | 監聽 `display-added` / `display-removed` / `display-metrics-changed`；拖曳可跨螢幕，螢幕被移除時自動夾回工作區，系統匣可指定移到哪個螢幕，走路撞到螢幕邊緣可走到隔壁螢幕 |

> 隱私：不記錄視窗標題、不記錄輸入內容、不擷取螢幕畫面、不上傳任何資訊。Win32 呼叫只讀取視窗矩形、行程執行檔名與視窗類別。

### 動畫 Animation

19 組動作，全部由同一份角色素材渲染，不會改變服裝、顏色或比例：

`idle` 待機、`blink` 眨眼、`walk` 走動、`run` 奔跑、`crouch` 蹲下、`lookaround` 四處張望、
`peek` 探頭、`sit` 坐下、`sitedge` 坐在螢幕邊緣、`sleep` 打瞌睡、`sleepdeep` 熟睡、
`yawn` 打哈欠、`stretch` 伸懶腰、`wave` 揮手、`dance` 跳舞、`happy` 跳躍、
`fall` 掉落、`recover` 爬起來、`drag` 被拖曳。

**優先級**（數字越大越優先，見 `src/renderer/clips.js`）：

```
drag 95 > fall 80 > recover 75 > happy 40 > wave/dance 30 > stretch 25 > yawn 24
> peek 22 > crouch 20 > run 18 > walk 16 > lookaround 14 > sitedge 12 > sit 10
> sleep/sleepdeep 8 > blink 6 > idle 0
```

低優先動作不會打斷高優先動作；一次性動作播完會回到被它打斷的動作（例如揮手完繼續走路），沒有可返回的動作時回到 `idle`。

### 桌面互動 Interaction

- **自由移動**：在目前螢幕的工作區內走動，不會走出可見範圍，也不會蓋住工作列。
- **螢幕邊緣**：靠近左右邊緣會停下，隨機探頭、揮手或坐在邊緣休息；探頭時視窗會微微移出螢幕再歸位。
- **滑鼠**：點擊與雙擊的反應可在設定中心選擇（跳一下／揮手／跳舞／無反應）；右鍵＝選單；拖曳＝抓起來（放開後受重力落下並彈跳，可關閉）。游標靠近時會轉頭並微微傾身；開啟「跟隨滑鼠」後，游標停留時才慢慢走過去，停在游標前約 130px，不會黏著或左右抖動。
- **輕量物理**：跳躍／掉落、落地壓縮（squash）、移動慣性、拖曳搖擺，全部用時間積分計算，沒有物理引擎、沒有額外計時器。

### 自主行為 Behavior Engine

角色會自己四處張望、原地跳、坐下休息、走到螢幕邊緣、揮手、打哈欠、睡覺、伸懶腰、跳舞。
每個動作都有**冷卻時間**，決策間隔以「隨機動畫頻率」為平均值上下浮動，**使用者操作永遠優先**（拖曳、點擊、選單動作會立刻中斷自主行為）。

### 設定中心 Settings

![設定中心](docs/images/settings_overview.png)

系統匣 →「設定中心…」。v1.3 改為深色桌面軟體介面：左側固定 Sidebar、右側內容卡片、底部狀態列，11 個分類：

| 分類 | 內容 |
|---|---|
| 總覽 | 桌寵狀態、角色預覽、目前動畫、陪伴時間、Discord 狀態、桌面位置、快速暫停／顯示、常用設定入口 |
| 桌寵設定 | 顯示開關、永遠置頂、縮放、透明度、滑鼠穿透、視窗焦點、回到桌面底部／中央、移動到螢幕 |
| 動畫管理 | 動畫速度、FPS 限制、隨機動畫開關、自主動作頻率、19 組動作即時預覽 |
| 互動系統 | 點擊反應、雙擊行為、拖曳物理、滑鼠靠近反應、跟隨滑鼠、邊緣互動、說話泡泡、試播按鈕 |
| 自主行為 | 自主行為總開關、自主移動、自動休息、自動睡眠、邊緣互動、閒置時間／動作、隨機動作頻率 |
| 桌面感知 | 全螢幕／鎖定／睡眠狀態、自動隱藏開關、閒置偵測、指定程式排除清單、多螢幕清單、模擬測試 |
| 外觀 | 角色預覽、大小、透明度、角色切換、Skin 匯入、重新掃描素材、開啟素材資料夾 |
| 音效 | 音效開關、主音量、五種合成音效試聽 |
| Discord | Rich Presence 開關、連線狀態、活動文字、圖片 Asset Key、自動重連、測試／重連／清除（Application ID 已內建，不再需要設定） |
| 進階設定 | 低效能模式、FPS 上限、開機啟動、設定檔位置、匯出／匯入／重設、執行環境版本 |
| 關於 | 版本、Amon Studio、更新資訊、實際使用的開源授權 |

所有控制項都連到真實設定，**即時生效**並寫入 `%APPDATA%\amon-desktop-pet\pet-settings.json`（防抖 250ms 存檔），重新啟動後保留。
設定檔為 v3 格式；v1.0 的 `sleepAfter` 會自動遷移成 `idleSeconds` + `idleAction`。
Skin 匯入由內建的 JavaScript 建置器（`src/character-builder/`）在 Worker 中產生角色包，**不需要 Python**，
免安裝版也能直接用；進度會顯示在匯入按鈕下方，完成後自動切換角色。
新的角色包存到 `%APPDATA%\amon-desktop-pet\characters\<id>\`（打包後程式目錄是唯讀的，所以使用者角色一律放這裡），
內建的 `assets/characters/` 仍會一起列出，同一 ID 以使用者版本為優先。

### Discord Rich Presence

![Discord 整合](docs/images/settings_discord.png)

啟動桌寵後，Discord 個人檔案會顯示 **正在遊玩 Amon Desktop Pet**：

| 欄位 | 內容 |
|---|---|
| Details | 陪伴你的桌面小夥伴（可在設定中心修改） |
| State | 正在桌面休息 / 正在桌面散步 / 正在睡覺 / 心情很好 / 正在跳舞 / 正在和主人互動 |
| 時間 | 活動持續時間計時器（可關閉） |
| 圖片 | 大圖 `amon_pet`、小圖 `amon_icon`（Key 可修改；State 留空則自動切換） |

實作方式是 Discord 官方文件所述的「免驗證本機 RPC」：直接與執行中的 Discord 桌面版透過命名管道通訊，**不需要登入、Bot Token 或 OAuth**，也不使用已棄用的 `discord-rpc` 套件（Discord Social SDK 只有 C/C++/C#/Unity 綁定，沒有 JavaScript 版）。

使用前請在 [Discord 開發者入口](https://discord.com/developers/applications) 完成兩件事：

1. 應用程式名稱設為 **Amon Desktop Pet**（活動第一行顯示這個名字）。
2. Rich Presence → Art Assets 上傳兩張 1024×1024 圖片，key 為 `amon_pet`（大圖）與 `amon_icon`（小圖）。

Application ID 固定為 `1578623709843824772`（內建在 `src/settings.js`，設定中心不再提供輸入欄位；舊設定檔裡的自訂值會被忽略並覆寫），
這樣就不會因為填錯 ID 導致 Discord 連不上或顯示錯誤的應用程式名稱。
隱私：只傳送應用程式 ID、固定文字、圖片 key 與行程 ID，不讀取好友或訊息。

---

## 快速開始

### 方式 A：免安裝版（Windows）

雙擊 **Amon-DesktopPet-1.3.3.exe**（單一檔案，不需安裝；放在 `dist/`）。

- 第一次執行 Windows SmartScreen 可能提示「Windows 已保護您的電腦」→ 點「更多資訊」→「仍要執行」。
- 圖示會在系統匣（右下角），右鍵可切換角色、大小、動作、設定中心或離開。

### 方式 B：從原始碼執行

需要 Node.js 18 以上。

```bash
npm install
npm start
```

macOS / Linux 若遇到沙箱問題，可改用 `npx electron . --no-sandbox`。
`koffi` 只在 Windows 載入；其他平台會自動跳過原生的前景視窗偵測，其餘功能照常。

### 自我測試

```bash
npm test
```

會實際啟動桌寵，依序驗證 49 項行為（感知、動畫、優先級、閒置、螢幕、設定、自主行為、渲染暫停、Discord、v1.3 新設定、Skin 匯入、游標穿透與拖曳鎖定），
輸出 `test-shots/test-report.json` 與截圖後自動關閉。測試不會建立自己的全螢幕視窗，避免搶走你的焦點。
另有 `PET_UI_TEST=<檔案>` 會自動點擊設定中心每個頁面與控制項，驗證設定真的寫入。

---

## 操作方式

| 操作 | 效果 |
|---|---|
| 左鍵拖曳 | 抓起來移動，放開後受重力落下並彈跳 |
| 左鍵點一下 | 依「點擊反應」設定（預設跳一下 + 說一句話） |
| 雙擊 | 依「雙擊行為」設定（預設揮手） |
| 右鍵 | 開啟系統匣選單 |
| 系統匣 → 角色 | `阿孟` / `阿孟（Q版）` / `測試史萊姆` |
| 系統匣 → 大小 | 1× / 1.5× / 2× / 3× |
| 系統匣 → 動作 | 19 組動作任選 |
| 系統匣 → 移動到螢幕 | 多螢幕時可指定螢幕 |
| 設定中心 | 11 個分類，見上方「設定中心 Settings」 |

---

## 專案結構

```
src/
  main.js               主程序：視窗、系統匣、可見性決策、IPC、多螢幕
  awareness.js          桌面感知服務（全螢幕 / 前景 / 鎖定 / 睡眠 / 閒置 / 螢幕）
  winapi.js             Win32 唯讀綁定（koffi）：前景視窗矩形、行程名、視窗類別
  discord.js            Discord Rich Presence（本機 RPC、免驗證、自動重連）
  settings.js           設定檔 v3、預設值、v1→v3 遷移、驗證、防抖存檔
  preload.js            桌寵 preload（contextBridge）
  preload-settings.js   設定中心 preload
  testkit.js            自動化測試腳本（--test）
  renderer/
    index.html pet.css  桌寵頁面
    clips.js            動畫註冊表（優先級 / 循環 / 標籤）
    sprite.js           角色包載入與精靈播放器
    behavior.js         自主行為引擎（冷卻、隨機間隔、中斷）
    pet.js              狀態機、物理、渲染、滑鼠互動、感知整合
    settings.html/css/js 設定中心介面
  character-builder/    純 JS 角色建置器（Skin 匯入用，免 Python）
    png.js              PNG 解碼／編碼
    skin.js             Skin UV 解析、第二層外觀、表情臉
    model.js            盒模型、比例、關節樞軸
    anim.js             19 組動作
    render.js           正交光柵化、z-buffer、描邊、2× 超取樣
    build.js            輸出雪碧圖與 character.json
    worker.js           Worker 入口（背景建置）
assets/
  skins/                原始 Skin
  characters/           內建角色包（每包 19 動作 × 3 視角雪碧圖 + character.json）
  icons/                圖示
tools/
  petrender/            Python 參考實作（與 character-builder 輸出一致）
  build_characters.py   一鍵重建所有內建角色包
  build_one.py          命令列匯入單一 Skin（開發用）
  make_v11_docs.py      動作總覽圖
  probe_foreground.js   前景視窗診斷
docs/                   設計文件與圖片
test-shots/             測試輸出（報告與截圖）
```

---

## 重建角色素材

一般使用者直接在設定中心「外觀 → Skin 匯入」選 64×64（或舊版 64×32）Skin PNG 就好，幾秒內完成並自動切換角色。

開發時若要重建內建角色包，可以改用 Node 的建置器（不需要 Python）：

```bash
node -e "require('./src/character-builder/build').build('assets/skins/red_boy_skin.png','red_boy','阿孟','chibi','assets/characters/red_boy')"
```

`tools/petrender/` 是等價的 Python 參考實作（`python tools/build_characters.py`、`python tools/make_v11_docs.py red_boy front`），
用於產生文件圖片與交叉驗證；兩邊輸出必須一致。

管線流程：`skin.js`／`skinparse.py`（UV → 每個面貼圖、第二層外觀、眨眼／睡臉／哈欠臉）→ `model.py`（盒模型、比例、關節樞軸）→
`anim.py`（19 組姿勢函式）→ `render.js`／`render.py`（正交光柵化、逐面明暗、外擴、描邊）→
`build.js`／`build.py`（輸出雪碧圖與 `character.json`）。

---

## 效能與安全

- 感知服務只有**一個 1 秒計時器**；鎖定或睡眠時停止輪詢。沒有視窗掛鉤、沒有注入、沒有螢幕擷取。
- 視窗隱藏時渲染迴圈直接停止（`requestAnimationFrame` 取消），CPU 回到接近 0。
- 渲染 FPS 可調（10–60），動畫速度可調（0.5–2.0）。
- 滑鼠點擊穿透使用逐像素 alpha 判斷，透明區域不會擋住底下視窗。
- 所有設定只寫在本機 JSON，不連網。

## 文件

- [01 · Skin UV 結構分析](docs/01-skin-uv-analysis.md)
- [02 · 角色素材管線](docs/02-asset-pipeline.md)
- [03 · 桌面感知系統設計](docs/03-desktop-awareness.md)
- [04 · 互動、動畫優先級與自主行為](docs/04-interaction-behavior.md)
- [05 · v1.1 測試報告](docs/05-test-report.md)
- [06 · Discord Rich Presence](docs/06-discord-rich-presence.md)
- [07 · 設定中心設計](docs/07-settings-center.md)
- [CHANGELOG](CHANGELOG.md)

---

## 已知限制

- 手臂與腿是剛體旋轉（沒有膝蓋／手肘關節），蹲下與坐姿靠身體傾斜與腿部角度模擬。
- 坐在邊緣時腿部向前伸出，正面看會被身體遮住一部分，側面視角較清楚。
- 多螢幕行為需要兩顆以上螢幕才能完整驗證；單螢幕時相關入口會自動停用（選單變灰、`nextDisplay` 回傳 `null`）。
- 全螢幕偵測依賴視窗矩形，極少數使用無邊框但未填滿螢幕的遊戲可能不會被判定為全螢幕（容差 2px）。
- 測試史萊姆是程式化產生的佔位角色，動作為簡化版擠壓動畫。
