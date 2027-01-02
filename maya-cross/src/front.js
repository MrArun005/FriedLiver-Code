// The app the person is in, as they ask: its name on the log's line and for "this tab", "scroll down" (the engine's `front`).
// Her own windows never count. Windows: the process name of the window in front, asked of user32 itself. Linux: the class of
// X11's active window; under Wayland nobody may know.
const { execFile } = require('child_process');
const path = require('path');

const run = (file, args) => new Promise((resolve) => execFile(file, args, { timeout: 1000 }, (err, out) => resolve(err ? '' : out)));

let win;
function windows() {
  if (win !== undefined) return win;
  try {
    const koffi = require('koffi');
    const user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll');
    win = {
      front: user.func('void *__stdcall GetForegroundWindow()'),
      bring: user.func('bool __stdcall SetForegroundWindow(void *w)'),
      key: user.func('int16_t __stdcall GetAsyncKeyState(int key)'),
      pid: user.func('uint32_t __stdcall GetWindowThreadProcessId(void *w, _Out_ uint32_t *pid)'),
      open: kernel.func('void *__stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)'),
      image: kernel.func('bool __stdcall QueryFullProcessImageNameW(void *p, uint32_t flags, _Out_ uint16_t *name, _Inout_ uint32_t *size)'),
      close: kernel.func('bool __stdcall CloseHandle(void *p)'),
    };
  } catch {
    win = null;
  }
  return win;
}

/** { name, window } or null. */
function onWindows() {
  const w = windows();
  const window = w?.front();
  if (!window) return null;
  const pid = [0];
  w.pid(window, pid);
  if (!pid[0] || pid[0] === process.pid) return null;
  const p = w.open(0x1000, false, pid[0]);
  if (!p) return null;
  try {
    const name = new Uint16Array(1024), size = [1024];
    if (!w.image(p, 0, name, size)) return null;
    return { name: path.win32.basename(String.fromCharCode(...name.slice(0, size[0])), '.exe'), window };
  } finally {
    w.close(p);
  }
}

async function onLinux() {
  const id = /0x[0-9a-f]+/.exec(await run('/usr/bin/xprop', ['-root', '_NET_ACTIVE_WINDOW']))?.[0];
  if (!id || id === '0x0') return null;
  const said = await run('/usr/bin/xprop', ['-id', id, '_NET_WM_PID', 'WM_CLASS']);
  if (Number(/_NET_WM_PID\(CARDINAL\) = (\d+)/.exec(said)?.[1]) === process.pid) return null;
  const name = /WM_CLASS\(STRING\) = "[^"]*", "([^"]*)"/.exec(said)?.[1];
  return name ? { name } : null;
}

async function front() {
  try { return process.platform === 'win32' ? onWindows() : await onLinux(); } catch { return null; }
}
/** The keyboard back to the app it was taken from. */
function back(was) { if (was?.window) try { windows()?.bring(was.window); } catch { /* it is gone */ } }

/** Windows: what has the keyboard now, for back(). */
const holder = () => { const window = process.platform === 'win32' ? windows()?.front() : null; return window ? { window } : undefined; };

/** Windows: whether a mouse button is down now; undefined where that is not known. */
function pressed() {
  const u = process.platform === 'win32' ? windows() : null;
  return u ? !!((u.key(1) | u.key(2)) & 0x8000) : undefined;
}

module.exports = { front, back, holder, pressed };
