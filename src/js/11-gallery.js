const thumbSrc=id=>EMBEDDED_THUMBS[id]?'data:image/webp;base64,'+EMBEDDED_THUMBS[id]:'';
// A browser without WebP (Safari before 14) draws the thumbnail instead.
function thumbFallback(img,id){img.onerror=()=>{img.onerror=null;img.removeAttribute('src');Thumbs.enabled=true;Thumbs.request(id,img);};}
// Home strip: as many fractals as fit above the footer without scrolling (one
// swipeable row of eight on phones); the last tile counts the ones left out.
const HOME_STRIP_FIRST=[0,1,2,40,24,4,63,46];
let homeStripKey='';
function buildHomeStrip(){
  const host=$('homeStrip');if(!host)return;
  const ids=[...HOME_STRIP_FIRST,...FRACTALS.map(f=>f.id).filter(id=>!HOME_STRIP_FIRST.includes(id))].filter(id=>EMBEDDED_THUMBS[id]);
  let cells=HOME_STRIP_FIRST.length+1,cols=0;
  if(window.innerWidth>700){
    const gap=9,w=host.clientWidth;
    if(!w)return;
    cols=Math.max(4,Math.floor((w+gap)/(116+gap)));
    const tileH=(w-gap*(cols-1))/cols*0.625+40,footer=$('homeMiniFooter');
    const avail=(footer?footer.getBoundingClientRect().top:window.innerHeight)-host.getBoundingClientRect().top-12;
    cells=cols*Math.max(1,Math.floor((avail+gap)/(tileH+gap)));
  }
  const key=cells+'|'+cols+'|'+currentLocale;
  if(key===homeStripKey)return;
  homeStripKey=key;
  host.style.gridTemplateColumns=cols?'repeat('+cols+',minmax(0,1fr))':'';
  const shown=ids.length<=cells?ids:ids.slice(0,cells-1),rest=fractalCount()-shown.length;
  host.innerHTML='';
  for(const id of shown){
    const b=document.createElement('button');b.className='home-thumb';b.dataset.launch=id;
    const img=document.createElement('img');img.alt='';img.width=200;img.height=125;thumbFallback(img,id);img.src=thumbSrc(id);
    const name=document.createElement('b');name.textContent=fractMeta(id).name;
    b.append(img,name);host.appendChild(b);
  }
  if(rest>0){
    const b=document.createElement('button');b.className='home-thumb home-more';b.id='homeMoreBtn';
    const n=document.createElement('strong');n.textContent='+'+rest;
    const label=document.createElement('span');label.textContent=ux('allFractalsTitle');
    b.append(n,label);host.appendChild(b);
  }
}
{let timer=0;window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(buildHomeStrip,150);});}
window.addEventListener('load',()=>requestAnimationFrame(buildHomeStrip));
// ── Gallery thumbnails ──────────────────────────────────────────────
// Each fractal type is drawn once, at the view and style it opens with, then
// kept as an image for the session. GPU types use a small offscreen WebGL2
// context (one specialised program per type, one type per task so the gallery
// stays responsive); the context is released once every thumbnail is made.
// CPU types reuse their export renderers. Only used for a fractal that has no
// embedded thumbnail.
const Thumbs={
  // enabled: set when the gallery is first opened, so nothing is drawn at start-up
  enabled:false,W:240,H:150,cache:new Map(),waiting:new Map(),queue:[],running:false,g:null,
  view(ft){
    const d=FRACTAL_DEFAULTS[ft]||{cx:'-0.5',cy:'0'};
    const v={...URL_STATE_DEFAULTS,...visualDefaults(),...TYPE_STYLE[ft],ftype:ft};
    if(ft===1)v.fracExp=2;
    if(ft===10)v.fracExp=3;
    if(ft===32){v.jre=-1.5;v.jim=0;}
    for(const k of ['jre','jim','phoenixP','fracExp','newtonDegree','maxIter','palette','palCycles'])if(d[k]!==undefined)v[k]=d[k];
    v.cx=new D(d.cx);v.cy=new D(d.cy);
    v.scale=(d.scale!==undefined?+d.scale:BASE)*([46,47].includes(ft)?this.W/this.H:1);
    v.maxIter=Math.min(v.maxIter||300,400);
    return v;
  },
  context(){
    if(this.g)return this.g;
    const c=document.createElement('canvas');c.width=this.W;c.height=this.H;
    const g=c.getContext('webgl2',{antialias:false,alpha:false,preserveDrawingBuffer:true});
    if(!g)return null;
    g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);
    return this.g=g;
  },
  drawGpu(ft,v){
    const g=this.context();if(!g)return null;
    const W=this.W,H=this.H,prog=g.createProgram();
    for(const [type,src] of [[g.VERTEX_SHADER,VS],[g.FRAGMENT_SHADER,stdSource(ft,stdIExp(ft,v))]]){
      const sh=g.createShader(type);g.shaderSource(sh,src);g.compileShader(sh);g.attachShader(prog,sh);g.deleteShader(sh);
    }
    g.linkProgram(prog);
    if(!g.getProgramParameter(prog,g.LINK_STATUS))throw new Error(g.getProgramInfoLog(prog));
    const U={};STD_UNIFORMS.forEach(n=>{U[n]=g.getUniformLocation(prog,n);});
    const a=g.getAttribLocation(prog,'p');g.enableVertexAttribArray(a);g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);
    g.viewport(0,0,W,H);g.useProgram(prog);
    const [xh,xl]=split(v.cx.toNumber()),[yh,yl]=split(v.cy.toNumber());
    g.uniform2f(U.uRes,W,H);g.uniform2f(U.uChi,xh,yh);g.uniform2f(U.uClo,xl,yl);g.uniform1f(U.uScale,v.scale);
    g.uniform1i(U.uMaxIter,v.maxIter);g.uniform1i(U.uType,ft);g.uniform2f(U.uJulia,v.jre,v.jim);g.uniform1f(U.uPhoenixP,v.phoenixP);
    // thumbnails ignore the zoom-adapted colours of the view currently open
    const keep=[ColorAuto.scale,ColorAuto.off];ColorAuto.scale=1;ColorAuto.off=0;
    try{setEffU(U,W,{g,st:v,scale:v.scale,live:false});}finally{[ColorAuto.scale,ColorAuto.off]=keep;}
    g.drawArrays(g.TRIANGLE_STRIP,0,4);
    const url=g.canvas.toDataURL('image/jpeg',0.85);
    g.deleteProgram(prog);
    return url;
  },
  // 3D types: the raymarcher's program for that fractal, at its home camera and
  // preset. state3d is borrowed for the camera/bound helpers, then put back.
  draw3d(ft){
    const g=this.context();if(!g)return null;
    const W=this.W,H=this.H,fr=ft-FRACTAL_3D_BASE,prog=g.createProgram();
    const fs='#version 300 es\nprecision highp float;\nout vec4 fragColor;\n#define LOOPMAX uMaxSteps\n#define FR '+fr+'\n'+FS3D.replace(/gl_FragColor/g,'fragColor');
    for(const [type,src] of [[g.VERTEX_SHADER,VS3D_GL2],[g.FRAGMENT_SHADER,fs]]){
      const sh=g.createShader(type);g.shaderSource(sh,src);g.compileShader(sh);g.attachShader(prog,sh);g.deleteShader(sh);
    }
    g.bindAttribLocation(prog,0,'p');g.linkProgram(prog);
    if(!g.getProgramParameter(prog,g.LINK_STATUS))throw new Error(g.getProgramInfoLog(prog));
    const U={};U3D_NAMES.forEach(n=>{U[n]=g.getUniformLocation(prog,n);});
    const keep={...state3d,target:state3d.target.slice()};
    let s,cam,bound;
    try{
      state3d.fractal=fr;applyPreset3d();applyHome3d();
      s={...state3d,target:state3d.target.slice()};cam=cameraPos3d();bound=bound3d();
    }finally{Object.assign(state3d,keep);}
    g.enableVertexAttribArray(0);g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
    g.viewport(0,0,W,H);g.useProgram(prog);
    g.uniform2f(U.uRes,W,H);g.uniform3f(U.uCamPos,cam[0],cam[1],cam[2]);g.uniform3f(U.uCamTarget,s.target[0],s.target[1],s.target[2]);
    g.uniform1f(U.uFov,s.fov);g.uniform1f(U.uPower,s.power);g.uniform1f(U.uBailout,s.bailout);g.uniform1f(U.uEpsilon,s.epsilon);
    g.uniform1i(U.uMaxSteps,s.maxSteps);g.uniform1f(U.uFar,s.far);g.uniform1f(U.uBound,bound);g.uniform1f(U.uPixK,R3.pixK);
    g.uniform1i(U.uTrapType,0);g.uniform1f(U.uTrapScale,1);g.uniform1i(U.uFrame,0);
    setPaletteU(g,U,{...URL_STATE_DEFAULTS,palette:s.palette});
    g.uniform1f(U.uExposure,s.exposure);g.uniform1f(U.uGlow,s.glow);g.uniform1i(U.uShadows,s.shadows?1:0);g.uniform1i(U.uAO,s.ao?1:0);g.uniform1i(U.uFog,0);
    g.drawArrays(g.TRIANGLE_STRIP,0,4);
    const url=g.canvas.toDataURL('image/jpeg',0.85);
    g.deleteProgram(prog);
    return url;
  },
  async drawCpu(ft,v){
    const W=this.W,H=this.H,c=document.createElement('canvas');c.width=W;c.height=H;
    const ctx=c.getContext('2d');ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
    if(ft===FRACTAL_LYAPUNOV)await renderLyapunovToCtx(ctx,W,H,true,v,Math.min(v.maxIter,200));
    else if(ft===FRACTAL_BUDDHABROT)await renderBuddhabrotToCtx(ctx,W,H,150000,true,v);
    else if(ft===FRACTAL_FOUGERE)await renderFougereToCtx(ctx,W,H,viewBounds2D(W,H,v));
    else if(isAttractorFractal(ft))await renderAttractorToCtx(ctx,W,H,v);
    else await renderLorenzToCtx(ctx,W,H,+v.scale,+v.cx,+v.cy);
    return c.toDataURL('image/jpeg',0.85);
  },
  // Fills img with the thumbnail of type ft, now or as soon as it is drawn.
  request(ft,img){
    if(this.cache.has(ft)){const url=this.cache.get(ft);if(url)img.src=url;else img.remove();return;}
    if(!this.enabled)return;
    if(!this.waiting.has(ft))this.waiting.set(ft,[]);
    this.waiting.get(ft).push(img);
    if(!this.queue.includes(ft))this.queue.push(ft);
    this.pump();
  },
  async pump(){
    if(this.running)return;
    this.running=true;
    while(this.queue.length){
      const ft=this.queue.shift();
      let url=null;
      try{url=isFractal3D(ft)?this.draw3d(ft):isCpuFractal(ft)?await this.drawCpu(ft,this.view(ft)):this.drawGpu(ft,this.view(ft));}
      catch(err){console.warn('Thumbnail',ft,err);}
      this.cache.set(ft,url);
      for(const img of this.waiting.get(ft)||[]){if(url)img.src=url;else img.remove();}
      this.waiting.delete(ft);
      await new Promise(r=>setTimeout(r,0));
    }
    this.running=false;
    if(this.g){this.g.getExtension('WEBGL_lose_context')?.loseContext();this.g=null;}
  }
};
function buildGallery(filter=''){
  const host=$('galleryContent');if(!host)return;
  host.innerHTML='';
  const q=(filter||'').toLowerCase().trim();
  const grouped={};
  const dict=I18N[currentLocale]||I18N.fr;
  const groupLabels=dict.groups,groupDescs=dict.groupDescriptions;
  FRACTALS.forEach(f=>{(grouped[f.group]??=[]).push(f);});
  Object.values(grouped).forEach(arr=>arr.sort((a,b)=>a.name.localeCompare(b.name,normalizeLocale(currentLocale))));
  const groupOrder=[...FRACTAL_GROUP_ORDER.filter(g=>grouped[g]),...Object.keys(grouped)].filter((g,i,a)=>a.indexOf(g)===i);
  groupOrder.forEach(group=>{
    const items=grouped[group];
    const sec=document.createElement('div');sec.className='gallery-group';
    const desc=groupDescs&&groupDescs[group]?`<div style="font-size:10px;color:var(--muted);margin-bottom:3px;font-style:italic">${groupDescs[group]}</div>`:'';
    sec.innerHTML='<h3>'+(groupLabels[group]||group)+'</h3>'+desc;
    const grid=document.createElement('div');grid.className='gallery-grid';
    const filtered=q?items.filter(f=>{
      const meta=fractMeta(f.id);
      return meta.name.toLowerCase().includes(q)||meta.desc.toLowerCase().includes(q);
    }):items;
    if(!filtered.length) return;
    filtered.forEach(f=>{
      const card=document.createElement('button');card.className='gallery-card';
      if(f.id===state.ftype)card.classList.add('active');
      const meta=fractMeta(f.id);
      card.innerHTML='<div class="gallery-text"><b>'+meta.name+'</b><span>'+meta.desc+'</span></div>';
      const img=document.createElement('img');img.className='gallery-thumb';img.alt='';img.width=Thumbs.W;img.height=Thumbs.H;
      card.prepend(img);
      if(thumbSrc(f.id)){thumbFallback(img,f.id);img.src=thumbSrc(f.id);}else Thumbs.request(f.id,img);
      card.onclick=()=>{
        galleryFromHome=false;
        openModal('galleryModal',false);
        $('splash').classList.add('out');
        if(isFractal3D(f.id)){
          historyStack.push(snapshot()); if(historyStack.length>80) historyStack.shift();
          enterMode3D(f.id-FRACTAL_3D_BASE);
          scheduleResize3d();
          setTimeout(()=>{scheduleResize3d(); if(typeof requestRender3dImmediate==='function') requestRender3dImmediate();},120);
        }else{
          Actions.setFractalType(f.id,{push:true});
          setTimeout(()=>{scheduleResizeCanvas(); requestRender();},80);
        }
      };
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    host.appendChild(sec);
  });
}
function openGallery(){
  if(tourActive) tourStop();
  Thumbs.enabled=true;
  buildGallery();
  openModal('galleryModal',true);
  requestAnimationFrame(()=>{
    const s=document.getElementById('gallerySearch');
    if(s){
      s.value='';
      s.oninput=e=>buildGallery(e.target.value);
      setTimeout(()=>s.focus(),50);
    }
  });
}

function buildUI(){
  invalidateMainDOM();
  runtime.effectsKey='';
  runtime.palPreviewKey='';
  runtime.viewReadoutsKey='';
  const dict=I18N[currentLocale];
  buildSelectOptions($('fracType'),FRACTALS,{grouped:true});
  buildSelectOptions($('fractalType3d'),FRACTALS.filter(f=>f.renderer==='3d'),{getValue:item=>item.fractal3d});
  buildSelectOptions($('palette'),dict.palettes.map((name,id)=>({id,name})));
  buildPalSwatches();
  buildSelectOptions($('trapType'),dict.traps.map((name,id)=>({id,name})));
  renderSaved();
}

// Overlay canvas for shift-drag zoom rectangle
const selCanvas=$('selCanvas');
const selCtx=selCanvas.getContext('2d');
function drawSelBox(x,y,w,h){
  selCtx.clearRect(0,0,selCanvas.width,selCanvas.height);
  if(w<2||h<2)return;
  selCtx.save();
  selCtx.strokeStyle='rgba(124,108,248,.9)';selCtx.lineWidth=1.5;
  selCtx.setLineDash([5,3]);selCtx.fillStyle='rgba(124,108,248,.12)';
  selCtx.fillRect(x,y,w,h);selCtx.strokeRect(x,y,w,h);
  selCtx.restore();
}
function clearSel(){selCtx.clearRect(0,0,selCanvas.width,selCanvas.height);}

