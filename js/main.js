(()=>{
'use strict';

/* Forced-colours users get the plain HTML menu: a canvas can't honour
   their palette. Everyone else gets the show. */
if(matchMedia('(forced-colors: active)').matches)return;
document.documentElement.classList.add('js');

/* ───────────────────────── helpers / env ───────────────────────── */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const fine=matchMedia('(pointer:fine)').matches;
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAU=Math.PI*2;
const lerp=(a,b,t)=>a+(b-a)*t;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rand=(a,b)=>a+Math.random()*(b-a);
const pad2=n=>String(n).padStart(2,'0');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const css=v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const W={x:innerWidth,y:innerHeight};

const INK=css('--ink'), PURP=css('--purp'), ANTI=css('--anti');
const DISP=css('--disp'), MONO=css('--mono');

/* ───────────────────────── element refs ───────────────────────── */
const nav=$('#menu'), links=$$('.menu-link');
const ring=$('#curRing'), dot=$('#curDot');
const wipe=$('#wipe'), wPurp=$('#wPurp'), wInk=$('#wInk');
const wLab=$('#wLab'), wName=$('#wName'), wInfo=$('#wInfo'), wSub=$('#wSub');

/* ───────────────────────── state ───────────────────────── */
let ready=false;                  // true once the rows are measured and laid out
let hot=-1, hotByKey=false, busyWipe=false;
let px=W.x/2, py=W.y*.42, lastMove=-1e9, now=0;
let gx=px, gy=py;                 // lens centre: cursor when active, wanderer when idle
let lensR=0, lensOn=RM;           // the lens opens once the rows have landed
let cdx=px, cdy=py, crx=px, cry=py;

/* ───────────────────────── audio (off until toggled) ───────────────────────── */
let AC=null, sndOn=false, lastTick=0;
function ac(){
  if(!AC){const C=window.AudioContext||window.webkitAudioContext; if(C)AC=new C;}
  if(AC&&AC.state==='suspended')AC.resume();
  return AC;
}
function tick(){
  if(!sndOn||!ac())return;
  const t=AC.currentTime; if(t-lastTick<.05)return; lastTick=t;
  const o=AC.createOscillator(),g=AC.createGain();
  o.type='square'; o.frequency.value=rand(1400,2400);
  g.gain.setValueAtTime(.035,t); g.gain.exponentialRampToValueAtTime(.0001,t+.06);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t+.07);
}
function thunk(){
  if(!sndOn||!ac())return;
  const t=AC.currentTime;
  const o=AC.createOscillator(),g=AC.createGain();
  o.type='square';
  o.frequency.setValueAtTime(150,t);
  o.frequency.exponentialRampToValueAtTime(46,t+.22);
  g.gain.setValueAtTime(.16,t); g.gain.exponentialRampToValueAtTime(.0001,t+.26);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t+.3);
  const o2=AC.createOscillator(),g2=AC.createGain();
  o2.type='sawtooth'; o2.frequency.value=rand(700,900);
  g2.gain.setValueAtTime(.05,t); g2.gain.exponentialRampToValueAtTime(.0001,t+.09);
  o2.connect(g2).connect(AC.destination); o2.start(t); o2.stop(t+.1);
}
$('#snd').addEventListener('click',e=>{
  sndOn=!sndOn;
  e.currentTarget.textContent=sndOn?'SND:ON':'SND:OFF';
  e.currentTarget.setAttribute('aria-pressed',String(sndOn));
  if(sndOn){ac();tick();}
});

/* ───────────────────────── canvas ───────────────────────── */
const cv=$('#fx'), ctx=cv.getContext('2d');
let DPR=1;
function sizeCanvas(){
  DPR=Math.min(devicePixelRatio||1,2);
  cv.width=W.x*DPR; cv.height=W.y*DPR;
  cv.style.width=W.x+'px'; cv.style.height=W.y+'px';
  ctx.setTransform(DPR,0,0,DPR,0,0);
}

/* ───────────────────────── rows ─────────────────────────
   Every title is stretched to the full width of the page. Rows share
   the height between them; the hot one swells and crushes the rest. */
const FS=300, GAP=8;              // font size letters are measured at, px between rows
let CAP=FS*.8;                    // cap height at FS, measured once the font is in
const box={l:0,t:0,w:1,h:1};      // the area the rows fill
const rows=links.map((a,i)=>{
  const info=a.querySelector('.info'), label=a.querySelector('.name').textContent.trim();
  a.draggable=false;
  return {a,i,label,text:label.toUpperCase(),
    info:info?info.textContent.trim():'',
    host:a.hostname.replace(/^www\./,''),
    letters:[],natW:1,
    ty:0,th:0,                    // target top + height (also where the real <a> sits)
    h:0,v:0,y:0,                  // sprung height, its velocity, resulting top
    bl:0,br:0,                    // purple band: left + right edge, 0..1
    focus:0,                      // how much the lens is looking at this row
    glitch:0};                    // timestamp the current glitch ends
});

function measureType(){
  ctx.save();
  ctx.font='900 '+FS+'px '+DISP;
  CAP=ctx.measureText('H').actualBoundingBoxAscent;
  for(const r of rows){
    const m=ctx.measureText(r.text), inkL=-m.actualBoundingBoxLeft, inkR=m.actualBoundingBoxRight;
    // kerned origin of each letter
    const org=[...r.text].map((ch,j)=>ctx.measureText(r.text.slice(0,j+1)).width-ctx.measureText(ch).width);
    r.natW=inkR-inkL;
    r.letters=[...r.text].map((ch,j)=>{
      const from=j?org[j]:inkL, to=j<org.length-1?org[j+1]:inkR;
      return {ch,cell:to-from,ox:org[j]-from,mid:((from+to)/2-inkL)/r.natW,
        x:0,y:0,r:0,ph:rand(0,TAU), cx:0,cy:0,sx:1,sy:1};
    });
  }
  ctx.restore();
}

function layout(){
  const n=rows.length, H=box.h-GAP*(n-1);
  let hs;
  if(hot<0||RM){                  // at rest: short words stand tall, long ones lie flat
    const w=rows.map(r=>1/r.natW), sum=w.reduce((a,b)=>a+b,0);
    hs=w.map(v=>v/sum*H);
  }else{
    const small=Math.min(H/n,Math.max(26,H*.34/Math.max(1,n-1)));
    hs=rows.map((_,i)=>i===hot?H-small*(n-1):small);
  }
  let y=box.t;
  rows.forEach((r,i)=>{
    r.ty=y; r.th=hs[i]; y+=hs[i]+GAP;
    r.a.style.top=(r.ty-box.t)+'px'; r.a.style.height=r.th+'px';
    if(RM){r.h=r.th;r.y=r.ty;}
  });
}
function measureBox(){
  const b=nav.getBoundingClientRect();
  box.l=b.left; box.t=b.top; box.w=b.width; box.h=b.height-GAP;
}

function setHot(i,byKey=false){
  if(!ready)return;
  hotByKey=byKey&&i>=0;
  if(i===hot)return;
  hot=i;
  ring.classList.toggle('lock',i>=0&&!byKey);
  layout();
  if(i>=0){impulse(rows[i]);tick();}
  if(RM)render();
}
/* Rows are hit-tested against their target layout, not the one mid-spring,
   so the row under the cursor can't flicker while everything moves. */
function rowAt(x,y){
  if(!ready)return -1;
  if(x<box.l-20||x>box.l+box.w+20||y<box.t-GAP/2)return -1;
  return rows.findIndex(r=>y>=r.ty-GAP/2&&y<r.ty+r.th+GAP/2);
}

/* position every letter of a row for this frame */
function placeLetters(r,k){
  const isHot=r.i===hot, amt=clamp(r.br-r.bl,0,1);
  const pad=Math.min(16,r.h*.05)*amt;
  const x0=box.l+pad, w=box.w-pad*2, y0=r.y+pad, h=Math.max(.01,r.h-pad*2);
  // letters nearest the cursor widen, the rest give way; total width never changes
  const sig=Math.max(140,box.w*.16);
  let sum=0;
  for(const L of r.letters){
    const d=(x0+L.mid*w-gx)/sig;
    L.m=1+(RM?0:.32)*amt*Math.exp(-d*d);
    sum+=L.cell*L.m;
  }
  const S=w/sum, R=fine?210:150;
  let x=x0;
  for(const L of r.letters){
    const cw=L.cell*L.m*S;
    L.sx=L.m*S; L.sy=h/CAP;
    L.cx=x+cw/2; L.cy=y0+h/2; L.hw=cw/2;
    x+=cw;
    if(RM)continue;
    let tx=0,ty=0,rt=0;
    const dx=L.cx-gx, dy=L.cy-gy, d=Math.hypot(dx,dy)||1;
    if(d<R&&lensOn){
      const f=(1-d/R)**2, p=isHot?8:clamp(L.hw*.45,5,20);
      tx=dx/d*f*p; ty=dy/d*f*p; rt=isHot?0:f*.07*Math.sign(dx||1);
    }
    tx+=Math.sin(now*.0011+L.ph)*1.1;
    ty+=Math.cos(now*.0009+L.ph)*1.1;
    const e=1-Math.pow(.86,k);
    L.x=lerp(L.x,tx,e); L.y=lerp(L.y,ty,e); L.r=lerp(L.r,rt,e);
  }
}
function paintLetter(L,dx){
  if(L.ch===' ')return;
  ctx.save();
  ctx.translate(L.cx+L.x+dx,L.cy+L.y);
  if(L.r)ctx.rotate(L.r);
  ctx.scale(L.sx,L.sy);
  ctx.fillText(L.ch,L.ox-L.cell/2,CAP/2);
  ctx.restore();
}
function paintRow(r,color,dx=0){
  ctx.fillStyle=color;
  for(const L of r.letters)paintLetter(L,dx);
}
/* torn-edged purple band; sweeps in from the left, leaves to the right */
function bandPath(r){
  const x=box.l+box.w*r.bl, w=box.w*(r.br-r.bl), y=r.y, h=r.h, j=Math.min(9,h*.08);
  ctx.beginPath();
  ctx.moveTo(x,y+j); ctx.lineTo(x+j*2,y); ctx.lineTo(x+w,y+j*.5);
  ctx.lineTo(x+w-j,y+h*.86); ctx.lineTo(x+w,y+h); ctx.lineTo(x+j,y+h-j*.6);
  ctx.closePath();
}
function drawRows(){
  ctx.font='900 '+FS+'px '+DISP;
  for(const r of rows){
    const lit=r.br-r.bl>.002;
    if(r.br-r.bl<.998)paintRow(r,INK);
    if(lit){
      ctx.save(); bandPath(r); ctx.clip();
      ctx.fillStyle=PURP; ctx.fillRect(box.l,r.y,box.w,r.h);
      paintRow(r,'#fff'); ctx.restore();
    }
    if(!RM)drawGlitch(r,lit);
  }
}
/* sliced echoes of a row: often on the hot one, now and then on the others */
const SLICES=[[.08,.34,-9],[.64,.3,8],[.34,.28,-5]];
function drawGlitch(r,lit){
  let s=-1;
  const beat=(now%1250)/1250;
  if(r.i===hot&&beat>.88)s=Math.floor((beat-.88)/.04);
  else if(r.glitch>now)s=Math.floor((r.glitch-now)/90)%4;
  const c=SLICES[s]; if(!c)return;
  ctx.save(); ctx.beginPath();
  ctx.rect(box.l-14,r.y+r.h*c[0],box.w+28,r.h*c[1]); ctx.clip();
  if(lit){ctx.fillStyle=PURP;ctx.fillRect(box.l,r.y,box.w,r.h);}
  else ctx.clearRect(box.l-14,r.y,box.w+28,r.h);
  paintRow(r,lit?INK:PURP,c[2]); paintRow(r,lit?'#fff':INK,-c[2]*.4);
  ctx.restore();
}

/* ───────────────────────── particle field ───────────────────────── */
const P=[];   // ambient drifters
const SH=[];  // click shards
function newP(){
  const t=Math.random();
  return {x:rand(0,W.x),y:rand(box.t-20,W.y),vx:rand(-.25,.25),vy:rand(-.25,.25),
    s:rand(2,6.5),a:rand(0,TAU),va:rand(-.02,.02),z:rand(-6,12),
    kind: t<.8?'sq' : t<.94?'osq' : 'pl'};
}
function seed(){
  P.length=0;
  if(RM)return;
  const n=clamp(Math.round(W.x*W.y/19000),30,100);
  for(let i=0;i<n;i++)P.push(newP());
}
function burst(x,y,n=34){
  if(RM)return;
  for(let i=0;i<n;i++){
    const a=rand(0,TAU), sp=rand(3,11);
    SH.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,life:1,
      s:rand(4,14),w:rand(1.5,3),hue:Math.random()<.45});
  }
}
function impulse(r){
  const X=W.x/2, Y=r.ty+r.th/2;
  for(const p of P){
    const dx=p.x-X, dy=p.y-Y, d=Math.hypot(dx,dy)||1;
    if(d<420){const f=(1-d/420)*5; p.vx+=dx/d*f; p.vy+=dy/d*f;}
  }
}
function moveParticles(k){
  const drag=Math.pow(.985,k);
  for(const p of P){
    const dx=p.x-gx, dy=p.y-gy, d=Math.hypot(dx,dy)||1;
    if(d<130){           // hard repulsion at the core
      const f=(1-d/130)*.9*k; p.vx+=dx/d*f; p.vy+=dy/d*f;
    }else if(d<380){     // slow orbital pull further out
      const f=(1-d/380)*.05*k;
      p.vx+=-dy/d*f - dx/d*f*.35;
      p.vy+= dx/d*f - dy/d*f*.35;
    }
    p.vx*=drag; p.vy*=drag; p.x+=p.vx*k; p.y+=p.vy*k; p.a+=p.va*k;
    if(p.x<-20)p.x=W.x+20; if(p.x>W.x+20)p.x=-20;
    if(p.y<box.t-20)p.y=W.y+20; if(p.y>W.y+20)p.y=box.t-20;
  }
  const sd=Math.pow(.92,k);
  for(let i=SH.length-1;i>=0;i--){
    const s=SH[i]; s.life-=.024*k;
    if(s.life<=0){SH.splice(i,1);continue;}
    s.x+=s.vx*k; s.y+=s.vy*k; s.vx*=sd; s.vy*=sd;
  }
}
function paintParticle(p,color,dx=0,scale=1){
  const s=p.s*scale;
  ctx.save(); ctx.translate(p.x+dx,p.y); ctx.rotate(p.a);
  ctx.fillStyle=ctx.strokeStyle=color;
  if(p.kind==='sq')ctx.fillRect(-s/2,-s/2,s,s);
  else if(p.kind==='osq'){ctx.lineWidth=1.2;ctx.strokeRect(-s/2,-s/2,s,s);}
  else{ctx.lineWidth=1.4;ctx.beginPath();
    ctx.moveTo(-s/1.4,0);ctx.lineTo(s/1.4,0);ctx.moveTo(0,-s/1.4);ctx.lineTo(0,s/1.4);ctx.stroke();}
  ctx.restore();
}
function drawParticles(){
  // xor: ink on paper, but a hole punched through anything already inked
  ctx.save(); ctx.globalCompositeOperation='xor';
  ctx.beginPath(); ctx.rect(0,box.t-5,W.x,W.y); ctx.clip();   // keep the header legible
  for(const p of P)paintParticle(p,INK);
  ctx.restore();
  for(const s of SH){
    ctx.save(); ctx.translate(s.x,s.y); ctx.rotate(Math.atan2(s.vy,s.vx));
    ctx.globalAlpha=Math.min(1,s.life*1.4);
    ctx.fillStyle=s.hue?PURP:INK;
    ctx.fillRect(0,-s.w/2,s.s+s.life*10,s.w);
    ctx.restore();
  }
}

/* ───────────────────────── the lens ─────────────────────────
   Inside the disc the same page is drawn again in stereo: one purple
   copy, one green, pulled apart by depth. The two colours are exact
   complements, so where the copies agree they add up to white. */
const lensSize=()=>clamp(Math.min(W.x,W.y)*.25,96,230);
function drawLens(){
  if(lensR<1)return;
  const scale=lensSize()/215;
  ctx.save();
  ctx.beginPath(); ctx.arc(gx,gy,lensR,0,TAU); ctx.clip();
  ctx.fillStyle='#000'; ctx.fillRect(gx-lensR,gy-lensR,lensR*2,lensR*2);
  ctx.globalCompositeOperation='lighter';
  ctx.font='900 '+FS+'px '+DISP;
  for(const [color,eye] of [[PURP,-1],[ANTI,1]]){
    for(const r of rows){
      if(r.y>gy+lensR||r.y+r.h<gy-lensR)continue;
      ctx.globalAlpha=.3+.7*r.focus; ctx.fillStyle=color;
      for(const L of r.letters){
        if(Math.abs(L.cx-gx)>lensR+L.hw+20)continue;
        // the focused row bulges towards you, the others sink back
        const d=(L.cx-gx)/lensR, z=lerp(-2.5,4+6*Math.exp(-d*d),r.focus);
        paintLetter(L,eye*z*scale);
      }
    }
    ctx.globalAlpha=1;
    for(const p of P)
      if(Math.hypot(p.x-gx,p.y-gy)<lensR+20)paintParticle(p,color,eye*p.z*.5*scale,1+p.z*.05);
  }
  ctx.restore();
  drawCaption();
}
/* subtitles: which project this is and where it leads */
const cap={row:-1,t0:0,lines:[],w:0,lh:0,fs:0};
function wrap(text,max){
  const out=[]; let line='';
  for(const word of text.split(/\s+/).filter(Boolean)){
    const next=line?line+' '+word:word;
    if(line&&ctx.measureText(next).width>max){out.push(line);line=word;}
    else line=next;
  }
  if(line)out.push(line);
  return out;
}
// narrow the block as far as it goes without adding a line, so no word is left stranded
function balance(text,max){
  let best=wrap(text,max);
  for(let m=max-8;m>max*.4;m-=8){
    const t=wrap(text,m);
    if(t.length>best.length)break;
    best=t;
  }
  return best;
}
function setCaption(i){
  const r=rows[i], R=lensSize();
  cap.row=i; cap.t0=now;
  cap.fs=R>150?15:12; cap.lh=Math.round(cap.fs*1.65);
  ctx.font='700 '+cap.fs+'px '+MONO;
  cap.lines=[{s:pad2(i+1)+' /// '+r.host,tag:true}]
    .concat(balance(r.info,R*1.5).map(s=>({s})));
  for(const l of cap.lines)l.w=ctx.measureText(l.s).width+14;
  cap.w=Math.max(...cap.lines.map(l=>l.w));
}
function drawCaption(){
  const i=rows.findIndex(r=>r.focus>.5);
  if(i<0||lensR<lensSize()*.8){cap.row=-1;return;}
  if(i!==cap.row)setCaption(i);
  const bh=cap.lines.length*cap.lh;
  const x=clamp(gx-cap.w/2,box.l+8,Math.max(box.l+8,box.l+box.w-cap.w-8));
  // under the cursor with a mouse, above the finger on touch
  let y=fine?gy+34:gy-bh-6;
  if(RM){ // the lens is parked on the title, so sit just below it (or above the last one)
    const r=rows[i]; y=r.y+r.h+6;
    if(y+bh>box.t+box.h)y=r.y-bh-6;
  }
  y=clamp(y,box.t+6,box.t+box.h-bh-6);
  let chars=RM?1e9:(now-cap.t0)*.11;
  ctx.save();
  ctx.font='700 '+cap.fs+'px '+MONO; ctx.textBaseline='middle';
  cap.lines.forEach((l,n)=>{
    if(chars<=0)return;
    const s=l.s.slice(0,Math.ceil(chars)); chars-=l.s.length;
    const w=s.length===l.s.length?l.w:ctx.measureText(s).width+14;
    ctx.fillStyle=l.tag?ANTI:'#000'; ctx.fillRect(x,y+n*cap.lh,w,cap.lh+.5);
    ctx.fillStyle=l.tag?'#000':'#fff'; ctx.fillText(s,x+7,y+(n+.5)*cap.lh+1);
  });
  ctx.restore();
}

/* ───────────────────────── star wipe ───────────────────────── */
const EXPO='cubic-bezier(.85,0,.16,1)', POP='cubic-bezier(.3,1.5,.5,1)';
const HOLD=fine?450:1300;         // touch has no hover, so give the description time to be read
let skipHold=null, wipeRun=0;
function starPath(cxp,cyp,jit,R){
  const n=jit.length, pts=[];
  for(let i=0;i<n;i++){
    const ang=-Math.PI/2 + i*TAU/n + (i%2?.06:-.04);
    pts.push((cxp+Math.cos(ang)*R*jit[i]).toFixed(1)+'px '+(cyp+Math.sin(ang)*R*jit[i]).toFixed(1)+'px');
  }
  return 'polygon('+pts.join(',')+')';
}
// shrink the wipe title so a long unbreakable word fits the width on one line
function fitName(){
  wName.style.fontSize='';                       // reset to the CSS-defined size
  const cs=getComputedStyle(wLab);
  const avail=wLab.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
  const w=wName.scrollWidth;
  if(w>avail){
    const cur=parseFloat(getComputedStyle(wName).fontSize);
    wName.style.fontSize=(cur*avail/w*.92)+'px'; // .92 leaves room for the skew/rotate
  }
}
/* The wipe's animations hold their last frame, so they must be cancelled
   or the next wipe starts out already black. */
function resetWipe(){
  wipeRun++; skipHold=null;
  wipe.getAnimations({subtree:true}).forEach(a=>{if(!(a instanceof CSSAnimation))a.cancel();});
  wipe.style.display='none'; wPurp.style.display='';
  wPurp.style.clipPath=wInk.style.clipPath='';
  busyWipe=false;
}
const hold=ms=>Promise.race([wait(ms),new Promise(r=>{skipHold=r;})]);
wipe.addEventListener('click',()=>{if(skipHold)skipHold();});
addEventListener('keydown',e=>{
  if(!busyWipe)return;
  if(e.key==='Escape')resetWipe();
  else if((e.key==='Enter'||e.key===' ')&&!e.repeat){e.preventDefault();if(skipHold)skipHold();}
});

async function launchWipe(x,y,r){
  if(busyWipe)return;
  resetWipe(); busyWipe=true;
  const run=wipeRun, gone=()=>run!==wipeRun;     // true once this wipe was reset
  setHot(-1);
  thunk(); burst(x,y,38);
  const raw=r.a.getAttribute('href'), real=raw&&raw!=='#';
  wName.textContent=r.text; wInfo.textContent=r.info;
  wSub.textContent='NODE '+pad2(r.i+1)+' /// '+(real?'ESTABLISHING LINK':'NODE PENDING');
  const leave=()=>{location.href=r.a.href;};

  if(RM){ // calm fallback: plain fade
    wPurp.style.display='none'; wInk.style.clipPath='none';
    wipe.style.display='block';
    fitName();
    wInk.animate({opacity:[0,1]},{duration:160,fill:'forwards'});
    wLab.animate({opacity:[0,1]},{duration:160,fill:'forwards'});
    await hold(160+HOLD);
    if(gone())return;
    if(real)leave(); else resetWipe();
    return;
  }

  document.body.animate(
    [{transform:'translate(0,0)'},{transform:'translate(4px,-3px)'},
     {transform:'translate(-4px,3px)'},{transform:'translate(2px,2px)'},
     {transform:'translate(0,0)'}],
    {duration:200,easing:'linear'});

  const n=26, jit=[];
  for(let i=0;i<n;i++)jit.push(i%2?rand(.4,.62):rand(.85,1.12));
  const R=Math.hypot(Math.max(x,W.x-x),Math.max(y,W.y-y))*2.6;
  const pS=starPath(x,y,jit,12), pB=starPath(x,y,jit,R);
  wPurp.style.clipPath=pS; wInk.style.clipPath=pS;
  wipe.style.display='block';
  fitName();

  wPurp.animate({clipPath:[pS,pB]},{duration:460,easing:EXPO,fill:'forwards'});
  wInk.animate({clipPath:[pS,pB]},{duration:460,delay:80,easing:EXPO,fill:'forwards'});
  wLab.animate([{opacity:0},{opacity:1}],{duration:120,delay:380,fill:'forwards'});
  wName.animate(
    [{transform:'skewX(-8deg) rotate(-3.5deg) scale(1.45)',letterSpacing:'.3em'},
     {transform:'skewX(-8deg) rotate(-3.5deg) scale(1)',letterSpacing:'.005em'}],
    {duration:420,delay:380,easing:POP,fill:'both'});
  await hold(540+HOLD);
  if(gone())return;
  if(real){leave();return;}

  wLab.animate({opacity:[1,0]},{duration:140,fill:'forwards'});
  wInk.animate({clipPath:[pB,pS]},{duration:430,easing:EXPO,fill:'forwards'});
  wPurp.animate({clipPath:[pB,pS]},{duration:430,delay:90,easing:EXPO,fill:'forwards'});
  await wait(560);
  if(gone())return;
  resetWipe();
  burst(x,y,16);
}

/* ───────────────────────── links ───────────────────────── */
rows.forEach(r=>{
  r.a.addEventListener('focus',()=>{
    if(!busyWipe&&r.a.matches(':focus-visible'))setHot(r.i,true);
  });
  r.a.addEventListener('blur',()=>{if(hotByKey)setHot(-1);});
  r.a.addEventListener('click',e=>{
    // new tab / new window / download clicks belong to the browser
    if(e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    e.preventDefault();
    const x=e.clientX||box.l+box.w/2, y=e.clientY||r.ty+r.th/2;
    launchWipe(x,y,r);
  });
});

/* ───────────────────────── pointer ───────────────────────── */
function point(e){
  px=e.clientX; py=e.clientY; lastMove=now;
  if(busyWipe)return;
  const el=e.target instanceof Element?e.target:null;
  setHot(el&&el.closest('.hud a,.hud button')?-1:rowAt(px,py));
}
addEventListener('pointermove',point,{passive:true});
addEventListener('pointerdown',e=>{
  clearTimeout(goT);
  point(e);
  if(!busyWipe&&!e.target.closest('a,button')){burst(px,py,12);tick();}
},{passive:true});
let goT=0;
const letGo=()=>{if(!hotByKey)setHot(-1);};
document.documentElement.addEventListener('pointerleave',e=>{
  if(e.pointerType==='mouse'){lastMove=-1e9;letGo();}
});
// a lifted finger keeps its row open briefly, so the tap lands where it was aimed
for(const ev of ['pointerup','pointercancel'])
  addEventListener(ev,e=>{if(e.pointerType!=='mouse'){clearTimeout(goT);goT=setTimeout(letGo,350);}},{passive:true});

/* ───────────────────────── main loop ───────────────────────── */
const HALF=1000/120;
function springRows(dt){
  // fixed small steps keep the bounce identical at any refresh rate
  for(let left=dt;left>0;left-=HALF){
    const s=Math.min(left,HALF)/1000;
    for(const r of rows){
      r.v+=((r.th-r.h)*260-r.v*21)*s;
      r.h+=r.v*s;
    }
  }
  let y=box.t;
  for(const r of rows){r.y=y; y+=Math.max(0,r.h)+GAP;}
}
function render(k=1){
  const at=rows.findIndex(r=>gy<r.y+r.h+GAP/2);
  rows.forEach((r,i)=>{
    const look=(hot>=0?hot:at)===i?1:0, on=i===hot;
    if(RM){r.bl=0;r.br=on?1:0;r.focus=look;}
    else{
      const e=1-Math.pow(.76,k);
      if(on){r.bl=lerp(r.bl,0,e);r.br=lerp(r.br,1,e);}
      else if(r.br){
        r.bl=lerp(r.bl,1.02,e);
        if(r.bl>=r.br-.004)r.bl=r.br=0;
      }
      r.focus=lerp(r.focus,look,1-Math.pow(.8,k));
    }
    placeLetters(r,k);
  });
  if(RM){
    lensR=hot>=0?lensSize():0;
    if(hot>=0){gx=box.l+box.w/2; gy=rows[hot].y+rows[hot].h/2;}
  }
  ctx.clearRect(0,0,W.x,W.y);
  drawRows(); drawParticles(); drawLens();
}
function step(t){
  const dt=Math.min(50,t-now||16.7), k=dt/(1000/60);   // k = 1 at 60Hz
  now=t;
  const wander = hot<0 && (lastMove<0 || now-lastMove>(fine?2400:1300));
  let tx=px,ty=py;
  if(hotByKey&&hot>=0){tx=box.l+box.w*.5; ty=rows[hot].ty+rows[hot].th/2;}
  else if(wander){ // autonomous drift: keeps the page alive on mobile & idle desktops
    tx=W.x*(.5 +.34*Math.sin(t*.00031)+.13*Math.sin(t*.00057+2.1));
    ty=W.y*(.48+.27*Math.sin(t*.00041+1.2)+.12*Math.sin(t*.00067+4));
  }
  const g=1-Math.pow(wander?.965:.8,k);
  gx=lerp(gx,tx,g); gy=lerp(gy,ty,g);
  lensR=lerp(lensR,lensOn?lensSize():0,1-Math.pow(.88,k));

  if(fine){
    const a=1-Math.pow(.45,k), b=1-Math.pow(.78,k);
    cdx=lerp(cdx,px,a); cdy=lerp(cdy,py,a);
    crx=lerp(crx,px,b); cry=lerp(cry,py,b);
    dot.style.transform='translate('+cdx+'px,'+cdy+'px) translate(-50%,-50%)';
    ring.style.transform='translate('+crx+'px,'+cry+'px) translate(-50%,-50%) rotate('+(t*.04%360)+'deg)';
  }

  springRows(dt);
  moveParticles(k);
  render(k);
  requestAnimationFrame(step);
}

/* ───────────────────────── furniture ───────────────────────── */
$('#hudl').textContent='SYS//LINK.INDEX_v'+links.length+'.0';
const msg=' WELCOME TO THE INDEX /// SELECT A NODE /// SIGNAL:STRONG /// REALITY:OPTIONAL /// ALL SYSTEMS NOMINAL /// © 1991 → PRESENT ///';
$('#tin').innerHTML=msg.split('///').join('<b>///</b>').repeat(3);

const clk=$('#clock');
function clockTick(){
  const d=new Date();
  clk.textContent=[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad2).join(':');
}
clockTick(); setInterval(clockTick,1000);

if(!RM){
  (function autoGlitch(){
    setTimeout(()=>{
      const r=rows[Math.floor(Math.random()*rows.length)];
      if(r.i!==hot&&!busyWipe)r.glitch=now+600;
      autoGlitch();
    },rand(2600,6200));
  })();
}

/* When the user navigates back, the browser may restore this page from its
   back/forward cache frozen on the final wipe frame. Start fresh instead. */
addEventListener('pageshow',e=>{
  if(!e.persisted)return;
  resetWipe(); setHot(-1); lastMove=-1e9;
});

/* ───────────────────────── init / resize ───────────────────────── */
function refit(){
  if(!ready)return;
  W.x=innerWidth; W.y=innerHeight;
  sizeCanvas(); measureBox(); layout(); cap.row=-1;
  if(RM)render();
}
let rzT=0;
addEventListener('resize',()=>{clearTimeout(rzT);rzT=setTimeout(()=>{refit();seed();},150);});

(async()=>{
  // the rows are measured from the real font, so wait for it (but not forever)
  const fonts=document.fonts.load('900 100px '+DISP).catch(()=>{});
  document.fonts.load('700 15px '+MONO).then(()=>{cap.row=-1;if(RM&&ready)render();}).catch(()=>{});
  await Promise.race([fonts,wait(2500)]);
  measureType(); ready=true; refit(); seed();
  fonts.then(()=>{measureType();refit();});
  if(RM)return;
  setTimeout(()=>{lensOn=true;},650);
  requestAnimationFrame(t=>{now=t;step(t);});
})();

})();
