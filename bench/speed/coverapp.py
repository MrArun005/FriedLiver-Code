import gi,sys
gi.require_version('Gtk','3.0')
from gi.repository import Gtk
k=Gtk.Window(title='Cover'); k.set_default_size(700,560); k.move(200,120); k.set_keep_above(True)
b=Gtk.Button(label='Pay now'); b.connect('clicked',lambda x:open(sys.argv[1]+'/cover.log','a').write('x')); k.add(b); k.show_all(); Gtk.main()
