// Atelier, maquette sur les vraies sessions. Lecture seule, sur 127.0.0.1 seulement : node server.mjs [port]
import {createServer} from 'node:http';import {readFileSync,statSync,openSync,readSync,closeSync,existsSync} from 'node:fs';import {execFile} from 'node:child_process';import {join,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const HERE=dirname(fileURLToPath(import.meta.url)),L=join(process.env.HOME,'.ledge'),PORT=+process.argv[2]||4790,PACK=join(L,'packs/panda-roux');
const day=()=>new Date().setHours(0,0,0,0);
let D0=day(),seq=0,raw=[],names={},who=0;const ev=new Map,off=new Map,buf=new Map;
const cut=(s,n)=>typeof s==='string'?s.length>n?s.slice(0,n)+'…':s:undefined;
function sessions(){try{const r=JSON.parse(readFileSync(join(L,'sessions.json'),'utf8')),s=r.sessions??r;raw=Array.isArray(s)?s:Object.values(s)}catch{}}
function projects(){if(Date.now()-who<30000)return;who=Date.now();execFile('ledge',['who','--json'],{timeout:8000},(e,o)=>{try{for(const w of JSON.parse(o))if(w.via==='ledge'){const s=raw.find(x=>x.id===w.id);if(s)names[s.project]=w.project}}catch{}})}
function read(){if(day()!==D0){D0=day();ev.clear();off.clear();buf.clear()}
for(const s of raw){if(new Date(s.lastActivityAt||s.startedAt)<D0)continue;const f=join(L,'history',s.id+'.jsonl');let z;try{z=statSync(f).size}catch{continue}
let o=off.get(s.id)||0;if(z<o)o=0;if(z===o)continue;const b=Buffer.alloc(z-o),h=openSync(f,'r');try{readSync(h,b,0,z-o,o)}finally{closeSync(h)}off.set(s.id,z);
const all=Buffer.concat([buf.get(s.id)||Buffer.alloc(0),b]),n=all.lastIndexOf(10);buf.set(s.id,all.subarray(n+1));
for(const l of all.subarray(0,n+1).toString().split('\n')){if(!l)continue;let e;try{e=JSON.parse(l)}catch{continue}const at=Date.parse(e.at);if(!(at>=D0))continue;
ev.set(s.id+e.id,{q:++seq,s:s.id,id:e.id,k:e.kind,at,...(e.durationMs?{ms:e.durationMs}:{}),t:cut(e.text,7000),tool:e.tool,l:cut(e.label,400),st:e.status,o:e.kind==='tool'?cut(e.error||e.output,500):undefined,to:e.to,peer:e.peer,from:e.from,sum:cut(e.summary,240),task:e.task,op:e.taskOp,out:e.outgoing,name:e.name})}}}
const pub=()=>raw.filter(s=>new Date(s.lastActivityAt||s.startedAt)>=D0).map(s=>({id:s.id,name:s.name,tool:s.tool,state:s.state,project:names[s.project]||s.project,branch:s.branch,topic:s.topic,start:Date.parse(s.startedAt),end:s.exitedAt?Date.parse(s.exitedAt):null,cx:s.context?Math.round(s.context.used/s.context.window*100):null,model:s.model}));
const CSP="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline' https://fonts.googleapis.com;font-src https://fonts.gstatic.com;img-src 'self' data:;connect-src 'self';base-uri 'none';form-action 'none';frame-ancestors 'none'";
sessions();projects();read();
createServer((q,r)=>{const send=(c,t,b)=>{r.writeHead(c,{'content-type':t,'cache-control':'no-store','content-security-policy':CSP,'x-content-type-options':'nosniff','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'});r.end(b)};
if(![`localhost:${PORT}`,`127.0.0.1:${PORT}`].includes(q.headers.host)||q.method!=='GET')return send(403,'text/plain','non');
const u=new URL(q.url,'http://localhost'),m=u.pathname.match(/^\/pack\/([a-z-]+\.webp)$/),t=u.pathname.match(/^\/term\/([0-9a-f]{4})$/);
if(u.pathname==='/')return send(200,'text/html; charset=utf-8',readFileSync(join(HERE,'index.html')));
if(u.pathname==='/data'){sessions();projects();read();const a=+u.searchParams.get('after')||0;return send(200,'application/json',JSON.stringify({now:Date.now(),day:D0,seq,sessions:pub(),events:[...ev.values()].filter(e=>e.q>a)}))}
if(t&&raw.some(s=>s.id===t[1]&&s.state!=='exited'))return execFile('tmux',['-L','ledge','capture-pane','-e','-p','-t','ledge-'+t[1]],{timeout:3000},(e,o)=>send(e?404:200,'text/plain; charset=utf-8',e?'':o));
if(m&&existsSync(join(PACK,m[1])))return send(200,'image/webp',readFileSync(join(PACK,m[1])));
send(404,'text/plain','')}).listen(PORT,'127.0.0.1',()=>console.log(`Atelier sur tes sessions : http://localhost:${PORT}`));
