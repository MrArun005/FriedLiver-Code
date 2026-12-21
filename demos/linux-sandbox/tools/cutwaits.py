#!/usr/bin/env python3
"""Cuts the waits out of a screen recording: keeps the stretches where the screen changes (outside a region to
ignore) or someone speaks, joins them, and burns the spoken lines in as captions.
Usage: cutwaits.py <in> <out> [--ignore-top FRACTION] [--pad-before S] [--pad-after S] [--gap S]"""
import argparse, json, re, subprocess, sys, os, tempfile

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--ignore-top', type=float, default=0.06, help='top share of the frame not to watch (the orb)')
ap.add_argument('--pad-before', type=float, default=0.25)
ap.add_argument('--pad-after', type=float, default=0.4)
ap.add_argument('--gap', type=float, default=0.45, help='join kept stretches closer than this')
ap.add_argument('--min-run', type=int, default=2, help='changed frames in a row that count as activity')
ap.add_argument('--speech', default='', help='start-end,start-end seconds that must stay (speech)')
ap.add_argument('--captions', default='', help='JSON list of [start, end, text] in source seconds')
ap.add_argument('--crf', default='20')
ap.add_argument('--drop', default='', help='start-end,start-end seconds to leave out (an editor window that popped up)')
a = ap.parse_args()

def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)

dur = float(run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', a.src]).stdout)
# 1. Frames whose watched area changed.
crop = f"crop=iw:ih*(1-{a.ignore_top}):0:ih*{a.ignore_top},scale=960:-2"
log = run(['ffmpeg', '-hide_banner', '-i', a.src, '-an', '-vf', f'{crop},mpdecimate,showinfo', '-f', 'null', '-']).stderr
times = [float(m) for m in re.findall(r'pts_time:([\d.]+)', log)]
fps = 15.0
step = 1 / fps * 1.6
runs, cur = [], []
for t in times:
    if cur and t - cur[-1] <= step:
        cur.append(t)
    else:
        if len(cur) >= a.min_run: runs.append((cur[0], cur[-1]))
        cur = [t]
if len(cur) >= a.min_run: runs.append((cur[0], cur[-1]))
keep = [(max(0, s - a.pad_before), min(dur, e + a.pad_after)) for s, e in runs]
for part in filter(None, a.speech.split(',')):
    s, e = map(float, part.split('-')); keep.append((s, e))
keep.sort()
merged = []
for s, e in keep:
    if merged and s - merged[-1][1] <= a.gap:
        merged[-1] = (merged[-1][0], max(merged[-1][1], e))
    else:
        merged.append((s, e))
for part in filter(None, a.drop.split(',')):
    ds, de = map(float, part.split('-'))
    cut = []
    for s, e in merged:
        if e <= ds or s >= de: cut.append((s, e)); continue
        if s < ds: cut.append((s, ds))
        if e > de: cut.append((de, e))
    merged = cut
total = sum(e - s for s, e in merged)
print(f'source {dur:.1f}s -> {total:.1f}s in {len(merged)} pieces', file=sys.stderr)
for s, e in merged: print(f'  {s:6.2f} - {e:6.2f}', file=sys.stderr)

# 2. Captions, moved onto the cut timeline.
def cut_time(t):
    acc = 0.0
    for s, e in merged:
        if t < s: return acc
        if t <= e: return acc + (t - s)
        acc += e - s
    return acc
ass = ''
caps = json.loads(a.captions) if a.captions else []
if caps:
    def ts(x):
        h, r = divmod(x, 3600); m, s = divmod(r, 60); return f'{int(h)}:{int(m):02d}:{s:05.2f}'
    ass = tempfile.mktemp(suffix='.ass')
    with open(ass, 'w') as f:
        f.write('[Script Info]\nScriptType: v4.00+\nPlayResX: 3840\nPlayResY: 2160\n\n[V4+ Styles]\n'
                'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\n'
                'Style: Cap,Inter,76,&H00FFFFFF,&H00000000,&H99101010,1,3,26,0,2,300,300,150\n\n'
                '[Events]\nFormat: Layer, Start, End, Style, Text\n')
        for s, e, text in caps:
            f.write(f'Dialogue: 0,{ts(cut_time(s))},{ts(cut_time(e))},Cap,{text}\n')

# 3. Cut and join, picture and sound together.
sel = '+'.join(f'between(t,{s:.3f},{e:.3f})' for s, e in merged)
vf = f"select='{sel}',setpts=N/FRAME_RATE/TB" + (f",ass={ass}" if ass else '')
spoken = [tuple(map(float, p.split('-'))) for p in filter(None, a.speech.split(','))]
gate = '+'.join(f'between(t,{s:.3f},{e:.3f})' for s, e in spoken)
af = (f"volume=enable='not({gate})':volume=0," if gate else '') + f"aselect='{sel}',asetpts=N/SR/TB"
cmd = ['ffmpeg', '-loglevel', 'error', '-y', '-i', a.src, '-vf', vf, '-af', af, '-c:v', 'libx264', '-preset', 'slow',
       '-crf', a.crf, '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', a.out]
r = run(cmd)
if r.returncode: print(r.stderr, file=sys.stderr); sys.exit(1)
print(a.out)
