// HD export — offscreen WebGL, tiled to bypass GPU size limits
function export3DCurrentView(){
  if(!gl3canvas || !document.body.classList.contains('mode3d')) return false;
  try{
    const a=document.createElement('a');
    a.download=`fractal-3d-${Date.now()}.png`;
    a.href=gl3canvas.toDataURL('image/png');
    a.click();
    toast(t('ui.exportComplete'),`${gl3canvas.width}×${gl3canvas.height}px`);
    return true;
  }catch(err){
    toast(t('ui.exportNo3D'),t('ui.exportNo3DDesc'));
    return false;
  }
}
const EXPORT_MAX_DIM=16384;
function exportMaxPixels(kind='webgl2d'){
  // Export 2D is intentionally decoupled from the real-time runtime profile.
  // A safe/legacy navigation profile must not reduce a fixed 2D poster export.
  if(kind==='cpu2d') return 60000000;
  if(kind==='3d') return 0;
  return 160000000;
}
function clampExportDimension(v){
  v=Math.round(+v||0);
  return Math.max(256,Math.min(EXPORT_MAX_DIM,v));
}
function shortDecimalForFilename(v,maxFrac=6){
  let s='';
  try{s=(v&&typeof v.toString==='function')?v.toString():String(v);}catch(e){s=String(v);}
  if(/e/i.test(s)) return s.replace(/\+/g,'').slice(0,16);
  const neg=s.startsWith('-');
  if(neg) s=s.slice(1);
  const parts=s.split('.');
  const head=parts[0]||'0';
  const frac=(parts[1]||'').slice(0,maxFrac);
  return ((neg?'-':'')+head+(frac?'.'+frac:'')).slice(0,18);
}
function shortNumberForFilename(v){
  const n=+v;
  if(!isFinite(n)) return String(v).slice(0,16);
  let s;
  if(n!==0 && (Math.abs(n)<1e-4 || Math.abs(n)>=1e5)) s=n.toExponential(4).replace(/\+/g,'');
  else s=n.toFixed(6).replace(/\.0+$/,'').replace(/(\.\d*?)0+$/,'$1');
  return s.slice(0,16);
}
function slugifyFilePart(s,maxLen=24){
  return (s||'fractale').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-zA-Z0-9-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').toLowerCase().slice(0,maxLen)||'fractale';
}
function buildExportFilename(outW,outH,settings=state){
  const state=settings;
  const meta=fractMeta(state.ftype);
  const name=slugifyFilePart(meta?.name||'fractale',24);
  const cx=shortDecimalForFilename(state.cx,6);
  const cy=shortDecimalForFilename(state.cy,6);
  const sc=shortNumberForFilename(state.scale);
  return `fractal-${name}_cx${cx}_cy${cy}_s${sc}_${outW}x${outH}.png`;
}
function canvasToBlobSafe(canvas){
  return new Promise((resolve,reject)=>{
    try{
      if(canvas.toBlob){
        canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG export failed')),'image/png');
        return;
      }
      const dataUrl=canvas.toDataURL('image/png');
      const parts=dataUrl.split(',');
      const mime=(parts[0].match(/data:([^;]+)/)||[])[1]||'image/png';
      const bin=atob(parts[1]);
      const arr=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i);
      resolve(new Blob([arr],{type:mime}));
    }catch(err){reject(err);}
  });
}
async function downloadCanvasPng(canvas,filename){
  const blob=await canvasToBlobSafe(canvas);
  const url=URL.createObjectURL(blob);
  try{
    const a=document.createElement('a');
    a.download=filename;
    a.href=url;
    a.click();
  }finally{
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
}
function buddhaExportSampleCap(w,h,requested){
  const name=runtimeProfile.name||'balanced';
  const cap=name==='ultra'?900000:name==='balanced'?450000:180000;
  return Math.max(30000,Math.min(cap,requested,Math.floor(w*h/4)));
}

// Add coordinate strip if requested
function addCoordsStrip(canvas2d, ctx2d, w, h,settings=state){
  const state=settings;
  const newC=document.createElement('canvas');
  newC.width=w; newC.height=h;
  const nc=newC.getContext('2d');
  if(!nc) return canvas2d;
  nc.drawImage(canvas2d,0,0,w,h);
  const bh=Math.max(24,Math.round(h*0.034));
  const pad=Math.max(10,Math.round(w*0.012));
  const meta=fractMeta(state.ftype);
  const zoom=fmtZoom(BASE/state.scale);
  const scaleTxt=shortNumberForFilename(state.scale);
  const cx=state.cx.toString().slice(0,26);
  const cy=state.cy.toString().slice(0,26);
  let label=`${meta.name} | cx=${cx} | cy=${cy} | scale=${scaleTxt} | zoom=${zoom} | iter=${state.maxIter}`;
  nc.save();
  nc.fillStyle='rgba(5,7,11,0.58)';
  nc.fillRect(0,h-bh,w,bh);
  const fs=Math.max(10,Math.round(bh*0.42));
  nc.font=`${fs}px ui-monospace,SFMono-Regular,Consolas,monospace`;
  while(label.length>24 && nc.measureText(label).width>w-pad*2){
    label=label.slice(0,-4)+'...';
  }
  nc.fillStyle='rgba(255,255,255,0.84)';
  nc.textBaseline='middle';
  nc.fillText(label,pad,h-bh/2);
  nc.restore();
  return newC;
}
// One bar for the whole export: rendering (measured as it goes), then the PNG
// encoding. The browser reports nothing while it encodes, so that part is
// estimated from the image size and from the speed measured during the
// previous exports on this machine; the bar slows down instead of stalling
// at 100 % when the estimate turns out too short.
const ExportProgress={
  KEY:'frac-export-ms-per-mpx',t0:0,encEst:0,pct:0,raf:0,
  show(p,label){
    this.pct=Math.max(this.pct,Math.min(1,p));
    $('exportFill').style.width=(this.pct*100).toFixed(1)+'%';
    $('exportCount').textContent=new Intl.NumberFormat(currentLocale,{style:'percent',numberingSystem:'latn'}).format(this.pct);
    if(label)$('exportLabel').textContent=label;
  },
  start(pixels){
    cancelAnimationFrame(this.raf);
    this.encEst=Math.max(150,pixels/1e6*(+storageGet(this.KEY,'')||60));
    this.t0=performance.now();this.pct=0;
    this.show(0,ux('exportRendering'));
    $('exportProgress').classList.add('visible');
  },
  // f: fraction of the picture rendered so far (0..1)
  render(f){
    if(!(f>0))return;
    const elapsed=performance.now()-this.t0;
    this.show(elapsed/(elapsed/f+this.encEst));
  },
  // Runs the encoding step (job returns a promise) and moves the bar meanwhile.
  async encode(pixels,job){
    const t1=performance.now(),renderMs=t1-this.t0;
    $('exportLabel').textContent=ux('exportAssembling');
    const tick=()=>{
      const f=(performance.now()-t1)/this.encEst;
      const done=f<0.9?f:0.9+0.09*(1-Math.exp(-(f-0.9)*3));
      this.show((renderMs+done*this.encEst)/(renderMs+this.encEst));
      this.raf=requestAnimationFrame(tick);
    };
    tick();
    try{
      const result=await job();
      const rate=(performance.now()-t1)/(pixels/1e6),old=+storageGet(this.KEY,'');
      storageSet(this.KEY,String(Math.round(old?(old+rate)/2:rate)));
      return result;
    }finally{cancelAnimationFrame(this.raf);}
  },
  end(ok){
    cancelAnimationFrame(this.raf);
    if(ok)this.show(1);
    setTimeout(()=>$('exportProgress').classList.remove('visible'),ok?800:0);
  }
};
async function exportPNG(outW=1920,outH=1080,withCoords=false,samples=1){
  if(exportRunning){toast(t('ui.exportRunning'),t('ui.exportRunningDesc'));return;}
  if(glLost){toast(t('ui.exportImpossible'),t('ui.exportWebGLDesc'));return;}
  const liveState=state;
  const exportView={...liveState,cx:new D(liveState.cx),cy:new D(liveState.cy),customPalette:liveState.customPalette.map(c=>c.slice()),customPalPos:liveState.customPalPos.slice()};
  const exportIters=currentIter({exporting:true});
  const exportPerturb=usePerturb();
  exportRunning=true;
  $('confirmExportBtn').disabled=true;
  $('confirmExportBtn').textContent='Export…';
  if(document.body.classList.contains('mode3d')){
    try{
      setStatus('Export 3D…','warn');
      render3d(true);
      export3DCurrentView();
      toast(ux('export3dTitle'),ux('export3dDesc'));
      setStatus('Ready','ok');
    }finally{
      exportRunning=false;
      $('confirmExportBtn').disabled=false;
      $('confirmExportBtn').textContent=t('ui.export');
    }
    return;
  }
  return exportCaptured2D();
  async function exportCaptured2D(){
  const state=exportView;
  let exportOk=false;
  const progress=f=>ExportProgress.render(f);
  // Fixed sizes: image centered on the current view
  outW=clampExportDimension(outW); outH=clampExportDimension(outH);
  const exportKind=isCpuFractal(state.ftype)?'cpu2d':'webgl2d';
  const maxPxVal=exportMaxPixels(exportKind);
  if(outW*outH>maxPxVal){
    const f=Math.sqrt(maxPxVal/(outW*outH));
    outW=Math.floor(outW*f); outH=Math.floor(outH*f);
    toast(t('ui.exportAdapted'),`${t('ui.exportAdaptedDesc')} ${outW}×${outH}`);
  }
  const outC=document.createElement('canvas');outC.width=outW;outC.height=outH;
  const out2=outC.getContext('2d');
  if(!out2){toast(t('ui.exportImpossible'),t('ui.exportCanvas2DDesc'));exportRunning=false;$('confirmExportBtn').disabled=false;$('confirmExportBtn').textContent=t('ui.export');return;}
  if(isCpuFractal(state.ftype)){
    try{
      ExportProgress.start(outW*outH);
      if(state.ftype===FRACTAL_LYAPUNOV) await renderLyapunovToCtx(out2,outW,outH,true,exportView,exportIters,()=>false,progress);
      else if(state.ftype===FRACTAL_BUDDHABROT) await renderBuddhabrotToCtx(out2,outW,outH,buddhaExportSampleCap(outW,outH,Math.max(60000,Math.floor((outW*outH)/6))),true,exportView,progress);
      else if(state.ftype===FRACTAL_FOUGERE) await renderFougereToCtx(out2,outW,outH,viewBounds2D(outW,outH,state),()=>false,false,progress);
      else if(state.ftype===FRACTAL_LORENZ) await renderLorenzToCtx(out2,outW,outH,+state.scale,+state.cx,+state.cy,()=>false,progress);
      else if(isAttractorFractal()) await renderAttractorToCtx(out2,outW,outH,exportView,()=>false,progress);
      else throw new Error('Unsupported CPU export');
      await ExportProgress.encode(outW*outH,()=>downloadCanvasPng(withCoords?addCoordsStrip(outC,out2,outW,outH,state):outC,buildExportFilename(outW,outH,state)));
      exportOk=true;
      setStatus('Ready','ok');toast(t('ui.exportComplete'),`${outW}×${outH}px`);
    }catch(err){console.error(err);setStatus('Ready','ok');toast(t('ui.exportFailed'),t('ui.exportFailedDesc'));}
    finally{
      ExportProgress.end(exportOk);
      exportRunning=false;
      $('confirmExportBtn').disabled=false;
      $('confirmExportBtn').textContent=t('ui.export');
    }
    return;
  }
  const tc=document.createElement('canvas');
  tc.width=Math.min(1024,outW);tc.height=Math.min(1024,outH);
  const egl=tc.getContext('webgl2',{preserveDrawingBuffer:true,antialias:false})||tc.getContext('webgl',{preserveDrawingBuffer:true,antialias:false})||tc.getContext('experimental-webgl',{preserveDrawingBuffer:true});
  if(!egl){toast(t('ui.exportNoWebGL'),t('ui.exportNoWebGLDesc'));exportRunning=false;$('confirmExportBtn').disabled=false;$('confirmExportBtn').textContent=t('ui.export');return;}
  const cleanup=()=>{try{egl.getExtension('WEBGL_lose_context')?.loseContext();}catch(e){}};
  function emk(t,s){const sh=egl.createShader(t);egl.shaderSource(sh,s);egl.compileShader(sh);if(!egl.getShaderParameter(sh,egl.COMPILE_STATUS))throw new Error(egl.getShaderInfoLog(sh));return sh;}
  function eprog(fs){const p=egl.createProgram();egl.attachShader(p,emk(egl.VERTEX_SHADER,VS));egl.attachShader(p,emk(egl.FRAGMENT_SHADER,fs));egl.linkProgram(p);if(!egl.getProgramParameter(p,egl.LINK_STATUS))throw new Error(egl.getProgramInfoLog(p));return p;}
  function egetU(p,ns){const o={};ns.forEach(n=>o[n]=egl.getUniformLocation(p,n));return o;}
  const eb=egl.createBuffer();egl.bindBuffer(egl.ARRAY_BUFFER,eb);egl.bufferData(egl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),egl.STATIC_DRAW);
  function ebq(p){const a=egl.getAttribLocation(p,'p');egl.bindBuffer(egl.ARRAY_BUFFER,eb);egl.enableVertexAttribArray(a);egl.vertexAttribPointer(a,2,egl.FLOAT,false,0,0);}
  try{
    const epS=eprog(stdSource(state.ftype,stdIExp(state.ftype,state))),epP=eprog(ptSource(ptIExp(state),ptPForm(state)));
    const eUS=egetU(epS,STD_UNIFORMS);
    const eUP=egetU(epP,PT_UNIFORMS);
    const usingP=exportPerturb;
    if(usingP){
      await perturb.ensureFresh();
      if(!perturb.ref||perturb.ref.def!==perturb._def(state)) throw new Error('Reference orbit changed during export');
    }
    const exportRef=perturb.ref;
    const expIter=exportIters;
    const tileSize=Math.min(1024,outW,outH);
    let orbitN=0;
    if(usingP){
      if(!perturb.lastPairs){cleanup();toast(t('ui.exportOrbit'),t('ui.exportOrbitDesc'));return;}
      if(!egl.texStorage2D){cleanup();toast(t('ui.exportNoFloat'),t('ui.exportNoFloatDesc'));return;}
      const up=uploadOrbitTexture(egl,perturb.lastPairs,null);
      orbitN=up.n;
      egl._orbitTex=up.tex;
    }
    const fullAspect=outW/outH;
    const exportBla={};
    // Waits for the GPU without blocking the page (the tile may take seconds).
    const gpuDone=()=>new Promise(resolve=>{
      if(!egl.fenceSync){resolve();return;}
      const sync=egl.fenceSync(egl.SYNC_GPU_COMMANDS_COMPLETE,0),t0=performance.now();
      egl.flush();
      const poll=()=>{
        const s=egl.clientWaitSync(sync,0,0);
        if(s===egl.TIMEOUT_EXPIRED&&performance.now()-t0<120000){setTimeout(poll,4);return;}
        egl.deleteSync(sync);resolve();
      };
      setTimeout(poll,0);
    });
    // Anti-aliasing: the tile is rendered `samples` times, each time shifted by a
    // fraction of a pixel, and the passes are averaged (as on screen at rest).
    let acc=null,copyProg=null,copyU=null,doneTiles=0;
    if(samples>1){
      const half=!!egl.getExtension('EXT_color_buffer_float');
      acc={fbo:egl.createFramebuffer(),tex:egl.createTexture()};
      egl.activeTexture(egl.TEXTURE5);egl.bindTexture(egl.TEXTURE_2D,acc.tex);
      if(half)egl.texImage2D(egl.TEXTURE_2D,0,egl.RGBA16F,tileSize,tileSize,0,egl.RGBA,egl.HALF_FLOAT,null);
      else egl.texImage2D(egl.TEXTURE_2D,0,egl.RGBA8,tileSize,tileSize,0,egl.RGBA,egl.UNSIGNED_BYTE,null);
      egl.texParameteri(egl.TEXTURE_2D,egl.TEXTURE_MIN_FILTER,egl.NEAREST);egl.texParameteri(egl.TEXTURE_2D,egl.TEXTURE_MAG_FILTER,egl.NEAREST);
      egl.activeTexture(egl.TEXTURE0);
      egl.bindFramebuffer(egl.FRAMEBUFFER,acc.fbo);
      egl.framebufferTexture2D(egl.FRAMEBUFFER,egl.COLOR_ATTACHMENT0,egl.TEXTURE_2D,acc.tex,0);
      if(egl.checkFramebufferStatus(egl.FRAMEBUFFER)!==egl.FRAMEBUFFER_COMPLETE)throw new Error('Export accumulation buffer unavailable');
      egl.bindFramebuffer(egl.FRAMEBUFFER,null);
      copyProg=eprog(FS_COPY);copyU=egl.getUniformLocation(copyProg,'uTex');
    }
    async function drawTile(U,tw,th){
      if(samples<=1){egl.drawArrays(egl.TRIANGLE_STRIP,0,4);await gpuDone();return;}
      egl.bindFramebuffer(egl.FRAMEBUFFER,acc.fbo);egl.viewport(0,0,tw,th);
      for(let s=0;s<samples;s++){
        egl.uniform2f(U.uJit,s?aaHalton(s,2)-0.5:0,s?aaHalton(s,3)-0.5:0);
        // running average: acc = acc*(1-1/(s+1)) + sample/(s+1)
        egl.enable(egl.BLEND);egl.blendColor(0,0,0,1/(s+1));egl.blendFunc(egl.CONSTANT_ALPHA,egl.ONE_MINUS_CONSTANT_ALPHA);
        egl.drawArrays(egl.TRIANGLE_STRIP,0,4);
        egl.disable(egl.BLEND);
        await gpuDone();
        progress((doneTiles+(s+1)/samples)/total);
      }
      egl.uniform2f(U.uJit,0,0);
      egl.bindFramebuffer(egl.FRAMEBUFFER,null);egl.viewport(0,0,tw,th);
      egl.useProgram(copyProg);ebq(copyProg);
      egl.activeTexture(egl.TEXTURE5);egl.bindTexture(egl.TEXTURE_2D,acc.tex);egl.uniform1i(copyU,5);
      egl.drawArrays(egl.TRIANGLE_STRIP,0,4);
      egl.activeTexture(egl.TEXTURE0);
    }
    let ti=0,total=Math.ceil(outW/tileSize)*Math.ceil(outH/tileSize);
    ExportProgress.start(outW*outH);
    for(let y=0;y<outH;y+=tileSize){
      for(let x=0;x<outW;x+=tileSize){
        const tw=Math.min(tileSize,outW-x),th=Math.min(tileSize,outH-y);
        if(tc.width!==tw)tc.width=tw;if(tc.height!==th)tc.height=th;
        const centerPx=x+tw/2,centerPy=y+th/2;
        const offX=(centerPx/outW-0.5)*state.scale;
        const offY=-((centerPy/outH-0.5))/fullAspect*state.scale;
        const tileScale=state.scale*(tw/outW);
        if(usingP){
          // offX/offY = tile center offset from view center (in world coords)
          // We need dc relative to the orbit reference point
          const refDx=exportRef?state.cx.minus(exportRef.cx).toNumber():0;
          const refDy=exportRef?state.cy.minus(exportRef.cy).toNumber():0;
          egl.viewport(0,0,tw,th);egl.useProgram(epP);ebq(epP);
          egl.uniform2f(eUP.uRes,tw,th);egl.uniform1f(eUP.uScaleF,tileScale);
          egl.uniform2f(eUP.uDcOffset,refDx+offX,refDy+offY);
          egl.uniform1i(eUP.uMaxIter,expIter);egl.uniform1i(eUP.uRefLen,orbitN);egl.uniform1i(eUP.uOrbit,0);
          egl.uniform1i(eUP.uJuliaMode,ptJulia()?1:0);egl.uniform1f(eUP.uPrevK,ptPrevK());egl.uniform2f(eUP.uJuliaC,state.jre,state.jim);
          BLA.use(egl,eUP,perturb,Math.hypot(refDx,refDy)+state.scale*0.5*Math.hypot(1,1/fullAspect),state,exportBla);
          setEffU(eUP,tw,{g:egl,st:state,scale:tileScale,live:false});await drawTile(eUP,tw,th);
        } else {
          const tileCx=state.cx.plus(new D(offX)),tileCy=state.cy.plus(new D(offY));
          const[cxhi,cxlo]=split(tileCx.toNumber());const[cyhi,cylo]=split(tileCy.toNumber());
          egl.viewport(0,0,tw,th);egl.useProgram(epS);ebq(epS);
          egl.uniform2f(eUS.uRes,tw,th);egl.uniform2f(eUS.uChi,cxhi,cyhi);
          egl.uniform2f(eUS.uClo,cxlo,cylo);egl.uniform1f(eUS.uScale,tileScale);
          egl.uniform1i(eUS.uMaxIter,expIter);egl.uniform1i(eUS.uType,state.ftype);
          egl.uniform2f(eUS.uJulia,state.jre,state.jim);egl.uniform1f(eUS.uPhoenixP,state.phoenixP);
          setEffU(eUS,tw,{g:egl,st:state,scale:tileScale,live:false});await drawTile(eUS,tw,th);
        }
        out2.drawImage(tc,x,y);
        ti++;doneTiles=ti;progress(ti/total);await new Promise(r=>setTimeout(r,0));
      }
    }
    await ExportProgress.encode(outW*outH,()=>downloadCanvasPng(withCoords?addCoordsStrip(outC,out2,outW,outH,state):outC,buildExportFilename(outW,outH,state)));
      exportOk=true;
    cleanup();setStatus('Ready','ok');toast(t('ui.exportComplete'),`${outW}×${outH}px`);
  }catch(err){console.error(err);cleanup();setStatus('Ready','ok');toast(t('ui.exportFailed'),t('ui.exportFailedDesc'));}
  finally{
    ExportProgress.end(exportOk);
    exportRunning=false;
    $('confirmExportBtn').disabled=false;
    $('confirmExportBtn').textContent=t('ui.export');
  }
}
}

