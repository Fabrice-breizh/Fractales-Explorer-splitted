// Wire all controls, navigation and keyboard shortcuts
// ── Shared red target for wheel and +/- zoom (mobile + desktop) ─────────────────
let zoomAnchor=null;
let zoomAnchorScreen=null;
let zoomHintTimer=null;
let mouseDownPos=null;
let mouseMovedDuringDrag=false;
let suppressNextAnchorClick=false;
let sidebarTransitioning=false;
function pulseZoomButtons(){
  if(zoomHintTimer)clearTimeout(zoomHintTimer);
  ['zoomInBtn','zoomOutBtn'].forEach(id=>{
    const btn=$(id);
    btn.classList.remove('hint-blink');
    void btn.offsetWidth;
    btn.classList.add('hint-blink');
  });
  zoomHintTimer=setTimeout(()=>{
    ['zoomInBtn','zoomOutBtn'].forEach(id=>$(id).classList.remove('hint-blink'));
  },3000);
}
function renderZoomAnchor(clientX,clientY,{animate=true}={}){
  zoomAnchorScreen={x:clientX,y:clientY};
  const el=$('zoomTarget');
  // In 3D mode: use gl3canvas as the reference
  const refCanvas=document.body.classList.contains('mode3d')&&gl3canvas?gl3canvas:canvas;
  const r=refCanvas.getBoundingClientRect();
  el.style.left=(clientX-r.left)+'px';
  el.style.top=(clientY-r.top)+'px';
  el.style.display='';
  el.classList.remove('gone','shrink');
  if(animate){
    void el.offsetWidth;
    el.classList.add('shrink');
  }
}
function positionZoomAnchorAtCenter(animate=false){
  if(!zoomAnchor)return;
  const r=canvas.getBoundingClientRect();
  const dx=new D(zoomAnchor.x).minus(state.cx).div(state.scale).toNumber();
  const dy=new D(zoomAnchor.y).minus(state.cy).div(state.scale).toNumber();
  const x=r.left+r.width*(.5+dx),y=r.top+r.height/2-r.width*dy;
  renderZoomAnchor(x,y,{animate});
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<r.left||x>r.left+r.width||y<r.top||y>r.top+r.height)$('zoomTarget').style.display='none';
}

function moveZoomAnchorBy(dxWorld,dyWorld){
  // Panning moves the picture; the chosen mathematical point remains fixed.
  positionZoomAnchorAtCenter(false);
}
function clearZoomAnchor(){
  zoomAnchor=null;
  zoomAnchorScreen=null;
  if(zoomHintTimer)clearTimeout(zoomHintTimer);
  ['zoomInBtn','zoomOutBtn'].forEach(id=>$(id).classList.remove('hint-blink'));
  const el=$('zoomTarget');
  el.style.display='none';
  el.classList.remove('shrink','gone');
  updateUI();
}
function setZoomAnchor(clientX,clientY){
  zoomAnchor=worldXY(clientX,clientY);
  renderZoomAnchor(clientX,clientY);
  pulseZoomButtons();
  updateUI();
}
function zoomToAnchor(f,{push=false,end=false,warn=false}={}){
  if(!zoomAnchor){
    zoomAnchor={x:new D(state.cx),y:new D(state.cy)};
    positionZoomAnchorAtCenter(false);
  }
  beginViewZoomTransition(f,zoomAnchorScreen?zoomAnchorScreen.x:null,zoomAnchorScreen?zoomAnchorScreen.y:null);
  if(push)historyStack.push(snapshot());
  state.cx=new D(zoomAnchor.x);
  state.cy=new D(zoomAnchor.y);
  state.scale=clampScale(state.scale*f,{warn});
  // Update the anchor to the new center for successive zooms
  zoomAnchor={x:state.cx,y:state.cy};
  positionZoomAnchorAtCenter(true);
  perturb.invalidate();
  updateZoomBar();
  runtime.interacting=true;requestUIUpdate();requestRender();scheduleURLSync();
  if(end)setTimeout(()=>endInteraction(),100);
}
function zoom3dStep(f){
  state3d.distance=clamp(state3d.distance*f,0.35,state3d.fractal===FRACTALS3D.MANDELBOX?45.0:30.0);
  startInteraction3d(); requestRender3dImmediate();
}
function stopCanvasInteractionFromButton(e){
  e.preventDefault();
  e.stopPropagation();
}

// ── HUD visibility based on sidebar state ────────────────────────
function updateHudVisibility(){
  const mobile=window.innerWidth<=1000;
  const sidebarVisible=mobile
    ? $('sidebar').classList.contains('open')
    : !$('appRoot').classList.contains('sb-collapsed');
  const showHud=mobile ? (!sidebarVisible && !sidebarTransitioning) : true; // desktop: the panels float over the image, the coordinates stay
  $('hudInfos').style.display=showHud?'flex':'none';
  if(showHud && zoomAnchor){
    requestAnimationFrame(()=>positionZoomAnchorAtCenter(false));
  }
}


function hexToRgb01(hex){
  const r=parseInt(hex.slice(1,3),16)/255;
  const g=parseInt(hex.slice(3,5),16)/255;
  const b=parseInt(hex.slice(5,7),16)/255;
  return [r,g,b];
}
function rgb01ToHex(arr){
  const src=Array.isArray(arr)?arr:[0,0,0];
  return '#'+src.slice(0,3).map(v=>Math.round(Math.max(0,Math.min(1,Number(v)||0))*255).toString(16).padStart(2,'0')).join('');
}

const CUSTOM_PAL_PRESETS={
  ocean:   {cp:[[0,0,0.15],[0,0.3,0.7],[0.1,0.8,1],[1,1,1],[0.8,0.9,1]],   ps:[0.2,0.45,0.7]},
  plasma:  {cp:[[0,0,0.2],[0.5,0,0.8],[1,0,0.4],[1,0.6,0],[1,1,0.3]],      ps:[0.25,0.5,0.75]},
  foret:   {cp:[[0,0.05,0],[0.05,0.25,0],[0.3,0.6,0.1],[0.8,0.9,0.3],[1,1,0.8]], ps:[0.2,0.45,0.7]},
  galaxie: {cp:[[0,0,0.1],[0.15,0,0.4],[0.6,0.1,0.8],[1,0.6,1],[1,1,1]],   ps:[0.2,0.45,0.72]}
};
function applyCustomPalPreset(name){
  const p=CUSTOM_PAL_PRESETS[name];if(!p)return;
  state.customPalette=p.cp.map(c=>[...c]);
  state.customPalPos=[...p.ps];
  syncCustomPalUI();
  renderPalPreview();requestRender();
}
function syncCustomPalUI(){
  const cp=state.customPalette||[[0,0,0.5],[0,0.5,1],[1,1,1],[1,0.5,0],[0.5,0,0]];
  const ps=state.customPalPos||[0.25,0.5,0.75];
  ['cp0','cp1','cp2','cp3','cp4'].forEach((id,i)=>{
    const el=$(id);if(el)el.value=rgb01ToHex(cp[i]||[0,0,0]);
  });
  ['cps1','cps2','cps3'].forEach((id,i)=>{
    const el=$(id);if(el){el.value=Math.round(ps[i]*100);$(id+'lbl').textContent=Math.round(ps[i]*100)+'%';}
    const lbl=$('cp'+(i+1)+'lbl');if(lbl)lbl.textContent=Math.round(ps[i]*100)+'%';
  });
}

// ── ZOOM BAR ─────────────────────────────────────────────────────────────
// The zoom bar stays on screen and can be clicked or dragged: its length is the
// zoom on a log scale, from 1× (left) to the limit of the current fractal (right).
function setupZoomBar(){
  const wrap=$('zoomBarWrap'),lbl=$('zoomBarLabel');if(!wrap||!lbl)return;
  const track=wrap.querySelector('.zoom-bar-track');
  const zoomAt=x=>{
    const r=track.getBoundingClientRect(),raw=Math.min(1,Math.max(0,(x-r.left)/Math.max(1,r.width))),f=raw<0.012?0:raw;  // the left end snaps to 1×
    return Math.pow(10,f*Math.log10(Math.max(1,getZoomCapForCurrentFractal())));
  };
  const hint=e=>{
    const r=track.getBoundingClientRect();
    lbl.textContent=fmtZoom(zoomAt(e.clientX));lbl.style.color='var(--accent2)';
    lbl.style.right='auto';lbl.style.left=Math.min(r.width-70,Math.max(4,e.clientX-r.left-20))+'px';
  };
  let dragging=false,raf=0,lastX=0;
  const apply=()=>{
    raf=0;
    // Zoom on the red target when one is set, as the + and − buttons do.
    if(zoomAnchor){state.cx=new D(zoomAnchor.x);state.cy=new D(zoomAnchor.y);}
    state.scale=BASE/zoomAt(lastX);
    if(zoomAnchor){zoomAnchor={x:state.cx,y:state.cy};positionZoomAnchorAtCenter(false);}
    invalidateApp({ui:'view',render:true,url:'defer',invalidatePerturb:true});
    updateZoomBar();
  };
  wrap.addEventListener('pointerdown',e=>{
    if(e.button)return;
    e.preventDefault();dragging=true;wrap.setPointerCapture(e.pointerId);
    historyStack.push(snapshot());if(historyStack.length>80)historyStack.shift();
    lastX=e.clientX;hint(e);if(!raf)raf=requestAnimationFrame(apply);
  });
  wrap.addEventListener('pointermove',e=>{
    hint(e);
    if(dragging){lastX=e.clientX;if(!raf)raf=requestAnimationFrame(apply);}
  });
  const end=()=>{dragging=false;};
  wrap.addEventListener('pointerup',end);wrap.addEventListener('pointercancel',end);
}
function updateZoomBar(){
  const wrap=$('zoomBarWrap'),fill=$('zoomBarFill'),lbl=$('zoomBarLabel');
  if(!wrap||!fill||!lbl)return;
  const zoom=currentZoom();
  const cap=getZoomCapForCurrentFractal();
  // Logarithmic position: 0% = 1× zoom, 100% = cap
  const logZ=Math.log10(Math.max(1,zoom));
  const logCap=Math.log10(Math.max(1,cap));
  const pct=Math.min(100,Math.max(0,logZ/logCap*100));
  fill.style.width=pct+'%';
  // Color: orange above 90%, red above 98%
  fill.style.background=pct>98?'var(--danger)':pct>90?'var(--warn)':'linear-gradient(90deg,var(--accent),var(--accent2))';
  wrap.classList.add('visible');
}


// ── BUDDHABROT PROGRESSION ────────────────────────────────────────────────────
const BUDDHA_TARGET = 300000000; // 300M — full bar = 'toward infinity'
// Quality thresholds (samples)
const BUDDHA_STAGES=[
  {s:0,         key:'seed',      label:'seed',       color:'var(--muted)'},
  {s:5000,      key:'draft',     label:'draft',      color:'var(--text2)'},
  {s:100000,    key:'sketch',    label:'sketch',     color:'var(--accent)'},
  {s:1000000,   key:'sketch2',   label:'sketch...',  color:'var(--accent)'},
  {s:7000000,   key:'good',      label:'good',       color:'var(--accent2)'},
  {s:20000000,  key:'detailed',  label:'detailed',   color:'var(--accent2)'},
  {s:50000000,  key:'excellent', label:'excellent',  color:'var(--ok)'},
  {s:100000000, key:'sublime',   label:'sublime',    color:'#7fffcf'},
  {s:300000000, key:'infinity',  label:'✦ to ∞',     color:'#adffd6'},
];
function updateBuddhaProgress(samples,w=cpuCanvas.width,h=cpuCanvas.height,cap=BUDDHA_TARGET,done=false){
  const wrap=$('buddhaProgress'),fill=$('buddhaFill'),count=$('buddhaCount');
  if(!wrap||!fill||!count)return;
  // Log scale over 20M
  const logS=Math.log10(Math.max(1,samples));
  const logT=Math.log10(cap);
  const pct=done?100:Math.min(100,logS/logT*100);
  wrap.querySelector('.bp-label').textContent='Buddhabrot';
  fill.style.width=pct+'%';
  // Find the current stage
  let stage=BUDDHA_STAGES[0];
  for(const st of BUDDHA_STAGES){ if(samples>=st.s) stage=st; else break; }
  // Human-readable label
  let label;
  if(samples<1000) label=samples+' pts';
  else if(samples<1e6) label=(samples/1000).toFixed(samples<10000?1:0)+'k pts';
  else label=(samples/1e6).toFixed(samples<10e6?2:1)+'M pts';
  const unit={fr:'échantillons',en:'samples',es:'muestras',zh:'样本',hi:'samples',ar:'عينات'}[currentLocale]||'samples';
  count.textContent=(done?'✓ ':'')+label.replace('pts',unit)+' · '+w+' × '+h;
  fill.style.background=pct>80?stage.color:pct>50?'linear-gradient(90deg,var(--accent),var(--accent2))':'var(--accent)';
  wrap.classList.add('visible');
}
function hideBuddhaProgress(){
  const wrap=$('buddhaProgress');if(wrap)wrap.classList.remove('visible');
}



