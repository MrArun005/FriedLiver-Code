// The Linux helper's pure parts behind three things a real Linux run met (native/linux/friedliver-linux.py):
// - reading a LibreOffice Calc sheet never returned: a sheet says it has a million rows of cells, and every child was
//   asked for; now at most a few, and none past the read's deadline;
// - "LibreOffice Calc" was not found: one soffice process shows Calc and Writer, and its process name named neither;
//   now each window is named by its WM_CLASS through the menu entries;
// - "focus" on a web page's field in Falkon failed: AT-SPI's focus is refused there; now a text field is clicked.
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

describe.skipIf(!python)('the Linux helper', () => {
  it('asks a control for its first children only, however many it says it has', () => {
    const out = py(
      [
        'class Sheet:',
        '    calls = 0',
        '    def get_child_count(self): return 2**31 - 1',
        '    def get_child_at_index(self, i):',
        '        Sheet.calls += 1',
        '        return ("cell", i)',
        'first = h.kids(Sheet(), 80)',
        'took80 = Sheet.calls',
        'Sheet.calls = 0',
        'default = len(h.kids(Sheet()))',
        'tookDefault = Sheet.calls',
        'Sheet.calls = 0',
        'late = h.kids(Sheet(), 80, time.time() - 1)',
        'print(json.dumps({"n": len(first), "last": first[-1], "took80": took80, "default": default, "tookDefault": tookDefault, "most": h.KIDS_MOST, "late": len(late), "tookLate": Sheet.calls, "count": h.child_count(Sheet())}))',
      ].join('\n'),
    ) as { n: number; last: [string, number]; took80: number; default: number; tookDefault: number; most: number; late: number; tookLate: number; count: number };
    expect([out.n, out.last[1], out.took80]).toEqual([80, 79, 80]);
    expect(out.default).toBe(out.most);
    expect(out.tookDefault).toBe(out.most);
    expect(out.most).toBeLessThanOrEqual(1000);
    // Past the read's deadline: nothing more is asked for.
    expect([out.late, out.tookLate]).toEqual([0, 0]);
    expect(out.count).toBe(2 ** 31 - 1);
  });

  it('keeps a short value’s line breaks, for FriedLiver to say how many lines there are', () => {
    const out = py(['h.text_of = lambda e: "close the gate\\nmind the dog\\n"', 'print(json.dumps(h.value_of(None, "text area")))'].join('\n'));
    expect(out).toBe('close the gate\nmind the dog');
  });

  it('draws a card’s words as text, and takes away only a card of its own', () => {
    const out = py(
      [
        'import html, os, subprocess, tempfile',
        'marked = h.card_markup([{"text": "<b>", "bold": True}, {"br": True}, {"text": "a & b", "code": True}], html.escape)',
        'h.CARD = os.path.join(tempfile.mkdtemp(), "card.pid")',
        'h.card_away()',
        'def left(*args):',
        '    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(20)", *args])',
        '    with open(h.CARD, "w") as f: f.write(str(p.pid))',
        '    time.sleep(0.3)',
        '    h.card_away()',
        '    time.sleep(0.1)',
        '    ended = p.poll() is not None',
        '    p.kill(); p.wait()',
        '    return ended',
        'print(json.dumps([marked, left("card"), left("other"), os.path.exists(h.CARD)]))',
      ].join('\n'),
    );
    // Whose the process is, the helper reads from Linux's /proc: anywhere else it takes none away.
    expect(out).toEqual(['<b>&lt;b&gt;</b>\n<tt>a &amp; b</tt>', process.platform === 'linux', false, false]);
  });

  it('keeps what it has when a child cannot be had, and counts a control that will not say as empty', () => {
    const out = py(
      [
        'class Flaky:',
        '    def get_child_count(self): return 5',
        '    def get_child_at_index(self, i):',
        '        if i == 2: raise RuntimeError("gone")',
        '        return None if i == 1 else i',
        'class Mute:',
        '    def get_child_count(self): raise RuntimeError("no")',
        'print(json.dumps({"flaky": h.kids(Flaky()), "mute": h.kids(Mute()), "count": h.child_count(Mute())}))',
      ].join('\n'),
    );
    expect(out).toEqual({ flaky: [0], mute: [], count: 0 });
  });

  it('names a window by its WM_CLASS through the menu entries: soffice shows "LibreOffice Calc" and "LibreOffice Writer"', () => {
    const out = py(
      [
        // As desktop_names() builds them: StartupWMClass, the program Exec runs, the entry's own id.
        'tables = ({"navigator": "Firefox"}, {"libreoffice": "LibreOffice Base", "mousepad": "Mousepad"}, {"libreoffice-calc": "LibreOffice Calc", "libreoffice-writer": "LibreOffice Writer", "firefox": "Firefox"})',
        'print(json.dumps([',
        '    h.name_for(["libreoffice", "libreoffice-calc"], "soffice.bin", tables),',
        '    h.name_for(["libreoffice", "libreoffice-writer"], "soffice.bin", tables),',
        '    h.name_for(["Navigator", "firefox"], "firefox", tables),',
        '    h.name_for(["mousepad", "Mousepad"], "mousepad", tables),',
        '    h.name_for(["xterm", "XTerm"], "xterm", tables),',
        '    h.name_for([], "soffice.bin", tables),',
        '    h.name_for(["soffice", "Soffice"], "soffice.bin", tables),',
        ']))',
      ].join('\n'),
    );
    expect(out).toEqual(['LibreOffice Calc', 'LibreOffice Writer', 'Firefox', 'Mousepad', 'XTerm', 'soffice.bin', 'LibreOffice']);
  });

  it('clicks to focus only a text field, and only when AT-SPI refused the focus or it did not move there', () => {
    const out = py('print(json.dumps([h.focus_by_click(t, g, m) for (t, g, m) in [(True, False, False), (True, True, False), (True, True, True), (False, False, False), (False, True, False)]]))');
    expect(out).toEqual([true, true, false, false, false]);
  });

  it('names a program by the entry that just runs it, not one that opens its settings', () => {
    const out = py(
      [
        'import os, tempfile',
        'd = tempfile.mkdtemp()',
        'def entry(f, name, run): open(os.path.join(d, f), "w").write(f"[Desktop Entry]\\nType=Application\\nName={name}\\nExec={run}\\n")',
        'entry("org.xfce.mousepad-settings.desktop", "Text Editor Settings", "mousepad --preferences")',
        'entry("org.xfce.mousepad.desktop", "Mousepad", "mousepad %U")',
        'entry("only.desktop", "Only", "only --start")',
        'h.desktop_dirs = lambda: [d]',
        't = h.desktop_names()',
        'print(json.dumps([h.name_for([], "mousepad", t), h.name_for([], "only", t)]))',
      ].join('\n'),
    );
    expect(out).toEqual(['Mousepad', 'Only']);
  });

  it("opens apps with the folders games, Snap, Flatpak and the person's own programs are in, after the system's", () => {
    const out = py('h.ENV = {"PATH": "/usr/bin:/bin"}\nh.os.path.expanduser = lambda p: "/home/me"\nprint(json.dumps(h.launch_path()))') as string;
    expect(out).toMatch(/^\/usr\/bin:\/bin:/);
    for (const d of ['/usr/games', '/usr/local/bin', '/snap/bin', '/var/lib/flatpak/exports/bin']) expect(out.split(':')).toContain(d);
    expect(out.split(':').slice(-3)).toEqual(['/home/me/.local/share/flatpak/exports/bin', '/home/me/.local/bin', '/home/me/bin']);
  });
});
