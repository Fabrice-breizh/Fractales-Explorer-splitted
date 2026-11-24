// Canvas pixel to fractal world coordinates
function worldXY(ex,ey){
  const r=canvas.getBoundingClientRect(),aspect=canvas.width/canvas.height;
  return{x:state.cx.plus(new D(((ex-r.left)/r.width-0.5)*state.scale)),
         y:state.cy.plus(new D((-((ey-r.top)/r.height-0.5))/aspect*state.scale))};
}
function showCoords(ex,ey){
  if(zoomAnchor){updateSideInfos();return;}
  const{x,y}=worldXY(ex,ey);
  const zoom=BASE/state.scale;
  const digs=Math.min(18,Math.max(4,Math.floor(Math.log10(Math.max(zoom,1)))+3));
  $('hudRe').textContent=x.toFixed(digs);$('hudIm').textContent=y.toFixed(digs);
}

// Set effect uniforms (palette, normal map, DE, traps, stripe)
function supportsDerivativeEffects(ft=state.ftype){return [0,1,2,3,8,10,22,32].includes(ft);}
function supportsOrbitEffects(ft=state.ftype){return !isCpuFractal(ft)&&!isFractal3D(ft)&&![29,30,45].includes(ft);}
// Palette uniforms, shared by the 2D and 3D programs.
function setPaletteU(g,U,st=state){
  g.uniform1i(U.uPal,st.palette);g.uniform1f(U.uPalShift,st.palShift);g.uniform1f(U.uPalCyc,st.palCycles);
  if(!U.uCP0)return;
  st.customPalette.forEach((c,i)=>g.uniform3f(U['uCP'+i],c[0],c[1],c[2]));
  st.customPalPos.forEach((p,i)=>g.uniform1f(U['uCPS'+(i+1)],p));
}
// Effect uniforms (palette, relief, halo, orbit traps, stripes) of a 2D program.
// g, st: context and view settings (the export has its own); scale: world width
// of the W rendered pixels; live: on-screen frame, where the heavy orbit effects
// are skipped while the user interacts. Relief and halo stay on: their
// derivative is cheap, and the live frame must match the reprojected sharp one.
function setEffU(U,W,{g=gl,st=state,scale=st.scale,live=true}={}){
  g.uniform1f(U.uExp,(st.ftype===0||(st.ftype===3&&!st.fracExp))?2.0:st.fracExp);
  if(U.uNewtonN) g.uniform1f(U.uNewtonN,Math.max(3,Math.min(10,st.newtonDegree||3)));
  setPaletteU(g,U,st);
  g.uniform1f(U.uColScale,ColorAuto.scale);g.uniform1f(U.uColOff,ColorAuto.off);
  const noFx=live&&runtime.interacting&&st.quality==='progressive';
  const derivative=supportsDerivativeEffects(st.ftype);
  g.uniform1i(U.uDoNormal,(derivative&&st.doNormal)?1:0);g.uniform1f(U.uNHeight,st.nHeight);
  g.uniform1f(U.uNAngle,st.nAngle*Math.PI/180);g.uniform1f(U.uNElev,st.nElev*Math.PI/180);
  g.uniform1f(U.uNSpec,st.nSpec);g.uniform1f(U.uEps,scale/W*3.0);
  g.uniform1i(U.uDoDE,(derivative&&st.doDE)?1:0);g.uniform1f(U.uDEThick,st.deThick*scale/W*180.0);
  g.uniform1i(U.uDoTrap,(!noFx&&st.doTrap)?1:0);g.uniform1i(U.uTrapType,st.trapType);
  g.uniform1f(U.uTrapInt,st.trapInt);g.uniform1f(U.uTrapRad,st.trapRad);
  g.uniform1i(U.uDoStripe,(!noFx&&st.doStripe)?1:0);g.uniform1f(U.uStripeF,st.stripeF);g.uniform1f(U.uStripeM,st.stripeM);
}



function lyapunovColor(lambda){
  if(lambda<0){
    const t=Math.min(1,-lambda/2.2);
    return [Math.round(255*t),Math.round(140*Math.sqrt(t)),Math.round(20*t)];
  }
  const t=Math.min(1,lambda/1.2);
  return [Math.round(20+80*t),Math.round(20+40*t),Math.round(50+205*t)];
}
function renderLyapunovRows(img,w,h,y0,y1,view=state,iterationBudget=currentIter({exporting:true})){
  const state=view;
  const data=img.data;
  const aspect=w/h;
  const warmup=24;
  const iters=Math.max(90,Math.min(260,Math.floor(iterationBudget*0.4)));
  const cx0=+state.cx,cy0=+state.cy,sc0=+state.scale; // converted once, not once per pixel
  for(let py=y0;py<y1;py++){
    const b=cy0-(((py+0.5)/h)-0.5)/aspect*sc0;
    for(let px=0;px<w;px++){
      const a=cx0+(((px+0.5)/w)-0.5)*sc0;
      let x=0.5,sum=0;
      for(let i=0;i<iters;i++){
        const r=(i&1)?b:a;
        if(i>=warmup){
          const v=Math.abs(r*(1-2*x));
          sum+=Math.log(v>1e-9?v:1e-9);
        }
        x=r*x*(1-x);
      }
      const lambda=sum/Math.max(1,iters-warmup);
      const idx=(py*w+px)*4;
      const c=lyapunovColor(lambda);
      data[idx]=c[0];data[idx+1]=c[1];data[idx+2]=c[2];data[idx+3]=255;
    }
  }
}
async function renderLyapunovToCtx(ctx,w,h,exporting=false,view={...state},iterationBudget=currentIter({exporting:true}),cancelled=()=>false,onProgress=null){
  const img=ctx.createImageData(w,h);
  let row=0;
  while(row<h){
    if(cancelled())return false;
    const y1=Math.min(h,row+(exporting?48:12));
    renderLyapunovRows(img,w,h,row,y1,view,iterationBudget);
    ctx.putImageData(img,0,0,0,row,w,y1-row);
    row=y1;
    if(onProgress)onProgress(row/h);
    if(!exporting) await new Promise(r=>requestAnimationFrame(r));
    else if(row<h) await new Promise(r=>setTimeout(r,0));
  }
}
// Domaine complet de sampling Buddha (fixe)
const BUDDHA_FULL={sMinX:-2.6,sMaxX:1.2,sMinY:-1.3,sMaxY:1.3};
// Displayed domain after 90-degree rotation (rx=y, ry=-x)
const BUDDHA_DISPLAY_FULL={
  minX:BUDDHA_FULL.sMinY,
  maxX:BUDDHA_FULL.sMaxY,
  minY:-BUDDHA_FULL.sMaxX,
  maxY:-BUDDHA_FULL.sMinX
};

function buddhaViewBounds(w,h,view=state){
  const state=view;
  const aspect=w/h;
  const bf=BUDDHA_FULL;
  // Display window = state.cx/cy/scale (like the other fractals)
  // scale = full width in world coordinates
  const cx=state.cx.toNumber?state.cx.toNumber():+state.cx;
  const cy=state.cy.toNumber?state.cy.toNumber():+state.cy;
  const hw=state.scale*0.5;         // demi-largeur
  const hh=state.scale*0.5/aspect;  // demi-hauteur
  const minX=cx-hw, maxX=cx+hw;
  const minY=cy-hh, maxY=cy+hh;
  return {minX,maxX,minY,maxY,
          sMinX:bf.sMinX,sMaxX:bf.sMaxX,sMinY:bf.sMinY,sMaxY:bf.sMaxY,aspect};
}

function mandelbrotInterior(cx,cy){
  const x=cx-0.25;const q=x*x+cy*cy;
  if(q*(q+x)<0.25*cy*cy) return true;
  if((cx+1)*(cx+1)+cy*cy<0.0625) return true;
  return false;
}
// Preallocated buffers to avoid allocations in the hot loop
const _orbitX=new Float64Array(2048);
const _orbitY=new Float64Array(2048);

// Learn which parts of the parameter plane send trajectories into this view.
// A fixed uniform component keeps every region reachable; inverse-probability
// weights preserve the same expected density as uniform sampling.
function createBuddhaSampler(bounds){
  const side=32,n=side*side,visits=new Uint32Array(n),scores=new Float64Array(n),cdf=new Float64Array(n),prob=new Float64Array(n);
  let learned=false,trials=0;
  const sx=(bounds.sMaxX-bounds.sMinX)/side,sy=(bounds.sMaxY-bounds.sMinY)/side;
  const sampler={cx:0,cy:0,weight:1,cell:0,
    pick(){
      let cell;
      if(!learned)cell=Math.floor(Math.random()*n);
      else{
        const r=Math.random();let lo=0,hi=n-1;
        while(lo<hi){const mid=(lo+hi)>>1;if(r<cdf[mid])hi=mid;else lo=mid+1;}cell=lo;
      }
      this.cell=cell;this.weight=learned?1/(n*prob[cell]):1;
      this.cx=bounds.sMinX+((cell%side)+Math.random())*sx;
      this.cy=bounds.sMinY+(Math.floor(cell/side)+Math.random())*sy;
    },
    observe(hits){
      if(learned)return;
      visits[this.cell]++;scores[this.cell]+=hits;trials++;
      if(trials<32768)return;
      let total=0;
      for(let i=0;i<n;i++){scores[i]=Math.sqrt(scores[i]/Math.max(1,visits[i]));total+=scores[i];}
      let sum=0;
      for(let i=0;i<n;i++){
        prob[i]=total>0?.25/n+.75*scores[i]/total:1/n;
        cdf[i]=sum+=prob[i];
      }
      cdf[n-1]=1;learned=true;
    }
  };
  return sampler;
}

function accumulateBuddhabrot(bufR,bufG,bufB,w,h,bounds,samples,maxIterR,maxIterG,maxIterB,sampler=null){
  let maxHitR=0,maxHitG=0,maxHitB=0;
  const sMinX=bounds.sMinX,sMaxX=bounds.sMaxX;
  const sMinY=bounds.sMinY,sMaxY=bounds.sMaxY;
  const maxAll=Math.min(Math.max(maxIterR,maxIterG,maxIterB),2047);
  const scaleX=w/(bounds.maxX-bounds.minX);
  const scaleY=h/(bounds.maxY-bounds.minY);
  const symmetric=Math.abs(sMinY+sMaxY)<1e-12;
  for(let s=0;s<samples;){
    const copies=symmetric&&s+1<samples?2:1;
    s+=copies;
    if(sampler)sampler.pick();
    const cx=sampler?sampler.cx:sMinX+Math.random()*(sMaxX-sMinX);
    const cy=sampler?sampler.cy:sMinY+Math.random()*(sMaxY-sMinY);
    const weight=sampler?sampler.weight:1;
    let hits=0;
    if(mandelbrotInterior(cx,cy)){if(sampler)sampler.observe(0);continue;}
    let zx=0,zy=0,escaped=false,escapeN=0,len=0;
    for(let i=0;i<maxAll;i++){
      const xt=zx*zx-zy*zy+cx;
      zy=2*zx*zy+cy;zx=xt;
      _orbitX[i]=zx;_orbitY[i]=zy;len++;
      if(zx*zx+zy*zy>16){escaped=true;escapeN=i+1;break;}
    }
    if(!escaped){if(sampler)sampler.observe(0);continue;}
    for(let copy=0;copy<copies;copy++)for(let i=0;i<len;i++){
      const rx=copy===0?_orbitY[i]:-_orbitY[i],ry=-_orbitX[i]; // rotation 90° pour silhouette verticale
      if(rx<bounds.minX||rx>bounds.maxX||ry<bounds.minY||ry>bounds.maxY)continue;
      const px=((rx-bounds.minX)*scaleX)|0;
      const py=((bounds.maxY-ry)*scaleY)|0;
      if(px>=0&&px<w&&py>=0&&py<h){
        const idx=py*w+px;hits++;
        if(escapeN<=maxIterB){const v=(bufB[idx]+=weight);if(v>maxHitB)maxHitB=v;}
        if(escapeN<=maxIterG){const v=(bufG[idx]+=weight);if(v>maxHitG)maxHitG=v;}
        if(escapeN<=maxIterR){const v=(bufR[idx]+=weight);if(v>maxHitR)maxHitR=v;}
      }
    }
    if(sampler)sampler.observe(hits);
  }
  return{r:maxHitR,g:maxHitG,b:maxHitB};
}
function drawBuddhabrotBuffer(ctx,bufR,bufG,bufB,w,h,maxR,maxG,maxB,viewBounds,settings=state,bufferBounds=BUDDHA_DISPLAY_FULL){
  const state=settings;
  // viewBounds = current display window (may be a subregion)
  // The buffer always stores the displayed domain AFTER rotation
  const img=ctx.createImageData(w,h);
  const data=img.data;
  // While few trajectories have landed, the histogram is smoothed (3x3 binomial,
  // up to two passes); the smoothing fades out as the mean density grows.
  let mean=0,cnt=0;
  for(let i=0;i<bufR.length;i+=7){mean+=bufR[i];cnt++;}
  mean/=Math.max(1,cnt);
  const smooth=Math.max(0,Math.min(2,1.6-0.8*Math.log10(1+mean)));
  if(smooth>0.02&&w>2&&h>2){
    const tmp=new Float32Array(w*h);
    const blur=(src,k)=>{
      const out=new Float32Array(w*h);let top=0;
      for(let y=0;y<h;y++){const o=y*w;for(let x=0;x<w;x++)tmp[o+x]=(src[o+(x>0?x-1:x)]+2*src[o+x]+src[o+(x<w-1?x+1:x)])*.25;}
      for(let y=0;y<h;y++){const o=y*w,up=y>0?o-w:o,dn=y<h-1?o+w:o;
        for(let x=0;x<w;x++){const v=src[o+x],r=out[o+x]=v+k*((tmp[up+x]+2*tmp[o+x]+tmp[dn+x])*.25-v);if(r>top)top=r;}}
      blur.top=top;return out;
    };
    for(let pass=0;pass<2;pass++){
      const k=Math.min(1,smooth-pass);if(k<=0.02)break;
      // the brightest value drops with the smoothing: keep the exposure in step
      bufR=blur(bufR,k);maxR=blur.top||1;bufG=blur(bufG,k);maxG=blur.top||1;bufB=blur(bufB,k);maxB=blur.top||1;
    }
  }
  // Densities are scaled down once their mean passes the level reached at about
  // 20 trajectories per pixel (whole set, default channels), the look the picture
  // has when it first fills in. Without this the
  // log curve keeps rising with the sample count and the picture slowly washes
  // out; with it, the look stops changing and only the grain keeps falling.
  let meanG=0,meanB=0;
  for(let i=0;i<bufG.length;i+=7){meanG+=bufG[i];meanB+=bufB[i];}
  meanG/=Math.max(1,cnt);meanB/=Math.max(1,cnt);
  const cR=Math.min(1,109/Math.max(1e-9,mean)),cG=Math.min(1,84/Math.max(1e-9,meanG)),cB=Math.min(1,56/Math.max(1e-9,meanB));
  const normR=Math.log(1+maxR*cR)||1;
  const normG=Math.log(1+maxG*cG)||1;
  const normB=Math.log(1+maxB*cB)||1;
  // Tables for the per-channel gamma and for the palette: densities are weighted,
  // hence not integers, so they are looked up after the logarithm.
  const TN=1024,makeTone=gamma=>{const lut=new Float32Array(TN+1);for(let i=0;i<=TN;i++)lut[i]=Math.pow(i/TN,gamma);return lut;};
  const toneR=makeTone(1.2),toneG=makeTone(1.4),toneB=makeTone(1.6);
  const kR=TN/normR,kG=TN/normG,kB=TN/normB;
  const pal=state.palette;
  const PN=511,palLut=new Float32Array((PN+1)*3);
  for(let i=0;i<=PN;i++){const l=i/PN,c=pal===4?[l,l,l]:builtinPalColor(pal,Math.min(0.99,l),state);palLut[i*3]=c[0];palLut[i*3+1]=c[1];palLut[i*3+2]=c[2];}
  const shift=state.palShift||0;
  const noiseFloor=Math.max(1, maxR*0.002);
  const bf=bufferBounds;
  // If viewBounds is provided, resample (crop)
  const vb=viewBounds||{minX:bf.minX,maxX:bf.maxX,minY:bf.minY,maxY:bf.maxY};
  const bufScaleX=w/(bf.maxX-bf.minX); // pixels per unit in the displayed buffer
  const bufScaleY=h/(bf.maxY-bf.minY);
  const isFullView=(Math.abs(vb.minX-bf.minX)<0.001&&Math.abs(vb.maxX-bf.maxX)<0.001
                   &&Math.abs(vb.minY-bf.minY)<0.001&&Math.abs(vb.maxY-bf.maxY)<0.001);

  for(let py=0;py<h;py++){
    for(let px=0;px<w;px++){
      let vR,vG,vB;
      if(isFullView){
        const i=py*w+px;
        vR=bufR[i];vG=bufG[i];vB=bufB[i];
      } else {
        // World coordinate of this pixel in the current view
        const wx=vb.minX+(px+0.5)/w*(vb.maxX-vb.minX);
        const wy=vb.maxY-(py+0.5)/h*(vb.maxY-vb.minY);
        // Corresponding pixel in the full-resolution buffer
        const bx=Math.floor((wx-bf.minX)*bufScaleX);
        const by=Math.floor((bf.maxY-wy)*bufScaleY);
        if(bx<0||bx>=w||by<0||by>=h){
          const off=(py*w+px)*4;
          data[off]=data[off+1]=data[off+2]=0;data[off+3]=255;continue;
        }
        const i=by*w+bx;
        vR=bufR[i];vG=bufG[i];vB=bufB[i];
      }
      const off=(py*w+px)*4;
      const vm=Math.max(vR,vG,vB);
      if(vm<=0){data[off]=data[off+1]=data[off+2]=0;data[off+3]=255;continue;}
      // faint densities fade to black instead of being cut at a threshold
      const ft=Math.min(1,vm/(2*noiseFloor)),k255=255*ft*ft*(3-2*ft);
      const r=toneR[Math.min(TN,(Math.log(1+vR*cR)*kR)|0)];
      const g=toneG[Math.min(TN,(Math.log(1+vG*cG)*kG)|0)];
      const b=toneB[Math.min(TN,(Math.log(1+vB*cB)*kB)|0)];
      const pi=((r+g+b)*(PN/3)|0)*3;
      data[off]=Math.min(255,Math.round((r*0.6+palLut[pi+0]*0.4)*k255));
      data[off+1]=Math.min(255,Math.round((g*0.6+palLut[pi+1]*0.4)*k255));
      data[off+2]=Math.min(255,Math.round((b*0.6+palLut[pi+2]*0.4)*k255));
      data[off+3]=255;
    }
  }
  ctx.putImageData(img,0,0);
}
// The histogram covers the current viewport, never a magnified global bitmap.
function buddhaViewKey(w,h,bounds){
  return [w,h,bounds.minX,bounds.maxX,bounds.minY,bounds.maxY].join('|');
}
function buddhaColorSettings(view=state){
  return {palette:view.palette,palShift:view.palShift,palCycles:view.palCycles,
    customPalette:(view.customPalette||[]).map(c=>c.slice()),customPalPos:(view.customPalPos||[]).slice()};
}
// Self-contained worker: both orbit tracing and color conversion run off the UI thread.
// Its source is embedded in this HTML, including for file:// offline use.
function buddhaWorkerMain(){
  let job=null,timer=null,paused=false,waiting=false;
  const ctx={
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:img=>{
      waiting=true;
      self.postMessage({type:'frame',pixels:img.data.buffer,w:job.w,h:job.h,samples:job.samples,
        done:job.samples>=job.limit},[img.data.buffer]);
    }
  };
  function schedule(){if(timer===null&&!paused&&job&&job.samples<job.limit)timer=setTimeout(tick,0);}
  function paint(){
    const start=performance.now();
    drawBuddhabrotBuffer(ctx,job.r,job.g,job.b,job.w,job.h,job.maxR||1,job.maxG||1,job.maxB||1,job.bounds,job.settings,job.bounds);
    job.drawMs=performance.now()-start;job.lastDraw=performance.now();
  }
  // Helper: hand the trajectories gathered since the last hand-over to the page,
  // which passes them on to the worker that owns the picture.
  function flush(){
    const {r,g,b,samples}=job,n=job.w*job.h;
    waiting=true;job.lastDraw=performance.now();job.flushMs=Math.min(1500,job.flushMs*1.5);
    job.r=new Float32Array(n);job.g=new Float32Array(n);job.b=new Float32Array(n);job.samples=0;
    self.postMessage({type:'delta',r:r.buffer,g:g.buffer,b:b.buffer,samples},[r.buffer,g.buffer,b.buffer]);
  }
  // Sample budget reached: one last picture, then nothing more is traced.
  function finish(){if(job.final)return;job.final=true;paint();}
  function tick(){
    timer=null;if(paused||!job)return;
    const start=performance.now();
    do{
      const take=Math.min(2048,job.limit-job.samples);
      if(take<=0)break;
      const m=accumulateBuddhabrot(job.r,job.g,job.b,job.w,job.h,job.bounds,take,512,100,20,job.sampler);
      job.maxR=Math.max(job.maxR,m.r);job.maxG=Math.max(job.maxG,m.g);job.maxB=Math.max(job.maxB,m.b);job.samples+=take;
    }while(performance.now()-start<24&&job.samples<job.limit);
    const now=performance.now();
    if(job.helper){if(!waiting&&now-job.lastDraw>=job.flushMs)flush();}
    else if(job.samples>=job.limit)finish();
    else if(!waiting&&now>=job.firstAt&&now-job.lastDraw>=Math.max(180,job.drawMs*3))paint();
    schedule();
  }
  self.onmessage=({data:d})=>{
    if(d.type==='init'){
      if(timer!==null)clearTimeout(timer);timer=null;waiting=false;paused=!!d.paused;
      job={...d,r:new Float32Array(d.w*d.h),g:new Float32Array(d.w*d.h),b:new Float32Array(d.w*d.h),
        maxR:0,maxG:0,maxB:0,samples:0,sampler:createBuddhaSampler(d.bounds),limit:d.limit||Infinity,lastDraw:performance.now()-120,drawMs:0};
      job.firstAt=performance.now()+(d.firstDelay||0);job.flushMs=d.flushMs||300;
      schedule();
    }else if(d.type==='merge'&&job){
      const r=new Float32Array(d.r),g=new Float32Array(d.g),b=new Float32Array(d.b),R=job.r,G=job.g,B=job.b;
      if(r.length!==R.length||job.final)return;
      let mr=job.maxR,mg=job.maxG,mb=job.maxB;
      for(let i=0;i<r.length;i++){
        let v=(R[i]+=r[i]);if(v>mr)mr=v;
        v=(G[i]+=g[i]);if(v>mg)mg=v;
        v=(B[i]+=b[i]);if(v>mb)mb=v;
      }
      job.maxR=mr;job.maxG=mg;job.maxB=mb;job.samples+=d.samples;
      if(job.samples>=job.limit)finish();
    }else if(d.type==='settings'&&job){job.settings=d.settings;job.lastDraw=0;schedule();}
    else if(d.type==='ack'){waiting=false;}
    else if(d.type==='pause'){paused=d.value;if(paused&&timer!==null){clearTimeout(timer);timer=null;}else schedule();}
  };
}
let buddhaWorkerSource=null;
function createBuddhaWorker(){
  if(typeof Worker==='undefined')return null;
  if(!buddhaWorkerSource)buddhaWorkerSource=[
    'const _orbitX=new Float64Array(2048),_orbitY=new Float64Array(2048);',
    mandelbrotInterior.toString(),createBuddhaSampler.toString(),accumulateBuddhabrot.toString(),builtinPalColor.toString(),
    drawBuddhabrotBuffer.toString(),'('+buddhaWorkerMain.toString()+')();'
  ].join('\n');
  const url=URL.createObjectURL(new Blob([buddhaWorkerSource],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}
function stopBuddhaJob(job){
  if(!job)return;
  if(job.worker){job.worker.terminate();job.worker=null;}
  if(job.helpers){job.helpers.forEach(h=>h.terminate());job.helpers=null;}
  if(job.timer!=null){clearTimeout(job.timer);job.timer=null;}
  job.running=false;
}
function paintBuddhaPixels(ctx,d){
  ctx.putImageData(new ImageData(new Uint8ClampedArray(d.pixels),d.w,d.h),0,0);
}
// Last finished-looking picture and the window it shows: stretched into the new
// window while a moved or zoomed view is being recomputed.
const BuddhaPreview={canvas:null,bounds:null,styleKey:''};
// Extra workers that only trace trajectories; bounded by cores and by memory
// (each one holds its own three-channel histogram).
function buddhaHelperCount(w,h){
  if(activePerfProfile==='safe'||activePerfProfile==='ultralight')return 1;
  const cores=navigator.hardwareConcurrency||4,mem=navigator.deviceMemory||8;
  const byMem=Math.floor((mem<=4?120e6:300e6)/(w*h*24));
  return Math.max(0,Math.min(cores-2,6,byMem));
}
// The live Buddhabrot stops here. Measured on the whole set: the grain falls
// from 5.4 (20 per pixel) to 2.8 (80), 1.9 (150) and 1.6 (240), so past about
// 200 per pixel extra time buys little; float32 counts also start to saturate.
function buddhaSampleCap(w,h){return Math.round(Math.min(6e8,Math.max(5e7,w*h*200)));}
function startBuddhaView(w,h,bounds){
  const settings=buddhaColorSettings(),key=buddhaViewKey(w,h,bounds);
  let cur=cpuRender.buddha;
  if(cur.key===key&&cur.running){
    const styleKey=JSON.stringify(settings);
    if(cur.styleKey!==styleKey){cur.settings=settings;cur.styleKey=styleKey;cur.lastDraw=0;
      if(cur.worker)cur.worker.postMessage({type:'settings',settings});}
    return;
  }
  const pv=BuddhaPreview;
  if(cur.painted&&cur.bounds&&cur.w===cpuCanvas.width&&cur.h===cpuCanvas.height){
    if(!pv.canvas)pv.canvas=document.createElement('canvas');
    pv.canvas.width=cur.w;pv.canvas.height=cur.h;pv.canvas.getContext('2d').drawImage(cpuCanvas,0,0);
    pv.bounds=cur.bounds;pv.styleKey=cur.styleKey;
  }
  cancelCpuRender(true);
  cur=cpuRender.buddha={key,w,h,bounds,settings,styleKey:JSON.stringify(settings),running:true,samples:0,
    maxR:0,maxG:0,maxB:0,lastDraw:0,drawMs:0,worker:null,helpers:null,timer:null,painted:false};
  clearCpuCanvas();updateBuddhaProgress(0,w,h);
  let hasPreview=false;
  const cap=buddhaSampleCap(w,h);
  if(pv.canvas&&pv.styleKey===cur.styleKey){
    const o=pv.bounds,kx=w/(bounds.maxX-bounds.minX),ky=h/(bounds.maxY-bounds.minY);
    const dw=(o.maxX-o.minX)*kx,dh=(o.maxY-o.minY)*ky;
    if(dw>8&&dh>8&&dw<w*64){
      cpuCtx.save();cpuCtx.fillStyle='#000';cpuCtx.fillRect(0,0,w,h);cpuCtx.imageSmoothingEnabled=true;
      cpuCtx.drawImage(pv.canvas,(o.minX-bounds.minX)*kx,(bounds.maxY-o.maxY)*ky,dw,dh);cpuCtx.restore();
      hasPreview=true;
    }
  }
  const gen=cpuRender.gen;
  const current=()=>gen===cpuRender.gen&&cpuRender.buddha===cur&&state.ftype===FRACTAL_BUDDHABROT;
  const fallback=()=>{
    if(!current())return;
    if(cur.worker){cur.worker.terminate();cur.worker=null;}
    cur.bufR=new Float32Array(w*h);cur.bufG=new Float32Array(w*h);cur.bufB=new Float32Array(w*h);
    cur.samples=cur.maxR=cur.maxG=cur.maxB=0;
    const sampler=createBuddhaSampler(bounds);
    const step=()=>{
      cur.timer=null;if(!current())return;
      if(!document.hidden){
        const start=performance.now();
        do{
          const m=accumulateBuddhabrot(cur.bufR,cur.bufG,cur.bufB,w,h,bounds,1024,512,100,20,sampler);
          cur.maxR=Math.max(cur.maxR,m.r);cur.maxG=Math.max(cur.maxG,m.g);cur.maxB=Math.max(cur.maxB,m.b);cur.samples+=1024;
        }while(performance.now()-start<8);
        if(!cur.lastDraw||performance.now()-cur.lastDraw>Math.max(250,cur.drawMs*4)){
          const t0=performance.now();
          drawBuddhabrotBuffer(cpuCtx,cur.bufR,cur.bufG,cur.bufB,w,h,cur.maxR||1,cur.maxG||1,cur.maxB||1,bounds,cur.settings,bounds);
          cur.drawMs=performance.now()-t0;cur.lastDraw=performance.now();
          updateBuddhaProgress(cur.samples,w,h,cap);
        }
        if(cur.samples>=cap){
          drawBuddhabrotBuffer(cpuCtx,cur.bufR,cur.bufG,cur.bufB,w,h,cur.maxR||1,cur.maxG||1,cur.maxB||1,bounds,cur.settings,bounds);
          updateBuddhaProgress(cur.samples,w,h,cap,true);cur.timer=null;return;
        }
      }
      cur.timer=setTimeout(step,document.hidden?250:16);
    };
    step();
  };
  // Debounce wheel/drag events before allocating a new full-size histogram.
  cur.timer=setTimeout(()=>{
    cur.timer=null;if(!current())return;
    try{
      cur.worker=createBuddhaWorker();
      if(!cur.worker){fallback();return;}
      cur.worker.onmessage=({data:d})=>{
        if(!current()||d.type!=='frame')return;
        // Reject a stale view even when a UI update is still queued.
        if(key!==buddhaViewKey(canvas.width,canvas.height,buddhaViewBounds(canvas.width,canvas.height)))return;
        cur.samples=d.samples;
        if(!document.hidden&&!uiOverlayOpen()){
          paintBuddhaPixels(cpuCtx,d);cur.painted=true;updateBuddhaProgress(d.samples,w,h,cap,d.done);
        }
        // Budget reached: the helpers stop; the main worker keeps the histogram
        // so a palette change can still be repainted without recomputing.
        if(d.done&&cur.helpers){cur.helpers.forEach(h=>h.terminate());cur.helpers=null;}
        cur.worker.postMessage({type:'ack'});
      };
      cur.worker.onerror=e=>{if(e.preventDefault)e.preventDefault();fallback();};
      cur.worker.postMessage({type:'init',w,h,bounds,settings:cur.settings,paused:document.hidden,firstDelay:hasPreview?450:0,limit:cap});
      cur.helpers=[];
      for(let i=buddhaHelperCount(w,h);i>0;i--){
        const helper=createBuddhaWorker();
        helper.onmessage=({data:d})=>{
          if(!current()||d.type!=='delta'||!cur.worker)return;
          cur.worker.postMessage({type:'merge',r:d.r,g:d.g,b:d.b,samples:d.samples},[d.r,d.g,d.b]);
          helper.postMessage({type:'ack'});
        };
        helper.onerror=e=>{if(e.preventDefault)e.preventDefault();helper.terminate();};
        helper.postMessage({type:'init',w,h,bounds,helper:true,paused:document.hidden});
        cur.helpers.push(helper);
      }
    }catch(e){fallback();}
  },runtime.interacting?100:0);
}
document.addEventListener('visibilitychange',()=>{
  const job=cpuRender.buddha;
  if(job.worker)job.worker.postMessage({type:'pause',value:document.hidden});
  if(job.helpers)job.helpers.forEach(h=>h.postMessage({type:'pause',value:document.hidden}));
});

function renderBuddhaWorkerImage(ctx,w,h,bounds,settings,limit,onProgress=null){
  return new Promise((resolve,reject)=>{
    let worker;
    const fail=e=>{if(worker)worker.terminate();reject(e);};
    try{
      worker=createBuddhaWorker();
      if(!worker){reject(new Error('Worker unavailable'));return;}
      worker.onerror=e=>{if(e.preventDefault)e.preventDefault();fail(e);};
      worker.onmessageerror=fail;
      worker.onmessage=({data:d})=>{
        if(d.type!=='frame')return;
        if(onProgress)onProgress(d.samples/limit);
        try{
          if(d.done){paintBuddhaPixels(ctx,d);worker.terminate();resolve();}
          else worker.postMessage({type:'ack'});
        }catch(e){fail(e);}
      };
      worker.postMessage({type:'init',w,h,bounds,settings,limit});
    }catch(e){fail(e);}
  });
}
async function renderBuddhabrotToCtx(ctx,w,h,samples=80000,exporting=false,view={...state},onProgress=null){
  // For export, always recompute with the requested dimensions
  // For live rendering, reuse the existing buffer if size is unchanged
  const cur=cpuRender.buddha;
  const bounds=buddhaViewBounds(w,h,view);
  const totalSamples=exporting?Math.max(samples,Math.floor(w*h/4)):samples;
  if(exporting&&typeof Worker!=='undefined'){
    try{await renderBuddhaWorkerImage(ctx,w,h,bounds,buddhaColorSettings(view),totalSamples,onProgress);return;}
    catch(e){/* Unsupported Blob workers: retain the offline CPU fallback. */}
  }
  const canReuse=!exporting&&cur.bufR&&cur.key===buddhaViewKey(w,h,bounds);
  const bufR=canReuse?cur.bufR:new Float32Array(w*h);
  const bufG=canReuse?cur.bufG:new Float32Array(w*h);
  const bufB=canReuse?cur.bufB:new Float32Array(w*h);
  let maxR=canReuse?cur.maxR:0,maxG=canReuse?cur.maxG:0,maxB=canReuse?cur.maxB:0;
  let done=0;
  const chunk=exporting?3000:1500;
  const sampler=createBuddhaSampler(bounds);
  while(done<totalSamples){
    const take=Math.min(chunk,totalSamples-done);
    const m=accumulateBuddhabrot(bufR,bufG,bufB,w,h,bounds,take,512,100,20,sampler);
    maxR=Math.max(maxR,m.r);maxG=Math.max(maxG,m.g);maxB=Math.max(maxB,m.b);
    done+=take;
    if(onProgress)onProgress(done/totalSamples);
    if(!exporting||done>=totalSamples){
      const vb2=buddhaViewBounds(w,h,view);
      drawBuddhabrotBuffer(ctx,bufR,bufG,bufB,w,h,maxR||1,maxG||1,maxB||1,vb2,view,bounds);
    }
    if(!exporting) await new Promise(r=>requestAnimationFrame(r));
    else if(done<totalSamples) await new Promise(r=>setTimeout(r,0));
  }
}

// ── Barnsley Fern ────────────────────────────────────
async function renderFougereToCtx(ctx, W, H, bounds,cancelled=()=>false,progressive=false,onProgress=null){
    const minX = bounds ? bounds.minX : -2.7;
    const maxX = bounds ? bounds.maxX :  2.7;
    const minY = bounds ? bounds.minY : -0.5;
    const maxY = bounds ? bounds.maxY :  10.5;

    const baseArea = 5.4 * 11.0;
    const viewArea = Math.max(1e-9, (maxX - minX) * (maxY - minY));
    const zoomFactor = Math.max(1, Math.sqrt(baseArea / viewArea));
    const NPTS = Math.min(8000000, Math.floor(W * H * 4 * zoomFactor));

    const img = ctx.createImageData(W, H);
    const data = img.data;
    for(let i=0;i<data.length;i+=4){
      data[i]=0;
      data[i+1]=0;
      data[i+2]=0;
      data[i+3]=255;
    }

    const buf = new Float32Array(W * H);
    let maxVal = 0;
    let fx = 0, fy = 0;
    let seed = 0x12345678;
    function rnd(){
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    // Keep the original point budget and deterministic random sequence.
    // Yield by elapsed time: fixed tiny chunks incur thousands of timer clamps.
    let sliceStart=performance.now(),lastPaint=sliceStart;
    const paint=()=>{
      const cap=Math.min(maxVal,65535),colors=new Uint8ClampedArray((cap+1)*3);
      const logMax=Math.log(1+maxVal)||1;
      for(let v=1;v<=cap;v++){
        const glow=Math.pow(Math.log(1+v)/logMax,0.55),k=v*3;
        colors[k]=Math.round(18+glow*42);colors[k+1]=Math.round(70+glow*185);colors[k+2]=Math.round(32+glow*86);
      }
      for(let i=0;i<buf.length;i++){
        const v=buf[i];if(!v)continue;
        const k=i*4;
        if(v<=cap){const c=v*3;data[k]=colors[c];data[k+1]=colors[c+1];data[k+2]=colors[c+2];}
        else{const glow=Math.pow(Math.log(1+v)/logMax,0.55);data[k]=Math.round(18+glow*42);data[k+1]=Math.round(70+glow*185);data[k+2]=Math.round(32+glow*86);}
      }
      ctx.putImageData(img,0,0);
    };
    for(let i = 0; i < NPTS; i++){
      if((i&4095)===0&&(i===0||performance.now()-sliceStart>=12)){
        if(cancelled())return false;
        if(onProgress)onProgress(i/NPTS);
        if(progressive&&i>0&&performance.now()-lastPaint>=180){paint();lastPaint=performance.now();}
        await new Promise(r=>setTimeout(r,0));
        if(cancelled())return false;
        sliceStart=performance.now();
      }
      const r = rnd();
      let nx, ny;
      if(r < 0.01){
        nx = 0;
        ny = 0.16 * fy;
      } else if(r < 0.86){
        nx =  0.85*fx + 0.04*fy;
        ny = -0.04*fx + 0.85*fy + 1.6;
      } else if(r < 0.93){
        nx =  0.20*fx - 0.26*fy;
        ny =  0.23*fx + 0.22*fy + 1.6;
      } else {
        nx = -0.15*fx + 0.28*fy;
        ny =  0.26*fx + 0.24*fy + 0.44;
      }
      fx = nx;
      fy = ny;
      if(i < 30) continue;

      const px = Math.round((fx - minX) / (maxX - minX) * (W-1));
      const py = Math.round((1 - (fy - minY) / (maxY - minY)) * (H-1));
      if(px >= 0 && px < W && py >= 0 && py < H){
        const bi = py * W + px;
        const v = ++buf[bi];
        if(v > maxVal) maxVal = v;
      }
    }

    if(cancelled())return false;
    paint();
    return true;
}

// ── Attracteur de Lorenz ──────────────────────────────────
// Clifford, De Jong and Hopalong: one orbit of a 2D map, drawn by counting its
// visits per pixel (log tone curve, palette on density — on time for Hopalong,
// whose orbit hops outward ring after ring). draft: fewer points, while moving.
// live: repaint as the picture fills in.
async function renderAttractorToCtx(ctx,W,H,view,cancelled=()=>false,onProgress=null,{draft=false,live=false}={}){
  const ft=view.ftype,hop=ft===FRACTAL_HOPALONG,b=viewBounds2D(W,H,view),n=W*H;
  // Map parameters a, b, c, d (view.attr); the defaults are the classic settings.
  const P=Array.isArray(view.attr)&&view.attr.length===4?view.attr:
    ft===FRACTAL_CLIFFORD?[-1.4,1.6,1.0,0.7]:ft===FRACTAL_DEJONG?[-2.0,-2.0,-1.2,2.0]:[0.4,1.0,0.0,0];
  const dens=new Float32Array(n),age=hop?new Float32Array(n):null;
  const kx=W/(b.maxX-b.minX),ky=H/(b.maxY-b.minY),minX=b.minX,maxY=b.maxY;
  const total=hop?4e6:Math.round(Math.min(draft?2e6:4e7,n*(draft?2:24)));
  const pal=view.palette,lut=new Float32Array(256*3);
  for(let i=0;i<256;i++){const l=i/255,c=pal===4?[l,l,l]:builtinPalColor(pal,Math.min(0.99,l),view);lut[i*3]=c[0];lut[i*3+1]=c[1];lut[i*3+2]=c[2];}
  const img=ctx.createImageData(W,H),data=img.data;
  const paint=()=>{
    let max=0;for(let i=0;i<n;i++)if(dens[i]>max)max=dens[i];
    const norm=1/Math.log(1+(max||1));
    for(let i=0,o=0;i<n;i++,o+=4){
      const v=dens[i];
      if(!v){data[o]=data[o+1]=data[o+2]=0;data[o+3]=255;continue;}
      const t=Math.pow(Math.log(1+v)*norm,hop?0.45:0.9),k=255*Math.min(1,t*(hop?3:2.5));
      const pi=Math.min(255,((hop?age[i]/v:0.04+0.94*t)*255)|0)*3;
      data[o]=lut[pi]*k;data[o+1]=lut[pi+1]*k;data[o+2]=lut[pi+2]*k;data[o+3]=255;
    }
    ctx.putImageData(img,0,0);
  };
  let x=0.1,y=0.1,done=0,lastPaint=performance.now();
  while(done<total){
    const end=Math.min(total,done+250000);
    if(ft===FRACTAL_CLIFFORD){
      const [A,B,C,D]=P;
      for(let i=done;i<end;i++){
        const nx=Math.sin(A*y)+C*Math.cos(A*x);y=Math.sin(B*x)+D*Math.cos(B*y);x=nx;
        const px=((x-minX)*kx)|0,py=((maxY-y)*ky)|0;
        if(px>=0&&px<W&&py>=0&&py<H)dens[py*W+px]++;
      }
    }else if(ft===FRACTAL_DEJONG){
      const [A,B,C,D]=P;
      for(let i=done;i<end;i++){
        const nx=Math.sin(A*y)-Math.cos(B*x);y=Math.sin(C*x)-Math.cos(D*y);x=nx;
        const px=((x-minX)*kx)|0,py=((maxY-y)*ky)|0;
        if(px>=0&&px<W&&py>=0&&py<H)dens[py*W+px]++;
      }
    }else{
      if(done===0)x=y=0;
      // Barry Martin: x' = y − sign(x)·√|b·x − c|, y' = a − x
      const [A,B,C]=P;
      for(let i=done;i<end;i++){
        const nx=y-(x<0?-1:1)*Math.sqrt(Math.abs(B*x-C));y=A-x;x=nx;
        const px=((x-minX)*kx)|0,py=((maxY-y)*ky)|0;
        if(px>=0&&px<W&&py>=0&&py<H){const j=py*W+px;dens[j]++;age[j]+=i/total;}
      }
    }
    done=end;
    if(cancelled())return false;
    if(onProgress)onProgress(done/total);
    if(done<total){
      if(live&&performance.now()-lastPaint>300){paint();lastPaint=performance.now();}
      await new Promise(r=>setTimeout(r,0));
      if(cancelled())return false;
    }
  }
  paint();
  return true;
}
// The attractor renderer above, run off the UI thread. A new view simply
// terminates the worker of the previous one.
function attractorWorkerMain(){
  self.onmessage=({data:d})=>{
    const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData:img=>{const px=img.data.slice().buffer;self.postMessage({type:'frame',pixels:px},[px]);}};
    renderAttractorToCtx(ctx,d.W,d.H,d.view,()=>false,v=>self.postMessage({type:'progress',value:v}),{draft:d.draft,live:true})
      .then(()=>self.postMessage({type:'done'}));
  };
}
let attractorWorkerSource=null;
function createAttractorWorker(){
  if(typeof Worker==='undefined')return null;
  if(!attractorWorkerSource)attractorWorkerSource=[
    'const FRACTAL_CLIFFORD='+FRACTAL_CLIFFORD+',FRACTAL_DEJONG='+FRACTAL_DEJONG+',FRACTAL_HOPALONG='+FRACTAL_HOPALONG+';',
    viewBounds2D.toString(),builtinPalColor.toString(),renderAttractorToCtx.toString(),'('+attractorWorkerMain.toString()+')();'
  ].join('\n');
  const url=URL.createObjectURL(new Blob([attractorWorkerSource],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}
// Progress of an attractor render, shown in the bar the Buddhabrot uses.
function showAttractorProgress(name,f){
  const wrap=$('buddhaProgress'),fill=$('buddhaFill'),count=$('buddhaCount');
  if(!wrap||!fill||!count)return;
  const pct=Math.round(Math.max(0,Math.min(1,f))*100);
  wrap.querySelector('.bp-label').textContent=name;
  fill.style.width=pct+'%';fill.style.background='linear-gradient(90deg,var(--accent),var(--accent2))';
  count.textContent=pct+' %';
  wrap.classList.add('visible');
}
async function renderLorenzToCtx(ctx, W, H, scale, cx, cy,cancelled=()=>false,onProgress=null){
    const img = ctx.createImageData(W, H);
    const data = img.data;
    // Fond noir
    for(let i=0;i<data.length;i+=4){data[i]=0;data[i+1]=0;data[i+2]=0;data[i+3]=255;}

    // Lorenz parameters
    const sigma=10, rho=28, beta=8/3;
    const dt=0.002;
    const STEPS=800000;

    // Buffer d'accumulation
    const buf = new Uint32Array(W * H);
    let maxVal = 0;

    // Slightly perturbed initial conditions for 3 trajectories
    const inits = [[0.1,0,0],[0.1,0.01,0],[0.1,-0.01,0]];

    for(const [n,[x0,y0,z0]] of inits.entries()){
      let x=x0, y=y0, z=z0;
      for(let i=0;i<STEPS;i++){
      if(i%4096===0){if(cancelled())return false;if(onProgress)onProgress((n*STEPS+i)/(inits.length*STEPS));await new Promise(r=>setTimeout(r,0));if(cancelled())return false;}
        // RK4
        const dx1=sigma*(y-x),         dy1=x*(rho-z)-y,   dz1=x*y-beta*z;
        const x2=x+dx1*dt/2, y2=y+dy1*dt/2, z2=z+dz1*dt/2;
        const dx2=sigma*(y2-x2),       dy2=x2*(rho-z2)-y2, dz2=x2*y2-beta*z2;
        const x3=x+dx2*dt/2, y3=y+dy2*dt/2, z3=z+dz2*dt/2;
        const dx3=sigma*(y3-x3),       dy3=x3*(rho-z3)-y3, dz3=x3*y3-beta*z3;
        const x4=x+dx3*dt,   y4=y+dy3*dt,   z4=z+dz3*dt;
        const dx4=sigma*(y4-x4),       dy4=x4*(rho-z4)-y4, dz4=x4*y4-beta*z4;
        x += dt*(dx1+2*dx2+2*dx3+dx4)/6;
        y += dt*(dy1+2*dy2+2*dy3+dy4)/6;
        z += dt*(dz1+2*dz2+2*dz3+dz4)/6;

        if(i<200) continue; // ignorer le transitoire

        // Projection (x,z) centered on the attractor's true center (x≈0, z≈24)
        const px = Math.round((x - cx) / scale * W + W/2);
        const pz = Math.round(-(z - 24 - cy) / scale * W + H/2);
        if(px>=0&&px<W&&pz>=0&&pz<H){
          buf[pz*W+px]++;
          if(buf[pz*W+px]>maxVal) maxVal=buf[pz*W+px];
        }
      }
    }

    // Rendering: warm blue->cyan->white gradient by density
    if(maxVal>0){
      const logMax=Math.log(1+maxVal);
      for(let i=0;i<W*H;i++){
        if(buf[i]>0){
          const t=Math.log(1+buf[i])/logMax;
          const i4=i*4;
          data[i4]  =Math.round(t*180);           // R
          data[i4+1]=Math.round(t*220);           // G
          data[i4+2]=Math.round(80+t*175);        // B
          data[i4+3]=255;
        }
      }
    }
    if(cancelled())return false;
    ctx.putImageData(img,0,0);
    return true;
}
function viewBounds2D(w,h,view=state){
  const halfW=+view.scale/2,halfH=halfW*h/w;
  return {minX:+view.cx-halfW,maxX:+view.cx+halfW,minY:+view.cy-halfH,maxY:+view.cy+halfH};
}
function renderCpuFractal(W,H,iters,frameStart){
  if(!cpuCtx)return;

  // A modal, the gallery or the splash must always take precedence over CPU rendering.
  // Asynchronous CPU fractals may finish after an overlay opens;
  // therefore invalidate the job and hide cpuCanvas immediately.
  if(uiOverlayOpen()){
    cancelCpuRender(false);
    setCanvasMode(false);
    perfState.ms=performance.now()-frameStart;
    handleFrameWatchdog();
    
    return;
  }

  if(state.ftype===FRACTAL_FOUGERE){
    const key=['fougere',W,H,state.cx.toString(),state.cy.toString(),state.scale].join('|');
    const job=cpuRender.fougere||(cpuRender.fougere={key:'',done:false,running:false});
    if(job.key===key && (job.running||job.done)){
      perfState.ms=performance.now()-frameStart;
      handleFrameWatchdog();return;
    }
    cancelCpuRender(false);
    cpuRender.fougere={key,done:false,running:true};
    clearCpuCanvas();
    const gen=cpuRender.gen;
    // Compute bounds from state (cx/cy/scale)
    const aspect=W/H;
    const halfW=+state.scale*0.5;
    const halfH=+state.scale/aspect*0.5;
    const cx=+state.cx, cy=+state.cy;
    const bounds={minX:cx-halfW,maxX:cx+halfW,minY:cy-halfH,maxY:cy+halfH};
    renderFougereToCtx(cpuCtx,W,H,bounds,()=>gen!==cpuRender.gen,true).then(()=>{
      if(gen!==cpuRender.gen)return;
      if(uiOverlayOpen() || state.ftype!==FRACTAL_FOUGERE){
        cpuRender.fougere.running=false;
        setCanvasMode(false);
        return;
      }
      cpuRender.fougere.done=true;
      cpuRender.fougere.running=false;
      scheduleResizeCanvas();
      requestRender();
    });
    perfState.ms=performance.now()-frameStart;
    handleFrameWatchdog();return;
  }
  if(isAttractorFractal()){
    const ft=state.ftype,draft=!!runtime.interacting;
    const key=['attractor',ft,W,H,state.cx.toString(),state.cy.toString(),state.scale,draft,attractorParams(ft).join(','),JSON.stringify(buddhaColorSettings())].join('|');
    const job=cpuRender.attractor;
    if(job.key===key&&(job.running||job.done)){
      perfState.ms=performance.now()-frameStart;
      handleFrameWatchdog();return;
    }
    cancelCpuRender(false);
    cpuRender.attractor={key,done:false,running:true};
    const gen=cpuRender.gen;
    const cur=cpuRender.attractor,name=fractMeta(ft).name;
    const finish=ok=>{
      if(!ok||gen!==cpuRender.gen)return;
      if(cur.worker){cur.worker.terminate();cur.worker=null;}
      cur.running=false;hideBuddhaProgress();
      if(uiOverlayOpen()||state.ftype!==ft){setCanvasMode(false);return;}
      cur.done=true;
      // a draft drawn while moving is followed by the full picture
      if(draft){scheduleResizeCanvas();requestRender();}
    };
    const progress=f=>{if(gen===cpuRender.gen&&!draft)showAttractorProgress(name,f);};
    const view={...buddhaColorSettings(),ftype:ft,cx:+state.cx,cy:+state.cy,scale:+state.scale,attr:attractorParams(ft)};
    // Fallback when workers are unavailable: same renderer, in slices on this thread.
    const onMain=()=>renderAttractorToCtx(cpuCtx,W,H,view,()=>gen!==cpuRender.gen,progress,{draft,live:true}).then(finish);
    try{
      const worker=cur.worker=createAttractorWorker();
      if(!worker)onMain();
      else{
        worker.onmessage=({data:d})=>{
          if(gen!==cpuRender.gen)return;
          if(d.type==='progress')progress(d.value);
          else if(d.type==='frame'){if(cpuCanvas.width===W&&cpuCanvas.height===H)cpuCtx.putImageData(new ImageData(new Uint8ClampedArray(d.pixels),W,H),0,0);}
          else if(d.type==='done')finish(true);
        };
        worker.onerror=e=>{if(e.preventDefault)e.preventDefault();worker.terminate();cur.worker=null;if(gen===cpuRender.gen)onMain();};
        worker.postMessage({W,H,view,draft});
      }
    }catch(e){cur.worker=null;onMain();}
    perfState.ms=performance.now()-frameStart;
    handleFrameWatchdog();return;
  }
  if(state.ftype===FRACTAL_LORENZ){
    const key=['lorenz',W,H,state.cx.toString(),state.cy.toString(),state.scale].join('|');
    const job=cpuRender.lorenz;
    if(job.key===key&&(job.running||job.done)){
      perfState.ms=performance.now()-frameStart;
      handleFrameWatchdog();return;
    }
    cancelCpuRender(false);
    cpuRender.lorenz={key,done:false,running:true};
    clearCpuCanvas();
    const gen=cpuRender.gen;
    renderLorenzToCtx(cpuCtx,W,H,+state.scale,+state.cx,+state.cy,()=>gen!==cpuRender.gen).then(()=>{
      if(gen!==cpuRender.gen)return;
      if(uiOverlayOpen()||state.ftype!==FRACTAL_LORENZ){
        cpuRender.lorenz.running=false;
        setCanvasMode(false);
        return;
      }
      cpuRender.lorenz.done=true;
      cpuRender.lorenz.running=false;
      scheduleResizeCanvas();
      requestRender();
    });
    perfState.ms=performance.now()-frameStart;
    handleFrameWatchdog();return;
  }
  if(state.ftype===FRACTAL_LYAPUNOV){
    const key=['lya',W,H,state.cx.toString(),state.cy.toString(),state.scale,currentIter({exporting:true})].join('|');
    const job=cpuRender.lyapunov;
    if(job.key===key && (job.running||job.done)){
      perfState.ms=performance.now()-frameStart;
  handleFrameWatchdog();return;
    }
    cancelCpuRender(false);
    cpuRender.lyapunov={key,done:false,running:true};
    clearCpuCanvas();
    const gen=cpuRender.gen;
    renderLyapunovToCtx(cpuCtx,W,H,false,{...state},currentIter({exporting:true}),()=>gen!==cpuRender.gen).then(()=>{
      if(gen!==cpuRender.gen||state.ftype!==FRACTAL_LYAPUNOV)return;
      cpuRender.lyapunov.running=false;cpuRender.lyapunov.done=true;
      perfState.ms=performance.now()-frameStart;handleFrameWatchdog();
    });
    return;
  }
if(state.ftype===FRACTAL_BUDDHABROT){
    startBuddhaView(W,H,buddhaViewBounds(W,H));
    return;
  }
}
function renderStandard(W,H,iters,opts){
  if(!gl||glLost||(gl&&gl.isContextLost&&gl.isContextLost())){renderLegacyStandard(W,H,iters);return;}
  try{drawFractal('std',W,H,iters,opts);}
  catch(e){console.warn('renderStandard error:',e);if(gl&&gl.isContextLost())glLost=true;}
}


function render(){
  if(gl&&!glLost)GpuTimer.poll();
  bandJob.gen++;bandJob.active=null; // any new render cancels a band job in progress
  syncCpuMode();
  state.scale=clampScale(state.scale,{warn:false});
  const budgetChanged=applyAdaptiveSafetyBudget();
  if(budgetChanged) updateUI();
  const frameStart=performance.now();
  const W=canvas.width,H=canvas.height;if(!W||!H)return;
  const iters=currentIter(),finalIter=currentIter({exporting:true});
  const engineLbl=currentEngineLabel();
  $('metric-iter').textContent=finalIter;
  $('hudZoom').textContent=zoomLabel();
  perfState.lastEngine=engineLbl;
  if(runtimeProfile.name==='legacy'&&!isCpuFractal()){
    renderLegacyStandard(W,H,iters);
    perfState.ms=performance.now()-frameStart;
    handleFrameWatchdog();
    return;
  }
  if(isFractal3D()){
    // The 3D engine has its own RAF loop: render() in v57 does nothing
    return;
  }
  if(isCpuFractal()){
    renderCpuFractal(W,H,iters,frameStart);
    return;
  }
  if(glLost||!gl||(gl&&gl.isContextLost&&gl.isContextLost())){renderLegacyStandard(W,H,iters);perfState.ms=performance.now()-frameStart;handleFrameWatchdog();return;}
  if(usePerturb()){
    if(perturb.canRender()){
      perturb.render();
    } else {
      const zoom=currentZoom();
      const safeStdZoom=(state.ftype===10)?MULTIBROT_DEEP_PERTURB_ZOOM*2:PERTURB_ZOOM*2;
      if(zoom<safeStdZoom){
        // Moderate zoom: standard rendering remains clean and responsive.
        renderStandard(W,H,iters);
      } else {
        // Deep zoom: keep the last displayed image (moved to the current view)
        // instead of a rough, pixelated or uniformly colored float32 fallback.
        reprojPresentOnly();
        if(!runtime.interacting)perturb.showOverlay();
      }
    }
    // New orbit when needed, including during interaction (computed in the
    // background while the current orbit keeps rendering).
    perturb.maybeRebuild();
    perfState.ms=performance.now()-frameStart;
    handleFrameWatchdog();
    return;
  } else {
    renderStandard(W,H,iters);
  }
  perfState.ms=performance.now()-frameStart;
  handleFrameWatchdog();
  setStatus('Ready','ok');
}

function requestRender(){
  Scheduler.requestRender();
}

// Resize canvas to match DPR and container
function resizeCanvas(){
  const fullDpr=Math.min(window.devicePixelRatio||1,runtimeProfile.dprCap||2);
  const dpr=fullDpr; // interaction frames are rendered at runtime.renderScale into mainRT
  const r=wrap.getBoundingClientRect();
  const cssW=Math.max(0,Math.round(r.width));
  const cssH=Math.max(0,Math.round(r.height));
  if(cssW<2||cssH<2) return;
  const W=Math.max(1,Math.round(cssW*dpr)),H=Math.max(1,Math.round(cssH*dpr));
  if(canvas.width===W&&canvas.height===H){
    const sc=$('selCanvas');
    if(sc&&(sc.width!==cssW||sc.height!==cssH)){sc.width=cssW;sc.height=cssH;}
    return;
  }
  canvas.width=W;canvas.height=H;
  if(transitionCanvas){transitionCanvas.width=W;transitionCanvas.height=H;transitionCanvas.style.display='none';}
  cpuCanvas.width=W;cpuCanvas.height=H;
  clearCpuCanvas();
  const sc=$('selCanvas');
  if(sc){sc.width=cssW;sc.height=cssH;}
  requestRender();
}

// Undo, reset view, rect zoom
// Redo: undone views wait here. Any new history entry (a new action by the
// user) starts a new branch, so pushing onto historyStack empties it.
const redoStack=[];
historyStack.push=function(...items){redoStack.length=0;return Array.prototype.push.apply(this,items);};
function updateHistoryButtons(){
  const u=$('undoBtn'),r=$('redoBtn');
  if(u)u.classList.toggle('is-empty',!historyStack.length);
  if(r){r.disabled=!redoStack.length;r.classList.toggle('is-empty',!redoStack.length);}
}
function undo(){const prev=historyStack.pop();if(!prev)return;redoStack.push(snapshot());applyState(prev,{renderNow:true});toast(t('ui.history'),t('ui.historyRestored'));updateHistoryButtons();}
function redo(){const next=redoStack.pop();if(!next)return;Array.prototype.push.call(historyStack,snapshot());applyState(next,{renderNow:true});toast(t('ui.history'),ux('redoDone'));updateHistoryButtons();}
function resetView(push=true){
  const d=FRACTAL_DEFAULTS[state.ftype]||{cx:'-0.5',cy:'0'};
  let baseScale=d.scale!==undefined?+d.scale:BASE;
  if([46,47].includes(state.ftype)){const r=wrap.getBoundingClientRect();baseScale*=Math.max(1,r.width/Math.max(1,r.height));}
  applyState({...visualDefaults(),...TYPE_STYLE[state.ftype],cx:d.cx,cy:d.cy,scale:adaptiveScale(baseScale),...(d.jre!==undefined?{jre:d.jre}:{}),
    ...(d.jim!==undefined?{jim:d.jim}:{}),
    ...(d.phoenixP!==undefined?{phoenixP:d.phoenixP}:{}),
    ...(ATTR_DEFAULTS[state.ftype]||{}),
    ...(d.fracExp!==undefined?{fracExp:d.fracExp}:{}),
    ...(d.newtonDegree!==undefined?{newtonDegree:d.newtonDegree}:{}),
    ...(d.maxIter!==undefined?{maxIter:d.maxIter}:{}),
    ...(d.palette!==undefined?{palette:d.palette}:{}),
    ...(d.palCycles!==undefined?{palCycles:d.palCycles}:{})},{push,renderNow:true});
}

function applyRectZoom(x0,y0,x1,y1){
  const r=canvas.getBoundingClientRect();
  const left=Math.min(x0,x1)-r.left,top=Math.min(y0,y1)-r.top;
  const width=Math.abs(x1-x0),height=Math.abs(y1-y0);
  if(width<8||height<8)return;
  const aspect=canvas.width/canvas.height;
  const cxN=(left+width/2)/r.width-0.5;
  const cyN=-(((top+height/2)/r.height)-0.5)/aspect;
  const newScale=clampScale(state.scale*Math.max(width/r.width,height/r.height));
  historyStack.push(snapshot());
  state.cx=state.cx.plus(new D(cxN*state.scale));
  state.cy=state.cy.plus(new D(cyN*state.scale));
  state.scale=newScale;
  invalidateApp({ui:'view',render:true,url:'defer',invalidatePerturb:true});
}

