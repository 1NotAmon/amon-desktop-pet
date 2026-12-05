'use strict';

/**
 * Read-only Win32 bindings used by the Desktop Awareness service.
 *
 * Privacy / safety notes
 * ----------------------
 * - Only geometry (window rectangle), the owning process executable name and
 *   the window class are read.  Window titles, document names, typed text and
 *   any screen content are never touched.
 * - Nothing is hooked, injected, focused or modified: the pet never interferes
 *   with the foreground application.
 * - If koffi or the DLL exports are unavailable (non-Windows, stripped build),
 *   `available` stays false and every call returns null.  The awareness
 *   service then keeps working with the Electron-level signals only.
 */

const TOLERANCE = 2;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const MONITOR_DEFAULTTONEAREST = 2;

let api = null;
let available = false;
let failure = null;

// Ignore the shell and our own process when looking for "fullscreen apps".
const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Windows.UI.Core.CoreWindow']);

function load() {
  if (api || failure) return;
  if (process.platform !== 'win32') {
    failure = 'not-win32';
    return;
  }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const dwmapi = koffi.load('dwmapi.dll');

    const RECT = koffi.struct('AMON_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
    const MONITORINFO = koffi.struct('AMON_MONITORINFO', {
      cbSize: 'uint32',
      rcMonitor: RECT,
      rcWork: RECT,
      dwFlags: 'uint32'
    });

    api = {
      RECT,
      MONITORINFO,
      GetForegroundWindow: user32.func('void * __stdcall GetForegroundWindow()'),
      IsWindowVisible: user32.func('int __stdcall IsWindowVisible(void *hWnd)'),
      IsIconic: user32.func('int __stdcall IsIconic(void *hWnd)'),
      GetWindowRect: user32.func('int __stdcall GetWindowRect(void *hWnd, _Out_ AMON_RECT *rect)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(void *hWnd, _Out_ uint8 *buf, int max)'),
      GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *pid)'),
      MonitorFromWindow: user32.func('void * __stdcall MonitorFromWindow(void *hWnd, uint32 flags)'),
      GetMonitorInfoW: user32.func('int __stdcall GetMonitorInfoW(void *hMonitor, _Inout_ AMON_MONITORINFO *info)'),
      GetAsyncKeyState: user32.func('short __stdcall GetAsyncKeyState(int vKey)'),
      DwmGetWindowAttribute: dwmapi.func('long __stdcall DwmGetWindowAttribute(void *hWnd, uint32 attr, _Out_ AMON_RECT *rect, uint32 size)'),
      OpenProcess: kernel32.func('void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)'),
      QueryFullProcessImageNameW: kernel32.func('int __stdcall QueryFullProcessImageNameW(void *proc, uint32 flags, _Out_ uint8 *buf, _Inout_ uint32 *size)'),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(void *handle)')
    };
    available = true;
  } catch (err) {
    failure = err.message;
    console.warn('[awareness] native window probe unavailable:', err.message);
  }
}

function readRect(hwnd, useDwm) {
  const { RECT } = api;
  const rect = {};
  if (useDwm) {
    const hr = api.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rect, 16);
    if (hr === 0 && rect.right > rect.left) return rect;
  }
  if (api.GetWindowRect(hwnd, rect) === 0) return null;
  return rect;
}

function exeName(hwnd) {
  const pidBuf = Buffer.alloc(4);
  api.GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf.readUInt32LE(0);
  if (!pid) return null;
  const handle = api.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
  if (!handle) return null;
  try {
    const buf = Buffer.alloc(1024);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(512, 0);
    if (!api.QueryFullProcessImageNameW(handle, 0, buf, size)) return null;
    const len = size.readUInt32LE(0);
    const full = buf.toString('utf16le', 0, len * 2);
    const parts = full.split(/[\\/]/);
    return (parts[parts.length - 1] || '').toLowerCase() || null;
  } finally {
    api.CloseHandle(handle);
  }
}

function className(hwnd) {
  const buf = Buffer.alloc(512);
  const n = api.GetClassNameW(hwnd, buf, 256);
  if (!n) return '';
  return buf.toString('utf16le', 0, n * 2);
}

function monitorOf(hwnd) {
  const monitor = api.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
  if (!monitor) return null;
  const info = { cbSize: 40, rcMonitor: {}, rcWork: {}, dwFlags: 0 };
  if (!api.GetMonitorInfoW(monitor, info)) return null;
  return info;
}

const VK_LBUTTON = 0x01;

/**
 * Is the left mouse button currently held down?
 * Used as a safety net while dragging: if the window misses the `mouseup`
 * (cursor momentarily outside the window, fast release), the drag still ends.
 * @returns {boolean|null} null when the native probe is unavailable.
 */
function leftButtonDown() {
  load();
  if (!available) return null;
  try {
    return (api.GetAsyncKeyState(VK_LBUTTON) & 0x8000) !== 0;
  } catch (err) {
    return null;
  }
}

/**
 * Snapshot of the foreground window.
 * @returns {null | {exe: string|null, cls: string, rect: object, monitor: object|null, fullscreen: boolean}}
 */
function foreground() {
  load();
  if (!available) return null;
  try {
    const hwnd = api.GetForegroundWindow();
    if (!hwnd) return null;
    if (!api.IsWindowVisible(hwnd) || api.IsIconic(hwnd)) {
      return { exe: null, cls: '', rect: null, monitor: null, fullscreen: false };
    }
    const rect = readRect(hwnd, true);
    if (!rect) return null;
    const monitor = monitorOf(hwnd);
    const cls = className(hwnd);
    const exe = exeName(hwnd);
    let fullscreen = false;
    if (monitor && !SHELL_CLASSES.has(cls)) {
      const m = monitor.rcMonitor;
      fullscreen =
        rect.left <= m.left + TOLERANCE &&
        rect.top <= m.top + TOLERANCE &&
        rect.right >= m.right - TOLERANCE &&
        rect.bottom >= m.bottom - TOLERANCE;
    }
    return {
      exe,
      cls,
      rect,
      monitor: monitor ? monitor.rcMonitor : null,
      fullscreen
    };
  } catch (err) {
    failure = err.message;
    available = false;
    console.warn('[awareness] window probe failed:', err.message);
    return null;
  }
}

module.exports = {
  get available() {
    load();
    return available;
  },
  get failure() {
    return failure;
  },
  foreground,
  leftButtonDown
};
