// A small shop with a real "Place order" button in an app of its own, for the check that a payment waits for a hold: it
// writes the file it is given once that button is pressed. GTK on Linux, .NET's own compiler and forms on Windows.
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const GTK = `
import sys, gi
gi.require_version('Gtk', '3.0')
from gi.repository import GLib, Gtk
GLib.set_prgname('mayashop')
w = Gtk.Window(title='Coffee shop')
w.set_default_size(360, 160)
b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, margin=24)
b.add(Gtk.Label(label='House blend, 250 g'))
b.add(Gtk.Label(label='Total \\u20b9499'))
p = Gtk.Button(label='Place order')
def paid(*_):
    open(sys.argv[1], 'w').write('paid')
    p.set_label('Ordered')
p.connect('clicked', paid)
b.add(p)
w.add(b)
w.connect('destroy', Gtk.main_quit)
w.show_all()
w.move(60, 560)
Gtk.main()
`;
const FORMS = `
using System; using System.Drawing; using System.IO; using System.Windows.Forms;
class Shop { [STAThread] static void Main(string[] a) {
  var f = new Form { Text = "Coffee shop", ClientSize = new Size(360, 160), StartPosition = FormStartPosition.Manual, Location = new Point(60, 480) };
  f.Controls.Add(new Label { Text = "House blend, 250 g", Location = new Point(24, 20), AutoSize = true });
  f.Controls.Add(new Label { Text = "Total \\u20b9499", Location = new Point(24, 50), AutoSize = true });
  var b = new Button { Text = "Place order", Location = new Point(24, 90), Size = new Size(312, 36) };
  b.Click += (s, e) => { File.WriteAllText(a[0], "paid"); b.Text = "Ordered"; };
  f.Controls.Add(b);
  Application.Run(f);
} }
`;

/** Opens it; the program to end, later. */
module.exports = function shop(dir, paid) {
  if (process.platform === 'linux') {
    const file = path.join(dir, 'mayashop');
    fs.writeFileSync(file, GTK);
    const python = fs.readdirSync('/usr/bin').filter((f) => /^python3(\.\d+)?$/.test(f)).map((f) => `/usr/bin/${f}`).find((p) => { try { execFileSync(p, ['-I', '-c', 'import gi; gi.require_version("Gtk", "3.0")'], { stdio: 'ignore' }); return true; } catch { return false; } });
    return spawn(python, ['-I', file, paid], { stdio: 'ignore' });
  }
  const source = path.join(dir, 'shop.cs'), exe = path.join(dir, 'mayashop.exe');
  fs.writeFileSync(source, FORMS);
  execFileSync(path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', '/target:winexe', `/out:${exe}`, source]);
  return spawn(exe, [paid], { stdio: 'ignore' });
};
