// ── STATE & CONFIG ──────────────────────────────────────────────────
Decimal.set({precision:64,rounding:1}); // zoom capped at ~3e18: 64 digits leave a wide margin (1000 made reference orbits ~90x slower)
const D=Decimal;
const BASE=3.0, PERTURB_ZOOM=1e4, MAX_ITER=12000;
const SAFE_MIN_SCALE=1e-30; // perturbation deltas stay normal float32 (>1e-38) with a wide margin
const SAFE_MAX_ZOOM=BASE/SAFE_MIN_SCALE;
const MULTIBROT_SAFE_INT_EXPS=new Set([2,3,4,5,6,7,8]);
const MULTIBROT_PREVIEW_MAX_ITER=6500;
const MULTIBROT_SAFE_MAX_ITER=12000;
const MULTIBROT_EFFECT_ZOOM_OFF=2e10;
const MULTIBROT_DEEP_PERTURB_ZOOM=2e3;
const FRACTAL_LYAPUNOV=23;
const FRACTAL_BUDDHABROT=24;
const FRACTAL_FOUGERE=46;
const FRACTAL_LORENZ=47;
const FRACTAL_CLIFFORD=63,FRACTAL_DEJONG=64,FRACTAL_HOPALONG=65;
function isAttractorFractal(ft=state.ftype){return ft===FRACTAL_CLIFFORD||ft===FRACTAL_DEJONG||ft===FRACTAL_HOPALONG;}
// Parameters a, b, c, d of the three maps (Hopalong has no d).
const ATTR_DEFAULTS={63:{attrA:-1.4,attrB:1.6,attrC:1.0,attrD:0.7},64:{attrA:-2.0,attrB:-2.0,attrC:-1.2,attrD:2.0},65:{attrA:0.4,attrB:1.0,attrC:0.0,attrD:0}};
const ATTR_KEYS=['attrA','attrB','attrC','attrD'];
function attractorParams(ft=state.ftype,s=state){
  const d=ATTR_DEFAULTS[ft]||ATTR_DEFAULTS[63];
  return ATTR_KEYS.map(k=>Number.isFinite(s[k])?s[k]:d[k]);
}
// Frames the attractor: runs the orbit a while and keeps the central 99.6% of it.
function fitAttractorView(){
  const ft=state.ftype;if(!isAttractorFractal(ft))return;
  const [A,B,C,P4]=attractorParams(ft),N=60000,X=new Float64Array(N),Y=new Float64Array(N);
  let x=ft===FRACTAL_HOPALONG?0:0.1,y=ft===FRACTAL_HOPALONG?0:0.1;
  for(let i=0;i<N+200;i++){
    let nx;
    if(ft===FRACTAL_CLIFFORD){nx=Math.sin(A*y)+C*Math.cos(A*x);y=Math.sin(B*x)+P4*Math.cos(B*y);}
    else if(ft===FRACTAL_DEJONG){nx=Math.sin(A*y)-Math.cos(B*x);y=Math.sin(C*x)-Math.cos(P4*y);}
    else{nx=y-(x<0?-1:1)*Math.sqrt(Math.abs(B*x-C));y=A-x;}
    x=nx;if(i>=200){X[i-200]=x;Y[i-200]=y;}
  }
  const q=(arr,f)=>{const a=Array.from(arr).filter(Number.isFinite).sort((p,r)=>p-r);return a.length?a[Math.min(a.length-1,Math.floor(f*a.length))]:0;};
  const x0=q(X,0.002),x1=q(X,0.998),y0=q(Y,0.002),y1=q(Y,0.998);
  const r=wrap.getBoundingClientRect(),aspect=Math.max(0.2,r.width/Math.max(1,r.height));
  const w=Math.max(1e-6,x1-x0),h=Math.max(1e-6,y1-y0);
  applyState({cx:new D((x0+x1)/2),cy:new D((y0+y1)/2),scale:Math.max(w,h*aspect)*1.22},{push:true});
}
const FRACTAL_3D_BASE=40; // IDs 40-44 = 3D fractals
const LEGACY_SUPPORTED=new Set([0,1,2,3,8,10,32,34]);

const APP_KEYS={favorites:'frac-favs',prefs:'frac-prefs-v29'};
function storageGet(key,fallback=''){try{const v=localStorage.getItem(key);return v==null?fallback:v;}catch(e){return fallback;}}
function storageSet(key,value){try{localStorage.setItem(key,value);return true;}catch(e){return false;}}
const uiPrefs={advanced:false,debug:false};
const perfState={fps:0,ms:0,lastEngine:'—',lastFrameAt:0,slowFrames:0,lastSafetyToastAt:0,lastDebugAt:0};
const runtime={
  interacting:false,
  uiUpdateQueued:false,
  uiUpdateMode:'none',
  urlSyncTimer:null,
  resizeQueued:false,
  rafPending:false,
  finalTimer:null,
  windowEventsBound:false,
  effectsKey:'',
  palPreviewKey:'',
  lastStatusText:'',
  lastStatusKind:'',
  viewReadoutsKey:'',
  sideInfosKey:'',
  debugInfoKey:'',
  renderDeferredForHome:false,
  uiRafPending:false,
  uiDirty:{full:false,lite:false,view:false,debug:false}
};
const runtime3d={
  resizeQueued:false,
  dirty:true,
  hudFpsEl:null,
  hudResEl:null,
  autoRotateInput:null,
  attribLocation:-1,
  windowResizeBound:false,
  dom:null,
  lastHudFps:'',
  lastHudRes:''
};
const DOM3D_IDS=[
  'fractalBadge3d','powerLabel3d','bailoutLabel3d','fractalType3d','power3d','bailout3d','epsilon3d','steps3d',
  'exposure3d','glow3d','shadows3d','ao3d','fov3d','interactiveScale3d','autoRotate3d','rotSpeed3d',
  'powerVal3d','bailoutVal3d','epsVal3d','stepsVal3d','exposureVal3d','glowVal3d','fovVal3d','rotSpeedVal3d',
'resetBtn3d','presetBtn3d','restartRotateBtn3d'
];
function get3dDOM(){
  if(runtime3d.dom) return runtime3d.dom;
  const dom={};
  DOM3D_IDS.forEach(id=>{dom[id]=$(id);});
  runtime3d.dom=dom;
  return dom;
}
function invalidate3dDOM(){ runtime3d.dom=null; }
const Scheduler={
  requestUI(mode='full'){
    if(mode==='smart') mode=runtime.interacting?'lite':'full';
    if(!['full','lite','view','debug'].includes(mode))mode='full';
    if(mode==='full') runtime.uiDirty.full=true;
    else if(mode==='lite') runtime.uiDirty.lite=true;
    else if(mode==='view') runtime.uiDirty.view=true;
    else if(mode==='debug') runtime.uiDirty.debug=true;
    if(runtime.uiRafPending) return;
    runtime.uiRafPending=true;
    requestAnimationFrame(()=>{
      runtime.uiRafPending=false;
      Scheduler.flushUI();
    });
  },
  flushUI(){
    if(runtime.uiDirty.full){
      runtime.uiDirty.full=false;
      runtime.uiDirty.lite=false;
      runtime.uiDirty.view=false;
      runtime.uiDirty.debug=false;
      if(runtime.interacting){updateViewReadouts();updateSideInfos();}else updateUI();
      return;
    }
    const doLite=runtime.uiDirty.lite;
    const doView=runtime.uiDirty.view || doLite;
    runtime.uiDirty.lite=false;
    runtime.uiDirty.view=false;
    runtime.uiDirty.debug=false;
    if(doView){
      updateViewReadouts();
      updateSideInfos();
    }
  },
  requestURL(delay=140){
    if(runtime.urlSyncTimer)clearTimeout(runtime.urlSyncTimer);
    runtime.urlSyncTimer=setTimeout(()=>{
      runtime.urlSyncTimer=null;
      syncURL();
    },delay);
  },
  flushURL(){
    if(runtime.urlSyncTimer){clearTimeout(runtime.urlSyncTimer);runtime.urlSyncTimer=null;}
    syncURL();
  },
  requestCanvasResize(){
    if(runtime.resizeQueued)return;
    runtime.resizeQueued=true;
    requestAnimationFrame(()=>{
      runtime.resizeQueued=false;
      resizeCanvas();
    });
  },
  request3DResize(){
    if(runtime3d.resizeQueued)return;
    runtime3d.resizeQueued=true;
    requestAnimationFrame(()=>{
      runtime3d.resizeQueued=false;
      if(gl3canvas){
        canvasW3d=0;
        canvasH3d=0;
        runtime3d.dirty=true;
        resize3d();
      }
    });
  },
  requestRender(){
    if(document.body.classList.contains('at-home')){
      runtime.renderDeferredForHome=true;
      return;
    }
    if(isFractal3D()){
      const idx3d=state.ftype-FRACTAL_3D_BASE;
      if(!document.body.classList.contains('mode3d')){
        enterMode3D(idx3d);
      }else if(typeof Fractal3D !== 'undefined' && Fractal3D && typeof Fractal3D.setFractal3d==='function'){
        Fractal3D.setFractal3d(idx3d);
      }else{
        globalThis.__pendingEnterMode3D=idx3d;
      }
      return;
    }
    if(document.body.classList.contains('mode3d')) exitMode3D();
    if(runtime.rafPending||glLost)return;
    runtime.rafPending=true;
    requestAnimationFrame(ts=>{
      runtime.rafPending=false;
      if(perfState.lastFrameAt){
        const dt=Math.max(1,ts-perfState.lastFrameAt);
        const inst=1000/dt;
        perfState.fps=perfState.fps?perfState.fps*0.8+inst*0.2:inst;
      }
      perfState.lastFrameAt=ts;
      render();
    });
    if(runtime.finalTimer)clearTimeout(runtime.finalTimer);
    if(runtime.interacting){
      // Whatever the quality mode: otherwise the reduced interaction resolution
      // stayed on screen until the next click or key release.
      runtime.finalTimer=setTimeout(()=>{endInteraction();},500);
    }
  },
  invalidate({ui='full',render=true,url=false,invalidatePerturb=false,interacting=false}={}){
    if(invalidatePerturb) perturb.invalidate();
    if(interacting) runtime.interacting=true;
    if(ui) Scheduler.requestUI(ui);
    if(url==='defer') Scheduler.requestURL();
    else if(url==='flush') Scheduler.flushURL();
    if(render) Scheduler.requestRender();
  }
};
function requestUIUpdate(mode='smart'){ Scheduler.requestUI(mode); }
function scheduleURLSync(delay=140){ Scheduler.requestURL(delay); }
function flushURLSync(){ Scheduler.flushURL(); }
function scheduleResizeCanvas(){ Scheduler.requestCanvasResize(); }
function scheduleResize3d(){ Scheduler.request3DResize(); }
function invalidateApp(opts={}){ Scheduler.invalidate(opts); }

// Smooth transition between two 2D views: the previous image stays as an overlay
// and zooms/fades while the new view is rendered underneath.
const ViewTransition={active:false,raf:null,lastStart:0,duration:260};
function beginViewZoomTransition(f=1,clientX=null,clientY=null){
  if(!transitionCanvas||!transitionCtx||!canvas)return;
  if(document.body.classList.contains('at-home')||document.body.classList.contains('mode3d')||uiOverlayOpen())return;
  const now=performance.now();
  // Avoid recapturing on every wheel tick, which would be expensive.
  if(ViewTransition.active && now-ViewTransition.lastStart<120)return;
  const r=canvas.getBoundingClientRect();
  const W=canvas.width,H=canvas.height;
  if(!W||!H||!r.width||!r.height)return;
  try{
    if(transitionCanvas.width!==W)transitionCanvas.width=W;
    if(transitionCanvas.height!==H)transitionCanvas.height=H;
    transitionCtx.setTransform(1,0,0,1,0,0);
    transitionCtx.clearRect(0,0,W,H);
    const sourceIsCpu=(isCpuFractal()||runtimeProfile.name==='legacy') && cpuCanvas && getComputedStyle(cpuCanvas).display!=='none';
    if(sourceIsCpu){
      transitionCtx.drawImage(cpuCanvas,0,0,W,H);
    }else if(gl && !glLost && !(gl.isContextLost&&gl.isContextLost())){
      // Re-present the current image, then copy the canvas itself: stays on the
      // GPU (the old path read the whole frame back with readPixels).
      if(!rtRepresent())return;
      transitionCtx.imageSmoothingEnabled=true;
      transitionCtx.drawImage(canvas,0,0,W,H);
    }else{
      transitionCtx.drawImage(canvas,0,0,W,H);
    }
  }catch(e){
    try{transitionCtx.clearRect(0,0,W,H);transitionCtx.drawImage(canvas,0,0,W,H);}catch(_){return;}
  }
  if(ViewTransition.raf)cancelAnimationFrame(ViewTransition.raf);
  ViewTransition.active=true;
  ViewTransition.lastStart=now;
  const ax=clientX==null?r.width/2:Math.max(0,Math.min(r.width,clientX-r.left));
  const ay=clientY==null?r.height/2:Math.max(0,Math.min(r.height,clientY-r.top));
  const targetScale=Math.max(0.18,Math.min(7.5,1/Math.max(1e-9,f)));
  transitionCanvas.style.display='block';
  transitionCanvas.style.opacity='1';
  transitionCanvas.style.transformOrigin=ax+'px '+ay+'px';
  transitionCanvas.style.transform='scale(1)';
  transitionCanvas.style.filter='none';
  const start=performance.now();
  const duration=ViewTransition.duration;
  const step=(ts)=>{
    const raw=Math.min(1,(ts-start)/duration);
    const ease=1-Math.pow(1-raw,3);
    const sc=1+(targetScale-1)*ease;
    transitionCanvas.style.transform='scale('+sc.toFixed(4)+')';
    transitionCanvas.style.opacity=String(Math.max(0,1-raw*1.05));
    if(raw<1 && !document.body.classList.contains('at-home') && !uiOverlayOpen()){
      ViewTransition.raf=requestAnimationFrame(step);
    }else{
      transitionCanvas.style.display='none';
      transitionCanvas.style.opacity='0';
      transitionCanvas.style.transform='scale(1)';
      transitionCanvas.style.filter='none';
      ViewTransition.active=false;
      ViewTransition.raf=null;
    }
  };
  ViewTransition.raf=requestAnimationFrame(step);
}
const Actions={
  applyViewPatch(patch,{push=false,renderNow=true,invalidate=false,sync=true}={}){
    applyState(patch,{push,renderNow:false});
    if(invalidate)perturb.invalidate();
    requestUIUpdate();
    if(sync)scheduleURLSync();
    if(renderNow)requestRender();
  },
  setFractalType(ft,{push=true}={}){
    if(runtimeProfile.name==='legacy'&&!LEGACY_SUPPORTED.has(ft)&&!isCpuFractal(ft)){toast('WebGL 2',ux('webgl2Needed'));return;}
    if(tourActive && !tourSwitching) tourStop();
    const extra={...visualDefaults(),ftype:ft};
    if(ft===1) extra.fracExp=2;
    if(ft===10&&state.fracExp<=2) extra.fracExp=3;
    if([2,3,8,32].includes(ft)&&(!state.fracExp||state.fracExp<2)) extra.fracExp=2;
    if(ft===4&&(!state.newtonDegree||state.newtonDegree<3)) extra.newtonDegree=3;
    if(ft===32){extra.jre=-1.5;extra.jim=0.0;}
    const iters={34:300,35:600,36:600,37:800,38:800}[ft];
    if(iters) extra.maxIter=iters;
    applyState(extra,{push,renderNow:false});
    resetView(false);
  },
  zoomAt(world,f,{push=false,end=false,clientX=null,clientY=null,warn=true}={}){
    // Clamp first, so that the point under the cursor stays put at the zoom limit.
    // New centre = w + f·(c − w): written as g·c + (1−g)·w, the two rounded
    // factors did not add up to 1 and the centre jittered by ~1e-17 per step,
    // which is whole view widths beyond a zoom of about 10¹⁴.
    const ns=clampScale(state.scale*f,{warn});
    f=ns/state.scale;
    if(!(f>0)||f===1)return;
    beginViewZoomTransition(f,clientX,clientY);
    if(push)historyStack.push(snapshot());
    state.cx=world.x.plus(new D(f).mul(state.cx.minus(world.x)));
    state.cy=world.y.plus(new D(f).mul(state.cy.minus(world.y)));
    state.scale=ns;perturb.invalidate();
    if(zoomAnchor)positionZoomAnchorAtCenter(false);
    updateZoomBar();
    runtime.interacting=true;requestUIUpdate();requestRender();scheduleURLSync();
    if(end)setTimeout(()=>endInteraction(),100);
  },
  panFromPixels(dx,dy,baseCx,baseCy){
    const r=canvas.getBoundingClientRect(),aspect=canvas.width/canvas.height;
    const ddx=-(dx/r.width*state.scale);
    const ddy=-(-dy/r.height/aspect*state.scale);
    state.cx=baseCx.plus(new D(ddx));
    state.cy=baseCy.plus(new D(ddy));
    moveZoomAnchorBy(ddx,ddy);
  }
};
function loadPrefs(){
  try{Object.assign(uiPrefs,JSON.parse(storageGet(APP_KEYS.prefs,'{}'))||{});}catch(e){}
}
function applyUiPrefs(){
  const appRoot=$('appRoot');
  if(appRoot) appRoot.classList.toggle('advanced-ui',!!uiPrefs.advanced);
  document.querySelectorAll('#debugBox').forEach(el=>{el.style.display=(uiPrefs.advanced&&uiPrefs.debug)?'grid':'none';});
}
function smartSetText(el,value){
  if(!el) return;
  const next=String(value);
  if(el.textContent!==next) el.textContent=next;
}
function smartSetValue(el,value){
  if(!el) return;
  const next=String(value);
  if(el.value!==next) el.value=next;
}
function smartSetChecked(el,value){
  if(!el) return;
  const next=!!value;
  if(el.checked!==next) el.checked=next;
}
function smartSetDisplay(el,value=''){
  if(!el) return;
  if(el.style.display!==value) el.style.display=value;
}
function smartToggleClass(el,name,enabled){
  if(!el) return;
  el.classList.toggle(name,!!enabled);
}
function handleFrameWatchdog(){
  // Only real GPU measurements count (see GpuTimer); CPU submit time is ~0 ms.
  if(!perfState.msFresh) return;
  perfState.msFresh=false;
  const now=performance.now();
  const wdTarget=(PERF_PROFILES[activePerfProfile]||PERF_PROFILES.balanced).targetMs2d||33;
  // Slow even at the lowest interaction resolution → lighten the scene.
  if(perfState.gpuInteractMs>Math.max(55,wdTarget*1.5)&&(runtime.renderScale||1)<=0.32) perfState.slowFrames++; else perfState.slowFrames=Math.max(0,perfState.slowFrames-1);
  if(perfState.slowFrames<4) return;
  let changed=false;
  if(state.doStripe){state.doStripe=false;changed=true;}
  if(state.doTrap){state.doTrap=false;changed=true;}
  if(state.quality==='full'){state.quality='progressive';changed=true;}
  const cap=isMultibrot()?(isSafeMultibrot()?6000:3200):3600;
  if(state.maxIter>cap){state.maxIter=cap;changed=true;}
  perfState.slowFrames=0;
  if(changed&&now-perfState.lastSafetyToastAt>2500){
    perfState.lastSafetyToastAt=now;
    toast(t('ui.comfortMode'),t('ui.comfortModeDesc'));
    updateUI();
  }
}

let state={
  cx:new D('-0.5'),cy:new D('0'),scale:3.0,ftype:0,maxIter:500,
  palette:0,palShift:0,palCycles:1.0,quality:'progressive',
  doNormal:true,nHeight:2.0,nAngle:45,nElev:45,nSpec:0.4,
  doDE:false,deThick:1.0,doTrap:false,trapType:0,trapInt:0.6,trapRad:1.0,
  doStripe:false,stripeF:1.0,stripeM:0.5,
  customPalette:[[0,0,0.5],[0,0.5,1],[1,1,1],[1,0.5,0],[0.5,0,0]],
  customPalPos:[0.25,0.5,0.75],
  jre:-0.74,jim:0.12,phoenixP:0.5,fracExp:2.0,newtonDegree:3
};
let historyStack=[];
let drag=null,selecting=false,exportRunning=false;


function getPerfProfileMeta(){
  const x=I18N_EXTRA[currentLocale];
  return {
    ultralight:{label:x.perfUltralightLabel,icon:'🐢',desc2d:x.perfUltralight2d},
    comfort:{label:x.perfComfortLabel,icon:'🌿',desc2d:x.perfComfort2d},
    balanced:{label:x.perfBalancedLabel,icon:'⚖️',desc2d:x.perfBalanced2d},
    quality:{label:x.perfQualityLabel,icon:'✨',desc2d:x.perfQuality2d}
  };
}

// ── Unified performance profiles ────────────────────────────
// Same choices for 2D and 3D, calibrated separately
const PERF_PROFILES={
  ultralight:{icon:'🐢', dprCap:1.0, maxIter:800,  targetMs2d:80, targetMs3d:100, maxStep3d:0, maxSteps3d:48},
  comfort:   {icon:'🌿', dprCap:1.25, maxIter:2000, targetMs2d:50, targetMs3d:60,  maxStep3d:0},
  balanced:  {icon:'⚖️', dprCap:1.5, maxIter:6000, targetMs2d:33, targetMs3d:33,  maxStep3d:2},
  quality:   {icon:'✨', dprCap:2.0, maxIter:12000, targetMs2d:20, targetMs3d:50,  maxStep3d:4}
};

// Active global profile (2D + 3D)
let activePerfProfile='balanced';     // chosen profile
let recommendedPerfProfile='balanced'; // recommended profile from benchmark

// 2D benchmark: standalone RAF loop
const BENCH2D={running:false,done:false};

 // legacy — no longer used

// Real 2D GPU benchmark: renders a fixed reference view (Mandelbrot, 400
// iterations) into a small offscreen region and forces completion with a
// 1-pixel readPixels, so the measured time is actual GPU work.
// 2D GPU benchmark → throughput in billions of iterations per second.
// The test view lies inside the main cardioid: every pixel runs exactly `it`
// iterations, so the work is known exactly. Throughput is taken from the
// DIFFERENCE between a light and a heavy pass (removes fixed costs: IPC,
// sync), and the heavy pass is grown until it lasts ≥ 40 ms (Firefox rounds
// timers to 1 ms). Settings are then computed from it, not guessed.
function gipsToProfile(g){return g<0.3?'ultralight':g<1.5?'comfort':g<15?'balanced':'quality';}
function _runBench2d(){
  if(TEST_MODE||BENCH2D.done||BENCH2D.running) return;
  if(!gl||glLost||runtimeProfile.name==='legacy'||(gl.isContextLost&&gl.isContextLost())) return;
  BENCH2D.running=true;
  let ok=false;
  try{
    const e=ensureStdProgram(10,2); // z^2+c without the interior shortcut of type 0
    const W=Math.max(64,canvas.width),H=Math.max(64,canvas.height);
    if(!rtEnsure(W,H)) throw new Error('no render target');
    const bw=Math.min(W,512),bh=Math.min(H,288),npx=bw*bh;
    const [xh,xl]=split(-0.2);
    const px=new Uint8Array(4);
    const pass=(it)=>{
      gl.bindFramebuffer(gl.FRAMEBUFFER,mainRT.fbo);gl.viewport(0,0,bw,bh);
      gl.useProgram(e.p);bindQuad(e.p);const U=e.U;
      gl.uniform2f(U.uRes,bw,bh);gl.uniform2f(U.uChi,xh,0);gl.uniform2f(U.uClo,xl,0);
      gl.uniform1f(U.uScale,0.05);gl.uniform1i(U.uMaxIter,it);gl.uniform2f(U.uJulia,0,0);gl.uniform1f(U.uPhoenixP,0);
      setEffU(U,bw);gl.uniform1f(U.uExp,2.0);
      gl.uniform1i(U.uDoNormal,0);gl.uniform1i(U.uDoDE,0);gl.uniform1i(U.uDoTrap,0);gl.uniform1i(U.uDoStripe,0);
      const t0=performance.now();
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
      return performance.now()-t0;
    };
    pass(10);                           // driver setup
    // Grow the heavy pass until it lasts >= 40 ms (this also ramps GPU clocks up).
    // Starting small keeps the whole test short (~0.5 s) on very weak devices.
    let hi=50,tHi=pass(hi);
    while(tHi<40&&hi<12000){hi=Math.min(12000,hi*2);tHi=pass(hi);}
    const lo=Math.max(10,Math.round(hi/10));
    tHi=Math.min(tHi,pass(hi));
    const tLo=Math.min(pass(lo),pass(lo));
    const dt=Math.max(0.5,tHi-tLo);
    const gips=npx*(hi-lo)/(dt*1e6);   // G iterations / s
    if(!Number.isFinite(gips)||gips<=0) throw new Error('invalid measurement');
    BENCH2D.gips=gips;BENCH2D.msPerMpx=tHi/(npx/1e6);
    recommendedPerfProfile=gipsToProfile(gips);
    ok=true;
  }catch(err){console.warn('bench2d',err);}
  try{gl.bindFramebuffer(gl.FRAMEBUFFER,null);}catch(e){}
  mainRT.lastW=0; // region now holds benchmark pixels
  BENCH2D.running=false;
  if(!ok){
    // Retry later instead of silently keeping a default profile.
    BENCH2D.fails=(BENCH2D.fails||0)+1;
    if(BENCH2D.fails<3){setTimeout(_runBench2d,1500*BENCH2D.fails);return;}
  }
  BENCH2D.done=true;
  // Only an explicit user choice is remembered; the automatic one is re-measured each session.
  const saved=storageGet(PERF_PROFILE_KEY,'');
  applyPerfProfile((saved&&PERF_PROFILES[saved])?saved:recommendedPerfProfile,false,false);
  requestRender();
}

const PERF_PROFILE_KEY='perf_profile_manual'; // old 'perf_profile' held unreliable auto values
const RENDER_SCALE_START={ultralight:0.45,comfort:0.6,balanced:0.8,quality:1,manual:1};
function applyPerfProfile(key, showToast=true, persist=true){
  const base=PERF_PROFILES[key];
  if(!base) return;
  const p={...base,...(getPerfProfileMeta()[key]||{})};
  activePerfProfile=key;
  // Sync runtimeProfile so the whole 2D system follows
  runtimeProfile.dprCap=p.dprCap;
  // Depth is never capped by the machine class: heavy final images are rendered in bands.
  runtimeProfile.maxIterCap=runtimeProfile.name==='legacy'?runtimeProfile.maxIterCap:MAX_ITER;
  // Map to existing runtimeProfile names (used by the rest of the code)
  const nameMap={ultralight:'safe',comfort:'safe',balanced:'balanced',quality:'ultra',manual:'ultra'};
  runtimeProfile.name=nameMap[key]||'balanced';
  // Apply to the 3D engine through SS_CTRL
  if(typeof SS_CTRL!=='undefined'){
    SS_CTRL.targetMs=p.targetMs3d;
    SS_CTRL.maxStep=p.maxStep3d;
    SS_CTRL.slowCount=0; SS_CTRL.fastCount=0;
    // Also sync ssQualityProfile
    if(typeof ssQualityProfile!=='undefined') ssQualityProfile=key==='manual'?'manual':'balanced';
    // For ultralight: also cap maxSteps in the 3D state immediately
    if(key==='ultralight' && typeof state3d!=='undefined' && p.maxSteps3d){
      state3d.maxSteps=Math.min(state3d.maxSteps, p.maxSteps3d);
    }
  }
  if(persist) storageSet(PERF_PROFILE_KEY,key);
  runtime.renderScale=RENDER_SCALE_START[key]||0.8;
  document.body.classList.toggle('lowfx',key==='ultralight'||key==='comfort');
  if(showToast) toast(p.icon+' '+p.label, p.desc2d);
  // Update ALL profile displays
  updateProfileUI();
  Scheduler.requestCanvasResize();
  Scheduler.requestRender();
}

// ── End performance profiles ─────────────────────────────────
const FRACTALS=[
  {id:0,name:'Mandelbrot',group:'Classiques',desc:'The classic set with the deepest and most stable zoom path.'},
  {id:1,name:'Julia',group:'Classiques',desc:'Fixed c constant: exponent 2 keeps the classic shape; adjust it to explore new forms.'},
  {id:3,name:'Multicorn',group:'Anguleuses',desc:'Variable-power conjugate variant: the angular counterpart to Multibrot.'},
  {id:10,name:'Multibrot',group:'Classiques',desc:'Free exponent d to vary the topology.'},
  {id:2,name:'Burning Ship',group:'Anguleuses',desc:'Variable-power burning ship with dense edges and excellent relief rendering.'},
  {id:8,name:'Celtic',group:'Anguleuses',desc:'Angular motifs and geometric interlacing, now adjustable by power.'},
  {id:7,name:'Phoenix',group:'Organiques',desc:'Orbit memory creates swirling structures.'},
  {id:21,name:'Nova',group:'Organiques',desc:'Newton shifted by c — very graphic.'},
  {id:22,name:'Glynn',group:'Organiques',desc:'Fractional power with organic motifs.'},
  {id:4,name:'Newton',group:'Algébriques / attracteurs',desc:'Configurable Newton basins for z^n−1.'},
  {id:5,name:'Magnet I',group:'Algébriques / attracteurs',desc:'Bubbles and enclosed structures.'},
  {id:9,name:'Cosine',group:'Algébriques / attracteurs',desc:'Complex cosine waves and ripples.'},
  {id:18,name:'Sine',group:'Algébriques / attracteurs',desc:'Feather-like plumes and complex ribbons.'},
  {id:13,name:'Lambda',group:'Algébriques / attracteurs',desc:'Complex logistic map — highly sensitive to c.'},
  {id:23,name:'Lyapunov',group:'Spéciales',desc:'Stability map of the logistic equation with rich striped structures.'},
  {id:24,name:'Buddhabrot',group:'Spéciales',desc:'Orbit-density rendering of escaping points, progressively refined.'},
  {id:32,name:'Burning Ship Julia',group:'Anguleuses',desc:'Burning Ship in Julia mode with variable power and strongly asymmetric shapes.'},
  {id:6,name:'Buffalo',group:'Anguleuses',desc:'Bicubic abs() variant with highly distinctive angular structures.'},
  {id:34,name:'Collatz',group:'Organiques',desc:'Collatz conjecture in ℂ with very characteristic organic filaments.'},
  {id:35,name:'Barnsley 2',group:'Anguleuses',desc:'Barnsley formula (1988) with very distinctive crystalline Julias.'},
  {id:36,name:'Barnsley 3',group:'Anguleuses',desc:'Cubic Barnsley variant with unique geometric structures.'},
  {id:60,name:'McMullen',group:'Algébriques / attracteurs',desc:'z = z³ + λ/z³ in the parameter plane — a necklace of rings and medallions.'},
  {id:61,name:'McMullen Julia',group:'Algébriques / attracteurs',desc:'z = z² + λ/z² — nested circles down to infinity (Sierpiński carpet); λ is the constant c.'},
  {id:62,name:'Tetration',group:'Algébriques / attracteurs',desc:'The power tower c^c^c… — bouquets of feathers and eyes.'},
  {id:37,name:'Manowar',group:'Organiques',desc:'z = z² + c + previous z — spiderweb-like cousin of Phoenix.'},
  {id:38,name:'Spider',group:'Organiques',desc:'z = z² + c, c = c/2 + z — characteristic web-like spirals.'},
  {id:29,name:'Bitwise AND',group:'Géométriques',desc:'Sierpiński triangle via binary AND. No iteration — direct coloring.'},
  {id:30,name:'Bitwise XOR',group:'Géométriques',desc:'Recursive fractal checkerboard via binary XOR.'},
  {id:31,name:'Mandelbox 2D',group:'Géométriques',desc:'Box-fold plus spherical inversion with braided cubic repetitions.'},
  {id:45,name:'Apollonian Gasket',group:'Géométriques',desc:'Infinitely nested tangent circles — direct distance estimation.'},
  {id:11,name:'Perpendicular Mandelbrot',group:'Anguleuses',desc:'abs() variant on the imaginary axis with crystalline feathers and spirals.'},
  {id:12,name:'Feather',group:'Anguleuses',desc:'Norm-division formula with organic feather-like filaments.'},
  {id:46,name:'Barnsley Fern',group:'Spéciales',desc:'Classic IFS — 4 affine transforms, rendered by point accumulation.',renderer:'cpu'},
  {id:47,name:'Lorenz Attractor',group:'Spéciales',desc:'Lorenz chaotic system — butterfly trajectory integrated with RK4.',renderer:'cpu'},
  {id:63,name:'Clifford Attractor',group:'Spéciales',desc:'Two lines of sines and cosines iterated millions of times — translucent veils.',renderer:'cpu'},
  {id:64,name:'De Jong Attractor',group:'Spéciales',desc:'Peter de Jong map — a tangle of fine ribbons drawn by point density.',renderer:'cpu'},
  {id:65,name:'Hopalong',group:'Spéciales',desc:'Barry Martin’s map — one orbit hops outward and weaves coloured lace.',renderer:'cpu'},
  {id:48,name:'Phi Spiral',group:'Créations',desc:'Golden-ratio phase feedback — spirals that refuse to close.'},
  {id:52,name:'Sinh',group:'Créations',desc:'Hyperbolic sine — asymmetric flames and non-periodic growth.'},
  {id:53,name:'Exponential',group:'Créations',desc:'Fatou-Bieberbach family — infinite spiders, c exp(z)-1.'},
  {id:77,name:'Star Skin',group:'Créations',desc:'Granular stellar membrane with rays, folds and pulses.'},
  {id:40,name:'Mandelbulb 3D',group:'3D',desc:'3D generalization of Mandelbrot.',renderer:'3d',fractal3d:0},
  {id:41,name:'Mandelbox 3D',group:'3D',desc:'Architectural 3D fractal.',renderer:'3d',fractal3d:1},
  {id:42,name:'Menger Sponge',group:'3D',desc:'Classic 3D IFS.',renderer:'3d',fractal3d:2},
  {id:43,name:'Sierpiński Tetrahedron',group:'3D',desc:'3D tetrahedron IFS.',renderer:'3d',fractal3d:3},
  {id:44,name:'Quaternion Julia 3D',group:'3D',desc:'Julia set in quaternion space.',renderer:'3d',fractal3d:4}
];


// Legacy group identifiers are kept stable for saved views and i18n mapping.
const FRACTAL_GROUP_ORDER=['3D','Classiques','Anguleuses','Algébriques / attracteurs','Organiques','Géométriques','Spéciales','Créations'];
const FRACTAL_MAP=Object.freeze(Object.fromEntries(FRACTALS.map(f=>[f.id,Object.freeze({...f})])));
const FRACTALS_3D=Object.freeze(FRACTALS.filter(f=>f.renderer==='3d'));
const FRACTAL_3D_IDS=Object.freeze(new Set(FRACTALS_3D.map(f=>f.id)));
function fractalCount(){return FRACTALS.length;}
function updateDynamicFractalCopy(){
  const n=fractalCount();
  document.querySelector('meta[name="description"]').content=ux('metaDescription');
  document.querySelector('meta[property="og:description"]').content=ux('ogDescription');
  $('heroLead').textContent=ux('splashLead',n);
  $('splashAllDesc').textContent=ux('otherFractals',n);
  buildHomeStrip();
  $('splashTourCount').textContent=ux('tourCount',TOUR_STEPS.length);
}

function getFractalMeta(ftype=state?.ftype){return FRACTAL_MAP[ftype]||null;}
function getFractal3dIndex(ftype=state?.ftype){return getFractalMeta(ftype)?.fractal3d??null;}
function buildSelectOptions(selectEl,items,{grouped=false,getValue=item=>item.id,getLabel=item=>item.name,getGroup=item=>item.group}={}){
  if(!selectEl)return;
  selectEl.innerHTML='';
  if(!grouped){
    items.forEach(item=>{
      const o=document.createElement('option');
      o.value=getValue(item);
      o.textContent=getLabel(item);
      selectEl.appendChild(o);
    });
    return;
  }
  const groupedItems=new Map();
  items.forEach(item=>{
    const group=getGroup(item)||'';
    if(!groupedItems.has(group)) groupedItems.set(group,[]);
    groupedItems.get(group).push(item);
  });
  const orderedGroups=[...FRACTAL_GROUP_ORDER.filter(g=>groupedItems.has(g)),...groupedItems.keys()].filter((g,i,a)=>a.indexOf(g)===i);
  orderedGroups.forEach(group=>{
    const og=document.createElement('optgroup');
    const dict=I18N[currentLocale]||I18N.fr;
    const labels=(dict&&dict.groups)||{};
    og.label=labels[group]||group;
    groupedItems.get(group).forEach(item=>{
      const o=document.createElement('option');
      o.value=getValue(item);
      o.textContent=getLabel(item);
      og.appendChild(o);
    });
    selectEl.appendChild(og);
  });
}
// Per-fractal default states: center, scale, and julia constants where needed
const FRACTAL_DEFAULTS={
  0: {cx:'-0.5',cy:'0'},
  1: {cx:'0',cy:'0',jre:-0.74,jim:0.12},
  2: {cx:'-0.4',cy:'-0.5',fracExp:2},
  3: {cx:'0',cy:'0',fracExp:2},
  4: {cx:'0',cy:'0',newtonDegree:3},
  5: {cx:'0',cy:'0'},
  6: {cx:'-0.4',cy:'-0.5',scale:4.6875},
  7: {cx:'0',cy:'0',jre:-0.25,jim:0.54,phoenixP:0.42},
  8: {cx:'-0.5',cy:'0'},
  9: {cx:'0',cy:'0'},                       // Cosinus — Mandelbrot-style (C=pixel)
  10:{cx:'0',cy:'0',fracExp:3},
  12:{cx:'-0.4',cy:'-0.5'},
  13:{cx:'0',cy:'0',jre:-0.25,jim:1.0},     // Lambda — c*z*(1-z), Julia mode       // Exponentielle — c*exp(z), needs visible boundary
  18:{cx:'0',cy:'0',jre:1.0,jim:0.1},       // Sinus — c*sin(z)
  21:{cx:'0',cy:'0'},
  22:{cx:'0',cy:'0',jre:-0.2,jim:0.0},                    // Glynn — z^1.5+c, Julia mode
  23:{cx:'3.25',cy:'3.25',scale:'1.5'},                      // Lyapunov plane: a vs b
  24:{cx:'0',cy:'0.4',scale:'3.5'},                         // Buddhabrot viewport (rotated)
  32:{cx:'0',cy:'0',scale:3.5,jre:-1.5,jim:0.0,fracExp:2},
  34:{cx:'0',cy:'0',scale:5.0,maxIter:300},
  35:{cx:'0',cy:'0',scale:3.0},
  36:{cx:'0',cy:'0',scale:3.0},
  37:{cx:'0',cy:'0',scale:3.0},
  38:{cx:'0',cy:'0',scale:3.0},
  29:{cx:'0',cy:'0',scale:4.0},
  30:{cx:'0',cy:'0',scale:4.0},
  31:{cx:'-0.452083806915064865260554975872956640339709986017193996180389',cy:'0.104337833172033965253826305304697878330416057100055402277490',scale:13.0434782609,maxIter:1000},
  // Perpendicular Mandelbrot — visible side filaments
  11:{cx:'-0.5',cy:'0.5',scale:1.8},
  // Feather — plume view (coordinates from exploration)
  12:{cx:'0.332',cy:'-1.164',scale:0.67,maxIter:1500},
  // Apollonian Gasket
  45:{cx:'0',cy:'0',scale:3.0},
  48:{cx:'-0.0695',cy:'0.7349',scale:0.0346},
  52:{cx:'0',cy:'0',scale:2.5},
  // These escape in few iterations: one colour cycle would leave them almost black.
  60:{cx:'0',cy:'0',scale:0.95,maxIter:300,palette:1,palCycles:3.5},
  61:{cx:'0',cy:'0',scale:3.6,maxIter:200,jre:-0.0625,jim:0,palette:0,palCycles:2.5},
  62:{cx:'-1.6',cy:'0',scale:4.4,maxIter:200,palette:0,palCycles:2.5},
  53:{cx:'-42.5',cy:'5.89',scale:125.6},
  77:{cx:'0.0',cy:'0.0',scale:2.5,maxIter:900},
  // Barnsley Fern
  46:{cx:'0',cy:'5',scale:12.0},
  // Lorenz attractor — front projection (x,z)
  47:{cx:'0',cy:'0',scale:60.0},
  63:{cx:'0.1',cy:'0',scale:9.0},64:{cx:'0',cy:'0',scale:10.0},65:{cx:'0.2',cy:'0.2',scale:27.0}};  
// Curated view bank — visually interesting locations across all fractal types
// Sources: fractalforums.org, mandelbrotandco.com, superliminal.com, hpdz.net
const VIEW_BANK=[
  {name:"Seahorse Valley",ftype:0,cx:'-0.7436447860',cy:'0.1318252536',scale:0.000032,palette:1,doNormal:true,nHeight:2.2,nAngle:38,nElev:44,nSpec:0.35,maxIter:1200},
  {name:"Lightning Island",ftype:0,cx:'-1.749286910',cy:'0.0',scale:0.00000012,palette:2,doNormal:true,nHeight:1.8,nAngle:60,nElev:50,nSpec:0.5,maxIter:1500},
  {name:"Deep Spiral",ftype:0,cx:'-0.7269',cy:'0.1889',scale:0.006,palette:5,doNormal:true,nHeight:3,nAngle:45,nElev:40,nSpec:0.4,maxIter:900},
  {name:"Baroque Elephant",ftype:0,cx:'0.3060',cy:'0.0230',scale:0.015,palette:0,doNormal:true,nHeight:2.5,nAngle:20,nElev:55,nSpec:0.6,maxIter:800},
  {name:"Black Filaments",ftype:0,cx:'-1.2560',cy:'0.3810',scale:0.008,palette:3,doNormal:false,doDE:true,deThick:1.5,maxIter:1000},
  {name:"Mini-Mandelbrot",ftype:0,cx:'-1.7490291342',cy:'0.0',scale:0.0000005,palette:6,doNormal:true,nHeight:2,nAngle:30,nElev:60,nSpec:0.3,maxIter:2000},
  // ── Burning Ship ────────────────────────────────────────────────
  {name:"Stern on fire",ftype:2,cx:'-1.7534',cy:'-0.0309',scale:0.025,palette:0,doNormal:true,nHeight:3.5,nAngle:58,nElev:35,nSpec:0.65,maxIter:900},
  {name:"Armada",ftype:2,cx:'-1.7589',cy:'0.0015',scale:0.004,palette:0,doNormal:true,nHeight:4,nAngle:50,nElev:30,nSpec:0.7,maxIter:1200},
  {name:"Jagged coast",ftype:2,cx:'-0.45',cy:'-0.56',scale:1.45,palette:0,doNormal:true,nHeight:3.6,nAngle:58,nElev:36,nSpec:0.62,maxIter:900},
  {name:"Julia spirale",ftype:1,cx:'0',cy:'0',scale:3,jre:-0.74,jim:0.12,palette:7,doStripe:true,stripeF:1.2,stripeM:0.4,maxIter:700},
  {name:"Julia dragon",ftype:1,cx:'0',cy:'0',scale:3,jre:-0.7,jim:0.27,palette:2,doNormal:true,nHeight:2,nAngle:45,nElev:50,nSpec:0.5,maxIter:800},
  {name:"Julia lapin",ftype:1,cx:'0',cy:'0',scale:3,jre:-0.4,jim:0.6,palette:3,doNormal:true,nHeight:1.5,nAngle:30,nElev:60,nSpec:0.3,maxIter:700},
  {name:"Julia Lace Island",ftype:1,cx:'0',cy:'0',scale:3,jre:0.285,jim:0.01,palette:1,doDE:true,deThick:1.2,doNormal:true,nHeight:1.8,maxIter:900},
  {name:"Phoenix Vortex",ftype:7,cx:'0',cy:'0',scale:2.8,jre:-0.25,jim:0.54,phoenixP:0.42,palette:2,doDE:true,deThick:1.6,maxIter:900},
  {name:"Phoenix dragon",ftype:7,cx:'0',cy:'0',scale:2.5,jre:0.566,jim:-0.5,phoenixP:0.3,palette:4,doNormal:true,nHeight:2.2,nAngle:20,nElev:55,maxIter:800},
  {name:"Newton z⁴ pastel",ftype:4,newtonDegree:4,cx:'0',cy:'0',scale:3,palette:6,doNormal:false,doDE:false,maxIter:500},
  {name:"Newton z⁵ Star",ftype:4,newtonDegree:5,cx:'0',cy:'0',scale:3,palette:3,doNormal:false,maxIter:600},
  {name:"Newton z³ dramatique",ftype:4,cx:'0.1',cy:'0.1',scale:2,palette:0,doDE:true,deThick:1.8,maxIter:500},
  // ── Multicorn / Celtic / Magnet ────────────────────────────────────
  {name:"Multicorn dentelle",ftype:3,cx:'0',cy:'0',scale:3,palette:5,doNormal:true,nHeight:2,nAngle:45,nElev:45,nSpec:0.4,maxIter:700},
  {name:"Celtic Knots",ftype:8,cx:'-0.5',cy:'0',scale:2.5,palette:2,doNormal:true,nHeight:2.5,nAngle:30,nElev:50,nSpec:0.5,maxIter:800},
  {name:"Magnet bulles",ftype:5,cx:'0',cy:'0',scale:3,palette:1,doNormal:true,nHeight:1.5,nAngle:60,nElev:40,nSpec:0.3,maxIter:600},
  {name:"Multibrot 3 lobes",ftype:10,cx:'0',cy:'0',scale:3,fracExp:3,palette:3,doNormal:true,nHeight:2.4,nAngle:48,nElev:54,nSpec:0.24,doDE:true,deThick:0.85,maxIter:900},
  {name:"Organic Multibrot",ftype:10,cx:'0',cy:'0',scale:3,fracExp:3.7,palette:6,doNormal:true,nHeight:1.9,nAngle:26,nElev:60,nSpec:0.14,doStripe:true,stripeF:0.8,stripeM:0.18,maxIter:900},
  
  // ── Bitwise & Mandelbox ───────────────────────────────────────────────
  {name:"Sierpinski AND",ftype:29,cx:'0',cy:'0',scale:4.0,palette:2,doNormal:false,doDE:false,maxIter:200},
  {name:"XOR Damier",ftype:30,cx:'0',cy:'0',scale:4.0,palette:5,doNormal:false,doDE:false,maxIter:200},
  {name:"Mandelbox Knots",ftype:31,cx:'0',cy:'0',scale:3.2,palette:3,doNormal:true,nHeight:3.0,nAngle:45,nElev:50,nSpec:0.55,maxIter:900},
  {name:"Mandelbox Dentelle",ftype:31,cx:'0.3',cy:'0.1',scale:1.4,palette:1,doNormal:true,nHeight:3.5,nAngle:30,nElev:55,nSpec:0.6,doDE:true,deThick:1.1,maxIter:1000},
    {name:"BS Julia Flammes",ftype:32,cx:'0',cy:'0',scale:3.5,jre:-1.5,jim:0.0,palette:0,doNormal:true,nHeight:3.0,nAngle:50,nElev:40,nSpec:0.6,maxIter:900},
    {name:"BS Julia Abysse",ftype:32,cx:'0',cy:'0',scale:3.5,jre:-0.8,jim:0.4,palette:3,doNormal:true,nHeight:2.5,nAngle:30,nElev:55,nSpec:0.4,doDE:true,deThick:1.2,maxIter:1000},
  // ── Cosinus Julia ────────────────────────────────────────────────
            {name:"Collatz Filaments",ftype:34,cx:'0',cy:'0',scale:5.0,palette:3,doNormal:true,nHeight:2.5,nAngle:45,nElev:50,nSpec:0.45,maxIter:300},
    {name:"Collatz Toile",ftype:34,cx:'0.2',cy:'0.1',scale:3.0,palette:0,doDE:true,deThick:1.4,doNormal:true,nHeight:2.0,maxIter:400},
  {name:"Barnsley 2 Cristaux",ftype:35,cx:'0',cy:'0',scale:3.0,palette:5,doNormal:true,nHeight:2.0,nAngle:45,nElev:50,nSpec:0.45,maxIter:600},
  {name:"Barnsley 3 Geode",ftype:36,cx:'0',cy:'0',scale:3.0,palette:2,doNormal:true,nHeight:2.5,nAngle:30,nElev:55,nSpec:0.5,doDE:true,deThick:1.1,maxIter:600},
  // ── Manowar & Spider ────────────────────────────────────────────
  {name:"Manowar Toile",ftype:37,cx:'0',cy:'0',scale:3.0,palette:0,doNormal:true,nHeight:2.2,nAngle:45,nElev:45,nSpec:0.5,maxIter:800},
  {name:"Manowar DE",ftype:37,cx:'0.2',cy:'0.1',scale:2.0,palette:3,doDE:true,deThick:1.3,doNormal:true,nHeight:1.8,maxIter:900},
  {name:"Spider Spirals",ftype:38,cx:'0',cy:'0',scale:3.0,palette:7,doNormal:true,nHeight:2.0,nAngle:30,nElev:50,nSpec:0.4,maxIter:800},
  {name:"Spider Details",ftype:38,cx:'-0.1',cy:'0.1',scale:1.5,palette:1,doStripe:true,stripeF:1.0,stripeM:0.35,doNormal:true,nHeight:1.5,maxIter:1000},
  {name:"Sinus plumes",ftype:18,cx:'0',cy:'0',scale:3,jre:1.0,jim:0.1,palette:3,doNormal:true,nHeight:1.8,nAngle:45,nElev:50,maxIter:600},
  {name:"Cosinus floral",ftype:9,cx:'0',cy:'0',scale:3,jre:0.6,jim:0.4,palette:6,doNormal:true,nHeight:2,nAngle:30,nElev:55,maxIter:700},
  {name:"Nova spirale",ftype:21,cx:'0',cy:'0',scale:3,palette:2,doNormal:true,nHeight:2,nAngle:45,nElev:45,maxIter:600}];

function surprise(){
  const v=VIEW_BANK[Math.floor(Math.random()*VIEW_BANK.length)];
  applyState({...visualDefaults(),...v},{push:true,renderNow:true});
  toast(t('ui.randomTitle'), v.name);
}

// On first load (no URL hash), show a random view
function adaptiveScale(baseScale){
  const r=wrap.getBoundingClientRect();
  const aspect=r.width/r.height;
  if(aspect<1) return baseScale/aspect;
  return baseScale;
}
function maybeRandomStart(){
  if(!location.hash||location.hash.length<=1){
    // Always start on Mandelbrot, Fire palette, default view
    state={...state,...visualDefaults(),ftype:0,palette:0,palShift:0,palCycles:1,
      cx:new D('-0.5'),cy:new D('0'),scale:adaptiveScale(4.2),maxIter:500};
    // Note: when Buddha is loaded, buddhaDefaultView() will be called
  }
}


