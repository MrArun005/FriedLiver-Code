/* eslint-disable @typescript-eslint/no-explicit-any -- a bench script, not shipped */
import { SystemControl } from 'FRIEDLIVER_SRC/host/system'; import fs from 'node:fs';
const log:string[]=[];const sys=new SystemControl({home:process.env.HOME!,shotsBase:process.env.WORK!,uiHelper:process.env.FL_BIN+'/friedliver-ui',appControl:()=>'doit'} as any),sg=()=>new AbortController().signal;
const orig=(sys as any).run.bind(sys);(sys as any).run=async(e:any,...r:any[])=>{const a=performance.now();try{return await orig(e,...r);}finally{log.push(`${(performance.now()-a).toFixed(0).padStart(5)}ms ${e.args.join(' ').slice(0,90)}`);}};
const go=async(c:any)=>{const p=await sys.prepare(c);const q=(await p.again?.())??await sys.prepare(c);return q.thenRead?q.thenRead.run(sg()):q.run(sg());};
(async()=>{const app='Fixture.py';const t=await go({tool:'system_ui_read',app});const id=(n:string)=>t.split('\n').find(l=>l.includes(`"${n}"`))!.match(/#(\S+)/)![1];
const steps=[{do:'set_value',id:id('Subject'),value:'Trip to Kyrgyzstan'},{do:'focus',id:id('Body')},{do:'type',text:'Dates and a short plan. '.repeat(4)},{do:'press',id:id('Save draft')}];
for(let i=0;i<3;i++){log.length=0;const a=performance.now();const r=await go({tool:'system_ui_plan',app,steps});console.log('plan',(performance.now()-a).toFixed(0)+'ms');if(i==2){console.log(log.join('\n'));console.log(r.slice(0,700));}}
console.log(fs.readFileSync(process.env.WORK+'/state.json','utf8').slice(0,300));process.exit(0)})().catch(e=>{console.log(e);process.exit(1)});
