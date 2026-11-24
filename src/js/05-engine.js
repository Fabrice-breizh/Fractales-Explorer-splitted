const App={
  runtime,
  dom:{get:$,all:$$,warm:warmDOM,get3d:get3dDOM,invalidate3d:invalidate3dDOM},
  scheduler:Scheduler,
  boot:{initDomLayer,initStartupState,initStartupEvents,initStartupUI,finalizeBoot}
};
function fractMeta(id){return FRACTALS.find(f=>f.id===id)||FRACTALS[0];}
function isAtZoomMax(scale=state&&state.scale!==undefined?state.scale:SAFE_MIN_SCALE){
  const minScale=BASE/getZoomCapForCurrentFractal();
  return scale<=minScale*1.0000001;
}
const zoomFormats={};
function fmtZoom(z,{markMax=false}={}){
  const maxSuffix=markMax?' (Max)':'';
  if(!isFinite(z))return '∞'+maxSuffix;
  if(z>=1e15){
    const [m,e]=z.toExponential(1).split('e+');
    return m.replace(/\.0$/,'')+'×10'+e.replace(/\d/g,d=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[d])+maxSuffix;
  }
  if(z>=1e3){
    const f=zoomFormats[currentLocale]||(zoomFormats[currentLocale]=new Intl.NumberFormat(currentLocale,{notation:'compact',compactDisplay:'long',maximumSignificantDigits:2,numberingSystem:'latn'}));
    return f.format(z)+maxSuffix;
  }
  return z.toFixed(z<10?2:0)+'×'+maxSuffix;
}
function round50(v){return Math.max(50,Math.round(v/50)*50);}
function split(v){const h=Math.fround(v);return[h,Math.fround(v-h)];}
function visualDefaults(){return{palette:0,palShift:0,palCycles:1.0,doNormal:false,doDE:false,doTrap:false,doStripe:false};}
// Look a fractal opens with (relief, palette). Applied by resetView, so it holds
// both when the type is chosen and when "Default view" is pressed.
const TYPE_STYLE={
  32:{doNormal:true,nHeight:3.0,palette:0},34:{doNormal:true,nHeight:2.5,palette:3},35:{doNormal:true,nHeight:2.0,palette:5},
  36:{doNormal:true,nHeight:2.5,palette:2},37:{doNormal:true,nHeight:2.2,palette:0},38:{doNormal:true,nHeight:2.0,palette:7}
};
function currentZoom(){return BASE/state.scale;}
function hasPowerControl(ftype=state.ftype){return [1,10,3,2,32,8].includes(+ftype);} // Julia, Multibrot, Multicorn, Burning Ship, Burning Ship Julia, Celtic
function hasCControl(ftype=state.ftype){return [1,7,13,18,22,32,61].includes(+ftype);} // Julia-like / c-driven fractals
function hasPhoenixControl(ftype=state.ftype){return +ftype===7;}
function hasNewtonControl(ftype=state.ftype){return +ftype===4;}
function hasShapeControls(ftype=state.ftype){return hasPowerControl(ftype)||hasCControl(ftype)||hasPhoenixControl(ftype)||hasNewtonControl(ftype)||isAttractorFractal(+ftype);}
function sectionHasVisibleControls(section){
  if(!section) return false;
  return Array.from(section.querySelectorAll('.row,.switch,.quick-grid,.preset-grid,.modal-grid')).some(el=>{
    if(el.classList.contains('hidden')) return false;
    if(el.closest('.hidden')) return false;
    const cs=getComputedStyle(el);
    return cs.display!=='none' && cs.visibility!=='hidden' && el.offsetParent!==null;
  });
}
function hideSectionIfEmpty(section){
  if(!section) return;
  const empty=!sectionHasVisibleControls(section);
  smartToggleClass(section,'hidden',empty);
}
function isMultibrot(){return state.ftype===10;}
function multibrotIntExp(){
  if(!hasPowerControl())return null;
  const exp=state.fracExp;
  const intExp=Math.round(exp);
  return isFinite(exp)&&Math.abs(exp-intExp)<1e-9?intExp:null;
}
function isSafeMultibrot(){const e=multibrotIntExp();return e!==null&&MULTIBROT_SAFE_INT_EXPS.has(e);}
// Maximum zoom by fractal according to the available engine
const MEM_FORM_MAX_ZOOM=1e13;   // deep-zoom ceiling of the two-variable formulas
const FLOAT_ZOOM_CAP=16384;     // limite float32 shader (~2^14)
// Fractals with no zoom limit (CPU or direct computation)
const NO_ZOOM_LIMIT_FTYPES=new Set([23,24]); // Lyapunov,Buddhabrot,Bitwise

function getZoomCapForCurrentFractal(){
  if(runtimeProfile.name==='legacy'&&!isCpuFractal())return 1e12;
  if(state.ftype===0) return runtimeProfile.disablePerturbation?FLOAT_ZOOM_CAP:SAFE_MAX_ZOOM;          // Mandelbrot : perturbation
  if(state.ftype===1) return (juliaPerturbOK()&&!runtimeProfile.disablePerturbation&&gl&&floatTexExt)?SAFE_MAX_ZOOM:FLOAT_ZOOM_CAP; // Julia z^2+c: perturbation; other exponents: float32
  // Phoenix, Manowar, Spider keep a second variable and cannot rebase: validated up to 1e11, capped at 1e13 for now.
  if(ABS_PFORM[state.ftype]>=7) return (absPerturbOK()&&!runtimeProfile.disablePerturbation&&gl&&floatTexExt)?Math.min(SAFE_MAX_ZOOM,MEM_FORM_MAX_ZOOM):FLOAT_ZOOM_CAP;
  if(ABS_PFORM[state.ftype]) return (absPerturbOK()&&!runtimeProfile.disablePerturbation&&gl&&floatTexExt)?SAFE_MAX_ZOOM:FLOAT_ZOOM_CAP; // abs() family, degree 2: perturbation
  if(NO_ZOOM_LIMIT_FTYPES.has(state.ftype)) return SAFE_MAX_ZOOM; // pas de limite shader
  if(isMultibrot()){
    if(!isSafeMultibrot()||runtimeProfile.disablePerturbation)return FLOAT_ZOOM_CAP;
    return SAFE_MAX_ZOOM; // integer exponents 2..8: Decimal reference orbit + exact binomial
  }
  // All other shader fractals without perturbation
  return FLOAT_ZOOM_CAP;
}
function clampScale(nextScale,{warn=true}={}){
  const minScale=BASE/getZoomCapForCurrentFractal();
  if(nextScale>=minScale)return nextScale;
  if(warn){
    const cap=getZoomCapForCurrentFractal();
    const capStr=fmtZoom(cap,{markMax:true});
    if(isMultibrot()){
      const label=`Multibrot ${state.fracExp.toFixed(3).replace(/0+$/,'').replace(/\.$/,'')}`;
      toast(t('ui.zoomLimit'),`${label} · ${capStr}`);
    } else if(NO_ZOOM_LIMIT_FTYPES.has(state.ftype)){
      // No limit: should not happen, but kept for safety
    } else {
      const name=fractMeta(state.ftype)?.name||'Cette fractale';
      toast(t('ui.zoomLimit'),`${name} · ${capStr}`);
    }
  }
  return minScale;
}
function multibrotHeavyEffectsEnabled(){return !!(state.doNormal||state.doDE||state.doTrap||state.doStripe);}
// Below this zoom the float32 shader is exact and cheaper (no orbit lookups,
// interior shortcut); perturbation takes over above it.
const PERTURB_MIN_ZOOM=1500;
function juliaPerturbOK(){ // Julia z^d+c, integer d from 2 to 8
  if(state.ftype!==1)return false;
  const e=state.fracExp||2,r=Math.round(e);
  return Math.abs(e-r)<1e-9&&r>=2&&r<=8;
}
// Burning Ship and Celtic: degree 2 only; Buffalo and Perpendicular have no exponent.
function absPerturbOK(){
  const f=state.ftype;
  if(f===6||f===11||f===13||f===7||f===37||f===38)return true;
  if(f===2||f===8||f===3||f===32)return Math.abs((state.fracExp||2)-2)<1e-9;
  return false;
}
function usePerturb(){
  if(runtimeProfile.disablePerturbation||!gl||!floatTexExt) return false;
  if(state.ftype===0) return currentZoom()>=PERTURB_MIN_ZOOM;
  // Julia z^2+c: perturbation around the view centre (other exponents: float32 only)
  if(state.ftype===1) return juliaPerturbOK()&&currentZoom()>=PERTURB_MIN_ZOOM;
  if(ABS_PFORM[state.ftype]) return absPerturbOK()&&currentZoom()>=PERTURB_MIN_ZOOM;
  if(state.ftype===10){
    const exp=multibrotIntExp();
    const zoom=currentZoom();
    if(!MULTIBROT_SAFE_INT_EXPS.has(exp)) return false;
    if(zoom<MULTIBROT_DEEP_PERTURB_ZOOM) return false;
    if(state.maxIter>14000) return false;
    if(exp>=5&&zoom>8e10&&multibrotHeavyEffectsEnabled()) return false;
    return true;
  }
  return false;
}
function applyAdaptiveSafetyBudget(){
  let changed=false;
  if(isMultibrot()){
    const z=currentZoom();
    const exp=multibrotIntExp();
    if(!isSafeMultibrot()){
      if(state.maxIter>MULTIBROT_PREVIEW_MAX_ITER){state.maxIter=MULTIBROT_PREVIEW_MAX_ITER;changed=true;}
      if(z>6e7&&state.doStripe){state.doStripe=false;changed=true;}
      if(z>6e7&&state.doTrap){state.doTrap=false;changed=true;}
    }else if(state.maxIter>MULTIBROT_SAFE_MAX_ITER){
      state.maxIter=MULTIBROT_SAFE_MAX_ITER;changed=true;
    }
    if(z>MULTIBROT_EFFECT_ZOOM_OFF){
      if(state.doTrap){state.doTrap=false;changed=true;}
      if(state.doStripe){state.doStripe=false;changed=true;}
      if(exp>=5&&state.doDE){state.doDE=false;changed=true;}
      if(exp>=5&&state.doNormal){state.doNormal=false;changed=true;}
    }
  }
  const gpuCost=canvas.width*canvas.height*Math.max(160,currentIter({exporting:true}))*(state.doNormal?1.16:1)*(state.doDE?1.12:1)*(state.doTrap?1.08:1)*(state.doStripe?1.06:1)*(isMultibrot()?(isSafeMultibrot()?1.12:1.22):1);
  if(gpuCost>4.6e9){
    if(state.doStripe){state.doStripe=false;changed=true;}
    if(state.doTrap){state.doTrap=false;changed=true;}
    if(state.quality==='full'){state.quality='progressive';changed=true;}
    const cap=isMultibrot()?(isSafeMultibrot()?8200:4200):8200;
    if(state.maxIter>cap){state.maxIter=cap;changed=true;}
  }
  return changed;
}
function isFractal3D(ftype){
  return FRACTAL_3D_IDS.has(ftype!==undefined?ftype:state.ftype);
}
function isCpuFractal(ft=state.ftype){return ft===FRACTAL_LYAPUNOV||ft===FRACTAL_BUDDHABROT||ft===FRACTAL_FOUGERE||ft===FRACTAL_LORENZ||isAttractorFractal(ft);}
function uiOverlayOpen(){
  const splash=$('splash');
  const splashVisible=!!(splash && !splash.classList.contains('out'));
  return document.body.classList.contains('at-home') ||
         splashVisible ||
         !!document.querySelector('.modal-backdrop.open');
}
function syncUiOverlayClass(){
  const open=uiOverlayOpen();
  document.body.classList.toggle('ui-overlay-open',open);
  return open;
}

function setCanvasMode(cpu){
  const blocked=syncUiOverlayClass();
  const showCpu=!!(cpu&&!blocked);
  cpuCanvas.style.display=showCpu?'block':'none';
  cpuCanvas.style.visibility=showCpu?'visible':'hidden';
  canvas.style.visibility=showCpu?'hidden':'visible';
}
const cpuRender={
  gen:0,
  mode:'gl',
  lyapunov:{key:'',done:false,running:false},
  buddha:{key:'',running:false,buffer:null,img:null,max:0,samples:0,w:0,h:0},
  fougere:{key:'',done:false,running:false},
  lorenz:{key:'',done:false,running:false},
  attractor:{key:'',done:false,running:false}
};
function enterMode3D(fractal3dIndex,{preserveState=!!globalThis.__restore3DState}={}){
  document.body.classList.add('mode3d');
  state.ftype=FRACTAL_3D_BASE+fractal3dIndex;
  state3d.fractal=fractal3dIndex;
  state3d._ssStep=0; state3d._ssFrameCount=0; // reset supersampling
  if(window.innerWidth<=1000){
    const sb=$('sidebar');
    if(sb && sb.classList.contains('open')) toggleSidebar(false);
    setPrimaryTabGlobal('home');
  }
  syncSettingsPanelByMode();
  cancelCpuRender(false);
  syncFractalSelectors(FRACTAL_3D_BASE+fractal3dIndex);
  requestUIUpdate('full');
  scheduleURLSync();
  syncModeChrome();
  // Mobile hint on first access
  if(window.innerWidth<=1000 && !storageGet('hint3d_shown','')){
    setTimeout(()=>toast(t('ui.nav3d'),'',3500),800);
    storageSet('hint3d_shown','1');
  }
  globalThis.__pendingEnterMode3D=fractal3dIndex;
  if(Fractal3D && typeof Fractal3D.start==='function'){
    try{Fractal3D.start(fractal3dIndex,{preserveState});}
    catch(err){
      console.warn(err);
      document.body.classList.remove('mode3d');
      state.ftype=0;
      delete globalThis.__pendingEnterMode3D;
      delete globalThis.__restore3DState;
      resetView(false);
      toast('WebGL 3D',ux('no3d'));
      return;
    }
    delete globalThis.__pendingEnterMode3D;
    delete globalThis.__restore3DState;
  }
  force3DLayoutRecovery();
}
function exitMode3D(){
  document.body.classList.remove('mode3d');
  const bar=document.getElementById('ssProgress3d');
  if(bar) bar.classList.remove('visible');
  // Return to Mandelbrot (id:0) if currently on a 3D fractal
  if(isFractal3D(state.ftype)){
    state.ftype=0; // Default Mandelbrot
    perturb.invalidate();
  }
  syncSettingsPanelByMode();
  if(typeof Fractal3D !== 'undefined' && Fractal3D && typeof Fractal3D.stop==='function') Fractal3D.stop();
  syncModeChrome();
  requestUIUpdate('full');
  Scheduler.requestCanvasResize();
  Scheduler.requestRender();
}
function leaveMode3DFor2D(){
  if(!document.body.classList.contains('mode3d')) return;
  document.body.classList.remove('mode3d');
  const bar=document.getElementById('ssProgress3d');
  if(bar) bar.classList.remove('visible');
  if(typeof Fractal3D !== 'undefined' && Fractal3D && typeof Fractal3D.stop==='function') Fractal3D.stop();
  syncSettingsPanelByMode();
  syncModeChrome();
  Scheduler.requestCanvasResize();
}
function cancelCpuRender(clearBuddha=false){
  cpuRender.gen++;
  cpuRender.lyapunov={key:'',done:false,running:false};
  cpuRender.lorenz={key:'',done:false,running:false};
  if(cpuRender.attractor.worker)cpuRender.attractor.worker.terminate();
  if(cpuRender.attractor.running)hideBuddhaProgress();
  cpuRender.attractor={key:'',done:false,running:false};
  stopBuddhaJob(cpuRender.buddha);
  if(cpuRender.fougere) cpuRender.fougere={key:'',done:false,running:false};
  if(clearBuddha){
    cpuRender.buddha={key:'',running:false,bufR:null,bufG:null,bufB:null,maxR:0,maxG:0,maxB:0,samples:0,w:0,h:0};
    const wrap=$('buddhaProgress');if(wrap)wrap.classList.remove('visible');
  }
}
function currentEngineLabel(){
  if(state.ftype===FRACTAL_FOUGERE)return 'CPU · Barnsley';
  if(state.ftype===FRACTAL_LORENZ)return 'CPU · Lorenz';
  if(isAttractorFractal())return 'CPU · '+fractMeta(state.ftype).name;
  if(state.ftype===FRACTAL_LYAPUNOV)return 'Lyapunov';
  if(state.ftype===FRACTAL_BUDDHABROT)return 'Buddhabrot';
  if(runtimeProfile.name==='legacy')return 'CPU legacy';
  return usePerturb()?'Perturbation':'Standard';
}

function syncCpuMode(){
  if(state.ftype!==FRACTAL_BUDDHABROT&&!cpuRender.attractor.running) hideBuddhaProgress();
  const cpu=isCpuFractal()||runtimeProfile.name==='legacy';

  // Important: apply setCanvasMode on every frame, not only during a
  // CPU/GL change. Otherwise an overlay opened while CPU mode is already active
  // peut laisser cpuCanvas visible au-dessus de l'UI.
  setCanvasMode(cpu);

  if(cpu){
    cpuRender.mode='cpu';
  }else{
    if(cpuRender.mode!=='gl') cancelCpuRender(false);
    cpuRender.mode='gl';
  }
}
function clearCpuCanvas(){
  if(cpuCtx){
    cpuCtx.save();
    cpuCtx.globalCompositeOperation='copy';
    cpuCtx.fillStyle='#000';
    cpuCtx.fillRect(0,0,cpuCanvas.width,cpuCanvas.height);
    cpuCtx.restore();
  }
}
function toast(title,text,duration){
  const el=document.createElement('div');
  el.className='toast';
  const strong=document.createElement('strong');
  strong.textContent=title||'';
  const body=document.createElement('div');
  body.textContent=text||'';
  el.appendChild(strong);
  el.appendChild(body);
  $('toasts').appendChild(el);
  setTimeout(()=>el.remove(),duration||2800);
}
function setStatus(text,kind=''){
  if(text===runtime.lastStatusText && kind===runtime.lastStatusKind) return;
  runtime.lastStatusText=text;
  runtime.lastStatusKind=kind;
  if(text&&text!=='Ready'&&text!=='WebGL restored')toast('',text);
}

function updateProfileUI(){
  if(typeof globalThis.buildSidebarProfileBtns==='function') globalThis.buildSidebarProfileBtns();
}
function sanitizeStateForProfile(){
  state.maxIter=Math.min(state.maxIter, runtimeProfile.maxIterCap);
  if(runtimeProfile.disableEffects){state.doNormal=false;state.doDE=false;state.doTrap=false;state.doStripe=false;}
  if(runtimeProfile.name==='legacy'){
    if(!LEGACY_SUPPORTED.has(state.ftype)&&!isCpuFractal(state.ftype))state.ftype=0;
    if(hasPowerControl(state.ftype) && (!isFinite(state.fracExp)||state.fracExp<2))state.fracExp=(state.ftype===10?3:2);
  }
}
function renderLegacyStandard(W,H,iters){
  if(!cpuCtx)return;
  setCanvasMode(true);
  const img=cpuCtx.createImageData(W,H),data=img.data;
  const aspect=W/H;
  const ft=LEGACY_SUPPORTED.has(state.ftype)?state.ftype:0;
  const exp=(ft===0?2:Math.max(2,Math.min(8,state.fracExp||2)));
  const maxIt=Math.max(80,Math.min(iters,runtimeProfile.maxIterCap));
  for(let py=0;py<H;py++){
    const im=(0.5-py/H)/aspect*state.scale+state.cy.toNumber();
    for(let px=0;px<W;px++){
      const re=(px/W-0.5)*state.scale+state.cx.toNumber();
      let x=0,y=0,cx=re,cy=im;
      if(ft===1||ft===32){x=re;y=im;cx=state.jre;cy=state.jim;}
      let escaped=false,n=0,x2=0,y2=0;
      for(n=0;n<maxIt;n++){
        x2=x*x;y2=y*y;
        if(!Number.isFinite(x2+y2)||x2+y2>65536){escaped=true;break;}
        let nx,ny;
        if([1,2,3,8,10,32].includes(ft)){
          let zx=x,zy=y;
          if(ft===2||ft===32){zx=Math.abs(zx);zy=Math.abs(zy);}
          if(ft===3)zy=-zy;
          const r=Math.hypot(zx,zy),ang=Math.atan2(zy,zx),rd=Math.pow(r,exp);
          let pr=rd*Math.cos(ang*exp),pi=rd*Math.sin(ang*exp);
          if(ft===8)pr=Math.abs(pr);
          nx=pr+cx;ny=pi+cy;
        }else if(ft===34){
          const cr=Math.cos(Math.PI*x)*Math.cosh(Math.PI*y);
          const ci=-Math.sin(Math.PI*x)*Math.sinh(Math.PI*y);
          nx=(2+7*x-((2+5*x)*cr-5*y*ci))*.25+cx;
          ny=(7*y-((2+5*x)*ci+5*y*cr))*.25+cy;
        }else{nx=x2-y2+cx;ny=2*x*y+cy;}
        x=nx;y=ny;
      }
      const off=(py*W+px)*4;
      if(!escaped){data[off]=0;data[off+1]=0;data[off+2]=0;data[off+3]=255;continue;}
      const mag=x*x+y*y;
      const smooth=n+1-Math.log(Math.log(Math.max(4,Number.isFinite(mag)?mag:65536))/Math.log(65536))/Math.log(ft===0||ft===34?2:exp);
      const rgb=builtinPalColor(state.palette,((smooth/64)%1+1)%1).map(v=>Math.round(v*255));
      data[off]=rgb[0];data[off+1]=rgb[1];data[off+2]=rgb[2];data[off+3]=255;
    }
  }
  cpuCtx.putImageData(img,0,0);
}


function autoIter(){
  const z=Math.max(1,BASE/state.scale);
  const curve=260+95*Math.log10(z+1);
  const dense=[0,2,3,10,11,12,19,20].includes(state.ftype)?1.35:1.0;
  const newton=[4,21].includes(state.ftype)?0.78:1.0;
  return Math.min(MAX_ITER,round50(curve*dense*newton));
}
function currentIter({exporting=false}={}){
  const capped=Math.min(runtimeProfile.maxIterCap||MAX_ITER, isMultibrot()?(isSafeMultibrot()?MULTIBROT_SAFE_MAX_ITER:MULTIBROT_PREVIEW_MAX_ITER):MAX_ITER, MAX_ITER);
  const fin=Math.min(capped,Math.max(state.maxIter,autoIter()));
  if(exporting||state.quality==='full')return fin;
  if(state.quality==='fast')return Math.max(100,round50(fin*0.25));
  // At depth (perturbation) and during hold-to-zoom, cutting iterations while
  // the view moves turned whole regions black and made them flicker as the
  // budget changed: keep every iteration and save time on resolution instead.
  if(runtime.interacting&&(runtime.holdZoom||usePerturb()))return fin;
  const im=runtime.interIterMul||1; // lowered only if even the lowest resolution is too slow
  if(runtime.interacting&&usePerturb())return Math.max(64,round50(fin*0.22*im));
  if(runtime.interacting)return Math.max(50,round50(fin*0.25*im));
  return fin;
}

