// Bootstrap: build UI, load URL state, first render
// ── Guided tour: named Mandelbrot locations, Fire palette ────────────
// Twelve stops over several 2D fractals, all quick to render (no 3D, no CPU
// fractal, no deep zoom). ft: fractal type (0 when absent); jre/jim: Julia constant;
// meta: name and text are the catalogue's own (already translated).
const tourDefaultView=ft=>{const d=FRACTAL_DEFAULTS[ft]||{};return{ft,cx:d.cx||'0',cy:d.cy||'0',scale:d.scale!==undefined?+d.scale:BASE};};
const TOUR_STEPS=[
  {name:"Overview",        cx:'-0.5',cy:'0',scale:4.2,maxIter:500,desc:"The complete Mandelbrot set. Every black point stays bounded under z²+c; its boundary is infinitely complex."},
  {name:"Seahorse Spiral", cx:'-0.743644786',cy:'0.1318252536',scale:0.0004,maxIter:1200,desc:"Deep in Seahorse Valley, between the heart and the head. Each arm of the spiral carries smaller spirals."},
  {name:"Elephant Valley", cx:'0.2925',cy:'0.0149',scale:0.04,maxIter:900,palette:1,desc:"On the right side of the heart, trunks line up one after another, each a smaller copy of the last."},
  {meta:true,...tourDefaultView(3)},
  {name:"Julia Dragon",    ft:1,cx:'0',cy:'0',scale:3.4,maxIter:600,jre:-0.8,jim:0.156,palette:3,desc:"A Julia set: same formula, but the constant is fixed (c = −0.8 + 0.156i) and the starting point varies."},
  {name:"Dragon Spirals",  ft:1,cx:'0.45',cy:'-0.14',scale:0.6,maxIter:800,jre:-0.8,jim:0.156,palette:3,desc:"Zooming into the dragon. A Julia set repeats the same motif everywhere, at every scale."},
  {name:"Burning Ship",    ft:2,cx:'-1.755',cy:'-0.03',scale:0.14,maxIter:800,palette:1,desc:"Taking absolute values before squaring turns curves into masts and rigging. Here, a small ship on the main antenna."},
  {name:"Newton",          ...tourDefaultView(4),desc:"Newton's method searching for the roots of a polynomial. Each colour is the root a point ends up at; the borders between them are fractal."},
  {meta:true,...tourDefaultView(13),palette:3},
  {name:"Glynn",           ...tourDefaultView(22),palette:2,desc:"A Julia set with a non-integer power: a ring of round buds around a glowing core."},
  {meta:true,...tourDefaultView(45)},
  {name:"Sine",            ...tourDefaultView(18),desc:"The sine function replaces the square: the motif repeats sideways without end."}];

// Base copy for translations (must be after TOUR_STEPS)
if(!TOUR_BASE.length) TOUR_STEPS.forEach(s=>TOUR_BASE.push({...s}));

// Tour engine v3 — pause/resume, manual navigation, banner controls
let tourActive=false, tourPaused=false, tourStep=0;
// True while the tour itself changes the fractal type (any other change of type stops the tour).
let tourSwitching=false;
// Steps that differ by type or Julia constant are cut to; the others are zoomed to.
function tourSameFractal(a,b){return (a.ft||0)===(b.ft||0)&&a.jre===b.jre&&a.jim===b.jim;}
function tourApplyStep(step){
  const ft=step.ft||0;
  if(state.ftype!==ft){tourSwitching=true;try{Actions.setFractalType(ft,{push:false});}finally{tourSwitching=false;}}
  const view={cx:step.cx,cy:step.cy,scale:step.scale,ftype:ft,palette:step.palette||0,palShift:0,palCycles:1,
    doNormal:ft===0,nHeight:2.5,nAngle:45,nElev:40,nSpec:0.5,doDE:false,doTrap:false,doStripe:false};
  if(step.maxIter)view.maxIter=step.maxIter;
  if(step.jre!==undefined){view.jre=step.jre;view.jim=step.jim;}
  applyState(view,{push:false,renderNow:true});
}
let tourTimer=null, tourTransFrame=null, tourTransitioning=false;
const TOUR_VIEW_DURATION=5000;
const TOUR_TRANS_DURATION=2200;
const TOUR_RENDER_TIMEOUT=4000;

function tourUpdateBanner(){
  document.body.classList.toggle('tour-on',tourActive);
  if(!tourActive){$('tourBanner').classList.remove('visible');return;}
  const step=TOUR_STEPS[tourStep];
  $('tourBannerTitle').textContent=(tourStep+1)+'/'+TOUR_STEPS.length+' \u2014 '+step.name;
  $('tourBannerDesc').textContent=step.desc||'';
  $('tourBanner').classList.add('visible');
  // the zoom control sits just above the banner
  document.body.style.setProperty('--tour-h',$('tourBanner').offsetHeight+'px');
  $('tourBanner').classList.toggle('paused',tourPaused);
  $('tourResumeBtn').textContent=tourPaused?t('ui.continue'):t('ui.pause');
}

function tourTransitionTo(idx,onDone){
  const step=TOUR_STEPS[idx];
  const prev=TOUR_STEPS[(idx+TOUR_STEPS.length-1)%TOUR_STEPS.length];
  if(!tourSameFractal(prev,step)||state.ftype!==(step.ft||0)){
    tourApplyStep(step);runtime.interacting=false;perturb.invalidate();requestRender();
    if(onDone) onDone();
    return;
  }
  const targetCx=parseFloat(step.cx);
  const targetCy=parseFloat(step.cy);
  const targetScale=step.scale;
  const targetIter=step.maxIter||state.maxIter||500;
  const startCx=state.cx.toNumber();
  const startCy=state.cy.toNumber();
  const startScale=state.scale;
  const logRatio=Math.abs(Math.log(targetScale/startScale));
  // Travelling far at a deep zoom would be a blur: pull back until both places
  // are in view, move, then dive again. bump is that extra zoom-out (log scale).
  const dist=Math.hypot(targetCx-startCx,targetCy-startCy);
  const wide=Math.min(4.2,Math.max(startScale,targetScale,dist*2.5));
  const bump=Math.max(0,Math.log(wide)-(Math.log(startScale)+Math.log(targetScale))/2);
  const duration=Math.min(7000,Math.max(1800,TOUR_TRANS_DURATION+logRatio*280+bump*450));
  const startTime=performance.now();
  const transIter=Math.max(120,Math.min(350,Math.round(targetIter*0.25)));
  runtime.interacting=true;
  tourTransitioning=true;
  function frame(now){
    if(!tourActive||tourPaused){runtime.interacting=false;tourTransitioning=false;return;}
    const elapsed=now-startTime;
    const raw=Math.min(1,elapsed/duration);
    const t=raw<0.5?4*raw*raw*raw:1-Math.pow(-2*raw+2,3)/2;
    const logStart=Math.log(startScale);
    const logEnd=Math.log(targetScale);
    state.cx=new D(startCx+(targetCx-startCx)*t);
    state.cy=new D(startCy+(targetCy-startCy)*t);
    state.scale=Math.exp(logStart+(logEnd-logStart)*t+bump*Math.sin(Math.PI*t));
    state.maxIter=transIter;
    perturb.invalidate();
    updateUI();
    requestRender();
    if(raw<1){
      tourTransFrame=requestAnimationFrame(frame);
    } else {
      runtime.interacting=false;
      tourTransitioning=false;
      state.maxIter=targetIter;
      state.palette=step.palette||0;
      state.doNormal=(step.ft||0)===0;state.nHeight=2.5;state.nAngle=45;state.nElev=40;state.nSpec=0.5;
      perturb.invalidate();
      updateUI();
      requestRender();
      if(onDone) onDone();
    }
  }
  tourTransFrame=requestAnimationFrame(frame);
}

function tourWaitForRender(onReady){
  const start=performance.now();
  function check(){
    if(!tourActive||tourPaused)return;
    if(!usePerturb()||perturb.canRender()||performance.now()-start>TOUR_RENDER_TIMEOUT){
      onReady();
    } else {
      setTimeout(check,150);
    }
  }
  check();
}

function tourScheduleNext(){
  if(!tourActive||tourPaused)return;
  tourTimer=setTimeout(()=>{
    if(!tourActive||tourPaused)return;
    tourStep=(tourStep+1)%TOUR_STEPS.length;
    tourUpdateBanner();
    tourTransitionTo(tourStep,()=>{
      tourWaitForRender(()=>{
        tourScheduleNext();
      });
    });
  },TOUR_VIEW_DURATION);
}

function tourGoTo(idx){
  // Manual navigation: cancel the automatic timer
  if(tourTimer){clearTimeout(tourTimer);tourTimer=null;}
  if(tourTransFrame){cancelAnimationFrame(tourTransFrame);tourTransFrame=null;}
  tourTransitioning=false;
  tourStep=((idx%TOUR_STEPS.length)+TOUR_STEPS.length)%TOUR_STEPS.length;
  tourPaused=true;
  tourUpdateBanner();
  // Apply the step directly (no transition during manual navigation)
  const step=TOUR_STEPS[tourStep];
  tourApplyStep(step);
  // Restart HD rendering
  runtime.interacting=false;
  perturb.invalidate();
  requestRender();
}

function tourPause(){
  if(!tourActive||tourPaused)return;
  tourPaused=true;
  if(tourTimer){clearTimeout(tourTimer);tourTimer=null;}
  if(tourTransFrame){cancelAnimationFrame(tourTransFrame);tourTransFrame=null;}
  tourTransitioning=false;
  runtime.interacting=false;
  // Switch back to HD quality
  const step=TOUR_STEPS[tourStep];
  if(step.maxIter) state.maxIter=step.maxIter;
  perturb.invalidate();
  updateUI();
  requestRender();
  tourUpdateBanner();
}

function tourResume(){
  if(!tourActive||!tourPaused)return;
  tourPaused=false;
  tourUpdateBanner();
  // Resume from the current step: recompute rendering, then restart
  const step=TOUR_STEPS[tourStep];
  tourApplyStep(step);
  tourWaitForRender(()=>tourScheduleNext());
}

function tourStart(){
  if(tourActive&&!tourPaused){tourPause();return;}
  if(tourActive&&tourPaused){tourResume();return;}
  // Leave 3D mode if active (the tour only visits 2D fractals)
  if(document.body.classList.contains('mode3d')) exitMode3D();
  tourActive=true;
  tourPaused=false;
  tourStep=0;
  const step=TOUR_STEPS[0];
  tourApplyStep(step);
  tourUpdateBanner();
  tourWaitForRender(()=>tourScheduleNext());
}

function tourStop(){
  document.body.classList.remove('tour-on');
  tourActive=false;
  tourPaused=false;
  tourTransitioning=false;
  if(tourTimer){clearTimeout(tourTimer);tourTimer=null;}
  if(tourTransFrame){cancelAnimationFrame(tourTransFrame);tourTransFrame=null;}
  runtime.interacting=false;
  $('tourBanner').classList.remove('visible');
  $('tourBanner').classList.remove('paused');
}

function bootApp(){
  App.boot.initDomLayer();
  App.boot.initStartupState();
  App.boot.initStartupEvents();
  App.boot.initStartupUI();
  App.boot.finalizeBoot();
}

// bootApp() is moved to the end of the script to avoid access before the 3D block is initialized.

