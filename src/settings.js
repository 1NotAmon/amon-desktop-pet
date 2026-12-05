'use strict';

/**
 * Settings store (userData/pet-settings.json).
 *
 * v1.1 adds the Desktop Awareness, Interaction and Animation groups.  Files
 * written by v1.0 are migrated on load: the old `sleepAfter` idle timer
 * becomes `idleSeconds` + `idleAction`, everything else is kept as-is.
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

/** Fixed Discord application (Rich Presence). Not user-configurable any more. */
const DISCORD_APP_ID = '1578623709843824772';

const DEFAULTS = {
  version: 3,

  // character / window
  characterId: 'red_boy',
  scale: 1.5,
  opacity: 1,                 // window opacity 0.2 .. 1
  alwaysOnTop: true,
  clickThrough: true,
  focusable: false,
  x: null,
  y: null,

  // --- Desktop Awareness ---------------------------------------------------
  hideOnFullscreen: true,     // hide while a fullscreen app is in front
  hideOnLock: true,           // hide while the session is locked
  pauseOnSleep: true,         // freeze animation while the PC sleeps
  idleDetect: true,           // watch mouse idle time
  idleSeconds: 60,            // idle threshold before the pet rests
  idleAction: 'sleep',        // sit | yawn | sleep | sleepdeep
  hideApps: [],               // executable names that hide the pet

  // --- Interaction ---------------------------------------------------------
  wander: true,               // autonomous walking
  edgeInteract: true,         // peek / sit on screen edges
  followMouse: false,         // walk towards the cursor
  mouseLook: true,            // turn the head towards the cursor
  clickAction: 'happy',       // happy | wave | dance | none
  doubleClickAction: 'dance', // dance | wave | happy | none
  dragPhysics: true,          // fall + bounce after dragging
  speech: true,               // speech bubbles

  // --- Behaviour -----------------------------------------------------------
  autoSleep: true,            // drift into deep sleep after a long idle nap

  // --- Sound ---------------------------------------------------------------
  soundEnabled: true,
  masterVolume: 60,           // 0 .. 100

  // --- Animation -----------------------------------------------------------
  animSpeed: 1,               // 0.5 .. 2.0
  animFps: 30,                // render cap 10 .. 60
  randomActionFreq: 20,       // average seconds between autonomous actions
  autonomous: true,           // master switch for autonomous behaviour
  lowPowerMode: false,        // render cap 15 fps

  // --- Discord Rich Presence ----------------------------------------------
  discordEnabled: true,       // show "Playing Amon Desktop Pet" on Discord
  discordAppId: DISCORD_APP_ID,
  discordAutoConnect: true,   // connect at launch / reconnect automatically
  discordShowElapsed: true,   // elapsed-time counter in the activity
  discordDetails: '陪伴你的桌面小夥伴',
  discordState: '',           // empty = follow the live pet state
  discordLargeImage: 'amon_pet',
  discordSmallImage: 'amon_icon',

  // --- System --------------------------------------------------------------
  launchAtLogin: false,
};

const IDLE_ACTIONS = ['sit', 'yawn', 'sleep', 'sleepdeep'];
const CLICK_ACTIONS = ['happy', 'wave', 'dance', 'none'];
const DOUBLE_ACTIONS = ['dance', 'wave', 'happy', 'none'];

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitize(raw) {
  const s = { ...DEFAULTS, ...raw };
  s.version = 3;
  s.scale = clampNumber(s.scale, 0.5, 4, DEFAULTS.scale);
  s.opacity = clampNumber(s.opacity, 0.2, 1, DEFAULTS.opacity);
  s.masterVolume = Math.round(clampNumber(s.masterVolume, 0, 100, DEFAULTS.masterVolume));
  s.animSpeed = clampNumber(s.animSpeed, 0.25, 3, DEFAULTS.animSpeed);
  s.animFps = Math.round(clampNumber(s.animFps, 10, 60, DEFAULTS.animFps));
  s.randomActionFreq = Math.round(clampNumber(s.randomActionFreq, 5, 600, DEFAULTS.randomActionFreq));
  s.idleSeconds = Math.round(clampNumber(s.idleSeconds, 10, 3600, DEFAULTS.idleSeconds));
  if (!IDLE_ACTIONS.includes(s.idleAction)) s.idleAction = DEFAULTS.idleAction;
  s.hideApps = Array.isArray(s.hideApps)
    ? s.hideApps.map((a) => String(a).trim().toLowerCase()).filter(Boolean).slice(0, 50)
    : [];
  // The Discord application is fixed: the settings centre no longer exposes it.
  s.discordAppId = DISCORD_APP_ID;
  if (!CLICK_ACTIONS.includes(s.clickAction)) s.clickAction = DEFAULTS.clickAction;
  if (!DOUBLE_ACTIONS.includes(s.doubleClickAction)) s.doubleClickAction = DEFAULTS.doubleClickAction;
  s.discordDetails = String(s.discordDetails ?? DEFAULTS.discordDetails).trim().slice(0, 128);
  s.discordState = String(s.discordState ?? '').trim().slice(0, 128);
  s.discordLargeImage = String(s.discordLargeImage || '').trim().replace(/[^A-Za-z0-9_]/g, '').slice(0, 64) || DEFAULTS.discordLargeImage;
  s.discordSmallImage = String(s.discordSmallImage || '').trim().replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
  for (const key of ['hideOnFullscreen', 'hideOnLock', 'pauseOnSleep', 'idleDetect', 'wander',
    'edgeInteract', 'followMouse', 'mouseLook', 'dragPhysics', 'speech', 'alwaysOnTop', 'clickThrough',
    'focusable', 'autonomous', 'autoSleep', 'soundEnabled', 'lowPowerMode', 'launchAtLogin',
    'discordEnabled', 'discordAutoConnect', 'discordShowElapsed']) {
    s[key] = !!s[key];
  }
  s.x = Number.isFinite(s.x) ? Math.round(s.x) : null;
  s.y = Number.isFinite(s.y) ? Math.round(s.y) : null;
  return s;
}

function migrate(raw) {
  if (!raw || typeof raw !== 'object') return {};
  if (raw.version >= 2) return raw;
  const next = { ...raw };
  // v1: sleepAfter (seconds) was the only idle control.
  if (typeof raw.sleepAfter === 'number' && raw.sleepAfter > 0) {
    next.idleSeconds = Math.max(10, Math.round(raw.sleepAfter));
    next.idleAction = 'sleep';
  }
  delete next.sleepAfter;
  next.version = 3;
  return next;
}

function file() {
  return path.join(app.getPath('userData'), 'pet-settings.json');
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return sanitize(migrate(raw));
  } catch (e) {
    return { ...DEFAULTS };
  }
}

let pending = null;

function writeNow(settings) {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(settings, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('failed to save settings', e);
    return false;
  }
}

/** Debounced save (settings centre sliders fire a lot of updates). */
function save(settings, { immediate = false } = {}) {
  if (immediate) {
    if (pending) clearTimeout(pending);
    pending = null;
    return writeNow(settings);
  }
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => { pending = null; writeNow(settings); }, 250);
  return true;
}

module.exports = { DEFAULTS, DISCORD_APP_ID, IDLE_ACTIONS, CLICK_ACTIONS, DOUBLE_ACTIONS, load, save, sanitize, file };
