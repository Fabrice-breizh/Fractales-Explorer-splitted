// Share current URL (compact state encoded in hash), with clipboard fallback
function buildShareUrl(){
  const url=new URL(location.href);
  url.hash=buildCompactHash();
  return url.toString();
}
async function copyShare(){
  const url=buildShareUrl();
  const shareData={title:'Fractal Explorer',text:fractMeta(state.ftype).name,url};
  if(navigator.share){
    try{
      await navigator.share(shareData);
      return;
    }catch(err){
      if(err&&err.name==='AbortError') return;
    }
  }
  try{
    if(navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(url);
      toast(t('ui.linkCopied'),t('ui.linkCopiedDesc'));
      return;
    }
  }catch(err){}
  prompt(t('ui.shareCopy'),url);
}


function updateFavoritesExportHint(favs){
  const count=(favs||[]).length;
  const exported=+storageGet('frac-favs-export-count','0');
  const needs=count>0&&exported<count;
  ['exportFavsBtn','desktopExportFavsBtn'].forEach(id=>{const b=$(id); if(b) b.classList.toggle('pulse-hint',needs);});
}
function updateTopFractalName(){
  const el=$('topFractalName');
  if(!el) return;
  const meta=fractMeta(state.ftype);
  const name=meta?.name||'';
  smartSetText(el,name);
  el.title=ux('currentFractalPrefix')+name;
}
// (The desktop left panel is gone; its only remaining job is the title.)
function syncAttractorUI(){
  const block=$('attractorBlock');if(!block)return;
  const on=isAttractorFractal();
  block.classList.toggle('hidden',!on);
  if(!on)return;
  const vals=attractorParams();
  ATTR_KEYS.forEach((k,i)=>{
    const el=$(k);if(!el)return;
    if(document.activeElement!==el)el.value=Math.round(vals[i]*100);
    $(k+'Val').textContent=vals[i].toFixed(2);
  });
  $('attrDRow').style.display=state.ftype===FRACTAL_HOPALONG?'none':'';
}
function updateDesktopLeftPanel(){
  updateTopFractalName();
}
function setPrimaryTabGlobal(tabName){
  if(tabName==='3d') tabName='settings';
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===tabName));
  document.querySelectorAll('.tabpanel').forEach(p=>{
    if(p.id==='panel3d') return;
    p.classList.toggle('active',p.dataset.panel===tabName);
  });
  syncSettingsPanelByMode();
  if(typeof requestUIUpdate==='function') requestUIUpdate('view');
}
function stabilizeDesktopLayout(){
  const kick=()=>{scheduleResizeCanvas(); requestRender();};
  requestAnimationFrame(()=>{
    kick();
    requestAnimationFrame(kick);
  });
  setTimeout(kick,60);
  setTimeout(kick,180);
  setTimeout(kick,420);
}
function syncDesktopShell(){
  const desktop=window.innerWidth>1000;
  const app=$('appRoot');
  if(!app) return;
  if(desktop && currentPrimaryTab()!=='settings'){
    setPrimaryTabGlobal('settings');
  }
  if(desktop) stabilizeDesktopLayout();
}

// Favourites — localStorage persistence
function sanitizeFavoriteName(value,fallback=''){
  const raw=(value===undefined||value===null)?'':String(value);
  const cleaned=raw.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
  return (cleaned||fallback||fractMeta(state.ftype).name).slice(0,120);
}
function favoritePreviewSource(){
  if(document.body.classList.contains('mode3d') && $('glc3d')?.width) return $('glc3d');
  const cpu=$('cpuCanvas');
  if((isCpuFractal()||runtimeProfile.name==='legacy') && cpu?.width && cpu?.height) return cpu;
  const main=$('glc');
  if(main?.width && main?.height) return main;
  return cpu?.width?cpu:null;
}
function favoriteThumbnailHasContent(ctx,w,h){
  try{
    const data=ctx.getImageData(0,0,w,h).data;
    let samples=0,visible=0,varied=0;
    for(let i=0;i<data.length;i+=16){
      const r=data[i],g=data[i+1],b=data[i+2],a=data[i+3];
      const max=Math.max(r,g,b),min=Math.min(r,g,b);
      if(a>8 && r+g+b>12) visible++;
      if(a>8 && max-min>4) varied++;
      samples++;
    }
    return visible>Math.max(6,samples*0.004)||varied>Math.max(5,samples*0.004);
  }catch(e){return true;}
}
function makeFavoriteThumbnailFromCanvas(src){
  try{
    if(!src||!src.width||!src.height) return '';
    const thumb=document.createElement('canvas');
    thumb.width=176; thumb.height=110;
    const ctx=thumb.getContext('2d',{alpha:false});
    if(!ctx) return '';
    ctx.fillStyle='#000';
    ctx.fillRect(0,0,thumb.width,thumb.height);
    const ratio=Math.max(thumb.width/src.width, thumb.height/src.height);
    const dw=src.width*ratio, dh=src.height*ratio;
    const dx=(thumb.width-dw)/2, dy=(thumb.height-dh)/2;
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(src,dx,dy,dw,dh);
    if(!favoriteThumbnailHasContent(ctx,thumb.width,thumb.height)) return '';
    return thumb.toDataURL('image/webp',0.82);
  }catch(e){return '';}
}
function makeFavoriteThumbnailFromWebGL(src,ctxGL){
  try{
    if(!src||!src.width||!src.height||!ctxGL||ctxGL.isContextLost?.()) return '';
    const w=src.width,h=src.height;
    ctxGL.bindFramebuffer(ctxGL.FRAMEBUFFER,null);
    if(ctxGL.finish) ctxGL.finish();
    const pixels=new Uint8Array(w*h*4);
    ctxGL.readPixels(0,0,w,h,ctxGL.RGBA,ctxGL.UNSIGNED_BYTE,pixels);
    const copy=document.createElement('canvas');
    copy.width=w; copy.height=h;
    const cctx=copy.getContext('2d',{alpha:false});
    if(!cctx) return '';
    const img=cctx.createImageData(w,h);
    const row=w*4;
    for(let y=0;y<h;y++){
      const srcStart=(h-1-y)*row;
      const dstStart=y*row;
      img.data.set(pixels.subarray(srcStart,srcStart+row),dstStart);
    }
    cctx.putImageData(img,0,0);
    return makeFavoriteThumbnailFromCanvas(copy);
  }catch(e){return '';}
}
function captureFavoriteThumbnail(){
  try{
    const src=favoritePreviewSource();
    if(!src||!src.width||!src.height) return '';
    let data='';
    if(src.id==='glc' && typeof gl!=='undefined' && gl && !glLost){
      const snap=rtSnapshotCanvas();
      data=snap?makeFavoriteThumbnailFromCanvas(snap):'';
      if(data) return data;
    }
    if(src.id==='glc3d' && typeof gl3!=='undefined' && gl3){
      data=makeFavoriteThumbnailFromWebGL(src,gl3);
      if(data) return data;
    }
    data=makeFavoriteThumbnailFromCanvas(src);
    return data||'';
  }catch(e){return '';}
}
function normalizeFavoriteEntry(fav){
  if(!fav||typeof fav!=='object'||!fav.state||typeof fav.state!=='object') return null;
  const ftype=Number.isFinite(+fav.state.ftype)?+fav.state.ftype:state.ftype;
  const zoom=Number.isFinite(+fav.state.scale)&&+fav.state.scale!==0?fmtZoom(BASE/(+fav.state.scale)):'';
  const fallback=(fractMeta(ftype).name+(zoom?' '+zoom:''));
  return Object.assign({},fav,{
    state:{...URL_STATE_DEFAULTS,...sanitizeStatePatch(fav.state)},
    name:sanitizeFavoriteName(fav.name,fallback),
    date:fav.date||new Date().toISOString(),
    thumbnail:(typeof fav.thumbnail==='string'&&fav.thumbnail.startsWith('data:image/'))?fav.thumbnail:''
  });
}
function persistFavorites(favs){
  if(storageSet(APP_KEYS.favorites,JSON.stringify(favs)))return true;
  toast(ux('saveFailed'),ux('saveFailedDesc'));
  return false;
}
function saveFavorites(name){
  const favs=loadFavorites();
  const fallback=fractMeta(state.ftype).name+' '+fmtZoom(BASE/state.scale);
  favs.unshift({
    name:sanitizeFavoriteName(name,fallback),
    date:new Date().toISOString(),
    state:snapshot(),
    thumbnail:captureFavoriteThumbnail()
  });
  if(!persistFavorites(favs))return;
  renderSaved();toast(t('ui.favoriteSaved'),t('ui.favoriteSavedDesc'));
}
function loadFavorites(){
  try{
    const raw=JSON.parse(storageGet(APP_KEYS.favorites,'[]'));
    if(!Array.isArray(raw)) return [];
    return raw.map(normalizeFavoriteEntry).filter(Boolean);
  }catch(e){return[];}
}
// Set by the favourites menu of the top bar: re-fits it when the list changes.
let favPopLayout=null;
function renderSaved(){
  const favs=loadFavorites();
  const fc=$('favCount');if(fc)fc.textContent=favs.length?'('+favs.length+')':'';
  ['savedList','desktopFavoritesList'].forEach(hostId=>{
    const host=$(hostId); if(!host) return;
    host.innerHTML='';
    if(!favs.length){
      const empty=document.createElement('div');
      empty.className='muted';
      empty.style.fontSize='12px';
      empty.textContent=t('saved.empty');
      host.appendChild(empty);
      return;
    }
    favs.forEach((fav,idx)=>{
      const item=document.createElement('div');item.className='saved-item';
      const main=document.createElement('div');main.className='saved-main';
      const thumb=document.createElement(fav.thumbnail?'img':'div');
      thumb.className='saved-thumb'+(fav.thumbnail?'':' placeholder');
      if(fav.thumbnail){
        thumb.src=fav.thumbnail;
        thumb.alt='';
        thumb.loading='lazy';
        thumb.decoding='async';
      }else{
        thumb.textContent=ux('viewThumbnail');
      }
      const details=document.createElement('div');details.className='saved-meta';
      const title=document.createElement('strong');
      title.style.fontSize='12px';
      title.textContent=sanitizeFavoriteName(fav.name,fractMeta(fav.state.ftype).name);
      const small=document.createElement('small');
      const zoom=fmtZoom(BASE/fav.state.scale);
      small.textContent=fractMeta(fav.state.ftype).name+' · '+zoom;
      details.appendChild(title);
      details.appendChild(small);
      main.appendChild(thumb);main.appendChild(details);
      const actions=document.createElement('div');actions.className='saved-actions';
      const openBtn=document.createElement('button');openBtn.className='btn sm fav-open-btn';openBtn.type='button';openBtn.textContent=t('saved.open');
      const delBtn=document.createElement('button');delBtn.className='btn sm danger';delBtn.type='button';delBtn.textContent='✕';
      openBtn.onclick=()=>applyState(fav.state,{push:true,renderNow:true});
      delBtn.onclick=()=>{const next=loadFavorites();next.splice(idx,1);if(persistFavorites(next))renderSaved();};
      actions.appendChild(openBtn);actions.appendChild(delBtn);
      item.appendChild(main);item.appendChild(actions);
      host.appendChild(item);
    });
  });
  updateFavoritesExportHint(favs);
  if(favPopLayout)favPopLayout();
}
function exportFavorites(){
  const favs=loadFavorites();
  if(!favs.length){toast(t('ui.exportMenuNone'),t('ui.exportMenuNoneDesc'));return;}
  const data=JSON.stringify({version:2,app:'Fractal Explorer',date:new Date().toISOString(),favorites:favs},null,2);
  const blob=new Blob([data],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='fractales-favoris.json';a.click();
  URL.revokeObjectURL(a.href);try{localStorage.setItem('frac-favs-export-count',String(favs.length));}catch(e){} updateFavoritesExportHint(favs);toast(t('ui.exportMenuDone'),t('ui.exportMenuDoneDesc'));
}
function importFavorites(file){
  const reader=new FileReader();
  reader.onload=function(e){
    try{
      const data=JSON.parse(e.target.result);
      const raw=data.favorites||data;
      if(!Array.isArray(raw)){toast(t('ui.importError'),t('ui.importErrorDesc'));return;}
      const imported=raw.map(normalizeFavoriteEntry).filter(Boolean);
      if(!imported.length){toast(t('ui.importError'),t('ui.importErrorDesc'));return;}
      const existing=loadFavorites();
      const merged=[...imported,...existing];
      if(!persistFavorites(merged))return;
      renderSaved();toast(t('ui.importDone'),imported.length+' '+t('ui.favoriteSaved').toLowerCase());
    }catch(err){toast(t('ui.importReadError'),t('ui.importReadErrorDesc'));}
  };
  reader.readAsText(file);
}
// Update sidebar info panels
{
  const src=$('hudZoom'),dst=$('zoomReadout');
  if(src&&dst){const sync=()=>{if(dst.textContent!==src.textContent)dst.textContent=src.textContent;};
    new MutationObserver(sync).observe(src,{childList:true,characterData:true,subtree:true});sync();}
  // the mini-map follows the same readouts (centre and zoom)
  const mm=()=>MiniMap.update();
  for(const id of ['hudZoom','hudRe','hudIm']){const el=$(id);if(el)new MutationObserver(mm).observe(el,{childList:true,characterData:true,subtree:true});}
  window.addEventListener('resize',mm);
  new MutationObserver(mm).observe(document.body,{attributes:true,attributeFilter:['class']});
}
// ── Immersive full screen: the interface fades out after 3 s without any
// pointer, touch or key activity, and comes back at the first one (that first
// touch only brings it back: it does not also act on the picture).
const Immersive={timer:0,
  wake(){
    clearTimeout(this.timer);
    document.body.classList.remove('immersive');
    if(!document.fullscreenElement)return;
    this.timer=setTimeout(()=>{
      if(!document.fullscreenElement||uiOverlayOpen()||document.body.classList.contains('at-home'))return;
      // not while the pointer rests on the interface itself
      if(document.querySelector('.topbar:hover,.sidebar:hover,.zoom-btns:hover,.minimap:hover,.fav-pop:hover'))return this.wake();
      document.body.classList.add('immersive');
    },3000);
  }
};
for(const ev of ['mousemove','wheel','keydown'])window.addEventListener(ev,()=>Immersive.wake(),{passive:true,capture:true});
window.addEventListener('touchstart',e=>{
  if(document.body.classList.contains('immersive')){e.preventDefault();e.stopPropagation();}
  Immersive.wake();
},{passive:false,capture:true});
// ── Mini-map ────────────────────────────────────────────────────────
// The fractal at its default view, in the current palette and parameters,
// with a frame (or a dot, once the view is smaller than a few pixels) where
// the view is. Clicking it goes back to the default view.
const MiniMap={key:'',bounds:null,timer:0,
  visible(){
    if(document.body.classList.contains('mode3d')||document.body.classList.contains('at-home')||isCpuFractal()||!gl||glLost)return false;
    const d=FRACTAL_DEFAULTS[state.ftype]||{},ds=d.scale!==undefined?+d.scale:BASE;
    return ds/state.scale>=8;
  },
  picture(){
    const ft=state.ftype,keys=['palette','palShift','palCycles','jre','jim','phoenixP','fracExp','newtonDegree',
      'doNormal','nHeight','nAngle','nElev','nSpec','doDE','deThick','doTrap','trapType','trapInt','trapRad','doStripe','stripeF','stripeM'];
    const key=ft+'|'+keys.map(k=>state[k]).join(',')+'|'+JSON.stringify(state.customPalette||null)+JSON.stringify(state.customPalPos||null);
    if(key===this.key)return;
    clearTimeout(this.timer);
    // palette sliders fire continuously: draw once they settle
    this.timer=setTimeout(()=>{
      if(!this.visible()||Thumbs.running)return;
      const v=Thumbs.view(ft);
      keys.forEach(k=>{v[k]=state[k];});v.customPalette=state.customPalette;v.customPalPos=state.customPalPos;
      let url=null;
      try{url=Thumbs.drawGpu(ft,v);}catch(e){console.warn('minimap',e);}
      if(Thumbs.g&&!Thumbs.running){Thumbs.g.getExtension('WEBGL_lose_context')?.loseContext();Thumbs.g=null;}
      if(!url)return;
      this.key=key;this.bounds=viewBounds2D(Thumbs.W,Thumbs.H,v);
      $('miniMapImg').src=url;this.update();
    },this.key?300:0);
  },
  update(){
    const el=$('miniMap');if(!el)return;
    const show=this.visible();
    el.hidden=!show;
    if(!show)return;
    this.picture();
    const b=this.bounds;if(!b)return;
    const r=el.getBoundingClientRect(),W=r.width,H=r.height;if(!W)return;
    const kx=W/(b.maxX-b.minX),ky=H/(b.maxY-b.minY);
    const x=Math.min(W,Math.max(0,(+state.cx-b.minX)*kx)),y=Math.min(H,Math.max(0,(b.maxY-(+state.cy))*ky));
    const c=canvas.getBoundingClientRect(),bw=state.scale*kx,bh=state.scale*(c.height/Math.max(1,c.width))*ky;
    const box=$('miniMapBox'),dot=$('miniMapDot'),big=bw>=6;
    box.style.display=big?'':'none';dot.style.display=big?'none':'';
    if(big){box.style.left=(x-bw/2)+'px';box.style.top=(y-bh/2)+'px';box.style.width=bw+'px';box.style.height=bh+'px';}
    else{dot.style.left=x+'px';dot.style.top=y+'px';}
  }
};
function zoomLabel(){
  if(document.body.classList.contains('mode3d')){
    const home=FRACTAL_META[state3d.fractal]?.home.distance||state3d.distance;
    return fmtZoom(home/state3d.distance); // 1× = default view
  }
  return fmtZoom(BASE/state.scale,{markMax:isAtZoomMax()});
}
function updateSideInfos(){
  const is3d=document.body.classList.contains('mode3d');
  const zoom=BASE/state.scale;
  const digs=Math.min(18,Math.max(4,Math.floor(Math.log10(Math.max(zoom,1)))+3));
  const pointX=zoomAnchor?zoomAnchor.x:state.cx;
  const pointY=zoomAnchor?zoomAnchor.y:state.cy;
  const nextRe=pointX.toFixed(digs);
  const nextIm=pointY.toFixed(digs);
  const nextZoom=zoomLabel();
  const nextEngine=currentEngineLabel();
  const nextFps=is3d?(runtime3d.lastHudFps||'—'):'';
  const nextRes=is3d?(runtime3d.lastHudRes||'—'):'';
  const key=[is3d,nextRe,nextIm,nextZoom,nextEngine,nextFps,nextRes].join('|');
  if(runtime.sideInfosKey===key) return;
  runtime.sideInfosKey=key;
  const dom=getMainDOM();
  smartSetText(dom.sideRe,nextRe);
  smartSetText(dom.sideIm,nextIm);
  smartSetText(dom.sideZoom,nextZoom);
  smartSetText(dom.sideEngine,nextEngine);
  smartSetDisplay(dom.infoFpsLine,is3d?'':'none');
  smartSetDisplay(dom.infoResLine,is3d?'':'none');
  smartSetText(dom.sideFps,nextFps);
  smartSetText(dom.sideRes,nextRes);
}

// Sync all controls to current state
function updateEffectsChips(){
  const chips=[];
  if(state.doNormal)chips.push(t('effects.normal'));if(state.doDE)chips.push(t('effects.distance'));
  if(state.doTrap)chips.push(t('effects.orbitTrap'));if(state.doStripe)chips.push(t('effects.stripe'));
  if(hasPowerControl())chips.push(t('effects.expShort')+' '+state.fracExp.toFixed(3).replace(/0+$/,'').replace(/\.$/,''));
  if(state.ftype===4)chips.push(t('effects.degree')+' '+state.newtonDegree);
  if(state.ftype===FRACTAL_LYAPUNOV)chips.push(t('effects.abSequence'));
  if(state.ftype===FRACTAL_BUDDHABROT)chips.push(t('effects.accumulation'));
  if(hasCControl())chips.push(t('effects.fixedC'));
  const finalChips=chips.length?chips:[ux('noAdditionalEffects')];
  const nextKey=finalChips.join('|');
  if(runtime.effectsKey===nextKey) return;
  runtime.effectsKey=nextKey;
  const host=getMainDOM().activeEffects;if(!host)return;host.innerHTML='';
  const frag=document.createDocumentFragment();
  finalChips.forEach(label=>{
    const el=document.createElement('span');el.className='chip compact';el.textContent=label;frag.appendChild(el);
  });
  host.appendChild(frag);
}
function updateViewReadouts(){
  const finalIter=currentIter({exporting:true});
  const engineLabel=currentEngineLabel();
  const hudPointX=zoomAnchor?zoomAnchor.x:state.cx;
  const hudPointY=zoomAnchor?zoomAnchor.y:state.cy;
  const hudDigs=Math.min(18,Math.max(4,Math.floor(Math.log10(Math.max(BASE/state.scale,1)))+3));
  const nextRe=hudPointX.toFixed(hudDigs);
  const nextIm=hudPointY.toFixed(hudDigs);
  const nextZoom=zoomLabel();
  const key=[finalIter,nextRe,nextIm,nextZoom,engineLabel].join('|');
  if(runtime.viewReadoutsKey===key) return;
  runtime.viewReadoutsKey=key;
  const dom=getMainDOM();
  smartSetText(dom['metric-iter'],finalIter);
  smartSetText(dom.hudRe,nextRe);
  smartSetText(dom.hudIm,nextIm);
  smartSetText(dom.hudZoom,nextZoom);
}
function updateUI(){
  const derivatives=supportsDerivativeEffects()&&!runtimeProfile.disableEffects;
  const orbitEffects=supportsOrbitEffects()&&!runtimeProfile.disableEffects;
  if(!derivatives){state.doNormal=false;state.doDE=false;}
  if(!orbitEffects){state.doTrap=false;state.doStripe=false;}
  for(const id of ['fxNormal','fxDE','fxTrap','fxStripe']){
    const el=$(id);if(!el)continue;
    el.disabled=(id==='fxNormal'||id==='fxDE')?!derivatives:!orbitEffects;
    el.title=el.disabled?ux('effectUnavailable'):'';
  }
  const dom=getMainDOM();
  const finalIter=currentIter({exporting:true});
  updateViewReadouts();
  smartSetText(dom.fractDesc,fractMeta(state.ftype).desc);
  smartSetValue(dom.fracType,state.ftype);smartSetValue(dom.palette,state.palette);
  {const ed=dom.customPalEditor;if(ed){ed.style.display=(state.palette===8)?'':'none';if(state.palette===8)syncCustomPalUI();}}
  smartSetValue(dom.trapType,state.trapType);smartSetValue(dom.qualityMode,state.quality);
  smartSetValue(dom.iter,state.maxIter);smartSetText(dom.iterVal,state.maxIter===finalIter?String(state.maxIter):`${state.maxIter} → ${finalIter}`);
  smartSetValue(dom.paletteShift,Math.round(state.palShift*100));smartSetText(dom.shiftVal,state.palShift.toFixed(2));
  smartSetValue(dom.paletteCycles,Math.round(state.palCycles*10));smartSetText(dom.cycVal,state.palCycles.toFixed(1));
  smartSetChecked(dom.fxNormal,state.doNormal);
  smartSetValue(dom.nheight,Math.round(state.nHeight*10));smartSetText(dom.nheightVal,state.nHeight.toFixed(1));
  smartSetValue(dom.nangle,state.nAngle);smartSetText(dom.nangleVal,state.nAngle+'°');
  smartSetValue(dom.nelev,state.nElev);smartSetText(dom.nelevVal,state.nElev+'°');
  smartSetValue(dom.nspec,Math.round(state.nSpec*100));smartSetText(dom.nspecVal,state.nSpec.toFixed(2));
  smartSetChecked(dom.fxDE,state.doDE);smartSetValue(dom.deThick,Math.round(state.deThick*10));smartSetText(dom.deVal,state.deThick.toFixed(1));
  smartSetChecked(dom.fxTrap,state.doTrap);smartSetValue(dom.trapInt,Math.round(state.trapInt*100));smartSetText(dom.trapIntVal,state.trapInt.toFixed(2));smartSetValue(dom.trapRad,Math.round(state.trapRad*30));smartSetText(dom.trapRadVal,state.trapRad.toFixed(2));
  smartSetChecked(dom.fxStripe,state.doStripe);smartSetValue(dom.stripeF,Math.round(state.stripeF*10));smartSetText(dom.stripeFVal,state.stripeF.toFixed(1));smartSetValue(dom.stripeM,Math.round(state.stripeM*100));smartSetText(dom.stripeMVal,state.stripeM.toFixed(2));
  smartSetValue(dom.jre,Math.round(state.jre*100));smartSetText(dom.jreVal,state.jre.toFixed(2));
  smartSetValue(dom.jim,Math.round(state.jim*100));smartSetText(dom.jimVal,state.jim.toFixed(2));
  smartSetValue(dom.phoenixP,Math.round(state.phoenixP*100));smartSetText(dom.phoenixVal,state.phoenixP.toFixed(2));
  {
    const expSliderVal=Math.round(state.fracExp*10);
    const expText=state.fracExp.toFixed(1);
    const powerHint=hasPowerControl()
      ? ux('fractalShapePowerHint')
      : t('ui.multibrotHint');
    smartSetValue(dom.multibrotExp,expSliderVal);smartSetText(dom.expVal,expText);
    if(dom.multibrotHint)smartSetText(dom.multibrotHint,powerHint);
  }
  smartSetValue(dom.newtonDegree,state.newtonDegree);smartSetText(dom.newtonVal,String(state.newtonDegree));
  const isJuliaClassic=state.ftype===1;
  smartToggleClass(dom.juliaBlock,'hidden',!hasCControl(state.ftype));
  smartToggleClass(dom.juliaPresetGrid,'hidden',!isJuliaClassic);
  cachedList('.julia-classic-only').forEach(el=>{ if(el.style.display!==(isJuliaClassic?'':'none')) el.style.display=isJuliaClassic?'':'none'; });
  smartToggleClass(dom.phoenixBlock,'hidden',!hasPhoenixControl(state.ftype));
  syncAttractorUI();
  smartToggleClass(dom.expBlock,'hidden',!hasPowerControl());
  smartToggleClass(dom.newtonBlock,'hidden',!hasNewtonControl(state.ftype));
  smartToggleClass(dom.powerSettingsSection,'hidden',!hasShapeControls(state.ftype));
  if(hasShapeControls(state.ftype)) hideSectionIfEmpty(dom.powerSettingsSection);
  updateEffectsChips();
  
  updateProfileUI();
  updateTopFractalName();
  updateDesktopLeftPanel();
  applyUiPrefs();
  syncModeChrome();
  if(typeof renderPalPreview==='function'){
    const palKey=JSON.stringify([state.palette,state.palShift,state.palCycles,state.customPalette,state.customPalPos]);
    if(runtime.palPreviewKey!==palKey){
      runtime.palPreviewKey=palKey;
      renderPalPreview();
    }
    syncPalSwatches();
  }
  // Toggle effect details visibility
  smartSetDisplay(dom.normalDetails,state.doNormal?'':'none');
  smartSetDisplay(dom.deDetails,state.doDE?'':'none');
  smartSetDisplay(dom.trapDetails,state.doTrap?'':'none');
  smartSetDisplay(dom.stripeDetails,state.doStripe?'':'none');
}


// ── Palette preview (mini gradient bar in Style tab) ──────────────
function builtinPalColor(palIdx,t0,settings=state){
  const state=settings;
  var t=((t0*state.palCycles+state.palShift)%1+1)%1;
  function cl(v){return Math.max(0,Math.min(1,v));}
  if(palIdx===0)return[cl(t*2.5),cl((t-.314)*2.5),cl((t-.627)*2.)];
  if(palIdx===1)return[0,cl(t*.5+.08),cl(t*1.2+.24)];
  if(palIdx===2){var s=Math.abs(Math.sin(t*18.85));return[cl(s*.8+t*.3),cl(t*.5),cl(Math.cos(t*12.57)*.6+t*.5)];}
  if(palIdx===3){var a=t*12.566;return[cl(Math.sin(a)*.4+.12),cl(t*1.2),cl(Math.cos(a*.7)*.6+.31)];}
  if(palIdx===4)return[t,t,t];
  if(palIdx===5)return[.5+.5*Math.cos(6.2832*(t*3.)),.5+.5*Math.cos(6.2832*(t*3.+.33)),.5+.5*Math.cos(6.2832*(t*3.+.67))];
  if(palIdx===6)return[.5+.4*Math.sin(t*6.28),.5+.4*Math.sin(t*6.28+2.09),.5+.4*Math.sin(t*6.28+4.19)];
  if(palIdx===8){
    var cp=state.customPalette||[[0,0,0.5],[0,0.5,1],[1,1,1],[1,0.5,0],[0.5,0,0]];
    var ps=state.customPalPos||[0.25,0.5,0.75];
    var stops=[0,...ps,1];
    var c=[cp[0][0],cp[0][1],cp[0][2]];
    for(var si=0;si<4;si++){
      if(t<=stops[si+1]){
        var f=(t-stops[si])/Math.max(stops[si+1]-stops[si],0.001);
        c=[cp[si][0]+(cp[si+1][0]-cp[si][0])*f,
           cp[si][1]+(cp[si+1][1]-cp[si][1])*f,
           cp[si][2]+(cp[si+1][2]-cp[si][2])*f];
        break;
      }
    }
    return c.map(v=>cl(v));
  }
  return[cl(Math.abs(Math.sin(t*9.42))*1.2),Math.abs(Math.sin(t*12.57+1.)),Math.abs(Math.cos(t*7.85))];
}
// Palette swatches: one gradient chip per palette, in place of the drop-down.
// The hidden <select id="palette"> stays the source of truth (names, events).
function palSwatchURL(i){
  const c=document.createElement('canvas');c.width=96;c.height=1;
  const x=c.getContext('2d'),im=x.createImageData(96,1),st={...state,palCycles:1,palShift:0};
  for(let k=0;k<96;k++){const rgb=builtinPalColor(i,k/96,st);im.data[4*k]=Math.round(rgb[0]*255);im.data[4*k+1]=Math.round(rgb[1]*255);im.data[4*k+2]=Math.round(rgb[2]*255);im.data[4*k+3]=255;}
  x.putImageData(im,0,0);return c.toDataURL();
}
function palCleanName(s){return String(s).replace(/^[^\p{L}\p{N}]+/u,'');}
function buildPalSwatches(){
  const box=$('palSwatches'),sel=$('palette');if(!box||!sel)return;
  box.textContent='';
  [...sel.options].forEach(o=>{
    const i=+o.value,b=document.createElement('button');
    b.type='button';b.className='pal-swatch'+(i===8?' is-custom':'');b.setAttribute('role','radio');
    b.dataset.pal=i;b.title=palCleanName(o.textContent);b.setAttribute('aria-label',b.title);
    b.style.backgroundImage='url('+palSwatchURL(i)+')';
    b.addEventListener('click',()=>pickPalSwatch(i));
    b.addEventListener('mouseenter',()=>{$('palName').textContent=b.title;});
    b.addEventListener('mouseleave',()=>syncPalSwatches());
    box.appendChild(b);
  });
  box.onkeydown=e=>{
    const d={ArrowRight:1,ArrowDown:3,ArrowLeft:-1,ArrowUp:-3}[e.key];if(!d)return;
    const all=[...box.children],k=all.findIndex(b=>+b.dataset.pal===state.palette),n=all[(k+d+all.length)%all.length];
    e.preventDefault();pickPalSwatch(+n.dataset.pal);n.focus();
  };
  runtime.palSwatchKey='';syncPalSwatches();
}
function pickPalSwatch(i){
  const sel=$('palette');if(!sel||+sel.value===i&&state.palette===i)return;
  sel.value=i;sel.dispatchEvent(new Event('change',{bubbles:true}));syncPalSwatches();
}
function syncPalSwatches(){
  const box=$('palSwatches');if(!box)return;
  [...box.children].forEach(b=>{
    const on=+b.dataset.pal===state.palette;
    b.setAttribute('aria-checked',on?'true':'false');b.tabIndex=on?0:-1;
    if(on)$('palName').textContent=b.title;
  });
  // the custom chip follows the edited gradient
  const key=JSON.stringify([state.customPalette,state.customPalPos]);
  if(runtime.palSwatchKey!==key){runtime.palSwatchKey=key;const c=box.querySelector('.is-custom');if(c)c.style.backgroundImage='url('+palSwatchURL(8)+')';}
}
function renderPalPreview(){
  var c=$('palPreview');if(!c)return;
  var ctx=c.getContext('2d'),w=c.width,h=c.height;
  var img=ctx.createImageData(w,h);
  for(var x=0;x<w;x++){
    var t=x/(w-1);
    var rgb=builtinPalColor(state.palette,t);
    for(var y=0;y<h;y++){
      var i=(y*w+x)*4;
      img.data[i]=Math.round(rgb[0]*255);img.data[i+1]=Math.round(rgb[1]*255);img.data[i+2]=Math.round(rgb[2]*255);img.data[i+3]=255;
    }
  }
  ctx.putImageData(img,0,0);
}
const STYLE_PRESETS={
  cinema:{palette:5,palShift:0.02,palCycles:1.5,doNormal:true,nHeight:2.1,nAngle:38,nElev:50,nSpec:0.26,doDE:false,doTrap:false,doStripe:true,stripeF:0.8,stripeM:0.18},
  glacier:{palette:1,palShift:0.08,palCycles:1.15,doNormal:true,nHeight:2.6,nAngle:52,nElev:58,nSpec:0.18,doDE:true,deThick:0.85,doTrap:false,doStripe:false},
  velours:{palette:6,palShift:0.00,palCycles:0.9,doNormal:true,nHeight:1.45,nAngle:28,nElev:64,nSpec:0.12,doDE:false,doTrap:false,doStripe:false},
  noir:{palette:4,palShift:0.00,palCycles:1.0,doNormal:true,nHeight:2.8,nAngle:36,nElev:48,nSpec:0.10,doDE:true,deThick:1.1,doTrap:false,doStripe:false},
  volcan:{palette:0,palShift:0.04,palCycles:1.7,doNormal:true,nHeight:3.0,nAngle:50,nElev:42,nSpec:0.32,doDE:true,deThick:1.0,doTrap:false,doStripe:true,stripeF:1.0,stripeM:0.16},
  cristal:{palette:3,palShift:0.18,palCycles:1.1,doNormal:true,nHeight:2.5,nAngle:62,nElev:58,nSpec:0.22,doDE:true,deThick:0.75,doTrap:false,doStripe:false}
};
function applyStylePreset(name){
  const p=STYLE_PRESETS[name]; if(!p) return;
  applyState({...p},{push:true,renderNow:true});
    toast(t('ui.styleApplied'),I18N[currentLocale].stylePresets[name][0]);
}

// ── Histogram equalization (lightweight) ─────────────────────────
function computeHistogramEq(){
  if(!gl||glLost||isCpuFractal()){toast(t('ui.autoBalanceUnavail'),t('ui.autoBalanceUnavailDesc'));return;}
    const iters=currentIter({exporting:true});
  renderStandard(canvas.width,canvas.height,iters,{noBand:true});
  var W=canvas.width,H=canvas.height;
  var pixels=new Uint8Array(W*H*4);
  if(mainRT.fbo&&mainRT.lastW===W&&mainRT.lastH===H)gl.bindFramebuffer(gl.FRAMEBUFFER,mainRT.fbo);
  gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  var hist=new Float64Array(256),total=0;
  for(var i=0;i<pixels.length;i+=4){
    if(pixels[i]===0&&pixels[i+1]===0&&pixels[i+2]===0)continue;
    var lum=Math.round(0.299*pixels[i]+0.587*pixels[i+1]+0.114*pixels[i+2]);
    hist[lum]++;total++;
  }
  if(total<100)return;
  var cdf=new Float64Array(256);
  cdf[0]=hist[0]/total;
  for(var j=1;j<256;j++)cdf[j]=cdf[j-1]+hist[j]/total;
  var lo=0,hi=255;
  for(var k=0;k<256;k++){if(cdf[k]>=0.05){lo=k;break;}}
  for(var k2=255;k2>=0;k2--){if(cdf[k2]<=0.95){hi=k2;break;}}
  var range=Math.max(1,hi-lo),spread=range/255;
  var sugCyc=Math.max(0.3,Math.min(8,1/Math.max(0.1,spread)));
  var median=128;
  for(var k3=0;k3<256;k3++){if(cdf[k3]>=0.5){median=k3;break;}}
  var sugShift=((median/255)-0.5)*0.3;
  state.palCycles=Math.round(sugCyc*10)/10;
  state.palShift=Math.max(0,Math.min(1,Math.round((state.palShift+sugShift)*100)/100));
  invalidateApp({ui:'full',render:true});
  toast(t('ui.autoBalance'),t('ui.autoBalanceDesc'));
}

