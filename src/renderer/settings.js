'use strict';
/* Amon Desktop Pet · settings centre renderer.
   Every control is wired to the real IPC bridge (window.settingsAPI). */

const api = window.settingsAPI;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  settings: {},
  awareness: null,
  discord: null,
  characters: [],
  runtime: null,
  displays: [],
  version: '—',
  settingsFile: '',
  env: {},
  tab: 'overview'
};

const CLIP_LABELS = {
  idle: '待機', walk: '行走', run: '奔跑', wave: '揮手', dance: '跳舞', crouch: '蹲下',
  yawn: '打哈欠', lookaround: '四處張望', stretch: '伸懶腰', fall: '跌倒', recover: '爬起來',
  peek: '探頭', sit: '坐下', sitedge: '坐在邊緣', sleep: '打瞌睡', sleepdeep: '熟睡',
  drag: '被拖曳', happy: '開心', blink: '眨眼'
};
const PLAYABLE = new Set(['wave', 'dance', 'crouch', 'yawn', 'lookaround', 'stretch', 'fall',
  'recover', 'peek', 'sitedge', 'sleep', 'sleepdeep', 'sit', 'happy', 'walk', 'idle']);

let applying = false;
let toastTimer = null;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function fmtDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

function toast(message, kind = '') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show ${kind}`.trim();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
}

function log(el, text, kind = '') {
  if (!el) return;
  el.textContent = text;
  el.className = `log ${kind}`.trim();
}

function outputFor(key, value) {
  const out = $$(`[data-out="${key}"]`);
  let text = String(value);
  if (key === 'scale') text = `${Number(value).toFixed(1)}x`;
  else if (key === 'opacity') text = `${Math.round(Number(value) * 100)}%`;
  else if (key === 'animSpeed') text = `${Number(value).toFixed(2)}x`;
  else if (key === 'animFps' || key === 'masterVolume') text = String(Math.round(Number(value)));
  else if (key === 'idleSeconds' || key === 'randomActionFreq') text = `${Math.round(Number(value))}s`;
  out.forEach((o) => { o.textContent = text; });
}

function showSave() {
  const el = $('.page.active .save-state');
  if (!el) return;
  el.textContent = '套用中…';
  el.className = 'save-state show';
  setTimeout(() => {
    el.textContent = '已儲存';
    el.className = 'save-state show saved';
    setTimeout(() => { el.className = 'save-state'; }, 1400);
  }, 260);
}

function send(patch, { save = true } = {}) {
  api.update(patch);
  if (save) showSave();
}

// ---------------------------------------------------------------------------
// tabs
// ---------------------------------------------------------------------------
function switchTab(tab, { animate = true } = {}) {
  state.tab = tab;
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.page').forEach((p) => {
    const active = p.dataset.page === tab;
    p.classList.toggle('active', active);
    if (active && !animate) p.style.animation = 'none';
  });
  const content = $('#content');
  if (content) content.scrollTop = 0;
}

$('#nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-item');
  if (btn) switchTab(btn.dataset.tab);
});

document.addEventListener('click', (e) => {
  const goto = e.target.closest('[data-goto]');
  if (goto) switchTab(goto.dataset.goto);
});

// ---------------------------------------------------------------------------
// generic control binding
// ---------------------------------------------------------------------------
function controlValue(el) {
  if (el.classList.contains('switch')) return el.getAttribute('aria-checked') === 'true';
  if (el.type === 'range' || el.dataset.num !== undefined) {
    const v = Number(el.value);
    const decimals = Number(el.dataset.num || 0);
    return decimals ? Number(v.toFixed(decimals)) : Math.round(v);
  }
  return el.value;
}

function setControl(el, value) {
  if (el.classList.contains('switch')) {
    el.setAttribute('aria-checked', String(!!value));
    return;
  }
  if (el.type === 'checkbox') { el.checked = !!value; return; }
  el.value = value == null ? '' : String(value);
  if (el.type === 'range') outputFor(el.dataset.key, el.value);
}

function bindControls() {
  $$('[data-key]').forEach((el) => {
    if (el.classList.contains('switch')) {
      el.addEventListener('click', () => {
        if (applying) return;
        const next = el.getAttribute('aria-checked') !== 'true';
        el.setAttribute('aria-checked', String(next));
        api.sfx('click');
        send({ [el.dataset.key]: next });
      });
      return;
    }
    const isText = el.tagName === 'INPUT' && el.type === 'text';
    if (!isText) {
      el.addEventListener('input', () => {
        if (applying) return;
        let value = controlValue(el);
        if (el.dataset.text === 'digits') value = String(value).replace(/[^0-9]/g, '');
        if (el.type === 'range') outputFor(el.dataset.key, value);
        send({ [el.dataset.key]: value });
      });
    }
    el.addEventListener('change', () => {
      if (applying) return;
      if (el.type === 'range') return;
      let value = controlValue(el);
      if (el.dataset.text === 'digits') value = String(value).replace(/[^0-9]/g, '');
      send({ [el.dataset.key]: value });
    });
  });
}

function syncControls() {
  applying = true;
  const s = state.settings;
  $$('[data-key]').forEach((el) => {
    const key = el.dataset.key;
    const typing = document.activeElement === el
      && ((el.tagName === 'INPUT' && el.type === 'text') || el.tagName === 'TEXTAREA');
    if (key in s && !typing) setControl(el, s[key]);
    if (el.dataset.key === 'animFps' && s.lowPowerMode) el.disabled = true;
    else if (el.dataset.key === 'animFps') el.disabled = false;
  });
  const visible = state.runtime ? state.runtime.visible : true;
  $('#pet-visible').setAttribute('aria-checked', String(visible));
  applying = false;
}

// ---------------------------------------------------------------------------
// character preview (animated sprite sheet from the real character pack)
// ---------------------------------------------------------------------------
function createPreview(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const cache = new Map();
  let char = null;
  let clip = 'idle';
  let frame = 0;
  let acc = 0;
  let last = performance.now();
  let lastClipKey = '';

  function sheetUrl(c, name) {
    const key = `${c.dir}|${name}`;
    if (!cache.has(key)) {
      cache.set(key, new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        api.asset(`${c.dir}\\${name.replace(/\//g, '\\')}`)
          .then((data) => { img.src = data; })
          .catch(() => resolve(null));
      }));
    }
    return cache.get(key);
  }

  async function tick(now) {
    const dt = Math.min(100, now - last);
    last = now;
    requestAnimationFrame(tick);
    if (!char || !char.clips) return;
    const key = `${clip}/front`;
    const info = char.clips[key] || char.clips['idle/front'];
    if (!info) return;
    if (key !== lastClipKey) {
      lastClipKey = key;
      frame = 0;
      acc = 0;
      canvas.width = char.cell.w;
      canvas.height = char.cell.h;
      ctx.imageSmoothingEnabled = false;
    }
    acc += dt;
    const step = 1000 / Math.max(1, info.fps || 6);
    while (acc >= step) { acc -= step; frame = (frame + 1) % Math.max(1, info.frames || 1); }
    const img = await sheetUrl(char, info.sheet);
    if (!img || !img.complete) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const fw = img.naturalWidth / Math.max(1, info.frames || 1);
    const fh = img.naturalHeight;
    ctx.drawImage(img, frame * fw, 0, fw, fh, 0, 0, canvas.width, canvas.height);
  }

  requestAnimationFrame(tick);

  return {
    setChar(c) { char = c; lastClipKey = ''; },
    setClip(name) { clip = PLAYABLE.has(name) ? name : 'idle'; }
  };
}

const overviewPreview = createPreview($('#ov-canvas'));
const appearancePreview = createPreview($('#ap-canvas'));

function currentCharacter() {
  return state.characters.find((c) => c.id === state.settings.characterId) || state.characters[0] || null;
}

function refreshPreviews() {
  const c = currentCharacter();
  if (!c) return;
  overviewPreview.setChar(c);
  appearancePreview.setChar(c);
  $('#ov-char-name').textContent = c.name;
  $('#ap-name').textContent = c.name;
}

// ---------------------------------------------------------------------------
// overview + footer runtime
// ---------------------------------------------------------------------------
function renderRuntime() {
  const r = state.runtime || {};
  const reasons = (r.hiddenReasons || []).join(', ');
  let text = '運作中';
  let cls = 'ok';
  if (!r.visible) {
    text = '已隱藏';
    cls = 'off';
  } else if (r.paused) {
    text = '已暫停';
    cls = 'warn';
  }
  if (!r.visible && reasons) text = `已自動隱藏（${reasons}）`;
  $('#ov-state').textContent = text;
  $('#ov-reasons').textContent = reasons ? `原因：${reasons}` : (r.userHidden ? '由使用者隱藏' : '依目前設定運作');
  $('#ov-dot').className = `dot big ${cls}`;
  $('#ov-clip').textContent = r.clip || 'idle';
  $('#ov-uptime').textContent = fmtDuration(r.uptimeMs || 0);
  $('#ov-pos').textContent = r.position ? `${r.position[0]}, ${r.position[1]}` : '—';
  $('#ov-screen').textContent = `${state.displays.length} 個`;
  $('#pet-pos').textContent = r.position ? `X ${r.position[0]} · Y ${r.position[1]}` : '—';
  $('#pet-visible').setAttribute('aria-checked', String(!!r.visible));
  $('#ov-pause').textContent = r.paused ? '恢復' : '暫停';
  $('#ov-hide').textContent = r.visible ? '隱藏桌寵' : '顯示桌寵';
  const autoHidden = !r.visible && (r.hiddenReasons || []).length > 0;
  $('#ov-hide').disabled = autoHidden;
  $('#ov-hide').title = autoHidden ? '目前由桌面感知自動隱藏，可在「桌面感知」頁調整' : '';
  $('#pet-visible').disabled = autoHidden;
  $('#pet-visible').title = autoHidden ? '目前由桌面感知自動隱藏，解除後會自動恢復' : '';

  const d = state.discord;
  $('#ov-discord').textContent = d ? (d.connected ? '已連線' : (d.enabled ? '未連線' : '已停用')) : '未連線';

  const label = `${text}${r.clip ? ` · ${r.clip}` : ''}`;
  ['tb-state', 'sb-state', 'ft-state'].forEach((id) => { $(`#${id}`).textContent = label; });
  ['tb-dot', 'sb-dot', 'ft-dot'].forEach((id) => { $(`#${id}`).className = `dot ${cls}`; });
  $('#ov-clip').textContent = r.clip || 'idle';
}

async function pollRuntime() {
  try {
    state.runtime = await api.runtime();
    if (state.runtime && state.runtime.discord) state.discord = state.runtime.discord;
    renderRuntime();
    renderDiscord();
  } catch (e) { /* window closing */ }
}

// ---------------------------------------------------------------------------
// awareness
// ---------------------------------------------------------------------------
function renderAwareness() {
  const a = state.awareness || {};
  const yes = (v) => (v ? '是' : '否');
  $('#aw-fullscreen').textContent = a.fullscreen ? `是（${a.fullscreenApp || '—'}）` : '否';
  $('#aw-locked').textContent = yes(a.locked);
  $('#aw-suspended').textContent = yes(a.suspended);
  $('#aw-idle').textContent = `${Math.round(a.idleSeconds || 0)} 秒`;
  $('#aw-native').textContent = a.native ? 'Win32 原生偵測：已啟用' : 'Win32 原生偵測：不可用（使用回退方式）';
  const fsPill = $('#aw-fs-pill');
  if (fsPill) {
    fsPill.textContent = a.fullscreen ? '偵測到全螢幕' : '未偵測到';
    fsPill.className = `pill ${a.fullscreen ? 'ok' : ''}`.trim();
  }
  const fg = a.foreground;
  $('#aw-fg').textContent = fg ? `${fg.exe || '未知'}${fg.title ? ` · ${fg.title}` : ''}` : '—';

  const area = $('#hideApps');
  if (document.activeElement !== area) {
    const list = state.settings.hideApps || [];
    area.value = list.join('\n');
    $('#aw-apps-count').textContent = `${list.length} 個程式`;
  }

  const list = $('#display-list');
  const displays = state.displays || [];
  $('#aw-display-summary').textContent = displays.length
    ? `${displays.length} 個螢幕 · ${displays.map((d) => Math.round(d.scaleFactor * 100) + '%').join(' / ')}`
    : '—';
  list.innerHTML = '';
  displays.forEach((d, i) => {
    const row = document.createElement('div');
    row.className = 'display';
    row.innerHTML = `<span class="d-name">${i + 1}. ${d.label || '螢幕'}${d.primary ? '（主螢幕）' : ''}</span>
      <span class="d-meta">${d.bounds.width}×${d.bounds.height} · ${Math.round(d.scaleFactor * 100)}%</span>
      <button class="btn" data-display="${d.id}">移到此螢幕</button>`;
    list.appendChild(row);
  });
  const select = $('#pet-display');
  if (select && document.activeElement !== select) {
    select.innerHTML = displays.map((d, i) => `<option value="${d.id}">${i + 1}. ${d.label || '螢幕'}${d.primary ? '（主）' : ''}</option>`).join('');
  }
}

$('#aw-add-fg').addEventListener('click', () => {
  const exe = state.awareness && state.awareness.foreground && state.awareness.foreground.exe;
  if (!exe) { toast('目前沒有可辨識的前景程式'); return; }
  const list = (state.settings.hideApps || []).slice();
  if (!list.includes(exe)) list.push(exe);
  api.update({ hideApps: list });
  state.settings.hideApps = list;
  renderAwareness();
  toast(`已加入 ${exe}`);
});

$('#aw-clear-apps').addEventListener('click', () => {
  api.update({ hideApps: [] });
  state.settings.hideApps = [];
  renderAwareness();
});

$('#hideApps').addEventListener('change', (e) => {
  const list = e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  api.update({ hideApps: list });
  state.settings.hideApps = list;
  $('#aw-apps-count').textContent = `${list.length} 個程式`;
  showSave();
});

let simTimer = null;
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-sim]');
  if (!btn) return;
  const kind = btn.dataset.sim;
  clearTimeout(simTimer);
  let patch;
  if (kind === 'fullscreen') patch = { fullscreen: true };
  else if (kind === 'locked') patch = { locked: true };
  else if (kind === 'suspended') patch = { suspended: true };
  else if (kind === 'idle') patch = { idleSeconds: Math.max(90, (state.settings.idleSeconds || 60) + 30) };
  else patch = { fullscreen: false, locked: false, suspended: false, idleSeconds: 0 };
  state.awareness = await api.simulate(patch);
  renderAwareness();
  if (kind !== 'reset') {
    toast('模擬中，3 秒後自動還原');
    simTimer = setTimeout(async () => {
      state.awareness = await api.simulate({ fullscreen: false, locked: false, suspended: false, idleSeconds: 0 });
      renderAwareness();
    }, 3000);
  }
});

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-display]');
  if (!btn) return;
  await api.moveToDisplay(Number(btn.dataset.display));
  setTimeout(pollRuntime, 200);
});

$('#pet-display').addEventListener('change', async (e) => {
  if (!e.target.value) return;
  await api.moveToDisplay(Number(e.target.value));
  setTimeout(pollRuntime, 200);
});

// ---------------------------------------------------------------------------
// pet / overview actions
// ---------------------------------------------------------------------------
$('#ov-pause').addEventListener('click', async () => {
  state.runtime = await api.setPaused(!(state.runtime && state.runtime.paused));
  renderRuntime();
});

$('#ov-hide').addEventListener('click', () => {
  const visible = !(state.runtime && state.runtime.visible);
  api.setVisible(visible);
  toast(visible ? '桌寵已顯示' : '桌寵已隱藏');
  setTimeout(pollRuntime, 200);
});

$('#pet-visible').addEventListener('click', () => {
  const next = $('#pet-visible').getAttribute('aria-checked') !== 'true';
  api.setVisible(next);
  setTimeout(pollRuntime, 200);
});

$('#pet-ground').addEventListener('click', () => { api.preview('ground'); toast('已回到桌面底部'); setTimeout(pollRuntime, 300); });
$('#pet-center').addEventListener('click', async () => { await api.centerPet(); setTimeout(pollRuntime, 300); });

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-preview]');
  if (!btn) return;
  const action = btn.dataset.preview;
  api.preview(action);
  api.sfx(action === 'dance' ? 'dance' : action === 'wave' ? 'wave' : 'click');
  overviewPreview.setClip(action);
  appearancePreview.setClip(action);
  toast(`已播放：${CLIP_LABELS[action] || action}`);
  setTimeout(() => { overviewPreview.setClip('idle'); appearancePreview.setClip('idle'); }, 5000);
});

// ---------------------------------------------------------------------------
// animations
// ---------------------------------------------------------------------------
function renderAnimations() {
  const list = $('#anim-list');
  list.innerHTML = '';
  const c = currentCharacter();
  const names = c && c.clips ? Object.keys(c.clips).filter((k) => k.endsWith('/front')).map((k) => k.split('/')[0]) : Object.keys(CLIP_LABELS);
  names.forEach((name) => {
    const info = c && c.clips[`${name}/front`];
    const el = document.createElement('button');
    el.className = 'anim';
    el.innerHTML = `<span>${CLIP_LABELS[name] || name}</span><span class="code">${info ? `${info.frames}f` : ''}</span>`;
    if (PLAYABLE.has(name)) {
      el.classList.add('playable');
      el.title = '在桌寵上播放';
      el.addEventListener('click', () => {
        api.preview(name);
        api.sfx(name === 'dance' ? 'dance' : name === 'wave' ? 'wave' : 'click');
        overviewPreview.setClip(name);
        toast(`已播放：${CLIP_LABELS[name] || name}`);
        setTimeout(() => overviewPreview.setClip('idle'), 5000);
      });
    } else {
      el.disabled = true;
      el.style.opacity = '.55';
      el.title = '由系統自動觸發';
    }
    list.appendChild(el);
  });
}

// ---------------------------------------------------------------------------
// appearance / characters
// ---------------------------------------------------------------------------
function renderCharacters() {
  const list = $('#char-list');
  list.innerHTML = '';
  state.characters.forEach((c) => {
    const btn = document.createElement('button');
    btn.className = `char ${c.id === state.settings.characterId ? 'active' : ''}`;
    btn.innerHTML = `<span class="radio"></span><span>${c.name}</span>
      <span class="meta">${c.profile || 'character'} · ${Object.keys(c.clips || {}).length} 動畫</span>`;
    btn.addEventListener('click', async () => {
      send({ characterId: c.id }, { save: false });
      state.settings.characterId = c.id;
      await api.reloadCharacters().catch(() => {});
      renderCharacters();
      refreshPreviews();
      renderAnimations();
      toast(`已切換為 ${c.name}`);
    });
    list.appendChild(btn);
  });
  $('#ap-count').textContent = `${state.characters.length} 個角色`;
}

$('#ap-reload').addEventListener('click', async () => {
  state.characters = await api.reloadCharacters();
  renderCharacters();
  refreshPreviews();
  renderAnimations();
  toast('已重新掃描角色素材');
});

$('#ap-folder').addEventListener('click', () => api.openFolder('characters'));

$('#ap-import').addEventListener('click', async () => {
  const btn = $('#ap-import');
  btn.disabled = true;
  log($('#ap-log'), '正在分析 Skin 並產生角色素材…');
  try {
    const res = await api.importSkin();
    if (res && res.ok) {
      state.characters = res.characters;
      state.settings.characterId = res.id;
      renderCharacters();
      refreshPreviews();
      renderAnimations();
      log($('#ap-log'), `完成：${res.name}（${res.id}）${res.ms ? `，${(res.ms / 1000).toFixed(1)} 秒` : ''}\n素材位置：${res.dir || ''}`.trim(), 'ok');
      toast(`已匯入 ${res.name}`);
    } else if (res && res.canceled) {
      log($('#ap-log'), '');
    } else {
      log($('#ap-log'), (res && res.message) || '匯入失敗', 'err');
    }
  } catch (e) {
    log($('#ap-log'), `匯入失敗：${e.message}`, 'err');
  } finally {
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// sound
// ---------------------------------------------------------------------------
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-sfx]');
  if (!btn) return;
  if (!state.settings.soundEnabled) { toast('音效目前已關閉'); return; }
  api.sfx(btn.dataset.sfx);
  btn.animate([{ transform: 'scale(1)' }, { transform: 'scale(.98)' }, { transform: 'scale(1)' }], { duration: 140 });
});

// ---------------------------------------------------------------------------
// discord
// ---------------------------------------------------------------------------
function renderDiscord() {
  const d = state.discord;
  if (!d) return;
  const phaseText = {
    connected: '已連線', connecting: '連線中', error: '連線錯誤', disabled: '已停用', off: '未連線'
  }[d.phase] || d.phase;
  $('#dc-pill').textContent = phaseText;
  $('#dc-pill').className = `pill ${d.connected ? 'ok' : (d.phase === 'error' ? 'err' : '')}`.trim();
  $('#dc-phase').textContent = phaseText;
  $('#dc-user').textContent = d.user ? d.user.name : '—';
  $('#dc-updates').textContent = String(d.updates || 0);
  $('#dc-elapsed').textContent = d.startedAt ? fmtDuration(Date.now() - d.startedAt) : '—';
  $('#dc-error').textContent = d.error ? `訊息：${d.error}` : '';
  const moodState = d.pet ? d.pet.mood : null;
  $('#ov-discord').textContent = d.connected ? '已連線' : (d.enabled ? '未連線' : '已停用');
  if (moodState) $('#dc-pill').title = `目前心情：${moodState}`;
}

async function discordAction(action) {
  try {
    const res = await api.discord(action);
    if (res) state.discord = res;
    renderDiscord();
    if (action === 'test' && res) toast(res.message || (res.ok ? '連線成功' : '連線失敗'), res.ok ? '' : 'err');
    else if (action === 'clear') toast('已清除 Discord 活動');
    else if (action === 'reconnect') toast('已嘗試重新連線');
  } catch (e) {
    toast(`Discord 操作失敗：${e.message}`, 'err');
  }
}
$('#dc-test').addEventListener('click', () => discordAction('test'));
$('#dc-reconnect').addEventListener('click', () => discordAction('reconnect'));
$('#dc-clear').addEventListener('click', () => discordAction('clear'));

// ---------------------------------------------------------------------------
// advanced
// ---------------------------------------------------------------------------
$('#adv-open-file').addEventListener('click', () => api.openFolder('settings'));

$('#adv-export').addEventListener('click', async () => {
  const res = await api.exportSettings();
  if (res && res.ok) { log($('#adv-log'), `已匯出：${res.filePath}`, 'ok'); toast('設定已匯出'); }
  else if (res && res.message) log($('#adv-log'), res.message, 'err');
});

$('#adv-import').addEventListener('click', async () => {
  const res = await api.importSettings();
  if (res && res.ok) {
    state.settings = res.settings;
    syncControls();
    refreshPreviews();
    renderAnimations();
    log($('#adv-log'), '設定已匯入並套用', 'ok');
    toast('設定已匯入');
  } else if (res && res.message) {
    log($('#adv-log'), res.message, 'err');
  }
});

$('#adv-reset').addEventListener('click', () => {
  if (!window.confirm('確定要將所有設定恢復為預設值嗎？角色與位置也會重設。')) return;
  api.reset();
  setTimeout(async () => {
    await load();
    log($('#adv-log'), '已恢復預設值', 'ok');
    toast('已恢復預設值');
  }, 300);
});

// ---------------------------------------------------------------------------
// state application
// ---------------------------------------------------------------------------
function applyState() {
  syncControls();
  renderRuntime();
  renderAwareness();
  renderAnimations();
  renderCharacters();
  refreshPreviews();
  renderDiscord();

  const v = state.version;
  $('#sb-version').textContent = `Amon Studio · v${v}`;
  $('#ft-version').textContent = `v${v}`;
  $('#about-version').textContent = `Version ${v}`;
  $('#adv-file').textContent = state.settingsFile || '—';
  $('#env-electron').textContent = state.env.electron || '—';
  $('#env-chrome').textContent = state.env.chrome || '—';
  $('#env-node').textContent = state.env.node || '—';
  $('#env-platform').textContent = state.env.platform || '—';
  $('#lic-electron').textContent = state.env.electron || '';
}

async function load() {
  const data = await api.get();
  Object.assign(state, {
    settings: data.settings,
    awareness: data.awareness,
    discord: data.discord,
    characters: data.characters || [],
    runtime: data.runtime,
    displays: data.displays || [],
    version: data.version,
    settingsFile: data.settingsFile,
    env: {
      electron: data.electron, chrome: data.chrome, node: data.node,
      platform: navigator.platform || 'Windows'
    }
  });
  applyState();
}

api.onChange((s) => {
  state.settings = s;
  syncControls();
  refreshPreviews();
});

api.onAwareness((a) => {
  if (!a) return;
  state.awareness = a;
  renderAwareness();
});

api.onDiscord((d) => {
  if (!d) return;
  state.discord = d;
  renderDiscord();
});

api.onSkinProgress((p) => {
  if (!p || !p.total) return;
  const pct = Math.round((p.done / p.total) * 100);
  log($('#ap-log'), `正在產生角色素材… ${pct}%（${p.done}/${p.total}）`);
});

bindControls();
load().catch((e) => toast(`載入設定失敗：${e.message}`, 'err'));
setInterval(pollRuntime, 1000);
setInterval(() => { if (state.discord && state.discord.connected && state.discord.startedAt) renderDiscord(); }, 5000);
