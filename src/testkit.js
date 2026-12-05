'use strict';

/**
 * Scripted self-test for Amon Desktop Pet (run with PET_TEST=1 or --test).
 *
 * Drives the real application: awareness simulations, the real Win32 probe,
 * animation switching / interruption / priorities, idle behaviour, display
 * clamping, settings persistence and the behaviour engine.  Writes
 * test-shots/test-report.json plus screenshots and quits.
 *
 * The suite never creates its own fullscreen window (that would steal focus
 * from whatever the user is doing); the real probe is verified against the
 * live desktop instead.
 */

const fs = require('fs');
const path = require('path');
const { screen } = require('electron');

const OUT_DIR = process.env.PET_TEST_DIR || path.join(__dirname, '..', 'test-shots');

function run(ctx) {
  const { app, S, send, syncVisibility, updateSettings, peek, onDisplaysChanged, scanCharacters,
    stopCursorWatch, startCursorWatch } = ctx;
  // 固定模擬閒置時間，避免使用者離開電腦時真實閒置時間讓角色先睡著，
  // 導致「動畫播完回到待機」等測項失敗（測項本身會再自行模擬閒置）。
  S.awareness.simulate({ idleSeconds: 0 });
  const report = { startedAt: new Date().toISOString(), version: app.getVersion(), steps: [], errors: [] };
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => S.win.webContents.executeJavaScript(code);
  const clip = () => js('window.__pet ? window.__pet.S.clip : null');
  const petState = (expr) => js(`window.__pet ? (${expr}) : null`);

  function record(name, ok, detail) {
    report.steps.push({ name, ok, detail, at: new Date().toISOString() });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  :: ' + detail : ''}`);
  }

  async function capture(name) {
    try {
      if (!S.win.isVisible()) return;
      await wait(160);   // let the render loop paint the new clip
      // read the canvas directly: capturePage can return a slightly stale
      // composited frame for transparent always-on-top windows
      const data = await js("document.getElementById('pet').toDataURL('image/png')");
      const buf = Buffer.from(String(data).split(',')[1], 'base64');
      fs.writeFileSync(path.join(OUT_DIR, `${name}.png`), buf);
    } catch (e) {
      report.errors.push(`capture ${name}: ${e.message}`);
    }
  }

  async function captureWindow(name) {
    try {
      if (!S.win.isVisible()) return;
      await wait(350);
      const img = await S.win.capturePage();
      fs.writeFileSync(path.join(OUT_DIR, `${name}.png`), img.toPNG());
    } catch (e) {
      report.errors.push(`capture ${name}: ${e.message}`);
    }
  }

  async function until(fn, timeout = 4000, every = 100) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await fn()) return true;
      await wait(every);
    }
    return false;
  }

  async function step(name, fn) {
    try {
      await fn();
    } catch (err) {
      record(name, false, err.message);
      report.errors.push(`${name}: ${err.stack}`);
    }
  }

  const forceVisible = () => {
    S.awareness.simulate({ fullscreen: false, locked: false, suspended: false, foreground: null });
    syncVisibility();
  };

  (async () => {
    await wait(2800);

    // ---- real desktop state ------------------------------------------------
    await step('真實桌面感知（Win32 探針）', async () => {
      const a = S.awareness.snapshot();
      const visible = S.win.isVisible();
      const consistent = a.fullscreen ? !visible : visible;
      record('真實桌面感知（Win32 探針）', a.native && consistent,
        `native=${a.native} fullscreen=${a.fullscreen} app=${a.fullscreenApp || '-'} visible=${visible}`);
      report.realState = a;
    });

    await step('啟動後顯示桌寵', async () => {
      if (!S.win.isVisible()) forceVisible();
      const visible = await until(() => S.win.isVisible(), 2000);
      const c = await clip();
      record('啟動後顯示桌寵', visible && !!c, `visible=${visible} clip=${c}`);
      await capture('01-idle');
    });

    // ---- animation coverage ------------------------------------------------
    const expectations = {
      wave: 'wave', dance: 'dance', sit: 'sit', sleepdeep: 'sleepdeep', peek: 'peek',
      yawn: 'yawn', stretch: 'stretch', lookaround: 'lookaround', crouch: 'crouch',
      recover: 'recover', happy: 'happy', sitedge: 'sitedge', sleep: 'sleep', fall: 'fall'
    };
    for (const [action, expected] of Object.entries(expectations)) {
      await step(`動畫 ${action}`, async () => {
        send('pet:action', action);
        const ok = await until(async () => (await clip()) === expected, 1500, 60);
        const c = await clip();
        record(`動畫 ${action}`, ok, `clip=${c}`);
        if (action === 'dance' || action === 'sitedge' || action === 'sleepdeep') await capture(`02-${action}`);
      });
    }

    await step('奔跑動作（walk 剪輯 + 移動）', async () => {
      send('pet:action', 'run');
      const started = await until(async () => ['walk', 'run'].includes(await clip()), 1200, 60);
      const moving = await petState('window.__pet.S.walk !== null');
      record('奔跑動作（walk 剪輯 + 移動）', started, `walk=${moving}`);
      await wait(400);
    });

    await step('一次性動畫結束後回到待機', async () => {
      await js("window.__pet.play('idle', { force: true })");
      await js('window.__pet.S.walk = null');
      await wait(150);
      send('pet:action', 'wave');
      await wait(200);
      const back = await until(async () => (await clip()) === 'idle', 3000, 100);
      record('一次性動畫結束後回到待機', back, `clip=${await clip()}`);
    });

    await step('動畫優先級（低優先不可中斷高優先）', async () => {
      await js("window.__pet.play('dance', { force: true })");
      await wait(200);
      const a = await clip();
      await js("window.__pet.play('yawn')");        // priority 24 < 30 -> ignored
      await wait(200);
      const b = await clip();
      await js("window.__pet.play('happy')");       // priority 40 > 30 -> interrupt
      const c = await until(async () => (await clip()) === 'happy', 1200, 60);
      record('動畫優先級（低優先不可中斷高優先）', a === 'dance' && b === 'dance' && c,
        `start=${a} afterYawn=${b} afterHappy=${c ? 'happy' : await clip()}`);
      await wait(900);
    });

    await step('閒置動作與喚醒', async () => {
      updateSettings({ idleDetect: true, idleSeconds: 10, idleAction: 'sleep' });
      await js("window.__pet.play('idle', { force: true })");
      await js('window.__pet.S.walk = null');
      S.awareness.simulate({ idleSeconds: 90 });
      send('pet:awareness', S.awareness.snapshot());
      await wait(300);
      const diag = await petState(`JSON.stringify({
        clip: window.__pet.S.clip, idle: window.__pet.S.idleSeconds,
        settingIdle: window.__pet.S.settings.idleSeconds, detect: window.__pet.S.settings.idleDetect,
        resting: window.__pet.S.idleResting, paused: window.__pet.S.paused, raf: window.__pet.S.rafId
      })`);
      console.log('  [diag idle]', diag);
      const slept = await until(async () => (await clip()) === 'sleep', 3000, 100);
      await capture('03-sleep');
      S.awareness.simulate({ idleSeconds: 0 });
      send('pet:awareness', S.awareness.snapshot());
      const woke = await until(async () => (await clip()) !== 'sleep', 3000, 100);
      record('閒置動作與喚醒', slept && woke, `sleep=${slept} wake=${woke}`);
    });

    // ---- awareness ---------------------------------------------------------
    await step('全螢幕時自動隱藏 / 恢復', async () => {
      S.awareness.simulate({ fullscreen: true });
      syncVisibility();
      const hidden = await until(() => !S.win.isVisible(), 1500);
      const paused = await petState('window.__pet.S.paused === true');
      S.awareness.simulate({ fullscreen: false });
      syncVisibility();
      const shown = await until(() => S.win.isVisible(), 2000);
      record('全螢幕時自動隱藏 / 恢復', hidden && shown, `hidden=${hidden} paused=${paused} shown=${shown}`);
    });

    await step('鎖定畫面時隱藏 / 解鎖恢復', async () => {
      S.awareness.simulate({ locked: true });
      syncVisibility();
      const hidden = await until(() => !S.win.isVisible(), 1500);
      S.awareness.simulate({ locked: false });
      syncVisibility();
      const shown = await until(() => S.win.isVisible(), 2000);
      record('鎖定畫面時隱藏 / 解鎖恢復', hidden && shown, `hidden=${hidden} shown=${shown}`);
    });

    await step('睡眠時暫停動畫', async () => {
      S.awareness.simulate({ suspended: true });
      syncVisibility();
      const paused = await until(async () => (await petState('window.__pet.S.paused')) === true, 2000);
      S.awareness.simulate({ suspended: false });
      syncVisibility();
      const resumed = await until(async () => (await petState('window.__pet.S.paused')) === false, 2000);
      record('睡眠時暫停動畫', paused && resumed, `paused=${paused} resumed=${resumed}`);
    });

    await step('指定程式隱藏清單', async () => {
      updateSettings({ hideApps: ['notepad.exe'] });
      S.awareness.simulate({ foreground: { exe: 'notepad.exe', cls: 'Notepad' } });
      syncVisibility();
      const hidden = await until(() => !S.win.isVisible(), 1500);
      S.awareness.simulate({ foreground: { exe: 'explorer.exe', cls: 'CabinetWClass' } });
      syncVisibility();
      const shown = await until(() => S.win.isVisible(), 2000);
      updateSettings({ hideApps: [] });
      record('指定程式隱藏清單', hidden && shown, `hidden=${hidden} shown=${shown}`);
    });

    // ---- displays ----------------------------------------------------------
    await step('螢幕變更後夾回工作區', async () => {
      const area = screen.getPrimaryDisplay().workArea;
      S.win.setPosition(area.x + area.width + 600, area.y + 100, false);
      onDisplaysChanged();
      await wait(400);
      const [x, y] = S.win.getPosition();
      const inside = x < area.x + area.width && y <= area.y + area.height;
      record('螢幕變更後夾回工作區', inside, `pos=${x},${y} area=${JSON.stringify(area)}`);
      S.win.setPosition(Math.round(area.x + area.width - S.win.getSize()[0] - 40),
        Math.round(area.y + area.height - S.win.getSize()[1] - 6), false);
      await wait(300);
    });

    await step('多螢幕查詢與跨螢幕移動 API', async () => {
      const displays = screen.getAllDisplays();
      const next = await js('window.petAPI.nextDisplay(1)');
      const ok = displays.length > 1 ? !!next : next === null;
      record('多螢幕查詢與跨螢幕移動 API', ok, `displays=${displays.length} next=${next ? 'ok' : 'null'}`);
    });

    await step('邊緣探頭（視窗位移後歸位）', async () => {
      const before = S.win.getPosition();
      await peek('left', 1200);
      await wait(500);
      const during = S.win.getPosition();
      await wait(1400);
      const after = S.win.getPosition();
      const moved = during[0] < before[0] - 10;
      const back = Math.abs(after[0] - before[0]) <= 2;
      record('邊緣探頭（視窗位移後歸位）', moved && back, `before=${before} during=${during} after=${after}`);
      await capture('04-peek');
    });

    // ---- settings persistence ---------------------------------------------
    await step('設定儲存與重新載入', async () => {
      updateSettings({ animSpeed: 1.7, animFps: 24, randomActionFreq: 12 });
      await wait(700);
      const file = require('./settings').file();
      const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
      const reloaded = require('./settings').load();
      const ok = onDisk.animSpeed === 1.7 && reloaded.animFps === 24 && reloaded.randomActionFreq === 12;
      record('設定儲存與重新載入', ok, `disk=${onDisk.animSpeed}/${onDisk.animFps} reload=${reloaded.animFps}`);
      const applied = await petState('window.__pet.S.settings.animFps');
      record('設定即時套用到渲染器', applied === 24, `renderer animFps=${applied}`);
      updateSettings({ animSpeed: 1, animFps: 30, randomActionFreq: 20 });
    });

    // ---- behaviour engine --------------------------------------------------
    await step('自主行為引擎', async () => {
      updateSettings({ autonomous: true, wander: true, randomActionFreq: 5 });
      await js("window.__pet.play('idle', { force: true })");
      await js('window.__pet.S.walk = null');
      await js('window.__pet.S.idleResting = false');
      await js('window.__pet.S.behavior.next = 0');
      const before = await petState('window.__pet.S.behavior.history.length');
      await wait(1200);
      const diag = await petState(`JSON.stringify({
        clip: window.__pet.S.clip, idleResting: window.__pet.S.idleResting,
        walk: !!window.__pet.S.walk, autonomous: window.__pet.S.settings.autonomous,
        nextIn: Math.round(window.__pet.S.behavior.next - performance.now())
      })`);
      console.log('  [diag behavior]', diag);
      await wait(14000);
      const after = await petState('window.__pet.S.behavior.history.length');
      const last = await petState('window.__pet.S.behavior.lastAction');
      record('自主行為引擎', after > before, `actions ${before} -> ${after} (last=${last})`);
    });

    // ---- Discord Rich Presence --------------------------------------------
    await step('Discord 狀態映射', async () => {
      const { moodFor } = require('./discord');
      const ok = moodFor('idle', false) === 'idle'
        && moodFor('walk', false) === 'walk'
        && moodFor('run', false) === 'walk'
        && moodFor('sleepdeep', false) === 'sleep'
        && moodFor('happy', false) === 'happy'
        && moodFor('dance', false) === 'dance'
        && moodFor('drag', false) === 'interaction'
        && moodFor('wave', true) === 'interaction'
        && moodFor('wave', false) === 'idle';
      record('Discord 狀態映射', ok, 'idle/walk/sleep/happy/dance/interaction');
    });

    await step('Discord 設定儲存與重新載入', async () => {
      updateSettings({ discordEnabled: true, discordAppId: '1234567890', discordAutoConnect: true });
      await wait(700);
      const reloaded = require('./settings').load();
      const fixed = require('./settings').DISCORD_APP_ID;
      const ok = reloaded.discordEnabled && reloaded.discordAppId === fixed && reloaded.discordAutoConnect;
      record('Discord 設定儲存與重新載入', ok, `id=${reloaded.discordAppId}（自訂值已忽略） enabled=${reloaded.discordEnabled}`);
    });

    await step('Discord 連線與活動同步', async () => {
      const d = S.discord;
      if (!d) { record('Discord 連線與活動同步', false, 'Discord service 未初始化'); return; }
      const connected = d.connected || (await d.waitForConnection(8000));
      if (!connected) {
        record('Discord 連線與活動同步', true, `skipped：Discord 未執行（${d.error || 'no client'}）`);
        return;
      }
      d.lastSent = 0; // skip the 15 s throttle for this assertion
      send('pet:action', 'dance');
      await wait(800);
      const st = d.status();
      const state = st.activity ? st.activity.state : null;
      record('Discord 連線與活動同步', state === '正在跳舞', `connected=${st.connected} activity=${state}`);
      send('pet:action', 'idle');
    });

    await step('Discord 停用時清除活動與斷線', async () => {
      const d = S.discord;
      if (!d) { record('Discord 停用時清除活動與斷線', false, 'Discord service 未初始化'); return; }
      if (!d.connected) {
        record('Discord 停用時清除活動與斷線', true, 'skipped：Discord 未執行');
        return;
      }
      updateSettings({ discordEnabled: false });
      await wait(600);
      const off = d.status();
      const cleared = !off.connected && off.phase === 'disabled' && !off.activity;
      updateSettings({ discordEnabled: true });
      const back = d.connected || (await d.waitForConnection(10000));
      record('Discord 停用時清除活動與斷線', cleared && back, `cleared=${cleared} reconnected=${back}`);
    });

    await step('自主行為可被使用者中斷', async () => {
      send('pet:action', 'dance');
      await wait(200);
      send('pet:action', 'happy');
      const ok = await until(async () => (await clip()) === 'happy', 1200, 60);
      record('自主行為可被使用者中斷', ok, `clip=${await clip()}`);
      await wait(800);
    });

    await step('隱藏時停止渲染（節省 CPU）', async () => {
      S.awareness.simulate({ fullscreen: true });
      syncVisibility();
      await wait(700);
      const paused = await petState('window.__pet.S.paused === true');
      const raf = await petState('window.__pet.S.rafId === 0');
      S.awareness.simulate({ fullscreen: false });
      syncVisibility();
      await wait(500);
      record('隱藏時停止渲染（節省 CPU）', paused && raf, `paused=${paused} rafCleared=${raf}`);
      await captureWindow('05-final');
    });

    // ---- v1.3 settings centre ------------------------------------------------
    await step('v1.3 設定欄位驗證（sanitize）', async () => {
      const store = require('./settings');
      const s = store.sanitize({
        opacity: 5, masterVolume: 999, clickAction: 'explode', doubleClickAction: 'dance',
        discordLargeImage: 'amon pet!', discordSmallImage: '', discordDetails: '  hi  ',
        mouseLook: 0, autoSleep: 1, lowPowerMode: true
      });
      const ok = s.version === 3 && s.opacity === 1 && s.masterVolume === 100
        && s.clickAction === 'happy' && s.doubleClickAction === 'dance'
        && s.discordLargeImage === 'amonpet' && s.discordSmallImage === ''
        && s.discordDetails === 'hi' && s.mouseLook === false && s.autoSleep === true
        && s.lowPowerMode === true;
      record('v1.3 設定欄位驗證（sanitize）', ok, JSON.stringify({
        opacity: s.opacity, volume: s.masterVolume, click: s.clickAction,
        large: s.discordLargeImage, details: s.discordDetails
      }));
    });

    await step('透明度即時套用到桌寵視窗', async () => {
      updateSettings({ opacity: 0.55 });
      await wait(300);
      const applied = S.win.getOpacity();
      const reflected = await petState('window.__pet.S.settings.opacity');
      updateSettings({ opacity: 1 });
      await wait(200);
      record('透明度即時套用到桌寵視窗', Math.abs(applied - 0.55) < 0.05 && reflected === 0.55,
        `window=${applied} renderer=${reflected}`);
    });

    await step('快速暫停 / 恢復', async () => {
      S.manualPaused = true;
      syncVisibility();
      await wait(400);
      const paused = await petState('window.__pet.S.paused === true');
      const stillVisible = S.win.isVisible();
      S.manualPaused = false;
      syncVisibility();
      await wait(400);
      const resumed = await petState('window.__pet.S.paused === false');
      record('快速暫停 / 恢復', paused && resumed && stillVisible,
        `paused=${paused} visible=${stillVisible} resumed=${resumed}`);
    });

    await step('顯示 / 隱藏桌寵（使用者）', async () => {
      S.userHidden = true;
      syncVisibility();
      const hidden = await until(() => !S.win.isVisible(), 1500);
      S.userHidden = false;
      syncVisibility();
      const shown = await until(() => S.win.isVisible(), 2000);
      record('顯示 / 隱藏桌寵（使用者）', hidden && shown, `hidden=${hidden} shown=${shown}`);
    });

    await step('低效能模式限制 FPS 與 DPI', async () => {
      updateSettings({ lowPowerMode: true });
      await wait(500);
      const dpr = await petState('window.__pet.S.dpr');
      updateSettings({ lowPowerMode: false });
      await wait(300);
      record('低效能模式限制 FPS 與 DPI', dpr === 1, `dpr=${dpr}`);
    });

    await step('音效與點擊反應設定', async () => {
      updateSettings({ clickAction: 'wave', soundEnabled: true, masterVolume: 40 });
      await wait(200);
      send('pet:action', 'idle');
      await wait(300);
      send('pet:sfx', 'click');
      await wait(300);
      const vol = await petState('window.__pet.S.settings.masterVolume');
      const act = await petState('window.__pet.S.settings.clickAction');
      updateSettings({ clickAction: 'happy', masterVolume: 60 });
      record('音效與點擊反應設定', vol === 40 && act === 'wave', `volume=${vol} click=${act}`);
    });

    await step('游標推送切換滑鼠穿透（不需滑鼠移動）', async () => {
      const { decodePng } = require('./character-builder/png');
      updateSettings({ clickThrough: true });
      send('pet:action', 'idle');
      await wait(300);
      stopCursorWatch();
      await wait(80);
      const man = S.current;
      const clip = man.clips['idle/front'];
      const img = decodePng(fs.readFileSync(path.join(man.dir, clip.sheet)));
      const rect = JSON.parse(await petState(
        'JSON.stringify(document.getElementById("pet").getBoundingClientRect())'));
      // 找一個真正不透明的像素（正面第一幀），確保測的是「按得到」
      let px = Math.round(man.cell.w / 2);
      let py = Math.round(man.cell.h / 2);
      outer:
      for (let y = 0; y < man.cell.h; y++) {
        for (let x = 0; x < man.cell.w; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] > 200) { px = x; py = y; break outer; }
        }
      }
      const onX = rect.left + (px + 0.5) * (rect.width / man.cell.w);
      const onY = rect.top + (py + 0.5) * (rect.height / man.cell.h);
      const push = (x, y, inside) => send('pet:cursor', {
        x, y, screenX: 0, screenY: 0, inside, width: rect.width, height: rect.height, dragging: false
      });
      push(1, 1, true);                       // 透明角落 → 先確認初始為穿透
      await until(() => S.ignoringMouse === true, 1500, 50);
      push(onX, onY, true);                   // 角色身上 → 可互動
      const interactive = await until(() => S.ignoringMouse === false, 1500, 50);
      push(1, 1, true);                       // 回到透明處 → 穿透
      const corner = await until(() => S.ignoringMouse === true, 1500, 50);
      push(-40, -40, false);                  // 視窗外
      const outside = await until(() => S.ignoringMouse === true, 1500, 50);
      startCursorWatch();
      record('游標推送切換滑鼠穿透（不需滑鼠移動）', interactive && corner && outside,
        `over=${interactive} corner=${corner} outside=${outside} px=${px},${py}`);
    });

    await step('拖曳結束事件會解除拖曳鎖定', async () => {
      await js('window.__pet.S.dragging = true');
      const [x, y] = S.win.getPosition();
      const [w, h] = S.win.getSize();
      send('pet:dragEnd', {
        x, y, w, h, moved: 40,
        area: screen.getDisplayNearestPoint({ x, y }).workArea,
        display: 0
      });
      await wait(200);
      const dragging = await petState('window.__pet.S.dragging');
      send('pet:action', 'idle');
      record('拖曳結束事件會解除拖曳鎖定', dragging === false, `dragging=${dragging}`);
    });

    await step('角色切換即時套用', async () => {
      const before = S.settings.characterId;
      const other = S.characters.find((c) => c.id !== before);
      if (!other) { record('角色切換即時套用', true, 'skipped：只有一個角色'); return; }
      updateSettings({ characterId: other.id });
      const switched = await until(async () =>
        (await petState('window.__pet.S.manifest.id')) === other.id, 3000);
      await wait(400);   // settings are saved with a 250 ms debounce
      const saved = require('./settings').load().characterId === other.id;
      updateSettings({ characterId: before });
      const back = await until(async () =>
        (await petState('window.__pet.S.manifest.id')) === before, 3000);
      record('角色切換即時套用', switched && saved && back,
        `to=${other.id} switched=${switched} saved=${saved} back=${back}`);
    });

    await step('非法角色 ID 自動回退', async () => {
      const original = S.settings.characterId;
      const first = S.characters[0] && S.characters[0].id;
      updateSettings({ characterId: 'does_not_exist' });
      const ok = S.settings.characterId === first;
      updateSettings({ characterId: original });
      record('非法角色 ID 自動回退', ok, `characterId=${S.settings.characterId}`);
    });

    await step('Skin 匯入（內建 JS 建置器）', async () => {
      const { build } = require('./character-builder/build');
      const { decodePng } = require('./character-builder/png');
      const skin = path.join(__dirname, '..', 'assets', 'skins', 'red_boy_skin.png');
      const out = path.join(OUT_DIR, 'packs', 'import_test');
      fs.rmSync(out, { recursive: true, force: true });
      const t0 = Date.now();
      const res = build(skin, 'import_test', '匯入測試', 'chibi', out, { preview: false });
      const m = res.manifest;
      const sheet = decodePng(fs.readFileSync(path.join(out, m.clips['idle/front'].sheet)));
      const ok = fs.existsSync(path.join(out, 'character.json'))
        && m.cell.w === 128 && m.cell.h === 160
        && sheet.width === m.cell.w * m.clips['idle/front'].frames
        && sheet.height === m.cell.h
        && Object.keys(m.clips).length === 57;
      record('Skin 匯入（內建 JS 建置器）', ok,
        `cell=${m.cell.w}x${m.cell.h} clips=${Object.keys(m.clips).length} ${Date.now() - t0}ms`);
    });

    await step('不支援的 Skin 尺寸會被拒絕', async () => {
      const { build } = require('./character-builder/build');
      const { encodePng } = require('./character-builder/png');
      const bad = path.join(OUT_DIR, 'packs', 'bad_skin.png');
      fs.mkdirSync(path.dirname(bad), { recursive: true });
      fs.writeFileSync(bad, encodePng(32, 32, new Uint8Array(32 * 32 * 4).fill(255)));
      let rejected = false;
      try {
        build(bad, 'bad_skin', '壞掉的 Skin', 'chibi', path.join(OUT_DIR, 'packs', 'bad_skin'), { clips: ['idle'] });
      } catch (e) {
        rejected = /不支援的 Skin 尺寸/.test(e.message);
      }
      record('不支援的 Skin 尺寸會被拒絕', rejected, `rejected=${rejected}`);
    });

    await step('Skin 匯入端到端（走正式匯入流程）', async () => {
      const skin = path.join(__dirname, '..', 'assets', 'skins', 'red_boy_skin.png');
      const original = S.settings.characterId;
      const res = await ctx.importSkinFile(skin);
      const dirOk = !!res.dir && res.dir.startsWith(ctx.userCharDir() + path.sep);
      const switched = res.ok && S.current && S.current.id === res.id && S.settings.characterId === res.id;
      const listed = res.ok && res.characters.some((c) => c.id === res.id);
      const hasFiles = res.ok && fs.existsSync(path.join(res.dir, 'character.json'));
      const ok = !!res.ok && dirOk && switched && listed && hasFiles && res.clips === 57;
      record('Skin 匯入端到端（走正式匯入流程）', ok,
        `ok=${res.ok} dir=${dirOk} switched=${switched} clips=${res.clips} ${res.ms}ms ${res.message || ''}`);
      if (res.ok) {
        updateSettings({ characterId: original });
        try { fs.rmSync(res.dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
        S.characters = scanCharacters();
      }
    });

    // restore a clean state
    S.awareness.resetSimulation();
    updateSettings({ autonomous: true, randomActionFreq: 20, idleSeconds: 60 });
    syncVisibility();

    report.finishedAt = new Date().toISOString();
    report.passed = report.steps.filter((s) => s.ok).length;
    report.failed = report.steps.filter((s) => !s.ok).length;
    fs.writeFileSync(path.join(OUT_DIR, 'test-report.json'), JSON.stringify(report, null, 2));
    console.log(`TEST SUMMARY: ${report.passed} passed, ${report.failed} failed`);
    await wait(500);
    ctx.S.quitting = true;
    app.quit();
  })().catch((err) => {
    console.error('testkit crashed', err);
    report.errors.push(err.stack);
    fs.writeFileSync(path.join(OUT_DIR, 'test-report.json'), JSON.stringify(report, null, 2));
    app.quit();
  });
}

module.exports = { run };
