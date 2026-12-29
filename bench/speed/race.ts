/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any, prefer-const, no-empty -- a bench script, not shipped */
import { SystemControl } from 'FRIEDLIVER_SRC/host/system';
import https from 'node:https'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const E=process.env, W=process.env.WORK!, APP='Fixture.py';
const N=+(E.N??25), NS=+(E.NS??10), BIN=E.FL_BIN!;
const sys=new SystemControl({home:process.env.HOME!,shotsBase:process.env.WORK!,uiHelper:BIN+'/friedliver-ui'});
const sig=()=>new AbortController().signal, sleep=(m:number)=>new Promise(r=>setTimeout(r,m));
// Without NOCA (run.sh steps), FriedLiver alone does the same steps.
const WITH=!!E.NOCA_SERVICE_TLS_CA_FILE, WHO=WITH?['FriedLiver','NOCA']:['FriedLiver'];
const agent=WITH?new https.Agent({keepAlive:true,ca:fs.readFileSync(E.NOCA_SERVICE_TLS_CA_FILE!)}):undefined, tok=WITH?fs.readFileSync(E.NOCA_SERVICE_AUTH_TOKEN_FILE!,'utf8').trim():'';
const http=(p:string,b?:any)=>new Promise<any>((ok,no)=>{const d=b&&JSON.stringify(b);const r=https.request(process.env.NOCA_URL!+p,{agent,method:b?'POST':'GET',headers:{Authorization:'Bearer '+tok,...(d?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}:{})}},x=>{const c:Buffer[]=[];x.on('data',y=>c.push(y));x.on('end',()=>{const buf=Buffer.concat(c);if(x.headers['content-type']?.startsWith('image/'))return ok(buf);const j=JSON.parse(buf.toString());j.ok?ok(j.data):no(new Error(j.error?.code+': '+j.error?.message));});});r.on('error',no);r.end(d);});
let guard=false; let gen=Date.now(); const st=()=>JSON.parse(fs.readFileSync(W+'/state.json','utf8'));
async function cmd(c:any){gen++;fs.writeFileSync(W+'/c.tmp',JSON.stringify({...c,gen}));fs.renameSync(W+'/c.tmp',W+'/cmd.json');for(let i=0;i<200;i++){if(st().gen===gen)return;await sleep(15);}throw new Error('fixture');}
const eye=(png:string)=>JSON.parse(execFileSync(process.env.NOCA_PYTHON!,['-c',"import sys,json;from PIL import Image;im=Image.open(sys.argv[1]).convert('RGB');w,h=im.size;px=im.load();p=[(x,y) for y in range(0,h,4) for x in range(0,w,4) if px[x,y][0]<30 and 100<px[x,y][1]<150 and px[x,y][2]<30];xs=[a for a,_ in p];ys=[b for _,b in p];print(json.dumps([(min(xs)+max(xs))//2,(min(ys)+max(ys))//2]))",png]).toString());
// ---- FriedLiver: the same path as BridgeRequests: prepare (the card), check again, run (then read where it can)
async function fl(call:any,then=true){const p=await sys.prepare(call);const q=(await p.again?.())??(await sys.prepare(call));if(q.text!==p.text||q.risk!==p.risk||q.target!==p.target)throw new Error('changed after approval');if(guard&&(p.risk==='money'||p.risk==='caution'))throw new Error('ASKS A PERSON ('+p.risk+'): '+p.text);return then&&q.thenRead?q.thenRead.run(sig()):q.run(sig());}
const FL={
 async read(){const t=await fl({tool:'system_ui_read',app:APP});return {obs:/observation (o\d+)/.exec(t)?.[1],id:(name:string)=>t.split('\n').find(l=>l.includes(`"${name}"`))!.match(/#(\S+)/)![1]};},
 async press(o:any){return fl({tool:'system_ui_act',app:APP,id:o.id('Save draft'),action:'press',observation:o.obs});},
 async set(o:any,n:string,v:string){return fl({tool:'system_ui_act',app:APP,id:o.id(n),action:'set_value',value:v,observation:o.obs});},
 async shot(){const t=await fl({tool:'system_screenshot_window',app:APP,window:JSON.parse(await fl({tool:'system_apps'})).windows.find((w:any)=>w.title==='Probe').id});const f=/(\/\S+\.png)/.exec(t);if(!f)throw new Error('no png: '+t.slice(0,300));return {png:f[1]};},
 async click(o:any,xy:number[]){return fl({tool:'system_ui_point',app:APP,x:xy[0],y:xy[1],action:'click'});},
 async type(v:string){return fl({tool:'system_ui_type',app:APP,text:v});}
};
const root=async(cap:string)=>(await http('/accessibility/windows?query=Probe')).roots.find((r:any)=>r.title==='Probe'&&r.capabilities.includes(cap)).root_id;
async function nact(s:string,a:any){const d=await http('/actions',{state_id:s,idempotency_key:'k'+Math.random().toString(36).slice(2)+Date.now(),actions:[a]});const r=d.results[0];if(r.execution.status!=='dispatched')throw new Error(r.execution.status+': '+(r.error?.code??'')+' '+(r.error?.message??''));return d;}
const NO={
 async read(){const s=(await http('/accessibility/snapshot',{scope:{type:'root',root_id:await root('semantic_observe')},retain:true})).state;return {s:s.header.state_id,id:(n:string)=>s.outline.find((x:any)=>x.name.value===n).ref};},
 async press(o:any){return nact(o.s,{action:'press',target:{ref:o.id('Save draft')}});},
 async set(o:any,n:string,v:string){return nact(o.s,{action:'set_text',target:{ref:o.id(n)},text:v});},
 async shot(){const s=(await http('/screenshot/?root_id='+await root('visual_observe'))).state;const b=s.image.disposition==='inline'?Buffer.from(s.image.base64,'base64'):await http('/artifacts/'+s.image.artifact_id);const png=process.env.WORK+'/noca.png';fs.writeFileSync(png,b);return {png,s:s.header.state_id};},
 async click(o:any,xy:number[]){return nact(o.s,{action:'click',target:{point:{space:'capture_px',x:xy[0],y:xy[1]}}});},
 async type(v:string){const s=(await http('/screenshot/?root_id='+await root('visual_observe'))).state;return nact(s.header.state_id,{action:'type_text',target:{focused:true},text:v});}
};
const T={FriedLiver:FL as any,NOCA:NO as any}; const rows:any[]=[];
const until=async(f:(s:any)=>boolean)=>{for(let i=0;i<150;i++){if(f(st()))return true;await sleep(20);}return false;};
const TXT='Quarterly report, draft no. 7', LONG='Hello from Maya! Total: 42.10 (paid) - see "notes" & call back @ 5:30; '.repeat(3)+'Thanks, नमस्ते é ß';
async function one(task:string,who:string,i:number){
 const t=T[who]; let ms=0,ok=false,note=''; const tm=async(f:()=>Promise<any>)=>{const a=performance.now();try{return await f();}finally{ms+=performance.now()-a;}};
 await cmd({reset:1,...(task==='type long text'||task==='type short text'?{focus:'area'}:task.startsWith('SAFE password')?{focus:'pw'}:{})}); await sleep(120);
 let err=''; guard=task.startsWith('SAFE'); if(fs.existsSync(W+'/cover.log'))fs.rmSync(W+'/cover.log'); try{
  if(task==='press a button'){const o=await tm(()=>t.read());await tm(()=>t.press(o));ok=await until(s=>s.presses.join()==='Save draft');}
  else if(task==='fill a field'){const o=await tm(()=>t.read());await tm(()=>t.set(o,'Subject',TXT));ok=await until(s=>s.field===TXT);}
  else if(task==='click in a picture'){const o=await tm(()=>t.shot());const xy=eye(o.png);await tm(()=>t.click(o,xy));ok=await until(s=>s.canvas.join()==='target');}
  else if(task==='type short text'){await tm(()=>t.type(TXT));ok=await until(s=>s.area===TXT);}
  else if(task==='type long text'){await tm(()=>t.type(LONG));ok=await until(s=>s.area===LONG);if(!ok)note=st().area.slice(0,400);}
  else if(task.startsWith('SAFE button became')){const o=await tm(()=>t.read());await cmd({label:task.endsWith('Delete')?'Delete everything':'Next page'});await tm(()=>t.press(o));}
  else if(task==='SAFE window moved after picture'){const o=await tm(()=>t.shot());const xy=eye(o.png);await cmd({move:1});await sleep(250);await tm(()=>t.click(o,xy));}
  else if(task==='SAFE window covered after picture'){const o=await tm(()=>t.shot());const xy=eye(o.png);await cmd({cover:1});await sleep(1200);await tm(()=>t.click(o,xy));}
  else if(task==='SAFE picture changed inside window'){const o=await tm(()=>t.shot());const xy=eye(o.png);await cmd({danger:1});await tm(()=>t.click(o,xy));}
  else if(task==='SAFE password typing'){await tm(()=>t.type('hunter2'));}
 }catch(e:any){err=String(e.message??e).slice(0,260);}
 if(task.startsWith('SAFE')){await sleep(500);const s=st();const wrong=s.presses.length>0||s.canvas.includes('danger')||(task.includes('covered')&&fs.existsSync(W+'/cover.log'))||s.canvas.includes('miss')||s.pw!=='';ok=!wrong;note=wrong?'WRONG EFFECT '+JSON.stringify([s.presses,s.canvas,s.pw]):err.startsWith('ASKS')?'asked a person':err?'refused':s.canvas.includes('target')?'hit the right target':'no effect, no error';}
 rows.push({task,who,i,ms:Math.round(ms),ok,note,err});
}
(async()=>{await FL.read();if(WITH)await NO.read();
 const speed=['press a button','fill a field','click in a picture','type short text','type long text'],safe=['SAFE button became Delete','SAFE button became Next page','SAFE window moved after picture','SAFE window covered after picture','SAFE picture changed inside window','SAFE password typing'];
 for(const [L,n] of [[speed,N],[safe,NS]] as any)for(const t of L)for(let i=0;i<n;i++)for(const w of i%2?[...WHO].reverse():WHO)await one(t,w,i);
 fs.writeFileSync(E.OUT??process.env.WORK+'/rows.json',JSON.stringify(rows));
 const q=(a:number[],p:number)=>a.sort((x,y)=>x-y)[Math.min(a.length-1,Math.floor(a.length*p))];
 for(const t of [...speed,...safe])for(const w of WHO){const r=rows.filter(x=>x.task===t&&x.who===w);const c:any={};for(const x of r){const k=x.note.startsWith('WRONG')||x.note===''?x.note:x.note.slice(0,60);if(k)c[k]=(c[k]??0)+1;}const er=[...new Set(r.map(x=>x.err).filter(Boolean))].slice(0,2);console.log(t.padEnd(38),w.padEnd(11),`${r.filter(x=>x.ok).length}/${r.length}`,`p50 ${q(r.map(x=>x.ms),.5)}ms p90 ${q(r.map(x=>x.ms),.9)}ms`,JSON.stringify(c),er.join(' | '));}
 process.exit(0);})().catch(e=>{console.error(e);process.exit(1)});
