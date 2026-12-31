# A form on paper for test/only-maya/saved-jobs: two fields, "Add", then "Keep" that comes after it, or a button that pays
# (nothing: it writes a line). What it is like this time is read from the file it is given first; each press adds one line at
# once to the file it is given second. Nothing goes anywhere.
import sys, time
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk

kind = open(sys.argv[1]).read().strip()


def log(words):
    with open(sys.argv[2], "a") as f:
        f.write("%d %s\n" % (time.time() * 1000, words))


w = Gtk.Window(title="Paper Form")
w.set_default_size(420, 320)
w.connect("destroy", Gtk.main_quit)
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, margin=16)
fields = {}
form = Gtk.Grid(row_spacing=8, column_spacing=8)
for row, name in enumerate(["Name", "Amount"]):
    entry = Gtk.Entry(hexpand=True)
    entry.get_accessible().set_name(name)
    form.attach(Gtk.Label(label=name, xalign=0), 0, row, 1, 1)
    form.attach(entry, 1, row, 1, 1)
    fields[name] = entry
if kind == "filled":
    fields["Name"].set_text("Someone else")
    fields["Amount"].set_text("999")
status = Gtk.Label(label="Nothing added yet.", xalign=0)
keep = Gtk.Button(label="Keep")
keep.connect("clicked", lambda _: (log("kept"), status.set_text("Kept.")))


def add(_):
    log("pressed Add")
    if kind == "dead":
        return
    what = "%s, %s" % (fields["Name"].get_text(), fields["Amount"].get_text())
    log("added %s" % what)
    status.set_text("Added %s." % what)
    GLib.timeout_add(6000 if kind == "slow" else 50, lambda: (box.pack_start(keep, False, False, 0), keep.show(), False)[-1])


def pay(_):
    log("PAID")
    status.set_text("Paid.")


def button(label, does):
    b = Gtk.Button(label=label)
    b.connect("clicked", does)
    return b


act = button("Pay £20.00", pay) if kind == "pay" else button("Add", add)
if kind == "moved":
    # The same controls elsewhere in the window: its places are all others.
    top = Gtk.Box(spacing=8)
    top.pack_start(button("Help", lambda _: log("pressed Help")), False, False, 0)
    top.pack_start(act, False, False, 0)
    box.pack_start(top, False, False, 0)
    box.pack_start(Gtk.Label(label="A new look this week."), False, False, 0)
    inner = Gtk.Frame(label="Entry")
    inner.add(form)
    box.pack_start(inner, False, False, 0)
else:
    box.pack_start(form, False, False, 0)
    if kind == "front":
        box.pack_start(button("Add", lambda _: log("pressed the OTHER Add")), False, False, 0)
    if kind != "gone":
        box.pack_start(act, False, False, 0)
    if kind == "two":
        box.pack_start(button("Add", lambda _: log("pressed the OTHER Add")), False, False, 0)
box.pack_start(status, False, False, 0)
w.add(box)
w.show_all()
Gtk.main()
