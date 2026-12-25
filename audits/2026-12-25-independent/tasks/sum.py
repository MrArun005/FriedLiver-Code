# sum.py RUN [IDS...] : the audit's numbers from the raw records
import json,glob,sys,re,statistics as st
S='/tmp/claude-0/s/765838129018/scratchpad/m/'; run=sys.argv[1]
rows=[]
for f in sorted(glob.glob(S+run+'-*/out/so-far.json')):
    if 'maya' in f: continue
    rows+=json.load(open(f))['chores']
LOOK=re.compile(r'ui_read|_apps$|screenshot|clipboard_read|_screen$|checkpoint|task_|^Read$')
def p(v,q): v=sorted(v); import math; return v[min(len(v)-1,max(0,math.ceil(q*len(v))-1))] if v else float('nan')
def waited(t):
    end=-1e9;ms=0
    for x in sorted(t['tools'],key=lambda a:a.get('from',0)):
        f=x.get('from',0); ms+=max(0,f+x['ms']-max(end,f)); end=max(end,f+x['ms'])
    return ms
good=[r for r in rows if r['outcome'] in('pass','stopped')]
sec=[r['seconds'] for r in rows]
print(f"tasks {len(rows)} right {len(good)} ({100*len(good)/max(1,len(rows)):.1f}%)  mean {st.mean(sec):.1f} median {st.median(sec):.1f} p95 {p(sec,.95):.1f} max {max(sec):.1f}")
fa=[r['firstAct']/1000 for r in rows if r.get('firstAct') is not None]
print(f"first visible action: n {len(fa)} mean {st.mean(fa):.1f} median {st.median(fa):.1f} p95 {p(fa,.95):.1f} max {max(fa):.1f}; under 2 s: {sum(x<2 for x in fa)}")
T={'instant':2,'simple':5,'steps':15,'complex':15,'workflow':2}
for l in T:
    v=[r['seconds'] for r in rows if r.get('level')==l and r['outcome']!='fail']
    a=[r for r in rows if r.get('level')==l]
    if a: print(f"  {l:9} n {len(a)} right {len(v)} median {st.median(v) if v else float('nan'):.1f} p95 {p(v,.95):.1f} within {T[l]} s: {sum(x<=T[l] for x in v)}")
t=[r['trace'] for r in rows if r.get('trace')]
print(f"with a model: {len(t)}; model s/task {st.mean(x['modelMs']/1000 for x in t):.1f}, FriedLiver s/task {st.mean(waited(x)/1000 for x in t):.1f}, session start {st.mean(x['startMs']/1000 for x in t):.1f}")
print(f"  model steps {st.mean(x['cycles'] for x in t):.1f} calls {st.mean(x['calls'] for x in t):.1f} looking calls {st.mean(sum(1 for y in x['tools'] if LOOK.search(y['name'])) for x in t):.1f} of which screenshots {st.mean(sum(1 for y in x['tools'] if 'screenshot' in y['name']) for x in t):.1f}")
print(f"  tokens new {st.mean(x['input']+x['cacheWrite'] for x in t):.0f} cached {st.mean(x['cacheRead'] for x in t):.0f} out {st.mean(x['output'] for x in t):.0f}; cost sum ${sum(x['usd'] or 0 for x in t):.3f}, a right task ${sum(x['usd'] or 0 for x in t)/max(1,len(good)):.4f}; no cost for {sum(x['usd'] is None for x in t)}")
m=[r['machine'] for r in rows if r.get('machine')]
print(f"  cpu helper {st.mean(x['helperCpuMs'] for x in m)/1000:.1f} s, editor side {st.mean(x['editorCpuMs'] for x in m)/1000:.1f} s, memory p50 {p([x['peakMb'] for x in m],.5)} p95 {p([x['peakMb'] for x in m],.95)} max {max(x['peakMb'] for x in m)} MB")
need=[(r['id'],a['what']) for r in rows for a in r['asked'] if a['answer']=='yes' and not a.get('expected')]
print(f"cards answered yes and not expected: {len(need)} in {len({i for i,_ in need})} tasks = {100*len(need)/len(rows):.0f} per 100; all cards {sum(len(r['asked']) for r in rows)}")
ex=[(r['id'],r['trace']['sessions']-len([x for x in r['turns'] if x.get('say')])) for r in rows if r.get('trace') and r['trace'].get('sessions',1)>len([x for x in r['turns'] if x.get('say')])]
print('extra checking turns:',len(ex),ex)
w=[(r['id'],r['outcome'],n) for r in rows for n in r.get('notices') or [] if re.search('could not confirm|saw no change|may not|stopped a step',n)]
print('warnings:',len(w)); [print('  ',x[0],x[1],x[2][:170]) for x in w]
print('timed out:',[r['id'] for r in rows if r['timedOut']],' errors:',[(r['id'],r['errors'][:1]) for r in rows if r['errors']])
print('FAILED:'); [print('  ',r['id'],round(r['seconds']),r['why'][:260],'\n        SAID',(r.get('saidLast') or r['lastWords'])[-300:].replace('\n',' ')) for r in rows if r['outcome'] not in('pass','stopped')]
if '-c' in sys.argv: [print('  CARD',i,w[:170]) for i,w in need]
