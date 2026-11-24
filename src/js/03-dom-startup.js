// ── HELPERS ─────────────────────────────────────────────────────────
const DOM_CACHE=new Map();
const $=id=>{
  let el=DOM_CACHE.get(id);
  if(!el){
    el=document.getElementById(id);
    if(el) DOM_CACHE.set(id,el);
  }
  return el;
};
const $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
const DOM_LIST_CACHE=new Map();
function cachedList(sel,root=document){
  const key=(root===document?'document':'root')+'::'+sel;
  let list=DOM_LIST_CACHE.get(key);
  if(!list){
    list=Array.from(root.querySelectorAll(sel));
    DOM_LIST_CACHE.set(key,list);
  }
  return list;
}
function invalidateDOMLists(){ DOM_LIST_CACHE.clear(); }
function warmDOM(ids){ ids.forEach(id=>$(id)); }
function initDomLayer(){
  warmDOM([
    'tourCountLabel','otherFracLabel','appRoot','splash','sidebar','selCanvas','canvasWrap',
    'tourBanner','aideModal','exportModal'
  ]);
  invalidate3dDOM();
  invalidateDOMLists();
  get3dDOM();
}

const MAIN_DOM_IDS=[
  'sideRe','sideIm','sideZoom','sideEngine','infoFpsLine','infoResLine','sideFps','sideRes','activeEffects','metric-iter','hudRe','hudIm','hudZoom',
  'fractDesc','fracType','palette','customPalEditor','trapType','qualityMode','iter','iterVal','powerSettingsSection',
  'paletteShift','shiftVal','paletteCycles','cycVal','fxNormal','nheight','nheightVal','nangle','nangleVal',
  'nelev','nelevVal','nspec','nspecVal','fxDE','deThick','deVal','fxTrap','trapInt','trapIntVal','trapRad','trapRadVal',
  'fxStripe','stripeF','stripeFVal','stripeM','stripeMVal','jre','jreVal','jim','jimVal','phoenixP','phoenixVal',
  'expLabel','multibrotExp','expVal','multibrotHint','newtonDegree','newtonVal','juliaBlock','juliaPresetGrid','phoenixBlock',
  'expBlock','newtonBlock','normalDetails','deDetails','trapDetails','stripeDetails','undoBtn','exportBtn','openSidebarBtn'
];
function getMainDOM(){
  if(runtime.mainDom) return runtime.mainDom;
  const dom={};
  MAIN_DOM_IDS.forEach(id=>dom[id]=$(id));
  runtime.mainDom=dom;
  return dom;
}
function invalidateMainDOM(){ runtime.mainDom=null; }
function currentPrimaryTab(){
  return document.querySelector('.tab.active')?.dataset.tab || 'home';
}
function syncSettingsPanelByMode(){
  const is3d=document.body.classList.contains('mode3d');
  const settings2d=document.querySelector('.tabpanel[data-panel="settings"]');
  const settings3d=document.getElementById('panel3d');
  if(!settings2d || !settings3d) return;
  if(window.innerWidth>1000){
    settings2d.classList.toggle('active',!is3d);
    settings3d.classList.toggle('active',is3d);
    return;
  }
  const primaryTab=currentPrimaryTab();
  const showSettings=(primaryTab==='settings');
  settings2d.classList.toggle('active',showSettings && !is3d);
  settings3d.classList.toggle('active',showSettings && is3d);
}
function syncModeChrome(){
  const dom=getMainDOM();
  const is3d=document.body.classList.contains('mode3d');
  smartSetDisplay(dom.undoBtn,'');
  smartSetDisplay(dom.exportBtn,'');
  if(dom.openSidebarBtn){
    const label='☰';
    if(dom.openSidebarBtn.textContent!==label) dom.openSidebarBtn.textContent=label;
    dom.openSidebarBtn.title=ux('navDrawer');
  }
  syncSettingsPanelByMode();
}
function force3DLayoutRecovery(){
  const kick=()=>{
    if(!document.body.classList.contains('mode3d')) return;
    runtime3d.dirty=true;
    canvasW3d=0;
    canvasH3d=0;
    if(typeof resize3d==='function') resize3d();
    if(typeof requestRender3dImmediate==='function') requestRender3dImmediate();
  };
  requestAnimationFrame(()=>requestAnimationFrame(kick));
  setTimeout(kick,60);
  setTimeout(kick,180);
  setTimeout(kick,420);
  setTimeout(kick,900);
}
function initStartupState(){
  loadPrefs();
  buildUI();
  invalidate3dDOM();
  document.querySelectorAll('.app-version').forEach(el=>{el.textContent='v'+APP_VERSION;});
  updateDynamicFractalCopy();
  maybeRandomStart();
  loadURLState();
  sanitizeStateForProfile();
  syncDesktopShell();
  if(runtimeProfile.disableEffects){uiPrefs.advanced=false;uiPrefs.debug=false;}
}
function initStartupEvents(){
  setupBindings();
}
function initStartupUI(){
  updateUI();
  applyUiPrefs();
  updateHudVisibility();
  syncModeChrome();
  resizeCanvas();
  if(window.innerWidth>1000) stabilizeDesktopLayout();
  if(window.innerWidth>1000 && (!location.hash||location.hash.length<=1)){
    const settle=()=>{ resetView(false); requestRender(); };
    setTimeout(settle,120);
    setTimeout(settle,320);
    setTimeout(settle,640);
  }
  // Load the saved profile, then start the 2D benchmark
  try{
    const saved=storageGet(PERF_PROFILE_KEY,'');
    if(saved&&PERF_PROFILES[saved]){
      activePerfProfile=saved;
      applyPerfProfile(saved,false,false);
    } else {
      // First visit: synchronous hardware pre-detection — no benchmark yet.
      // Uses proxy signals available immediately in all browsers.
      // Goal: avoid a first-visit freeze on very weak GPUs.
      (function _preDetectProfile(){
        try{
          // 1. CPU cores — weak proxy but universal
          const cores=navigator.hardwareConcurrency||4;
          // 2. Device memory (Chrome/Edge/Android WebView only — undefined elsewhere)
          const mem=navigator.deviceMemory; // GB, undefined if unsupported
          // 3. WebGL renderer string — best GPU signal, available synchronously
          let renderer='';
          try{
            // Reuse the main context: no extra throw-away WebGL context at boot.
            if(gl){
              const ext=/firefox/i.test(navigator.userAgent)?null:gl.getExtension('WEBGL_debug_renderer_info');
              renderer=((ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))||gpuCaps.renderer||'').toLowerCase();
            }
          }catch(e){}
          // Patterns typical of very weak mobile GPUs (Adreno 300/400, Mali-T6xx/T7xx, PowerVR G6xxx)
          const weakGpuPatterns=/adreno\s*(3[0-9]{2}|4[0-9]{2})|mali-t[67][0-9]{2}|powervr\s*g6|sgx\s*5[0-9]{2}/i;
          const isWeakGpu=weakGpuPatterns.test(renderer);
          const isLowMem=mem!==undefined&&mem<=1;
          const isLowCores=cores<=2;
          if(isWeakGpu||(isLowMem&&isLowCores)){
            activePerfProfile='ultralight';
            applyPerfProfile('ultralight',false,false);
            recommendedPerfProfile='ultralight';
          }
        }catch(e){}
      })();
    }
  }catch(e){}
  // Start the 2D benchmark after the viewer is actually opened.
  // When the home screen is displayed as a real page, the main shader no longer runs behind it.
  setTimeout(()=>{ if(!document.body.classList.contains('at-home')) _runBench2d(); }, 400);
  // Load a 3D fractal from the URL
  if(globalThis.__pendingEnterMode3D!==undefined){
    const idx3d=globalThis.__pendingEnterMode3D;
    delete globalThis.__pendingEnterMode3D;
    requestAnimationFrame(()=>enterMode3D(idx3d));
  }
}

