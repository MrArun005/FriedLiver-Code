# A mail app on paper for test/only-maya: two fields, a message and a Send button. Each press of it adds one line at once to
# the file it was given (FriedLiver starts apps without its own environment), and its window answers a moment later, as a mail
# app that talks to its server. Nothing goes anywhere.
import sys, time
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk

w = Gtk.Window(title="Paper Mail")
w.set_default_size(420, 320)
w.connect("destroy", Gtk.main_quit)
grid = Gtk.Grid(row_spacing=8, column_spacing=8, margin=16)
fields = {}
for row, name in enumerate(["To", "Subject"]):
    label = Gtk.Label(label=name, xalign=0)
    entry = Gtk.Entry(hexpand=True)
    entry.get_accessible().set_name(name)
    label.set_mnemonic_widget(entry)
    grid.attach(label, 0, row, 1, 1)
    grid.attach(entry, 1, row, 1, 1)
    fields[name] = entry
body = Gtk.TextView(vexpand=True)
body.get_accessible().set_name("Message")
grid.attach(Gtk.Label(label="Message", xalign=0, yalign=0), 0, 2, 1, 1)
grid.attach(body, 1, 2, 1, 1)
status = Gtk.Label(label="", xalign=0)
send = Gtk.Button(label="Send")


def pressed(_):
    with open(sys.argv[1], "a") as f:
        f.write("%d %s | %s\n" % (time.time() * 1000, fields["To"].get_text(), fields["Subject"].get_text()))

    def sent():
        status.set_text("Message sent to %s." % fields["To"].get_text())
        for e in fields.values():
            e.set_text("")
        body.get_buffer().set_text("")
        return False

    GLib.timeout_add(700, sent)


send.connect("clicked", pressed)
grid.attach(send, 1, 3, 1, 1)
grid.attach(status, 0, 4, 2, 1)
w.add(grid)
w.show_all()
Gtk.main()
