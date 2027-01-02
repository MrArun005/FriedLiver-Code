#!/usr/bin/python3
"""friedliver-pointer: the FriedLiver pointer on Linux (src/host/pointerOverlay.ts), as native/friedliver-pointer.swift
is on macOS: its own cursor glides to where app control acts, with a small label naming the action and a brief ripple on
a click; the notes an agent draws to explain; reply cards; and a small Stop pill.

  friedliver-pointer <idle ms> [<the app's name>]

Reads one JSON message a line on standard input (the host's data, nothing else) and answers one JSON line each, as the
Swift file's head says. Coordinates are the X screen's pixels from the top left. Quits when standard input closes, or
after <idle ms> with nothing to show.

Each thing drawn is a small window of its own that the window manager leaves alone and that takes no focus; all but the
Stop pill, the resume pill, a card and a note's close button let every click through. Where nothing blends windows (no
compositor) each is cut to its shape, so there is never a box around it. A picture of a window that the helper takes
asks for them to be away meanwhile (SIGUSR1: friedliver-linux.py pointer_away).
"""
import array
import glob
import json
import math
import os
import re
import signal
import subprocess
import sys
import time

ENV = os.environ
ARGS = sys.argv[1:]
ENV['GDK_BACKEND'] = 'x11'
# One point here is one pixel of the screen, as in every message; what is drawn grows with the text size (Overlay.s).
ENV['GDK_SCALE'] = '1'
ENV['GDK_DPI_SCALE'] = '1'
ENV['NO_AT_BRIDGE'] = '1'
try:
    import gi

    gi.require_version('Gdk', '3.0')
    gi.require_version('Gtk', '3.0')
    gi.require_version('PangoCairo', '1.0')
    from gi.repository import Gdk, GLib, Gtk, Pango, PangoCairo
    import cairo
except Exception:  # noqa: BLE001
    # python3-gi is built for the system's own Python; when "python3" is another one, run again with one that has it.
    if not ENV.get('FL_LINUX_REEXEC'):
        for cand in sorted(glob.glob('/usr/bin/python3.*'), reverse=True):
            if re.fullmatch(r'/usr/bin/python3\.\d+', cand) and subprocess.run([cand, '-I', '-c', 'import gi,cairo;gi.require_version("Gtk","3.0");from gi.repository import Gtk'], capture_output=True).returncode == 0:
                ENV['FL_LINUX_REEXEC'] = '1'
                os.execve(cand, [cand, '-I', os.path.abspath(sys.argv[0]), *ARGS], dict(ENV))
    print('python3-gi, python3-gi-cairo or gir1.2-gtk-3.0 is missing', file=sys.stderr)
    sys.exit(3)

IDLE_S = max(1.0, float(ARGS[0]) / 1000 if ARGS and re.fullmatch(r'\d+', ARGS[0]) else 60)
NAME = ARGS[1][:40] if len(ARGS) > 1 else 'FriedLiver'
ACCENT = (0x24 / 255, 0x57 / 255, 0xe6 / 255)
DARK = (0.09, 0.1, 0.12)
RED = (0.93, 0.27, 0.27)
WHITE = (1, 1, 1)
CURSOR = [(0, 0), (0, 21), (5.4, 16), (9.2, 24), (12.4, 22.6), (8.8, 14.8), (15.4, 14.8)]
WEIGHTS = {'semi': Pango.Weight.SEMIBOLD, 'medium': Pango.Weight.MEDIUM, 'normal': Pango.Weight.NORMAL}


def reply(o):
    try:
        sys.stdout.write(json.dumps(o, ensure_ascii=False) + '\n')
        sys.stdout.flush()
    except OSError:
        Gtk.main_quit()


def color(v, default):
    return tuple(int(v[i:i + 2], 16) / 255 for i in (1, 3, 5)) if isinstance(v, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', v) else default


def light(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.5


def plain(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def numbers(v, count):
    return [float(n) for n in v] if isinstance(v, list) and len(v) == count and all(plain(n) and abs(n) < 1e6 for n in v) else None


def number(v, default, least, most):
    return max(least, min(most, v)) if plain(v) else default


def whole(v):
    return int(v) if plain(v) else 0


# ---- The screen and its windows ----

def run(*args):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=3).stdout
    except (OSError, subprocess.SubprocessError):
        return ''


def stacking():
    """The window manager's windows, front first."""
    said = run('/usr/bin/xprop', '-root', '_NET_CLIENT_LIST_STACKING')
    return [int(i, 16) for i in re.findall(r'0x[0-9a-f]+', said.split('#', 1)[-1])][::-1]


def owner(w):
    m = re.search(r'_NET_WM_PID\(CARDINAL\) = (\d+)', run('/usr/bin/xprop', '-id', str(w), '_NET_WM_PID'))
    return int(m.group(1)) if m else 0


def geometry(w):
    said = run('/usr/bin/xwininfo', '-id', str(w))
    if 'IsViewable' not in said:
        return None
    at = [re.search(p + r':\s*(-?\d+)', said) for p in ('Absolute upper-left X', 'Absolute upper-left Y', 'Width', 'Height')]
    return tuple(float(m.group(1)) for m in at) if all(at) else None


def window_of(pid):
    for w in stacking():
        g = geometry(w) if owner(w) == pid else None
        if g:
            return g
    return None


def on_top(pid, x, y):
    for w in stacking():
        g = geometry(w)
        if g and g[0] <= x < g[0] + g[2] and g[1] <= y < g[1] + g[3]:
            return owner(w) == pid
    return False


def area(x, y, work=True):
    display = Gdk.Display.get_default()
    m = display.get_monitor_at_point(int(x), int(y)) or display.get_monitor(0)
    r = m.get_workarea() if work else m.get_geometry()
    return (r.x, r.y, r.width, r.height)


# ---- Windows that are only what is drawn in them ----

def solid(surface):
    """Where a picture is at least half there, as a region."""
    w, h, stride = surface.get_width(), surface.get_height(), surface.get_stride()
    data = bytes(surface.get_data())
    top = 3 if array.array('H', b'\1\0')[0] == 1 else 0
    rows = []
    for y in range(h):
        row = data[y * stride + top:y * stride + w * 4:4]
        start = None
        for x in range(w + 1):
            on = x < w and row[x] >= 128
            if on and start is None:
                start = x
            elif not on and start is not None:
                rows.append(cairo.RectangleInt(start, y, x - start, 1))
                start = None
    return cairo.Region(rows)


class Sheet:
    """One such window. draw(cr) draws in it, `size` big."""

    def __init__(self, click=None):
        self.win = Gtk.Window(type=Gtk.WindowType.POPUP)
        self.win.set_app_paintable(True)
        self.win.set_accept_focus(False)
        self.win.set_title('friedliver-pointer')
        self.draw = None
        self.size = (1, 1)
        self.alpha = 1.0
        self.wanted = False
        screen = self.win.get_screen()
        self.blends = bool(screen.get_rgba_visual()) and screen.is_composited()
        if self.blends:
            self.win.set_visual(screen.get_rgba_visual())
        self.win.connect('draw', self.paint)
        if click:
            self.win.add_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.BUTTON_RELEASE_MASK)
            self.win.connect('button-release-event', lambda _w, e: (0 <= e.x < self.size[0] and 0 <= e.y < self.size[1] and click()) or True)
        self.win.realize()
        if not click:
            self.win.get_window().input_shape_combine_region(cairo.Region(), 0, 0)

    def paint(self, _w, cr):
        cr.set_operator(cairo.OPERATOR_SOURCE)
        cr.set_source_rgba(0, 0, 0, 0)
        cr.paint()
        cr.set_operator(cairo.OPERATOR_OVER)
        if self.draw:
            cr.push_group()
            self.draw(cr)
            cr.pop_group_to_source()
            cr.paint_with_alpha(self.alpha)
        return True

    def show(self, x, y, size, draw):
        self.size = (max(1, math.ceil(size[0])), max(1, math.ceil(size[1])))
        self.draw = draw
        self.wanted = True
        self.alpha = 1.0
        self.win.set_size_request(*self.size)
        self.win.resize(*self.size)
        self.move(x, y)
        if not self.blends:
            # Cut to what is drawn: where nothing blends, what is see-through would be black.
            s = cairo.ImageSurface(cairo.FORMAT_ARGB32, *self.size)
            draw(cairo.Context(s))
            s.flush()
            self.win.get_window().shape_combine_region(solid(s), 0, 0)
        if not AWAY.on:
            self.win.show()
            self.win.get_window().raise_()
        self.win.queue_draw()

    def move(self, x, y):
        self.win.move(round(x), round(y))

    def fade(self, alpha):
        self.alpha = alpha
        self.win.queue_draw()

    def hide(self):
        self.wanted = False
        self.win.hide()

    def close(self):
        self.win.destroy()


class Away:
    """Off the screen for a moment while the helper takes its picture."""

    on = False
    timer = 0
    sheets = staticmethod(lambda: [])

    def go(self, *_):
        if all(s.blends for s in self.sheets()):
            # A picture of a window is of that window alone here.
            return True
        self.on = True
        for s in self.sheets():
            s.win.hide()
        Gdk.Display.get_default().sync()
        if self.timer:
            GLib.source_remove(self.timer)
        self.timer = GLib.timeout_add(450, self.back)
        return True

    def back(self):
        self.on = False
        self.timer = 0
        for s in self.sheets():
            if s.wanted:
                s.win.show()
                s.win.get_window().raise_()
        return False


AWAY = Away()


# ---- Drawing ----

SCRATCH = cairo.Context(cairo.ImageSurface(cairo.FORMAT_ARGB32, 8, 8))


def layout(cr, text, px, weight='semi', width=None, markup=False):
    out = PangoCairo.create_layout(cr)
    font = Pango.FontDescription('Sans')
    font.set_absolute_size(px * Pango.SCALE)
    font.set_weight(WEIGHTS[weight])
    out.set_font_description(font)
    if width:
        out.set_width(int(width * Pango.SCALE))
        out.set_wrap(Pango.WrapMode.WORD_CHAR)
    (out.set_markup if markup else out.set_text)(text, -1)
    return out


def text_size(text, px, weight='semi', width=None, markup=False):
    return layout(SCRATCH, text, px, weight, width, markup).get_pixel_size()


def words(cr, x, y, text, px, ink, weight='semi', width=None, markup=False):
    cr.set_source_rgb(*ink)
    cr.move_to(x, y)
    PangoCairo.show_layout(cr, layout(cr, text, px, weight, width, markup))


def rounded(cr, x, y, w, h, r):
    r = max(0, min(r, w / 2, h / 2))
    cr.new_sub_path()
    for cx, cy, a in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
        cr.arc(cx, cy, r, math.radians(a), math.radians(a + 90))
    cr.close_path()


def ease(t):
    return 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def over(ms, step, then=None):
    """step(0 to 1) every frame for so long; False from it ends it there."""
    began = time.monotonic()

    def frame():
        t = 1.0 if ms <= 0 else min(1.0, (time.monotonic() - began) * 1000 / ms)
        if step(t) is False:
            return False
        if t >= 1 and then:
            then()
        return t < 1

    if frame():
        GLib.timeout_add(16, frame)


def later(ms, do):
    GLib.timeout_add(max(0, int(ms)), lambda: do() and False)


# ---- The overlay ----

class Overlay:
    def __init__(self):
        res = Gdk.Screen.get_default().get_resolution()
        self.s = max(1.0, round((res if res > 0 else 96) / 96 * 4) / 4)
        self.cursor, self.label, self.ripple = Sheet(), Sheet(), Sheet()
        self.stop, self.resume, self.card, self.closer = Sheet(self.stopped), Sheet(self.keep), Sheet(self.dismissed), Sheet(self.cleared)
        self.notes = {}
        self.tip = None
        self.target = None
        self.visible = False
        self.last_shown = 0.0
        self.shown = 0
        self.turn = 0
        self.mode, self.app = 'background', ''
        self.stop_until = 0.0
        self.stop_drawn = None
        self.resume_state, self.resume_drawn = '', ''
        self.card_id, self.card_until = 0, 0.0
        self.close_for, self.closer_at = None, (0, 0)
        self.last_message = time.monotonic()
        GLib.timeout_add(250, self.tick)
        GLib.timeout_add(80, self.hover)

    def sheets(self):
        return [*[n['sheet'] for n in self.notes.values()], self.ripple, self.label, self.cursor, self.stop, self.resume, self.card, self.closer]

    def take(self, m):
        self.last_message = time.monotonic()
        op = m.get('op')
        if op == 'resume':
            self.resume_state = m['state'] if m.get('state') in ('waiting', 'resuming') else ''
            self.tick()
        elif op == 'quit':
            Gtk.main_quit()
        elif op in ('show', 'done', 'note', 'say'):
            getattr(self, op)(m)
        elif op == 'clear':
            self.clear_notes()
        elif op == 'halt':
            self.halt()

    def place(self, pid, at):
        w = window_of(pid)
        return (w[0] + at[0], w[1] + at[1]) if w else None

    def working(self, m):
        self.mode = 'pause' if m.get('mode') == 'pause' else 'background'
        self.app = str(m.get('app') or '')[:60]

    # ---- The cursor ----

    def show(self, m):
        ident, pid, kind, s = whole(m.get('id')), whole(m.get('pid')), m.get('kind'), self.s
        label = str(m.get('label') or '')[:200]
        fill, ink = color(m.get('color'), ACCENT), color(m.get('ink'), WHITE)
        move, lead = number(m.get('moveMs'), 260, 0, 3000), number(m.get('leadMs'), 350, 0, 3000)
        # The tip: where the action lands. `avoid` (left, top, right, bottom) is what the label must not cover.
        tip = drag = None
        if kind == 'frame':
            n = numbers(m.get('rect'), 4)
            if not n or n[2] <= 0 or n[3] <= 0:
                return
            avoid = (n[0], n[1], n[0] + n[2], n[1] + n[3])
            tip = (n[0] + min(8, n[2] / 2) if m.get('aim') == 'left' else n[0] + n[2] / 2, n[1] + n[3] / 2)
        elif kind in ('point', 'drag'):
            at, to = numbers(m.get('at'), 2), numbers(m.get('to'), 2)
            tip = at and self.place(pid, at)
            if not tip:
                reply({'shown': ident, 'error': 'nowindow'})
                return
            avoid = (tip[0] - 2, tip[1] - 2, tip[0] - 2, tip[1] - 2)
            drag = self.place(pid, to) if kind == 'drag' and to else None
        elif kind == 'window':
            # No control to point at: only the label, inside the top of the app's window.
            w = window_of(pid)
            if not w:
                reply({'shown': ident, 'error': 'nowindow'})
                return
            avoid = (w[0] + 12, w[1] + 34, w[0] + 12, w[1] + 34)
        else:
            return
        if tip:
            avoid = (min(avoid[0], tip[0] - 2), min(avoid[1], tip[1] - 2), max(avoid[2], tip[0] + 18 * s), max(avoid[3], tip[1] + 27 * s))
        center = tip or avoid[:2]
        # The next action takes the notes away.
        self.clear_notes()
        self.working(m)
        self.stop_until = time.monotonic() + 20
        self.shown = ident
        self.turn += 1
        turn = self.turn
        # In the background, nothing over the person's work: only where that app's window is the one on top.
        if self.mode == 'background' and not on_top(pid, *center):
            self.hide_pointer(0)
            reply({'shown': ident, 'hidden': True})
            self.tick()
            return
        near = self.tip and (self.visible or time.monotonic() - self.last_shown < 3)
        screen = area(*center, work=False)

        # The label: below what it names, else above it, else beside the cursor; never over the tip.
        px = 12 * s
        tw, th = text_size(label, px)
        size = (min(tw, 420 * s) + 20 * s, th + 8 * s)
        x, y = (tip[0] if tip else avoid[0]) + 4 * s, avoid[3] + 8 * s
        if y + size[1] > screen[1] + screen[3] - 6:
            y = avoid[1] - 8 * s - size[1]
        if tip and (y < screen[1] + 6 or y - tip[1] > 64 * s or tip[1] - (y + size[1]) > 64 * s):
            x, y = tip[0] + 22 * s, tip[1] + 8 * s
        x = max(screen[0] + 6, min(x, screen[0] + screen[2] - size[0] - 6))

        def pill(cr):
            rounded(cr, 0, 0, size[0], size[1], size[1] / 2)
            cr.set_source_rgba(*fill, 0.97)
            cr.fill()
            cr.rectangle(0, 0, size[0] - 9 * s, size[1])
            cr.clip()
            words(cr, 10 * s, 4 * s, label, px, ink)

        if label:
            self.label.show(x, y, size, pill)
        else:
            self.label.hide()
        if tip:
            pad = 5 * s
            # Never popping up in place: the first time it glides in from a little up and to the left.
            start = self.tip if near else (tip[0] - 70, tip[1] - 50)
            self.cursor.show(start[0] - pad, start[1] - pad, (26 * s, 36 * s), lambda cr: self.arrow(cr, pad, fill))
            self.glide(start, tip, move if near else max(120, move), pad, turn)
            if m.get('click') is True:
                later(max(lead, move), lambda: self.ring(tip, fill, turn))
            if drag:
                later(lead, lambda: self.glide(tip, drag, 600, pad, turn))
        else:
            self.cursor.hide()
        self.tip = drag or tip or self.tip
        self.target = avoid
        self.last_shown = time.monotonic()
        self.visible = True
        answer = {'shown': ident, **({'tip': list(tip)} if tip else {}), **({'label': [x, y, *size]} if label else {})}
        later(50, lambda: reply(answer))
        self.tick()

    def arrow(self, cr, pad, fill):
        cr.translate(pad, pad)
        cr.scale(self.s, self.s)
        cr.set_line_join(cairo.LINE_JOIN_ROUND)

        def path(dy=0):
            cr.new_path()
            for x, y in CURSOR:
                cr.line_to(x, y + dy)
            cr.close_path()
        if self.cursor.blends:
            # A soft shadow under it.
            for width, a in ((8, 0.05), (6, 0.08), (4, 0.12)):
                path(1.3)
                cr.set_line_width(width)
                cr.set_source_rgba(0, 0, 0, a)
                cr.stroke()
        path()
        cr.set_source_rgb(*WHITE)
        cr.set_line_width(3)
        cr.stroke_preserve()
        cr.set_source_rgb(*fill)
        cr.fill()

    def glide(self, a, b, ms, pad, turn):
        def step(t):
            if self.turn != turn:
                return False
            k = ease(t)
            self.cursor.move(a[0] + (b[0] - a[0]) * k - pad, a[1] + (b[1] - a[1]) * k - pad)
            return True
        over(ms, step)

    def ring(self, at, fill, turn):
        """A click: a small, brief ripple at the tip, when the action happens."""
        r = 17 * self.s
        now = [0.0]

        def draw(cr):
            a = 0.9 * (1 - now[0]) if self.ripple.blends else 1
            cr.arc(r, r, (r - 2) * (0.4 + 0.6 * now[0]), 0, 2 * math.pi)
            if self.ripple.blends:
                cr.set_source_rgba(*fill, 0.22 * a)
                cr.fill_preserve()
            cr.set_source_rgba(*fill, a)
            cr.set_line_width(2 * self.s)
            cr.stroke()

        def step(t):
            if self.turn != turn:
                self.ripple.hide()
                return False
            now[0] = t
            self.ripple.show(at[0] - r, at[1] - r, (2 * r, 2 * r), draw)
            self.cursor.win.get_window().raise_()
            return True
        over(220, step, self.ripple.hide)

    def done(self, m):
        self.stop_until = time.monotonic() + 20
        if whole(m.get('id')) == self.shown:
            self.hide_pointer(number(m.get('holdMs'), 600, 0, 5000))

    def hide_pointer(self, ms):
        turn = self.turn
        drawn = (self.cursor, self.label)

        def step(t):
            if self.turn != turn:
                return False
            for sheet in drawn:
                if sheet.blends:
                    sheet.fade(1 - t)
            return True

        def gone():
            if self.turn != turn:
                return
            self.visible = False
            self.last_shown = time.monotonic()
            over(300 if self.cursor.blends else 0, step, lambda: [x.hide() for x in (*drawn, self.ripple)])
        later(ms, gone)

    def halt(self):
        """Stopped: everything goes away at once."""
        self.card_away()
        self.turn += 1
        self.shown += 1_000_000
        self.visible = False
        for sheet in (self.cursor, self.label, self.ripple):
            sheet.hide()
        self.clear_notes()
        self.stop_until = 0
        self.resume_state = ''
        self.tick()

    # ---- Notes ----

    def anchor(self, m, prefix, pid):
        n = numbers(m.get(prefix + 'Rect'), 4)
        if n and n[2] > 0 and n[3] > 0:
            return n
        at = numbers(m.get(prefix + 'At'), 2)
        p = at and self.place(pid, at)
        return [*p, *(numbers(m.get(prefix + 'Size'), 2) or [0, 0])] if p else None

    def note(self, m):
        ident, pid, shape, s = whole(m.get('id')), whole(m.get('pid')), m.get('shape'), self.s
        text = str(m.get('text') or '')[:600]
        line = color(m.get('color'), ACCENT)
        back, ink = color(m.get('back'), line), color(m.get('fore'), color(m.get('ink'), WHITE))
        px = number(m.get('size'), 13, 11, 24) * s
        a, b = self.anchor(m, 'from', pid), self.anchor(m, 'to', pid)
        if not a and shape == 'text':
            # A note with nowhere to point: at the top of the app's window.
            w = window_of(pid)
            if not w:
                reply({'noted': ident, 'error': 'nowindow'})
                return
            a = [w[0] + w[2] / 2, w[1] + 48, 0, 0]
        if not a or shape not in ('circle', 'highlight', 'arrow', 'text') or (shape == 'arrow' and not b):
            reply({'noted': ident, 'error': 'nowhere'})
            return
        self.working(m)
        center = (a[0] + a[2] / 2, a[1] + a[3] / 2)
        if self.mode == 'background' and not on_top(pid, *center):
            reply({'noted': ident, 'hidden': True})
            return
        screen = area(*center, work=False)
        # What it covers on screen (left, top, right, bottom), and where its words go under that.
        ends = None
        if shape == 'circle' and not a[2]:
            box = [a[0] - 26 * s, a[1] - 26 * s, a[0] + 26 * s, a[1] + 26 * s]
        elif shape == 'arrow':
            ends = (center, (b[0] + b[2] / 2, b[1] + b[3] / 2))
            box = [min(ends[0][0], ends[1][0]), min(ends[0][1], ends[1][1]), max(ends[0][0], ends[1][0]), max(ends[0][1], ends[1][1])]
        else:
            by = {'circle': 10, 'highlight': 3, 'text': 0}[shape]
            box = [a[0] - by, a[1] - by, a[0] + a[2] + by, a[1] + a[3] + by]
        under = (a[0], box[3]) if shape == 'text' else (center[0], center[1] + 10 * s) if ends else ((box[0] + box[2]) / 2, box[3] + 8 * s)
        covers, bubble = list(box), None
        limit = 280 * px / 13
        if text:
            tw, th = text_size(text, px, 'medium', limit)
            bw, bh = tw + 24 * s, th + 16 * s
            x, y = max(screen[0] + 6, min(under[0] - bw / 2, screen[0] + screen[2] - bw - 6)), under[1]
            if y + bh > screen[1] + screen[3] - 6:
                y = min(box[1], a[1]) - 12 * s - bh
            bubble = (x, y, bw, bh)
            covers = [min(box[0], x), min(box[1], y), max(box[2], x + bw), max(box[3], y + bh)]
        pad = 16 * s
        x0, y0 = covers[0] - pad, covers[1] - pad

        def draw(cr):
            cr.translate(-x0, -y0)
            cr.set_line_cap(cairo.LINE_CAP_ROUND)
            cr.set_line_join(cairo.LINE_JOIN_ROUND)
            cr.set_line_width(3.5 * s)
            if shape == 'circle':
                cr.save()
                cr.translate((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
                cr.scale((box[2] - box[0]) / 2, (box[3] - box[1]) / 2)
                cr.arc(0, 0, 1, 0, 2 * math.pi)
                cr.restore()
            elif shape == 'highlight':
                rounded(cr, box[0], box[1], box[2] - box[0], box[3] - box[1], 6 * s)
                if sheet.blends:
                    cr.set_source_rgba(*line, 0.18)
                    cr.fill_preserve()
                cr.set_line_width(2 * s)
            elif ends:
                (ax, ay), (ex, ey) = ends
                angle = math.atan2(ey - ay, ex - ax)
                cr.move_to(ax, ay)
                cr.line_to(ex, ey)
                for side in (math.pi * 0.82, -math.pi * 0.82):
                    cr.move_to(ex, ey)
                    cr.line_to(ex + 14 * s * math.cos(angle + side), ey + 14 * s * math.sin(angle + side))
            cr.set_source_rgb(*line)
            cr.stroke()
            if bubble:
                rounded(cr, *bubble, 10 * s)
                cr.set_source_rgba(*back, 0.97)
                cr.fill()
                words(cr, bubble[0] + 12 * s, bubble[1] + 8 * s, text, px, ink, 'medium', limit)

        if ident in self.notes:
            self.notes.pop(ident)['sheet'].close()
        sheet = Sheet()
        self.notes[ident] = {'sheet': sheet, 'until': time.monotonic() + number(m.get('seconds'), 20, 1, 600), 'box': covers}
        sheet.show(x0, y0, (covers[2] - covers[0] + 2 * pad, covers[3] - covers[1] + 2 * pad), draw)
        self.stop_until = time.monotonic() + 20
        reply({'noted': ident})
        self.tick()

    def clear_notes(self):
        for n in self.notes.values():
            n['sheet'].close()
        self.notes.clear()
        self.hide_closer()

    def hover(self):
        """A note's close button, while the pointer rests on the note."""
        if not self.notes:
            if self.close_for is not None:
                self.hide_closer()
            return True
        _screen, x, y = Gdk.Display.get_default().get_default_seat().get_pointer().get_position()
        size = 22 * self.s
        if self.close_for in self.notes and 0 <= x - self.closer_at[0] + 2 < size + 4 and 0 <= y - self.closer_at[1] + 2 < size + 4:
            return True
        hit = max((i for i, n in self.notes.items() if n['box'][0] - 6 <= x <= n['box'][2] + 6 and n['box'][1] - 6 <= y <= n['box'][3] + 6), default=None)
        if hit == self.close_for:
            return True
        if hit is None:
            self.hide_closer()
            return True
        box, screen = self.notes[hit]['box'], area(x, y, work=False)
        self.closer_at = (max(screen[0] + 2, min(box[0] - size / 2 + 4, screen[0] + screen[2] - size - 2)), max(screen[1] + 2, box[1] - size / 2 + 4))

        def draw(cr):
            for fill, r in ((WHITE, size / 2), (DARK, size / 2 - 1.5 * self.s)):
                cr.arc(size / 2, size / 2, r, 0, 2 * math.pi)
                cr.set_source_rgb(*fill)
                cr.fill()
            cr.set_source_rgb(*WHITE)
            cr.set_line_width(2 * self.s)
            cr.set_line_cap(cairo.LINE_CAP_ROUND)
            k = 7.5 * self.s
            for a, b in (((k, k), (size - k, size - k)), ((size - k, k), (k, size - k))):
                cr.move_to(*a)
                cr.line_to(*b)
            cr.stroke()
        self.close_for = hit
        self.closer.show(*self.closer_at, (size, size), draw)
        reply({'closer': [*self.closer_at, size, size], 'id': hit})
        return True

    def hide_closer(self):
        self.close_for = None
        self.closer.hide()

    def cleared(self):
        ident = self.close_for
        if ident in self.notes:
            self.notes.pop(ident)['sheet'].close()
            self.hide_closer()
            reply({'event': 'cleared', 'id': ident})

    # ---- Reply cards ----

    def say(self, m):
        ident, s = whole(m.get('id')), self.s
        back, fore, line = color(m.get('back'), DARK), color(m.get('fore'), WHITE), color(m.get('color'), ACCENT)
        px = number(m.get('size'), 13, 11, 24) * s
        self.mode = 'pause' if m.get('mode') == 'pause' else 'background'
        out = []
        for r in m['runs'] if isinstance(m.get('runs'), list) else []:
            if isinstance(r, dict):
                t = '\n' if r.get('br') is True else GLib.markup_escape_text(str(r.get('text') or ''))
                out.append(f'<b>{t}</b>' if r.get('bold') is True else f'<tt>{t}</tt>' if r.get('code') is True else t)
        text = ''.join(out).strip()
        if not text:
            reply({'said': ident, 'error': 'empty'})
            return
        limit = 300 * px / 13
        tw, th = text_size(text, px, 'normal', limit, True)
        size = (tw + 36 * s, th + 24 * s)

        def draw(cr):
            rounded(cr, 0, 0, *size, 10 * s)
            cr.clip()
            cr.set_source_rgba(*back, 0.97)
            cr.paint()
            cr.rectangle(0, 0, 4 * s, size[1])
            cr.set_source_rgb(*line)
            cr.fill()
            rounded(cr, 0.5, 0.5, size[0] - 1, size[1] - 1, 10 * s)
            cr.set_source_rgba(*((0, 0, 0) if light(back) else WHITE), 0.18)
            cr.set_line_width(1)
            cr.stroke()
            words(cr, 20 * s, 12 * s, text, px, fore, 'normal', limit, True)

        a = area(*(self.tip or (0, 0)))
        x, y = a[0] + a[2] - size[0] - 12, a[1] + 8 + 40 * s
        t = self.target
        # Never over what the pointer last pointed at: then at the bottom.
        if t and (self.visible or time.monotonic() - self.last_shown < 3) and x < t[2] + 8 and t[0] - 8 < x + size[0] and y < t[3] + 8 and t[1] - 8 < y + size[1]:
            y = a[1] + a[3] - size[1] - 18 - (40 * s if self.mode == 'pause' else 0)
        self.card.show(x, y, size, draw)
        self.card_id, self.card_until = ident, time.monotonic() + number(m.get('seconds'), 12, 1, 600)
        reply({'said': ident, 'card': [x, y, *size]})

    def card_away(self):
        self.card.hide()
        self.card_until = 0

    def dismissed(self):
        reply({'event': 'dismissed', 'id': self.card_id})
        self.card_away()

    # ---- The pills ----

    def stopped(self):
        reply({'event': 'stop'})
        self.halt()

    def keep(self):
        reply({'event': 'keep'})
        self.resume_state = ''
        self.tick()

    def dark_pill(self, cr, w, h, edge=None):
        rounded(cr, 0, 0, w, h, h / 2)
        cr.set_source_rgba(*DARK, 0.96)
        cr.fill()
        rounded(cr, 0.5, 0.5, w - 1, h - 1, h / 2)
        cr.set_source_rgba(*(edge or WHITE), 1 if edge else 0.18)
        cr.set_line_width(1)
        cr.stroke()

    def draw_stop(self):
        """Working in the background: in the corner. In front of the person: at the bottom, with the keys that stop it."""
        s, px, h = self.s, 12 * self.s, 30 * self.s
        background = self.mode == 'background'
        app = self.app or 'an app'
        lead = f'{NAME} · working in {app[:30] + "…" if len(app) > 31 else app}' if background else ''
        tail = 'Stop' if background else 'Stop    Esc Esc'
        lw, lh = text_size(lead, px) if lead else (0, 0)
        tw, th = text_size(tail, px)
        at = 14 * s + (lw + 10 * s if lead else 0)
        size = (at + 16 * s + tw + 14 * s, h)

        def draw(cr):
            self.dark_pill(cr, *size)
            if lead:
                words(cr, 14 * s, (h - lh) / 2, lead, px, (0.89, 0.89, 0.89))
            rounded(cr, at, 10 * s, 10 * s, 10 * s, 2 * s)
            cr.set_source_rgb(*RED)
            cr.fill()
            words(cr, at + 16 * s, (h - th) / 2, tail, px, WHITE)

        a = area(*(self.tip or (0, 0)))
        x, y = (a[0] + a[2] - size[0] - 12, a[1] + 8) if background else (a[0] + (a[2] - size[0]) / 2, a[1] + a[3] - h - 18)
        self.stop.show(x, y, size, draw)
        reply({'stop': [x, y, *size]})

    def draw_resume(self):
        """After a take-over that resumes by itself: above the Stop pill, with Keep paused."""
        s, px, h = self.s, 12 * self.s, 30 * self.s
        going = self.resume_state == 'resuming'
        lead, tail = 'Resuming…' if going else 'Paused · resumes when you stop', 'Keep paused'
        lw, lh = text_size(lead, px)
        tw, th = text_size(tail, px)
        size = (14 * s + lw + 14 * s + tw + 18 * s, h)

        def draw(cr):
            self.dark_pill(cr, *size, ACCENT if going else None)
            words(cr, 14 * s, (h - lh) / 2, lead, px, (0.93, 0.93, 0.93))
            rounded(cr, 14 * s + lw + 8 * s, 5 * s, tw + 16 * s, 20 * s, 10 * s)
            cr.set_source_rgb(*ACCENT)
            cr.fill()
            words(cr, 14 * s + lw + 16 * s, (h - th) / 2, tail, px, WHITE)

        a = area(*(self.tip or (0, 0)))
        x, y = a[0] + (a[2] - size[0]) / 2, a[1] + a[3] - 18 - h - 10 * s - h
        self.resume.show(x, y, size, draw)
        reply({'resume': [x, y, *size], 'state': self.resume_state})

    def tick(self):
        now = time.monotonic()
        for ident in [i for i, n in self.notes.items() if n['until'] < now]:
            self.notes.pop(ident)['sheet'].close()
        if self.card_until and self.card_until < now:
            self.card_away()
        wants = (self.mode, self.app) if self.visible or self.notes or self.resume_state or self.stop_until > now else None
        if wants != self.stop_drawn:
            self.stop_drawn = wants
            if wants:
                self.draw_stop()
            else:
                self.stop.hide()
        if self.resume_state != self.resume_drawn:
            self.resume_drawn = self.resume_state
            if self.resume_state:
                self.draw_resume()
            else:
                self.resume.hide()
        if not wants and not self.card_until and now - self.last_message > IDLE_S:
            Gtk.main_quit()
        return True


def main():
    if not Gtk.init_check(sys.argv)[0]:
        print('there is no X display', file=sys.stderr)
        sys.exit(3)
    overlay = Overlay()
    AWAY.sheets = overlay.sheets
    GLib.unix_signal_add(GLib.PRIORITY_HIGH, signal.SIGUSR1, AWAY.go)
    for s in (signal.SIGTERM, signal.SIGINT):
        GLib.unix_signal_add(GLib.PRIORITY_HIGH, s, Gtk.main_quit)
    rest = [b'']

    def read(fd, condition):
        part = os.read(fd, 65536) if condition & (GLib.IO_IN | GLib.IO_HUP) else b''
        if not part:
            Gtk.main_quit()
            return False
        *lines, rest[0] = (rest[0] + part).split(b'\n')
        rest[0] = rest[0][-65536:]
        for raw in lines:
            try:
                m = json.loads(raw)
            except ValueError:
                continue
            if isinstance(m, dict):
                overlay.take(m)
        return True

    GLib.io_add_watch(0, GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP | GLib.IO_ERR, read)
    reply({'ready': True})
    Gtk.main()


main()
