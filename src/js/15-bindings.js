function setupBindings(){
  const appRoot=$('appRoot');

  function toggleSidebar(forceOpen){
    sidebarTransitioning=true;
    if(window.innerWidth<=1000){
      const open=forceOpen!==undefined?forceOpen:!$('sidebar').classList.contains('open');
      $('sidebar').classList.toggle('open',open);
      $('appRoot').classList.toggle('sidebar-open',open);
      updateHudVisibility();
      setTimeout(()=>{
        sidebarTransitioning=false;
        updateHudVisibility();
        scheduleResizeCanvas();
        if(document.body.classList.contains('mode3d')) force3DLayoutRecovery();
        if(zoomAnchor)positionZoomAnchorAtCenter(false);
      },0);
      return;
    }
    const open=forceOpen!==undefined?forceOpen:appRoot.classList.contains('sb-collapsed');
    appRoot.classList.toggle('sb-collapsed',!open);
    $('sidebarEdgeToggle').textContent=open?'›':'‹';
    updateHudVisibility();
    setTimeout(()=>{sidebarTransitioning=false;scheduleResizeCanvas();updateHudVisibility();if(zoomAnchor)positionZoomAnchorAtCenter(false);},0);
  }

  globalThis.toggleSidebar=toggleSidebar;

  function setActiveTab(tabName){
    setPrimaryTabGlobal(tabName);
  }
  $$('.tab').forEach(btn=>btn.onclick=()=>setActiveTab(btn.dataset.tab));

  $('fracType').addEventListener('change',e=>{
    Actions.setFractalType(+e.target.value,{push:true});
  });

  function commitStateChange({needsRender=true,needsURL=true,needsUI=true,markInteracting=false,invalidate=false}={}){
    invalidateApp({
      ui:needsUI?'full':false,
      render:needsRender,
      url:needsURL?(markInteracting?'defer':'flush'):false,
      invalidatePerturb:invalidate,
      interacting:markInteracting
    });
  }
  function updateRangeReadout(id){
    const dom=getMainDOM();
    switch(id){
      case 'iter': smartSetText(dom.iterVal,String(state.maxIter)); break;
      case 'paletteShift': smartSetText(dom.shiftVal,state.palShift.toFixed(2)); break;
      case 'paletteCycles': smartSetText(dom.cycVal,state.palCycles.toFixed(1)); break;
      case 'nheight': smartSetText(dom.nheightVal,state.nHeight.toFixed(1)); break;
      case 'nangle': smartSetText(dom.nangleVal,state.nAngle+'°'); break;
      case 'nelev': smartSetText(dom.nelevVal,state.nElev+'°'); break;
      case 'nspec': smartSetText(dom.nspecVal,state.nSpec.toFixed(2)); break;
      case 'deThick': smartSetText(dom.deVal,state.deThick.toFixed(1)); break;
      case 'trapInt': smartSetText(dom.trapIntVal,state.trapInt.toFixed(2)); break;
      case 'trapRad': smartSetText(dom.trapRadVal,state.trapRad.toFixed(2)); break;
      case 'stripeF': smartSetText(dom.stripeFVal,state.stripeF.toFixed(1)); break;
      case 'stripeM': smartSetText(dom.stripeMVal,state.stripeM.toFixed(2)); break;
      case 'jre': smartSetText(dom.jreVal,state.jre.toFixed(2)); break;
      case 'jim': smartSetText(dom.jimVal,state.jim.toFixed(2)); break;
      case 'phoenixP': smartSetText(dom.phoenixVal,state.phoenixP.toFixed(2)); break;
      case 'multibrotExp': smartSetText(dom.expVal,state.fracExp.toFixed(1)); updateEffectsChips(); break;
      case 'newtonDegree': smartSetText(dom.newtonVal,String(state.newtonDegree)); break;
    }
  }
  function bindRange(id,cb,{invalidate=false}={}){
    const el=$(id); if(!el) return;
    el.addEventListener('input',e=>{
      cb(+e.target.value);
      updateRangeReadout(id);
      commitStateChange({invalidate,markInteracting:true});
    });
  }
  function bindCheck(id,cb){$(id).addEventListener('change',e=>{cb(e.target.checked);commitStateChange();});}
  function bindSelect(id,cb){$(id).addEventListener('change',e=>{cb(e.target.value);commitStateChange();});}

  [
    ['iter',v=>{state.maxIter=v;}],
    ['paletteShift',v=>{state.palShift=v/100;}],
    ['paletteCycles',v=>{state.palCycles=v/10;}],
    ['nheight',v=>{state.nHeight=v/10;}],
    ['nangle',v=>{state.nAngle=v;}],
    ['nelev',v=>{state.nElev=v;}],
    ['nspec',v=>{state.nSpec=v/100;}],
    ['deThick',v=>{state.deThick=v/10;}],
    ['trapInt',v=>{state.trapInt=v/100;}],
    ['trapRad',v=>{state.trapRad=v/30;}],
    ['stripeF',v=>{state.stripeF=v/10;}],
    ['stripeM',v=>{state.stripeM=v/100;}],
    ['jre',v=>{state.jre=v/100;if(hasCControl(state.ftype))perturb.invalidate();}],
    ['jim',v=>{state.jim=v/100;if(hasCControl(state.ftype))perturb.invalidate();}],
    ['phoenixP',v=>{state.phoenixP=v/100;if(hasPhoenixControl(state.ftype))perturb.invalidate();}],
    ['multibrotExp',v=>{state.fracExp=Math.max(2,Math.min(8,v/10));},{invalidate:true}],
    ['newtonDegree',v=>{state.newtonDegree=v;},{invalidate:true}]
  ].forEach(([id,cb,opt])=>bindRange(id,cb,opt));
  // Attractor parameters: the picture follows the slider (draft while dragging).
  ATTR_KEYS.forEach((k,i)=>{
    const el=$(k);if(!el)return;
    el.addEventListener('pointerdown',()=>{historyStack.push(snapshot());if(historyStack.length>80)historyStack.shift();});
    el.addEventListener('input',e=>{
      ATTR_KEYS.forEach((key,j)=>{if(!Number.isFinite(state[key]))state[key]=attractorParams()[j];});
      state[k]=+e.target.value/100;$(k+'Val').textContent=state[k].toFixed(2);
      commitStateChange({markInteracting:true});
    });
  });
  $('attrFitBtn').onclick=()=>fitAttractorView();
  $('attrResetBtn').onclick=()=>{applyState({...ATTR_DEFAULTS[state.ftype]},{push:true});fitAttractorView();};

  [
    ['fxNormal',v=>{state.doNormal=v;}],
    ['fxDE',v=>{state.doDE=v;}],
    ['fxTrap',v=>{state.doTrap=v;}],
    ['fxStripe',v=>{state.doStripe=v;}]
  ].forEach(([id,cb])=>bindCheck(id,cb));

  [
    ['palette',v=>{
      state.palette=+v;
      const ed=$('customPalEditor');
      if(ed){ed.style.display=(state.palette===8)?'':'none';if(state.palette===8)syncCustomPalUI();}
    }],
    ['qualityMode',v=>{state.quality=v;}],
    ['trapType',v=>{state.trapType=+v;}]
  ].forEach(([id,cb])=>bindSelect(id,cb));
  // Custom palette: 5 color pickers + 3 position sliders + presets
  function bindCP(id,idx){
    const el=$(id);if(!el)return;
    el.oninput=()=>{
      state.customPalette[idx]=hexToRgb01(el.value);
      renderPalPreview();requestRender();
    };
  }
  ['cp0','cp1','cp2','cp3','cp4'].forEach((id,i)=>bindCP(id,i));
  ['cps1','cps2','cps3'].forEach((id,i)=>{
    const el=$(id);if(!el)return;
    el.oninput=()=>{
      state.customPalPos[i]=+el.value/100;
      $(id+'lbl').textContent=el.value+'%';
      const lbl=$('cp'+(i+1)+'lbl');if(lbl)lbl.textContent=el.value+'%';
      renderPalPreview();requestRender();
    };
  });
  // Custom palette presets
  if($('cpPreset1'))$('cpPreset1').onclick=()=>applyCustomPalPreset('ocean');
  if($('cpPreset2'))$('cpPreset2').onclick=()=>applyCustomPalPreset('plasma');
  if($('cpPreset3'))$('cpPreset3').onclick=()=>applyCustomPalPreset('foret');
  if($('cpPreset4'))$('cpPreset4').onclick=()=>applyCustomPalPreset('galaxie');
  syncCustomPalUI();
  document.querySelectorAll('[data-julia]').forEach(btn=>btn.onclick=()=>{
    const patch={};
    const[r,i]=btn.dataset.julia.split(',').map(Number);
    patch.jre=r;
    patch.jim=i;
    if(btn.dataset.cx!==undefined) patch.cx=btn.dataset.cx;
    if(btn.dataset.cy!==undefined) patch.cy=btn.dataset.cy;
    if(btn.dataset.scale!==undefined) patch.scale=adaptiveScale(parseFloat(btn.dataset.scale));
    if(btn.dataset.iter!==undefined) patch.maxIter=parseInt(btn.dataset.iter,10);
    applyState(patch,{push:true,renderNow:true});
  });

  $('undoBtn').onclick=undo;
  $('redoBtn').onclick=redo;
  $('miniMap').onclick=()=>{historyStack.push(snapshot());if(historyStack.length>80)historyStack.shift();resetView(false);clearZoomAnchor();};
  setInterval(updateHistoryButtons,400);  // cheap: two class toggles
  $('resetBtn').onclick=()=>resetView(true);
  document.querySelectorAll('[data-style-preset]').forEach(btn=>btn.onclick=()=>applyStylePreset(btn.dataset.stylePreset));
  $('shareBtn').onclick=copyShare;
  $('aideBtn').onclick=()=>openModal('aideModal',true);
  if($('replayGuideTourBtn')) $('replayGuideTourBtn').onclick=()=>{openModal('aideModal',false);setTimeout(()=>guideTourStart({manual:true}),80);};
  if($('guideTourPrev')) $('guideTourPrev').onclick=guideTourPrev;
  if($('guideTourNext')) $('guideTourNext').onclick=guideTourNext;
  if($('guideTourSkip')) $('guideTourSkip').onclick=()=>guideTourStop({seen:true});
  if($('guideTourClose')) $('guideTourClose').onclick=()=>guideTourStop({seen:true});
  // Fullscreen
  $('fullscreenBtn').onclick=()=>{document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();};
  $('saveFavBtn').onclick=()=>saveFavorites($('saveName').value.trim());
  if($('topSaveFavBtn')) $('topSaveFavBtn').onclick=() => saveFavorites($('saveName')?.value.trim());
  $('topFractalName').onclick=()=>openGallery();
  $('topResetBtn').onclick=()=>{
    if(document.body.classList.contains('mode3d')){$('resetBtn3d').click();return;}
    historyStack.push(snapshot());resetView(false);clearZoomAnchor();toast(t('ui.viewReset'));
  };
  setupZoomBar();updateZoomBar();
  // Favourites menu: the list, export / import and the reminder, under its button.
  {
    const btn=$('favMenuBtn'),pop=$('favPop');
    const close=()=>{if(pop.hidden)return;pop.hidden=true;btn.setAttribute('aria-expanded','false');$('toasts').style.top='';};
    // One column up to 5 favourites, two up to 12, then three; the list only
    // scrolls once three columns no longer fit the window height.
    const layout=()=>{
      if(pop.hidden)return;
      const n=loadFavorites().length,cols=Math.min(n<=5?1:n<=12?2:3,Math.max(1,Math.floor((window.innerWidth-16)/300)));
      pop.style.width=Math.min(window.innerWidth-16,cols*300+(cols-1)*8+22)+'px';
      $('desktopFavoritesList').style.gridTemplateColumns='repeat('+cols+',minmax(0,1fr))';
      const r=btn.getBoundingClientRect();
      pop.style.top=(r.bottom+8)+'px';
      pop.style.left=Math.max(8,Math.min(window.innerWidth-pop.offsetWidth-8,r.left+r.width/2-pop.offsetWidth/2))+'px';
      // notifications ("favourite saved") appear under the menu, not over it
      $('toasts').style.top=(pop.getBoundingClientRect().bottom+8)+'px';
    };
    favPopLayout=layout;
    btn.onclick=()=>{
      if(!pop.hidden){close();return;}
      pop.hidden=false;layout();
      btn.setAttribute('aria-expanded','true');
    };
    $('favPopAddBtn').onclick=()=>saveFavorites($('saveName')?.value.trim());
    document.addEventListener('mousedown',e=>{if(!pop.contains(e.target)&&!btn.contains(e.target))close();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
    window.addEventListener('resize',close);
  }
  if($('desktopExportFavsBtn')) $('desktopExportFavsBtn').onclick=exportFavorites;
  if($('desktopImportFavsBtn')) $('desktopImportFavsBtn').onclick=()=>$('importFavsFile').click();
  $('saveNamedBtn').onclick=()=>saveFavorites($('saveName').value.trim());
  $('openSidebarBtn').onclick=()=>toggleSidebar();
  $('sidebarEdgeToggle').onclick=()=>toggleSidebar();
  $('appRoot').addEventListener('transitionend',e=>{if(e.propertyName==='grid-template-columns'){updateHudVisibility();scheduleResizeCanvas();if(document.body.classList.contains('mode3d')) scheduleResize3d(); if(zoomAnchor)positionZoomAnchorAtCenter(false);}});
  $('sidebar').addEventListener('transitionend',e=>{if(e.propertyName==='transform'){sidebarTransitioning=false;updateHudVisibility();scheduleResizeCanvas();if(document.body.classList.contains('mode3d')) scheduleResize3d(); if(zoomAnchor)positionZoomAnchorAtCenter(false);}});
  if($('tourPrevBtn'))$('tourPrevBtn').onclick=()=>{if(tourActive)tourGoTo(tourStep-1);};
  if($('tourNextBtn'))$('tourNextBtn').onclick=()=>{if(tourActive)tourGoTo(tourStep+1);};
  if($('tourResumeBtn'))$('tourResumeBtn').onclick=()=>{if(tourActive){if(tourPaused)tourResume();else tourPause();}};
  if($('tourCloseBtn'))$('tourCloseBtn').onclick=tourStop;

  // Language selectors
  document.querySelectorAll('.language-selector').forEach(selector=>{
    const langToggle=selector.querySelector('.lang-picker-btn');
    const langMenu=selector.querySelector('.lang-menu');
    if(langToggle){
      langToggle.onclick=(e)=>{e.stopPropagation();toggleLanguageMenu(selector);};
    }
    if(langMenu){
      langMenu.onclick=(e)=>{
        const option=e.target.closest('.lang-option');
        if(!option) return;
        e.stopPropagation();
        setLanguageMenuOpen(false);
        setLocale(option.dataset.locale);
      };
    }
  });
  document.addEventListener('click',e=>{
    if(!e.target.closest('.language-selector')) setLanguageMenuOpen(false);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape') setLanguageMenuOpen(false);
  });

  $('closeHelpBtn').onclick=()=>openModal('aideModal',false);
  $('closeGalleryBtn').onclick=()=>openModal('galleryModal',false);
  function setActiveExportChoice(btn){
    document.querySelectorAll('#exportChoices .export-choice').forEach(x=>x.classList.toggle('active',x===btn));
  }
  function syncCustomExportChoice(activate=false){
    const wIn=$('exportCustomW'),hIn=$('exportCustomH'),choice=$('exportCustomChoice'),label=$('exportCustomChoiceLabel');
    if(!wIn||!hIn||!choice||!label) return null;
    const rawW=+wIn.value,rawH=+hIn.value;
    if(!(rawW>0)||!(rawH>0)){
      label.textContent=ux('exportCustomChoiceLabel');
      return null;
    }
    const w=clampExportDimension(rawW),h=clampExportDimension(rawH);
    if(w!==rawW) wIn.value=w;
    if(h!==rawH) hIn.value=h;
    choice.dataset.w=String(w);
    choice.dataset.h=String(h);
    label.textContent=`${w}×${h}`;
    if(activate) setActiveExportChoice(choice);
    return {w,h};
  }
  $('exportBtn').onclick=()=>{
    if(!runtimeProfile.allowExports){toast(t('ui.exportDisabled'),t('ui.exportDisabledDesc'));return;}
    const coordsBox=$('exportWithCoords');
    if(coordsBox) coordsBox.checked=false;
    openModal('exportModal',true);
  };
  $('cancelExportBtn').onclick=()=>openModal('exportModal',false);
  // Sync sidebar profile buttons
  function buildSidebarProfileBtns(){
    const bar=document.getElementById('profileBtnBarSidebar');
    if(!bar) return;
    const meta=getPerfProfileMeta();
    bar.innerHTML=Object.keys(PERF_PROFILES).map(k=>{
      const active=k===activePerfProfile;
      const rec=k===recommendedPerfProfile;
      const item=meta[k]||{};
      const icon=item.icon||PERF_PROFILES[k].icon||'';
      const label=item.label||k;
      return `<button class="prof-btn${active?' active':''}${rec?' rec':''}" data-k="${k}">${icon} ${label}${rec?' ★':''}</button>`;
    }).join('');
    bar.querySelectorAll('.prof-btn').forEach(btn=>{
      btn.onclick=()=>{ applyPerfProfile(btn.dataset.k,true); buildSidebarProfileBtns(); };
    });
  }
  globalThis.buildSidebarProfileBtns=buildSidebarProfileBtns;
  buildSidebarProfileBtns();
  $('confirmExportBtn').onclick=async()=>{
    const active=document.querySelector('#exportChoices .export-choice.active');
    let expW=active?+active.dataset.w:1920;
    let expH=active?+active.dataset.h:1080;
    if(active?.dataset.custom==='1'){
      const custom=syncCustomExportChoice(true);
      if(!custom){toast(t('ui.export'),ux('invalidCustomExport'));return;}
      expW=custom.w; expH=custom.h;
    }
    const withCoords=$('exportWithCoords')?.checked||false;
    openModal('exportModal',false);
    await exportPNG(expW,expH,withCoords,+($('exportAA')?.value||1));
  };
  document.querySelectorAll('#exportChoices .export-choice').forEach(btn=>btn.onclick=()=>{
    setActiveExportChoice(btn);
  });
  if($('exportUseCustomBtn')) $('exportUseCustomBtn').onclick=()=>{
    const custom=syncCustomExportChoice(true);
    if(!custom) toast(t('ui.export'),ux('invalidCustomExport'));
  };
  ['exportCustomW','exportCustomH'].forEach(id=>{
    const el=$(id); if(!el) return;
    el.addEventListener('input',()=>syncCustomExportChoice(false));
    el.addEventListener('change',()=>syncCustomExportChoice(false));
  });
  // Zoom +/- buttons — zoom toward anchor if set, else center
  ['zoomInBtn','zoomOutBtn'].forEach(id=>{
    const btn=$(id);
    ['pointerdown','mousedown','touchstart','click'].forEach(type=>{
      btn.addEventListener(type,stopCanvasInteractionFromButton,{passive:false});
    });
  });
  const zoomButton=(f,f3d)=>e=>{
    stopCanvasInteractionFromButton(e);
    if(document.body.classList.contains('mode3d')){zoom3dStep(f3d);return;}
    historyStack.push(snapshot());
    zoomToAnchor(f,{end:true});
  };
  // touchend too: on touch screens the handlers above suppress the click
  for(const [id,f,f3d] of [['zoomInBtn',0.5,0.8],['zoomOutBtn',2,1.25]]){
    $(id).onclick=zoomButton(f,f3d);
    $(id).addEventListener('touchend',zoomButton(f,f3d),{passive:false});
  }
  // Unified touch handling: tap (zoom anchor) + pan + pinch
  let tapStart=null,tapMoved=false,lastTouchEnd=0;
  let pinchAnchorScale=null,pinchAnchorCx=null,pinchAnchorCy=null,pinchAnchorDist=null,pinchAnchorMc=null;
  wrap.addEventListener('touchstart',e=>{
    e.preventDefault();
    // Close the panel if it is open on mobile
    if(window.innerWidth<=1000&&$('sidebar').classList.contains('open')){
      toggleSidebar(false);
      return;
    }
    if(tourActive&&!tourPaused) tourPause();
    if(e.touches.length===2){
      // Pinch: anchor the initial state
      pinchAnchorDist=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
      pinchAnchorScale=state.scale;
      pinchAnchorCx=new D(state.cx);
      pinchAnchorCy=new D(state.cy);
      pinchAnchorMc={x:(e.touches[0].clientX+e.touches[1].clientX)/2,y:(e.touches[0].clientY+e.touches[1].clientY)/2};
      lastTD=pinchAnchorDist;
      tStart=null; tapStart=null;
    } else if(e.touches.length===1){
      pinchAnchorDist=null;
      tStart={x:e.touches[0].clientX,y:e.touches[0].clientY};
      tVX=state.cx.plus(new D(0));tVY=state.cy.plus(new D(0));
      // Detect a possible tap
      tapStart={x:e.touches[0].clientX,y:e.touches[0].clientY,t:Date.now()};
      tapMoved=false;
      // Long press without moving: continuous zoom under the finger.
      HoldZoom.x=tapStart.x;HoldZoom.y=tapStart.y;holdZoomCancelTimer();
      HoldZoom.timer=setTimeout(()=>{if(tStart&&!tapMoved)holdZoomStart(-1,HoldZoom.x,HoldZoom.y);},450);
    }
    if(e.touches.length>1){holdZoomCancelTimer();holdZoomStop();}
  },{passive:false});
  wrap.addEventListener('touchmove',e=>{
    e.preventDefault();
    if(HoldZoom.active&&e.touches.length===1){HoldZoom.x=e.touches[0].clientX;HoldZoom.y=e.touches[0].clientY;return;}
    if(e.touches.length===2&&pinchAnchorDist){
      const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
      const f=pinchAnchorDist/d;
      const newScale=clampScale(pinchAnchorScale*f,{warn:false});
      const r=canvas.getBoundingClientRect(),aspect=canvas.width/canvas.height;
      const uvx=(pinchAnchorMc.x-r.left)/r.width-0.5;
      const uvy=-((pinchAnchorMc.y-r.top)/r.height-0.5)/aspect;
      state.cx=pinchAnchorCx.plus(new D(uvx*(pinchAnchorScale-newScale)));
      state.cy=pinchAnchorCy.plus(new D(uvy*(pinchAnchorScale-newScale)));
      state.scale=newScale;
      invalidateApp({ui:'view',render:true,url:'defer',invalidatePerturb:true,interacting:true});updateZoomBar();
    } else if(e.touches.length===1&&tStart){
      const dx=e.touches[0].clientX-tapStart.x;
      const dy=e.touches[0].clientY-tapStart.y;
      if(Math.hypot(dx,dy)>8){tapMoved=true;holdZoomCancelTimer();}
      const r=canvas.getBoundingClientRect(),aspect=canvas.width/canvas.height;
      const ddx=(e.touches[0].clientX-tStart.x)/r.width*state.scale;
      const ddy=-((e.touches[0].clientY-tStart.y)/r.height/aspect*state.scale);
      const nextCx=tVX.minus(new D(ddx)),nextCy=tVY.minus(new D(ddy));
      state.cx=nextCx;state.cy=nextCy;
      positionZoomAnchorAtCenter(false);
      invalidateApp({ui:'view',render:true,url:'defer',interacting:true});
    }
  },{passive:false});
  wrap.addEventListener('touchend',e=>{
    lastTouchEnd=Date.now();
    if(e.touches.length===0){holdZoomCancelTimer();if(holdZoomStop()){tapStart=null;tStart=null;return;}}
    if(e.touches.length<2) pinchAnchorDist=null;
    if(e.touches.length===0){
      // Tap: short touch without movement sets the zoom anchor
      if(tapStart&&!tapMoved&&e.changedTouches.length===1&&lastTouchEnd-tapStart.t<300){
        const t=e.changedTouches[0];
        setZoomAnchor(t.clientX,t.clientY);
        tapStart=null;
        // Second tap within 0.32 s at the same place: zoom ×2 there (as a double-click).
        const lt=wrap._lastTap;
        if(lt&&lastTouchEnd-lt.t<320&&Math.hypot(t.clientX-lt.x,t.clientY-lt.y)<30&&!document.body.classList.contains('mode3d')){
          wrap._lastTap=null;zoomToAnchor(.5,{push:true,end:true});return;
        }
        wrap._lastTap={x:t.clientX,y:t.clientY,t:lastTouchEnd};
        // Ne pas appeler endInteraction sur un tap
        return;
      }
      tStart=null; tapStart=null;
      endInteraction();
    }
  },{passive:false});
  // Click desktop
  wrap.addEventListener('click',e=>{
    if(e.target.closest('.zoom-btns'))return;
    if(suppressNextAnchorClick){suppressNextAnchorClick=false;return;}
    if(Date.now()-lastTouchEnd<500)return; // Ignore synthetic mobile click
    setZoomAnchor(e.clientX,e.clientY);
  });
  $('histEqBtn').onclick=computeHistogramEq;

  // ── Splash screen logic ──
  function openSplash(){document.body.classList.add('at-home');
  // Pause the main canvas while on the home screen
  if(typeof cancelAnimationFrame!=='undefined' && window._mainRaf){
    cancelAnimationFrame(window._mainRaf); window._mainRaf=null;
  }
  if(typeof perturb!=='undefined' && perturb){
    perturb.invalidate();
    perturb.building=false;
    if(perturb.hideOverlay) perturb.hideOverlay(0);
  }
    if(cpuCanvas) setCanvasMode(isCpuFractal());
    const splash=$('splash');
    if(splash){
      splash.classList.remove('out');
      splash.style.pointerEvents='auto';
    }
    miniStartWhenVisible();
    if(tourActive) tourStop();
    if(window.innerWidth<=1000){$('sidebar').classList.remove('open');}
    updateHudVisibility();
  }
  function closeSplash(){document.body.classList.remove('at-home');
  miniPause();
  if(cpuCanvas) setCanvasMode(isCpuFractal());
    const splash=$('splash');
    if(splash){
      splash.style.pointerEvents='auto';
      setTimeout(()=>{ splash.classList.add('out'); },0);
      setTimeout(()=>{ splash.style.pointerEvents='none'; },220);
    }
    if(window.innerWidth>1000){
      $('appRoot').classList.remove('sb-collapsed');
      $('sidebarEdgeToggle').textContent='›';
    }
    updateHudVisibility();
    if(runtime.renderDeferredForHome){
      runtime.renderDeferredForHome=false;
      Scheduler.requestCanvasResize();
      Scheduler.requestRender();
    }else{
      Scheduler.requestCanvasResize();
      Scheduler.requestRender();
    }
    if(typeof BENCH2D!=='undefined' && !BENCH2D.done && !BENCH2D.running){
      setTimeout(()=>(window.requestIdleCallback||(f=>f()))(()=>_runBench2d(),{timeout:1500}),800);
    }
    scheduleGuidedTourAuto();
  }
  $('homeBtn').onclick=()=>{
    if(document.body.classList.contains('mode3d')) exitMode3D();
    openSplash();
  };
  function downloadOfflineHtml(){
    try{
      const html=PRISTINE_HTML;
      const blob=new Blob([html],{type:'text/html;charset=utf-8'});
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);a.download='fractal-explorer-offline.html';
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),1200);
      toast(ux('downloadedTitle'),ux('downloadedDesc'));
    }catch(e){console.warn(e);toast('',ux('saveHtmlFallback'));}
  }
  const dlBtn=$('splashDlBtn');
  if(dlBtn) dlBtn.onclick=(e)=>{e.preventDefault();e.stopPropagation();downloadOfflineHtml();};
  $('sidebarGalleryBtn').onclick=openGallery;
  $('exportFavsBtn').onclick=exportFavorites;
  $('importFavsBtn').onclick=()=>$('importFavsFile').click();
  $('importFavsFile').addEventListener('change',e=>{if(e.target.files[0])importFavorites(e.target.files[0]);e.target.value='';});
  const _tb2=document.getElementById('splashTourBtn2');
  if(_tb2) _tb2.onclick=(e)=>{e.preventDefault();e.stopPropagation();closeSplash();setTimeout(()=>tourStart(),20);};
  const _aBtn=document.getElementById('splashAllBtn');
  reopenHome=openSplash;
  const openGalleryFromHome=(e)=>{e.preventDefault();e.stopPropagation();closeSplash();setTimeout(()=>{openGallery();galleryFromHome=true;},50);};
  if(_aBtn) _aBtn.onclick=openGalleryFromHome;
  const _rBtn=document.getElementById('splashRandomBtn');
  if(_rBtn) _rBtn.onclick=(e)=>{e.preventDefault();e.stopPropagation();if(tourActive)tourStop();closeSplash();setTimeout(()=>surprise(),50);};

  $('homeStrip').addEventListener('click',e=>{
    if(e.target.closest('#homeMoreBtn')){openGalleryFromHome(e);return;}
    const btn=e.target.closest('[data-launch]');
    if(!btn)return;
    {
      e.preventDefault();
      e.stopPropagation();
      const ft=+btn.dataset.launch;
      if(tourActive) tourStop();
      closeSplash();
      requestAnimationFrame(()=>{
        if(isFractal3D(ft)){
          historyStack.push(snapshot()); if(historyStack.length>80) historyStack.shift();
          enterMode3D(ft-FRACTAL_3D_BASE);
          scheduleResize3d();
          setTimeout(()=>{scheduleResize3d(); if(typeof requestRender3dImmediate==='function') requestRender3dImmediate();},120);
          setTimeout(()=>{scheduleResize3d(); if(typeof requestRender3dImmediate==='function') requestRender3dImmediate();},320);
        }else{
          scheduleResizeCanvas();
          Actions.setFractalType(ft,{push:true});
          setTimeout(()=>{scheduleResizeCanvas(); requestRender();},120);
        }
      });
    }
  });
  // A click on the home animation opens the explorer on what it is showing:
  // same fractal, same place, same zoom, closest palette.
  const miniWrap=document.querySelector('.mini-canvas-wrap');
  if(miniWrap) miniWrap.onclick=()=>{
    const mt=miniState.tType||0,ft={0:0,1:1,2:2,3:3,5:7}[mt]??0;
    // the animation frame is 16:9 and 2*scale high: keep all of it in view, with
    // some margin on wide screens where the side panels cover part of the canvas
    const view={cx:new D(miniState.cx),cy:new D(miniState.cy),
      scale:2*miniState.scale*Math.max(16/9,window.innerWidth/Math.max(1,window.innerHeight))*(window.innerWidth>900?1.5:1),
      maxIter:Math.max(300,miniState.tIter||300),palette:{2:1,1:3}[mt]??0};
    if(mt===1){view.jre=miniState.tJre||0;view.jim=miniState.tJim||0;}
    if(mt===5)view.phoenixP=0.5;
    if(tourActive) tourStop();
    closeSplash();
    requestAnimationFrame(()=>{
      scheduleResizeCanvas();
      Actions.setFractalType(ft,{push:true});
      applyState(view);requestRender();
      setTimeout(()=>{scheduleResizeCanvas(); requestRender();},120);
    });
  };

  // ── Hold to zoom, as in XaoS: left button (or a long press) dives toward the
  // pointer, right button pulls back; moving the pointer steers the dive.
  const HoldZoom={active:false,timer:0,raf:0,x:0,y:0,dir:-1,t0:0,last:0};
  function holdZoomCancelTimer(){clearTimeout(HoldZoom.timer);HoldZoom.timer=0;}
  // Deep zoom: build the reference orbit at the dive point (again when the
  // pointer has been steered elsewhere, at most twice a second).
  function holdZoomPin(force){
    if(!usePerturb())return;
    const now=performance.now(),p=perturb.pin,w=zoomAnchor;
    if(!w)return;
    const moved=!p||Math.hypot(new D(w.x).minus(p.x).toNumber(),new D(w.y).minus(p.y).toNumber())/state.scale>0.05;
    if(!force&&(!moved||now-HoldZoom.pinAt<500))return;
    HoldZoom.pinAt=now;perturb.pin={x:new D(w.x),y:new D(w.y)};
    perturb.requestBuild(true);
  }
  function holdZoomStart(dir,x,y){
    if(document.body.classList.contains('mode3d')||HoldZoom.active)return;
    HoldZoom.active=true;HoldZoom.dir=dir;HoldZoom.x=x;HoldZoom.y=y;runtime.holdZoom=true;
    HoldZoom.t0=HoldZoom.last=performance.now();
    historyStack.push(snapshot());if(historyStack.length>80)historyStack.shift();
    // The red target marks the dive point and follows the pointer.
    zoomAnchor=worldXY(x,y);renderZoomAnchor(x,y,{animate:false});
    HoldZoom.pinAt=0;holdZoomPin(true);
    if(tourActive&&!tourPaused) tourPause();
    wrap.style.cursor=dir<0?'zoom-in':'zoom-out';
    const step=now=>{
      if(!HoldZoom.active)return;
      // Time-based, so a slow frame does not slow the dive (up to 0.1 s per frame).
      const dt=Math.min(0.1,Math.max(0,(now-HoldZoom.last)/1000));HoldZoom.last=now;
      // Speed (log of the zoom factor per second): eases from 0.25 to 0.9 over
      // 1.2 s, i.e. at most ×2.5 per second.
      const k=Math.min(1,(now-HoldZoom.t0)/1200),ease=k*k*(3-2*k),rate=0.25+0.65*ease;
      // Direct update, as for a pinch: no snapshot cross-fade (Actions.zoomAt
      // re-captures the canvas every 120 ms, which made the dive stutter).
      const w=worldXY(HoldZoom.x,HoldZoom.y);
      const ns=clampScale(state.scale*Math.exp(HoldZoom.dir*rate*dt),{warn:true});
      const g=ns/state.scale;
      if(dt>0&&!(g>0&&g!==1)){holdZoomStop();return;}  // zoom limit reached
      if(dt>0){
        state.cx=w.x.plus(new D(g).mul(state.cx.minus(w.x)));
        state.cy=w.y.plus(new D(g).mul(state.cy.minus(w.y)));
        state.scale=ns;
        zoomAnchor=worldXY(HoldZoom.x,HoldZoom.y);renderZoomAnchor(HoldZoom.x,HoldZoom.y,{animate:false});
        holdZoomPin(false);
        invalidateApp({ui:'view',render:true,url:'defer',invalidatePerturb:true,interacting:true});
        updateZoomBar();
      }
      HoldZoom.raf=requestAnimationFrame(step);
    };
    HoldZoom.raf=requestAnimationFrame(step);
  }
  function holdZoomStop(){
    holdZoomCancelTimer();
    if(!HoldZoom.active)return false;
    HoldZoom.active=false;cancelAnimationFrame(HoldZoom.raf);
    perturb.pin=null;runtime.holdZoom=false;
    wrap.style.cursor='crosshair';endInteraction();flushURLSync();
    return true;
  }
  wrap.addEventListener('contextmenu',e=>{if(!document.body.classList.contains('mode3d'))e.preventDefault();});
  wrap.addEventListener('mousedown',e=>{
    if(e.button!==2||e.target.closest('.zoom-btns'))return;
    e.preventDefault();holdZoomStart(1,e.clientX,e.clientY);
  });
  window.addEventListener('blur',()=>holdZoomStop());

  // Mouse: pan (CSS transform trick for smooth 60fps drag) + zoom rectangle
  wrap.addEventListener('mousemove',e=>{
    showCoords(e.clientX,e.clientY);
    HoldZoom.x=e.clientX;HoldZoom.y=e.clientY;
    if(HoldZoom.active)return;
    if(!drag)return;
    if(!mouseMovedDuringDrag&&(Math.abs(e.clientX-drag.startX)>3||Math.abs(e.clientY-drag.startY)>3)){
      mouseMovedDuringDrag=true;holdZoomCancelTimer();
      // History entry only for a real drag (a plain click used to add one too).
      if(!selecting){historyStack.push(snapshot());if(historyStack.length>80)historyStack.shift();}
    }
    if(selecting){
      const r=canvas.getBoundingClientRect();
      const x=Math.min(drag.startX,e.clientX)-r.left;
      const y=Math.min(drag.startY,e.clientY)-r.top;
      drawSelBox(x,y,Math.abs(e.clientX-drag.startX),Math.abs(e.clientY-drag.startY));
      return;
    }
    if(!mouseMovedDuringDrag)return;
    runtime.interacting=true;
    const dx=e.clientX-drag.startX, dy=e.clientY-drag.startY;
    if(drag.live){
      // GPU fractals: the view really moves. The previous sharp frame is
      // reprojected and the uncovered borders are rendered live (no empty edges).
      Actions.panFromPixels(dx,dy,drag.cx,drag.cy);
      invalidateApp({ui:'view',render:true,url:'defer',interacting:true});
    }else{
      // CPU fractals / legacy renderer: move the finished picture, recompute on release.
      const tr=`translate(${dx}px,${dy}px)`;
      canvas.style.transform=tr;cpuCanvas.style.transform=tr;
    }
  });
  wrap.addEventListener('mousedown',e=>{
    if(e.button!==0)return;
    if(e.target.closest('.zoom-btns'))return;
    if(tourActive&&!tourPaused) tourPause();
    mouseDownPos={x:e.clientX,y:e.clientY};
    mouseMovedDuringDrag=false;
    drag={startX:e.clientX,startY:e.clientY,cx:state.cx.plus(new D(0)),cy:state.cy.plus(new D(0))};
    selecting=e.shiftKey && !document.body.classList.contains('mode3d');
    drag.live=!selecting&&!!gl&&!glLost&&!isCpuFractal()&&runtimeProfile.name!=='legacy'&&!document.body.classList.contains('mode3d');
    if(!selecting&&!drag.live)wrap.style.overflow='visible';
    wrap.style.cursor=selecting?'crosshair':'grabbing';
    // Held still for 0.3 s: continuous zoom instead of a drag.
    HoldZoom.x=e.clientX;HoldZoom.y=e.clientY;holdZoomCancelTimer();
    if(!selecting&&!document.body.classList.contains('mode3d'))
      HoldZoom.timer=setTimeout(()=>{if(drag&&!mouseMovedDuringDrag)holdZoomStart(-1,HoldZoom.x,HoldZoom.y);},300);
  });
  window.addEventListener('mouseup',e=>{
    holdZoomCancelTimer();
    if(holdZoomStop()){
      suppressNextAnchorClick=true;
      if(drag){canvas.style.transform='';cpuCanvas.style.transform='';wrap.style.overflow='hidden';}
      drag=null;selecting=false;mouseDownPos=null;
      return;
    }
    if(!drag)return;
    suppressNextAnchorClick=mouseMovedDuringDrag;
    wrap.style.overflow='hidden';
    if(selecting){applyRectZoom(drag.startX,drag.startY,e.clientX,e.clientY);clearSel();}
    else if(mouseMovedDuringDrag){
      // Apply the final pan in high precision
      const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
      Actions.panFromPixels(dx,dy,drag.cx,drag.cy);
    }
    canvas.style.transform='';cpuCanvas.style.transform='';
    drag=null;selecting=false;mouseDownPos=null;
    wrap.style.cursor='crosshair';endInteraction();flushURLSync();
  });
  wrap.addEventListener('wheel',e=>{
    e.preventDefault();
    if(tourActive) tourPause();
    if(document.body.classList.contains('mode3d'))return;
    runtime.interacting=true;
    // Normalise the wheel delta (lines/pages -> pixels; ctrl = trackpad pinch).
    let dy=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?400:1);
    if(e.ctrlKey)dy*=6;
    dy=Math.max(-240,Math.min(240,dy));
    const f=Math.pow(1.0015,dy);
    // Zoom toward the point under the cursor.
    Actions.zoomAt(worldXY(e.clientX,e.clientY),f,{clientX:e.clientX,clientY:e.clientY,warn:f<1});
    updateZoomBar();
  },{passive:false});
  wrap.addEventListener('dblclick',e=>{
    if(document.body.classList.contains('mode3d'))return;
    setZoomAnchor(e.clientX,e.clientY);
    zoomToAnchor(.5,{push:true,end:true});
  });

  let lastTD=null,tStart=null,tVX=null,tVY=null;


  // ── Keyboard: keydown starts action, keyup triggers rebuild ──
  const keysDown=new Set();
  let keyPanRaf=0,keyPanLast=0;
  function keyPanStep(ts){
    keyPanRaf=0;
    const dirX=(keysDown.has('ArrowRight')?1:0)-(keysDown.has('ArrowLeft')?1:0);
    const dirY=(keysDown.has('ArrowUp')?1:0)-(keysDown.has('ArrowDown')?1:0);
    const anyArrow=keysDown.has('ArrowRight')||keysDown.has('ArrowLeft')||keysDown.has('ArrowUp')||keysDown.has('ArrowDown');
    if(!anyArrow||document.body.classList.contains('mode3d'))return;
    const dt=keyPanLast?Math.min(0.05,Math.max(0.001,(ts-keyPanLast)/1000)):1/60;
    keyPanLast=ts;
    if(dirX||dirY){
      const s=state.scale*1.1*dt; // about one screen width per second
      runtime.interacting=true;
      state.cx=state.cx.plus(new D(dirX*s));
      state.cy=state.cy.plus(new D(dirY*s));
      moveZoomAnchorBy(dirX*s,dirY*s);
      invalidateApp({ui:'view',render:true,url:'defer'});
    }
    keyPanRaf=requestAnimationFrame(keyPanStep);
  }
  // A key released while the window is not focused would otherwise pan forever.
  window.addEventListener('blur',()=>{if(keysDown.size){keysDown.clear();endInteraction();}});
  document.addEventListener('keydown',e=>{
    const tag=document.activeElement?.tagName;
    if(['INPUT','SELECT','TEXTAREA'].includes(tag)&&e.key!=='Escape')return;
    // Ctrl/Cmd+Z: undo · Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z: redo
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&(e.key==='z'||e.key==='Z'||e.key==='y'||e.key==='Y')){
      e.preventDefault();
      if(e.key==='y'||e.key==='Y'||e.shiftKey)redo();else undo();
      return;
    }
    if(e.repeat&&keysDown.has(e.code))return; // don't double-process held keys
    keysDown.add(e.code);
    const s=state.scale*0.10;
    if(e.key==='h'||e.key==='H'){openModal('aideModal',true);}
    else if(e.key==='g'||e.key==='G'){openGallery();}
    else if(e.key==='t'||e.key==='T'){if(!document.body.classList.contains('mode3d'))tourStart();}
    else if(e.key==='Escape'){
      openModal('aideModal',false);
      openModal('exportModal',false);
      openModal('galleryModal',false);
      $('sidebar').classList.remove('open');
      if(tourActive) tourStop();
      if(document.body.classList.contains('mode3d')){exitMode3D();openSplash();}
    }
    else if(e.key==='p'||e.key==='P'){toggleSidebar();}
    else if(e.key==='Home'){e.preventDefault();resetView(true);}
    else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)){
      e.preventDefault();if(tourActive&&!tourPaused)tourPause();
      // Smooth movement for as long as the key is held (it used to move one step only).
      if(!document.body.classList.contains('mode3d')&&!keyPanRaf){
        historyStack.push(snapshot());if(historyStack.length>80)historyStack.shift();
        keyPanLast=0;keyPanRaf=requestAnimationFrame(keyPanStep);
      }
    }
    else if(e.key==='+'||e.key==='='||e.code==='NumpadAdd'||e.code==='Equal'){
      if(document.body.classList.contains('mode3d')){zoom3dStep(0.8);return;}
      historyStack.push(snapshot());zoomToAnchor(0.77,{warn:true});
    }
    else if(e.key==='-'||e.key==='_'||e.code==='NumpadSubtract'||e.code==='Minus'){
      if(document.body.classList.contains('mode3d')){zoom3dStep(1.25);return;}
      historyStack.push(snapshot());zoomToAnchor(1.3);
    }
  });
  document.addEventListener('keyup',e=>{
    keysDown.delete(e.code);
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','NumpadAdd','NumpadSubtract','Equal','Minus'].includes(e.code)){
      // End interaction when ALL navigation keys are released
      if(!keysDown.has('ArrowLeft')&&!keysDown.has('ArrowRight')&&!keysDown.has('ArrowUp')&&!keysDown.has('ArrowDown')
         &&!keysDown.has('NumpadAdd')&&!keysDown.has('NumpadSubtract')&&!keysDown.has('Equal')&&!keysDown.has('Minus')){
        endInteraction();
      }
    }
  });

  if(!runtime.windowEventsBound){
    runtime.windowEventsBound=true;
    window.addEventListener('resize',()=>{
      if(window.innerWidth>1000)$('sidebar').classList.remove('open');
      scheduleResizeCanvas();
      if(window.innerWidth>1000) setTimeout(stabilizeDesktopLayout,30);
      updateHudVisibility();
      if(zoomAnchor)positionZoomAnchorAtCenter(false);
    });
    document.addEventListener('fullscreenchange',()=>{
      document.body.classList.toggle('is-fullscreen',!!document.fullscreenElement);
      Immersive.wake();setTimeout(scheduleResizeCanvas,120);
    });
  }
  document.querySelectorAll('.modal-backdrop').forEach(m=>{
    if(m.dataset.backdropClickBound==='1')return;
    m.dataset.backdropClickBound='1';
    m.addEventListener('click',e=>{if(e.target===m) openModal(m.id,false);});
  });
  if(!runtime.uiOverlayWatcherInstalled){
    runtime.uiOverlayWatcherInstalled=true;
    installUiOverlayWatcher();
  }
}

let modalReturnFocus=null;
// Set while the gallery was opened from the home page; closing it without
// choosing a fractal then returns there (reopenHome is the home page opener).
let galleryFromHome=false,reopenHome=null;
function openModal(id,open){
  if(open && guideTourActive) guideTourStop({seen:false});
  const modal=$(id);
  if(!modal)return;
  const was=modal.classList.contains('open');
  modal.classList.toggle('open',open);
  if(id==='galleryModal'&&!open&&was&&galleryFromHome){galleryFromHome=false;if(reopenHome)reopenHome();}
  // Focus goes into the dialog, and back to where it was on closing.
  if(open&&!was){modalReturnFocus=document.activeElement;modal.querySelector('.modal').focus({preventScroll:true});}
  else if(!open&&was&&modalReturnFocus){
    if(document.contains(modalReturnFocus))modalReturnFocus.focus({preventScroll:true});
    modalReturnFocus=null;
  }
  // Resync canvas mode after a modal change. requestAnimationFrame
  // also covers cases where CSS/DOM state has just changed.
  if(cpuCanvas){
    syncUiOverlayClass();
    setCanvasMode(isCpuFractal()||runtimeProfile.name==='legacy');
    requestAnimationFrame(()=>{
      syncUiOverlayClass();
      setCanvasMode(isCpuFractal()||runtimeProfile.name==='legacy');
    });
  }
}
// Tab stays inside an open dialog.
document.addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const dlg=document.querySelector('.modal-backdrop.open .modal');
  if(!dlg)return;
  const items=[...dlg.querySelectorAll('button,input,select,a[href]')].filter(el=>!el.disabled&&el.offsetParent!==null);
  if(!items.length)return;
  const first=items[0],last=items[items.length-1],cur=document.activeElement;
  if(e.shiftKey&&(cur===first||cur===dlg||!dlg.contains(cur))){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&(cur===last||!dlg.contains(cur))){e.preventDefault();first.focus();}
});

function installUiOverlayWatcher(){
  const refresh=()=>{
    syncUiOverlayClass();
    if(cpuCanvas) setCanvasMode(isCpuFractal()||runtimeProfile.name==='legacy');
  };
  const obs=new MutationObserver(refresh);
  const splash=$('splash');
  if(splash) obs.observe(splash,{attributes:true,attributeFilter:['class']});
  document.querySelectorAll('.modal-backdrop').forEach(m=>obs.observe(m,{attributes:true,attributeFilter:['class']}));
  window.addEventListener('pageshow',refresh);
  document.addEventListener('visibilitychange',refresh);
  refresh();
}


