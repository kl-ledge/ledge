/*@BASE*/
const PAL=['#3b82f6','#10b981','#a78bfa','#22b8cf','#f472b6','#f59e0b'];
const ST={work:['Au travail','#60a5fa'],ok:['Votre accord','var(--appr)'],ask:['Une question','#fbbf24'],free:['Disponible','#a09a93'],gone:['Session fermée','#a09a93']};
const MD={'claude-opus-5-6':'Opus 5.6'};
let Z=[],names=[],A={},L=[],ZP={},ZS={},pos={};const held=new Set;
let pack=location.hash==='#pandas-roux',Vw={x:0,y:0,s:1},fitted=true,pz=1,open=null,view='fil',full=false,still=false,filter=null,hover=null,draft='',W=0,H=0,cur={},raf=0;
/* Les vraies données : sessions, événements du jour, et une horloge (direct ou relecture) */
let SS=[],seq=0,DAY=0,skew=0,T=0,isLive=true,playing=false,speed=10,first=0,ready=false,sentHere=[];
const EV=new Map,by=new Map,sid={};let MSG=[],TASK=new Map;
const p2=n=>String(n).padStart(2,'0'),hm=t=>{const d=new Date(t);return p2(d.getHours())+':'+p2(d.getMinutes())};
const ago=ms=>{const m=Math.round(ms/6e4);return m<1?'à l’instant':m<60?`depuis ${m} min`:`depuis ${Math.floor(m/60)} h ${p2(m%60)}`};
const dur=ms=>ms<1e3?'':ms<6e4?Math.round(ms/1e3)+' s':Math.floor(ms/6e4)+' min '+p2(Math.round(ms%6e4/1e3))+' s';
const nowT=()=>Date.now()+skew;
/*@LOGO*/
const FAM=['assis','marche','branche'],hash=n=>[...n].reduce((h,c)=>h*31+c.charCodeAt(0)>>>0,7);
const mascot=n=>`pack/${A[n].tool}${A[n].tool==='claude'?'-'+FAM[hash(n)%3]:''}${A[n].s==='work'?'-travail':''}.webp`;
const logo=(t,s=15)=>pack?`<img class="mk" src="pack/icone-${t}.webp" width="${s+3}" height="${s+3}" alt="${TOOL[t]}">`:svgLogo(t,s);
/*@FRAME*/

/* Texte : un peu de Markdown, toujours échappé */
const raw=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const inl=s=>raw(s).split(/(`[^`]+`)/).map((x,i)=>i%2?`<code>${x.slice(1,-1)}</code>`:x.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')).join('');
function md(t){const o=[],ls=String(t).split('\n');let i=0,m;while(i<ls.length){const l=ls[i];
if(/^\s*```/.test(l)){const c=[];while(++i<ls.length&&!/^\s*```/.test(ls[i]))c.push(ls[i]);i++;o.push(`<pre>${raw(c.join('\n'))}</pre>`)}
else if(/^\s*\|/.test(l)){const r=[];while(i<ls.length&&/^\s*\|/.test(ls[i]))r.push(ls[i++]);const cs=x=>x.trim().replace(/^\||\|$/g,'').split('|');o.push(`<div class="tw"><table>${r.filter(x=>!/^[\s|:-]+$/.test(x)).map((x,j)=>`<tr>${cs(x).map(c=>`<${j?'td':'th'}>${inl(c.trim())}</${j?'td':'th'}>`).join('')}</tr>`).join('')}</table></div>`)}
else if(m=l.match(/^#+\s+(.*)/)){o.push(`<h4>${inl(m[1])}</h4>`);i++}
else if(/^\s*([-*]|\d+[.)])\s+/.test(l)){const n=/^\s*\d/.test(l),r=[];while(i<ls.length&&/^\s*([-*]|\d+[.)])\s+/.test(ls[i]))r.push(ls[i++].replace(/^\s*([-*]|\d+[.)])\s+/,''));o.push(`<${n?'ol':'ul'}>${r.map(x=>`<li>${inl(x)}</li>`).join('')}</${n?'ol':'ul'}>`)}
else if(!l.trim())i++;else{const r=[];while(i<ls.length&&ls[i].trim()&&!/^\s*(```|\||#+\s|[-*]\s|\d+[.)]\s)/.test(ls[i]))r.push(ls[i++]);if(!r.length)r.push(ls[i++]);o.push(`<p>${r.map(inl).join('<br>')}</p>`)}}return`<div class="md">${o.join('')}</div>`}
const plain=t=>String(t||'').replace(/```[\s\S]*?```/g,' ').replace(/[*`#>|]/g,'').replace(/\s+/g,' ').trim();

/* Des événements aux états */
const nameOf=id=>sid[id]?.name;
function targets(e){const o=new Set,k=nameOf(e.peer);if(k)o.add(k);if(e.to&&!/^uds:/.test(e.to))for(const x of e.to.split(',').map(x=>x.trim().replace(/^.*:/,'')))if(by.has(x))o.add(x);o.delete(nameOf(e.s));return[...o]}
function step(e){if(!e)return'';const l=(e.l||'').trim(),f=l.split(/[\s"']/)[0].split('/').pop(),base=x=>x.split('/').pop();
if(e.k!=='tool')return e.k==='sent'?'Écrit à '+(targets(e).join(', ')||'un agent'):e.k==='received'?'Lit '+(e.from||'un message'):'Réfléchit';
if(e.tool==='Read')return'Lit '+base(l);if(/Edit|Write/.test(e.tool))return'Modifie '+base(l);if(/Web/.test(e.tool))return'Cherche sur le web';if(/teams/i.test(e.tool))return'Utilise Microsoft Teams';if(/^mcp__/.test(e.tool))return'Utilise '+e.tool.split('__')[1];
if(e.tool==='Bash'||e.tool==='exec'){const c=l.split(/\n|;|&&/).map(x=>x.trim()).find(x=>x&&!/^(cd|set|export|echo|for|do|if|#|[A-Za-z_]\w*=|[a-z]+\(\))/.test(x))||l;return'Lance '+c.replace(/\s+/g,' ').slice(0,46)}
return e.tool+' '+l.slice(0,30)}
/* Une réponse qui finit par une question attend l'utilisateur, sauf si elle s'adresse à un autre agent */
const asks=t=>{const p=String(t||'').trim().split(/\n\s*\n/).pop().replace(/[*_`»\s]+$/,'');return p.endsWith('?')&&/\b(tu|vous|toi|ton|ta|tes|votre|vos|je|j)\b/i.test(p)};
const noise=t=>/^\s*<(task-notification|pasted_content|ledge-|system-reminder|local-command|command-)/.test(t||'');
const clean=t=>String(t||'').replace(/<ledge-message[^>]*>|<\/ledge-message>/g,'').trim();
function ingest(d){skew=d.now-Date.now();if(d.day!==DAY){DAY=d.day;EV.clear()}SS=d.sessions;seq=d.seq;for(const s of SS)sid[s.id]=s;const fresh=[];
for(const e of d.events){const k=e.s+e.id,old=EV.get(k);if(!old&&(e.k==='sent'||e.k==='notice'&&e.out&&e.op==='give'))fresh.push(e);if(old)e.at0=old.at0;EV.set(k,e)}
const m=new Map;for(const s of SS){if(/[<>"&]/.test(s.name))continue;if(!m.has(s.name))m.set(s.name,[]);m.get(s.name).push(s)}by.clear();for(const [n,l] of m)by.set(n,l.sort((a,b)=>a.start-b.start));
for(const s of SS)s.ev=[];for(const e of EV.values())sid[e.s]?.ev?.push(e);for(const s of SS)s.ev.sort((a,b)=>a.at-b.at);
if(d.events.length||!MSG.length){MSG=[];TASK=new Map;for(const e of EV.values()){const f=nameOf(e.s);if(!f)continue;
if(e.k==='sent'){const t=targets(e);if(t.length)MSG.push({at:e.at,f,t,x:e.sum&&e.sum.length<(e.t||'').length?e.sum:plain(e.t),full:e.t||e.sum,e})}
else if(e.k==='notice'&&e.out&&e.task){const g=(e.t.match(/« (.*?) »/)||[])[1]||'Tâche';if(e.op==='give'&&nameOf(e.peer)){MSG.push({at:e.at,f,t:[nameOf(e.peer)],x:g,full:'Tâche confiée : '+g,task:1,e});TASK.set(e.task,{...(TASK.get(e.task)||{}),f,to:nameOf(e.peer),at:e.at,g})}
if(/done|refuse|cancel/.test(e.op||''))TASK.set(e.task,{...(TASK.get(e.task)||{}),end:e.at})}}
MSG.sort((a,b)=>a.at-b.at);first=Math.min(...SS.flatMap(s=>s.ev[0]?[s.ev[0].at]:[]),nowT());density()}
return fresh}
const curS=n=>{let r;for(const s of by.get(n))if(s.start<=T&&s.ev.length)r=s;return r};
function lastAt(ev,t){let a=0,b=ev.length;while(a<b){const m=a+b>>1;ev[m].at<=t?a=m+1:b=m}return a-1}
const el={},FXQ=[],gone=[],fade=new Set,hid=new Set,flying=new Map,cut=new Set,fake=new Set;let quiet=true;
function derive(){const seen=[];for(const n of by.keys()){const s=curS(n);if(!s)continue;const i=lastAt(s.ev,T),e=s.ev[i];if(i<0||hid.has(n))continue;const read=open&&(open.n===n||open.x&&(open.x.a===n||open.x.b===n));if(s.end&&s.end<=T&&!read)continue;seen.push(n);if(A[n]?.sess&&A[n].sess.id!==s.id&&el[n]&&!quiet)FXQ.push(['relay',n]);
const edge=isLive;let st;if(s.end&&s.end<=T)st='gone';else if(edge)st={working:'work',starting:'work',waiting_permission:'ok',waiting_input:'ask'}[s.state]||'free';
else{const done=e.at+(e.ms||0);st=e.k==='permission'?'ok':e.k==='reply'||e.k==='notice'&&s.ev[i-1]?.k==='reply'?'free':T-done>3e5?'free':'work'}
let j=i;while(j>=0&&(s.ev[j].k==='notice'))j--;const w=s.ev[Math.max(0,j)];
if(st==='free'&&w?.k==='reply'&&asks(w.t))st='ask';
let g='';for(const k of TASK.values())if(k.to===n&&k.at<=T&&!(k.end<=T))g=k.g;
if(!g&&s.topic&&!/^(Tu es|https?:)/.test(s.topic))g=s.topic;
const rest=T-Math.max(e.at+(e.ms||0),0);
Object.assign(A[n]??={},{tool:s.tool,sess:s,s:st,t:st==='gone'?'':raw(g),step:st==='work'?step(w):st==='gone'?'Fermée à '+hm(s.end):ago(rest),pend:st==='ok'?e:null,cx:s.cx,br:s.branch||'',z:s.project})}
const key=seen.join();if(key!==names.join()){names=seen;layout();build()}
const m=new Map;for(const x of MSG){if(x.at>T)break;for(const t of x.t){if(!A[t]||!A[x.f])continue;const k=[x.f,t].sort().join('|');let l=m.get(k);if(!l){const [a,b]=k.split('|');m.set(k,l={a,b,k,n:0,at:0})}l.n++;l.at=x.at}}
for(const k of TASK.values())if(k.at<=T&&!(k.end<=T)&&A[k.f]&&A[k.to]&&k.f!==k.to){const l=m.get([k.f,k.to].sort().join('|'));if(l)l.task=k.g}
for(const k of fake){let l=m.get(k);if(!l){const [a,b]=k.split('|');m.set(k,l={a,b,k,n:1,at:0})}l.at=T}
const old=new Map(L.map(l=>[l.k,l])),fresh=n=>fade.has(n)||FXQ.some(q=>q[0]==='arrive'&&q[1]===n);L=[...m.values()].filter(l=>!cut.has(l.k)&&names.includes(l.a)&&names.includes(l.b)).map(l=>{const o=old.get(l.k);if(o){o.n=l.n;o.at=l.at;o.task=l.task;return o}const e=document.createElement('button');world.append(e);const x={...l,e};if(!quiet&&moves()&&!fresh(l.a)&&!fresh(l.b)){x.born=new Promise(f=>x.done=f);FXQ.push(['link',x])}return x});for(const o of old.values())if(!L.includes(o)){o.e.remove();if(o.c&&!quiet)gone.push(o)}
L.forEach(l=>l.e.dataset.l=l.k);if(open?.x&&!L.includes(open.x)||open?.n&&!names.includes(open.n))show(null)}

/* Placement : celui qui parle le plus au centre, les autres autour, voisins de ceux avec qui ils parlent */
function layout(){const g=new Map;for(const n of [...by.keys()]){const s=by.get(n).at(-1);if(!by.get(n).some(s=>s.ev.length))continue;if(!g.has(s.project))g.set(s.project,[]);g.get(s.project).push(n)}
const w=(a,b)=>MSG.reduce((c,m)=>c+(m.f===a&&m.t.includes(b)||m.f===b&&m.t.includes(a)?1:0),0);
Z=[...g].sort((a,b)=>b[1].length-a[1].length).map(([p],i)=>[p,raw(p),PAL[i%PAL.length]]);let x=0,y=0,c0=0;
Z.forEach(([z],zi)=>{const m=g.get(z),sig=m.join();const N=m.length;let P;
if(pos[z]?.sig===sig)P=pos[z].p;else{P={};const M={};for(const a of m){M[a]={};for(const b of m)M[a][b]=a===b?0:w(a,b)}
if(N<4){m.forEach((n,i)=>P[n]=[150+i*230,150]);P.w=N*230+70;P.h=310}
else{const sum=a=>m.reduce((c,b)=>c+M[a][b],0),r=[...m].sort((a,b)=>sum(b)-sum(a)),hub=r[0],o=r.slice(1),K=o.length,rx=Math.max(270,K*56),ry=Math.max(230,K*36),at=i=>{const t=i/K*2*Math.PI-Math.PI/2+(K%2?0:Math.PI/K);return[rx*Math.cos(t),ry*Math.sin(t)]};
const cost=q=>{let c=0;for(let i=0;i<K;i++)for(let j=0;j<i;j++){const v=M[q[i]][q[j]];if(v){const a=at(i),b=at(j);c+=v*Math.hypot(a[0]-b[0],a[1]-b[1])}}return c};
let best=o,bc=cost(o),go=true;while(go){go=false;for(let i=0;i<K;i++)for(let j=0;j<i;j++){const q=[...best];[q[i],q[j]]=[q[j],q[i]];const c=cost(q);if(c<bc-1){best=q;bc=c;go=true}}}
const cx=rx+140,cy=ry+125;P[hub]=[cx,cy];best.forEach((n,i)=>{const a=at(i);P[n]=[cx+a[0],cy+a[1]]});P.w=2*rx+280;P.h=2*ry+255;P.c=[cx,cy];P.hub=hub}
pos[z]={sig,p:P}}
ZS[z]=[P.w,P.h];for(const n of m){A[n]??={};A[n].x=P[n][0];A[n].y=P[n][1];A[n].z=z}
if(!held.has(z)){if(!zi){ZP[z]=[0,0];c0=P.w+70}else{ZP[z]=[c0,y];y+=P.h+60}}});props()}
const zr=z=>[...ZP[z],...ZS[z]],inLink=l=>open&&open.x===l,col=n=>ST[A[n].s][1];
function lay(){cur={};for(const [z] of Z)cur['z'+z]=zr(z);for(const n of names){const a=A[n],q=cur['z'+a.z];cur[n]=[q[0]+a.x,q[1]+a.y,200,/free|gone/.test(a.s)?36:48]}}
/*@SCR*/
const MIN=.3,MAX=2.5;
const HOT=6e5;
let zkey='';
function build(){const k=Z.map(z=>z.join()).join('|');if(k!==zkey){zkey=k;world.querySelectorAll('.zone').forEach(e=>e.remove());
for(const [z,l,c] of Z){const e=document.createElement('section');e.className='zone';e.dataset.z=z;e.style.setProperty('--c',c);world.insertBefore(e,$('.links'));el['z'+z]=e;e.innerHTML=`<h2><i></i>${l}<span></span></h2>`}}
for(const n of Object.keys(el))if(el[n].dataset.n&&!names.includes(n)){const e=el[n];delete el[n];if(quiet||!moves())e.remove();else FXQ.push(['leave',n,e,cur[n]])}
for(const n of names)if(!el[n]){const e=document.createElement('div');e.dataset.n=n;world.append(e);el[n]=e;if(!quiet)FXQ.push(['arrive',n])}size()}
const put=(e,h)=>{if(e.h!==h){e.h=h;e.innerHTML=h}};
function paint(){for(const [z] of Z){const m=names.filter(n=>A[n].z===z),w=m.filter(n=>A[n].s==='work').length;el['z'+z].style.display=m.length?'':'none';const t=w?w+' au travail':'au calme',s=$('span',el['z'+z]);if(s.textContent!==t)s.textContent=t}
const ex=open&&open.x,foc=hover||open?.n;
for(const n of names){const a=A[n],e=el[n],sel=open&&(open.n===n||ex&&(ex.a===n||ex.b===n)),w=/ok|ask/.test(a.s),dim=filter&&!(filter==='wait'?w:a.s===filter)||hover&&hover!==n&&!L.some(l=>(l.a===hover&&l.b===n||l.b===hover&&l.a===n));
const c=`ag ${a.s}${a.s==='gone'?' free':''}${sel?' sel':''}${dim?' dim':''}`,hit=e.classList.contains('hit');e.className=c+(hit?' hit':'');e.style.setProperty('--s',col(n));e.style.setProperty('--d',3.4+n.charCodeAt(1)%7*.3+'s');
const html=`<button aria-expanded="${!!(open&&open.n===n)}" aria-label="${n}, ${ST[a.s][0]}, ${open&&open.n===n?'fermer':'ouvrir'} le chat"><div class="ring">${pack?`<img class="pet" src="${mascot(n)}" alt="" draggable="false">`:svgLogo(a.tool,24)}</div><span class="lb"><b>${n}</b>${a.t?`<span class="t">${a.t}</span>`:''}${w?`<span class="bdg">${ST[a.s][0]}</span>`:`<span class="st">${a.s==='free'?'Disponible ':''}${esc(a.step)}</span>`}</span></button>`,hk=pack+html.replace(/"l\d+|#l\d+/g,'');if(e.h!==hk&&!e.busy){e.h=hk;e.innerHTML=html}}
L.forEach(l=>{l.hot=T-l.at<HOT;l.fade=!!l.born||fade.has(l.a)||fade.has(l.b);l.on=inLink(l)||foc&&(l.a===foc||l.b===foc);const vis=!l.fade&&(l.on||!foc&&(l.hot||l.task));l.e.className=`chip${l.task?' task':''}${inLink(l)?' sel':''}${vis?'':' off'}`;l.e.setAttribute('aria-label',`${l.a} et ${l.b}, ${l.n} message${l.n>1?'s':''}, lire l’échange`);l.e.title=l.task?'Tâche en cours : '+l.task:'';put(l.e,ic(l.task?I.task:I.mail,14)+l.n)});place();flush()}
/* Un trait qui passerait sur l'agent du centre le contourne */
function curve(l){const p=cur[l.a],q=cur[l.b],dx=q[0]-p[0],dy=q[1]-p[1],d=Math.hypot(dx,dy)||1,u=pack?30:6,a=[p[0]+dx/d*(p[3]+u),p[1]+dy/d*(p[3]+u)],b=[q[0]-dx/d*(q[3]+u),q[1]-dy/d*(q[3]+u)];let m=[(a[0]+b[0])/2,(a[1]+b[1])/2];
for(const n of names){if(n===l.a||n===l.b)continue;const c=cur[n],t=((c[0]-p[0])*dx+(c[1]-p[1])*dy)/d/d;if(t<.12||t>.88)continue;const nx=-dy/d,ny=dx/d,s=(c[0]-p[0])*nx+(c[1]-p[1])*ny;if(Math.abs(s)<95){const k=(s>=0?-1:1)*(150-Math.abs(s))*1.7;m=[m[0]+nx*k,m[1]+ny*k];break}}return[a,m,b]}
const on=(c,t)=>[0,1].map(i=>(1-t)**2*c[0][i]+2*t*(1-t)*c[1][i]+t*t*c[2][i]);
const ends=l=>{const c=l.c;return[...c[0],...c[2]]};
function place(){lay();
for(const [z] of Z){const [x,y,w,h]=cur['z'+z];Object.assign(el['z'+z].style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})}
for(const n of names){const [x,y,w,R]=cur[n],e=el[n];Object.assign(e.style,{left:x-w/2+'px',top:y-R+'px'});const r=$('.ring',e);if(!r)continue;r.style.width=r.style.height=R*2+'px';const s=$('.ring>.mk',e);if(s)s.style.width=s.style.height=R*1.02+'px'}
const taken=names.map(n=>{const [x,y,,R]=cur[n],k=Math.max(1,.86/Vw.s),b=$('.lb',el[n]);return[x-(b?.w||95)*k,y-R-6,x+(b?.w||95)*k,y+R+10+(A[n].t?72:44)*k]});
const spot=(c,l)=>{const w=32*Math.max(1,.86/Vw.s);let b,bv=1e9;for(const t of[.5,.42,.58,.34,.66,.27,.73]){const m=on(c,t),v=taken.reduce((s,q)=>s+(m[0]+w>q[0]&&m[0]-w<q[2]&&m[1]+15>q[1]&&m[1]-15<q[3]?1:0),0)+Math.abs(t-.5)*.5;if(v<bv){bv=v;b=m}}taken.push([b[0]-w,b[1]-15,b[0]+w,b[1]+15]);return b};
let g='';const foc=hover||open?.n;L.forEach(l=>{const c=l.c=curve(l),fl=flying.has(l.k),k=l.task?'#fbbf24':l.on||fl?(pack?'#ffd9a8':'#f27a63'):pack?'#f7ead0':'#a09a93',o=l.fade?0:l.on||fl?1:foc?.08:l.hot||l.task?.8:.2;
g+=`<path d="M${c[0]}Q${c[1]} ${c[2]}" stroke="${k}" stroke-width="${l.on||fl?3.2:l.hot?2.2:1.4}" vector-effect="non-scaling-stroke" stroke-linecap="round" ${l.task?'stroke-dasharray="6 7"':''} opacity="${o}"/>`;if(l.e.classList.contains('off'))return;const m=spot(c,l);l.e.style.left=m[0]+'px';l.e.style.top=m[1]+'px'});
const v=$('.links');put(v,`<svg width="1" height="1">${g}</svg>`);seen()}
/*@VIEW*/
/* Bulles : au plus trois, au-dessus de celui qui parle */
const SAY=new Map;
function says(){for(const [n,b] of SAY){const p=cur[n];if(!p){b.remove();SAY.delete(n);continue}const [x,y]=scr(p[0],p[1]-p[3]);b.style.left=Math.max(130,Math.min(W-130,x))+'px';b.style.top=Math.max(b.offsetHeight+6,y-8)+'px'}}
function say(m){const to=m.t.filter(t=>cur[t]);if(!cur[m.f]||!to.length)return;
if(isLive||!playing||speed<60){SAY.get(m.f)?.remove();if(SAY.size>2&&!SAY.has(m.f)){const k=SAY.keys().next().value;SAY.get(k).remove();SAY.delete(k)}
const b=document.createElement('div');b.className='say';b.innerHTML=`<b>${m.f} à ${to.join(', ')}${m.task?' · tâche':''}</b><span>${esc(m.x).slice(0,400)}</span>`;const l=L.find(l=>(l.a===m.f&&l.b===to[0])||(l.b===m.f&&l.a===to[0]));b.onclick=e=>{e.stopPropagation();if(l)show({x:l})};SAY.delete(m.f);SAY.set(m.f,b);over.prepend(b);says();setTimeout(()=>{if(SAY.get(m.f)===b){SAY.delete(m.f)}b.remove()},isLive?9000:5500)}
if(calm.matches||still)return;
for(const t of to){const l=L.find(l=>l.a===m.f&&l.b===t||l.b===m.f&&l.a===t);if(!l)continue;const fly=()=>{if(!l.c||!L.includes(l))return;const e=document.createElement('div');e.className='fly'+(m.task?' tk':'');e.innerHTML=pack?'<img src="pack/pli.webp" alt="" width="92">':ic(m.task?I.task:I.mail,14);over.prepend(e);flying.set(l.k,(flying.get(l.k)||0)+1);const t0=performance.now(),D=playing&&speed>=60?650:1300,run=z=>{const k=Math.min(1,(z-t0)/D),r=l.a===m.f?k:1-k,q=scr(...on(l.c,r));e.style.left=q[0]+'px';e.style.top=q[1]+'px';if(pack){const u=on(l.c,Math.max(0,r-.02)),v=on(l.c,Math.min(1,r+.02));e.style.transform=`rotate(${Math.atan2(v[1]-u[1],v[0]-u[0])*180/Math.PI+(l.a===m.f?0:180)}deg)`}
if(k<1)requestAnimationFrame(run);else{e.remove();const c=flying.get(l.k)-1;c?flying.set(l.k,c):flying.delete(l.k);place();const g=el[t];if(g){g.classList.add('hit');setTimeout(()=>g.classList.remove('hit'),900)}}};requestAnimationFrame(run)};l.born?l.born.then(fly):fly()}place()}

const count=k=>names.filter(n=>k==='wait'?/ok|ask/.test(A[n].s):A[n].s===k).length;
function bar(){const w=count('wait');
put($('.bar'),[['work','au travail','#60a5fa'],['wait',w>1?'vous attendent':'vous attend','var(--appr)'],['free',count('free')>1?'disponibles':'disponible','#a09a93']].map(([k,l,c])=>`<button class="cnt" data-f="${k}" aria-pressed="${filter===k}"><b style="color:${c}">${count(k)}</b>${l}</button>`).join('')+`<small>${isLive?'Vos vraies sessions, en direct':'Relecture de votre journée'}</small><div class="seg" role="tablist" aria-label="Apparence"><button role="tab" data-pack="" aria-selected="${!pack}">Ledge</button><button role="tab" data-pack="1" aria-selected="${pack}">Pandas roux</button></div><button class="ib" data-still aria-label="${still?'Animer':'Figer les animations'}" title="${still?'Animer':'Figer les animations'}">${ic(still?I.play:I.pause)}</button><button class="ol" data-full>${ic(full?I.unfull:I.full,14)}${full?'Quitter le plein écran':'Plein écran'}</button>`);
put($('.stb'),`<span><i></i>${isLive?'En direct':'Relecture'}</span>${w?`<span class="w">${w} demande${w>1?'s':''}</span>`:''}<span>${names.length} agents</span><span>${MSG.filter(m=>m.at<=T).length} messages aujourd’hui</span>`);
const b=$('.nav i');if(b){b.textContent=w;b.hidden=!w}}

/* Arrivées, sorties, relèves. Rien ne bouge à l'ouverture, ni quand on saute dans la journée. */
const FACE=-1,FX={v:'etoile',slow:1};
const moves=()=>!calm.matches&&!still,E0='cubic-bezier(.2,.8,.3,1)',IN='cubic-bezier(.5,0,.8,.4)';
const pace=()=>FX.slow*(playing&&speed>=60?.5:1);
function flush(){const q=FXQ.splice(0),dead=gone.splice(0);if(!moves()){q.forEach(x=>x[0]==='link'&&(delete x[1].born,x[1].done()));return}
for(const l of dead)if(el[l.a]&&el[l.b]){const [w,ws]=wires([l],l.a,true,0);over1(ws,()=>w.remove())}
let i=0;for(const [k,n,e,p] of q){if(k==='arrive'&&el[n])arrive(n,i++*110);if(k==='link'){connect(n);continue}if(k==='relay'&&el[n]&&!q.some(x=>x[0]==='arrive'&&x[1]===n))relay(n);if(k==='leave')leave(n,e,p,dead.filter(l=>l.a===n||l.b===n),i++*90)}
if(q.length)place()}
const an=(e,k,d,o={})=>{const s=pace();return e.animate(k,{fill:'both',easing:E0,...o,duration:d*s,delay:(o.delay||0)*s})};
function halo(p,c,R){const f=document.createElement('div');f.className='fx';f.style.cssText=`left:${p[0]}px;top:${p[1]}px;--s:${c}`;f.innerHTML=`<svg width="${2*R+8}" height="${2*R+8}" viewBox="${-R-4} ${-R-4} ${2*R+8} ${2*R+8}"><circle r="${R-1.2}" pathLength="1" transform="rotate(-90)"/></svg><i></i>`;world.append(f);return[f,f.querySelector('circle'),f.querySelector('i')]}
/* Les traits se tirent depuis l'agent, ou se retirent vers les autres */
function wires(ls,n,back,delay){if(!ls.length)return[];const f=document.createElement('div');f.className='fx wi';f.innerHTML=`<svg width="1" height="1">${ls.map(l=>{const c=l.a===n?l.c:[...l.c].reverse();return`<path pathLength="1" d="M${c[0]}Q${c[1]} ${c[2]}"/>`}).join('')}</svg>`;world.insertBefore(f,$('.links'));
return[f,[...f.querySelectorAll('path')].map((p,i)=>an(p,back?[{strokeDashoffset:0,opacity:.8},{strokeDashoffset:-1,opacity:.8}]:[{strokeDashoffset:1},{strokeDashoffset:0}],back?320:420,{delay:delay+i*45,easing:back?IN:E0}))]}
const over1=(as,f)=>Promise.allSettled(as.map(a=>a.finished)).then(()=>{f();as.forEach(a=>a.cancel())});
function steps(from,to,hop=9){return Array.from({length:17},(_,i)=>{const k=i/16;return{transform:`translate(${from+(to-from)*k}px,${-Math.abs(Math.sin(k*Math.PI*4))*hop}px) rotate(${Math.sin(k*Math.PI*4)*3}deg)`}})}
/* Vers l'extérieur de la constellation : d'où l'on vient, par où l'on repart */
function outward(p,z){const c=cur['z'+z],dx=p[0]-c[0]-c[2]/2,dy=p[1]-c[1]-c[3]/2,d=Math.hypot(dx,dy);return d<30?[0,-1]:[dx/d,dy/d]}
const spiral=(u,back)=>{const o=Array.from({length:25},(_,i)=>{const k=i/24,q=(1-k)**1.6,t=q*2.1,x=u[0]*Math.cos(t)-u[1]*Math.sin(t),y=u[0]*Math.sin(t)+u[1]*Math.cos(t);return{transform:`translate(${x*q*300}px,${y*q*230}px) scale(${.25+.75*(1-q)})`,opacity:Math.min(1,k*3)}});return back?o.reverse():o};
/* ---- Animations d'un pack : elles sont décrites, jamais programmées ----
   Un moment absent, ou refusé, garde l'animation de Ledge (Étoile). */
const STRIP=/*@STRIPS*/;
const BOOK={
marche:{l:'Promenade',a:{arrive:{moves:'walk',image:'moving',duration:1000},leave:{moves:'walk',image:'moving',duration:900},relay:{moves:'hop',duration:700},connect:{effect:{image:'luciole.webp',frames:8,size:64,loop:true},line:'#ffe08a',duration:1100}}},
chute:{l:'Tombe des arbres',a:{arrive:{duration:900,moves:[{at:0,y:-260,rotate:-25,opacity:0},{at:.15,opacity:1},{at:.6,y:0,scale:1},{at:.72,y:-22,rotate:6},{at:.86,y:0},{at:.93,y:-6}],effect:{image:'feuilles.webp',frames:12,size:240,at:.55}},leave:{duration:800,moves:[{at:.18,y:10},{at:1,y:-280,rotate:18,opacity:0}],effect:{image:'feuilles.webp',frames:12,size:240,at:.15}},relay:{duration:700,moves:'flip',effect:{image:'feuilles.webp',frames:12,size:240,at:.3}},connect:{effect:{image:'luciole.webp',frames:8,size:64,loop:true},line:'#ffe08a',duration:1100}}},
ledge:{l:'Aucune (celles de Ledge)',a:{}}};
let anims=BOOK.marche.a,book='marche';
const NAMED={
walk:{arrive:steps(210,0).map((k,i)=>({...k,opacity:Math.min(1,i/4)})),leave:steps(0,230).map((k,i)=>({...k,opacity:Math.min(1,(16-i)/5)})),relay:steps(0,0)},
hop:{relay:[{},{transform:'translateY(-26px)',offset:.35},{},{transform:'translateY(-9px)',offset:.75},{}],arrive:[{transform:'translateY(-30px)',opacity:0},{transform:'none',opacity:1,offset:.5},{transform:'translateY(-12px)',offset:.7},{transform:'none',opacity:1}],leave:[{transform:'none',opacity:1},{transform:'translateY(-30px)',opacity:0}]},
flip:{relay:[{transform:'none'},{transform:'rotateY(90deg)',offset:.45},{transform:'rotateY(270deg)',offset:.55},{transform:'rotateY(360deg)'}]},
fade:{arrive:[{opacity:0},{opacity:1}],leave:[{opacity:1},{opacity:0}],relay:[{opacity:1},{opacity:.15,offset:.5},{opacity:1}]}};
/* Ce que Ledge vérifie avant de jouer quoi que ce soit */
function checkAnims(a){const E=[],num=(w,v,lo,hi)=>{if(v!==undefined&&!(typeof v==='number'&&v>=lo&&v<=hi))E.push(`${w} : un nombre de ${lo} à ${hi}`)},known=(w,o,ks)=>{for(const k of Object.keys(o))if(!ks.includes(k))E.push(`${w}.${k} : champ inconnu`)};const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
if(!obj(a))return['animations : un objet est attendu'];known('animations',a,['arrive','leave','relay','connect']);
for(const k of['arrive','leave','relay','connect']){const m=a[k];if(m===undefined)continue;if(!obj(m)){E.push(k+' : un objet est attendu');continue}known(k,m,k==='connect'?['duration','effect','line']:['duration','moves','image','effect']);num(k+'.duration',m.duration,150,2000);
if(k==='connect'){if(m.line!==undefined&&!/^#[0-9a-f]{6}$/i.test(m.line))E.push('connect.line : une couleur #rrggbb')}
else if(typeof m.moves==='string'){if(!NAMED[m.moves]?.[k])E.push(`${k}.moves : ${Object.keys(NAMED).filter(x=>NAMED[x][k]).join(', ')}, ou une liste d’étapes`)}
else if(Array.isArray(m.moves)){if(!m.moves.length||m.moves.length>12)E.push(k+'.moves : de 1 à 12 étapes');let p=-1;m.moves.forEach((q,i)=>{const w=`${k}.moves[${i}]`;if(!obj(q)){E.push(w+' : un objet est attendu');return}known(w,q,['at','x','y','scale','rotate','opacity']);if(typeof q.at!=='number'||q.at<0||q.at>1||q.at<=p)E.push(w+'.at : de 0 à 1, dans l’ordre');p=q.at;num(w+'.x',q.x,-400,400);num(w+'.y',q.y,-400,400);num(w+'.scale',q.scale,0,3);num(w+'.rotate',q.rotate,-720,720);num(w+'.opacity',q.opacity,0,1)})}
else E.push(k+'.moves : manquant');
if(m.image!==undefined&&m.image!=='moving')E.push(k+'.image : seulement "moving"');
const f=m.effect;if(f!==undefined){if(!obj(f)){E.push(k+'.effect : un objet est attendu');continue}known(k+'.effect',f,['image','frames','size','at','loop']);if(!Object.hasOwn(STRIP,f.image))E.push(`${k}.effect.image : « ${String(f.image).slice(0,40)} » n’est pas dans le pack`);if(!Number.isInteger(f.frames)||f.frames<2||f.frames>24)E.push(k+'.effect.frames : de 2 à 24');num(k+'.effect.size',f.size,16,320);num(k+'.effect.at',f.at,0,1)}}
return E}
/* Des étapes aux images-clés. x > 0 va vers l'extérieur ; Ledge impose la vraie place à la fin d'une arrivée et au début d'une sortie. */
function track(m,k,side){if(typeof m.moves==='string')return NAMED[m.moves][k].map(f=>({...f,transform:(f.transform||'none').replace(/translate\((-?[\d.e-]+)px/,(_,x)=>`translate(${x*side}px`)}));
const rest={x:0,y:0,scale:1,rotate:0,opacity:1},ps=m.moves.map(p=>({...p}));if(k!=='leave'){while(ps.at(-1)?.at===1)ps.pop();ps.push({at:1,...rest})}if(k!=='arrive'){while(ps[0]?.at===0)ps.shift();ps.unshift({at:0,...rest})}
let c={...rest};if(ps[0].at>0)ps.unshift({...ps[0],at:0});if(ps.at(-1).at<1)ps.push({at:1});return ps.map(p=>{c={...c,...p};return{offset:p.at,opacity:c.opacity,transform:`translate(${c.x*side}px,${c.y}px) rotate(${c.rotate}deg) scale(${c.scale})`}})}
/* Une bande d'images : frames carrés côte à côte */
function strip(f,q){const h=document.createElement('div');h.className='fx strip';const z=f.size||120;h.style.cssText=`left:${q[0]}px;top:${q[1]}px`;h.innerHTML=`<b style="width:${z}px;height:${z}px;margin:${-z/2}px;background:url(${STRIP[f.image]}) 0 0/${z*f.frames}px ${z}px"></b>`;world.append(h);const b=h.firstChild;return[h,(d,o={})=>an(b,[{backgroundPosition:'0 0'},{backgroundPosition:`${-z*f.frames}px 0`}],d,{easing:`steps(${f.frames})`,...o})]}
/* Joue un moment du pack ; rend ses animations, ou null pour laisser Étoile */
function packPlay(k,n,e,p,z,wait,junk){const m=pack&&anims[k];if(!m)return null;const x=$('.pet',e);if(!x)return null;const side=outward(p,z)[0]>0?1:-1,D=m.duration||800,as=[];
let sx=1;if(m.image==='moving'&&/claude-/.test(x.src)){x.src=x.src.replace(/claude-[\w-]+?\.webp/,'claude-marche-travail.webp');sx=k==='leave'?side:-side;x.style.scale=sx+' 1'}
as.push(an(x,track(m,k,side*sx),D,{delay:wait,easing:m.moves==='walk'?(k==='leave'?'ease-in':'ease-out'):'linear'}));
if(m.effect){const [h,go]=strip(m.effect,[p[0],p[1]]);junk.push(h);const b=h.firstChild,d0=wait+D*(m.effect.at||0);as.push(an(b,[{opacity:1},{opacity:1}],1,{delay:d0,fill:'forwards'}),go(700,{delay:d0}))}
return[as,D]}
function arrive(n,wait=0){const e=el[n],p=cur[n],ring=$('.ring',e),lb=$('.lb',e);if(!ring)return;const R=p[3],heir=by.get(n).filter(s=>s.start<=T&&s.ev.length).length>1&&FX.demo!==n;e.busy=1;fade.add(n);const as=[],junk=[];
if(heir){const t=document.createElement('em');t.className='heir';t.textContent='Relève';e.append(t);as.push(an(t,[{opacity:0},{opacity:1,offset:.15},{opacity:1,offset:.8},{opacity:0}],2200,{delay:wait+450}))&&junk.push(t)}
const mine=L.filter(l=>l.c&&(l.a===n||l.b===n)&&!(fade.has(l.a)&&fade.has(l.b)&&l.b!==n&&l.a!==n));let links=620;
const pk=packPlay('arrive',n,e,p,A[n].z,wait,junk);
if(pk){as.push(...pk[0],an(lb,[{opacity:0,transform:'translateY(8px) scale(var(--k))'},{opacity:1,transform:'scale(var(--k))'}],300,{delay:wait+pk[1]*.85}));links=pk[1]*.95}
else{const [f,c,i]=halo(p,col(n),R);junk.push(f);as.push(an(i,[{transform:'scale(0) rotate(-45deg)',opacity:0},{transform:'scale(1) rotate(0)',opacity:1,offset:.4},{transform:'scale(.2) rotate(30deg)',opacity:0}],620,{delay:wait}),an(c,[{strokeDashoffset:1},{strokeDashoffset:0}],480,{delay:wait+180}),an(ring,[{opacity:0},{opacity:1}],220,{delay:wait+520}),an(ring.firstElementChild,[{transform:'scale(.2) rotate(-60deg)',opacity:0},{transform:'scale(1.12) rotate(4deg)',opacity:1,offset:.7},{transform:'none',opacity:1}],520,{delay:wait+300}),an(lb,[{opacity:0,transform:'translateY(8px) scale(var(--k))'},{opacity:1,transform:'scale(var(--k))'}],280,{delay:wait+560}))}
const [w,ws]=wires(mine,n,false,wait+links);if(w){junk.push(w);Promise.allSettled(ws.map(a=>a.finished)).then(()=>{fade.delete(n);w.remove();if(el[n])paint()})}else fade.delete(n);
const main=as.filter(a=>!a.effect.target.matches('em'));Promise.allSettled(main.map(a=>a.finished)).then(()=>{e.busy=0;main.forEach(a=>a.cancel());junk.forEach(x=>x!==w&&!x.matches('em')&&x.remove());if(el[n]===e){e.h='';const t=$('em',e);paint();if(t)e.append(t)}});const h=as.find(a=>a.effect.target.matches('em'));h?.finished.then(()=>h.effect.target.remove(),()=>{})}
function leave(n,e,p,dead,wait=0){e.classList.add('bye');e.dataset.n='';const ring=$('.ring',e),lb=$('.lb',e);if(!ring||!p){e.remove();return}const as=[],junk=[e];const R=p[3],z=A[n].z;
{const [w,ws]=wires(dead,n,true,wait);if(w){[...w.querySelectorAll('path')].forEach((x,i)=>{const l=dead[i],c=l.a===n?l.c:[...l.c].reverse();x.setAttribute('d',`M${c[0]}Q${c[1]} ${c[2]}`)});junk.push(w);as.push(...ws)}
as.push(an(lb,[{opacity:1},{opacity:0}],180,{delay:wait}));
const pk=packPlay('leave',n,e,p,z,wait+150,junk);if(pk)as.push(...pk[0]);
else{const [f,c,i]=halo(p,'#f3eee6',R);junk.push(f);if(!pack)as.push(an(ring,[{opacity:1},{opacity:0}],160,{delay:wait+100}));as.push(an(c,[{strokeDashoffset:0,opacity:.7},{strokeDashoffset:-1,opacity:.7}],420,{delay:wait+100,easing:IN}),an(i,[{transform:'scale(0)',opacity:0},{transform:'scale(.75)',opacity:1,offset:.45},{transform:'translateY(-46px) scale(.1) rotate(60deg)',opacity:0}],760,{delay:wait+330}));let g=ring.firstElementChild;if(!pack){g=g.cloneNode(true);g.style.cssText+=`;position:absolute;left:${-R*.51}px;top:${-R*.51}px;width:${R*1.02}px;height:${R*1.02}px`;f.prepend(g)}as.push(an(g,[{transform:'none',opacity:1},{transform:'scale(.12) rotate(50deg)',opacity:0}],420,{delay:wait+140,easing:IN}))}}
over1(as,()=>junk.forEach(x=>x.remove()))}
/* Première prise de contact : une étoile quitte celui qui parle, tire le trait derrière elle, et se pose chez l'autre.
   Le premier message part ensuite, sur le trait. */
function connect(l){const m=MSG.findLast(m=>m.at<=T&&(m.f===l.a&&m.t.includes(l.b)||m.f===l.b&&m.t.includes(l.a))),from=FX.from&&fake.has(l.k)?FX.from:m?.f||l.a,to=from===l.a?l.b:l.a,back=from!==l.a,pc=pack&&anims.connect||{},col=l.task?'#fbbf24':pc.line||(pack?'#ffd9a8':'#f27a63');
const f=document.createElement('div');f.className='fx wi';f.innerHTML='<svg width="1" height="1"><path pathLength="1"/></svg>';const p=$('path',f);p.style.stroke=col;world.insertBefore(f,$('.links'));
const h=document.createElement('div');h.className='fx star';h.style.setProperty('--s',col);h.innerHTML='<i></i>';world.append(h);let bug;if(pc.effect){h.innerHTML='';const [b,go]=strip(pc.effect,[0,0]);h.append(b);bug=go(600,{iterations:pc.effect.loop?Infinity:1})}
const end=()=>{bug?.cancel();f.remove();h.remove();delete l.born;if(L.includes(l)){paint();an(l.e,[{scale:.2,opacity:0},{scale:1.18,opacity:1,offset:.6},{scale:1,opacity:1}],360).finished.then(a=>a.cancel(),()=>{})}l.done()};
el[from]?.classList.add('hit');setTimeout(()=>el[from]?.classList.remove('hit'),900);
const t0=performance.now(),A0=200*pace(),D=(pc.duration||720)*pace();const step=z=>{if(!L.includes(l)||!el[l.a]||!el[l.b]||!moves())return end();const t=z-t0,k=Math.max(0,Math.min(1,(t-A0)/D)),e=k<.5?2*k*k:1-(2-2*k)**2/2,c=back?[...l.c].reverse():l.c,q=on(c,e);
p.setAttribute('d',`M${c[0]}Q${c[1]} ${c[2]}`);const n=p.getTotalLength()||1,s=len(c,e);p.style.strokeDasharray=`${s} 2`;p.style.opacity=e?1:0;
h.style.left=q[0]+'px';h.style.top=q[1]+'px';h.style.scale=((bug?1:.75)*Math.min(1,Math.max(0,t)/A0))*Math.max(1,.8/Vw.s);if(!bug)h.style.rotate=e*180+'deg';
if(k<1)return requestAnimationFrame(step);const R=cur[to],[o,ci,i]=halo(R,col,R[3]);over1([an(ci,[{strokeDashoffset:1,opacity:1},{strokeDashoffset:0,opacity:1,offset:.6},{strokeDashoffset:0,opacity:0}],620),an(i,[{transform:'scale(.75)',opacity:.9},{transform:'scale(1.25) rotate(40deg)',opacity:0}],420)],()=>o.remove());end()};requestAnimationFrame(step)}
/* Part de la longueur parcourue à t, pour que le trait suive l'étoile */
function len(c,t){let a=0,b=0,o=on(c,0);for(let i=1;i<=24;i++){const q=on(c,i/24),d=Math.hypot(q[0]-o[0],q[1]-o[1]);b+=d;if(i/24<=t)a+=d;else if((i-1)/24<t)a+=d*(t*24-i+1);o=q}return a/b}
function relay(n){const e=el[n],p=cur[n],ring=$('.ring',e);if(!ring||e.busy)return;e.busy=1;const g=ring.firstElementChild,as=[],t=document.createElement('em');t.className='heir';t.textContent='Relève';e.append(t);an(t,[{opacity:0},{opacity:1,offset:.15},{opacity:1,offset:.8},{opacity:0}],2200).finished.then(()=>{t.over=1;t.remove()},()=>{});let f;
const J=[],pk=packPlay('relay',n,e,p,A[n].z,0,J);if(pk)as.push(...pk[0]);
else{{const h=halo(p,'#f3eee6',p[3]);f=h[0];h[2].remove();as.push(an(h[1],[{strokeDashoffset:1,opacity:1},{strokeDashoffset:0,opacity:1,offset:.6},{strokeDashoffset:-1,opacity:1}],900,{easing:'ease-in-out'}))}as.push(an(g,[{transform:'none'},{transform:'rotateY(90deg)',offset:.45},{transform:'rotateY(270deg)',offset:.55},{transform:'rotateY(360deg)'}],800,{easing:'ease-in-out'}))}
over1(as,()=>{f?.remove();J.forEach(x=>x.remove());e.busy=0;if(el[n]===e){e.h='';paint();if(!t.over)e.append(t)}})}
/* Essais : sur le plateau seulement, les sessions ne bougent pas */
const DM=$('.demo');
function demo(){const n=names.includes(FX.n)||hid.has(FX.n)?FX.n:FX.n=[...names].sort((a,b)=>A[a].sess.ev.length-A[b].sess.ev.length)[0];const all=[...new Set([...names,...hid])].sort(),out=hid.has(n);const mate=FX.b&&FX.b!==n&&all.includes(FX.b)?FX.b:FX.b=all.find(x=>x!==n&&A[x].z===A[n].z)||all.find(x=>x!==n);
put(DM,`<b>Essayer les animations</b><label>Agent <select>${all.map(x=>`<option${x===n?' selected':''}>${x}</option>`).join('')}</select></label><div class="row"><button class="no" data-do="in" ${out?'':'disabled'}>Arrivée</button><button class="no" data-do="out" ${out?'disabled':''}>Sortie</button><button class="no" data-do="relay" ${out?'disabled':''}>Relève</button></div><label>avec <select data-b>${all.filter(x=>x!==n).map(x=>`<option${x===mate?' selected':''}>${x}</option>`).join('')}</select></label><div class="row"><button class="no" data-do="link" ${out||hid.has(mate)?'disabled':''}>Connexion à deux</button></div><div class="row"><button class="no" data-do="team">Toute l’équipe</button><button class="no" data-do="slow" aria-pressed="${FX.slow>1}">Ralenti</button></div>${pack?`<label>Pack <select data-book>${Object.entries(BOOK).map(([k,b])=>`<option value="${k}"${k===book?' selected':''}>${b.l}</option>`).join('')}${book==='moi'?'<option selected value="moi">Les miennes</option>':''}</select></label><div class="row"><button class="no" data-do="edit" aria-expanded="${!ED.hidden}">Écrire les miennes</button></div>`:''}`);if(!pack)ED.hidden=true}
const ED=$('.edit'),TX=$('textarea',ED);
const tell=E=>{const m=$('p',ED);m.className=E.length?'bad':'';m.textContent=E.length?E.slice(0,2).join(' · ')+(E.length>2?` · et ${E.length-2} de plus`:'')+' (rien n’a changé)':'Valable, appliqué tout de suite.'};
const js=a=>JSON.stringify({animations:a},null,1).replace(/\{\n\s+("(?:at|image)"[^{}]*?)\n\s*\}/g,(_,x)=>'{ '+x.replace(/\n\s+/g,' ')+' }');
TX.addEventListener('input',()=>{let a;try{a=JSON.parse(TX.value)}catch{tell(['Le JSON est mal écrit : une virgule ou un guillemet']);return}const E=a&&typeof a==='object'&&a.animations!==undefined?checkAnims(a.animations):['animations : manquant'];tell(E);if(!E.length){anims=a.animations;book='moi';demo()}});
let teamT=0;const LT=new Set;
function act(k){const n=FX.n;if(k==='edit'){ED.hidden=!ED.hidden;if(!ED.hidden){TX.value=js(anims);tell([]);TX.focus();TX.setSelectionRange(0,0);TX.scrollTop=0}demo();return}if(k==='slow'){FX.slow=FX.slow>1?1:4;demo();return}if(!moves())toast('Les animations sont figées.');
FX.demo=k==='in'?n:'';if(k==='in')hid.delete(n);if(k==='out'){if(open)show(null);hid.add(n)}if(k==='relay'){relay(n);return}
if(k==='link'){const b=FX.b,K=[n,b].sort().join('|');if(LT.has(K))return;if(open)show(null);const had=L.some(l=>l.k===K);LT.add(K);fake.delete(K);cut.add(K);derive();paint();FX.from=n;setTimeout(()=>{cut.delete(K);fake.add(K);derive();say({f:n,t:[b],x:'Premier message (essai)'});paint();setTimeout(()=>{fake.delete(K);LT.delete(K);derive();paint()},9000*Math.max(1,FX.slow/2))},had&&moves()?700*pace():0);return}
if(k==='team'){clearTimeout(teamT);if(open)show(null);const z=A[n].z,m=names.filter(x=>A[x].z===z);if(m.length)m.forEach(x=>hid.add(x));teamT=setTimeout(()=>{hid.clear();derive();bar();paint();demo()},(1100+m.length*90)*pace())}
derive();bar();paint();demo()}

/* La journée : direct, lecture, vitesse, curseur */
const TB=$('.tl-bar');TB.innerHTML=`<button class="lv" data-live aria-pressed="true"><i></i>Direct</button><button class="ib" data-jump="-1" aria-label="Message précédent" title="Message précédent (←)">${ic('M18 6l-8 6 8 6zM7 6v12',15)}</button><button class="ib" data-play aria-label="Lire" title="Rejouer (Espace)"></button><button class="ib" data-jump="1" aria-label="Message suivant" title="Message suivant (→)">${ic('M6 6l8 6-8 6zM17 6v12',15)}</button><button class="lv sp" data-speed title="Vitesse"></button><div class="tr"><svg preserveAspectRatio="none" viewBox="0 0 240 30" aria-hidden="true"></svg><u></u><input type="range" min="0" max="1000" step="1" aria-label="Heure de la journée"></div><output></output>`;
const TR=$('input',TB);
function density(){const N=120,b=new Array(N).fill(0),a=first,z=nowT();for(const m of MSG)b[Math.min(N-1,Math.floor((m.at-a)/(z-a)*N))]++;const M=Math.max(...b,1);$('.tr svg',TB).innerHTML=b.map((v,i)=>v?`<rect x="${i*2+.3}" width="1.4" rx=".5" y="${28-Math.max(3,v/M*25)}" height="${Math.max(3,v/M*25)}" fill="var(--ink2)" opacity=".6"/>`:'').join('')}
function time(){const k=Math.max(0,Math.min(1,(T-first)/(nowT()-first||1)));$('u',TB).style.left=k*100+'%';if(document.activeElement!==TR||playing||isLive)TR.value=k*1000;TR.setAttribute('aria-valuetext',hm(T));$('output',TB).textContent=hm(T);$('[data-live]',TB).setAttribute('aria-pressed',isLive);put($('[data-play]',TB),ic(playing?I.pause:I.play));$('[data-play]',TB).setAttribute('aria-label',playing?'Pause':'Lire');put($('[data-speed]',TB),'×'+speed)}
function all(anim){quiet=!anim;derive();quiet=false;bar();paint();time();if(open)body()}
function seek(t){isLive=false;T=Math.max(first,Math.min(nowT(),t));clearSay();all()}
const clearSay=()=>{for(const b of SAY.values())b.remove();SAY.clear()};
function live(){isLive=true;playing=false;T=nowT();clearSay();all()}
function play(){if(isLive){isLive=false;T=Math.max(first,nowT()-36e5)}playing=!playing;if(playing&&T>=nowT()-2000)T=first;clearSay();all()}
function jump(d){playing=false;const m=d>0?MSG.find(m=>m.at>T+1):MSG.findLast(m=>m.at<T-1);if(!m){if(d>0)live();return}seek(m.at);say(m)}
let last=performance.now(),slow=0;setInterval(()=>{const n=performance.now(),dt=Math.min(1000,n-last);last=n;if(!ready)return;
if(isLive){if((slow+=dt)>1000){slow=0;T=nowT();derive();bar();paint();time()}return}
if(!playing)return;const t0=T;T=Math.min(nowT(),T+dt*speed);derive();for(const m of MSG)if(m.at>t0&&m.at<=T)say(m);bar();paint();time();if(open){const nm=open.n?[open.n]:[open.x.a,open.x.b];if(nm.some(x=>A[x].sess.ev.some(e=>e.at>t0&&e.at<=T)))body()}if(T>=nowT()-500)live()},200);
let lost=0;async function poll(){try{const r=await fetch('/data?after='+seq);const d=await r.json(),fr=ingest(d);lost=0;const was=ready;ready=true;$('.wait0')?.remove();if(isLive){T=nowT();if(!was||d.events.length)all(was);if(was)for(const e of fr){const m=MSG.find(m=>m.e.s===e.s&&m.e.id===e.id);if(m)say(m)}}else time();if(!was){size();fit(true);demo();self.__ready=1}}catch(e){if(++lost===3)toast('Le serveur local ne répond plus.');console.error(e.stack||e)}
if(!self.__static||!ready)setTimeout(poll,document.hidden?6000:1500)}

/* Chat */
const tag=(m,o,long)=>`<div class="pm ${o?'out':''}${long?' long':''}">`;
function groups(n){const S=by.get(n).filter(s=>s.start<=T&&s.ev.length),o=[];let rel=S.length-1;
S.slice(-2).forEach((s,si,arr)=>{if(si||S.length>2)o.push({k:'rel',h:hm(s.start),n:S.indexOf(s)+1,of:S.length});let w=null;const i=lastAt(s.ev,T);let prev='';
for(const e of s.ev.slice(0,i+1)){if(e.k==='tool'){if(!w){w={k:'wk',l:[],a:e.at,b:0};o.push(w)}w.l.push(e);w.b=e.at+(e.ms||0);continue}
if(e.k==='permission')continue;if(e.k==='prompt'){if(noise(e.t))continue;if(!e.t)continue;w=null;o.push({k:'you',t:e.t,h:hm(e.at)});continue}
if(e.k==='message'||e.k==='reply'){const t=(e.t||'').trim();if(!t||t===prev)continue;prev=t;w=null;o.push({k:'say',t,h:hm(e.at)});continue}
if(e.k==='sent'){const t=targets(e);w=null;o.push({k:'out',w:t,t:e.t||e.sum||'',h:hm(e.at)});continue}
if(e.k==='received'){w=null;o.push({k:'in',w:[e.from||nameOf(e.peer)||'?'],t:clean(e.t),h:hm(e.at)});continue}
if(e.k==='notice'){const x=(e.t||e.sum||'').split('\n')[0];if(!x)continue;w=null;o.push({k:'nt',t:x.replace(/ Lis-la :.*/,''),task:e.task,h:hm(e.at)})}}});
for(const x of sentHere)if(x.n===n&&x.at<=T)o.push({k:'you',t:x.t,h:'non envoyé (maquette)',un:1});return o.slice(-70)}
const opened=new Set;
const who=w=>w.map(x=>`${A[x]?logo(A[x].tool,13):''}<b>${raw(x)}</b>`).join(' ');
function item(m,i,n){const T1=m.h?`<span class="tm">${m.h}</span>`:'';switch(m.k){
case'you':return`<div class="you"><p${m.un?' class="unsent"':''}>${raw(m.t.length>900?m.t.slice(0,900)+'…':m.t)}</p>${T1}</div>`;
case'say':return`<div class="txt">${md(m.t)}${T1}</div>`;
case'rel':return`<div class="rl">Relève ${m.n} sur ${m.of} · ${m.h}</div>`;
case'nt':return`<div class="nt">${ic(m.task?I.task:I.chev,14)}<span>${esc(m.t)}</span><span>${m.h}</span></div>`;
case'wk':{const er=m.l.filter(e=>/error|fail/.test(e.st||'')).length,k='wk'+n+m.a;return`<details class="wk" data-k="${k}" ${opened.has(k)?'open':''}><summary>${ic(I.chev,14)}<b>Travail</b><span>${m.l.length} action${m.l.length>1?'s':''}${er?`, <span class="er">${er} en échec</span>`:''}</span><span>${dur(m.b-m.a)}</span></summary><ul>${m.l.slice(-40).map(e=>`<li${/error|fail/.test(e.st||'')?' class="er"':''} title="${raw((e.l||'').slice(0,300))}">${esc(step(e))}</li>`).join('')}</ul></details>`}
case'in':case'out':{const long=m.t.length>420,k=m.k+n+m.h+m.t.length;return`<div class="pm ${m.k==='out'?'out':''}${long?' long':''}${opened.has(k)?' all':''}"><span class="w">${m.k==='in'?'De':'À'} ${who(m.w)}</span>${md(m.t)}${long?`<button class="more" data-more="${raw(k)}">${opened.has(k)?'Réduire':'Tout lire'}</button>`:''}${T1}</div>`}}return''}
const X256=n=>n<16?['#5c5650','#f87171','#34d399','#fbbf24','#60a5fa','#c084fc','#22d3ee','#d6d0c8','#8a837a','#fca5a5','#6ee7b7','#fde68a','#93c5fd','#d8b4fe','#67e8f9','#fff'][n]:n>231?`rgb(${Array(3).fill(8+(n-232)*10)})`:(n-=16,`rgb(${[n/36|0,(n/6|0)%6,n%6].map(v=>v?55+v*40:0)})`);
function ansi(t){let c='',b='',w=0,d=0,o='';for(const p of t.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g,'').replace(/[─━▔▁]{60,}/g,x=>x[0].repeat(94)).replace(/[ \t]+$/gm,'').split(/(\x1b\[[\d;:]*m)/)){const m=p.match(/^\x1b\[([\d;:]*)m$/);if(!m){if(p)o+=c||b||w||d?`<span style="${c?'color:'+c+';':''}${b?'background:'+b+';':''}${w?'font-weight:600;':''}${d?'opacity:.6':''}">${raw(p)}</span>`:raw(p);continue}
const a=m[1].split(/[;:]/).map(Number);for(let i=0;i<a.length;i++){const v=a[i];if(!v){c=b='';w=d=0}else if(v===1)w=1;else if(v===2)d=1;else if(v===22)w=d=0;else if(v===39)c='';else if(v===49)b='';else if(v>=30&&v<38)c=X256(v-30);else if(v>=90&&v<98)c=X256(v-82);else if(v===38||v===48){let q;if(a[i+1]===5){q=X256(a[i+2]);i+=2}else{q=`rgb(${a.slice(i+2,i+5)})`;i+=4}v===38?c=q:b=q}}}return o}
let termT=0,termN='';
async function term(){if(!open?.n||view!=='term'||!isLive)return;const n=open.n,id=A[n].sess.id;try{const r=await fetch('/term/'+id);if(!r.ok)return;const t=(await r.text()).replace(/\n+$/,'');if(open?.n!==n||view!=='term')return;const e=$('.tl');if(!e)return;const end=e.h===undefined||e.scrollHeight-e.scrollTop-e.clientHeight<40;put(e,ansi(t));if(end)e.scrollTop=e.scrollHeight}catch{}}
setInterval(term,1200);
function body(){const c=$('.chat');if(!c)return;const old=$('.th',c),end=!old||old.scrollHeight-old.scrollTop-old.clientHeight<40,top=old?old.scrollTop:0,ae=document.activeElement,foc=ae&&c.contains(ae)&&ae.id==='msg';let h;
if(open.x){const l=open.x,ms=MSG.filter(m=>m.at<=T&&(m.f===l.a&&m.t.includes(l.b)||m.f===l.b&&m.t.includes(l.a)));
h=`<div class="ch"><div>${logo(A[l.a].tool,18)}<b>${l.a}</b><span style="color:var(--ink2)">${ic(I.swap,14)}</span>${logo(A[l.b].tool,18)}<b>${l.b}</b><span class="s" style="--s:var(--ink2)">${l.n} message${l.n>1?'s':''}</span></div><button class="ib" data-x aria-label="Fermer l’échange">${ic(I.x)}</button></div><div class="th">${ms.map(m=>{const o=m.f===l.a,long=m.full.length>420,k='x'+m.at,oth=m.t.filter(t=>t!==l.a&&t!==l.b);return`<div class="pm ${o?'out':''}${long?' long':''}${opened.has(k)?' all':''}"><span class="w">${logo(A[m.f].tool,13)}<b>${m.f}</b>${oth.length?` aussi à ${oth.join(', ')}`:''}${m.task?`<span style="color:var(--warn)">tâche</span>`:''}</span>${md(m.full)}${long?`<button class="more" data-more="${k}">${opened.has(k)?'Réduire':'Tout lire'}</button>`:''}<span class="tm">${hm(m.at)}</span></div>`}).join('')}</div><div class="ft"><div class="row">${[l.a,l.b].map(n=>`<button class="no" data-go="${n}">Ouvrir le chat de ${n}</button>`).join('')}</div></div>`}
else{const n=open.n,a=A[n],p=a.pend;
h=`<div class="ch" style="--s:${col(n)}"><div>${logo(a.tool,16)}<b>${n}</b><span class="s">${ST[a.s][0]}</span></div><div class="seg" role="tablist" aria-label="Vue de la session">${[['fil','Fil','thread'],['term','Terminal','term']].map(([v,l,i])=>`<button role="tab" aria-selected="${view===v}" data-v="${v}">${ic(I[i],13)}${l}</button>`).join('')}</div><button class="ib" data-off="L’ouverture dans un onglet" aria-label="Ouvrir dans un onglet" title="Ouvrir dans un onglet">${ic(I.tab,15)}</button><button class="ib" data-x aria-label="Fermer le chat" title="Fermer (Échap)">${ic(I.x)}</button></div>`;
if(view==='term'){const e=$('.tl.real',c);if(e&&isLive&&termN===n&&a.s!=='gone')return;termN=n;h+=`<div class="tl real">${isLive&&a.s!=='gone'?'':`<span class="d">${a.s==='gone'?'Cette session est fermée : son terminal n’existe plus.':'Le terminal ne se lit qu’en direct. Revenez à « Direct » ou à la vue Fil.'}</span>`}</div>`}
else h+=`<div class="th">${groups(n).map((m,i)=>item(m,i,n)).join('')}${a.s==='work'?`<div class="run"><i class="spin"></i><span>${esc(a.step)}</span></div>`:''}</div><div class="ft">${p?`<div class="dc" style="--k:var(--appr)"><div class="h"><i>Votre accord</i>${n} veut exécuter une commande</div><code>${raw((p.t||'').slice(0,320))}${(p.t||'').length>320?'…':''}</code><div class="row"><button class="go" data-ans="1">Autoriser <kbd>Y</kbd></button><button class="no" data-ans="0">Refuser <kbd>N</kbd></button></div></div>`:''}${a.s==='gone'?'':`<div class="rp"><textarea id="msg" rows="1" aria-label="Répondre à ${n}" placeholder="Répondre à ${n}… (maquette, rien n’est envoyé)">${raw(draft)}</textarea><div class="rb">${logo(a.tool,13)}<span>${MD[a.sess.model]||a.sess.model||TOOL[a.tool]}</span>${a.cx!=null?`<span class="g"><i style="width:${a.cx}%"></i></span><span>${a.cx} %</span>`:''}<span class="br">${raw(a.br)}</span><button class="sd" data-send aria-label="Envoyer" ${draft.trim()?'':'disabled'}>${ic(I.up)}</button></div></div>`}</div>`}
if(c.h===h)return;c.h=h;c.innerHTML=h;const s=$('.th',c);if(s)s.scrollTop=end?s.scrollHeight:top;if(view==='term'&&open.n)term();if(foc){const m=$('#msg');if(m){m.focus();m.setSelectionRange(draft.length,draft.length)}}}
const cw=()=>Math.min(W-24,open?.n&&view==='term'?760:440);
function seat(){const c=$('.chat');if(!c||!open)return;const CW=cw();let p;if(open.n)p=cur[open.n];else{const a=cur[open.x.a],b=cur[open.x.b],[f,l]=a[0]<=b[0]?[a,b]:[b,a],e=scr(l[0],0)[0]+l[3]*Vw.s+22+CW;p=e<=W||scr(f[0],0)[0]<CW+80?l:f}if(!p)return;const R=p[3]+(pack?26:0);
const [ax,ay]=scr(p[0],p[1]),r=R*Vw.s+14,h=Math.min(open.x?520:620,H-82),fr=W-ax-r-8>=CW,fl=ax-r-8>=CW,right=fr&&fl?open.side!=='l':fr||!fl&&W-ax>=ax,x=Math.max(8,Math.min(W-CW-8,right?ax+r:ax-r-CW)),y=Math.max(12,Math.min(H-h-64,ay-h/2));
Object.assign(c.style,{left:x+'px',top:y+'px',width:CW+'px',height:h+'px'});c.style.setProperty('--from',right?'-14px':'14px');
let t=$('.tail');if(!t){t=document.createElement('div');over.append(t)}t.className='tail'+(right?'':' r');const ok=ay>y+16&&ay<y+h-16&&(right?ax<x:ax>x+CW);t.style.display=ok?'':'none';t.style.left=(right?x-7:x+CW-7)+'px';t.style.top=ay-7+'px'}
function near(){if(!open?.n)return;const CW=cw(),p=cur[open.n],[x,y]=scr(p[0],p[1]),r=p[3]*Vw.s+20;let nx=x,ny=y;const a=r+14+CW;if(W-x<a&&x<a)nx=x<W/2?W-a:a;nx=Math.max(r,Math.min(W-r,nx));ny=Math.max(r,Math.min(H-r-60,ny));if(nx!==x||ny!==y){fitted=false;go({s:Vw.s,x:Vw.x+nx-x,y:Vw.y+ny-y})}}
function show(o){const same=o&&open&&(o.n?o.n===open.n:o.x===open.x);$('.chat')?.remove();$('.tail')?.remove();open=same?null:o;if(open){const n=open.n,b=n&&cur[n];let v=0;if(b)for(const l of L){const q=l.a===n?l.b:l.b===n?l.a:null;if(q&&cur[q])v+=(T-l.at<HOT?5:1)*Math.sign(cur[q][0]-b[0])}open.side=v>0?'l':'r'}draft='';hover=null;paint();if(open){const c=document.createElement('section');c.className='chat';c.setAttribute('role','dialog');c.setAttribute('aria-label',open.n?'Chat de '+open.n:'Échange');over.append(c);seat();body();near()}}
function send(){const t=draft.trim();if(!t||!open?.n)return;sentHere.push({n:open.n,t,at:T});draft='';body();const s=$('.th');if(s)s.scrollTop=s.scrollHeight;$('#msg')?.focus();toast(`Maquette : ${open.n} n’a rien reçu.`)}

/* L'apparence */
function props(){const o=[];Z.forEach(([z],i)=>{const [x,y,w,h]=zr(z);[['bambou',x-105,y+60],['erable',x-100,y+h*.62],['lanterne',x+w*.3,y+h+4],['champignons',x+w*.72,y+h+2],...(i?[['bebe',x+w+12,y+40]]:[])].forEach(p=>o.push(p))});$('.props').innerHTML=o.map(([f,x,y])=>`<img alt="" draggable="false" ${pack?'src':'data-src'}="pack/objet-${f}.webp" width="104" height="104" style="left:${x}px;top:${y}px">`).join('')}
function dress(){app.classList.toggle('panda',pack);if(pack)$('.props').querySelectorAll('img').forEach(i=>i.src||(i.src=i.dataset.src))}
function wear(p){if(p===pack)return;pack=p;try{history.replaceState(null,'',p?'#pandas-roux':'#ledge')}catch{}dress();bar();paint();if(open)body()}

/*@MOVE*/
/* Gestes */
app.addEventListener('click',e=>{const q=s=>e.target.closest(s);let b;
if(b=q('[data-off]'))return toast(b.dataset.off+' : hors de cette maquette.');
if(b=q('[data-f]')){filter=filter===b.dataset.f?null:b.dataset.f;bar();paint();return}
if(b=q('[data-zm]')){zoom(Vw.s*(b.dataset.zm>0?1.2:1/1.2));return}
if(q('[data-fit]')){fit();return}
if(q('[data-live]')){live();return}if(q('[data-play]')){play();return}if(b=q('[data-jump]')){jump(+b.dataset.jump);return}if(q('[data-speed]')){speed=speed===10?60:speed===60?1:10;time();return}
if(q('.tl-bar'))return;if(b=q('[data-fx]')){FX.v=localStorage.fx=b.dataset.fx;demo();return}if(b=q('[data-do]')){act(b.dataset.do);return}if(q('.demo,.edit'))return;
if(b=q('[data-pack]')){wear(!!b.dataset.pack);demo();return}
if(q('[data-still]')){still=!still;app.classList.toggle('still',still);bar();return}
if(q('[data-full]')){full=!full;app.classList.toggle('full',full);bar();size();return}
if(b=q('.chat')){let k;if(q('[data-x]'))show(null);else if(k=q('[data-v]')){view=k.dataset.v;body();seat();near();$('#msg')?.focus()}else if(k=q('[data-go]'))show({n:k.dataset.go});else if(k=q('[data-more]')){const d=k.dataset.more;opened.has(d)?opened.delete(d):opened.add(d);const t=$('.th').scrollTop;body();$('.th').scrollTop=t}else if(q('[data-ans]'))toast('Maquette : la vraie session n’est pas touchée.');else if(q('[data-send]'))send();return}
if(b=q('.ag')){show({n:b.dataset.n});return}
if(b=q('.chip')){show({x:L.find(l=>l.k===b.dataset.l)});return}
if(q('.stage')&&open)show(null)});
app.addEventListener('toggle',e=>{const k=e.target.dataset?.k;if(k)e.target.open?opened.add(k):opened.delete(k)},true);
world.addEventListener('pointerover',e=>{if(e.pointerType!=='mouse'||g0)return;const n=e.target.closest('.ag')?.dataset.n||null;if(n!==hover){hover=n;paint()}});world.addEventListener('pointerleave',()=>{if(hover){hover=null;paint()}});
stage.addEventListener('pointerover',e=>{if(hover&&!e.target.closest('.ag,.chip')){hover=null;paint()}});
DM.addEventListener('change',e=>{if(e.target.matches('[data-book]')){const k=e.target.value;if(BOOK[k]){book=k;anims=BOOK[k].a;TX.value=js(anims);tell([])}demo();return}if(e.target.matches('select')){FX[e.target.matches('[data-b]')?'b':'n']=e.target.value;demo()}});
TR.addEventListener('input',()=>{playing=false;const k=TR.value/1000;k>.998?live():seek(first+k*(nowT()-first))});
app.addEventListener('input',e=>{if(e.target.id!=='msg')return;draft=e.target.value;const s=$('.sd');if(s)s.disabled=!draft.trim();e.target.style.height='24px';e.target.style.height=Math.min(110,e.target.scrollHeight)+'px'});
addEventListener('keydown',e=>{const typing=/TEXTAREA|INPUT/.test(e.target.tagName),mod=e.ctrlKey||e.metaKey||e.altKey;if(e.key==='Escape'){if(open){const n=open.n;show(null);if(n)$('button',el[n])?.focus()}else if(full)$('[data-full]').click()}
else if(e.key==='Enter'&&typing&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}
else if(typing||mod||e.target.matches('select'))return;else if(/^[+=\-0]$/.test(e.key)){e.key==='0'?fit():zoom(Vw.s*(e.key==='-'?1/1.2:1.2))}
else if(e.key===' '&&!/BUTTON|SUMMARY/.test(e.target.tagName)){e.preventDefault();play()}else if(/^Arrow(Left|Right)$/.test(e.key)&&e.target!==TR){e.preventDefault();jump(e.key==='ArrowRight'?1:-1)}});
addEventListener('resize',()=>ready&&size());
self.__seek=t=>{playing=false;seek(t)};self.__st=()=>({T,isLive,playing,names:[...names],msg:MSG.length,first,links:L.length,vw:{...Vw},A});self.__fx=()=>({fx:document.querySelectorAll('.fx').length,bye:document.querySelectorAll('.bye').length,fade:fade.size,q:FXQ.length,busy:names.filter(n=>el[n].busy).length,an:document.getAnimations().filter(a=>!a.animationName&&a.playState==='running').length});self.__zoom=(s,a)=>zoom(s,a,true);self.__msgs=()=>MSG.map(m=>[m.at,m.f,m.t]);
over.insertAdjacentHTML('beforeend','<div class="wait0">Lecture de vos sessions…</div>');
dress();poll();
