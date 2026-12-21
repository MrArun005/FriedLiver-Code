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
# X11 only. Under Wayland, xdotool cannot reach native Wayland windows: every command answers "wayland".
#
# Never: a password field (read, described, filled or pointed at), a point where another app's window is on top, or
# keys and typing into an app that did not come to the front. It decides nothing: FriedLiver asks the person first.

import glob
import json
import os
import re
import subprocess
import sys
import time
import warnings

warnings.filterwarnings('ignore')

MODE = 'screen' if 'screen' in os.path.basename(sys.argv[0]) else 'ui'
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


def finish(obj):
    sys.stdout.write(json.dumps(obj) + '\n')
    sys.stdout.flush()
    os._exit(0)


def usage():
    sys.stderr.write(f'usage: {os.path.basename(sys.argv[0])} <command> …\n')
    os._exit(2)


def fail(error, **more):
    finish({'trusted': True, 'error': error, **more})


if not ENV.get('DISPLAY'):
    fail('wayland' if ENV.get('WAYLAND_DISPLAY') else 'nodisplay')

# ---- Limits (one place) ----

TIMEOUT_S = float(ENV.get('FL_LINUX_TIMEOUT_S', '10'))
SETTLE_S = 0.15
TYPE_DELAY_MS = int(ENV.get('FL_LINUX_TYPE_DELAY_MS', '8'))
DRAG_STEPS = 16
PER_PARENT = 80
READ_DEADLINE_S = 12
MAX_STROKE = 2000
SCROLL_MAX = 50


def x(*args, data=None, timeout=TIMEOUT_S):
    try:
        return subprocess.run(list(args), input=data, capture_output=True, text=True, timeout=timeout)
    except (FileNotFoundError, subprocess.TimeoutExpired) as e:
        return subprocess.CompletedProcess(list(args), 127, '', str(e))


# ---- Windows (X11) ----


def stacking():
    """Client windows, the top one first."""
    r = x('xprop', '-root', '_NET_CLIENT_LIST_STACKING')
    return [int(i, 16) for i in reversed(re.findall(r'0x[0-9a-fA-F]+', r.stdout))]


def prop(w, name):
    return x('xprop', '-id', str(w), name).stdout


def window_pid(w):
    m = re.search(r'=\s*(\d+)', prop(w, '_NET_WM_PID'))
    return int(m.group(1)) if m else None


def window_title(w):
    r = x('xdotool', 'getwindowname', str(w))
    return r.stdout.rstrip('\n') if r.returncode == 0 else ''


def window_class(w):
    names = re.findall(r'"([^"]*)"', prop(w, 'WM_CLASS'))
    return names[-1] if names else ''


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
    """Each shown app entry's Name, by its StartupWMClass and by the program its Exec runs (past `env` and its
    VAR=value words), lower case. The first folder wins, as the desktop's own menus do."""
    global _DESKTOP
    if _DESKTOP is not None:
        return _DESKTOP
    by_class, by_program = {}, {}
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
                by_program.setdefault(os.path.basename(words[0]).lower(), keys['Name'])
    _DESKTOP = (by_class, by_program)
    return _DESKTOP


def app_name(pid, w=None):
    """The app's name as its menu entry gives it (the name system_open takes), else its window class or process."""
    cls = window_class(w) if w else ''
    proc = process_name(pid)
    by_class, by_program = desktop_names()
    return by_class.get(cls.lower()) or by_program.get(proc.lower()) or cls or proc or f'process {pid}'


def front_window(pid):
    """The app's window to work in: FL_UI_WINDOW when given (and still there), else its top shown window."""
    pin = ENV.get('FL_UI_WINDOW')
    if pin and pin.isdigit():
        w = int(pin)
        if w in stacking() and window_pid(w) == pid and geometry(w):
            return w
        known = {int(k) for k in ENV.get('FL_UI_KNOWN', '').split(',') if k.isdigit()}
        newer = [c for c in stacking() if window_pid(c) == pid and c not in known and geometry(c)]
        if known and newer:
            return newer[0]
        fail('window-gone', wanted=pin)
    for w in stacking():
        if window_pid(w) == pid and geometry(w):
            return w
    return None


def active_window():
    r = x('xdotool', 'getactivewindow')
    return int(r.stdout.strip()) if r.returncode == 0 and r.stdout.strip().isdigit() else None


def focused_pid():
    w = active_window()
    return window_pid(w) if w else None


GLIDE_MS = int(ENV.get('FL_UI_GLIDE_MS', '260'))  # how long the pointer takes to travel to a control before a click
GLIDE_STEPS = max(1, int(ENV.get('FL_UI_GLIDE_STEPS', '18')))


def glide(tx, ty):
    """Moves the pointer to (tx, ty) over GLIDE_MS, eased, so a person watching sees where the click goes."""
    if GLIDE_MS <= 0:
        return False
    at = dict(re.findall(r'(\w+):(\d+)', x('xdotool', 'getmouselocation').stdout))
    if not (at.get('x', '').isdigit() and at.get('y', '').isdigit()):
        return False
    sx, sy = int(at['x']), int(at['y'])
    pause = f'{GLIDE_MS / 1000 / GLIDE_STEPS:.3f}'
    chain = []
    for i in range(1, GLIDE_STEPS + 1):
        e = 1 - (1 - i / GLIDE_STEPS) ** 3
        chain += ['mousemove', str(round(sx + (tx - sx) * e)), str(round(sy + (ty - sy) * e)), 'sleep', pause]
    return x('xdotool', *chain, timeout=4).returncode == 0  # one process: one per step would be slow and jerky


def scale_of(e, w):
    """Screen pixels per point the app reports. An app scaled on its own (Qt's QT_SCALE_FACTOR, as on a 4K screen)
    gives its controls' places in its own unscaled points, so they are multiplied by how much bigger its window is on
    screen than it says. 1 when the app reports screen pixels."""
    top, n = None, e
    for _ in range(80):
        p = n.get_parent()
        if p is None:
            break
        if p.get_role() == Atspi.Role.APPLICATION:
            top = n
            break
        n = p
    area = geometry(w)
    if top is None or not area:
        return 1
    box = top.get_component_iface().get_extents(Atspi.CoordType.SCREEN) if top.get_component_iface() else None
    if not box or box.width <= 0:
        return 1
    k = area['width'] / box.width
    return 1 if abs(k - 1) < 0.15 else round(k * 4) / 4


def click_centre(e, w):
    """A real left click on the middle of a control in window w, only when that point is on the control and w is on
    top there. In the background (FL_UI_BACKGROUND) the person's window and pointer are put back afterwards."""
    c = e.get_component_iface()
    if not c:
        return False
    back = ENV.get('FL_UI_BACKGROUND')
    before = active_window()
    spot = re.findall(r'(\w+):(\d+)', x('xdotool', 'getmouselocation').stdout) if back else []
    if before != w:
        x('xdotool', 'windowactivate', '--sync', str(w), timeout=4)
        time.sleep(SETTLE_S)
        if active_window() != w:
            return False
    k = scale_of(e, w)
    doc, n = None, e
    for _ in range(80):
        if n is None:
            break
        if n.get_role() in (Atspi.Role.DOCUMENT_WEB, Atspi.Role.DOCUMENT_FRAME) and n.get_component_iface():
            doc = n
            break
        n = n.get_parent()

    def centre():
        box = c.get_extents(Atspi.CoordType.SCREEN)
        area = geometry(w)
        if not area or box.width <= 0 or box.height <= 0:
            return None
        lx, ly = box.x + box.width // 2, box.y + box.height // 2
        if k == 1:
            cx, cy = lx, ly
        elif doc is not None:
            # Inside a web page (Qt WebEngine) the page's own origin is in the app's points and the rest is in pixels.
            d = doc.get_component_iface().get_extents(Atspi.CoordType.SCREEN)
            cx, cy = round(d.x * k + (lx - d.x)), round(d.y * k + (ly - d.y))
        else:
            cx, cy = round(lx * k), round(ly * k)
        inside = area['x'] <= cx < area['x'] + area['width'] and area['y'] <= cy < area['y'] + area['height']
        return ((cx, cy), (lx, ly)) if inside else None

    try:
        at = centre()
        if at is None:
            # Off the shown part of the page: focusing the control scrolls it into view (web pages do).
            act = e.get_action_iface()
            if act and act.get_n_actions():
                act.do_action(0)
            else:
                c.grab_focus()
            time.sleep(SETTLE_S)
            at = centre()
        if at is None or not c.contains(*at[1], Atspi.CoordType.SCREEN) or owner_at(*at[0])[1] != w:
            return False
        cx, cy = at[0]
        if glide(cx, cy):
            x('xdotool', 'click', '1', timeout=4)  # already there: --sync would wait for a move that never comes
        else:
            x('xdotool', 'mousemove', '--sync', str(cx), str(cy), 'click', '1', timeout=4)
        time.sleep(SETTLE_S)
        return True
    finally:
        if back:
            if before and before != w:
                x('xdotool', 'windowactivate', str(before), timeout=4)
            where = dict(spot)
            if where.get('x', '').isdigit() and where.get('y', '').isdigit():
                x('xdotool', 'mousemove', where['x'], where['y'], timeout=4)


def bring_to_front(pid, w):
    if focused_pid() == pid:
        return True
    x('xdotool', 'windowactivate', '--sync', str(w), timeout=4)
    time.sleep(SETTLE_S)
    return focused_pid() == pid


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


def has(e, name, st=None):
    st = st or states(e)
    return bool(st and st.contains(S(name)))


def role_name(e):
    try:
        return e.get_role_name() or ''
    except Exception:  # noqa: BLE001
        return ''


def is_secure(e):
    return role_name(e) == 'password text'


def text_of(e):
    try:
        if e.get_text_iface():
            return Atspi.Text.get_text(e, 0, Atspi.Text.get_character_count(e))
    except Exception:  # noqa: BLE001
        pass
    return None


def role_word(e):
    r = role_name(e)
    if r == 'text':
        st = states(e)
        if has(e, 'EDITABLE', st):
            return 'text field' if has(e, 'SINGLE_LINE', st) else 'text area'
        return 'text'
    return ROLE_WORDS.get(r, r or 'control')


def clean(s, limit):
    s = re.sub(r'\s+', ' ', s or '').strip()
    return s[: limit - 1] + '…' if len(s) > limit else s


# A value is cut at VALUE_SHORT and put on one line, unless FriedLiver asks for one control's whole text
# (FL_UI_VALUE_MAX, set when it reads inside a control): then up to that much, its line breaks kept.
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
    try:
        n = clean(e.get_name(), 160)
        if n:
            return n
        d = clean(e.get_description(), 160)
        if d:
            return d
        for rel in e.get_relation_set() or []:
            if rel.get_relation_type() == Atspi.RelationType.LABELLED_BY and rel.get_n_targets():
                n = clean(rel.get_target(0).get_name(), 160)
                if n:
                    return n
        if role in ('text', 'heading', 'link'):
            return clean(text_of(e), 160)
        attrs = e.get_attributes() or {}
        return clean(attrs.get('placeholder-text', ''), 160)
    except Exception:  # noqa: BLE001
        return ''


def value_of(e, role):
    if role in NO_VALUE:
        return None
    if role in ('checkbox', 'switch', 'radio button'):
        return 'on' if has(e, 'CHECKED') or has(e, 'PRESSED') else 'off'
    t = text_of(e)
    if t:
        most = value_max()
        return lines(t, most) if most > VALUE_SHORT else clean(t, VALUE_SHORT)
    try:
        v = e.get_value_iface()
        if v:
            return str(v.get_current_value())
    except Exception:  # noqa: BLE001
        pass
    return None


def kids(e):
    try:
        return [c for c in (e.get_child_at_index(i) for i in range(e.get_child_count())) if c is not None]
    except Exception:  # noqa: BLE001
        return []


def extents(e):
    try:
        c = e.get_component_iface()
        if c:
            r = c.get_extents(Atspi.CoordType.SCREEN)
            if r.width > 0 and r.height > 0:
                return r.x, r.y, r.width, r.height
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


def roots(app, title):
    """[front window, its menu bar] as AT-SPI objects: the active window, else the one titled as the X window, else the first."""
    frames = [c for c in kids(app) if role_name(c) in ('frame', 'window', 'dialog', 'alert', 'file chooser')]
    front = next((f for f in frames if has(f, 'ACTIVE')), None) or next((f for f in frames if title and clean(f.get_name(), 400) == clean(title, 400)), None) or (frames[0] if frames else None)
    bar = None
    if front:
        queue, seen = [(front, 0)], 0
        while queue and not bar and seen < 400:
            node, depth = queue.pop(0)
            seen += 1
            if role_name(node) == 'menu bar':
                bar = node
            elif depth < 6:
                queue.extend((k, depth + 1) for k in kids(node))
    return [front, bar]


def resolve(root_list, ident):
    parts = ident.split('.')
    if not parts or not all(p.isdigit() for p in parts) or int(parts[0]) > 1:
        return None
    node = root_list[int(parts[0])]
    for p in parts[1:]:
        if node is None:
            return None
        ks = kids(node)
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


def focused_in(front, limit=4000):
    """The control that has the keyboard. A web view (Qt WebEngine, Chromium) is itself focused while the field inside
    its page has the keyboard, and Qt can leave a stale focused mark on a web view while the address bar has the
    keyboard, and a page keeps a stale focused mark on its field after the address bar takes the keyboard. So every
    focused control that shows is collected: one that takes text wins over one that does not, and of those the
    shallowest wins, as the app's own control (the address bar) is above the page's."""
    queue, seen, best = [(front, 0)], 0, None
    while queue and seen < limit:
        n, depth = queue.pop(0)
        seen += 1
        st = states(n)
        if has(n, 'FOCUSED', st):
            rank = (1 if takes_text(n) else 0, -depth if takes_text(n) else depth)
            if best is None or rank > best[0]:
                best = (rank, n)
        if has(n, 'SHOWING', st) or n is front:
            queue.extend((k, depth + 1) for k in kids(n))
    return best[1] if best else None


def takes_text(e):
    return has(e, 'EDITABLE') or role_name(e) in ('entry', 'text', 'terminal', 'search box')


def under(front, sx, sy):
    """The deepest named control at a screen point, as point names it. A control that does not say where it is (a GTK
    tab page) is looked through, to its children."""
    if not front:
        return {'role': '', 'name': '', 'area': True, 'secure': False}

    def inside(r):
        return r[0] <= sx < r[0] + r[2] and r[1] <= sy < r[1] + r[3]

    def deepest(node, depth):
        if depth > 60:
            return None
        for k in reversed(kids(node)):
            if not has(k, 'SHOWING'):
                continue
            r = extents(k)
            if r and r[0] > -1 and r[1] > -1:
                if inside(r):
                    return deepest(k, depth + 1) or [k]
            else:
                found = deepest(k, depth + 1)
                if found:
                    return found
        return None

    chain, node = [], front
    hit = deepest(front, 0)
    # deepest returns the innermost hit; walk up from it to name the nearest named one (or a shown unnamed control).
    node = hit[0] if hit else None
    while node is not None and node != front:
        if is_secure(node):
            return {'secure': True}
        role = role_word(node)
        name = name_of(node, role)
        if name or role in SHOWN_UNNAMED:
            chain.append((role, name))
            break
        try:
            node = node.get_parent()
        except Exception:  # noqa: BLE001
            break
    if not chain:
        return {'role': '', 'name': '', 'area': True, 'secure': False}
    role, name = chain[0]
    return {'role': role, 'name': name, 'area': not name, 'secure': False}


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


def pointer_act(action, start, end, a, b, stroke):
    ok = mouse_to(*start)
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
    time.sleep(0.06)
    return ok


def read_stdin():
    return sys.stdin.read() if not sys.stdin.isatty() else ''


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


# The programs `launch` may start (system_open): an app by its .desktop file, or a file or address with its default app.
LAUNCHERS = {'gio': '/usr/bin/gio', 'xdg-open': '/usr/bin/xdg-open'}
LAUNCH_WAIT_S = float(ENV.get('FL_LINUX_LAUNCH_WAIT_S', '5'))


def launch():
    """Starts an app with gio or xdg-open, cut off from this helper's output: the app (gio's child) must not hold
    FriedLiver's pipe open, or the request waits until the app quits. gio itself ends at once; its failure is said."""
    if len(ARGS) < 3 or ARGS[1] not in LAUNCHERS:
        usage()
    import tempfile  # noqa: PLC0415

    # gio's errors go to a file, not a pipe: the app it starts inherits whatever gio has, and a pipe would stay open.
    with tempfile.TemporaryFile() as err:
        try:
            proc = subprocess.Popen([LAUNCHERS[ARGS[1]], *ARGS[2:]], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                    stderr=err, start_new_session=True, close_fds=True)
        except OSError:
            fail('the app could not be started')
        try:
            code = proc.wait(timeout=LAUNCH_WAIT_S)
        except subprocess.TimeoutExpired:
            finish({'trusted': True, 'ok': True})
        if code != 0:
            err.seek(0)
            fail(clean(err.read().decode('utf8', 'replace'), 200) or 'the app could not be started')
    finish({'trusted': True, 'ok': True})


def ui_main():
    if ARGS[:1] == ['copy']:
        copy_text()
    if ARGS[:1] == ['launch']:
        launch()
    if len(ARGS) < 2:
        usage()
    cmd = ARGS[0]
    if cmd == 'watch':
        watch()
    if not ARGS[1].isdigit():
        usage()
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
        time.sleep(SETTLE_S)
        if active_window() != w:
            fail('background')
        finish({'trusted': True, 'ok': True, 'window': w})
    w = front_window(pid)
    title = window_title(w) if w else ''
    app = atspi_app(pid)
    root_list = roots(app, title) if app else [None, None]
    front = root_list[0]

    def need_tree():
        if not Atspi:
            fail('noaccessibility')
        if not app or not front:
            fail('noaccessibility')

    if cmd == 'read':
        if len(ARGS) not in (6, 7) or not ARGS[4].isdigit() or not ARGS[5].isdigit():
            usage()
        need_tree()
        frm, menus, depth_limit, node_limit = ARGS[2], ARGS[3] == '1', int(ARGS[4]), int(ARGS[5])
        settle = min(5000, int(ARGS[6])) / 1000 if len(ARGS) == 7 and ARGS[6].isdigit() else 0
        deadline = time.time() + READ_DEADLINE_S

        def read_once():
            nodes, cut_any = [], False

            def walk(e, ident, depth):
                nonlocal cut_any
                if len(nodes) >= node_limit or time.time() > deadline:
                    cut_any = True
                    return
                if is_secure(e):
                    return
                st = states(e)
                # A whole-window read lists what is shown; a read from an id (a closed menu) lists all that is inside.
                if frm == '-' and ident not in ('0', '1') and st and not st.contains(S('SHOWING')):
                    return
                role = role_word(e)
                name = name_of(e, role)
                ks = kids(e)
                cut = depth >= depth_limit and bool(ks)
                if name or role in SHOWN_UNNAMED or cut or len(ks) > PER_PARENT:
                    node = {'id': ident, 'role': role, 'name': name}
                    v = value_of(e, role)
                    if v is not None and v != name:
                        node['value'] = v
                    if st and not st.contains(S('ENABLED')):
                        node['disabled'] = True
                    if st and st.contains(S('FOCUSED')):
                        node['focused'] = True
                    if cut or len(ks) > PER_PARENT:
                        node['more'] = True
                    nodes.append(node)
                if cut:
                    return
                # The menu bar is read as "1" (with menus), not again inside the window.
                if ident != '1' and frm == '-' and root_list[1] is not None and e == root_list[1]:
                    nodes.pop()
                    return
                for i, k in enumerate(ks[:PER_PARENT]):
                    walk(k, f'{ident}.{i}', depth + 1)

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

        nodes, truncated = read_once()
        until = time.time() + settle
        while settle and time.time() < until and time.time() < deadline:
            time.sleep(0.12)
            again = read_once()
            if again[0] == nodes:
                break
            nodes, truncated = again
        seen = [str(c) for c in stacking() if window_pid(c) == pid]
        finish({'trusted': True, 'title': clean(front.get_name() or title, 200), 'nodes': nodes, 'truncated': truncated, 'window': str(w or ''), 'windows': seen})

    if cmd == 'describe':
        if len(ARGS) != 3:
            usage()
        need_tree()
        if ARGS[2] == '-':
            e = focused_in(front)
            if e is None:
                finish({'trusted': True, 'role': '', 'name': '', 'secure': False, 'disabled': False, 'dialog': ''})
        else:
            e = resolve(root_list, ARGS[2])
            if e is None:
                fail('gone')
        if is_secure(e):
            finish({'trusted': True, 'secure': True})
        role = role_word(e)
        finish({'trusted': True, 'role': role, 'name': name_of(e, role), 'secure': False, 'disabled': not has(e, 'ENABLED'), 'window': window_identity(front),
                'dialog': dialog_question(e), 'default': dialog_default(e), **framed(e, front)})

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
        if not ENV.get('FL_UI_BACKGROUND') and w:
            bring_to_front(pid, w)
        how, ok = ARGS[3], False
        try:
            if how in ('press', 'select'):
                if how == 'select':
                    parent = e.get_parent()
                    sel = parent.get_selection_iface() if parent else None
                    if sel:
                        ok = sel.select_child(e.get_index_in_parent())
                if not ok:
                    act = e.get_action_iface()
                    names = [(act.get_action_name(i) or '').lower() for i in range(act.get_n_actions())] if act else []
                    index = next((i for i, n in enumerate(names) if n in PRESS_NAMES), None)
                    if index is None and names and not all(n in FOCUS_ONLY for n in names):
                        index = 0
                    if index is not None:
                        ok = act.do_action(index)
                    elif w:
                        ok = click_centre(e, w)
            elif how == 'focus':
                c = e.get_component_iface()
                ok = bool(c and c.grab_focus())
            elif how == 'set':
                value = read_stdin()
                et = e.get_editable_text_iface()
                if et:
                    c = e.get_component_iface()
                    if c and not ENV.get('FL_UI_BACKGROUND'):
                        c.grab_focus()
                    ok = et.set_text_contents(value)
            else:
                usage()
        except Exception as err:  # noqa: BLE001
            fail(f'the app refused ({clean(str(err), 80)})')
        if ok:
            finish({'trusted': True, 'ok': True})
        fail('that control does not take this action')

    if cmd == 'keys':
        if len(ARGS) != 4:
            usage()
        keys = combo(ARGS[2], ARGS[3])
        if not keys:
            fail('not a key FriedLiver sends')
        if not w:
            fail('gone')
        if not bring_to_front(pid, w):
            fail('background')
        r = x('xdotool', 'key', '--clearmodifiers', keys)
        if r.returncode != 0:
            fail('the key could not be made')
        finish({'trusted': True, 'ok': True})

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
        finish({**size_of(g), 'trusted': True, **found})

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
        if not pointer_act(action, start, end, a, b, stroke):
            fail('the mouse event could not be made')
        finish({**size_of(g), 'trusted': True, 'ok': True})

    if cmd == 'focused':
        need_tree()
        e = focused_in(front)
        if e is None:
            finish({'trusted': True, 'none': True})
        if is_secure(e):
            finish({'trusted': True, 'secure': True})
        role = role_word(e)
        finish({'trusted': True, 'role': role, 'name': name_of(e, role), 'secure': False, **framed(e, front)})

    if cmd == 'type':
        value = read_stdin()
        if not value:
            fail('nothing to type')
        if not w:
            fail('gone')
        if not bring_to_front(pid, w):
            fail('background')
        target = focused_in(front) if front else None
        if target is not None and is_secure(target):
            fail('secure')
        # With the app's controls readable, only into something that takes text. An app with no AT-SPI tree (xterm, many
        # games) cannot say what has the keyboard: the text goes to its window, and the answer says it was not checked.
        if front is not None and (target is None or not takes_text(target)):
            fail('notext')
        before = text_of(target) if target is not None else None
        # xdotool types a newline as the Linefeed key, which GTK and most toolkits ignore: type each line, and Return between.
        for i, line in enumerate(value.replace('\r\n', '\n').replace('\r', '\n').split('\n')):
            if i:
                r = x('xdotool', 'key', '--clearmodifiers', 'Return')
                if r.returncode != 0:
                    fail('the key events could not be made')
            if line:
                r = x('xdotool', 'type', '--clearmodifiers', '--delay', str(TYPE_DELAY_MS), '--', line, timeout=max(TIMEOUT_S, len(line) * TYPE_DELAY_MS / 1000 * 3 + 5))
                if r.returncode != 0:
                    fail('the key events could not be made')
        if focused_pid() != pid and not value.endswith(('\n', '\r')):
            fail('its window left the front while typing: the text may not all have arrived')
        if target is not None and before is not None and not value.endswith(('\n', '\r')):
            time.sleep(0.3)
            after = text_of(target) or ''
            want = value.replace('\r', '')
            if want not in after:
                fail('the text did not all arrive')
        finish({'trusted': True, 'ok': True, **({} if front is not None else {'unchecked': True})})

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
    d = next((d for d in displays() if d['index'] == n), None)
    if not d or not (0 <= px < d['pixelWidth'] and 0 <= py < d['pixelHeight']):
        return None
    return int(d['x']) + px, int(d['y']) + py


def screen_main():
    if not ARGS:
        usage()
    cmd = ARGS[0]
    if cmd == 'apps':
        apps, windows = {}, []
        for w in stacking():
            pid = window_pid(w)
            if not pid or not geometry(w):
                continue
            name = app_name(pid, w)
            apps.setdefault(pid, {'name': name, 'pid': pid, 'path': os.path.realpath(f'/proc/{pid}/exe') if os.path.exists(f'/proc/{pid}/exe') else ''})
            windows.append({'id': w, 'app': name, 'pid': pid, 'title': window_title(w)})
        finish({'apps': list(apps.values()), 'windows': windows})
    if cmd == 'displays':
        finish({'displays': displays()})
    if cmd == 'shot':
        if len(ARGS) != 3 or not os.path.isdir(ARGS[1]):
            usage()
        found = displays()
        for d in found:
            file = os.path.join(ARGS[1], f'display-{d["index"]}.png')
            crop = f'{d["pixelWidth"]}x{d["pixelHeight"]}+{int(d["x"])}+{int(d["y"])}'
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


if __name__ == '__main__':
    screen_main() if MODE == 'screen' else ui_main()
