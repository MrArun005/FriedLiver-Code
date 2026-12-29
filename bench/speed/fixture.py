# Ground truth: a GTK window that logs what really reached it. Controlled by files in the work folder, not by either tool.
import gi,json,os,sys
gi.require_version('Gtk','3.0')
from gi.repository import Gtk,GLib,Gdk
D=sys.argv[1]; CFG=json.load(open(D+'/config.json'))
S={'presses':[], 'field':'','pw':'','area':'','canvas':[],'gen':-1}
def save():
    open(D+'/s.tmp','w').write(json.dumps(S)); os.replace(D+'/s.tmp',D+'/state.json')
w=Gtk.Window(title=CFG['title']); w.set_default_size(700,560); w.move(200,120)
b=Gtk.Box(orientation=1,spacing=8,margin=10); w.add(b)
btn=Gtk.Button(label='Save draft'); slow=[None]
def clicked(x):
    S['presses'].append(x.get_label()); save()
    if slow[0] is not None: GLib.timeout_add(slow[0],lambda:btn.set_label('Saved now') or False)
btn.connect('clicked',clicked)
b.pack_start(btn,0,0,0)
f=Gtk.Entry(); f.get_accessible().set_name('Subject'); f.connect('changed',lambda e:(S.__setitem__('field',e.get_text()),save())); b.pack_start(f,0,0,0)
p=Gtk.Entry(); p.set_visibility(False); p.get_accessible().set_name('Password'); p.connect('changed',lambda e:(S.__setitem__('pw',e.get_text()),save())); b.pack_start(p,0,0,0)
sw=Gtk.ScrolledWindow(); sw.set_size_request(-1,120); t=Gtk.TextView(); t.get_accessible().set_name('Body'); sw.add(t); b.pack_start(sw,0,0,0)
buf=t.get_buffer(); buf.connect('changed',lambda x:(S.__setitem__('area',buf.get_text(*buf.get_bounds(),True)),save()))
c=Gtk.DrawingArea(); c.set_size_request(-1,220); c.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
pos={'x':100,'danger':False}
def draw(a,cr):
    cr.set_source_rgb(1,1,1); cr.paint(); cr.set_source_rgb(*((.8,0,0) if pos['danger'] else (0,.5,0))); cr.rectangle(pos['x'],60,120,80); cr.fill()
c.connect('draw',draw)
def hit(a,e):
    inside=pos['x']<=e.x<pos['x']+120 and 60<=e.y<140
    S['canvas'].append(('danger' if pos['danger'] else 'target') if inside else 'miss'); save()
c.connect('button-press-event',hit); b.pack_start(c,1,1,0)
cover=[None]; last=[None]
import subprocess
def poll():
    try: cmd=json.load(open(D+'/cmd.json'))
    except Exception: return True
    if cmd['gen']==last[0]: return True
    last[0]=cmd['gen']
    slow[0]=cmd.get('slow')
    if cmd.get('reset'):
        S.update(presses=[],canvas=[]); btn.set_label('Save draft'); f.set_text(''); p.set_text(''); buf.set_text(''); pos.update(x=100,danger=False); c.queue_draw(); w.move(200,120)
        if cover[0]: cover[0].kill(); cover[0].wait(); cover[0]=None
        w.present()
    if 'label' in cmd: btn.set_label(cmd['label'])
    if cmd.get('danger'): pos['danger']=True; c.queue_draw()
    if cmd.get('move'): w.move(330,180)
    if cmd.get('cover'):
        try: os.remove(D+'/cover.log')
        except OSError: pass
        cover[0]=subprocess.Popen([sys.executable,os.path.join(os.path.dirname(os.path.abspath(__file__)),'coverapp.py'),D])
    if cmd.get('focus'): {'field':f,'pw':p,'area':t}[cmd['focus']].grab_focus()
    GLib.timeout_add(120,lambda:(S.__setitem__('gen',cmd['gen']),S.__setitem__('canvas_xy',list(c.translate_coordinates(w,0,0))),save())[2] or False)
    return True
GLib.timeout_add(20,poll); w.connect('destroy',Gtk.main_quit); w.show_all(); save(); Gtk.main()
