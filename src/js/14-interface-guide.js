// ── Interface guided tour ─────────────────────────────────
const GUIDE_TOUR_KEY='fractal-interface-tour-seen-v3';
const GUIDE_TOUR_STEPS=[
  {targets:['#canvasWrap'], prefer:'left'},
  {targets:['#zoomTarget'], prefer:'left', dot:'#zoomTarget'},
  {targets:['#favMenuBtn','#topSaveFavBtn'], anchorTargets:['#favMenuBtn','#topSaveFavBtn'], prefer:'bottom', links:true},
  {targets:['#exportBtn'], prefer:'bottom'},
  {targets:['#fullscreenBtn'], prefer:'bottom'},
  {targets:['#aideBtn'], prefer:'bottom'}
];
let guideTourActive=false;
let guideTourStep=0;
let guideTourResizeBound=false;
let guideTourAutoTimer=null;
function guideTourLang(){return I18N[currentLocale].guide;}
function guideTourIsPhone(){
  return window.innerWidth<=720 || (((navigator.maxTouchPoints||0)>0) && window.innerWidth<=1000);
}
function guideTourCopyAt(idx){
  const g=guideTourLang();
  const fallback=I18N.en.guide.steps[idx]||{};
  const copy=g.steps[idx]||fallback;
  const title=typeof copy.title==='function'?copy.title():copy.title;
  const phone=guideTourIsPhone();
  let html=phone ? (copy.htmlMobile || fallback.htmlMobile) : (copy.htmlDesktop || fallback.htmlDesktop);
  let text=phone ? (copy.textMobile || fallback.textMobile) : (copy.textDesktop || fallback.textDesktop);
  html=html || copy.html || fallback.html || '';
  text=text || copy.text || fallback.text || '';
  if(typeof html==='function') html=html();
  if(typeof text==='function') text=text();
  return {title:title||'',html:html||'',text:text||''};
}
function guidedTourSeen(){return storageGet(GUIDE_TOUR_KEY,'')==='1';}
function setGuidedTourSeen(){storageSet(GUIDE_TOUR_KEY,'1');}
function guidedTourSyncText(){
  const g=guideTourLang();
  const replay=$('replayGuideTourBtn'); if(replay) replay.textContent=g.replay;
  const close=$('guideTourClose'); if(close) close.setAttribute('aria-label',g.close);
  const skip=$('guideTourSkip'); if(skip) skip.textContent=g.skip;
  const prev=$('guideTourPrev'); if(prev) prev.textContent=g.prev;
  guideTourRender();
}

function escapeHtml(value){
  return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[ch]));
}
function guideTourElements(){
  return {
    root:$('guideTour'),svg:$('guideTourSvg'),arrows:$('guideTourArrows'),highlights:$('guideTourHighlights'),bubble:$('guideTourBubble'),
    title:$('guideTourTitle'),text:$('guideTourText'),count:$('guideTourStepCount'),prev:$('guideTourPrev'),next:$('guideTourNext')
  };
}
function guideTourRects(step){
  const pad=8;
  const rects=[];
  (step.targets||[]).forEach(sel=>{
    const el=document.querySelector(sel);
    if(!el) return;
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height) return;
    rects.push({sel,left:Math.max(4,r.left-pad),top:Math.max(4,r.top-pad),right:Math.min(innerWidth-4,r.right+pad),bottom:Math.min(innerHeight-4,r.bottom+pad),width:r.width+pad*2,height:r.height+pad*2});
  });
  return rects.map(r=>({...r,width:r.right-r.left,height:r.bottom-r.top}));
}
function guideTourUnion(rects){
  const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top)),right=Math.max(...rects.map(r=>r.right)),bottom=Math.max(...rects.map(r=>r.bottom));
  return {left,top,right,bottom,width:right-left,height:bottom-top};
}
function guideTourClearLiveSpotlights(){
  document.querySelectorAll('.guide-spotlit-fav-io').forEach(el=>el.classList.remove('guide-spotlit-fav-io'));
}
function guideTourAnchorRect(step,rects){
  if(step&&step.anchorTargets&&step.anchorTargets.length){
    const anchorRects=guideTourRects({targets:step.anchorTargets});
    if(anchorRects.length) return guideTourUnion(anchorRects);
  }
  return guideTourUnion(rects);
}
function guideTourPlaceBubble(bubble,anchor,prefer){
  const margin=14;
  bubble.style.visibility='hidden';
  bubble.style.left='0px';bubble.style.top='0px';
  const br=bubble.getBoundingClientRect();
  const bw=br.width||360,bh=br.height||220;
  const candidates=[];
  const push=(name,left,top)=>candidates.push({name,left,top,score:0});
  push('right',anchor.right+margin,anchor.top+(anchor.height-bh)/2);
  push('left',anchor.left-bw-margin,anchor.top+(anchor.height-bh)/2);
  push('bottom',anchor.left+(anchor.width-bw)/2,anchor.bottom+margin);
  push('top',anchor.left+(anchor.width-bw)/2,anchor.top-bh-margin);
  candidates.forEach(c=>{
    if(c.name===prefer)c.score+=100;
    if(c.left>=margin&&c.top>=margin&&c.left+bw<=innerWidth-margin&&c.top+bh<=innerHeight-margin)c.score+=50;
    c.left=Math.max(margin,Math.min(innerWidth-bw-margin,c.left));
    c.top=Math.max(margin,Math.min(innerHeight-bh-margin,c.top));
    const cx=c.left+bw/2,cy=c.top+bh/2,ax=anchor.left+anchor.width/2,ay=anchor.top+anchor.height/2;
    c.score-=Math.hypot(cx-ax,cy-ay)/1000;
  });
  candidates.sort((a,b)=>b.score-a.score);
  const best=candidates[0];
  bubble.style.left=Math.round(best.left)+'px';
  bubble.style.top=Math.round(best.top)+'px';
  bubble.style.visibility='visible';
}
function guideTourTargetEdgePoint(targetRect,bubbleRect){
  const tcx=targetRect.left+targetRect.width/2,tcy=targetRect.top+targetRect.height/2;
  const bcx=bubbleRect.left+bubbleRect.width/2,bcy=bubbleRect.top+bubbleRect.height/2;
  const dx=tcx-bcx,dy=tcy-bcy,pad=10;
  if(Math.abs(dx)>=Math.abs(dy)){
    return dx>=0
      ? {x:targetRect.left-pad,y:Math.max(targetRect.top+12,Math.min(targetRect.bottom-12,tcy))}
      : {x:targetRect.right+pad,y:Math.max(targetRect.top+12,Math.min(targetRect.bottom-12,tcy))};
  }
  return dy>=0
    ? {x:Math.max(targetRect.left+12,Math.min(targetRect.right-12,tcx)),y:targetRect.top-pad}
    : {x:Math.max(targetRect.left+12,Math.min(targetRect.right-12,tcx)),y:targetRect.bottom+pad};
}
function guideTourBubbleEdgePoint(bubbleRect,targetRect){
  const tcx=targetRect.left+targetRect.width/2,tcy=targetRect.top+targetRect.height/2;
  const bcx=bubbleRect.left+bubbleRect.width/2,bcy=bubbleRect.top+bubbleRect.height/2;
  const dx=tcx-bcx,dy=tcy-bcy,pad=6;
  if(Math.abs(dx)>=Math.abs(dy)){
    return dx>=0
      ? {x:bubbleRect.right-pad,y:Math.max(bubbleRect.top+22,Math.min(bubbleRect.bottom-22,tcy))}
      : {x:bubbleRect.left+pad,y:Math.max(bubbleRect.top+22,Math.min(bubbleRect.bottom-22,tcy))};
  }
  return dy>=0
    ? {x:Math.max(bubbleRect.left+22,Math.min(bubbleRect.right-22,tcx)),y:bubbleRect.bottom-pad}
    : {x:Math.max(bubbleRect.left+22,Math.min(bubbleRect.right-22,tcx)),y:bubbleRect.top+pad};
}
function guideTourBuildSvg(rects){
  const uid='guideMask';
  const holes=rects.map(r=>`<rect x="${Math.round(r.left)}" y="${Math.round(r.top)}" width="${Math.round(r.width)}" height="${Math.round(r.height)}" rx="14" ry="14" fill="black"/>`).join('');
  return `<defs><mask id="${uid}"><rect x="0" y="0" width="${innerWidth}" height="${innerHeight}" fill="white"/>${holes}</mask></defs><rect x="0" y="0" width="${innerWidth}" height="${innerHeight}" fill="rgba(0,0,0,.58)" mask="url(#${uid})"/>`;
}
function guideTourDrawArrow(ctx,start,end){
  const dx=end.x-start.x,dy=end.y-start.y;
  ctx.beginPath();
  ctx.moveTo(start.x,start.y);
  if(Math.abs(dx)>=Math.abs(dy)){
    ctx.bezierCurveTo(start.x+dx*.35,start.y,end.x-dx*.25,end.y,end.x,end.y);
  }else{
    ctx.bezierCurveTo(start.x,start.y+dy*.35,end.x,end.y-dy*.25,end.x,end.y);
  }
  ctx.stroke();

  const angle=Math.atan2(dy,dx);
  const size=10;
  ctx.beginPath();
  ctx.moveTo(end.x,end.y);
  ctx.lineTo(end.x-Math.cos(angle-Math.PI/6)*size,end.y-Math.sin(angle-Math.PI/6)*size);
  ctx.lineTo(end.x-Math.cos(angle+Math.PI/6)*size,end.y-Math.sin(angle+Math.PI/6)*size);
  ctx.closePath();
  ctx.fill();
}
function guideTourDrawArrows(canvas,rects,bubbleRect,step){
  if(!canvas) return;
  const dpr=Math.max(1,window.devicePixelRatio||1);
  const w=Math.max(1,Math.round(innerWidth*dpr)),h=Math.max(1,Math.round(innerHeight*dpr));
  if(canvas.width!==w) canvas.width=w;
  if(canvas.height!==h) canvas.height=h;
  canvas.style.width=innerWidth+'px';
  canvas.style.height=innerHeight+'px';
  const ctx=canvas.getContext('2d');
  if(!ctx) return;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,innerWidth,innerHeight);
  if(!step||!step.links||!bubbleRect||!rects.length) return;

  ctx.save();
  ctx.lineWidth=6;
  ctx.strokeStyle='rgba(124,108,248,.25)';
  ctx.fillStyle='rgba(124,108,248,.25)';
  ctx.lineCap='round';
  ctx.lineJoin='round';
  rects.forEach(r=>{
    guideTourDrawArrow(ctx,guideTourBubbleEdgePoint(bubbleRect,r),guideTourTargetEdgePoint(r,bubbleRect));
  });
  ctx.restore();

  ctx.save();
  ctx.lineWidth=2.5;
  ctx.strokeStyle='rgba(255,255,255,.96)';
  ctx.fillStyle='rgba(255,255,255,.96)';
  ctx.shadowColor='rgba(124,108,248,.7)';
  ctx.shadowBlur=8;
  ctx.lineCap='round';
  ctx.lineJoin='round';
  rects.forEach(r=>{
    guideTourDrawArrow(ctx,guideTourBubbleEdgePoint(bubbleRect,r),guideTourTargetEdgePoint(r,bubbleRect));
  });
  ctx.restore();
}
function guideTourRender(){
  if(!guideTourActive) return;
  const els=guideTourElements();
  if(!els.root||!els.svg||!els.highlights||!els.bubble) return;
  const g=guideTourLang();
  const step=GUIDE_TOUR_STEPS[guideTourStep];
  const copy=guideTourCopyAt(guideTourStep);
  const rects=guideTourRects(step);
  if(!rects.length){guideTourStep=Math.min(guideTourStep+1,GUIDE_TOUR_STEPS.length-1);return;}
  els.svg.setAttribute('viewBox',`0 0 ${innerWidth} ${innerHeight}`);
  els.svg.innerHTML=guideTourBuildSvg(rects);
  guideTourClearLiveSpotlights();
  const emphasis=new Set(step.emphasis||[]);
  (step.emphasis||[]).forEach(sel=>{const el=document.querySelector(sel); if(el) el.classList.add('guide-spotlit-fav-io');});
  els.highlights.innerHTML=rects.map(r=>`<div class="guide-highlight${r.sel===step.dot?' guide-target-dot':''}${emphasis.has(r.sel)?' guide-fav-io':''}" style="left:${Math.round(r.left)}px;top:${Math.round(r.top)}px;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px"></div>`).join('');
  if(els.title) els.title.textContent=copy.title;
  if(els.text) els.text.innerHTML=copy.html||escapeHtml(copy.text);
  if(els.count) els.count.textContent=(typeof g.stepLabel==='function')?g.stepLabel(guideTourStep+1,GUIDE_TOUR_STEPS.length):`${guideTourStep+1}/${GUIDE_TOUR_STEPS.length}`;
  if(els.prev){els.prev.textContent=g.prev;els.prev.disabled=guideTourStep===0;}
  if(els.next) els.next.textContent=guideTourStep===GUIDE_TOUR_STEPS.length-1?g.finish:g.next;
  if($('guideTourSkip')) $('guideTourSkip').textContent=g.skip;
  guideTourPlaceBubble(els.bubble,guideTourAnchorRect(step,rects),step.prefer);
  const bubbleRect=els.bubble.getBoundingClientRect();
  guideTourDrawArrows(els.arrows,rects,bubbleRect,step);
}
function guideTourStart({manual=false}={}){
  if(document.body.classList.contains('at-home')) return;
  if(tourActive) tourStop();
  openModal('aideModal',false);
  document.querySelectorAll('.modal-backdrop.open').forEach(m=>m.classList.remove('open'));
  guideTourActive=true;guideTourStep=0;
  const root=$('guideTour'); if(root){root.inert=false;root.classList.add('active');root.setAttribute('aria-hidden','false');}
  if(!guideTourResizeBound){guideTourResizeBound=true;window.addEventListener('resize',()=>{if(guideTourActive)requestAnimationFrame(guideTourRender);});window.addEventListener('scroll',()=>{if(guideTourActive)requestAnimationFrame(guideTourRender);},{passive:true});}
  guidedTourSyncText();
  requestAnimationFrame(()=>{guideTourRender();requestAnimationFrame(guideTourRender);});
  setTimeout(()=>{if(guideTourActive)guideTourRender();},120);
}
function guideTourStop({seen=true}={}){
  guideTourActive=false;
  guideTourClearLiveSpotlights();
  if(seen)setGuidedTourSeen();
  const root=$('guideTour'); if(root){if(root.contains(document.activeElement)){try{document.activeElement.blur();}catch(e){}}root.classList.remove('active');root.setAttribute('aria-hidden','true');root.inert=true;}
  const c=$('guideTourArrows'); if(c){const ctx=c.getContext('2d'); if(ctx) ctx.clearRect(0,0,c.width,c.height);}
}
function guideTourNext(){
  if(guideTourStep>=GUIDE_TOUR_STEPS.length-1){guideTourStop({seen:true});return;}
  guideTourStep++;guideTourRender();requestAnimationFrame(guideTourRender);
}
function guideTourPrev(){guideTourStep=Math.max(0,guideTourStep-1);guideTourRender();requestAnimationFrame(guideTourRender);}
function scheduleGuidedTourAuto(){
  clearTimeout(guideTourAutoTimer);
  if(guidedTourSeen()) return;
  guideTourAutoTimer=setTimeout(()=>{
    if(guidedTourSeen()||document.body.classList.contains('at-home')||tourActive) return;
    if(document.querySelector('.modal-backdrop.open')) return;
    guideTourStart({manual:false});
  },700);
}
function setLocale(locale,{persist=true}={}){
  currentLocale=normalizeLocale(locale);
  if(persist) storageSet(LOCALE_KEY,currentLocale);
  applyFractalTranslations();
  applyTranslations();
  buildUI();
  buildGallery();
  buildProfileBtns3d();
  if(gl3) syncUI3d();
  updateUI();
  tourUpdateBanner();
  guidedTourSyncText();
}


