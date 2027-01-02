#!/usr/bin/env python3
# friedliver-ui and friedliver-screen for Linux (X11): the same commands, arguments and one-line JSON answers as the
# macOS helpers (native/friedliver-ui.swift, native/friedliver-screen.swift), for the system_* tools in
# src/host/system.ts and src/host/screen.ts. One file, installed twice: run as "friedliver-screen" it answers the
# screen commands, as anything else the ui commands.
#
# What it uses, all as separate programs with argument lists (never a shell): xdotool (keys, typing, the pointer,
# bringing a window forward), xprop and xwininfo (the windows, their owners and frames), import from ImageMagick
# (pictures), xrandr (the displays), xinput (watching the person's input). The controls inside a window come from
# AT-SPI (python3-gi with gir1.2-atspi-2.0), where the app exposes them; without it, reading controls answers
# "noaccessibility" and the pointer, keys and typing still work.
#
# Everything on X11. Under Wayland, xdotool cannot reach native Wayland windows nor check where its events land: there
# only listing apps and reading and pressing their controls through AT-SPI work; the rest answers "wayland".
#
# "serve" keeps one helper running for FriedLiver's session (system.ts starts "friedliver-ui serve" through psHost.ts):
# each request is a line on stdin, and each runs as the one-off command would, in a child process of its own (see
# serve() below). Python and its imports start once, not four times a click.
#
# Never: a password field (read, described, filled or pointed at), a point where another app's window is on top, or
# keys and typing into an app that did not come to the front. It decides nothing: FriedLiver asks the person first.

import glob
import hashlib
import json
import os
import re
import select
import shutil
import signal
import string
import subprocess
import sys
import time
import unicodedata
import warnings
from collections import Counter

warnings.filterwarnings('ignore')

if sys.argv[1:] == ['serve']:
    # Started from the editor, this process is handed files the editor has open (its logs, sockets, an inotify): Node does
    # not close them. serve() then found it was not safe to fork and started a new Python for every request (2026-12-22:
    # 33 of them for a seven-press job, 3.8 s of processor time). None of them is this helper's: closed before anything.
    os.closerange(3, max(256, *(int(f) + 1 for f in os.listdir('/proc/self/fd'))) if os.path.isdir('/proc/self/fd') else 1024)

# Which of the two helpers: from its own name, or FL_LINUX_MODE (set only by serve() for a request it starts afresh).
MODE = os.environ.get('FL_LINUX_MODE') if os.environ.get('FL_LINUX_MODE') in ('ui', 'screen') else ('screen' if 'screen' in os.path.basename(sys.argv[0]) else 'ui')
ARGS = sys.argv[1:]
ENV = os.environ


def load_atspi():
    try:
        import gi  # noqa: PLC0415

        gi.require_version('Atspi', '2.0')
        from gi.repository import Atspi  # noqa: PLC0415

        return Atspi
    except Exception:  # noqa: BLE001
        return None


Atspi = load_atspi()
if Atspi is None and not ENV.get('FL_LINUX_REEXEC'):
    # python3-gi is built for the system's own Python; when "python3" is another one, run again with one that has it.
    here = os.path.realpath(sys.executable)
    for cand in sorted(glob.glob('/usr/bin/python3.*'), reverse=True):
        if not re.fullmatch(r'/usr/bin/python3\.\d+', cand) or os.path.realpath(cand) == here:
            continue
        probe = subprocess.run([cand, '-I', '-c', 'import gi;gi.require_version("Atspi","2.0");from gi.repository import Atspi'], capture_output=True)
        if probe.returncode == 0:
            ENV['FL_LINUX_REEXEC'] = '1'
            os.execve(cand, [cand, '-I', os.path.abspath(sys.argv[0]), *ARGS], dict(ENV))


class Finished(BaseException):
    """One request of a worker is over (see serve): what ending the process was for a one-off helper."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


WORKER = False


def end(code):
    if WORKER:
        raise Finished(code)
    os._exit(code)


# In the background (FL_UI_RESTORE): the window and the pointer the person had before the app was brought forward.
THEIRS = {}


def give_back():
    """The person's window in front and their pointer where it was, unless they went to another app meanwhile."""
    was = dict(THEIRS)
    THEIRS.clear()
    if was and focused_pid() == was['pid'] and geometry(was['window']):
        if len(was['at']) == 2:
            x('xdotool', 'mousemove', *was['at'])
        x('xdotool', 'windowactivate', '--sync', str(was['window']), timeout=2)


def finish(obj):
    try:
        give_back()
    except Exception:  # noqa: BLE001 (the answer matters more)
        pass
    if _XLIB:
        try:
            _XLIB.unbind()
        except Exception:  # noqa: BLE001 (the answer matters more)
            pass
    sys.stdout.write(json.dumps(obj) + '\n')
    sys.stdout.flush()
    end(0)


def usage():
    sys.stderr.write(f'usage: {os.path.basename(sys.argv[0])} <command> …\n')
    sys.stderr.flush()
    end(2)


def fail(error, **more):
    finish({'trusted': True, 'error': error, **more})


# ---- Wayland: reading and pressing through AT-SPI only ----
# A Wayland session (XDG_SESSION_TYPE, or a Wayland display with no X one) gives no app a way to see other windows'
# places or to send them pointer and key events: xdotool and xprop see only the XWayland windows, and where a pointer
# or key event lands cannot be checked. So there FriedLiver lists apps, reads their controls and presses them through
# AT-SPI (which works the same on Wayland), and answers "wayland" for clicks, keys, typing, pictures and arranging,
# never acting where it cannot check.
WAYLAND = ENV.get('XDG_SESSION_TYPE', '').lower() == 'wayland' or (bool(ENV.get('WAYLAND_DISPLAY')) and not ENV.get('DISPLAY'))
WAYLAND_UI = ('read', 'describe', 'act', 'focused', 'release')
WAYLAND_SCREEN = ('apps', 'displays')

# ---- Limits (one place) ----

ARRIVE_S = float(ENV.get('FL_LINUX_ARRIVE_S', '1.5'))
TIMEOUT_S = float(ENV.get('FL_LINUX_TIMEOUT_S', '10'))
SETTLE_S = 0.15
# Text up to this long, typed into something that is no text field (a calculator's display), is pressed key by key.
SHORT_TEXT = 24
KEY_DELAY_MS = 30
SAME_KEY_PAUSE_S = 0.28
REPEAT_S = 0.03  # between two presses of a key asked for several times, as a held key repeats
TYPE_DELAY_MS = int(ENV.get('FL_LINUX_TYPE_DELAY_MS', '2'))
RETURN_WAIT_S = 1.0  # at most, for a typed line to show in the field before Return
SLOW_LOOK_S = 0.01  # going through a window for a password field that takes longer than this is not done for every character
GO_THROUGH_S = 0.25  # but this often
HOLD_MOST_S = 1.0  # the X server is held for a key (a millisecond or so); past this, this helper is ended
NO_ANSWER_S = 0.8  # for one answer of an app while text is typed into it; AT-SPI's own limit
ASK_MOST_S = 30  # for all of a text, what asking the app what has the keyboard before each character may take
BOUND_S = 0.3  # a character given a key of its own keeps it at least this long after it was typed
RETURN_PAUSE_S = 0.1  # before Return, where the field cannot be read
DRAG_STEPS = 16
PER_PARENT = 80
KIDS_MOST = 1000  # children asked for under one control, at most, anywhere (a sheet says it has millions of cells)
READ_DEADLINE_S = 12
# How often a window is looked at while waiting for it, and how long it must read the same to have held still.
LOOK_S = 0.03
QUIET_S = 0.12
SLOW_READ_S = 0.2  # a read of a window that takes longer is not made twice where its picture shows that nothing moved
READY_LOOKS = 3
WAIT_LOOK_S = 0.1  # how often a window is looked at while a plain wait goes on
STAYS_S = 0.7  # how long it must have held still, changed, for the wait to end
# A blinking text cursor is a bar no wider than this.
CURSOR_PX = 4
# How long an app that was just opened may take to put the keyboard in its document, and what was typed to show.
FOCUS_WAIT_S = 1.5
DRAW_WAIT_S = 0.6
KEY_LOOK_S = 0.15
MAX_STROKE = 2000
SCROLL_MAX = 50


def wait_until(ok, most_s=SETTLE_S, step_s=0.02):
    """Asks `ok` until it holds, for at most `most_s` (what was a fixed pause that long): True once it holds."""
    end = time.monotonic() + most_s
    while True:
        if ok():
            return True
        if time.monotonic() >= end:
            return False
        time.sleep(step_s)


class XLib:
    """The few questions every request asks the X server about its windows, asked through libX11 instead of starting
    xprop, xwininfo or xdotool for each (a request asked about a dozen, 3 ms each). It answers in those tools' own
    words, so what reads them is the same either way; anything it does not know, or cannot ask, is theirs as before."""

    def __init__(self):
        import ctypes  # noqa: PLC0415

        self.c = c = ctypes
        self.l = lib = c.CDLL('libX11.so.6')
        lib.XOpenDisplay.restype = c.c_void_p
        lib.XOpenDisplay.argtypes = [c.c_char_p]
        lib.XDefaultRootWindow.restype = c.c_ulong
        lib.XDefaultRootWindow.argtypes = [c.c_void_p]
        lib.XInternAtom.restype = c.c_ulong
        lib.XInternAtom.argtypes = [c.c_void_p, c.c_char_p, c.c_int]
        lib.XGetAtomName.restype = c.c_void_p
        lib.XGetAtomName.argtypes = [c.c_void_p, c.c_ulong]
        lib.XFree.argtypes = [c.c_void_p]
        lib.XGetWindowProperty.argtypes = [c.c_void_p, c.c_ulong, c.c_ulong, c.c_long, c.c_long, c.c_int, c.c_ulong] + [c.c_void_p] * 5
        lib.XQueryPointer.argtypes = [c.c_void_p, c.c_ulong] + [c.c_void_p] * 7
        lib.XTranslateCoordinates.argtypes = [c.c_void_p, c.c_ulong, c.c_ulong, c.c_int, c.c_int] + [c.c_void_p] * 3
        lib.XGetWindowAttributes.argtypes = [c.c_void_p, c.c_ulong, c.c_void_p]
        # A window that closed meanwhile is an answer ("not there"), not the end of this process (Xlib's own handler).
        self.failed = False
        kind = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)

        def on_error(_d, _e):
            self.failed = True
            return 0

        self.handler = kind(on_error)
        lib.XSetErrorHandler.argtypes = [kind]
        lib.XSetErrorHandler.restype = c.c_void_p
        lib.XSetErrorHandler(self.handler)
        self.d = lib.XOpenDisplay(None)
        if not self.d:
            raise OSError('no display')
        self.root = lib.XDefaultRootWindow(self.d)

    def prop(self, w, name):
        """(type, format, values or bytes), or None when the window does not have it; False when the window is gone."""
        c = self.c
        atom = self.l.XInternAtom(self.d, name.encode(), 1)
        if not atom:
            return None
        kind, fmt, n, left, data = c.c_ulong(), c.c_int(), c.c_ulong(), c.c_ulong(), c.c_void_p()
        self.failed = False
        r = self.l.XGetWindowProperty(self.d, w, atom, 0, 1 << 16, 0, 0, c.byref(kind), c.byref(fmt), c.byref(n), c.byref(left), c.byref(data))
        if r != 0 or self.failed:
            return False
        try:
            if not kind.value or not data.value:
                return None
            if fmt.value == 32:
                values = list((c.c_ulong * n.value).from_address(data.value))
            elif fmt.value == 8:
                values = c.string_at(data.value, n.value)
            else:
                return False
            return self.atom(kind.value), fmt.value, values
        finally:
            if data.value:
                self.l.XFree(data)

    def children(self, w):
        """(the window it is in, the windows in it), or None when it is gone."""
        c = self.c
        root, up, kids_, n = c.c_ulong(), c.c_ulong(), c.c_void_p(), c.c_uint()
        self.l.XQueryTree.argtypes = [c.c_void_p, c.c_ulong] + [c.c_void_p] * 4
        self.failed = False
        if not self.l.XQueryTree(self.d, w, c.byref(root), c.byref(up), c.byref(kids_), c.byref(n)) or self.failed:
            return None
        try:
            return up.value, list((c.c_ulong * n.value).from_address(kids_.value)) if kids_.value else []
        finally:
            if kids_.value:
                self.l.XFree(kids_)

    def focus_chain(self):
        """The window X sends keys to (its input focus) and every window around it, innermost first."""
        c = self.c
        w, back, chain = c.c_ulong(), c.c_int(), []
        self.l.XGetInputFocus.argtypes = [c.c_void_p] * 3
        self.l.XGetInputFocus(self.d, c.byref(w), c.byref(back))
        now = w.value
        # 0 and 1: nothing, or whatever the pointer is over.
        while now > 1 and now != self.root and len(chain) < 40:
            chain.append(now)
            found = self.children(now)
            if not found:
                break
            now = found[0]
        return chain

    def grabbed(self, w):
        """Whether a program has taken every key for itself (a password prompt does; so does an open menu): X does not say,
        but refuses a second one. Asked by taking the keyboard for the window that has it (`w`), which that window is not
        told of, and giving it back at once."""
        c = self.c
        self.l.XGrabKeyboard.argtypes = [c.c_void_p, c.c_ulong, c.c_int, c.c_int, c.c_int, c.c_ulong]
        self.l.XUngrabKeyboard.argtypes = [c.c_void_p, c.c_ulong]
        self.l.XSync.argtypes = [c.c_void_p, c.c_int]
        r = self.l.XGrabKeyboard(self.d, w, 1, 1, 1, 0)
        if r == 0:
            self.l.XUngrabKeyboard(self.d, 0)
            self.l.XSync(self.d, 0)
        return r != 0

    def listen(self, w):
        """Ready to be told of the keys that reach the program window `w` is of (X's RECORD). None when that cannot be had."""
        c, l = self.c, self.l
        t = self.t = c.CDLL('libXtst.so.6')
        major, minor = c.c_int(), c.c_int()
        t.XRecordQueryVersion.argtypes = [c.c_void_p] * 3
        used = {code for code, _ in self.keyboard().values()}
        low, high = c.c_int(), c.c_int()
        l.XDisplayKeycodes(self.d, c.byref(low), c.byref(high))
        spare = [code for code in range(high.value, low.value - 1, -1) if code not in used and not self.writes(code)]
        if not spare or not t.XRecordQueryVersion(self.d, c.byref(major), c.byref(minor)):
            return None

        class Said(c.Structure):
            _fields_ = [('base', c.c_ulong), ('time', c.c_ulong), ('seq', c.c_ulong), ('category', c.c_int), ('swapped', c.c_int), ('data', c.c_void_p), ('length', c.c_ulong)]

        heard, code = [], spare[0]
        kind = c.CFUNCTYPE(None, c.c_void_p, c.POINTER(Said))
        t.XRecordFreeData.argtypes = [c.c_void_p]

        def on_data(_closure, said):
            try:
                one = said.contents
                if one.category == 0 and one.data and one.length >= 4:
                    raw = c.string_at(one.data, min(32, one.length * 4))
                    # A key of the core protocol, or of XInput 2 (its key code is the event's "detail").
                    if raw[0] & 0x7F == 2 and raw[1] == code or raw[0] & 0x7F == 35 and int.from_bytes(raw[8:10], sys.byteorder) == 2 and int.from_bytes(raw[16:20], sys.byteorder) == code:
                        heard.append(1)
            finally:
                t.XRecordFreeData(said)

        t.XRecordAllocRange.restype = c.c_void_p
        ranges = (c.c_void_p * 1)(t.XRecordAllocRange())
        c.memmove(ranges[0] + 16, bytes([2, 35]), 2)  # delivered_events: KeyPress to GenericEvent
        t.XRecordCreateContext.restype = c.c_ulong
        t.XRecordCreateContext.argtypes = [c.c_void_p, c.c_int, c.c_void_p, c.c_int, c.c_void_p, c.c_int]
        t.XRecordEnableContextAsync.argtypes = [c.c_void_p, c.c_ulong, kind, c.c_void_p]
        t.XRecordProcessReplies.argtypes = [c.c_void_p]
        self.failed = False
        ctx = t.XRecordCreateContext(self.d, 0, c.byref(c.c_ulong(w)), 1, ranges, 1)
        l.XSync(self.d, 0)
        other = l.XOpenDisplay(None)
        callback = kind(on_data)
        if self.failed or not ctx or not other or not t.XRecordEnableContextAsync(other, ctx, callback, None):
            return None
        l.XConnectionNumber.argtypes = [c.c_void_p]
        ear = {'code': code, 'heard': heard, 'display': other, 'fd': l.XConnectionNumber(other), 'keep': callback, 'context': ctx}
        self.ears.append(ear)
        return ear

    def writes(self, code):
        self.l.XkbKeycodeToKeysym.restype = self.c.c_ulong
        self.l.XkbKeycodeToKeysym.argtypes = [self.c.c_void_p, self.c.c_ubyte, self.c.c_int, self.c.c_int]
        return any(self.l.XkbKeycodeToKeysym(self.d, code, group, level) for group in range(4) for level in range(4))

    def reaches(self, ear):
        """Whether keys go to the program `ear` listens to (`listen`): one that no symbol is on, which writes nothing wherever
        it goes, is pressed, and X says whether that program got it."""
        self.t.XRecordProcessReplies(ear['display'])
        ear['heard'].clear()
        self.strike([ear['code']])
        self.l.XSync(self.d, 0)
        end = time.monotonic() + 0.2
        while not ear['heard'] and time.monotonic() < end:
            select.select([ear['fd']], [], [], 0.02)
            self.t.XRecordProcessReplies(ear['display'])
        return bool(ear['heard'])

    def deaf(self, ear):
        """Ends `listen`: a worker does other requests after this one."""
        self.ears.remove(ear)
        self.l.XCloseDisplay.argtypes = [self.c.c_void_p]
        self.t.XRecordDisableContext.argtypes = self.t.XRecordFreeContext.argtypes = [self.c.c_void_p, self.c.c_ulong]
        self.t.XRecordDisableContext(self.d, ear['context'])
        self.l.XSync(self.d, 0)
        self.t.XRecordProcessReplies(ear['display'])
        self.t.XRecordFreeContext(self.d, ear['context'])
        self.l.XSync(self.d, 0)
        self.l.XCloseDisplay(ear['display'])

    def keyboard(self):
        """{keysym: (key code, whether with Shift)} of the first layout."""
        c, l = self.c, self.l
        self.t = c.CDLL('libXtst.so.6')
        self.t.XTestFakeKeyEvent.argtypes = [c.c_void_p, c.c_uint, c.c_int, c.c_ulong]
        l.XDisplayKeycodes.argtypes = [c.c_void_p] * 3
        l.XGetKeyboardMapping.argtypes = [c.c_void_p, c.c_ubyte, c.c_int, c.c_void_p]
        l.XGetKeyboardMapping.restype = c.c_void_p
        low, high, each = c.c_int(), c.c_int(), c.c_int()
        l.XDisplayKeycodes(self.d, c.byref(low), c.byref(high))
        n = high.value - low.value + 1
        got = l.XGetKeyboardMapping(self.d, low.value, n, c.byref(each))
        if not got:
            return {}
        try:
            syms, out = list((c.c_ulong * (n * each.value)).from_address(got)), {}
        finally:
            l.XFree(got)
        for level in range(min(2, each.value)):
            for i in range(n):
                sym = syms[i * each.value + level]
                if sym:
                    out.setdefault(sym, (low.value + i, level == 1))
        return out

    def unmodified(self):
        """No Shift, Ctrl, Alt or Caps Lock on (Num Lock may be), and the first layout: then a key types what `keyboard` says."""
        c = self.c
        spare = [c.c_ulong(), c.c_ulong(), c.c_int(), c.c_int(), c.c_int(), c.c_int()]
        mask = c.c_uint()
        return bool(self.l.XQueryPointer(self.d, self.root, *(c.byref(q) for q in spare), c.byref(mask))) and not mask.value & 0x60EF

    def alone(self, yes):
        """Until it is let go, no other program's request is taken by the X server: nothing can take the keyboard. The whole
        desktop stands still meanwhile, so a process of its own ends this one if it holds on for longer than HOLD_MOST_S."""
        self.l.XGrabServer.argtypes = self.l.XUngrabServer.argtypes = [self.c.c_void_p]
        self.l.XSync.argtypes = [self.c.c_void_p, self.c.c_int]
        if yes:
            self.guard = self.guard or watchdog()
            os.write(self.guard, b'h')
        (self.l.XGrabServer if yes else self.l.XUngrabServer)(self.d)
        self.l.XSync(self.d, 0)
        if not yes:
            os.write(self.guard, b'r')

    guard, ears, spare, bound = None, [], None, {}

    def bind(self, sym):
        """A key code for a character that is on no key: one that no symbol is on is given it, until `unbind`. An app looks up
        what a key means only when it gets to it, so the code keeps the character meanwhile: put back at once, as xdotool
        does it, a busy app (Chrome) finds nothing on it and the character is lost. None when there is no such code."""
        c, l = self.c, self.l
        if sym not in self.bound:
            if self.spare is None:
                low, high = c.c_int(), c.c_int()
                l.XDisplayKeycodes(self.d, c.byref(low), c.byref(high))
                self.spare = [code for code in range(high.value, low.value - 1, -1) if not self.writes(code)]
            if self.spare:
                code = self.spare.pop()
            elif self.bound:
                # All are in use: the one longest not typed, once the app has surely taken it.
                old = min(self.bound, key=lambda q: self.bound[q][1])
                code, last = self.bound.pop(old)
                time.sleep(max(0.0, last + BOUND_S - time.monotonic()))
            else:
                return None
            self.remap(code, sym)
            self.bound[sym] = (code, 0.0)
        self.bound[sym] = (self.bound[sym][0], time.monotonic())
        return self.bound[sym][0]

    def remap(self, code, sym):
        self.l.XChangeKeyboardMapping.argtypes = [self.c.c_void_p, self.c.c_int, self.c.c_int, self.c.c_void_p, self.c.c_int]
        self.l.XChangeKeyboardMapping(self.d, code, 2, (self.c.c_ulong * 2)(sym, sym), 1)
        self.l.XSync.argtypes = [self.c.c_void_p, self.c.c_int]
        self.l.XSync(self.d, 0)

    def unbind(self):
        if self.bound:
            time.sleep(max(0.0, max(last for _, last in self.bound.values()) + BOUND_S - time.monotonic()))
            for code, _ in self.bound.values():
                self.remap(code, 0)
            self.bound, self.spare = {}, None

    def strike(self, codes):
        """Down in order and up in reverse, sent in one piece: stopped anywhere, no key of it is left down."""
        for code, down in [*((q, 1) for q in codes), *((q, 0) for q in reversed(codes))]:
            self.t.XTestFakeKeyEvent(self.d, code, down, 0)
        self.l.XFlush.argtypes = [self.c.c_void_p]
        self.l.XFlush(self.d)

    def atom(self, a):
        name = self.l.XGetAtomName(self.d, a)
        if not name:
            return ''
        try:
            return self.c.string_at(name).decode('utf-8', 'replace')
        finally:
            self.l.XFree(name)

    def xprop(self, w, name):
        got = self.prop(w, name)
        if got is False:
            return None
        if got is None:
            return f'{name}:  not found.\n'
        kind, fmt, v = got
        if kind == 'WINDOW' and fmt == 32:
            return f'{name}(WINDOW): window id # ' + ', '.join(hex(i) for i in v) + '\n'
        if kind == 'CARDINAL' and fmt == 32:
            return f'{name}(CARDINAL) = ' + ', '.join(str(i) for i in v) + '\n'
        if kind == 'ATOM' and fmt == 32:
            return f'{name}(ATOM) = ' + ', '.join(self.atom(i) for i in v) + '\n'
        if name == 'WM_CLASS' and fmt == 8:
            parts = v.decode('utf-8', 'replace').split('\0')
            if not any('"' in q or '\\' in q for q in parts):
                return f'{name}({kind}) = ' + ', '.join(f'"{q}"' for q in (parts[:-1] if parts[-1:] == [''] else parts)) + '\n'
        return None

    def size(self, w):
        """xwininfo's lines for the window's place, size and whether it is shown."""
        c = self.c

        class Attributes(c.Structure):
            _fields_ = [('x', c.c_int), ('y', c.c_int), ('width', c.c_int), ('height', c.c_int), ('border', c.c_int), ('depth', c.c_int), ('visual', c.c_void_p), ('root', c.c_ulong),
                        ('klass', c.c_int), ('bit_gravity', c.c_int), ('win_gravity', c.c_int), ('backing_store', c.c_int), ('planes', c.c_ulong), ('pixel', c.c_ulong), ('save_under', c.c_int),
                        ('colormap', c.c_ulong), ('map_installed', c.c_int), ('map_state', c.c_int), ('more', c.c_ulong * 8)]

        at, gx, gy, child = Attributes(), c.c_int(), c.c_int(), c.c_ulong()
        self.failed = False
        if not self.l.XGetWindowAttributes(self.d, w, c.byref(at)) or self.failed:
            return None
        if not self.l.XTranslateCoordinates(self.d, w, at.root, -at.border, -at.border, c.byref(gx), c.byref(gy), c.byref(child)) or self.failed:
            return None
        shown = {0: 'IsUnMapped', 1: 'IsUnviewable', 2: 'IsViewable'}.get(at.map_state, '')
        return f'  Absolute upper-left X:  {gx.value}\n  Absolute upper-left Y:  {gy.value}\n  Width: {at.width}\n  Height: {at.height}\n  Map State: {shown}\n'

    def depth(self, w):
        """How many bits a pixel of the window has, or 0."""
        c = self.c
        root, x_, y_, wide, high, border, deep = c.c_ulong(), c.c_int(), c.c_int(), c.c_uint(), c.c_uint(), c.c_uint(), c.c_uint()
        self.l.XGetGeometry.argtypes = [c.c_void_p, c.c_ulong] + [c.c_void_p] * 7
        self.failed = False
        ok = self.l.XGetGeometry(self.d, w, *(c.byref(q) for q in (root, x_, y_, wide, high, border, deep)))
        return deep.value if ok and not self.failed else 0

    def pixels(self, w, width, height, left=0, top=0):
        """The window's pixels, 4 bytes each, or None: this much of it from (left, top). X gives none of them when any is off
        the screen."""
        c = self.c

        class Image(c.Structure):
            _fields_ = [('width', c.c_int), ('height', c.c_int), ('xoffset', c.c_int), ('format', c.c_int), ('data', c.c_void_p), ('byte_order', c.c_int), ('unit', c.c_int), ('bit_order', c.c_int),
                        ('pad', c.c_int), ('depth', c.c_int), ('row', c.c_int), ('bits', c.c_int)]

        self.l.XGetImage.restype = c.POINTER(Image)
        self.l.XGetImage.argtypes = [c.c_void_p, c.c_ulong, c.c_int, c.c_int, c.c_uint, c.c_uint, c.c_ulong, c.c_int]
        self.l.XDestroyImage.argtypes = [c.POINTER(Image)]
        self.failed = False
        image = self.l.XGetImage(self.d, w, left, top, width, height, 0xFFFFFFFF, 2)
        if not image:
            return None
        try:
            i = image.contents
            return c.string_at(i.data, i.row * i.height) if i.bits == 32 and i.row == width * 4 and not self.failed else None
        finally:
            self.l.XDestroyImage(image)

    def answer(self, args):
        """What the tool would print, or None to ask the tool itself."""
        if args[0] == 'xprop' and len(args) == 3 and args[1] == '-root':
            return self.xprop(self.root, args[2])
        if args[0] == 'xprop' and len(args) == 4 and args[1] == '-id' and args[2].isdigit():
            return self.xprop(int(args[2]), args[3])
        if args[0] == 'xwininfo' and args[1:] == ('-root',):
            return self.size(self.root)
        if args[0] == 'xwininfo' and len(args) == 3 and args[1] == '-id' and args[2].isdigit():
            return self.size(int(args[2]))
        if args == ('xdotool', 'getactivewindow'):
            got = self.prop(self.root, '_NET_ACTIVE_WINDOW')
            return f'{got[2][0]}\n' if got and got[1] == 32 and got[2] and got[2][0] else None
        if args == ('xdotool', 'getmouselocation'):
            c = self.c
            r, w, rx, ry, wx, wy, m = c.c_ulong(), c.c_ulong(), c.c_int(), c.c_int(), c.c_int(), c.c_int(), c.c_uint()
            ok = self.l.XQueryPointer(self.d, self.root, *(c.byref(q) for q in (r, w, rx, ry, wx, wy, m)))
            return f'x:{rx.value} y:{ry.value} screen:0 window:{w.value or r.value}\n' if ok else None
        if args[:2] == ('xdotool', 'getwindowname') and len(args) == 3 and args[2].isdigit():
            got = self.prop(int(args[2]), '_NET_WM_NAME')
            return got[2].decode('utf-8', 'replace') + '\n' if got and got[0] == 'UTF8_STRING' and got[1] == 8 else None
        return None


def watchdog():
    """A process that ends this one (however it stands, stopped or frozen) when it does not say within HOLD_MOST_S that it let
    the X server go. The end of a pipe to it: b'h' for held, b'r' for let go. It ends with this process."""
    r, w = os.pipe()
    mine = os.getpid()
    if os.fork():
        os.close(r)
        return w
    try:
        # Its own group, so what stops this one's does not stop it first; and nothing of this one's held open, or the X
        # server would not see its connection close.
        os.setsid()
        signal.signal(signal.SIGTERM, signal.SIG_DFL)
        for fd in [int(f) for f in os.listdir('/proc/self/fd')]:
            if fd != r:
                try:
                    os.close(fd)
                except OSError:
                    pass
        held = False
        while True:
            if not select.select([r], [], [], HOLD_MOST_S if held else None)[0]:
                os.kill(mine, signal.SIGKILL)
                break
            said = os.read(r, 64)
            if not said:
                break
            held = said[-1:] == b'h'
    finally:
        os._exit(0)


_XLIB = None


def xlib():
    """This process's own connection to the X server, or None: opened at the first question, never before serve() forks."""
    global _XLIB
    if _XLIB is False or WAYLAND or not ENV.get('DISPLAY') or ENV.get('FL_UI_XTOOLS'):
        return None
    try:
        _XLIB = _XLIB or XLib()
    except Exception:  # noqa: BLE001
        _XLIB = False
    return _XLIB or None


def ask_x(args):
    """An X question answered without starting a program, or None."""
    global _XLIB
    if args[0] not in ('xprop', 'xwininfo', 'xdotool'):
        return None
    if args[0] == 'xdotool' and args[1] not in ('getactivewindow', 'getmouselocation', 'getwindowname'):
        return None
    lib = xlib()
    if not lib:
        return None
    try:
        return lib.answer(args)
    except Exception:  # noqa: BLE001
        _XLIB = False
        return None


def x(*args, data=None, timeout=TIMEOUT_S, apart=False):
    """Runs a tool. `apart`: in a group of its own, so that it finishes (lets its keys go) when this helper's is stopped."""
    said = ask_x(args) if data is None else None
    if said is not None:
        return subprocess.CompletedProcess(list(args), 0, said, '')
    try:
        return subprocess.run(list(args), input=data, capture_output=True, text=True, timeout=timeout, **({'start_new_session': True} if apart else {}))
    except (FileNotFoundError, subprocess.TimeoutExpired) as e:
        return subprocess.CompletedProcess(list(args), 127, '', str(e))


# ---- Windows (X11) ----


def stacking():
    """Client windows, the top one first (none under Wayland: there X sees only XWayland's)."""
    if WAYLAND:
        return []
    r = x('xprop', '-root', '_NET_CLIENT_LIST_STACKING')
    order = [int(i, 16) for i in reversed(re.findall(r'0x[0-9a-fA-F]+', r.stdout))]
    if order:
        return order
    # Some window managers publish only the unordered client list on first map.
    # Never guess stacking order. A single active, listed client is unambiguous.
    clients = re.findall(r'0x[0-9a-fA-F]+', x('xprop', '-root', '_NET_CLIENT_LIST').stdout)
    if len(clients) == 1 and int(clients[0], 16) == active_window():
        return [int(clients[0], 16)]
    return []


def prop(w, name):
    return x('xprop', '-id', str(w), name).stdout


_PIDS = {}


def window_pid(w):
    """The window's process: asked once a request for each window (it does not change), as every window is gone through
    several times. Not remembered by `watch`, which runs on while windows come and go."""
    if w in _PIDS:
        return _PIDS[w]
    m = re.search(r'=\s*(\d+)', prop(w, '_NET_WM_PID'))
    pid = int(m.group(1)) if m else None
    if pid is not None and ARGS[:1] != ['watch']:
        _PIDS[w] = pid
    return pid


def window_title(w):
    r = x('xdotool', 'getwindowname', str(w))
    return r.stdout.rstrip('\n') if r.returncode == 0 else ''


def window_classes(w):
    """WM_CLASS: [instance, class] ("libreoffice", "libreoffice-calc" for a Calc window of soffice)."""
    return re.findall(r'"([^"]*)"', prop(w, 'WM_CLASS'))


def geometry(w):
    """The window's client area on screen, or None when it is not shown."""
    out = x('xwininfo', '-id', str(w)).stdout
    def num(label):
        m = re.search(rf'{label}:\s*(-?\d+)', out)
        return int(m.group(1)) if m else None
    if 'IsViewable' not in out:
        return None
    gx, gy, gw, gh = num('Absolute upper-left X'), num('Absolute upper-left Y'), num('Width'), num('Height')
    if None in (gx, gy, gw, gh) or gw <= 0 or gh <= 0:
        return None
    return {'x': gx, 'y': gy, 'width': gw, 'height': gh}


def process_name(pid):
    try:
        with open(f'/proc/{pid}/comm', encoding='utf-8') as f:
            return f.read().strip()
    except OSError:
        return ''


def desktop_dirs():
    home = ENV.get('XDG_DATA_HOME') or os.path.join(os.path.expanduser('~'), '.local', 'share')
    return [os.path.join(d, 'applications') for d in [home, *(ENV.get('XDG_DATA_DIRS') or '/usr/local/share:/usr/share').split(':')] if d]


_DESKTOP = None


def desktop_names():
    """Each shown app entry's Name, by its StartupWMClass, by the program its Exec runs (past `env` and its
    VAR=value words) and by the entry's own id (its file name without .desktop, which a window's WM_CLASS names when
    the entry has no StartupWMClass), lower case. The first folder wins, as the desktop's own menus do."""
    global _DESKTOP
    if _DESKTOP is not None:
        return _DESKTOP
    by_class, by_program, by_id, with_options = {}, {}, {}, {}
    for d in desktop_dirs():
        try:
            files = sorted(f for f in os.listdir(d) if f.endswith('.desktop'))
        except OSError:
            continue
        for f in files:
            try:
                with open(os.path.join(d, f), encoding='utf-8', errors='replace') as fh:
                    text = fh.read(65536)
            except OSError:
                continue
            entry = text.split('[Desktop Entry]', 1)[-1].split('\n[', 1)[0]
            keys = dict(re.findall(r'^([A-Za-z]+)=(.*)$', entry, re.M))
            if keys.get('Type') != 'Application' or keys.get('NoDisplay') == 'true' or keys.get('Hidden') == 'true' or not keys.get('Name'):
                continue
            words = [w for w in keys.get('Exec', '').split() if '%' not in w]
            if words and os.path.basename(words[0]) == 'env':
                words = words[1:]
            while words and '=' in words[0] and not words[0].startswith('-'):
                words = words[1:]
            if keys.get('StartupWMClass'):
                by_class.setdefault(keys['StartupWMClass'].lower(), keys['Name'])
            if words:
                # The entry that just runs the program names it, not one that opens a part of it ("mousepad --preferences"
                # is "Text Editor Settings", and sorted first it named every Mousepad window).
                (by_program if len(words) == 1 else with_options).setdefault(os.path.basename(words[0]).lower(), keys['Name'])
            by_id.setdefault(f[: -len('.desktop')].lower(), keys['Name'])
    _DESKTOP = (by_class, {**with_options, **by_program}, by_id)
    return _DESKTOP


def name_for(classes, proc, tables):
    """An app's name from its window's WM_CLASS words (class first, then instance) and its process name: the menu
    entry that names that class (StartupWMClass, else the entry's id), else the entry that runs the program, else the
    class or the process. One soffice process shows Writer and Calc windows: by class each is named as its own entry
    ("LibreOffice Calc"), where the process alone ("soffice.bin") named neither."""
    by_class, by_program, by_id = tables
    for c in reversed([c for c in classes if c]):
        hit = by_class.get(c.lower()) or by_id.get(c.lower())
        if hit:
            return hit
    # Its start, recovery and import windows carry only the class "Soffice", which nobody calls it.
    if classes and proc.lower().startswith('soffice') and proc.lower() not in by_program:
        return 'LibreOffice'
    return by_program.get(proc.lower()) or (classes[-1] if classes else '') or proc


def app_name(pid, w=None):
    """The app's name as its menu entry gives it (the name system_open takes), else its window class or process."""
    return name_for(window_classes(w) if w else [], process_name(pid), desktop_names()) or f'process {pid}'


def dialog_over(w, pid):
    """The app's own shown dialog that waits over `w` (WM_TRANSIENT_FOR, modal), or `w`: opened from the background, a
    Save As box is never the active window, and the window under it takes nothing until it is answered."""
    for _ in range(4):
        above = next((c for c in stacking() if c != w and window_pid(c) == pid and f'{w:#x}' in prop(c, 'WM_TRANSIENT_FOR').lower().split()
                      and '_NET_WM_STATE_MODAL' in prop(c, '_NET_WM_STATE') and geometry(c)), None)
        if above is None:
            break
        w = above
    return w


def front_window(pid):
    """The app's window to work in: FL_UI_WINDOW when given (and still there), else its top shown window."""
    pin = ENV.get('FL_UI_WINDOW')
    if WAYLAND:
        return None
    if pin and pin.isdigit():
        w = int(pin)
        if w in stacking() and window_pid(w) == pid and geometry(w):
            return dialog_over(w, pid)
        known = {int(k) for k in ENV.get('FL_UI_KNOWN', '').split(',') if k.isdigit()}
        newer = [c for c in stacking() if window_pid(c) == pid and c not in known and geometry(c)]
        if known and newer:
            return newer[0]
        fail('window-gone', wanted=pin)
    for w in stacking():
        if window_pid(w) == pid and geometry(w):
            return dialog_over(w, pid)
    return None


def active_window():
    r = x('xdotool', 'getactivewindow')
    if r.returncode == 0 and r.stdout.strip().isdigit():
        return int(r.stdout.strip())
    # Xfwm may expose the 32-bit id followed by zero padding, rejected by xdotool.
    raw = x('xprop', '-root', '_NET_ACTIVE_WINDOW').stdout
    ids = [int(v, 16) for v in re.findall(r'0x[0-9a-fA-F]+', raw)]
    return ids[0] if ids and ids[0] and not any(ids[1:]) else None


def focused_pid():
    w = active_window()
    return window_pid(w) if w else None


def click_menu_item(e, pid):
    """A real click on an item of an open GTK menu, only where that point is on the item and on a window of the app. Pressed
    through AT-SPI, GTK opens the item's dialog from inside that call: the app then answers nobody on that connection, and
    the first key pressed in the dialog stops it for good (Audacity's Generate > Tone..., then Return). The app itself must say
    that this item, and no other, is the one under the pointer before the button goes down: another window of the app, or a
    submenu, may lie over it. False: not done, and it is pressed the old way."""
    try:
        if WAYLAND or (e.get_toolkit_name() or '').lower() not in ('gtk', 'gail') or role_word(e) != 'menu item' or not has(e, 'SHOWING') or not usable(e):
            return False
        c, box = e.get_component_iface(), extents(e)
        if not c or not box:
            return False
        cx, cy = int(box[0] + box[2] // 2), int(box[1] + box[3] // 2)
        if not c.contains(cx, cy, Atspi.CoordType.SCREEN) or window_pid(owner_at(cx, cy)[1]) != pid:
            return False
        if chosen(e) is not False:
            # Chosen before the pointer came (by a key, or it was there): that says nothing of where the pointer is now.
            away = next((b for k in kids(e.get_parent()) if k != e and has(k, 'SHOWING') and usable(k) for b in [extents(k)] if b), None)
            if not away or x('xdotool', 'mousemove', str(int(away[0] + away[2] // 2)), str(int(away[1] + away[3] // 2)), timeout=4).returncode != 0:
                return False
            if not wait_until(lambda: chosen(e) is False, 0.4):
                return False
        if x('xdotool', 'mousemove', str(cx), str(cy), timeout=4).returncode != 0 or not wait_until(lambda: chosen(e), 0.4):
            return False
        r = x('xdotool', 'click', '1', timeout=4)
    except Exception:  # noqa: BLE001
        return False
    # Cut off, it may have clicked all the same: never pressed a second time.
    return None if r.returncode == 127 else r.returncode == 0


def click_button(e, w, front, ident):
    """A button of a GTK window pressed by a real click, for the reason click_menu_item has: a dialog that opens from inside
    AT-SPI's press (Xournal++'s Save) leaves the app answering nobody, and the first key typed into it stops it for good.
    Only where the button is the control at its own centre, shown and enabled; else False, and it is pressed the old way."""
    try:
        if WAYLAND or not w or (e.get_toolkit_name() or '').lower() not in ('gtk', 'gail') or role_name(e) != 'push button' or not has(e, 'SHOWING') or not usable(e):
            return False
        box = extents(e)
        return bool(box) and under(front, int(box[0] + box[2] // 2), int(box[1] + box[3] // 2)).get('id') == ident and click_centre(e, w, reveal=False, watched=True)
    except Exception:  # noqa: BLE001
        return False


def list_box(e):
    """The parts beside the switch of a LibreOffice list box ("Line spacing", a style): its combo box and its text, both hidden
    and without a word of what they hold. The switch is all it shows, with no name. None for any other control."""
    try:
        if role_name(e) != 'toggle button' or e.get_name():
            return None
        group = e.get_parent()
        beside = kids(group, 6) if group else []
        hidden = [k for k in beside if role_name(k) in ('combo box', 'text') and not has(k, 'SHOWING')]
        return hidden if len(hidden) == len(beside) - 1 and any(role_name(k) == 'combo box' for k in hidden) else None
    except Exception:  # noqa: BLE001
        return None


def toolbar_box(e):
    """Whether it is a box of LibreOffice's toolbar ("Font Name", "Font Size"): one named panel that says nothing of the field in it."""
    if role_name(e) != 'panel' or not e.get_name() or not e.get_value_iface() or not e.get_action_iface():
        return False
    bar = e.get_parent()
    return bool(bar) and role_name(bar) == 'tool bar'


def enter_in_box(e, value, w, front, pid):
    """Clicks in a toolbar's box, writes `value` over what it holds and enters it, as a person does. '' when that was done.
    LibreOffice tells a place as if its window had no title bar: a click there opened a file dialog, and the text went into
    that (30 Dec 2026). So the place is told from the window's own, and nothing is written before the keyboard is seen to
    have left the document: chosen whole and typed over there, the text would replace all of it."""
    if not re.fullmatch(r'[ -~]{1,80}', value):
        return 'that control does not take this action'
    try:
        r, at = e.get_component_iface().get_extents(Atspi.CoordType.WINDOW), geometry(w)
    except Exception:  # noqa: BLE001
        r = at = None
    if not r or not at or r.width < 30 or r.height <= 0:
        return 'it is not in sight'
    had = keyboard_at(front) if front else None
    if had is None or had is front:
        return 'FriedLiver cannot tell what has the keyboard now: click in the document first'
    # Its left part: the arrow at its right opens the list.
    spot = (int(at['x'] + r.x + r.width // 3), int(at['y'] + r.y + r.height // 2))
    if owner_at(*spot)[1] != w:
        return 'something is over it'

    def left():
        had.clear_cache_single()
        return not has(had, 'FOCUSED')

    x('xdotool', 'mousemove', str(spot[0]), str(spot[1]), 'click', '1', timeout=4)
    if not wait_until(left, 1.0) or active_window() != w:
        return 'the box did not take the keyboard, so nothing was written'
    kb = Keyboard(pid)
    why, went = kb.key('ctrl+a')
    if not why and went:
        type_text(value, kb, TYPE_DELAY_MS)
        why, went = kb.key('Return')
    if why or not went:
        return why or 'the key events could not be made'
    wait_until(lambda: not left(), 0.6)
    return ''


def pick_from_list(opener, value, pid):
    """Opens a list box's list, clicks the row that says `value` and sees the list close. '' when that was done, else why not."""
    def rows():
        found = []
        for top in kids(atspi_app(pid), 30):
            if role_name(top) != 'window' or not has(top, 'SHOWING'):
                continue
            waiting = [top]
            while waiting:
                n = waiting.pop(0)
                if role_name(n) == 'table cell':
                    found.append(n)
                else:
                    waiting.extend(kids(n, 400))
        return found

    if rows():
        return 'another list is open: close it with Escape first'
    if not opener.get_action_iface().do_action(0) or not wait_until(rows, 1.5):
        return 'its list did not open'
    cells = [(c, clean(c.get_name(), 160)) for c in rows()]
    want = value.strip().casefold()
    row = next((c for c, n in cells if n.casefold() == want), None)
    if row is None:
        some = [c for c, n in cells if n.casefold().startswith(want)] if want else []
        # "greater than" for "is greater than": the only one, or the only one that ends so.
        some = some or [c for c, n in cells if len(want) > 2 and n.casefold().endswith(' ' + want)]
        row = some[0] if len(some) == 1 else None

    def away():
        if rows():
            x('xdotool', 'key', 'Escape', timeout=4)
            wait_until(lambda: not rows(), 1)

    if row is None:
        away()
        names = [n for _, n in cells if n]
        return f'it has no choice of that name. Its choices: {", ".join(names[:60])}{", …" if len(names) > 60 else ""}'
    shown = row.get_parent().get_component_iface().get_extents(Atspi.CoordType.SCREEN)
    size = x('xdotool', 'getdisplaygeometry', timeout=4).stdout.split()
    bottom = int(size[1]) if len(size) == 2 else 1 << 15

    def middle():
        b = row.get_component_iface().get_extents(Atspi.CoordType.SCREEN)
        cx, cy = b.x + min(b.width, 60) // 2, b.y + b.height // 2
        return (cx, cy) if b.height > 0 and shown.y <= b.y and cy < min(shown.y + shown.height, bottom) else None

    at = middle()
    if at is None:
        # Further down a long list: given the keyboard, its row scrolls into sight.
        row.get_component_iface().grab_focus()
        wait_until(lambda: middle() is not None, 0.6)
        at = middle()
    if at is None:
        away()
        return 'the row could not be brought into sight'
    x('xdotool', 'mousemove', '--sync', str(at[0]), str(at[1] - 1), 'mousemove', str(at[0]), str(at[1]), 'click', '1', timeout=4)
    if not wait_until(lambda: not rows(), 1.5):
        away()
        return 'its list did not take the click'
    return ''


def chosen(item):
    """Whether this item of its menu is the chosen one, and none beside it: asked of the app anew. None when it does not say:
    the item is not among what it answers, or some of the menu is missing from the answer."""
    beside = item.get_parent()
    if not beside:
        return None
    beside.clear_cache_single()
    n = child_count(beside)
    items = kids(beside, count=n)
    if not items or len(items) != n:
        return None
    mine, others = None, False
    for k in items:
        k.clear_cache_single()
        st = states(k)
        if not st:
            return None
        if k == item:
            mine = has(k, 'SELECTED', st)
        elif has(k, 'SELECTED', st):
            others = True
    return None if mine is None else mine and not others


def click_centre(e, w, reveal=True, watched=False):
    """A real left click on the middle of a control in window w, only when that point is on the control and w is on
    top there. In the background (FL_UI_BACKGROUND) the person's window and pointer are put back afterwards. `reveal`:
    a control off the shown part is first brought into view by its first action (never for a text field, whose first
    action can be "activate", which sends what it holds). `watched`: the caller looks for what the click did itself
    (changed), so no fixed pause comes first; in the background it stays, before the person's pointer goes back."""
    c = e.get_component_iface()
    if not c:
        return False
    back = ENV.get('FL_UI_BACKGROUND')
    before = active_window()
    spot = re.findall(r'(\w+):(\d+)', x('xdotool', 'getmouselocation').stdout) if back else []
    if before != w:
        x('xdotool', 'windowactivate', '--sync', str(w), timeout=4)
        # As soon as it is the active window (it was a fixed SETTLE_S pause, then the same check).
        if not wait_until(lambda: active_window() == w):
            return False
    off = [0, 0]

    def centre():
        box = c.get_extents(Atspi.CoordType.SCREEN)
        area = geometry(w)
        if not area or box.width <= 0 or box.height <= 0:
            return None
        off[:] = off_by(c, box)
        cx, cy = box.x + off[0] + box.width // 2, box.y + off[1] + box.height // 2
        inside = area['x'] <= cx < area['x'] + area['width'] and area['y'] <= cy < area['y'] + area['height']
        return (cx, cy) if inside else None

    try:
        at = centre()
        if at is None and reveal:
            # Off the shown part of the page: focusing the control scrolls it into view (web pages do).
            act = e.get_action_iface()
            if act and act.get_n_actions():
                act.do_action(0)
            else:
                c.grab_focus()
            time.sleep(SETTLE_S)
            at = centre()
        if at is None or not c.contains(at[0] - off[0], at[1] - off[1], Atspi.CoordType.SCREEN) or owner_at(*at)[1] != w:
            return False
        cx, cy = at
        # Not "--sync": where the pointer is there already (the same button again) it waits for a move that never comes.
        there = lambda: dict(re.findall(r'(\w+):(-?\d+)', x('xdotool', 'getmouselocation').stdout))  # noqa: E731
        if x('xdotool', 'mousemove', str(cx), str(cy), timeout=4).returncode != 0 or not wait_until(lambda: (there().get('x'), there().get('y')) == (str(cx), str(cy)), 0.4):
            return False
        x('xdotool', 'click', '1', timeout=4)
        if back or not watched:
            time.sleep(SETTLE_S)
        return True
    finally:
        if back:
            if before and before != w:
                x('xdotool', 'windowactivate', str(before), timeout=4)
            where = dict(spot)
            if where.get('x', '').isdigit() and where.get('y', '').isdigit():
                x('xdotool', 'mousemove', where['x'], where['y'], timeout=4)


def other_app_in_front(w):
    """Whether the active window is another app's window of the same process as w (soffice shows Writer and Calc: their
    WM_CLASS differs). A dialog (WM_TRANSIENT_FOR says whose) is never taken for one."""
    a = active_window()
    if not a or not w or a == w or window_pid(a) != window_pid(w) or 'window id' in prop(a, 'WM_TRANSIENT_FOR'):
        return False
    mine, theirs = window_classes(w), window_classes(a)
    return bool(mine and theirs) and mine != theirs


def bring_to_front(pid, w):
    def there():
        return focused_pid() == pid and not other_app_in_front(w)

    if there():
        return True
    if ENV.get('FL_UI_RESTORE') and not THEIRS:
        front = active_window()
        if front and window_pid(front) != pid:
            THEIRS.update(window=front, pid=pid, at=re.findall(r'\b[xy]:(\d+)', x('xdotool', 'getmouselocation').stdout)[:2])
    x('xdotool', 'windowactivate', '--sync', str(w), timeout=4)
    return wait_until(there)


def owner_at(sx, sy, skip=()):
    """The pid whose window is on top at a screen point (FriedLiver's own, in skip, are passed over)."""
    for w in stacking():
        g = geometry(w)
        if g and g['x'] <= sx < g['x'] + g['width'] and g['y'] <= sy < g['y'] + g['height']:
            pid = window_pid(w)
            if pid in skip:
                continue
            return pid, w
    return None, None


def workarea():
    m = re.findall(r'\d+', x('xprop', '-root', '_NET_WORKAREA').stdout.split('=')[-1])
    if len(m) >= 4:
        return {'x': int(m[0]), 'y': int(m[1]), 'width': int(m[2]), 'height': int(m[3])}
    g = root_size()
    return {'x': 0, 'y': 0, **g}


def root_size():
    out = x('xwininfo', '-root').stdout
    w = re.search(r'Width:\s*(\d+)', out)
    h = re.search(r'Height:\s*(\d+)', out)
    return {'width': int(w.group(1)) if w else 0, 'height': int(h.group(1)) if h else 0}


def wm_state(w):
    return prop(w, '_NET_WM_STATE')


# ---- Controls (AT-SPI) ----

ROLE_WORDS = {
    'push button': 'button', 'button': 'button', 'toggle button': 'switch', 'check box': 'checkbox', 'radio button': 'radio button',
    'menu item': 'menu item', 'check menu item': 'menu item', 'radio menu item': 'menu item', 'tearoff menu item': 'menu item',
    'menu': 'menu', 'popup menu': 'menu', 'menu bar': 'menu bar', 'frame': 'window', 'window': 'window', 'dialog': 'dialog',
    'alert': 'dialog', 'file chooser': 'dialog', 'color chooser': 'dialog', 'font chooser': 'dialog', 'label': 'text',
    'static': 'text', 'paragraph': 'text', 'caption': 'text', 'heading': 'heading', 'link': 'link', 'image': 'image', 'icon': 'image',
    'list': 'list', 'list box': 'list', 'list item': 'row', 'table': 'table', 'tree table': 'outline', 'tree': 'outline',
    'table cell': 'cell', 'tree item': 'row', 'table row': 'row', 'page tab': 'tab', 'page tab list': 'tabs',
    'combo box': 'combo box', 'scroll pane': 'scroll area', 'slider': 'slider', 'spin button': 'stepper', 'tool bar': 'toolbar',
    'document web': 'web page', 'document frame': 'web page', 'panel': 'group', 'filler': 'group', 'section': 'group',
    'grouping': 'group', 'viewport': 'group', 'form': 'group', 'landmark': 'group', 'status bar': 'group',
    'entry': 'text field', 'search box': 'search field', 'password text': 'text field', 'terminal': 'text area',
}
SHOWN_UNNAMED = {'button', 'text field', 'text area', 'search field', 'checkbox', 'switch', 'radio button', 'menu button', 'slider',
                 'combo box', 'tab', 'tabs', 'stepper', 'web page', 'row', 'table', 'list', 'outline', 'toolbar', 'dialog', 'window', 'menu bar'}
NO_VALUE = {'text', 'heading', 'link', 'button', 'menu item', 'menu', 'image', 'group', 'window'}
PRESS_NAMES = ('click', 'press', 'activate', 'jump', 'toggle', 'open')
# Actions that only move focus. Web pages in Qt (Falkon and others) give a button only "SetFocus", and doing it
# presses nothing, so a press there is a real click on the control's centre instead.
FOCUS_ONLY = ('setfocus', 'focus', 'grabfocus')


def S(name):
    return getattr(Atspi.StateType, name)


def states(e):
    try:
        return e.get_state_set()
    except Exception:  # noqa: BLE001
        return None


def usable(e):
    # GTK 4 leaves ENABLED out while it still says SENSITIVE (a window behind others): only a control with neither is off.
    return has(e, 'ENABLED') or has(e, 'SENSITIVE')


def has(e, name, st=None):
    st = st or states(e)
    return bool(st and st.contains(S(name)))


def role_name(e):
    try:
        return e.get_role_name() or ''
    except Exception:  # noqa: BLE001
        return ''


def is_secure(e, r=None):
    return (role_name(e) if r is None else r) == 'password text'


def text_of(e):
    try:
        if e.get_text_iface():
            return Atspi.Text.get_text(e, 0, Atspi.Text.get_character_count(e))
    except Exception:  # noqa: BLE001
        pass
    return None


def page_link(e):
    """Where a link in a page goes, for an agent to open several at once; '' where that is no address or a long one."""
    try:
        link = e.get_hyperlink()
        uri = link.get_uri(0) if link else ''
    except Exception:
        return ''
    return uri if re.fullmatch(r'https?://[!-~]{1,300}', uri or '') else ''


def role_word(e, r=None):
    r = role_name(e) if r is None else r
    if r == 'text':
        st = states(e)
        if has(e, 'EDITABLE', st):
            return 'text field' if has(e, 'SINGLE_LINE', st) else 'text area'
        return 'text'
    if r == 'toggle button' and list_box(e):
        return 'combo box'
    return ROLE_WORDS.get(r, r or 'control')


# Stands for a control inside a text (a page, a toolbar): the control is listed on its own, so this says nothing.
EMBEDDED = '\ufffc'


def clean(s, limit):
    s = re.sub(r'\s+', ' ', (s or '').replace(EMBEDDED, ' ')).strip()
    return s[: limit - 1] + '…' if len(s) > limit else s


# A value is cut at VALUE_SHORT, unless FriedLiver asks for one control's whole text (FL_UI_VALUE_MAX, set when it reads
# inside a control): then up to that much. Its line breaks are kept: FriedLiver says how many lines a short one has.
VALUE_SHORT = 300
VALUE_LONGEST = 20000


def value_max():
    try:
        n = int(ENV.get('FL_UI_VALUE_MAX', ''))
    except ValueError:
        return VALUE_SHORT
    return max(VALUE_SHORT, min(VALUE_LONGEST, n))


def lines(s, limit):
    s = re.sub(r'\r\n?', '\n', s or '')
    s = re.sub(r'[\x00-\x08\x0b-\x1f\x7f]', ' ', s).strip()
    return s[: limit - 1] + '…' if len(s) > limit else s


def name_of(e, role):
    # Read whole for an approval (FL_UI_VALUE_MAX): a change past the cut would not be seen.
    # What a text says is its name: a mail cut at 160 was looked at again, and then photographed.
    most = 2000 if value_max() > VALUE_SHORT else 1000 if role == 'text' else 160
    try:
        n = clean(e.get_name(), most)
        if n:
            return n
        d = clean(e.get_description(), most)
        if d:
            return d
        for rel in e.get_relation_set() or []:
            if rel.get_relation_type() == Atspi.RelationType.LABELLED_BY and rel.get_n_targets():
                n = clean(rel.get_target(0).get_name(), most)
                if n:
                    return n
        if role in ('text', 'heading', 'link'):
            return clean(text_of(e), most)
        if role == 'combo box':
            # The label of a list box is its hidden parts' (list_box).
            n = next((n for k in list_box(e) or [] for n in [name_of(k, '')] if n), '')
            if n:
                return n
        attrs = e.get_attributes() or {}
        return clean(attrs.get('placeholder-text', ''), most)
    except Exception:  # noqa: BLE001
        return ''


def date_parts(e):
    """The parts of a page's date or time field (Chromium), by what each says it is first ("Month Due"), and its first part: a
    date has year, month and day, a time hours, minutes and, on some computers, AM/PM."""
    parts, waiting = {}, kids(e, 12)
    while waiting and len(parts) < 7:
        n = waiting.pop(0)
        if role_name(n) == 'spin button':
            m = re.match(r'(Year|Month|Day|Hours|Minutes|Seconds|AM/PM)\b', n.get_name() or '')
            if m:
                parts[m.group(1).lower()] = n
        else:
            waiting[:0] = kids(n, 12)
    return parts


def part_value(n):
    try:
        return int(n.get_value_iface().get_current_value())
    except Exception:  # noqa: BLE001
        return 0


def date_value(e):
    """What a page's date or time field holds, "2027-01-12" or "09:30", or None where it is no such field or is not all filled."""
    p = date_parts(e)
    if {'year', 'month', 'day'} <= p.keys():
        y, m, d = (part_value(p[k]) for k in ('year', 'month', 'day'))
        return f'{y:04}-{m:02}-{d:02}' if y and m and d else None
    if {'hours', 'minutes'} <= p.keys():
        # An empty part and midnight's are both 0: the page writes a filled one with two figures ("00"), an empty one "0".
        # Without the time a filled field was told as an empty one, and an agent spent 18 s on finding out (sky-057).
        def shows(n):
            try:
                return (n.get_attributes() or {}).get('valuetext', '')
            except Exception:  # noqa: BLE001
                return ''

        h, m, half = shows(p['hours']), shows(p['minutes']), part_value(p['am/pm']) if 'am/pm' in p else None
        if len(h) == len(m) == 2 and h.isdecimal() and m.isdecimal() and half != 0:
            return f'{int(h) if half is None else int(h) % 12 + (12 if half == 2 else 0):02}:{m}'
    return None


def as_date(text):
    """The parts a written date or time gives a page's field: {} for one that is not surely read (03/04/2027 is two dates, and
    is taken as the field itself shows it: by its own order, in fill_date)."""
    text = text.strip()
    if m := re.fullmatch(r'(\d{4})-(\d{1,2})-(\d{1,2})', text):
        return {'year': int(m[1]), 'month': int(m[2]), 'day': int(m[3])}
    if m := re.fullmatch(r'(\d{1,2})[/.](\d{1,2})[/.](\d{4})', text):
        return {'first': int(m[1]), 'second': int(m[2]), 'year': int(m[3])}
    if m := re.fullmatch(r'(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:([ap])\.?m\.?)?', text, re.I):
        h, half = int(m[1]), (m[3] or '').lower()
        if h > 23 or int(m[2]) > 59 or (half and not 1 <= h <= 12):
            return {}
        return {'hours': h % 12 + (12 if half == 'p' else 0) if half else h, 'minutes': int(m[2])}
    return {}


def fill_date(e, value):
    """Fills a page's date or time field (Chromium), which takes keys only, each of its parts by itself, and reads it back.
    None for a field or a value that is no such thing."""
    p, want = date_parts(e), as_date(value)
    if not p or not want:
        return None
    if 'first' in want:
        order = [k for k in p if k in ('month', 'day')]
        if len(order) != 2:
            return None
        want = {order[0]: want['first'], order[1]: want['second'], 'year': want['year']}
    if 'am/pm' in p and 'hours' in want:
        want['am/pm'] = 1 if want['hours'] < 12 else 2
        want['hours'] = want['hours'] % 12 or 12
    if set(p) - {'seconds'} != set(want):
        return None
    def here(n):
        n.clear_cache_single()
        return has(n, 'FOCUSED')

    kb = Keyboard(focused_pid(), lambda: '' if any(here(n) for n in p.values()) else 'another field took the keyboard', 10)
    ways = [k for k in p if k in want]
    c = p[ways[0]].get_component_iface()
    if not c or not c.grab_focus() or not wait_until(lambda: here(p[ways[0]])):
        fail('the field did not take the keyboard')
    for k, then in zip(ways, [*ways[1:], None]):
        type_text('AP'[want[k] - 1] if k == 'am/pm' else f'{want[k]:0{4 if k == "year" else 2}}', kb, TYPE_DELAY_MS)
        # A part that is full goes on to the next by itself; a year that may get a fifth figure does not.
        if then and not wait_until(lambda then=then: here(p[then]), 0.2, 0.02):
            kb.key('Right')
            if not wait_until(lambda then=then: here(p[then]), 0.5, 0.02):
                fail('the field did not take the keyboard')

    def holds():
        for n in p.values():
            n.clear_cache_single()
        return all(part_value(p[k]) == want[k] for k in want if k != 'am/pm')

    if not wait_until(holds, 0.6, 0.03):
        fail('the field does not hold that date after it was typed: ' + ', '.join(f'{k} {part_value(p[k])}' for k in p))
    return True


def value_of(e, role):
    if role in NO_VALUE:
        return None
    if role == 'date editor' and from_chromium(e):
        return date_value(e)
    if role in ('checkbox', 'switch', 'radio button'):
        return 'on' if has(e, 'CHECKED') or has(e, 'PRESSED') else 'off'
    t = (text_of(e) or '').replace(EMBEDDED, ' ').strip()
    if t:
        return lines(t, value_max())
    try:
        v = e.get_value_iface()
        if v:
            return str(v.get_current_value())
    except Exception:  # noqa: BLE001
        pass
    return None


CHOICES = 24


def choices(e, ident):
    """What a read says of a drop-down in a web page, also while it is closed: its choices with their ids, and the one that is
    chosen where exactly one says so. {} for one that is no such list, or too long to list (it is read by itself)."""
    try:
        if not from_chromium(e) or has(e, 'EDITABLE'):
            return {}
        out, look = [], [(e, ident, 0)]
        while look:
            at, where, depth = look.pop(0)
            n = child_count(at)
            if n > CHOICES:
                return {}
            for i in range(n):
                k = at.get_child_at_index(i)
                if k is None:
                    return {}
                if role_name(k) in ('menu item', 'list item', 'option'):
                    out.append((k, f'{where}.{i}', clean(k.get_name() or '', 80)))
                elif depth < 2:
                    look.append((k, f'{where}.{i}', depth + 1))
            if len(out) > CHOICES:
                return {}
        on = [name for k, _, name in out if has(k, 'SELECTED')]
        return {'choices': [{'id': at, 'name': name} for _, at, name in out], **({'chosen': on[0]} if len(on) == 1 else {})} if out and all(name for _, _, name in out) else {}
    except Exception:  # noqa: BLE001
        return {}


def ticked(e, kind):
    """Whether a cell or a line of a list or a tree has its box ticked; None for one that has none to tell of. (GTK's own box is
    a cell with no name, so a read lists it only for a fingerprint of the window.)"""
    if kind not in ('table cell', 'tree item', 'list item', 'table row', 'check menu item', 'radio menu item', 'check box', 'icon'):
        return None
    st = states(e)
    if st and (st.contains(S('CHECKED')) or st.contains(S('CHECKABLE')) or st.contains(S('INDETERMINATE'))):
        return 'half' if st.contains(S('INDETERMINATE')) else 'on' if st.contains(S('CHECKED')) else 'off'
    return None


SHEET_ROWS, SHEET_COLS, SHEET_S = 40, 14, 0.4


def sheet_rows(e, deadline):
    """What the cells of a large table hold that are on the screen now, a row at a time ('row 2: A2 "Alpha", B2 "3"'): a sheet says
    it has a billion cells, and only those of its first row were read. [] where the table does not tell."""
    until = min(deadline, time.time() + SHEET_S)
    try:
        t, area = e.get_table_iface(), extents(e)
        if not t or not area:
            return []
        c = e.get_component_iface()
        told = c.get_extents(Atspi.CoordType.SCREEN)
        first = c.get_accessible_at_point(told.x + 6, told.y + 6, Atspi.CoordType.SCREEN)
        i = first.get_index_in_parent() if first is not None and role_name(first) == 'table cell' else -1
        top, left = (t.get_row_at_index(i), t.get_column_at_index(i)) if i >= 0 else (0, 0)
        out, blank = [], 0
        for r in range(max(0, top), min(t.get_n_rows(), max(0, top) + SHEET_ROWS)):
            held, gap = [], 0
            for c in range(max(0, left), min(t.get_n_columns(), max(0, left) + SHEET_COLS)):
                if time.time() > until:
                    return out + ['(more rows were not read)']
                cell = t.get_accessible_at(r, c)
                if cell is None or not has(cell, 'SHOWING'):
                    break
                text = clean(text_of(cell) or '', 60)
                gap = 0 if text else gap + 1
                if text:
                    held.append(f'{clean(name_of(cell, "cell"), 12) or c + 1} "{text}"')
                elif gap > 3:
                    break
            blank = 0 if held else blank + 1
            if held:
                out.append(f'row {r + 1}: ' + ', '.join(held))
            elif blank > 3:
                break
        return out
    except Exception:  # noqa: BLE001
        return []


def child_count(e):
    try:
        return max(0, int(e.get_child_count()))
    except Exception:  # noqa: BLE001
        return 0


def kids(e, most=None, deadline=None, count=None):
    """A control's children: the first `most` (KIDS_MOST unless given), none asked for past `deadline` (time.time()).
    Each child is a call to the app, and a LibreOffice Calc sheet says it has a million rows of cells: asking for them
    all never ended (a read of Calc on a Linux run). `count`: how many it has, where that was just asked."""
    out = []
    for i in range(min(child_count(e) if count is None else count, KIDS_MOST if most is None else most)):
        if deadline is not None and time.time() > deadline:
            break
        try:
            c = e.get_child_at_index(i)
        except Exception:  # noqa: BLE001
            break
        if c is not None:
            out.append(c)
    return out


# Where LibreOffice's window is on the screen (told once per request, by the window worked in); None for every other app.
OFFICE_AT = None


def off_by(c, r):
    """How far a place LibreOffice tells for the screen is from where it is. Its document and toolbars tell their place in the
    window for both, without the title bar: A1's middle was in the column's head, and a click there chose the whole column
    (30 Dec 2026). Its menus and dialogs, whose two answers differ, tell it right."""
    if not OFFICE_AT:
        return 0, 0
    own = c.get_extents(Atspi.CoordType.WINDOW)
    return OFFICE_AT if (own.x, own.y) == (r.x, r.y) else (0, 0)


def extents(e):
    try:
        c = e.get_component_iface()
        if c:
            r = c.get_extents(Atspi.CoordType.SCREEN)
            if r.width > 0 and r.height > 0:
                dx, dy = off_by(c, r)
                return r.x + dx, r.y + dy, r.width, r.height
    except Exception:  # noqa: BLE001
        pass
    return None


def atspi_app(pid):
    if not Atspi:
        return None
    try:
        desk = Atspi.get_desktop(0)
        for a in kids(desk):
            if a.get_process_id() == pid:
                return a
    except Exception:  # noqa: BLE001
        return None
    return None


def roots(app, title, by_title=False):
    """[front window, its menu bar] as AT-SPI objects: the active window, else the one titled as the X window, else the
    first. by_title: the active one is another app's of the same process (other_app_in_front), so the title goes first."""
    frames = [c for c in kids(app) if role_name(c) in ('frame', 'window', 'dialog', 'alert', 'file chooser')]
    active = next((f for f in frames if has(f, 'ACTIVE')), None)
    titled = next((f for f in frames if title and clean(f.get_name(), 400) == clean(title, 400)), None)
    front = (titled or active if by_title else active or titled) or (frames[0] if frames else None)
    return Roots(front)


class Roots:
    """[front window, its menu bar]. The menu bar is looked for only when it is asked for: that goes through the top of the
    window, one call to the app for each control, and was most of what every question about a big window took (LibreCAD:
    0.12 of 0.15 s), where only a read with menus and an id inside the menu bar need it."""

    def __init__(self, front):
        self.front, self.looked, self.bar = front, False, None

    def __getitem__(self, i):
        if i == 0:
            return self.front
        if i != 1:
            raise IndexError(i)
        if not self.looked:
            self.looked, self.bar = True, menu_bar(self.front)
        return self.bar


def menu_bar(front):
    if not front:
        return None
    queue, seen = [(front, 0)], 0
    while queue and seen < 400:
        node, depth = queue.pop(0)
        seen += 1
        if role_name(node) == 'menu bar':
            return node
        if depth < 6:
            queue.extend((k, depth + 1) for k in kids(node))
    return None


def resolve(root_list, ident):
    parts = ident.split('.')
    if not parts or not all(p.isdigit() for p in parts) or int(parts[0]) > 1:
        return None
    node = root_list[int(parts[0])]
    for p in parts[1:]:
        if node is None:
            return None
        # Counted as a read lists them, and only as far as that child: never all of a sheet's cells.
        ks = kids(node, int(p) + 1)
        node = ks[int(p)] if int(p) < len(ks) else None
    return node


def window_identity(front):
    if not front:
        return 'none'
    ex = extents(front) or (0, 0, 0, 0)
    h = 0xcbf29ce484222325
    for b in f'{role_name(front)}|{ex[2]}x{ex[3]}|{front.get_name() or ""}'.encode():
        h = ((h ^ b) * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF
    return f'{h:016x}'


def dialog_of(e):
    node = e
    for _ in range(40):
        try:
            node = node.get_parent()
        except Exception:  # noqa: BLE001
            return None
        if node is None:
            return None
        if role_name(node) in ('dialog', 'alert', 'file chooser'):
            return node
    return None


def dialog_question(e):
    d = dialog_of(e)
    if not d:
        return ''
    words, queue = [], [d]
    while queue and len(words) < 12:
        n = queue.pop(0)
        if role_name(n) in ('label', 'static', 'paragraph') and n.get_name():
            words.append(clean(n.get_name(), 200))
        queue.extend(kids(n))
    return clean(' '.join(words), 400)


def dialog_default(e):
    d = dialog_of(e)
    if not d:
        return ''
    queue = [d]
    while queue:
        n = queue.pop(0)
        if role_name(n) == 'push button' and has(n, 'IS_DEFAULT'):
            return name_of(n, 'button')
        queue.extend(kids(n))
    return ''


def exe_of(pid):
    """The program a process runs, or '' where it is not told."""
    try:
        return os.path.realpath(f'/proc/{pid}/exe', strict=True)
    except OSError:
        return ''


def hidden_chooser(w, pid, front):
    """A file dialog with none of its controls to read (Chrome's own): it takes a path typed from "/" or "~" by itself."""
    panel = dialog_window(w, pid, front).get('panel') or {}
    return panel.get('kind') == 'file' and not panel.get('seen')


def dialog_window(w, pid, front):
    """What the window itself says of being a dialog, as FriedLiver must know it before a file is handed to a website: a
    file chooser may be drawn by the browser with none of its controls to read (Chrome's GTK one, 24 Dec: the page behind it
    is all AT-SPI has), or by the desktop's portal, another process, whose window says over which one it stands. {} for any
    other window. A page can say none of this: the role, the type and the window under it are set by the toolkit."""
    raw = role_name(front) if front else ''
    role = prop(w, 'WM_WINDOW_ROLE').lower() if w else ''
    chooser = 'filechooser' in role or raw == 'file chooser' or (raw == 'dialog' and any(role_name(k) == 'file chooser' for k in kids(front, 5)))
    m = re.search(r'0x[0-9a-f]+', prop(w, 'WM_TRANSIENT_FOR').lower()) if w else None
    under = int(m.group(0), 16) if m else 0
    owner = window_pid(under) if under else None
    if not chooser and not (under and 'DIALOG' in prop(w, '_NET_WM_WINDOW_TYPE')) and not (owner and owner != pid):
        return {}
    # Read, if the tree's front window is this one: a dialog there too, and by the same title.
    seen = bool(front) and role_word(front) == 'dialog' and (not w or clean(front.get_name() or '', 400) == clean(window_title(w), 400))
    return {'panel': {'kind': 'file' if chooser else 'dialog', 'seen': seen, **({'over': app_name(owner, under), 'overPid': owner, 'overPath': exe_of(owner)} if owner else {})}}


def selected_cells(e, after):
    """The places, among a table's children, of the cells of its selected rows (the first 20) that come at `after` or later."""
    try:
        t = e.get_table_iface()
        rows = list(t.get_selected_rows() or [])[:20] if t else []
        cols = min(t.get_n_columns(), 12) if rows else 0
        return [i for i in (t.get_index_at(r, c) for r in rows for c in range(cols)) if i >= after]
    except Exception:  # noqa: BLE001
        return []


def select_item(e):
    """Selects a control where its list, or the table it is a cell of, selects it. A GTK table says no to its cells one by one
    and takes a row."""
    try:
        parent = e.get_parent()
        sel = parent.get_selection_iface() if parent else None
        if sel and sel.select_child(e.get_index_in_parent()):
            return True
        node = e
        for _ in range(4):
            up = node.get_parent()
            if up is None:
                return False
            table = up.get_table_iface() if role_name(up) in ('table', 'tree table') else None
            if table:
                row = table.get_row_at_index(node.get_index_in_parent())
                if row < 0:
                    return False
                # That one alone, as a click selects it.
                for other in list(table.get_selected_rows() or []):
                    if other != row:
                        table.remove_row_selection(other)
                return bool(table.is_row_selected(row) or (table.add_row_selection(row) and table.is_row_selected(row)))
            node = up
    except Exception as err:  # noqa: BLE001
        if app_went(err) and 'Did not receive a reply' in str(err):
            raise
    return False


def row_ready(e):
    """Before a table's cell is opened by its own action: GTK's apps then take the row that is selected, whichever cell was
    asked (a real file dialog, 24 Dec), so its own row is selected first. False where another one stays selected."""
    if role_name(e) != 'table cell' or from_chromium(e) or select_item(e):
        return True
    node = e
    try:
        for _ in range(4):
            node = node.get_parent()
            table = node.get_table_iface() if node is not None and role_name(node) in ('table', 'tree table') else None
            if table:
                return not list(table.get_selected_rows() or [])
    except Exception:  # noqa: BLE001
        return False
    return True


def framed(e, front):
    r = extents(e)
    if not r:
        return {}
    clip = extents(front) if front else None
    if clip:
        x0, y0 = max(r[0], clip[0]), max(r[1], clip[1])
        x1, y1 = min(r[0] + r[2], clip[0] + clip[2]), min(r[1] + r[3], clip[1] + clip[3])
        if x1 - x0 < 1 or y1 - y0 < 1:
            return {}
        r = (x0, y0, x1 - x0, y1 - y0)
    return {'frame': [float(v) for v in r]}


def typing_steps(value):
    """The order text is typed in: ('type', line) for each line with something on it, and ('return', the line just
    before) between lines. xdotool types a newline as the Linefeed key, which GTK and most toolkits ignore, so a newline
    is the Return key; and the line before it is waited for (line_arrived) first, since an address bar takes Return as
    soon as it comes, with whatever of the line has arrived by then ("…/file" then Return went to "…/fil")."""
    steps, prev = [], None
    for line in value.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        if prev is not None:
            steps.append(('return', prev))
        if line:
            steps.append(('type', line))
        prev = line
    return steps


def unhurried(line):
    """A short text for something that is no text field, as the pieces to press with a pause between: a key that comes
    again while its button is still going down is not taken (KCalc: 48879 was 4879 with up to 0.2 s between keys)."""
    parts = []
    for ch in line:
        if parts and ch not in parts[-1]:
            parts[-1] += ch
        else:
            parts.append(ch)
    return parts


def as_typed(text):
    """Text as compared with what was typed: an app may capitalise a first letter, curl a quote or keep a space as a
    no-break one, and the line has arrived all the same."""
    for a, b in (('\u00a0', ' '), ('\u2018', "'"), ('\u2019', "'"), ('\u201c', '"'), ('\u201d', '"')):
        text = text.replace(a, b)
    return unicodedata.normalize('NFKC', text).casefold()


def typing_spot(e, text):
    """(the text without what is selected in it, where typing goes in it) of a field that holds `text`, or None."""
    try:
        if Atspi.Text.get_n_selections(e):
            r = Atspi.Text.get_selection(e, 0)
            a, b = sorted((r.start_offset, r.end_offset))
        else:
            a = b = Atspi.Text.get_caret_offset(e)
    except Exception:  # noqa: BLE001
        return None
    return (text[:a] + text[b:], a) if 0 <= a <= b <= len(text) else None


def came_in(base, spot, value, now):
    """Whether a field that held `base` holds `value` too now, all of it: not merely a copy of it that was there before."""
    if spot is not None and as_typed(base[:spot] + value + base[spot:]) == as_typed(now):
        return True
    want, was, now = as_typed(value), as_typed(base), as_typed(now)
    return bool(want) and now.count(want) > was.count(want) and len(now) >= len(was) + len(want)


def typed_as(base, value, now):
    """For a field that does not hold the text as typed: (what is there instead, what of the text is not in it). Nothing
    missing: the app wrote it its own way (a number's commas, a spelling put right, a smiley)."""
    p = 0
    while p < min(len(base), len(now)) and base[p] == now[p]:
        p += 1
    q = 0
    while q < min(len(base), len(now)) - p and base[-1 - q] == now[-1 - q]:
        q += 1
    landed = now[p:len(now) - q]
    want, got = [Counter(' '.join(as_typed(t).split())) for t in (value, landed)]
    # What was there and was written anew ("1,234" and a 5: "12,345") is no part of what was typed.
    lacks = want - (got - Counter(as_typed(base[p:len(base) - q])))
    # Signs that became a symbol: a smiley, an arrow, a long dash.
    if set(lacks) <= set(string.punctuation) and any(not c.isascii() for c in got - want):
        return landed, ''
    # A word that is gone takes a space with it: the letters say it.
    return landed, ''.join(c for c in lacks if c != ' ') or ''.join(lacks)


def line_arrived(field, line, was=None):
    """Before a Return: until the line just typed shows in the field, as soon as it does, for at most RETURN_WAIT_S. A
    field that cannot be read (no AT-SPI tree, or no text in it to read) gets a short pause instead. False only when
    the field can be read and the line never showed. `was`: what the field held before the line (typing_spot), so that a
    copy of the line that was there already is not taken for it."""
    if not line:
        return True
    if field is not None and text_of(field) is not None:
        want = as_typed(line)
        if was:
            return wait_until(lambda: came_in(*was, line, text_of(field) or ''), RETURN_WAIT_S, 0.03) or not typed_as(was[0], line, text_of(field) or '')[1]
        return wait_until(lambda: want in as_typed(text_of(field) or ''), RETURN_WAIT_S, 0.03)
    time.sleep(RETURN_PAUSE_S)
    return True


def focus_by_click(text_field, grabbed, moved):
    """Whether `act … focus` clicks the control's centre: only a field that takes text, and only when the app refused
    AT-SPI's focus or the focus did not move to the field."""
    return bool(text_field) and not (grabbed and moved)


def child_count(e):
    try:
        return e.get_child_count()
    except Exception:  # noqa: BLE001 (a control that went away)
        return 0


def from_chromium(e):
    try:
        return (e.get_toolkit_name() or '').lower() == 'chromium'
    except Exception:  # noqa: BLE001
        return False


def all_focused(front):
    """Everything a Chromium window says is focused, asked in one question: its page can have tens of thousands of controls
    (12,000: 0.2 s this way, 5 s one by one). It says so with an error when it cannot tell: nothing is typed on a guess."""
    kinds, own = Atspi.CollectionMatchType, Atspi.StateSet.new([Atspi.StateType.FOCUSED])
    rule = Atspi.MatchRule.new(own, kinds.ALL, {}, kinds.ALL, [], kinds.ALL, [], kinds.ALL, False)
    return front.get_collection_iface().get_matches(rule, Atspi.CollectionSortOrder.CANONICAL, 50, True) or []


def password_in(front):
    """Whether a password field of this window has the keyboard, asked before every key typed where no field is known to have
    it: in one question where the app takes one (GTK: 3 ms; going through Xournal++'s window took 100 to 150)."""
    began = time.monotonic()
    c = front.get_collection_iface()
    if not c:
        if time.monotonic() - began >= NO_ANSWER_S:
            must_answer(front)
        e = focused_in(front)
        return e is not None and is_secure(e)
    kinds, own = Atspi.CollectionMatchType, Atspi.StateSet.new([Atspi.StateType.FOCUSED])
    rule = Atspi.MatchRule.new(own, kinds.ALL, {}, kinds.ALL, [Atspi.Role.PASSWORD_TEXT], kinds.ANY, [], kinds.ALL, False)
    return bool(c.get_matches(rule, Atspi.CollectionSortOrder.CANONICAL, 1, True))


NOT_TOLD = 'what has the keyboard could not be told'


class Untold(Exception):
    """What in a panel has the keyboard could not be told."""


# More controls than this in a panel are not gone through: then it cannot be told what in it has the keyboard.
PANEL_MOST = 4000


def have_keyboard(e):
    """The controls in `e` (or `e` itself) that say they have the keyboard and have none in them that says so. Untold when the
    innermost of them may still have it for something in it that could not be read: a control that answers with no state at
    all (libatspi gives that for a question that failed, and Qt for a control that is hidden and off: Octave, KCalc), one that
    is not handed over (LibreCAD's tabs), or more of them than PANEL_MOST. Beside one that surely has it, those do not matter."""
    seen = 0

    def within(n):
        nonlocal seen
        seen += 1
        n.clear_cache_single()
        st = n.get_state_set()
        unsure = st is None or st.is_empty()
        focused = not unsure and st.contains(S('FOCUSED'))
        role = n.get_role_name() if focused else ''
        # A table, a list or a tree has it itself: its cells only say which of them is chosen, and an editor in one takes it
        # over. A text field too: what draws its text, in it, says so with it.
        if ROLE_WORDS.get(role) in ('table', 'list', 'outline') or (focused and takes_text(n)):
            return [n], False
        found = []
        # What does not show and does not say it has the keyboard has nothing in it that has.
        if n is e or focused or unsure or st.contains(S('SHOWING')):
            try:
                count = n.get_child_count()
                unsure = unsure or not 0 <= count <= PANEL_MOST - seen
                for i in range(min(max(0, count), max(0, PANEL_MOST - seen))):
                    k = n.get_child_at_index(i)
                    if k is None:
                        unsure = True
                        continue
                    inside, doubt = within(k)
                    found, unsure = found + inside, unsure or doubt
            except Exception:  # noqa: BLE001
                unsure = True
        # A tab says so beside the field that has it: it settles nothing.
        if any(role_word(k) != 'tab' for k in found):
            return found, False
        if focused and unsure:
            raise Untold
        return found or ([n] if focused else []), unsure

    # Looked at once more before it is given up: a control may have gone while it was asked.
    for again in (True, False):
        try:
            seen = 0
            found, _ = within(e)
            if found:
                return found
        except Untold:
            pass
        except Exception as err:  # noqa: BLE001
            if not again:
                raise Untold from err
        if again:
            time.sleep(LOOK_S)
    # It cannot be told, or the keyboard has just moved on.
    raise Untold


# The control that has the keyboard, and the panel that says it has it for what is in it.
_IN_PANEL = []


def innermost(e):
    """What has the keyboard, of a control that says it has it: in Qt a panel says so while something in it does (Octave's
    Command Window), and the button that Return presses, or the password field that is typed into, was taken for the panel.
    Where the app takes one question for all its controls (GTK, Chromium) no panel says so. A nameless area in it says
    nothing that the panel does not: then it is the panel, as before. (A tab says so beside the field: focused_in goes past it.)"""
    if is_secure(e) or takes_text(e) or role_word(e) in ('tab', 'table', 'list', 'outline') or e.get_collection_iface():
        return e
    n = foremost(have_keyboard(e))
    if n is e:
        return e
    role = role_word(n)
    if not is_secure(n) and not takes_text(n) and not name_of(n, role) and (role not in SHOWN_UNNAMED or role in ('window', 'dialog', 'toolbar', 'menu bar')):
        return e
    _IN_PANEL[:] = [n, e]
    return n


def only_keyboard(front):
    """The one control in this window that has the keyboard and is typed into, or None: there are several, it is the window
    itself, or it is not known. That one, not the panel that says it has it too."""
    try:
        e = focused_in(front)
        found = [] if e is None or e == front else [e] if takes_text(e) or e.get_collection_iface() else have_keyboard(e)
    except Untold:
        return None
    return found[0] if len(found) == 1 and found[0] != front and not is_secure(found[0]) and role_word(found[0]) not in NOT_FOR_TYPING else None


def keyboard_name(e, role):
    """The name of what has the keyboard. A nameless place to write in goes by the panel it is in: that it is a console, say."""
    name = name_of(e, role)
    if name or role in NOT_FOR_TYPING or not _IN_PANEL or _IN_PANEL[0] is not e:
        return name
    return name_of(_IN_PANEL[1], role_word(_IN_PANEL[1]))


def keyboard_at(front):
    """focused_in, before anything is typed or pressed: where it cannot be told, nothing is."""
    try:
        return focused_in(front)
    except Untold:
        fail(NOT_TOLD)


def no_reply(err):
    return app_went(err) and any(t in str(err) for t in ('Did not receive a reply', 'timeout from dbind'))


def must_answer(e):
    """An error (no_reply) when the app does not answer at all: to most questions the library then says "no" or "nothing",
    after a second or two, as if the app had said so."""
    e.clear_cache_single()
    e.get_role_name()


def foremost(focused):
    """Which of several focused controls has the keyboard: a password field, else a field, else a button or the like, else
    the page, else what is left."""
    def rank(e):
        role = role_word(e)
        return 0 if is_secure(e) else 1 if takes_text(e) else 2 if role in NOT_FOR_TYPING else 4 if role == 'web page' else 5 if role == 'group' else 3

    return min(focused, key=rank, default=None)


def set_number(e, value):
    """A stepper's number set as its value, not as text: with only its text changed it shows the new number while the app
    still has the old one (LibreOffice's Insert Table: 3 in the box, 2 in the table). None when it is no stepper, or the
    value is no plain number: then it is filled as any field. Refused outside what it takes, which it would clip."""
    if role_name(e) != 'spin button' or not re.fullmatch(r'\s*-?\d+(\.\d+)?\s*', value):
        return None
    v = e.get_value_iface()
    if not v:
        return None
    # Only where the value is the number shown: "1.50 cm" may be counted in something else.
    # And only where the app answers for it: Chrome says a number box has a value and gives an error when asked.
    n = float(value)
    try:
        if abs(float((text_of(e) or '').strip()) - v.get_current_value()) > 1e-6:
            return None
        low, high = v.get_minimum_value(), v.get_maximum_value()
    except Exception as err:  # noqa: BLE001
        if isinstance(err, ValueError) or app_went(err):
            return None
        raise
    if low < high and not low <= n <= high:
        fail(f'it takes a number from {low:g} to {high:g}')
    if not v.set_current_value(n):
        return None
    return wait_until(lambda: abs(v.get_current_value() - n) < 1e-6)


class Keyboard:
    """Whether keys still go to the window they are meant for: asked before each one. Keys sent through X go to whatever has
    the keyboard, so a password prompt that comes up while text is typed would take the rest of it."""

    WINDOW = 'another window took the keyboard'
    PASSWORD = 'a password field took the keyboard'
    UNTOLD = NOT_TOLD
    SLOW = 'the app takes too long to say what has the keyboard'

    def __init__(self, pid, within=None, most=ASK_MOST_S):
        """Made while the right window is in front. `within`: asks the app what in that window has the keyboard, and answers
        why no key may go there, or ''; `most`: how long all its answers together may take."""
        self.pid, self.within, self.most = pid, within, most
        self.w, self.lib = active_window(), xlib()
        # The app does not answer at all (`within` says so by its error): it is not asked again, X still is.
        self.mute = False
        self.spent, self.settled, self.at, self.map, self.ear = 0.0, False, None, None, None

    def own_popup(self):
        clients = stacking()
        return any(c not in clients and window_pid(c) == self.pid and geometry(c) for c in (self.lib.children(self.lib.root) or (0, []))[1])

    def holds(self):
        chain = self.lib.focus_chain()
        self.at = chain[:1]
        return self.w in chain or any(window_pid(c) == self.pid for c in chain)

    def taken(self):
        """Whether a program has every key for itself, and it is not known to be this app. An open menu or list of the
        app's own does too: only when it has a window of that kind up is X asked whether a key reaches it, since a
        tooltip looks the same."""
        if not self.lib.grabbed(self.at[0]):
            return False
        return not self.ear or not self.lib.reaches(self.ear)

    def lost(self):
        """Why the next key may not be sent, or ''. Asked before every one, the app too, however slow it is to say."""
        try:
            if self.w is None or active_window() != self.w:
                return self.WINDOW
            if self.lib:
                # Just brought to the front, a window can be the active one a moment before it has the keyboard.
                if not (self.holds() if self.settled else wait_until(self.holds, 0.3)):
                    return self.WINDOW
                self.settled = True
                if self.lib.grabbed(self.at[0]):
                    if self.ear is None:
                        self.ear = self.own_popup() and self.lib.listen(self.w) or False
                    if self.taken():
                        return self.WINDOW
            if self.within:
                if self.spent > self.most:
                    return self.SLOW
                began = time.monotonic()
                try:
                    why = self.within()
                except Exception as err:  # noqa: BLE001
                    if not no_reply(err):
                        raise
                    why, self.within, self.mute = '', None, True
                self.spent += time.monotonic() - began
                if why:
                    return why
        except Exception:  # noqa: BLE001
            return self.UNTOLD
        return ''

    def fits(self, n):
        """Before a text of `n` characters: '' or why not, as `lost`, and also when the app is so slow to answer that the
        text could not all be typed: better none of it than a part."""
        why = ''
        for _ in range(2):
            before = self.spent
            why = self.lost()
            if why or (self.spent - before) * n <= self.most:
                return why
        return self.SLOW

    def press(self, syms):
        """The keys (keysyms, modifiers first) pressed together, in the same moment as the last look at where they go: no
        other program can take the keyboard between the two. Why not, or ''; None when this cannot press them
        (another layout, a modifier held down, no key to spare for a character that is on none): then nothing was sent."""
        lib = self.lib
        if not lib:
            return None
        try:
            if self.map is None:
                self.map = lib.keyboard()
        except (OSError, AttributeError):
            self.map = {}
        keys = [self.map.get(s) for s in syms]
        if len(syms) == 1 and not keys[0] and self.map:
            code = lib.bind(syms[0])
            keys = [(code, False) if code else None]
        if not all(keys):
            return None
        codes = [code for code, _ in keys]
        if keys[-1][1]:
            shift = self.map.get(0xFFE1)
            if not shift:
                return None
            codes.insert(0, shift[0])
        for _ in range(5):
            why = self.lost()
            if why:
                return why
            try:
                lib.alone(True)
                try:
                    if lib.focus_chain()[:1] == self.at and (lib.prop(lib.root, '_NET_ACTIVE_WINDOW') or (0, 0, [0]))[2][:1] == [self.w] and not self.taken():
                        if not lib.unmodified():
                            return None
                        lib.strike(codes)
                        return ''
                finally:
                    lib.alone(False)
            except OSError:
                return self.UNTOLD
        return self.WINDOW

    def key(self, combo):
        """A key, with its modifiers ("ctrl+shift+a"), as `press` sends it, else xdotool. (why not, whether it went)"""
        why = None
        if self.lib:
            self.lib.l.XStringToKeysym.restype = self.lib.c.c_ulong
            names = {'ctrl': 'Control_L', 'alt': 'Alt_L', 'shift': 'Shift_L'}
            why = self.press([self.lib.l.XStringToKeysym(names.get(k, k).encode()) for k in combo.split('+')])
        if why is None:
            why = self.lost()
            if not why:
                return '', x('xdotool', 'key', '--clearmodifiers', combo, apart=True).returncode == 0
        return why, not why


class Typist:
    """For what Keyboard.press cannot type: one xdotool that types what it is given, a character at a time, and says when each
    is done: starting one for every character took twice as long, and one for a whole line could not be stopped inside it.
    In a group of its own: when this helper is stopped it still lets go of the key it has down, and ends."""

    def __init__(self):
        self.p = subprocess.Popen(['xdotool', '-'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env={**ENV, 'FL_DOLLAR': '$'}, start_new_session=True)

    def type(self, ch, delay):
        # Its script takes a word in either quotes; "$" begins a variable's name there, in quotes too.
        word = '$FL_DOLLAR' if ch == '$' else '"\'"' if ch == "'" else f"'{ch}'"
        try:
            self.p.stdin.write(f'type --clearmodifiers --delay {delay} -- {word}\ngetmouselocation\n'.encode())
            self.p.stdin.flush()
            return bool(select.select([self.p.stdout], [], [], TIMEOUT_S)[0]) and bool(self.p.stdout.readline())
        except OSError:
            return False

    def close(self):
        for f in (self.p.stdin, self.p.stdout):
            try:
                f.close()
            except OSError:
                pass
        try:
            self.p.wait(2)
        except subprocess.TimeoutExpired:
            self.p.kill()


def keysym(ch):
    n = ord(ch)
    return 0xFF09 if ch == '\t' else n if 0x20 <= n < 0x7F or 0xA0 <= n < 0x100 else 0x1000000 + n


def at_once(e, value, base, spot):
    """Puts all of `value` where typing goes in text field `e`, in one step: True once the app took it, False when nothing was
    done and it is to be typed. As Windows' text boxes are written to (system.ts PtType), and faster than any key: 8 ms a
    character was most of what a step with a paragraph took. Only a GTK text field, that has the keyboard at this moment and
    is no password field, with nothing selected in it (keys replace that, and undo it in one). A tab moves on, and a line
    break in a field of one line is its Return: those are keys, whatever they do in that app."""
    if spot is None or len(value) <= SHORT_TEXT or not value.replace('\n', '').isprintable():
        return False
    try:
        e.clear_cache_single()
        if is_secure(e) or not has(e, 'FOCUSED') or not has(e, 'EDITABLE') or role_name(e) not in ('text', 'entry'):
            return False
        if (e.get_toolkit_name() or '').lower() not in ('gtk', 'gail') or from_chromium(e) or ('\n' in value and not has(e, 'MULTI_LINE')):
            return False
        et = e.get_editable_text_iface()
        if not et or Atspi.Text.get_n_selections(e) or text_of(e) != base or Atspi.Text.get_caret_offset(e) != spot:
            return False
        return bool(et.insert_text(spot, value, len(value.encode('utf-8'))))
    except Exception:  # noqa: BLE001
        # Whether it was put in cannot be told: typed after it, it could be there twice.
        return text_of(e) != base


def type_text(text, kb, delay, done=0, of=0):
    """Types it, asking before every character whether the keyboard is still where it should be. Fails at the first that
    may not be sent, with how many of all the characters (`of`) were typed: `done` before this text."""
    typist, of = None, of or len(text)
    if text and not done:
        stop_if(kb.fits(of), 0, of)
    try:
        due = 0.0
        for n, ch in enumerate(text):
            # `delay` from one key to the next: what the looks take is part of it.
            time.sleep(max(0.0, due - time.monotonic()))
            due = time.monotonic() + delay / 1000
            why = kb.press([keysym(ch)])
            if why == '':
                continue
            stop_if(why or kb.lost(), done + n, of)
            try:
                typist = typist or Typist()
                typed = typist.type(ch, delay)
            except OSError:
                typed = False
            if not typed:
                fail(f'the key events could not be made after {done + n} of {of} characters', typed=done + n, of=of)
    finally:
        if typist:
            typist.close()


def stop_if(why, done, of):
    if why:
        fail(f'{why}, so typing stopped after {done} of {of} characters: the text is not all typed', typed=done, of=of)


def fill_by_keys(e, value):
    """Fills a page's field that takes no value from outside (Chromium): the keyboard put in it, its text chosen, the new
    text typed over it. Only a field that surely has the keyboard. A line break in a field of several lines is Shift+Return:
    a new line there, and where Return alone would send. What it holds is compared after."""
    value = value.replace('\r\n', '\n').replace('\r', '\n')
    if '\n' in value and not has(e, 'MULTI_LINE'):
        fail('it is a field of one line, and its text has several: give it without line breaks')
    c = e.get_component_iface()
    if not c or not c.grab_focus() or not wait_until(lambda: has(e, 'FOCUSED')):
        fail('the field did not take the keyboard')

    def elsewhere():
        e.clear_cache_single()
        return '' if has(e, 'FOCUSED') else 'another field took the keyboard'

    kb = Keyboard(focused_pid(), elsewhere, 10)
    for k in ['ctrl+a'] if value else ['ctrl+a', 'Delete']:
        why, went = kb.key(k)
        if why:
            fail(f'{why}, so nothing was typed')
        if not went:
            fail('the key events could not be made')
    done, rows = 0, value.split('\n')
    for i, row in enumerate(rows):
        if i:
            why, went = kb.key('shift+Return')
            if why or not went:
                fail(f'{why or "the key events could not be made"}, so typing stopped after {done} of {len(value)} characters: the text is not all typed', typed=done, of=len(value))
            done += 1
        type_text(row, kb, TYPE_DELAY_MS, done, len(value))
        done += len(row)
    # How a page keeps its lines is its own (a paragraph each, a blank one with a mark in it): their words are compared.
    words = (lambda t: ' '.join(as_typed(t).replace(EMBEDDED, ' ').split())) if len(rows) > 1 else as_typed
    if not wait_until(lambda: words(text_of(e) or '') == words(value), 0.6, 0.03):
        fail('the field does not hold that text after it was typed')
    return True


_HAD_FOCUS = []


def still_focused(front):
    """The control that had the keyboard at the last look, if it has it now, or None. Going through a big window for it took
    half a second or more, two or three times a step (LibreCAD). It is asked anew, never taken from what the library
    remembers of it: that it has the keyboard and shows, that it still takes text, and that this window holds it."""
    if not _HAD_FOCUS:
        return None
    e = _HAD_FOCUS[0]
    try:
        up = e
        for _ in range(60):
            up.clear_cache_single()
            if up == front:
                break
            up = up.get_parent()
            if up is None:
                return None
        else:
            return None
        st = states(e)
        if has(e, 'FOCUSED', st) and has(e, 'SHOWING', st) and (is_secure(e) or takes_text(e)):
            return e
    except Exception:  # noqa: BLE001
        pass
    _HAD_FOCUS.clear()
    return None


def focused_in(front, limit=4000):
    """What has the keyboard. Qt marks a tab focused along with the field that has it (LibreCAD's command line), so
    past something that takes no text the rest is looked through for a field that does (a password field counts: it is
    refused where it is found). Not past a sheet or a canvas, and then not into tables, lists and trees: a spreadsheet's
    table has millions of cells, and asking for them all crashed LibreOffice. A Chromium browser keeps its page and its
    toolbar focused beside the field in them, a password field too: it is asked for all of them, and those two are the
    answer only when nothing else is. Untold when it cannot be told what in a panel has it (innermost)."""
    if from_chromium(front):
        return foremost(all_focused(front))
    had = still_focused(front)
    if had is not None:
        return had
    queue, seen, first = [front], 0, None
    while queue and seen < limit:
        n = queue.pop(0)
        seen += 1
        st = states(n)
        if has(n, 'FOCUSED', st):
            n = innermost(n)
            if is_secure(n) or takes_text(n) or role_word(n) not in NOT_FOR_TYPING:
                _HAD_FOCUS[:] = [n]
                return n
            first = first or n
        if role_word(n) in ('table', 'list', 'outline') and (first is not None or child_count(n) > limit):
            continue
        if has(n, 'SHOWING', st) or n is front:
            queue.extend(kids(n))
    return first


def takes_text(e):
    return has(e, 'EDITABLE') or role_name(e) in ('entry', 'text', 'terminal', 'search box')


def in_the_way(front):
    """The dialog that has the keyboard instead of a document, by its title and what it can be answered with."""
    if role_word(front) != 'dialog':
        return {}
    queue, seen, buttons = [front], 0, []
    while queue and seen < 200 and len(buttons) < 6:
        n = queue.pop(0)
        seen += 1
        role = role_word(n)
        if role == 'button' and has(n, 'SHOWING') and usable(n):
            name = name_of(n, role)
            if name:
                buttons.append(name)
        queue.extend(kids(n, 60))
    return {'dialog': clean(front.get_name() or '', 120), 'buttons': buttons}


def pointer_away():
    """FriedLiver's own pointer (friedliver-pointer.py) off the screen for a moment: where nothing blends windows it would
    be in the picture, and its moving would look like the app's. Nothing to wait for where it is not running."""
    told = False
    for spot in glob.glob('/proc/[0-9]*/cmdline'):
        try:
            with open(spot, 'rb') as f:
                args = f.read().split(b'\0')
            if len(args) > 2 and any(os.path.basename(a) == b'friedliver-pointer' for a in args[1:4]):
                os.kill(int(spot.split('/')[2]), 10)
                told = True
        except OSError:
            continue
    if told:
        time.sleep(0.04)


def picture(w):
    """The window's pixels as (width, height, bytes, 4 a pixel), or None. For telling whether typing changed anything in
    an app that does not say what it holds; never kept, never leaves this process."""
    g = geometry(w)
    if not g:
        return None
    pointer_away()
    lib = xlib()
    try:
        data = on_screen(lib, w, g) if lib else None
    except Exception:  # noqa: BLE001
        data = None
    if data:
        return g['width'], g['height'], data
    # Of a window that closed meanwhile there is none, and `import` waits for one until it is stopped, 10 s later.
    if lib and not geometry(w):
        return None
    try:
        r = subprocess.run(['import', '-silent', '-window', str(w), '-depth', '8', 'rgba:-'], capture_output=True, timeout=TIMEOUT_S)
    except (OSError, subprocess.TimeoutExpired):
        return None
    data = r.stdout
    # The window with its border may be a little larger than the client area: the width that fits the bytes.
    if r.returncode != 0 or not data or len(data) != g['width'] * g['height'] * 4:
        return None
    return g['width'], g['height'], data


def on_screen(lib, w, g):
    """The window's pixels, those off the screen black. A window that reached past its edge gave no picture this way, nor by
    `import`, whose picture is only of the part that shows (LibreCAD, taller than the screen): each step in it was then
    waited for by reading all its controls twice."""
    wide, high = root_size().values()
    x0, y0, x1, y1 = max(0, -g['x']), max(0, -g['y']), min(g['width'], wide - g['x']), min(g['height'], high - g['y'])
    if x1 <= x0 or y1 <= y0:
        return None
    data = lib.pixels(w, x1 - x0, y1 - y0, x0, y0)
    if not data or (x1 - x0, y1 - y0) == (g['width'], g['height']):
        return data
    row, left, right = (x1 - x0) * 4, b'\0' * (x0 * 4), b'\0' * ((g['width'] - x1) * 4)
    return b'\0' * (y0 * g['width'] * 4) + b''.join(left + data[i:i + row] + right for i in range(0, len(data), row)) + b'\0' * ((g['height'] - y1) * g['width'] * 4)


def drew(before, after):
    """Whether the window's picture changed by more than a text cursor that blinks (a bar a few pixels wide): True, False,
    or None when there is no picture to compare."""
    if not before or not after or before[:2] != after[:2]:
        return None if not before or not after else True
    width, height, a = before
    b = after[2]
    if a == b:
        return False
    row = width * 4
    left, right = width, -1
    for y in range(height):
        p, q = a[y * row:(y + 1) * row], b[y * row:(y + 1) * row]
        if p == q:
            continue
        first = next(i for i in range(0, row, 4) if p[i:i + 4] != q[i:i + 4]) // 4
        last = next(i for i in range(row - 4, -1, -4) if p[i:i + 4] != q[i:i + 4]) // 4
        left, right = min(left, first), max(right, last)
        if right - left >= CURSOR_PX:
            return True
    return False


def spot_mark(w, px, py):
    """A fingerprint of what is drawn around a point of the window (120 by 40), or ''."""
    import hashlib  # noqa: PLC0415

    now = picture(w)
    if not now:
        return ''
    width, height, data = now
    left, right = max(0, px - 60), min(width, px + 60)
    h = hashlib.sha1()
    for y in range(max(0, py - 20), min(height, py + 20)):
        h.update(data[(y * width + left) * 4:(y * width + right) * 4])
    return h.hexdigest()[:16]


def look(w):
    """The window as it is before a key or a press, for `changed`: its picture and the windows there are."""
    now = picture(w) if w and not WAYLAND and not ENV.get('FL_UI_BACKGROUND') else None
    return (now, set(stacking())) if now else None


def changed(w, was):
    """{'drew': whether the window's picture changed, or a window opened or closed} since `was`, looked at for at most
    KEY_LOOK_S; {} when it cannot be told. A menu or a sheet often says nothing through its controls."""
    if not was:
        return {}
    shows = None

    def drawn():
        nonlocal shows
        shows = True if set(stacking()) != was[1] else drew(was[0], picture(w))
        return shows is not False

    wait_until(drawn, KEY_LOOK_S, 0.02)
    return {} if shows is None else {'drew': shows}


# Where typed keys would press, choose or open something instead of writing.
NOT_FOR_TYPING = {'button', 'menu button', 'switch', 'checkbox', 'radio button', 'menu', 'menu item', 'menu bar', 'tab', 'tabs', 'link',
                  'slider', 'toolbar', 'dialog', 'list', 'row', 'outline'}


def types_unchecked(front, target):
    """Whether typing may go to something that is no text field: a spreadsheet's cell, a drawing, a canvas, a game or a
    CAD window takes keys without saying so. Never a button, a menu or a list, and nothing focused only in a window
    that is no dialog. What was typed there cannot be read back, so the answer says it was not checked."""
    if target is None or target is front:
        return role_word(front) == 'window'
    return role_word(target) not in NOT_FOR_TYPING


def under(front, sx, sy):
    """The deepest named control at a screen point, as point names it, with its id as a read gives it. A control that
    does not say where it is (a GTK tab page) is looked through, to its children."""
    if not front:
        # Nothing of this window can be read: not "no control there", but not known.
        return {'role': '', 'name': '', 'area': True, 'secure': False, 'blind': True}

    def inside(r):
        return r[0] <= sx < r[0] + r[2] and r[1] <= sy < r[1] + r[3]

    def told(way):
        """Whether anything on the way says what it is: a name, a kind shown without one, or a password field."""
        for n, _ in way:
            role = role_word(n)
            if role in SHOWN_UNNAMED or name_of(n, role) or is_secure(n):
                return True
        return False

    def deepest(way):
        """The way down to the innermost hit: [(control, its place in the one above)…]. A layer with nothing named in it
        that lies over the rest (newer Chromes put one over the page) is looked behind: else a button that pays is "an
        unnamed area", and a click on it is not asked for (the real-Chrome suite, 2026-12-23)."""
        if len(way) > 60:
            return None
        unnamed = None
        for i, k in reversed(list(enumerate(kids(way[-1][0])))):
            if not has(k, 'SHOWING'):
                continue
            r = extents(k)
            if r and r[0] > -1 and r[1] > -1:
                if not inside(r):
                    continue
                found = deepest([*way, (k, i)]) or [*way, (k, i)]
            else:
                found = deepest([*way, (k, i)])
            if found:
                if told(found[len(way):]):
                    return found
                unnamed = unnamed or found
        return unnamed

    # The innermost hit, then up from it to the nearest named one (or a shown unnamed control).
    way = deepest([(front, 0)]) or []
    while len(way) > 1:
        node = way[-1][0]
        if is_secure(node):
            return {'secure': True}
        role = role_word(node)
        name = name_of(node, role)
        if name or role in SHOWN_UNNAMED:
            return {'role': role, 'name': name, 'area': not name, 'secure': False, 'id': '.'.join(['0', *(str(i) for _, i in way[1:])])}
        way.pop()
    return {'role': '', 'name': '', 'area': True, 'secure': False}


# ---- Keys and the pointer (xdotool) ----

KEYSYMS = {
    'return': 'Return', 'tab': 'Tab', 'space': 'space', 'delete': 'BackSpace', 'forwarddelete': 'Delete', 'escape': 'Escape',
    'home': 'Home', 'end': 'End', 'pageup': 'Prior', 'pagedown': 'Next', 'left': 'Left', 'right': 'Right', 'up': 'Up', 'down': 'Down',
    '=': 'equal', '-': 'minus', ']': 'bracketright', '[': 'bracketleft', "'": 'apostrophe', ';': 'semicolon', '\\': 'backslash',
    ',': 'comma', '/': 'slash', '.': 'period', '`': 'grave',
    **{f'f{n}': f'F{n}' for n in range(1, 13)},
    **{c: c for c in 'abcdefghijklmnopqrstuvwxyz0123456789'},
}
# Linux apps use Ctrl where macOS uses Command, as Windows does (system.ts names them that way there too).
MODIFIERS = {'cmd': 'ctrl', 'ctrl': 'ctrl', 'alt': 'alt', 'shift': 'shift'}


def combo(mods, key):
    sym = KEYSYMS.get(key)
    if not sym:
        return None
    names = []
    for m in [] if mods == '-' else mods.split(','):
        if m not in MODIFIERS:
            return None
        if MODIFIERS[m] not in names:
            names.append(MODIFIERS[m])
    return '+'.join([*names, sym])


def mouse_to(sx, sy):
    return x('xdotool', 'mousemove', str(sx), str(sy)).returncode == 0


CLICKS = ('click', 'double_click', 'right_click')


def pointer_at(sx, sy):
    at = dict(re.findall(r'(\w+):(-?\d+)', x('xdotool', 'getmouselocation').stdout))
    return (at.get('x'), at.get('y')) == (str(sx), str(sy))


def pointer_act(action, start, end, a, b, stroke, watched=False):
    """One pointer action. A plain click waits for the pointer to be there, not a fixed time; `watched`: the caller looks for
    what it did itself, so nothing is waited for after it. A drag, a stroke and a scroll keep their pauses: an app follows those."""
    ok = mouse_to(*start)
    if action in CLICKS:
        ok = ok and wait_until(lambda: pointer_at(*start), 0.4)
    else:
        time.sleep(0.06)
    if action == 'click':
        ok = ok and x('xdotool', 'click', '1').returncode == 0
    elif action == 'double_click':
        ok = ok and x('xdotool', 'click', '--repeat', '2', '--delay', '80', '1').returncode == 0
    elif action == 'right_click':
        ok = ok and x('xdotool', 'click', '3').returncode == 0
    elif action == 'drag':
        ok = ok and x('xdotool', 'mousedown', '1').returncode == 0
        time.sleep(0.1)
        for step in range(1, DRAG_STEPS + 1):
            t = step / DRAG_STEPS
            ok = ok and mouse_to(round(start[0] + (end[0] - start[0]) * t), round(start[1] + (end[1] - start[1]) * t))
            time.sleep(0.016)
        ok = (x('xdotool', 'mouseup', '1').returncode == 0) and ok
    elif action == 'scroll':
        dx, dy = max(-SCROLL_MAX, min(SCROLL_MAX, a)), max(-SCROLL_MAX, min(SCROLL_MAX, b))
        if dy:
            ok = ok and x('xdotool', 'click', '--repeat', str(abs(dy)), '--delay', '20', '5' if dy > 0 else '4').returncode == 0
        if dx:
            ok = ok and x('xdotool', 'click', '--repeat', str(abs(dx)), '--delay', '20', '7' if dx > 0 else '6').returncode == 0
    elif action == 'path':
        ok = ok and x('xdotool', 'mousedown', '1').returncode == 0
        time.sleep(0.06)
        for p in stroke[1:]:
            ok = ok and mouse_to(*p)
        time.sleep(0.06)
        ok = (x('xdotool', 'mouseup', '1').returncode == 0) and ok
    if not (watched and action in CLICKS):
        time.sleep(0.06)
    return ok


def read_stdin():
    return sys.stdin.read() if not sys.stdin.isatty() else ''


# ---- Keys held with the pointer, letting go of them, and where the pointer is ----
# The same as the Mac helper's (native/friedliver-ui.swift "pointer" with "hold", "release"; friedliver-screen.swift
# "here"): modifier keys down just before one pointer action and up just after it, in reverse order, before this helper
# answers; never left down for a later step.

# The keysyms xdotool presses for a held key (cmd is Ctrl on Linux, as in MODIFIERS), and the xmodmap modifier row each is on.
HELD_SYMS = {'ctrl': ('Control_L', 'control'), 'alt': ('Alt_L', 'mod1'), 'shift': ('Shift_L', 'shift')}


def held_names(names):
    """The keys a step holds, in order, once each (cmd and ctrl are both Ctrl here), or None when one is not a modifier."""
    if names is None:
        return []
    if not isinstance(names, list) or len(names) > 4:
        return None
    out = []
    for n in names:
        if n not in MODIFIERS:
            return None
        if MODIFIERS[n] not in out:
            out.append(MODIFIERS[n])
    return out


def held_pointer_act(names, action, start, end, a, b, stroke, watched=False):
    """pointer_act with the keys held around it. Checked before anything is pressed; let go even when the action failed."""
    keys = held_names(names)
    if keys is None:
        fail('not a modifier FriedLiver sends')
    down = []
    try:
        for k in keys:
            if x('xdotool', 'keydown', HELD_SYMS[k][0]).returncode != 0:
                return False
            down.append(k)
            time.sleep(0.01)
        # Keys held with it are let go only after a pause, as before.
        return pointer_act(action, start, end, a, b, stroke, watched=watched and not keys)
    finally:
        for k in reversed(down):
            x('xdotool', 'keyup', HELD_SYMS[k][0])
            time.sleep(0.01)


def xtest_down():
    """The keycodes and buttons down on X's XTEST devices (where FriedLiver's own key and button presses come from, not
    the person's keyboard and mouse), or None when xinput cannot say."""
    keys, buttons, said = set(), set(), False
    for dev in ('Virtual core XTEST keyboard', 'Virtual core XTEST pointer'):
        r = x('xinput', 'query-state', dev)
        if r.returncode != 0:
            continue
        said = True
        keys.update(int(m) for m in re.findall(r'key\[(\d+)\]=down', r.stdout))
        buttons.update(int(m) for m in re.findall(r'button\[(\d+)\]=down', r.stdout))
    return (keys, buttons) if said else None


def modifier_codes():
    """Each xmodmap modifier row's keycodes: {'shift': {50, 62}, 'control': {...}, 'mod1': {...}}."""
    rows = {}
    for line in x('xmodmap', '-pm').stdout.splitlines():
        parts = line.split(None, 1)
        if len(parts) == 2 and parts[0] in ('shift', 'control', 'mod1'):
            rows[parts[0]] = {int(c, 16) for c in re.findall(r'\((0x[0-9a-fA-F]+)\)', parts[1])}
    return rows


def release_held():
    """release <pid> <keys|-|typed> <0|1>: after a pointer step cut off part way, lets go of the keys it held and (1) the left
    button after a drag or stroke, if they are down on XTEST now. The person's own keys and drags are on their own
    devices and are left as they are. When xinput cannot say, the step's keys are let go anyway (a key-up for a key
    that is up does nothing in the apps FriedLiver acts in)."""
    if len(ARGS) != 4 or ARGS[3] not in ('0', '1'):
        usage()
    if ARGS[2] == 'typed':
        # After typing or a key that was cut off: every key X's XTEST keyboard has down, which is never the person's.
        for code in sorted((xtest_down() or (set(), set()))[0]) if not WAYLAND else []:
            x('xdotool', 'keyup', str(code))
        finish({'trusted': True, 'ok': True})
    keys = held_names([] if ARGS[2] == '-' else ARGS[2].split(','))
    if keys is None:
        usage()
    if WAYLAND:
        finish({'trusted': True, 'ok': True})
    state = xtest_down()
    rows = modifier_codes() if state else {}
    for k in reversed(keys):
        sym, row = HELD_SYMS[k]
        if state is None or not rows.get(row) or rows[row] & state[0]:
            x('xdotool', 'keyup', sym)
    if ARGS[3] == '1' and (state is None or 1 in state[1]):
        x('xdotool', 'mouseup', '1')
    finish({'trusted': True, 'ok': True})


def pointer_here():
    """here: where the person's pointer is, as a display and a pixel of that display's PNG (what `point` and `pointer`
    take). Nothing is moved or pressed."""
    if len(ARGS) != 1:
        usage()
    spot = dict(re.findall(r'(\w+):(-?\d+)', x('xdotool', 'getmouselocation').stdout))
    if not (re.fullmatch(r'-?\d+', spot.get('x', '')) and re.fullmatch(r'-?\d+', spot.get('y', ''))):
        fail('the pointer could not be read')
    px, py = int(spot['x']), int(spot['y'])
    for d in displays():
        dx, dy = px - int(d['x']), py - int(d['y'])
        if 0 <= dx < d['pixelWidth'] and 0 <= dy < d['pixelHeight']:
            finish({'trusted': True, 'display': d['index'], 'x': dx, 'y': dy})
    fail('outside')


# ---- ui commands ----


def copy_text():
    """Puts stdin's text on the clipboard. xclip stays alive to serve it, so it runs detached, with no pipes back to us."""
    text = sys.stdin.buffer.read()
    try:
        p = subprocess.Popen(['xclip', '-i', '-selection', 'clipboard'], stdin=subprocess.PIPE,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        p.communicate(text, timeout=TIMEOUT_S)
    except (OSError, subprocess.TimeoutExpired):
        fail('noclipboard')
    if p.returncode != 0:
        fail('noclipboard')
    finish({'trusted': True, 'ok': True})


# ---- A reply on the screen (system_ui_say) ----
# A small card at the bottom right, drawn by a process of its own (GTK 3): it never takes the focus, and goes at a click,
# after its seconds, or before the next picture or step in an app, so it is never in the way of one.

CARD = os.path.expanduser('~/.friedliver/card.pid')
CARD_WAIT_S = 5


def card_away():
    """The card that is up, if any, taken away."""
    try:
        with open(CARD, encoding='utf8') as f:
            pid = int(f.read())
        os.unlink(CARD)
    except (OSError, ValueError):
        return

    def its_command():
        try:
            with open(f'/proc/{pid}/cmdline', 'rb') as f:
                return f.read().split(b'\0')
        except OSError:
            return []

    # The number may be another program's by now.
    if b'card' not in its_command()[2:]:
        return
    try:
        os.kill(pid, 15)
    except OSError:
        return
    wait_until(lambda: b'card' not in its_command(), 0.5)


def say():
    """Shows stdin's {"runs", "seconds", "back", "fore", "size"} and answers once it is drawn."""
    given = read_stdin()
    card_away()
    try:
        p = subprocess.Popen([sys.executable, '-I', os.path.abspath(__file__), 'card'], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, start_new_session=True, env={**ENV, 'FL_LINUX_REEXEC': '1', 'FL_LINUX_MODE': 'ui', 'NO_AT_BRIDGE': '1'})
        p.stdin.write(given.encode())
        p.stdin.close()
        import select  # noqa: PLC0415

        shown = bool(select.select([p.stdout], [], [], CARD_WAIT_S)[0]) and p.stdout.readline() == b'shown\n'
    except OSError:
        fail('nocard')
    if not shown:
        p.kill()
        fail('nocard')
    try:
        os.makedirs(os.path.dirname(CARD), mode=0o700, exist_ok=True)
        with open(CARD, 'w', encoding='utf8') as f:
            f.write(str(p.pid))
    except OSError:
        pass
    finish({'trusted': True, 'ok': True})


def card_markup(runs, escape):
    out = []
    for r in runs:
        t = '\n' if r.get('br') else escape(str(r.get('text', '')))
        out.append(f'<b>{t}</b>' if r.get('bold') else f'<tt>{t}</tt>' if r.get('code') else t)
    return ''.join(out)


def card():
    import gi  # noqa: PLC0415

    gi.require_version('Gtk', '3.0')
    from gi.repository import GLib, Gtk  # noqa: PLC0415

    given = json.loads(read_stdin())
    colour = re.compile(r'#[0-9a-fA-F]{6}')
    back, fore = (given.get(k) if colour.fullmatch(str(given.get(k))) else d for k, d in (('back', '#1b1d23'), ('fore', '#ffffff')))
    win = Gtk.Window(type=Gtk.WindowType.POPUP)
    label = Gtk.Label(wrap=True, max_width_chars=46, xalign=0)
    label.set_markup(card_markup(given['runs'], GLib.markup_escape_text))
    look = Gtk.CssProvider()
    look.load_from_data(f'window {{ background: {back}; border-left: 4px solid #2457e6; }} label {{ color: {fore}; padding: 14px 18px; font-size: {float(given.get("size") or 15)}px; }}'.encode())
    for w in (win, label):
        w.get_style_context().add_provider(look, Gtk.STYLE_PROVIDER_PRIORITY_USER)
    win.add(label)
    win.connect('button-press-event', lambda *_: Gtk.main_quit())
    win.add_events(256)  # Gdk.EventMask.BUTTON_PRESS_MASK

    def drawn(*_):
        win.disconnect(first)
        GLib.idle_add(lambda: print('shown', flush=True))

    first = win.connect_after('draw', drawn)
    label.show()
    # Its least width too: a popup is as high as its least width needs, which left the text low in an empty box.
    label.set_size_request(label.get_preferred_width()[1], -1)
    size = win.get_preferred_size()[1]
    area = workarea()
    win.move(area['x'] + area['width'] - size.width - 24, area['y'] + area['height'] - size.height - 24)
    win.show()
    GLib.timeout_add_seconds(max(1, min(60, int(given.get('seconds') or 12))), Gtk.main_quit)
    Gtk.main()
    end(0)


# The programs `launch` may start (system_open): an app by its .desktop file, or a file or address with its default app.
LAUNCHERS = {'gio': '/usr/bin/gio', 'xdg-open': '/usr/bin/xdg-open'}
LAUNCH_WAIT_S = float(ENV.get('FL_LINUX_LAUNCH_WAIT_S', '5'))


def launch_path():
    """PATH for an app that is opened. The helper's own is only the system's folders; a desktop's also has the ones games,
    Snap, Flatpak and the person's own installs go in, and an entry whose program is not found there does not start
    (2048 and Mines, in /usr/games). After the system's, so nothing in them stands in for a system program."""
    home = os.path.expanduser('~')
    more = ['/usr/local/bin', '/usr/games', '/usr/local/games', '/snap/bin', '/var/lib/flatpak/exports/bin',
            f'{home}/.local/share/flatpak/exports/bin', f'{home}/.local/bin', f'{home}/bin']
    path = [d for d in ENV.get('PATH', '/usr/bin:/bin').split(':') if d]
    return ':'.join(path + [d for d in more if d not in path])


# Browsers made from Chromium say nothing of their pages, buttons or fields unless they are started asked to (both of
# these: with one alone, Chrome 158 gave its window and nothing in it).
CHROMIUM = re.compile(r'(google-chrome|chrome|chromium|chromium-browser|brave|brave-browser|microsoft-edge|vivaldi|opera)(-(stable|beta|dev|unstable|nightly|snapshot|canary))?')
SAYS_ALL = '--force-renderer-accessibility'


def saying_all(text):
    """A menu entry's text with its own command (not its other actions') started so that the browser tells its controls, or
    None when that command is no Chromium browser's own program (a Flatpak, a script), or it asks for that already."""
    m = re.search(r'^\[Desktop Entry\][ \t]*$(?:\n(?!\[).*)*?\nExec[ \t]*=[ \t]*(?:(?:/usr/bin/)?env[ \t]+)?(?:[A-Za-z_]\w*=\S*[ \t]+)*("[^"\n]+"|[^\s"]+)(.*)', text, re.M)
    if not m or not CHROMIUM.fullmatch(os.path.basename(m.group(1).strip('"'))) or SAYS_ALL in m.group(2):
        return None
    return f'{text[:m.end(1)]} {SAYS_ALL}{text[m.end(1):]}'


def default_browser():
    """The menu entry's file of the browser links open in, or None."""
    said = x('gio', 'mime', 'x-scheme-handler/https').stdout
    # A desktop that never had one chosen: the one xdg-open would find.
    m = re.search(r':\s*([\w.@-]+\.desktop)\s*$', said.split('\n', 1)[0]) or re.fullmatch(r'\s*([\w.@-]+\.desktop)\s*', x('xdg-settings', 'get', 'default-web-browser').stdout)
    if not m:
        return None
    return next((f for d in desktop_dirs() for f in [os.path.join(d, m.group(1))] if os.path.isfile(f)), None)


def browser_entry(args, folder):
    """(gio's arguments, its environment besides) for `launch`: a Chromium browser's entry as saying_all has it, in
    `folder`, a folder that is this request's only; anything else as it was asked."""
    if len(args) < 2 or args[0] != 'launch' or not args[1].endswith('.desktop'):
        return args, {}
    try:
        with open(args[1], encoding='utf-8') as f:
            text = saying_all(f.read(262144))
        if text is None:
            return args, {}
        entry = os.path.join(folder, os.path.basename(args[1]))
        with open(entry, 'w', encoding='utf-8') as f:
            f.write(text)
    except (OSError, ValueError):
        return args, {}
    return ['launch', entry, *args[2:]], {'ACCESSIBILITY_ENABLED': '1'}


def launch():
    """Starts an app with gio or xdg-open, cut off from this helper's output: the app (gio's child) must not hold
    FriedLiver's pipe open, or the request waits until the app quits. gio itself ends at once; its failure is said."""
    if len(ARGS) < 3 or ARGS[1] not in LAUNCHERS:
        usage()
    import tempfile  # noqa: PLC0415

    # gio's errors go to a file, not a pipe: the app it starts inherits whatever gio has, and a pipe would stay open.
    with tempfile.TemporaryFile() as err, tempfile.TemporaryDirectory(prefix='friedliver-') as folder:
        by, given, more = ARGS[1], ARGS[2:], {}
        if by == 'xdg-open' and len(given) == 1 and re.match(r'https?://', given[0]):
            # A link goes to the same browser either way; named here, one made from Chromium also tells its controls.
            entry = default_browser()
            asked, env = browser_entry(['launch', entry, given[0]], folder) if entry else (given, {})
            if env:
                by, given, more = 'gio', asked, env
        elif by == 'gio':
            given, more = browser_entry(given, folder)
        there = set(stacking()) if by == 'xdg-open' else set()
        try:
            proc = subprocess.Popen([LAUNCHERS[by], *given], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                    stderr=err, start_new_session=True, close_fds=True, env={**ENV, **more, 'PATH': launch_path()})
        except OSError:
            fail('the app could not be started')
        # xdg-open becomes the app it starts, and so ends only when that quits: a window that was not there before says that
        # it has started. (Each file opened that way took the whole wait, five seconds.) gio ends by itself at once.
        end, code = time.monotonic() + LAUNCH_WAIT_S, None
        while code is None and time.monotonic() < end:
            try:
                code = proc.wait(timeout=0.05 if by == 'xdg-open' else max(0.01, end - time.monotonic()))
            except subprocess.TimeoutExpired:
                if by == 'xdg-open' and set(stacking()) - there:
                    break
        if code is None:
            finish({'trusted': True, 'ok': True})
        if code != 0:
            err.seek(0)
            fail(clean(err.read().decode('utf8', 'replace'), 200) or 'the app could not be started')
    finish({'trusted': True, 'ok': True})


def handler():
    """Which app entry (its id, "org.gnome.Nautilus.desktop") the desktop opens a file, a folder or a link with; '' when none is known."""
    if len(ARGS) == 2 and re.match(r'https?://', ARGS[1]):
        finish({'trusted': True, 'entry': os.path.basename(default_browser() or '')})
    if len(ARGS) != 2 or not os.path.isabs(ARGS[1]):
        usage()
    entry = ''
    try:
        from gi.repository import Gio  # noqa: PLC0415

        kind = Gio.File.new_for_path(ARGS[1]).query_info('standard::content-type', Gio.FileQueryInfoFlags.NONE, None).get_content_type()
        app = Gio.AppInfo.get_default_for_type(kind, False) if kind else None
        entry = (app.get_id() if app else '') or ''
    except Exception:  # noqa: BLE001
        pass
    finish({'trusted': True, 'entry': entry})


def held_still(read, most_s, deadline, look=None):
    """What `read` (nodes, cut short) gives once it has given the same for QUIET_S, or after `most_s`; at once for 0.
    Looked at more often than QUIET_S: one look each QUIET_S found a change only then, and waited another whole one.

    A read goes through the window in the same order each time, so each control was looked at as long apart as the two reads
    began: that is what QUIET_S is measured by, not from the end of the one to the start of the other (a third read of it).

    Two reads tell that nothing moved, and in a big window each takes half a second (Calc) or one and a half (LibreCAD):
    most of what a step took. `look` gives the window's picture, in a few milliseconds: where a read is slow, the picture
    holds still for QUIET_S, the window is read, and its picture is still the same after it. A picture that changed
    meanwhile (more than a text cursor's blink) means another read; with no picture, two reads as before."""
    began = time.time()
    until = began + most_s
    last = look() if most_s and look else None
    same_since = time.time()
    nodes, truncated = read()
    if last and time.time() - began > SLOW_READ_S:
        # Nothing was drawn from before this read until after it: only the quiet before it is still to be shown.
        while time.time() < min(until, deadline):
            now = look()
            if not now:
                break
            if drew(last, now) is False:
                if time.time() - began >= QUIET_S:
                    return nodes, truncated
                time.sleep(LOOK_S)
                continue
            # It moves: read again only once it has held still.
            last, still = now, time.time()
            while time.time() < min(until, deadline) and time.time() - still < QUIET_S:
                time.sleep(LOOK_S)
                now = look()
                if not now or drew(last, now) is not False:
                    last, still = now or last, time.time()
            began = same_since = time.time()
            nodes, truncated = read()
    while most_s and time.time() < until and time.time() < deadline:
        time.sleep(LOOK_S)
        looked = time.time()
        again = read()
        if again[0] != nodes:
            nodes, truncated = again
            same_since = looked
        elif looked - same_since >= QUIET_S:
            break
    return nodes, truncated


# A browser's window before it shows the page it was asked for.
BLANK_PAGE = re.compile(r'(untitled|new tab|about:blank)\b', re.I)


def still_loading(front):
    """Whether a page in a browser's window says that it is still loading (its document is "busy")."""
    if not front or not from_chromium(front):
        return False
    try:
        kinds, own = Atspi.CollectionMatchType, Atspi.StateSet.new([Atspi.StateType.BUSY, Atspi.StateType.SHOWING])
        rule = Atspi.MatchRule.new(own, kinds.ALL, {}, kinds.ALL, [Atspi.Role.DOCUMENT_WEB], kinds.ANY, [], kinds.ALL, False)
        return bool(front.get_collection_iface().get_matches(rule, Atspi.CollectionSortOrder.CANONICAL, 1, True))
    except Exception:  # noqa: BLE001
        return False


def changed_and_still(most_s, front, look, says, busy, only_window=False):
    """A plain wait, ended by what it waits for: True once the window is another one than at its start, or shows something
    else, and has held still for STAYS_S; False when the time ran out before that. A change that goes away again (a menu that
    lights up for a key) is none: what counts is how the window is once it is still, beside how it was.

    `front()`: the app's front window (its number and title) now; `look()`: its picture; `says()`: what its controls say, asked
    where the picture never rests (a spinner turns) or cannot be had. `only_window`: only another window or title counts,
    before a step that goes to whatever has the keyboard."""
    end = time.monotonic() + most_s
    began, first, words = front(), look(), None if only_window else says()
    last, still, heard, heard_at = first, time.monotonic(), words, time.monotonic()
    here = began
    while True:
        left = end - time.monotonic()
        if left <= 0:
            return False
        time.sleep(min(WAIT_LOOK_S, left))
        now, window = look(), front()
        if window != here:
            # What was heard was of the other one.
            heard, heard_at = None, time.monotonic()
        if window != here or (last is None) != (now is None) or (last and drew(last, now) is not False):
            here, last, still = window, now, time.monotonic()
        rests, other = now is not None and time.monotonic() - still >= STAYS_S, False
        if rests:
            other = not only_window and drew(first, last) is True
        elif not only_window and time.monotonic() - heard_at >= STAYS_S:
            # It is drawn anew all the time, or cannot be seen: twice the same words, STAYS_S apart, and it is still too.
            again, heard_at = says(), time.monotonic()
            rests, heard, other = again == heard, again, again != words
        if rests and (here != began or other) and not busy():
            return True


def ready(pid, most_s):
    """After an app was opened: waits until its window can be worked in, for at most `most_s` (what was a fixed pause that
    long): shown, its controls readable, and its first levels the same in READY_LOOKS looks in a row. An app that gives
    no controls gets the whole time, as before."""
    end = time.monotonic() + most_s
    last, same = None, 0

    def shape(e, depth):
        if depth == 0:
            return ()
        return tuple((c.get_role_name(), has(c, 'SHOWING'), shape(c, depth - 1)) for c in kids(e, 12))

    while True:
        now = None
        try:
            w = next((c for c in stacking() if window_pid(c) == pid and geometry(c)), None)
            app = atspi_app(pid) if w else None
            front = roots(app, window_title(w), other_app_in_front(w))[0] if app else None
            if front is not None and has(front, 'SHOWING'):
                now = (w, shape(front, 3))
        except Exception:  # noqa: BLE001
            now = None
        same = same + 1 if now is not None and now == last and now[1] else 0
        last = now
        if same >= READY_LOOKS - 1:
            finish({'trusted': True, 'ok': True, 'ready': True})
        if time.monotonic() >= end:
            finish({'trusted': True, 'ok': True, 'ready': False})
        time.sleep(min(LOOK_S, max(0, end - time.monotonic())))


# What only looks at a window, and so can be asked again.
LOOKS = {'read', 'describe', 'point', 'focused'}
LOOK_AGAIN = 4


def app_went(err):
    """AT-SPI's answer about a window or a control the app has closed since it was found (a GLib error, by its name: the
    library is not there on every desktop)."""
    return type(err).__name__ in ('GError', 'Error') and 'atspi_error' in str(err)


def looking(ask):
    """A look at a window that closes while it is looked at (Return in a Save box) is made again, of the window that is
    there then: at most LOOK_AGAIN times. With a window asked for by its id that is gone, front_window says so."""
    for left in range(LOOK_AGAIN - 1, -1, -1):
        try:
            return ask()
        except Exception as err:  # noqa: BLE001
            if not app_went(err):
                raise
            if not left:
                fail('busy')
            _PIDS.clear()
            time.sleep(LOOK_S * 2)


def ui_main():
    if ARGS[:1] == ['copy']:
        copy_text()
    if ARGS[:1] == ['launch']:
        launch()
    if ARGS[:1] == ['handler']:
        handler()
    if ARGS[:1] in (['say'], ['card']):
        if WAYLAND:
            fail('wayland')
        say() if ARGS[0] == 'say' else card()
    if len(ARGS) < 2:
        usage()
    cmd = ARGS[0]
    if WAYLAND and cmd not in WAYLAND_UI:
        fail('wayland')
    if cmd == 'watch':
        watch()
    if not ARGS[1].isdigit():
        usage()
    if cmd == 'release':
        release_held()
    if cmd in INPUT['ui']:
        card_away()
    pid = int(ARGS[1])
    if not os.path.exists(f'/proc/{pid}'):
        fail('gone')
    if cmd == 'focus':
        # The window named (an X window id from `apps`), else the app's top shown window.
        if len(ARGS) > 2:
            if not ARGS[2].isdigit():
                usage()
            w = int(ARGS[2])
            if w not in stacking() or window_pid(w) != pid:
                fail('window-gone', wanted=ARGS[2])
        else:
            w = next((c for c in stacking() if window_pid(c) == pid and geometry(c)), None)
            if w is None:
                fail('nowindow')
        x('xdotool', 'windowactivate', '--sync', str(w), timeout=4)
        if not wait_until(lambda: active_window() == w):
            fail('background')
        finish({'trusted': True, 'ok': True, 'window': w})
    if cmd == 'ready':
        if len(ARGS) != 3 or not ARGS[2].isdigit():
            usage()
        ready(pid, min(2000, int(ARGS[2])) / 1000)
    w = front_window(pid)
    global OFFICE_AT
    at = geometry(w) if w and process_name(pid).startswith('soffice') else None
    OFFICE_AT = (at['x'], at['y']) if at else None
    title = window_title(w) if w else ''
    app = atspi_app(pid)
    root_list = roots(app, title, other_app_in_front(w)) if app else [None, None]
    front = root_list[0]

    def need_tree():
        if not Atspi:
            fail('noaccessibility')
        if not app or not front:
            fail('noaccessibility')

    if cmd == 'ocr':
        if len(ARGS) != 3 or not os.path.isabs(ARGS[2]):
            usage()
        if not w:
            fail('nowindow')
        card_away()
        read_picture(w, pid, front, ARGS[2])

    if cmd == 'loaded':
        if len(ARGS) != 3 or not ARGS[2].isdigit():
            usage()

        def there():
            _PIDS.clear()
            c = front_window(pid)
            called = window_title(c) if c else ''
            f = roots(atspi_app(pid), called)[0] if c else None
            return bool(called) and not BLANK_PAGE.match(called) and f is not None and not still_loading(f)

        finish({'trusted': True, 'ok': True, 'loaded': wait_until(there, min(10000, int(ARGS[2])) / 1000, 0.05)})

    if cmd == 'settled':
        if len(ARGS) != 4 or not ARGS[2].isdigit() or ARGS[3] not in ('any', 'window'):
            usage()

        def now_front():
            _PIDS.clear()
            c = front_window(pid)
            # The mark of unsaved work comes and goes with what is typed: no other window for that.
            return c, re.sub(r'^[*•●]\s*|\s*[*•●]$', '', window_title(c)) if c else ''

        def controls():
            c, called = now_front()
            f = roots(atspi_app(pid), called, other_app_in_front(c) if c else False)[0]
            out, waiting = [], [f] if f is not None else []
            until = time.monotonic() + 1
            while waiting and len(out) < 600 and time.monotonic() < until:
                n = waiting.pop()
                if n is f or has(n, 'SHOWING'):
                    role = role_word(n)
                    out.append((role, name_of(n, role), value_of(n, role) if role not in ('table', 'list', 'outline') else ''))
                    waiting.extend(kids(n, PER_PARENT))
            return out

        def quiet(ask):
            # The app opens and closes windows meanwhile: a look that finds none there is a look all the same.
            try:
                return ask()
            except Finished:
                sys.stdout.seek(0)
                sys.stdout.truncate()
                return None
            except Exception:  # noqa: BLE001
                return None

        began = time.monotonic()
        ended = changed_and_still(min(30000, int(ARGS[2])) / 1000, lambda: quiet(now_front), lambda: quiet(lambda: picture(front_window(pid))), lambda: quiet(controls),
                                  lambda: quiet(lambda: still_loading(roots(atspi_app(pid), now_front()[1])[0])) is True, ARGS[3] == 'window')
        finish({'trusted': True, 'ok': True, 'ended': ended, 'ms': round((time.monotonic() - began) * 1000)})

    def reading(frm, menus, depth_limit, node_limit, deadline):
        """One read of the window (or of what is inside `frm`): its controls, and whether some were left out."""
        printed = bool(ENV.get('FL_UI_PRINT') or ENV.get('FL_UI_EXPECT_WINDOW'))

        def read_once():
            # A web page is read whole, what is scrolled out of view too, as on Windows and the Mac: left out, half a page
            # was told as all of it. One too long for that is read as far as it shows, and says that there is more.
            whole = read_as(True)
            if not whole[1] or frm != '-':
                return whole
            nodes, cut_any = read_as(False)
            return nodes, cut_any or value_max() <= VALUE_SHORT

        def read_as(all_of_page):
            nodes, cut_any = [], False

            def walk(e, ident, depth, page=False):
                nonlocal cut_any
                if len(nodes) >= node_limit or time.time() > deadline:
                    cut_any = True
                    return
                kind = role_name(e)
                if is_secure(e, kind):
                    return
                st = states(e)
                # A whole-window read lists what is shown; a read from an id (a closed menu) lists all that is inside.
                if frm == '-' and ident not in ('0', '1') and st and not st.contains(S('SHOWING')) and not (page and st.contains(S('VISIBLE'))):
                    return
                page = page or (all_of_page and kind == 'document web' and st is not None and st.contains(S('SHOWING')))
                role = role_word(e, kind)
                name = name_of(e, role)
                # How many it says it has, and only the first PER_PARENT of them asked for, within the read's time.
                n = child_count(e)
                ks = kids(e, PER_PARENT, deadline, n) if depth < depth_limit else []
                if len(ks) < min(n, PER_PARENT) and depth < depth_limit:
                    cut_any = True
                cut = depth >= depth_limit and n > 0
                tick = ticked(e, kind) if printed else None
                if name or role in SHOWN_UNNAMED or cut or n > PER_PARENT or tick:
                    node = {'id': ident, 'role': role, 'name': name}
                    if tick:
                        node['tick'] = tick
                    v = value_of(e, role)
                    if v is not None and v != name and (value_max() > VALUE_SHORT or clean(v, VALUE_SHORT) != name):
                        node['value'] = v
                    if st and not st.contains(S('ENABLED')) and not st.contains(S('SENSITIVE')):
                        node['disabled'] = True
                    if st and st.contains(S('FOCUSED')):
                        node['focused'] = True
                        # Said by the toolkit itself: typing over all of it replaces one line that was read, not a document.
                        if st.contains(S('SINGLE_LINE')) and st.contains(S('EDITABLE')) and not st.contains(S('MULTI_LINE')):
                            node['oneLine'] = True
                    # Which files, rows or messages are selected: said when a step is weighed (its whole text asked for).
                    if value_max() > VALUE_SHORT and st and st.contains(S('SELECTED')) and role not in ('tab', 'menu', 'menu item'):
                        node['selected'] = True
                    if role == 'link' and page_link(e):
                        node['url'] = page_link(e)
                    if cut or n > PER_PARENT:
                        node['more'] = True
                    if role == 'combo box':
                        node.update(choices(e, ident))
                    if kind == 'table' and n > PER_PARENT and frm == '-':
                        rows = sheet_rows(e, deadline)
                        if rows:
                            node['cells'] = rows
                    nodes.append(node)
                if cut:
                    return
                # The menu bar is read as "1" (with menus), not again inside the window.
                if kind == 'menu bar' and ident != '1' and frm == '-' and root_list[1] is not None and e == root_list[1]:
                    nodes.pop()
                    return
                for i, k in enumerate(ks):
                    walk(k, f'{ident}.{i}', depth + 1, page)
                # Past the first of a long table, the rows that are selected in it are read too: a file far down a full folder.
                if value_max() > VALUE_SHORT and n > len(ks) and kind in ('table', 'tree table'):
                    for i in selected_cells(e, len(ks)):
                        k = e.get_child_at_index(i)
                        if k is not None:
                            walk(k, f'{ident}.{i}', depth + 1, page)

            if frm != '-':
                start = resolve(root_list, frm)
                if start is None:
                    fail('gone')
                if is_secure(start):
                    fail('secure')
                walk(start, frm, 0)
            else:
                walk(front, '0', 0)
                if menus and root_list[1]:
                    walk(root_list[1], '1', 0)
            return nodes, cut_any
        return read_once

    def window_print(nodes, cut):
        """The window in one number: all that a read of it shows, with its title, in no more words than these. '' where it was not read whole."""
        said = json.dumps([front.get_name() or '', window_identity(front), other_windows(w, pid), nodes], sort_keys=True)
        return '' if cut or any(n.get('more') for n in nodes) else hashlib.sha256(said.encode('utf-8', 'surrogatepass')).hexdigest()

    if cmd == 'read':
        if len(ARGS) not in (6, 7) or not ARGS[4].isdigit() or not ARGS[5].isdigit():
            usage()
        need_tree()
        frm, menus, depth_limit, node_limit = ARGS[2], ARGS[3] == '1', int(ARGS[4]), int(ARGS[5])
        settle = min(5000, int(ARGS[6])) / 1000 if len(ARGS) == 7 and ARGS[6].isdigit() else 0
        deadline = time.time() + READ_DEADLINE_S

        read_once = reading(frm, menus, depth_limit, node_limit, deadline)

        nodes, truncated = held_still(read_once, settle, deadline, (lambda: picture(w)) if w else None)
        seen = [str(c) for c in stacking() if window_pid(c) == pid]
        finish({'trusted': True, 'title': clean(front.get_name() or title, 200), 'nodes': nodes, 'truncated': truncated, **({'print': window_print(nodes, truncated), 'others': other_windows(w, pid)} if ENV.get('FL_UI_PRINT') else {}), 'window': str(w or ''), 'windows': seen, **dialog_window(w, pid, front)})

    def described(e, name=None):
        """What a control is now, as the card names it: what `describe` answers, and what `act` checks it against."""
        if is_secure(e):
            return {'trusted': True, 'secure': True}
        role = role_word(e)
        return {'trusted': True, 'role': role, 'name': name_of(e, role) if name is None else name, 'secure': False, 'disabled': not usable(e), 'window': window_identity(front),
                'dialog': dialog_question(e), 'default': dialog_default(e), **framed(e, front), **dialog_window(w, pid, front)}

    if cmd == 'describe':
        if len(ARGS) < 3:
            usage()
        need_tree()
        if len(ARGS) > 3:
            # Several at once (a plan's controls, for its card): the window is found once, each is described the same.
            each = {}
            for i in ARGS[2:]:
                e = resolve(root_list, i)
                each[i] = described(e) if e is not None else {'trusted': True, 'error': 'gone'}
            finish({'trusted': True, 'many': each})
        if ARGS[2] == '-':
            e = keyboard_at(front)
            if e is None:
                finish({'trusted': True, 'role': '', 'name': '', 'secure': False, 'disabled': False, 'dialog': '', **dialog_window(w, pid, front)})
            finish(described(e, keyboard_name(e, role_word(e))))
        else:
            e = resolve(root_list, ARGS[2])
            if e is None:
                fail('gone')
        finish(described(e))

    if cmd == 'act':
        if len(ARGS) not in (4, 5):
            usage()
        need_tree()
        if len(ARGS) == 5 and ARGS[4] != window_identity(front):
            fail('gone')
        e = resolve(root_list, ARGS[2])
        if e is None:
            fail('gone')
        if is_secure(e):
            fail('secure')
        # Exactly the control the card was made from, in the same moment it is acted on: anything else, and nothing is done.
        if ENV.get('FL_UI_EXPECT') and json.loads(json.dumps(described(e))) != json.loads(ENV['FL_UI_EXPECT']):
            fail('changed')
        # A step that goes on a yes given before is held to the whole window it was given in, read now: a field, a chosen row
        # or a sentence that is not the same, and nothing is done.
        if ENV.get('FL_UI_EXPECT_WINDOW') and window_print(*reading('-', False, 60, 2500, time.time() + READ_DEADLINE_S)()) != ENV['FL_UI_EXPECT_WINDOW']:
            fail('changed')
        if not ENV.get('FL_UI_BACKGROUND') and w:
            bring_to_front(pid, w)
        how, ok = ARGS[3], False
        was = look(w) if how in ('press', 'select') else None
        try:
            if how in ('press', 'select'):
                if how == 'select':
                    ok = select_item(e)
                    # A row's own action opens it, and in GTK the row that is selected, not this one: a file went to a website
                    # that way (24 Dec). In a browser's page a row is chosen by its click, as it always was.
                    if not ok and role_word(e) in ('row', 'cell', 'image') and not from_chromium(e):
                        fail('it cannot be selected this way, and nothing was done: click it once, or use the arrow keys')
                if not ok and how == 'press' and not ENV.get('FL_UI_BACKGROUND'):
                    ok = click_menu_item(e, pid)
                    if ok is None:
                        fail('noreply')
                    ok = ok or click_button(e, w, front, ARGS[2])
                if not ok:
                    act = e.get_action_iface()
                    names = [(act.get_action_name(i) or '').lower() for i in range(act.get_n_actions())] if act else []
                    index = next((i for i, n in enumerate(names) if n in PRESS_NAMES), None)
                    if index is None and names and not all(n in FOCUS_ONLY for n in names):
                        index = 0
                    if index is not None:
                        if names[index] == 'activate' and not row_ready(e):
                            fail('another row is selected and would be opened instead, so nothing was done: select this row first, or double-click it')
                        spent_by(e, w)
                        ok = act.do_action(index)
                    elif w:
                        ok = click_centre(e, w)
            elif how == 'focus':
                c = e.get_component_iface()
                grabbed = bool(c and c.grab_focus())
                moved = grabbed and wait_until(lambda: has(e, 'FOCUSED'))
                ok = moved or (grabbed and not takes_text(e))
                if focus_by_click(takes_text(e), grabbed, moved) and w and not WAYLAND:
                    # Falkon's (Qt WebEngine) page fields refuse AT-SPI's focus: a click in the field, as a person
                    # gives it the keyboard, with the same checks as a press's click (on the field, its window on top).
                    ok = click_centre(e, w, reveal=False)
            elif how == 'set':
                value = read_stdin()
                # What only the keyboard can fill: in the background the window comes to the front for that moment, as for
                # typing, and finish() gives the person's back.
                shown = lambda: not ENV.get('FL_UI_BACKGROUND') or bring_to_front(pid, w)  # noqa: E731
                if w and not WAYLAND and list_box(e) and shown():
                    why = pick_from_list(e, value, pid)
                    if why:
                        fail(why)
                    finish({'trusted': True, 'ok': True, 'chose': True})
                if w and not WAYLAND and toolbar_box(e) and shown():
                    why = enter_in_box(e, value, w, front, pid)
                    if why:
                        fail(why)
                    finish({'trusted': True, 'ok': True, 'entered': True})
                et = e.get_editable_text_iface()
                stepped = fill_date(e, value) if role_name(e) == 'date editor' and w and from_chromium(e) and shown() else set_number(e, value)
                if stepped is not None:
                    ok = stepped
                elif et:
                    c = e.get_component_iface()
                    if c and not ENV.get('FL_UI_BACKGROUND'):
                        c.grab_focus()
                    ok = et.set_text_contents(value)
                elif from_chromium(e) and has(e, 'EDITABLE') and w and shown():
                    ok = fill_by_keys(e, value)
            else:
                usage()
        except Exception as err:  # noqa: BLE001
            if no_reply(err):
                fail('noreply')
            fail(f'the app refused ({clean(str(err), 80)})')
        if ok:
            finish({'trusted': True, 'ok': True, **changed(w, was)})
        fail('that control does not take this action')

    if cmd == 'keys':
        if len(ARGS) not in (4, 5) or (len(ARGS) == 5 and not re.fullmatch(r'[1-9]\d?', ARGS[4])):
            usage()
        keys = combo(ARGS[2], ARGS[3])
        if not keys:
            fail('not a key FriedLiver sends')
        if not w:
            fail('gone')
        if not bring_to_front(pid, w):
            fail('background')
        kb = Keyboard(pid)
        # What has the keyboard, and what is asked there, in the moment the key goes: a dialog that came up since it was
        # looked at would take it (typing in a plan opened one, a review of 24 Dec). Not its title or its size: they change by themselves.
        if ENV.get('FL_UI_EXPECT'):
            holder = keyboard_at(front) if front else None
            now, want = described(holder, keyboard_name(holder, role_word(holder))) if holder is not None else {}, json.loads(ENV['FL_UI_EXPECT'])
            if any((now.get(k) or '') != (want.get(k) or '') for k in ('role', 'name', 'secure', 'dialog', 'default')):
                fail('changed')
            # A dialog in a window of its own, opened while this was asked.
            if front_window(pid) != w:
                fail('changed')
        was = look(w)
        if front is not None and (len(ARGS[3]) == 1 or ARGS[3] == 'space') and not re.search('cmd|ctrl|alt', ARGS[2]):
            # A key that writes a character never goes to a password field that came up meanwhile; Escape or Ctrl+W may.
            holder = keyboard_at(front)
            if holder is not None and is_secure(holder):
                fail('secure')
        why, went = kb.key(keys)
        if why:
            fail(f'{why}, so no keys were sent')
        if not went:
            fail('the key could not be made')
        for n in range(1, int(ARGS[4]) if len(ARGS) == 5 else 1):
            time.sleep(REPEAT_S)
            why, went = kb.key(keys)
            if why or not went:
                fail(f'{why or "the key could not be made"}, so it was pressed {n} of {ARGS[4]} times')
        finish({'trusted': True, 'ok': True, **changed(w, was)})

    if cmd == 'window':
        if not w:
            fail('nowindow')
        g = geometry(w)
        finish({'trusted': True, 'id': w, 'x': float(g['x']), 'y': float(g['y']), 'width': float(g['width']), 'height': float(g['height']), 'scale': 1.0})

    def size_of(g):
        return {'window': w, 'width': g['width'], 'height': g['height'], 'scale': 1.0}

    def screen_point(g, px, py):
        return (g['x'] + px, g['y'] + py) if 0 <= px < g['width'] and 0 <= py < g['height'] else None

    if cmd == 'point':
        if len(ARGS) != 4 or not re.fullmatch(r'-?\d+', ARGS[2]) or not re.fullmatch(r'-?\d+', ARGS[3]):
            usage()
        if not w:
            fail('nowindow')
        g = geometry(w)
        at = screen_point(g, int(ARGS[2]), int(ARGS[3]))
        if not at:
            finish({**size_of(g), 'trusted': True, 'error': 'outside'})
        found = under(front, *at)
        if found.get('secure'):
            finish({**size_of(g), 'trusted': True, 'secure': True})
        # Of a window that says nothing, what is drawn there: an approval of a click is for that, and no other button.
        finish({**size_of(g), 'trusted': True, **found, **dialog_window(w, pid, front), **({'mark': spot_mark(w, int(ARGS[2]), int(ARGS[3]))} if found.get('blind') else {})})

    if cmd == 'pointer':
        if len(ARGS) != 7 or not all(re.fullmatch(r'-?\d+', a) for a in ARGS[3:7]):
            usage()
        action = ARGS[2]
        if action not in ('click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'path'):
            usage()
        px, py, a, b = (int(v) for v in ARGS[3:7])
        raw = read_stdin().strip()
        try:
            expected = json.loads(raw) if raw else None
        except ValueError:
            usage()
        if not w:
            fail('nowindow')
        if not bring_to_front(pid, w):
            fail('background')
        w2 = front_window(pid)
        g = geometry(w2) if w2 else None
        if not g:
            fail('nowindow')
        start = screen_point(g, px, py)
        if not start:
            finish({**size_of(g), 'trusted': True, 'error': 'outside'})
        end, stroke = start, []
        if action == 'drag':
            end = screen_point(g, a, b)
            if not end:
                finish({**size_of(g), 'trusted': True, 'error': 'outside'})
        if action == 'path':
            pts = (expected or {}).get('path')
            if not isinstance(pts, list) or not 2 <= len(pts) <= MAX_STROKE:
                fail('not a stroke FriedLiver draws')
            for pair in pts:
                if not (isinstance(pair, list) and len(pair) == 2 and all(isinstance(v, int) for v in pair)):
                    fail('not a stroke FriedLiver draws')
                at = screen_point(g, *pair)
                if not at:
                    finish({**size_of(g), 'trusted': True, 'error': 'outside'})
                stroke.append(at)
            end = stroke[-1]
        found = under(front, *start)
        if found.get('secure') or (action in ('drag', 'path') and under(front, *end).get('secure')):
            fail('secure')
        if expected and 'window' in expected:
            if expected.get('window') != w2 or expected.get('role') != found.get('role') or expected.get('name') != found.get('name'):
                fail('changed')
        spots = [start, end] if action == 'drag' else ([p for i, p in enumerate(stroke) if i % 5 == 0 or i == len(stroke) - 1] if action == 'path' else [start])
        for spot in spots:
            owner, ow = owner_at(*spot)
            if owner is not None and owner != pid:
                fail('covered', by=app_name(owner, ow))
        # What the click did is told by the window's picture, or by a window that opened or closed: many of the places
        # clicked by position are canvases, whose controls say nothing. Moving the pointer is meant to do nothing.
        looked = picture(w2) if action != 'move' else None
        shown = stacking() if looked else []
        if not held_pointer_act((expected or {}).get('hold'), action, start, end, a, b, stroke, watched=looked is not None):
            fail('the mouse event could not be made')
        said = {}
        if looked:
            shows = None

            def drawn():
                nonlocal shows
                shows = True if set(stacking()) != set(shown) else drew(looked, picture(w2))
                return shows is not False

            wait_until(drawn, DRAW_WAIT_S, 0.02)
            if shows is not None:
                said = {'drew': shows}
        finish({**size_of(g), 'trusted': True, 'ok': True, **said})

    if cmd == 'focused':
        # An app that shows no controls cannot say what has the keyboard: text goes to its window, and typing says that it
        # was not read back.
        if Atspi and not front and w and not WAYLAND:
            finish({'trusted': True, 'none': True, 'blind': True, **dialog_window(w, pid, front)})
        need_tree()
        e = keyboard_at(front)
        if e is None:
            finish({'trusted': True, 'none': True, **dialog_window(w, pid, front)})
        if is_secure(e):
            finish({'trusted': True, 'secure': True})
        role = role_word(e)
        # What its dialog asks comes with it: asked for apart, what has the keyboard was looked for again, 0.2 s in a big window.
        finish({'trusted': True, 'role': role, 'name': keyboard_name(e, role), 'secure': False, 'asks': dialog_question(e), 'presses': dialog_default(e), **framed(e, front), **dialog_window(w, pid, front)})

    if cmd == 'type':
        value = read_stdin()
        if not value:
            fail('nothing to type')
        if not w:
            fail('gone')
        if not bring_to_front(pid, w):
            fail('background')
        kb = Keyboard(pid)
        target = keyboard_at(front) if front else None
        if target is not None and is_secure(target):
            fail('secure')
        # With the app's controls readable, only into something that takes text. An app with no AT-SPI tree (xterm, many
        # games) cannot say what has the keyboard: the text goes to its window, and the answer says it was not checked.
        unchecked = front is None
        if front is not None and (target is None or not takes_text(target)) and not types_unchecked(front, target) and not hidden_chooser(w, pid, front):
            # Just opened, an app may show its window before the keyboard is in its document (LibreOffice Writer).
            def settled():
                nonlocal target
                target = keyboard_at(front)
                return target is not None and (takes_text(target) or is_secure(target) or types_unchecked(front, target))

            wait_until(settled, FOCUS_WAIT_S, 0.1)
            if target is not None and is_secure(target):
                fail('secure')
        if front is not None and (target is None or not takes_text(target)):
            if not types_unchecked(front, target) and not hidden_chooser(w, pid, front):
                fail('notext', **in_the_way(front))
            unchecked, target = True, None
        # Several of a sheet's cells are left one after the other: none of them is asked whether its line arrived, nor waited
        # for until it lets go of the keyboard (0.16 s each).
        cells = '\n' in value.replace('\r', '\n') and target is not None and role_word(target) in ('cell', 'table') and process_name(pid).startswith('soffice')
        if cells:
            unchecked, target = True, None
        before = text_of(target) if target is not None else None
        base, spot = (typing_spot(target, before) if before is not None else None) or (before or '', None)
        # Not read back when the app does not say what it holds, nor when the text ends in Return (it left the field).
        unread = unchecked or before is None or value.endswith(('\n', '\r'))
        looked = picture(w)
        held = whole = False
        rewritten = ''
        # `panel`: what has the keyboard after a Return takes no text itself, so what is in it is looked at too.
        field, returned, panel = target, False, False
        # LibreOffice crashes when its controls are asked about while a cell takes what was typed (24.2, the second lot
        # of formulas). Its document is one window: that it is still the active one says no dialog has the keyboard.
        ask = not (unchecked and process_name(pid).startswith('soffice'))

        def keyboard_after(typed):
            try:
                return focused_in(front)
            except Untold:
                stop_if(NOT_TOLD, typed, total)

        # Where what takes the text is no text field, and the app takes no one question for all its controls (Qt), going
        # through its window for a password field took 30 to 60 ms for each character (385 characters into Octave: 20 s).
        # So the innermost control that has the keyboard is asked, before every character, whether it still has it: a
        # password field that takes the keyboard takes it from that one. The window is gone through as before the moment it
        # does not say so, and every GO_THROUGH_S all the same.
        inner = {'e': None, 'through': 0.0, 'looked': False}

        def in_password():
            began = time.monotonic()
            if field is not None:
                field.clear_cache_single()
                if not panel and has(field, 'FOCUSED'):
                    return kb.PASSWORD if is_secure(field) else ''
                if time.monotonic() - began >= NO_ANSWER_S:
                    must_answer(field)
            if inner['e'] is not None and began - inner['through'] < GO_THROUGH_S:
                inner['e'].clear_cache_single()
                if has(inner['e'], 'FOCUSED'):
                    return ''
            if password_in(front):
                return kb.PASSWORD
            inner['through'] = time.monotonic()
            if inner['through'] - began > SLOW_LOOK_S and total - done > SHORT_TEXT and not inner['looked']:
                inner['looked'] = True
                inner['e'] = only_keyboard(front)
            return ''

        # An app just started is given 15 s for each answer: not between two keys.
        Atspi.set_timeout(int(NO_ANSWER_S * 1000), 0) if Atspi else None
        kb.within = in_password if front is not None and ask else None
        done, total = 0, len(value.replace('\r\n', '\n'))
        # A document or a field that says all it holds takes a longer text in one step; anything else is typed.
        plain = value.replace('\r\n', '\n').replace('\r', '\n')
        put = target is not None and before is not None and not unchecked and focused_pid() == pid and at_once(target, plain, before, spot)
        was, steps = None, [] if put else typing_steps(value)
        for i, (step, line) in enumerate(steps):
            if step == 'type' and returned and front is not None and ask:
                # The Return before may have moved the keyboard on, to a password field: that is never typed into. In a
                # field of many lines it does not move, so nothing is waited for there.
                if field is not None and not has(field, 'MULTI_LINE'):
                    wait_until(lambda f=field: not has(f, 'FOCUSED'))
                if field is None or not has(field, 'FOCUSED'):
                    field = keyboard_after(done)
                    panel = field is not None and not takes_text(field)
                if field is not None and is_secure(field):
                    stop_if(kb.PASSWORD, done, total)
            if step == 'return':
                returned = True
                if line and front is not None and ask:
                    # A Return can move the keyboard on (a search runs, a page opens): the line goes to what has it now.
                    if field is None or not has(field, 'FOCUSED'):
                        field = keyboard_after(done)
                        panel = field is not None and not takes_text(field)
                    if field is not None and is_secure(field):
                        stop_if(kb.PASSWORD, done, total)
                # LibreOffice's document takes its keys in their order: only a box of a dialog may still be finding what was typed.
                if (ask or hidden_chooser(w, pid, front)) and not line_arrived(field, line, was):
                    fail('the line did not all arrive in the field, so Return was not pressed', typed=done, of=total)
                why, went = kb.key('Return')
                stop_if(why, done, total)
                if not went:
                    fail('the key events could not be made', typed=done, of=total)
                done += 1
            else:
                if field is not None and i + 1 < len(steps):
                    held_now = text_of(field)
                    was = typing_spot(field, held_now) if held_now is not None else None
                short = unchecked and len(value) <= SHORT_TEXT and ask
                for n, piece in enumerate(unhurried(line) if short else [line]):
                    if n:
                        time.sleep(SAME_KEY_PAUSE_S)
                    type_text(piece, kb, KEY_DELAY_MS if short else TYPE_DELAY_MS, done, total)
                    done += len(piece)
        if focused_pid() != pid and not value.endswith(('\n', '\r')):
            fail('its window left the front while typing: the text may not all have arrived', typed=done, of=total)
        if kb.mute:
            # It stopped answering: what it holds is not known, only whether its window drew anything.
            unread = unchecked = True
        elif target is not None and before is not None and not value.endswith(('\n', '\r')):
            # As soon as the field holds it. An app that is slow to answer (LibreCAD: 0.2 to 0.5 s for one question) had not
            # taken the last letters yet after 0.3 s, and was said to have lost them; only a text that is missing waits this long.
            flat = value.replace('\r\n', '\n').replace('\r', '\n')
            held = wait_until(lambda: came_in(base, spot, flat, text_of(target) or ''), ARRIVE_S, 0.03)
            now = text_of(target) or ''
            if not held:
                landed, lacks = typed_as(base, flat, now)
                if lacks:
                    fail(f'the text came out wrong: the field shows "{clean(landed, 120)}" where it was typed, without {" ".join(repr(c) for c in lacks[:12])}', typed=done, of=total)
                rewritten = clean(now if len(now) <= 160 else landed, 160)
            whole = held and not before.strip() and now.rstrip('\n') == value.replace('\r', '')
        said = {**({'held': True} if held else {}), **({'whole': True} if whole else {}), **({'rewritten': rewritten} if rewritten else {})}
        if unread:
            # What it holds now cannot be read: whether its window drew anything is what can be told.
            shows = None
            if looked:
                def drawn():
                    nonlocal shows
                    shows = drew(looked, picture(w))
                    return shows is not False

                wait_until(drawn, DRAW_WAIT_S, 0.05)
            said = {**({'unchecked': True} if unchecked else {}), **({'drew': shows} if shows is not None else {})}
        finish({'trusted': True, 'ok': True, **said})

    if cmd == 'arrange':
        if len(ARGS) != 3:
            usage()
        op = ARGS[2]
        if not w:
            fail('nowindow')
        area = workarea()

        def state():
            g = geometry(w) or {'x': 0, 'y': 0, 'width': 0, 'height': 0}
            s = wm_state(w)
            return {'trusted': True, 'ok': True, 'x': float(g['x']), 'y': float(g['y']), 'width': float(g['width']), 'height': float(g['height']),
                    'screen': {k: float(v) for k, v in area.items()}, 'fullScreen': '_NET_WM_STATE_FULLSCREEN' in s, 'minimized': '_NET_WM_STATE_HIDDEN' in s}

        if op == 'frame':
            finish(state())
        wid = hex(w)
        unmax = ['wmctrl', '-i', '-r', wid, '-b', 'remove,maximized_vert,maximized_horz']
        if op != 'full_screen':
            x('wmctrl', '-i', '-r', wid, '-b', 'remove,fullscreen')
        if op == 'minimize':
            x('xdotool', 'windowminimize', str(w))
        elif op == 'maximize':
            x('wmctrl', '-i', '-r', wid, '-b', 'add,maximized_vert,maximized_horz')
        elif op == 'full_screen':
            x('wmctrl', '-i', '-r', wid, '-b', 'add,fullscreen')
        elif op in ('tile_left', 'tile_right'):
            x(*unmax)
            half = area['width'] // 2
            left = area['x'] if op == 'tile_left' else area['x'] + half
            x('wmctrl', '-i', '-r', wid, '-e', f'0,{left},{area["y"]},{half},{area["height"]}')
        elif op in QUARTERS:
            x(*unmax)
            half_w, half_h = area['width'] // 2, area['height'] // 2
            right, bottom = QUARTERS[op]
            left = area['x'] + (half_w if right else 0)
            top = area['y'] + (half_h if bottom else 0)
            x('wmctrl', '-i', '-r', wid, '-e', f'0,{left},{top},{half_w},{half_h}')
        elif op == 'restore':
            x(*unmax)
            x('xdotool', 'windowactivate', str(w))
        else:
            usage()
        time.sleep(0.25)
        finish(state())

    usage()


# The four quarters (system_window's tile_top_left and the rest): whether each is on the right, and at the bottom.
QUARTERS = {'tile_top_left': (False, False), 'tile_top_right': (True, False), 'tile_bottom_left': (False, True), 'tile_bottom_right': (True, True)}


def watch():
    """One line for each moment the person uses the mouse or keyboard, until standard input closes. FriedLiver's own
    events come through XTEST (xdotool) and are not counted: only the input devices' own."""
    xtest = set()
    for line in x('xinput', 'list', '--short').stdout.splitlines():
        m = re.search(r'id=(\d+)', line)
        if m and 'XTEST' in line:
            xtest.add(m.group(1))
    try:
        proc = subprocess.Popen(['xinput', 'test-xi2', '--root'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    except FileNotFoundError:
        fail('the input could not be watched')
    import threading  # noqa: PLC0415

    def until_closed():
        sys.stdin.read()
        proc.kill()
        os._exit(0)

    threading.Thread(target=until_closed, daemon=True).start()
    print('ready', flush=True)
    kind, last_move = None, 0.0
    for line in proc.stdout:
        m = re.match(r'EVENT type \d+ \((\w+)\)', line)
        if m:
            kind = m.group(1)
            continue
        d = re.match(r'\s+device: \d+ \((\d+)\)', line)
        if not d or not kind:
            continue
        if d.group(1) in xtest:
            kind = None
            continue
        if kind == 'RawMotion':
            if time.time() - last_move > 0.2:
                last_move = time.time()
                print('move', flush=True)
        elif kind in ('RawKeyPress', 'RawButtonPress'):
            print('input', flush=True)
        kind = None
    os._exit(0)


# ---- screen commands ----


def displays():
    out = x('xrandr', '--listmonitors').stdout
    found = []
    for line in out.splitlines()[1:]:
        m = re.search(r'(\d+):\s+\+?(\*?)\S*\s+(\d+)/\d+x(\d+)/\d+\+(-?\d+)\+(-?\d+)', line)
        if m:
            found.append({'index': len(found) + 1, 'main': bool(m.group(2)), 'pixelWidth': int(m.group(3)), 'pixelHeight': int(m.group(4)),
                          'x': float(m.group(5)), 'y': float(m.group(6))})
    if not found:
        g = root_size()
        found = [{'index': 1, 'main': True, 'pixelWidth': g['width'], 'pixelHeight': g['height'], 'x': 0.0, 'y': 0.0}]
    if not any(d['main'] for d in found):
        found[0]['main'] = True
    for d in found:
        d.update({'width': float(d['pixelWidth']), 'height': float(d['pixelHeight']), 'scale': 1.0})
    return found


def display_point(n, px, py):
    # 0, what a call that names no display gives, is the main one.
    d = next((d for d in displays() if (d['index'] == n if n else d['main'])), None)
    if not d or not (0 <= px < d['pixelWidth'] and 0 <= py < d['pixelHeight']):
        return None
    return int(d['x']) + px, int(d['y']) + py


def overlaps(a, b):
    return a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']


def menus_over(w):
    """Whether only the app's own menus, lists or tips lie over its window: windows no window manager manages, of the same
    process. False when there are none, or when anything of another program lies over it too."""
    area, pid = geometry(w), window_pid(w)
    clients = stacking()
    if not area or not pid or w not in clients:
        return False
    for c in clients[: clients.index(w)]:
        g = geometry(c)
        if g and overlaps(area, g):
            return False
    own = False
    # Every shown window straight under the root, top first; a client's is its frame, told apart by what it holds.
    for m in re.finditer(r'^\s+(0x[0-9a-f]+) .*?(\d+)x(\d+)[+-]', x('xwininfo', '-root', '-children').stdout, re.M):
        c = int(m.group(1), 16)
        if c in clients or int(m.group(2)) < 8 or int(m.group(3)) < 8:
            continue
        g = geometry(c)
        if not g or not overlaps(area, g):
            continue
        # A window manager's frame around a client (this one's too) is not a menu.
        if re.search(r'^\s+0x[0-9a-f]+ ', x('xwininfo', '-id', str(c), '-children').stdout.split('children', 1)[-1], re.M) and window_pid(c) is None:
            continue
        if window_pid(c) != pid:
            return False
        own = True
    return own


def other_windows(w, pid):
    """The program's other windows that are shown, small ones that no window manager knows too (a notice, a menu, a tip): title and size of each."""
    out, clients = [], stacking()
    held = [c for c in clients if window_pid(c) == pid]
    for m in re.finditer(r'^\s+(0x[0-9a-f]+) .*?(\d+)x(\d+)[+-]', x('xwininfo', '-root', '-children').stdout, re.M):
        c = int(m.group(1), 16)
        # The program's own hidden helpers are a few pixels large, and most programs have one or two.
        if c not in held and int(m.group(2)) >= 8 and int(m.group(3)) >= 8 and window_pid(c) == pid:
            held.append(c)
    for c in held:
        g = geometry(c) if c != w else None
        if g:
            out.append([clean(window_title(c), 200), g['width'], g['height']])
    return sorted(out)


# A picture that comes out larger than this without PNG's filters (a photo) is left to ImageMagick, which uses them.
PLAIN_PNG_MOST = 1024 * 1024


def png_of(width, height, data):
    """Pixels as X gives them (blue, green, red, unused; 4 bytes each) as a PNG: the same picture `import` makes, in a third
    of its time (0.03 to 0.04 s for 0.11 to 0.15), as no program is started."""
    import struct  # noqa: PLC0415
    import zlib  # noqa: PLC0415

    rgb = bytearray(width * height * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = data[2::4], data[1::4], data[0::4]
    row = width * 3
    body = zlib.compress(b''.join(b'\0' + rgb[y * row:(y + 1) * row] for y in range(height)), 4)

    def chunk(kind, what):
        return struct.pack('>I', len(what)) + kind + what + struct.pack('>I', zlib.crc32(kind + what))

    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', body) + chunk(b'IEND', b'')


def quick_shot(w, file):
    """The window's picture through this process's own connection to X. False: `import` takes it as before."""
    lib, g = xlib(), geometry(w)
    # Only where a pixel is plainly 8 bits of red, green and blue (a 24-bit screen on a little-endian machine).
    if not lib or not g or sys.byteorder != 'little' or lib.depth(w) != 24:
        return False
    try:
        # (Not all of it on the screen: none; `import` takes the part that shows.)
        data = lib.pixels(w, g['width'], g['height'])
        if not data:
            return False
        png = png_of(g['width'], g['height'], data)
        if len(png) > PLAIN_PNG_MOST:
            return False
        fd = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'wb') as f:
            f.write(png)
        return True
    except Exception:  # noqa: BLE001
        return False


def shoot(w, file):
    """A picture of a window into `file`: whether there is one."""
    args = ['-window', str(w)]
    if menus_over(w):
        # The window alone has a black hole where its menu is: the same place is cut from the whole screen.
        g = geometry(w)
        args = ['-window', 'root', '-crop', f'{g["width"]}x{g["height"]}+{g["x"]}+{g["y"]}', '+repage']
    elif quick_shot(w, file):
        return True
    if not geometry(w):
        return False
    pointer_away()
    return x('import', '-silent', *args, file, timeout=20).returncode == 0 and os.path.exists(file)


def window_shot(w, file):
    if not shoot(w, file):
        fail('noshot')
    finish({'trusted': True, 'ok': True})


# ---- Reading a window's text from its picture (system_ui_read with `ocr`), by Tesseract on this computer ----
# Nothing leaves the computer. Password fields are blacked out before the picture is read, as on the Mac and Windows.

OCR_SURE = 40  # of 100: a word Tesseract is less sure of is left out
OCR_SURE_SHORT = 80  # and one or two letters or digits alone, which icons and borders are taken for
OCR_SCALE = 2  # screen text is small for it
# What stands out from the ground around it, dark on white whichever of the two was lighter: white words on a coloured button
# ("Show details", "Save") were not seen at all.
TEXT_ALONE = ['(', '+clone', '-statistic', 'Median', '11x11', ')', '-compose', 'difference', '-composite', '-negate', '-level', '30%,100%']


def password_places(front):
    """Where the password fields of a window are on the screen, [(x, y, width, height)]. Untold when it cannot be read whole."""
    c = front.get_collection_iface()
    if c:
        kinds = Atspi.CollectionMatchType
        rule = Atspi.MatchRule.new(Atspi.StateSet.new([]), kinds.ALL, {}, kinds.ALL, [Atspi.Role.PASSWORD_TEXT], kinds.ANY, [], kinds.ALL, False)
        fields = c.get_matches(rule, Atspi.CollectionSortOrder.CANONICAL, 200, True) or []
    else:
        fields, waiting, seen = [], [front], 0
        while waiting:
            n = waiting.pop()
            seen += 1
            if seen > PANEL_MOST:
                raise Untold
            if n is not front and not has(n, 'SHOWING'):
                continue
            if is_secure(n):
                fields.append(n)
            waiting.extend(kids(n))
    places = [extents(f) for f in fields if has(f, 'SHOWING')]
    if None in places:
        raise Untold
    return places


def words_as_lines(tsv, scale, hidden=()):
    """Tesseract's words (its TSV) as lines [{text, x, y, width, height}] in the picture's own pixels. Words far apart on a line are
    lines of their own: the names of a menu bar, the cells of a row. None that lies on a place in `hidden`."""
    rows = {}
    for row in tsv.splitlines()[1:]:
        f = row.split('\t')
        if len(f) != 12 or f[0] != '5' or not f[11].strip():
            continue
        try:
            left, top, wide, high, sure = int(f[6]), int(f[7]), int(f[8]), int(f[9]), float(f[10])
        except ValueError:
            continue
        a, b, c, d = left // scale, top // scale, max(1, wide // scale), max(1, high // scale)
        if sure < OCR_SURE or any(a < h[0] + h[2] and h[0] < a + c and b < h[1] + h[3] and h[1] < b + d for h in hidden):
            continue
        rows.setdefault(tuple(f[1:5]), []).append((a, b, c, d, f[11].strip(), sure))
    lines = []
    for words in rows.values():
        words.sort()
        part = [words[0]]
        for w in [*words[1:], None]:
            last = part[-1]
            if w is not None and w[0] - (last[0] + last[2]) <= max(last[3], w[3]):
                part.append(w)
                continue
            text = ' '.join(p[4] for p in part)
            said = sum(ch.isalnum() for ch in text)
            if said > 2 or (said and all(p[5] >= OCR_SURE_SHORT for p in part)):
                x0, y0 = min(p[0] for p in part), min(p[1] for p in part)
                lines.append({'text': text, 'x': x0, 'y': y0, 'width': max(p[0] + p[2] for p in part) - x0, 'height': max(p[1] + p[3] for p in part) - y0})
            part = [w]
    return sorted(lines, key=lambda q: (q['y'], q['x']))


def read_picture(w, pid, front, file):
    import shutil  # noqa: PLC0415

    g = geometry(w)
    if not g:
        fail('nowindow')
    clients = stacking()
    for c in clients[: clients.index(w)] if w in clients else []:
        o = geometry(c)
        if window_pid(c) != pid and o and overlaps(g, o):
            fail('covered')
    engine = shutil.which('tesseract', path=launch_path())
    if not engine:
        fail('noengine')
    # The picture starts where the window shows: at the edge of the screen when it reaches past it.
    left, top = max(0, g['x']), max(0, g['y'])
    try:
        hidden = [(b[0] - left - 2, b[1] - top - 2, b[2] + 4, b[3] + 4) for b in password_places(front)] if front is not None else []
    except Exception:  # noqa: BLE001
        fail('the password fields could not be blacked out')
    was = os.umask(0o077)
    try:
        if not shoot(w, file):
            fail('noshot')
        big = f'{file}.ocr.png'
        boxes = [q for h in hidden for q in ('-draw', f'rectangle {h[0]},{h[1]} {h[0] + h[2]},{h[1] + h[3]}')]
        r = x('convert', file, *(['-fill', 'black', *boxes] if boxes else []), '-colorspace', 'Gray', *TEXT_ALONE, '-resize', f'{OCR_SCALE * 100}%', big, timeout=20)
        if r.returncode != 0:
            fail('the picture could not be made ready')
    finally:
        os.umask(was)
    known = [q for q in x(engine, '--list-langs').stdout.split('\n')[1:] if q != 'osd' and re.fullmatch(r'[a-z]{3}(_[a-z]+)?', q)]
    # On one thread: its own several wait for each other on a busy computer (the same picture: 247 s with them, 0.9 s
    # with one, word for word the same).
    r = x('env', 'OMP_THREAD_LIMIT=1', engine, big, 'stdout', '--psm', '11', *(['-l', '+'.join(sorted(known, key=lambda q: q != 'eng')[:3])] if known else []), 'tsv', timeout=20)
    if r.returncode != 0:
        fail(clean(r.stderr, 160) or 'OCR failed')
    finish({'trusted': True, 'lines': words_as_lines(r.stdout, OCR_SCALE, hidden)[:400], 'masked': len(hidden), **({'unmasked': True} if front is None else {}), 'width': min(g['width'], g['width'] + g['x']), 'height': min(g['height'], g['height'] + g['y'])})


def screen_main():
    if not ARGS:
        usage()
    cmd = ARGS[0]
    if WAYLAND and cmd not in WAYLAND_SCREEN:
        fail('wayland')
    if WAYLAND and cmd == 'apps':
        wayland_apps()
    if cmd == 'here':
        pointer_here()
    if cmd == 'apps':
        apps, windows = {}, []
        for w in stacking():
            pid = window_pid(w)
            # A start picture is no window to work in (GIMP's was told as its window, with the photo still to come).
            if not pid or not geometry(w) or 'WINDOW_TYPE_SPLASH' in prop(w, '_NET_WM_WINDOW_TYPE'):
                continue
            name = app_name(pid, w)
            # Once for each app a process shows: soffice is "LibreOffice Calc" and "LibreOffice Writer" when it shows both.
            apps.setdefault((pid, name), {'name': name, 'pid': pid, 'path': os.path.realpath(f'/proc/{pid}/exe') if os.path.exists(f'/proc/{pid}/exe') else ''})
            windows.append({'id': w, 'app': name, 'pid': pid, 'title': window_title(w)})
        finish({'apps': list(apps.values()), 'windows': windows})
    if cmd == 'displays':
        finish({'displays': displays()})
    if cmd in ('window', 'shot', 'pointer'):
        card_away()
    if cmd == 'window':
        # A picture of one window (an X window id), its own menus and lists included.
        if len(ARGS) != 3 or not ARGS[1].isdigit() or not os.path.isabs(ARGS[2]):
            usage()
        window_shot(int(ARGS[1]), ARGS[2])
    if cmd == 'shot':
        if len(ARGS) != 3 or not os.path.isdir(ARGS[1]):
            usage()
        found = displays()
        for d in found:
            file = os.path.join(ARGS[1], f'display-{d["index"]}.png')
            crop = f'{d["pixelWidth"]}x{d["pixelHeight"]}+{int(d["x"])}+{int(d["y"])}'
            pointer_away()
            r = x('import', '-silent', '-window', 'root', '-crop', crop, '+repage', file, timeout=30)
            if r.returncode != 0 or not os.path.exists(file):
                fail('noshot')
            os.chmod(file, 0o600)
            d['file'] = file
        # X11 draws every window into the root picture: FriedLiver's own are not left out here.
        finish({'displays': found, 'excluded': False})
    if cmd == 'point':
        if len(ARGS) != 5:
            usage()
        ours = {int(p) for p in ARGS[4].split(',') if p.isdigit()}
        at = display_point(int(ARGS[1]), int(ARGS[2]), int(ARGS[3]))
        if not at:
            fail('outside')
        finish({'trusted': True, **name_at(at, ours)})
    if cmd == 'pointer':
        if len(ARGS) != 9:
            usage()
        action = ARGS[1]
        if action not in ('click', 'double_click', 'right_click', 'move', 'drag', 'scroll'):
            usage()
        n, px, py, to, a, b = (int(v) for v in ARGS[2:8])
        ours = {int(p) for p in ARGS[8].split(',') if p.isdigit()}
        raw = read_stdin().strip()
        expected = json.loads(raw) if raw else {}
        start = display_point(n, px, py)
        if not start:
            fail('outside')
        here = name_at(start, ours)
        if here.get('error'):
            fail(here['error'])
        if here.get('secure'):
            fail('secure')
        if expected and (expected.get('pid') != here.get('pid') or expected.get('role') != here.get('role') or expected.get('name') != here.get('name')):
            fail('changed')
        end = start
        if action == 'drag':
            end = display_point(to, a, b)
            if not end:
                fail('outside')
            there = name_at(end, ours)
            if there.get('error') or there.get('secure'):
                fail(there.get('error') or 'secure')
            if expected and (expected.get('endPid') != there.get('pid') or expected.get('endRole') != there.get('role') or expected.get('endName') != there.get('name')):
                fail('changed')
        if not pointer_act(action, start, end, a, b, []):
            fail('the mouse event could not be made')
        finish({'trusted': True, 'ok': True})
    if cmd in ('hotkey', 'ocr'):
        fail('not on Linux yet')
    usage()


def wayland_apps():
    """apps under Wayland: the apps AT-SPI lists, by process, and each one's shown windows by title. Wayland gives no
    window numbers or places to other apps, so a window's id here is its app's process id (one an app); it names the
    app to read, never a place to click."""
    apps, windows = {}, []
    if Atspi:
        try:
            listed = kids(Atspi.get_desktop(0))
        except Exception:  # noqa: BLE001
            listed = []
        for a in listed:
            try:
                pid = a.get_process_id()
            except Exception:  # noqa: BLE001
                continue
            if not pid or pid in apps or not os.path.exists(f'/proc/{pid}'):
                continue
            frames = [f for f in kids(a) if role_name(f) in ('frame', 'window', 'dialog') and has(f, 'SHOWING')]
            if not frames:
                continue
            name = app_name(pid) if not a.get_name() else clean(a.get_name(), 80)
            apps[pid] = {'name': name, 'pid': pid, 'path': os.path.realpath(f'/proc/{pid}/exe') if os.path.exists(f'/proc/{pid}/exe') else ''}
            front = next((f for f in frames if has(f, 'ACTIVE')), frames[0])
            windows.append({'id': pid, 'app': name, 'pid': pid, 'title': clean(front.get_name(), 200)})
    finish({'apps': list(apps.values()), 'windows': windows, 'session': 'wayland'})


def name_at(at, ours):
    pid, w = owner_at(*at)
    if pid is None:
        return {'role': '', 'name': '', 'area': True}
    if pid in ours:
        return {'error': 'ours'}
    app = atspi_app(pid)
    front = roots(app, window_title(w))[0] if app else None
    found = under(front, *at)
    if found.get('secure'):
        return {'secure': True, 'pid': pid}
    return {'pid': pid, 'app': app_name(pid, w), **found}


def main():
    # Checked per request (the session helper serves many): no X display and no Wayland session is no desktop.
    if not ENV.get('DISPLAY') and not WAYLAND:
        fail('nodisplay')
    if MODE == 'screen':
        screen_main()
    elif ARGS and ARGS[0] in LOOKS:
        looking(ui_main)
    else:
        ui_main()


# ---- serve: one helper for the session ----
#
# FriedLiver writes a request a line: base64 of JSON {"id", "op", "data"}, `op` "ui" or "screen" (which helper),
# `data` {"args": [...], "env": {...}, "input": "..."}: the command line, environment and stdin the one-off helper would
# have been given. Each answer is a line: base64 of JSON {"id", "ok", "out", "code", "err"}: its stdout, exit code and
# stderr. The first line is {"id": "ready"}.
#
# Requests are served by a few workers (WORKERS), forked from this process before it ever talks to AT-SPI or X, and
# kept: a worker connects to the accessibility bus once and then serves one request after another, so a step in an app
# that was already used starts no process of ours. Between requests a worker forgets what it knew of windows and apps
# and takes in what the bus told it meanwhile (worker_run, drain); AT-SPI itself keeps nothing but which interfaces an
# object has. A worker whose accessibility connection stops working, or that served WORKER_REQUESTS_MAX, is replaced.
#
# One at a time: whatever moves the pointer, presses keys, types, acts on a control, changes the focus or a window, or
# opens an app (INPUT) waits until the one before it has ended, in the order asked, whichever worker is free: there is
# one pointer, one keyboard and one focus. Requests that only look run beside it.
#
# Each worker is its own process group. Cancelling a request stops the worker that runs it, with what it started, and no
# other; one still waiting for its turn is never run. A worker says BEGUN before it does anything of a request. One whose
# worker ended after that is answered as failed and never given to another, since it may have acted; one that was not
# begun has done nothing, and is.
#
# If this process holds anything a worker would share (a thread, a socket, an event fd: AT-SPI or GLib started at
# import), each request runs as a new helper instead (spawn).
#
# Data stays data: arguments become the child's argv exactly (never a shell, never parsed here); of the environment
# only FL_UI_* names are taken (the window to work in, the background, a read's length), on top of this process's own;
# the input is the child's stdin. "watch" is not served (it runs until stopped; FriedLiver starts it on its own).
# FriedLiver stops this process (SIGTERM, or stdin closed): every child still running is killed with its group.

SERVE_ENV = re.compile(r'FL_UI_[A-Z_]{1,40}')
SERVE_LINE_MAX = 16 * 1024 * 1024
SERVE_OUT_MAX = 2 * 1024 * 1024
SERVE_ARGS_MAX = 64
SERVE_JOBS_MAX = 32
WORKERS = 3
BEGUN = b'+\n'
# A request that no worker lived to begin is given to this many before it is given up: every waiting one may be gone.
TRIES = WORKERS + 2
# A bound on whatever a library may keep for each request.
WORKER_REQUESTS_MAX = 2000
INPUT = {'ui': {'act', 'keys', 'type', 'retype', 'pointer', 'focus', 'arrange', 'release', 'launch', 'copy'}, 'screen': {'pointer', 'hotkey'}}
# Children waiting, connected, for the next requests. A step asks two or three things in a row, one after the other.
SPARES = 3


def serve_request(line):
    """One request line, checked: (id, op, args, env, input). ValueError for anything else."""
    import base64  # noqa: PLC0415

    try:
        req = json.loads(base64.b64decode(line.strip(), validate=True).decode('utf-8'))
    except (ValueError, UnicodeDecodeError) as e:
        raise ValueError('not a request') from e
    if not isinstance(req, dict):
        raise ValueError('not a request')
    rid = req.get('id')
    if not isinstance(rid, str) or not re.fullmatch(r'[0-9A-Za-z_-]{1,40}', rid):
        raise ValueError('not a request')
    op, data = req.get('op'), req.get('data')
    if op == 'cancel' and isinstance(data, dict) and isinstance(data.get('id'), str):
        return rid, op, [data['id']], {}, ''
    if op not in ('ui', 'screen') or not isinstance(data, dict):
        raise ValueError('not an app-control request')
    args, env, given = data.get('args'), data.get('env') or {}, data.get('input') or ''
    if not isinstance(args, list) or not 1 <= len(args) <= SERVE_ARGS_MAX or not all(isinstance(a, str) and '\0' not in a for a in args):
        raise ValueError('not an app-control request')
    if args[0] == 'watch' or args[0] == 'serve':
        raise ValueError('not served')
    if not isinstance(env, dict) or not all(isinstance(k, str) and SERVE_ENV.fullmatch(k) and isinstance(v, str) and '\0' not in v for k, v in env.items()):
        raise ValueError('not an app-control request')
    if not isinstance(given, str):
        raise ValueError('not an app-control request')
    return rid, op, args, dict(env), given


_SPENT = []


def spent_by(e, w):
    """Before a control is pressed through AT-SPI: whether this process should ask that app nothing more after it. An app
    that opens a dialog from inside that call (Audacity's Generate > Tone...) answers nobody on this connection until the
    dialog closes: the next question hung for 8 s and more, and what was typed after it for 30. A new process has a new one."""
    if WORKER:
        name = (e.get_name() or '').strip()
        _SPENT[:] = [w, None if role_word(e) == 'menu item' or name.endswith(('...', '\u2026')) else set(stacking())]


def spent():
    if not _SPENT:
        return False
    before = _SPENT[1]
    return before is None or set(stacking()) != before


def fork_safe():
    """Whether a child forked now starts clean: this process has one thread and no socket or event fd past stdio."""
    if not hasattr(os, 'fork'):
        return False
    try:
        if len(os.listdir('/proc/self/task')) != 1:
            return False
        for fd in os.listdir('/proc/self/fd'):
            if int(fd) <= 2:
                continue
            try:
                target = os.readlink(f'/proc/self/fd/{fd}')
            except OSError:
                continue
            if target.startswith(('socket:', 'anon_inode:')):
                return False
    except (OSError, ValueError):
        return False
    return True


def exit_code(status):
    if os.WIFEXITED(status):
        return os.WEXITSTATUS(status)
    if os.WIFSIGNALED(status):
        return -os.WTERMSIG(status)
    return 1


def drain():
    """Takes in what the accessibility bus sent since (AT-SPI listens for changes): unread, it would only pile up."""
    if not Atspi:
        return
    try:
        from gi.repository import GLib  # noqa: PLC0415

        ctx = GLib.MainContext.default()
        for _ in range(20000):
            if not ctx.pending():
                break
            ctx.iteration(False)
    except Exception:  # noqa: BLE001
        pass


def worker_run(op, args, env, given):
    """One request in a worker: (exit code, stdout, stderr), with nothing left of the request before it."""
    global ARGS, MODE, _DESKTOP
    import io  # noqa: PLC0415
    import traceback  # noqa: PLC0415

    for k in [k for k in os.environ if SERVE_ENV.fullmatch(k)]:
        del os.environ[k]
    os.environ.update(env)
    _PIDS.clear()
    _SPENT.clear()
    _DESKTOP = None
    sys.stdin = io.TextIOWrapper(io.BytesIO(given.encode('utf-8', 'surrogateescape')), encoding='utf-8', errors='surrogateescape')
    sys.stdout, sys.stderr = io.StringIO(), io.StringIO()
    sys.argv = [f'friedliver-{op}', *args]
    ARGS, MODE = args, op
    try:
        main()
        code = 0
    except (Finished, SystemExit) as e:
        code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
    except BaseException:  # noqa: BLE001
        traceback.print_exc()
        code = 1
    if Atspi:
        Atspi.set_timeout(800, 15000)
    for ear in list(_XLIB.ears) if _XLIB else []:
        _XLIB.deaf(ear)
    return code, sys.stdout.getvalue(), sys.stderr.getvalue()


def worker(ctl, out):
    """In a forked child: serves request lines from `ctl`, an answer line each on `out`, until `ctl` closes."""
    global WORKER
    import base64  # noqa: PLC0415
    import select  # noqa: PLC0415

    WORKER = True
    if Atspi:
        try:
            Atspi.get_desktop(0)
        except Exception:  # noqa: BLE001
            pass
    pending = bytearray()
    served = 0
    while True:
        while b'\n' not in pending:
            if not select.select([ctl], [], [], 1.0)[0]:
                drain()
                continue
            chunk = os.read(ctl, 1 << 20)
            if not chunk:
                os._exit(0)
            pending += chunk
        line, _, rest = bytes(pending).partition(b'\n')
        pending = bytearray(rest)
        drain()
        # Said before anything is done: a request its worker never said this of was not begun (answered, in serve).
        os.write(out, BEGUN)
        code, said, err = worker_run(*json.loads(base64.b64decode(line)))
        served += 1
        # No accessibility where there may be some (its bus restarted), or enough served: this one ends, another starts.
        last = served >= WORKER_REQUESTS_MAX or '"error": "noaccessibility"' in said[:200] or '"error": "noreply"' in said[:200] or spent()
        data = memoryview(base64.b64encode(json.dumps({'code': code, 'out': said, 'err': err, 'last': last}).encode('utf-8')) + b'\n')
        while data:
            data = data[os.write(out, data):]
        if last:
            os._exit(0)


def assistive_on():
    """Tells the desktop that an assistive program runs (org.a11y.Status IsEnabled, until the session ends), as a screen reader
    does: Qt apps (OBS, Wireshark, qBittorrent, Qt Creator) give their controls only then, those already open too. By a
    process that is not ours to wait for: this one may hold no bus connection (see above)."""
    tool = shutil.which('dbus-send', path='/usr/bin:/bin')
    if tool and ENV.get('DBUS_SESSION_BUS_ADDRESS', ENV.get('XDG_RUNTIME_DIR')):
        try:
            subprocess.run(['/bin/sh', '-c', '"$0" "$@" >/dev/null 2>&1 &', tool, '--session', '--type=method_call', '--dest=org.a11y.Bus', '/org/a11y/bus',
                            'org.freedesktop.DBus.Properties.Set', 'string:org.a11y.Status', 'string:IsEnabled', 'variant:boolean:true'], stdin=subprocess.DEVNULL, timeout=2)
        except (OSError, subprocess.SubprocessError):
            pass


def serve():
    assistive_on()
    import base64  # noqa: PLC0415
    import selectors  # noqa: PLC0415
    import signal  # noqa: PLC0415

    forking = fork_safe()
    script = os.path.abspath(sys.argv[0])
    sel = selectors.DefaultSelector()
    wake_r, wake_w = os.pipe()
    os.set_blocking(wake_r, False)
    os.set_blocking(wake_w, False)
    signal.set_wakeup_fd(wake_w)
    signal.signal(signal.SIGCHLD, lambda *_: None)
    workers = {}  # pid: {'ctl', 'out', 'got': bytearray, 'todo': memoryview, 'job': request or None}
    singles = {}  # pid: {'proc', 'files', 'job'}: requests run as a new helper, when forking is not safe
    back = []  # requests that came back unbegun, to be given again at once
    queue = []  # requests waiting for a worker, or for the input's turn, in the order asked

    def send(answer):
        data = memoryview(base64.b64encode(json.dumps(answer).encode('utf-8')) + b'\n')
        while data:
            try:
                data = data[os.write(1, data):]
            except BlockingIOError:
                time.sleep(0.005)
            except OSError:
                stop()

    def reply(job, code, out='', err=''):
        now = time.monotonic()
        send({'id': job['id'], 'ok': code == 0, 'out': out, 'code': code, 'err': err, 'ms': round((now - job['since']) * 1000, 1), 'waited': round((job.get('began', now) - job['since']) * 1000, 1)})

    def kill(pid):
        """A worker and what it started (its process group)."""
        for how in (lambda: os.killpg(pid, signal.SIGKILL), lambda: os.kill(pid, signal.SIGKILL)):
            try:
                how()
                return
            except OSError:
                pass

    def stop(*_):
        for pid in [*workers, *singles]:
            kill(pid)
        os._exit(0)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGHUP, stop)

    def hire():
        ctl_r, ctl_w = os.pipe()
        out_r, out_w = os.pipe()
        pid = os.fork()
        if pid == 0:
            try:
                try:
                    os.setpgid(0, 0)
                except OSError:
                    pass
                for s in (signal.SIGTERM, signal.SIGHUP, signal.SIGCHLD):
                    signal.signal(s, signal.SIG_DFL)
                signal.set_wakeup_fd(-1)
                sel.close()
                null = os.open(os.devnull, os.O_RDWR)
                for fd in (0, 1, 2):
                    os.dup2(null, fd)
                # This loop's own pipes and those of every other worker: held here, they would never come to an end.
                for fd in [int(f) for f in os.listdir('/proc/self/fd')]:
                    if fd > 2 and fd not in (ctl_r, out_w):
                        try:
                            os.close(fd)
                        except OSError:
                            pass
                worker(ctl_r, out_w)
            finally:
                os._exit(1)
        try:
            os.setpgid(pid, pid)
        except OSError:
            pass
        os.close(ctl_r)
        os.close(out_w)
        os.set_blocking(ctl_w, False)
        os.set_blocking(out_r, False)
        workers[pid] = {'ctl': ctl_w, 'out': out_r, 'got': bytearray(), 'todo': memoryview(b''), 'job': None}
        sel.register(out_r, selectors.EVENT_READ, (pid, 'out'))
        return pid

    def dismiss(pid):
        """Forgets a worker that is gone, or is told to go; its request, if it had one, is for the caller to answer."""
        w = workers.pop(pid)
        for fd in (w['ctl'], w['out']):
            try:
                sel.unregister(fd)
            except (KeyError, ValueError):
                pass
            os.close(fd)
        return w['job']

    def write(pid):
        """More of its request to a worker. False when it is gone."""
        w = workers[pid]
        try:
            while len(w['todo']):
                n = os.write(w['ctl'], w['todo'])
                w['todo'] = w['todo'][n:]
        except BlockingIOError:
            sel.register(w['ctl'], selectors.EVENT_WRITE, (pid, 'in')) if w['ctl'] not in {k.fd for k in sel.get_map().values()} else None
            return True
        except OSError:
            return False
        if w['ctl'] in {k.fd for k in sel.get_map().values()}:
            sel.unregister(w['ctl'])
        return True

    def running():
        return [w['job'] for w in workers.values() if w['job']] + [one['job'] for one in singles.values()]

    def give(pid, job):
        """A request to a free worker."""
        w = workers[pid]
        w['job'] = job
        job['began'] = time.monotonic()
        job['tries'] = job.get('tries', 0) + 1
        w['todo'] = memoryview(base64.b64encode(json.dumps([job['op'], job['args'], job['env'], job['input']]).encode('utf-8')) + b'\n')
        if not write(pid):
            answered(pid)

    def single(job):
        """As a new helper, the way it was started before serve: its own process group, the request's environment."""
        import tempfile  # noqa: PLC0415

        fresh = {k: v for k, v in os.environ.items() if not SERVE_ENV.fullmatch(k)}
        fresh.update(job['env'])
        fresh.update({'FL_LINUX_REEXEC': '1', 'FL_LINUX_MODE': job['op']})
        files = [tempfile.TemporaryFile() for _ in range(3)]
        files[0].write(job['input'].encode('utf-8', 'surrogateescape'))
        files[0].seek(0)
        job['began'] = time.monotonic()
        try:
            proc = subprocess.Popen([sys.executable, '-I', script, *job['args']], stdin=files[0], stdout=files[1], stderr=files[2], env=fresh, start_new_session=True)
        except OSError as e:
            return reply(job, 127, '', str(e))
        singles[proc.pid] = {'proc': proc, 'files': files, 'job': job}

    def dispatch():
        """Starts what can start now: the input's one at a time and in order, the rest as workers are free."""
        turn = not any(j['input_turn'] for j in running())
        for job in list(queue):
            if job['input_turn'] and not turn:
                continue
            if len(running()) >= WORKERS:
                return
            if job['input_turn']:
                turn = False
            queue.remove(job)
            if not forking:
                single(job)
                continue
            free = next((pid for pid, w in workers.items() if not w['job'] and not w.get('stopped')), None)
            give(free if free is not None else hire(), job)

    def answered(pid):
        """What a worker wrote: its answers, a line each."""
        w = workers.get(pid)
        while w:
            try:
                chunk = os.read(w['out'], 1 << 20)
            except BlockingIOError:
                return
            except OSError:
                chunk = b''
            if not chunk:
                # It ended. What it had begun may have been done: answered as failed, never run again.
                job = dismiss(pid)
                kill(pid)
                if job and not w.get('begun') and not w.get('stopped') and job['tries'] < TRIES:
                    queue.insert(0, job)
                    back.append(job['id'])
                elif job:
                    reply(job, -9, '', 'the helper stopped')
                return
            w['got'] += chunk
            if len(w['got']) > SERVE_OUT_MAX * 2:
                kill(pid)
                continue
            if w['got'].startswith(BEGUN):
                w['begun'] = True
                del w['got'][: len(BEGUN)]
            if b'\n' in w['got']:
                line, _, rest = bytes(w['got']).partition(b'\n')
                w['got'] = bytearray(rest)
                job, w['job'], w['begun'] = w['job'], None, False
                said = json.loads(base64.b64decode(line))
                if said['last']:
                    dismiss(pid)
                    w = None
                if job:
                    reply(job, said['code'], said['out'], said['err'])

    def reap():
        """Ended children: a worker's end is seen on its pipe (answered); a new helper's here."""
        while True:
            try:
                pid, status = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                return
            if pid == 0:
                return
            if pid in workers:
                answered(pid)
            one = singles.pop(pid, None)
            if one:
                one['proc'].returncode = exit_code(status)
                said = []
                for f in one['files'][1:]:
                    f.seek(0)
                    said.append(f.read(SERVE_OUT_MAX).decode('utf-8', 'replace'))
                for f in one['files']:
                    f.close()
                reply(one['job'], exit_code(status), *said)

    def cancel(rid):
        for job in [j for j in queue if j['id'] == rid]:
            queue.remove(job)
            reply(job, -9, '', 'cancelled before it began')
        for pid, one in [*workers.items(), *singles.items()]:
            if one['job'] and one['job']['id'] == rid:
                # Being stopped: it gets no other request, even when it answered this one just before.
                one['stopped'] = True
                kill(pid)

    os.set_blocking(0, False)
    sel.register(0, selectors.EVENT_READ, (None, 'requests'))
    sel.register(wake_r, selectors.EVENT_READ, (None, 'wake'))
    send({'id': 'ready', 'ok': True, 'out': '', 'code': 0, 'err': '', 'fork': forking})
    pending = bytearray()
    while True:
        # Workers are made between requests, one at a time, so a request that is here waits for one at most.
        ready = sel.select(0) if forking and len(workers) < WORKERS else sel.select()
        if not ready:
            hire()
            continue
        for key, _ in ready:
            pid, kind = key.data
            if kind == 'requests':
                try:
                    chunk = os.read(0, 65536)
                except BlockingIOError:
                    continue
                if not chunk:
                    stop()
                pending += chunk
                while b'\n' in pending:
                    line, _, rest = bytes(pending).partition(b'\n')
                    pending = bytearray(rest)
                    if not line.strip():
                        continue
                    try:
                        rid, op, args, env, given = serve_request(line)
                    except ValueError as e:
                        send({'id': '', 'ok': False, 'out': '', 'code': 2, 'err': str(e)})
                        continue
                    if op == 'cancel':
                        cancel(args[0])
                        continue
                    if len(queue) + len(running()) >= SERVE_JOBS_MAX:
                        send({'id': rid, 'ok': False, 'out': '', 'code': 1, 'err': 'busy'})
                        continue
                    queue.append({'id': rid, 'op': op, 'args': args, 'env': env, 'input': given, 'since': time.monotonic(), 'input_turn': args[0] in INPUT[op]})
                if len(pending) > SERVE_LINE_MAX:
                    stop()
            elif kind == 'wake':
                try:
                    while os.read(wake_r, 4096):
                        pass
                except BlockingIOError:
                    pass
                reap()
            elif pid in workers:
                if kind == 'out':
                    answered(pid)
                elif not write(pid):
                    answered(pid)
        # Again while a request came back unbegun from a worker that was gone.
        while True:
            back.clear()
            dispatch()
            if not back:
                break


if __name__ == '__main__':
    serve() if ARGS == ['serve'] else main()
