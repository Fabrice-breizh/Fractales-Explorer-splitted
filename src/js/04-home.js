// ── Home mini-canvas ─────────────────────────────────────
const MINI_DESTINATIONS = [
  // Six-second zooms on places that render quickly. scale is half the frame
  // height; palettes are per type (fire, ocean for Burning Ship, aurora for Julia).
  {type:0, cx:0.2925,     cy:0.0149,    scale:0.011,  iter:900,  label:'Mandelbrot'},   // Elephant Valley
  {type:1, cx:0.45,       cy:-0.14,     scale:0.17,   iter:800,  jre:-0.8,   jim:0.156,  label:'Julia'},
  {type:0, cx:-0.7436448, cy:0.1318253, scale:0.00012,iter:1100, label:'Mandelbrot'},   // Seahorse spiral
  {type:2, cx:-1.755,     cy:-0.03,     scale:0.04,   iter:800,  label:'Burning Ship'}, // small ship on the antenna
  {type:1, cx:0,          cy:0,         scale:0.85,   iter:600,  jre:0.285,  jim:0.01,   label:'Julia'},
  {type:0, cx:-0.7453,    cy:0.1127,    scale:0.0006, iter:1100, label:'Mandelbrot'},   // Peacock eye
  {type:2, cx:-1.6,       cy:-0.02,     scale:0.14,   iter:600,  label:'Burning Ship'}, // armada
  {type:1, cx:0.3,        cy:0.1,       scale:0.14,   iter:800,  jre:-0.7269,jim:0.1889, label:'Julia'},
  {type:0, cx:-0.1011,    cy:0.9563,    scale:0.017,  iter:900,  label:'Mandelbrot'},   // lightning
];

const miniState = {
  gl: null, prog: null, raf: null,
  ctx2d: null, fallbackCanvas: null, fallbackCtx: null, mode: 'webgl', lastDrawAt: 0,
  destIdx: 0,
  // Current interpolated view
  cx: -0.5, cy: 0, scale: 4.2,
  // Cibles
  tCx: -0.5, tCy: 0, tScale: 4.2, tIter: 300,
  // Zoom progression
  t: 0, duration: 12000, startTime: 0,
  fromCx: -0.5, fromCy: 0, fromScale: 4.2,
  running: false, paused: false,
  alpha: 1,
  phase: 'zoom',
  // Adaptive quality (weak devices): resolution factor, frame cap, iteration factor
  res: 1, fpsCap: 60, iterMul: 1, emaMs: 0, frames: 0, lastEval: 0, lastSizeCheck: 0, lastOpacity: -1
};
function miniInitQuality(){
  const weak=gpuCaps.isMobile||runtimeProfile.degraded||activePerfProfile==='ultralight'||activePerfProfile==='comfort';
  const slow=runtimeProfile.degraded||activePerfProfile==='ultralight'||activePerfProfile==='comfort';
  // Shimmer comes from one sample per coarse pixel: render at device pixels and
  // average several samples per pixel wherever the device can afford it.
  // Starts at 2 samples and climbs to ssMax only once the frame rate proves steady.
  miniState.res=slow?0.6:Math.min(window.devicePixelRatio||1,weak?1.25:1.5);
  miniState.ss=slow?1:2; miniState.ssMax=slow?1:weak?2:4; miniState.ssLocked=false;
  miniState.fpsCap=weak?30:60; miniState.iterMul=slow?0.6:1;
  miniState.emaMs=0; miniState.frames=0; miniState.lastEval=0;
}
// If the preview cannot keep its frame rate, lower cadence, then resolution and iterations.
function miniAdapt(now){
  // Supersampling far beyond what this GPU can do: drop it at once.
  if(miniState.ss>1 && miniState.frames>=3 && miniState.emaMs>120){ miniState.ss=1; miniState.ssLocked=true; miniState.emaMs=0; miniState.frames=0; miniState.lastEval=now; return; }
  if(miniState.frames<20 || now-miniState.lastEval<1000) return;
  miniState.lastEval=now;
  const budget=1000/miniState.fpsCap;
  if(miniState.emaMs>budget*1.5){
    // Too slow: give back samples first, then cadence, then resolution and iterations.
    miniState.ssLocked=true;
    if(miniState.ss>2) miniState.ss=2;
    else if(miniState.fpsCap>30) miniState.fpsCap=30;
    else if(miniState.ss>1) miniState.ss=1;
    else { miniState.res=Math.max(0.4,miniState.res*0.8); miniState.iterMul=Math.max(0.35,miniState.iterMul*0.8); miniState.lastSizeCheck=0; }
    miniState.emaMs=0; miniState.frames=0;
  }else if(!miniState.ssLocked && miniState.ss<miniState.ssMax && miniState.emaMs<budget*1.15){
    miniState.ss=4; miniState.emaMs=0; miniState.frames=0;
  }
}

function miniSetCanvasSize(canvas){
  if(!canvas) return false;
  const wrap = canvas.parentElement;
  const fallbackW = Math.min(Math.max(window.innerWidth - 28, 260), 520);
  const rawW = (wrap && wrap.clientWidth > 0) ? wrap.clientWidth : fallbackW;
  const cssW = Math.max(240, Math.round(rawW || 400));
  // Rendered below CSS size on weak devices; CSS scales it up (width:100%).
  const w = Math.max(120, Math.round(cssW * (miniState.res||1)));
  const h = Math.max(68, Math.round(w * 9/16));
  if(canvas.width !== w || canvas.height !== h){ canvas.width = w; canvas.height = h; }
  return w > 0 && h > 0;
}

function miniInit() {
  const canvas = document.getElementById('miniCanvas');
  if (!canvas) return;
  miniInitQuality();
  if(!miniSetCanvasSize(canvas)){ setTimeout(()=>miniResume(),80); return; }
  const miniGlAttrs={antialias:false,alpha:false,powerPreference:'low-power',preserveDrawingBuffer:false,failIfMajorPerformanceCaveat:false};
  const gl = canvas.getContext('webgl2',miniGlAttrs)
           || canvas.getContext('webgl',miniGlAttrs)
           || canvas.getContext('experimental-webgl',miniGlAttrs);
  if (!gl) { miniInit2D(canvas); return; }
  miniState.mode='webgl';
  miniState.gl = gl;
  miniState.ctx2d = null;
  gl.viewport(0, 0, canvas.width, canvas.height);

  // Detect WebGL2 and choose mobile-compatible precision.
  const gl2 = (typeof WebGL2RenderingContext!=='undefined' && gl instanceof WebGL2RenderingContext);
  const fp = gl.getShaderPrecisionFormat ? gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT) : null;
  const miniFloatPrecision = (fp && fp.precision > 0) ? 'highp' : 'mediump';

  // Vertex shader
  const vs = (gl2 ? '#version 300 es\nin' : 'attribute') + ' vec2 p; void main(){gl_Position=vec4(p,0.0,1.0);}';

  // Fragment shader: OUT is replaced by fragColor or gl_FragColor
  const fsOut = gl2 ? 'fragColor' : 'gl_FragColor';
  const fsHdr = gl2
    ? '#version 300 es\nprecision '+miniFloatPrecision+' float;\nout vec4 fragColor;\n'
    : 'precision '+miniFloatPrecision+' float;\n';
  const fsBody = [
    // Uniforms
    'uniform vec2 uRes,uCenter;',
    'uniform float uScale,uJre,uJim;',
    'uniform int uIter,uType,uSS;',
    // Per-fractal palettes
    'vec3 palFire(float t){',  // Mandelbrot, Tricorn
    '  t=clamp(t,0.0,1.0);',
    '  if(t<0.33) return mix(vec3(0,0,0),vec3(0.6,0,0),t/0.33);',
    '  if(t<0.66) return mix(vec3(0.6,0,0),vec3(1,0.45,0),(t-0.33)/0.33);',
    '  return mix(vec3(1,0.45,0),vec3(1,0.95,0.5),(t-0.66)/0.34);',
    '}',
    'vec3 palOcean(float t){',  // Burning Ship
    '  t=clamp(t,0.0,1.0);',
    '  if(t<0.5) return mix(vec3(0,0.02,0.08),vec3(0,0.4,0.8),t*2.0);',
    '  return mix(vec3(0,0.4,0.8),vec3(0.6,0.95,1.0),(t-0.5)*2.0);',
    '}',
    'vec3 palAurora(float t){',  // Julia
    '  t=clamp(t,0.0,1.0);',
    '  return 0.5+0.5*cos(6.2832*(t*1.5+vec3(0.0,0.25,0.5)));',
    '}',
    'vec3 palNewton(float t){',  // Newton
    '  t=fract(t*2.0);',
    '  return 0.5+0.5*cos(6.2832*(t+vec3(0.0,0.33,0.67)));',
    '}',
    'vec3 palPhoenix(float t){',  // Phoenix
    '  t=clamp(t,0.0,1.0);',
    '  if(t<0.33) return mix(vec3(0.05,0,0.1),vec3(0.6,0,0.5),t/0.33);',
    '  if(t<0.66) return mix(vec3(0.6,0,0.5),vec3(1,0.3,0),(t-0.33)/0.33);',
    '  return mix(vec3(1,0.3,0),vec3(1,0.9,0.2),(t-0.66)/0.34);',
    '}',
    // Iteration + coloration
    'vec3 shade(vec2 fc){',
    '  vec2 uv=(fc/uRes-0.5)*vec2(uRes.x/uRes.y,1.0)*uScale*2.0;',
    '  vec2 c=uv+uCenter, z=vec2(0.0), zp=vec2(0.0);',
    '  if(uType==1) { z=c; c=vec2(uJre,uJim); }',  // Julia
    '  float n=0.0; bool hit=false;',
    '  for(int i=0;i<1200;i++){',
    '    if(i>=uIter) break;',
    '    float a=z.x*z.x, b=z.y*z.y;',
    '    if(a+b>65536.0){ n=float(i)+1.0-log2(log2(sqrt(a+b))); hit=true; break; }',
    '    vec2 nz;',
    '    if(uType==2){ nz=vec2(a-b+c.x, 2.0*abs(z.x)*abs(z.y)+c.y); }',  // Burning Ship (same formula and orientation as the explorer)
    '    else if(uType==3){ nz=vec2(a-b+c.x,-2.0*z.x*z.y+c.y); }',  // Tricorn
    '    else if(uType==4){',  // Newton z^3-1
    '      float d=3.0*(a*a+b*b)+1e-10;',
    '      nz=vec2((2.0*a*z.x-6.0*a*z.y*z.y*0.0+2.0*z.x)/d, (2.0*a*z.y)/d);',  // approx
    '      nz=vec2((2.0*z.x*(a-b)+3.0*c.x)/(3.0*(a+b))-(c.x-z.x),',
    '               (2.0*z.y*(a-b)+3.0*c.y)/(3.0*(a+b))-(c.y-z.y));',
    '    }',
    '    else if(uType==5){',  // Phoenix
    '      nz=vec2(a-b+c.x+0.5*zp.x, 2.0*z.x*z.y+c.y+0.5*zp.y);',
    '      zp=z;',
    '    }',
    '    else { nz=vec2(a-b+c.x, 2.0*z.x*z.y+c.y); }',  // Mandelbrot (default)
    '    z=nz;',
    '  }',
    '  if(!hit) return vec3(0.0);',
    '  float t=clamp(n/float(uIter)*3.0,0.0,1.0);',
    '  vec3 col;',
    '  if(uType==2) col=palOcean(t);',
    '  else if(uType==3) col=palFire(t*0.7+0.3);',  // Tricorn plus chaud
    '  else if(uType==4) col=palNewton(t);',
    '  else if(uType==5) col=palPhoenix(t);',
    '  else if(uType==1) col=palAurora(t);',
    '  else col=palFire(t);',  // Mandelbrot
    '  return col;',
    '}',
    // uSS samples per pixel (1, 2 on a diagonal, or 4 on a 2x2 grid)
    'void main(){',
    '  vec3 acc=vec3(0.0);',
    '  for(int s=0;s<4;s++){',
    '    if(s>=uSS) break;',
    '    float k=float(uSS==2?s*3:s);',
    '    vec2 o=uSS==1?vec2(0.0):(vec2(mod(k,2.0),floor(k*0.5))-0.5)*0.5;',
    '    acc+=shade(gl_FragCoord.xy+o);',
    '  }',
    '  OUT=vec4(acc/float(uSS),1.0);',
    '}'
  ].join('\n').split('OUT').join(fsOut);
  const fs = fsHdr + fsBody;

  function mkS(type,src){
    const s=gl.createShader(type);
    gl.shaderSource(s,src); gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))
      console.warn('mini shader err:',gl.getShaderInfoLog(s),'\n---\n',src.slice(0,200));
    return s;
  }
  const prog=gl.createProgram();
  gl.attachShader(prog,mkS(gl.VERTEX_SHADER,vs));
  gl.attachShader(prog,mkS(gl.FRAGMENT_SHADER,fs));
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){
    console.warn('mini link err:',gl.getProgramInfoLog(prog)); miniInit2D(canvas); return;
  }
  miniState.prog=prog;

  const buf=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const attr=gl.getAttribLocation(prog,'p');
  gl.enableVertexAttribArray(attr);
  gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);

  // Cache uniforms for the render loop
  miniState.uRes=gl.getUniformLocation(prog,'uRes');
  miniState.uCenter=gl.getUniformLocation(prog,'uCenter');
  miniState.uScale=gl.getUniformLocation(prog,'uScale');
  miniState.uIter=gl.getUniformLocation(prog,'uIter');
  miniState.uType=gl.getUniformLocation(prog,'uType');
  miniState.uJre=gl.getUniformLocation(prog,'uJre');
  miniState.uJim=gl.getUniformLocation(prog,'uJim');

  miniState.paused=false;
  miniState.running=true;
  miniGoTo(0);
  miniLoop();
}

function miniInit2D(canvas){
  let target=canvas;
  let ctx = target && target.getContext ? target.getContext('2d',{alpha:false}) : null;
  if(!ctx && canvas && canvas.parentNode){
    const fresh=canvas.cloneNode(false);
    fresh.id=canvas.id;
    fresh.className=canvas.className;
    fresh.setAttribute('aria-hidden', canvas.getAttribute('aria-hidden')||'false');
    canvas.parentNode.replaceChild(fresh,canvas);
    miniSetCanvasSize(fresh);
    target=fresh;
    ctx=target.getContext('2d',{alpha:false});
  }
  if(!ctx){ console.warn('mini-canvas: no rendering context'); return; }
  miniState.mode='2d';
  miniState.gl=null; miniState.prog=null; miniState.ctx2d=ctx;
  if(!miniState.fallbackCanvas){
    miniState.fallbackCanvas=document.createElement('canvas');
    miniState.fallbackCtx=miniState.fallbackCanvas.getContext('2d',{alpha:false});
  }
  miniState.paused=false;
  miniState.running=true;
  miniGoTo(0);
  miniLoop();
}

function miniStartWhenVisible(){
  requestAnimationFrame(()=>requestAnimationFrame(()=>{ miniResume(); miniResize(); }));
}

function miniPalette(type,t){
  t=Math.max(0,Math.min(1,t));
  let r=0,g=0,b=0;
  if(type===2){ r=20+90*t; g=35+190*t; b=80+175*t; }
  else if(type===1){ r=120+100*Math.sin(t*6.283); g=120+100*Math.sin(t*6.283+2.1); b=150+95*Math.sin(t*6.283+4.2); }
  else if(type===3){ r=100+155*t; g=35+95*t; b=25+55*(1-t); }
  else if(type===5){ r=80+175*t; g=30+120*t*t; b=120+80*(1-t); }
  else { r=40+215*t; g=20+120*t*t; b=15+65*(1-t); }
  return [r|0,g|0,b|0];
}

function miniDraw2D(canvas){
  const ctx=miniState.ctx2d;
  const tmp=miniState.fallbackCanvas;
  const tctx=miniState.fallbackCtx;
  if(!ctx||!tmp||!tctx||!canvas.width||!canvas.height) return;
  const sw=Math.max(120,Math.min(220,Math.round(canvas.width/2.4)));
  const sh=Math.max(68,Math.round(sw*canvas.height/canvas.width));
  if(tmp.width!==sw||tmp.height!==sh){tmp.width=sw;tmp.height=sh;}
  const img=tctx.createImageData(sw,sh);
  const aspect=sw/sh;
  const scale=miniState.scale;
  const maxIt=Math.max(120,Math.min(420,miniState.tIter||300));
  const type=miniState.tType||0;
  const jre=miniState.tJre||0, jim=miniState.tJim||0;
  let ptr=0;
  for(let y=0;y<sh;y++){
    const yy=((y+0.5)/sh-0.5)*scale*2;
    for(let x=0;x<sw;x++){
      const xx=((x+0.5)/sw-0.5)*aspect*scale*2;
      let cr=xx+miniState.cx, ci=yy+miniState.cy;
      let zr=0,zi=0,zpr=0,zpi=0;
      if(type===1){zr=cr;zi=ci;cr=jre;ci=jim;}
      let n=0,hit=false;
      for(;n<maxIt;n++){
        const zr2=zr*zr, zi2=zi*zi;
        if(zr2+zi2>65536){hit=true;break;}
        let nr,ni;
        if(type===2){nr=Math.abs(zr)*Math.abs(zr)-zi2+cr; ni=2*Math.abs(zr)*zi+ci;}
        else if(type===3){nr=zr2-zi2+cr; ni=-2*zr*zi+ci;}
        else if(type===5){nr=zr2-zi2+cr+0.5*zpr; ni=2*zr*zi+ci+0.5*zpi; zpr=zr; zpi=zi;}
        else {nr=zr2-zi2+cr; ni=2*zr*zi+ci;}
        zr=nr; zi=ni;
      }
      if(hit){
        const q=Math.sqrt(Math.max(0,n/maxIt));
        const col=miniPalette(type,q);
        img.data[ptr++]=col[0]; img.data[ptr++]=col[1]; img.data[ptr++]=col[2]; img.data[ptr++]=255;
      }else{
        img.data[ptr++]=0; img.data[ptr++]=0; img.data[ptr++]=0; img.data[ptr++]=255;
      }
    }
  }
  tctx.putImageData(img,0,0);
  ctx.imageSmoothingEnabled=true;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(tmp,0,0,canvas.width,canvas.height);
}

function miniGoTo(idx) {
  const d = MINI_DESTINATIONS[idx % MINI_DESTINATIONS.length];
  miniState.destIdx = idx;
  // Start each sequence already moving: no fixed plateau at the beginning.
  const from = d.scale * 3.5;
  miniState.fromCx = d.cx; miniState.fromCy = d.cy;
  miniState.fromScale = Math.max(d.scale * 1.08, Math.min(from, 3.0)); // toujours plus large que la cible
  miniState.duration = 6000;
  miniState.tCx = d.cx; miniState.tCy = d.cy;
  miniState.tScale = d.scale; miniState.tIter = d.iter;
  miniState.tType = d.type||0;
  miniState.tJre = d.jre||0.0;
  miniState.tJim = d.jim||0.0;
  miniState.startTime = performance.now();
  miniState.phase = 'zoom';
  miniState.alpha = 1;
  // Update the label
  const lbl=document.getElementById('miniCanvasLabel');
  if(lbl && d.label) lbl.textContent=d.label;
}

function easeInOutCubic(t) { return t<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2; }

function miniResize() {
  const canvas = document.getElementById('miniCanvas');
  if (!canvas) return;
  const oldW=canvas.width, oldH=canvas.height;
  if(!miniSetCanvasSize(canvas)) return;
  if (miniState.gl && (canvas.width !== oldW || canvas.height !== oldH)) {
    miniState.gl.viewport(0, 0, canvas.width, canvas.height);
  }
}

function miniLoop() {
  if (!miniState.running || miniState.paused) return;
  const gl = miniState.gl;
  if (miniState.mode!=='2d' && (!gl || !miniState.prog)) return;

  const now = performance.now();
  // Layout reads are throttled (not every frame).
  if(now-miniState.lastSizeCheck>500){ miniState.lastSizeCheck=now; miniResize(); }
  const elapsed = now - miniState.startTime;
  const rawT = Math.min(elapsed / miniState.duration, 1);
  const t = easeInOutCubic(rawT);

  // Interpolate log(scale) for a natural zoom
  const logFrom = Math.log(miniState.fromScale);
  const logTo = Math.log(miniState.tScale);
  miniState.scale = Math.exp(logFrom + (logTo - logFrom) * t);
  miniState.cx = miniState.fromCx + (miniState.tCx - miniState.fromCx) * t;
  miniState.cy = miniState.fromCy + (miniState.tCy - miniState.fromCy) * t;

  // Fade out at the end, then move to the next destination
  if (rawT >= 0.85) {
    miniState.alpha = 1 - (rawT - 0.85) / 0.15;
  } else if (rawT < 0.1) {
    miniState.alpha = rawT / 0.1;
  } else {
    miniState.alpha = 1;
  }

  if (rawT >= 1) {
    miniGoTo((miniState.destIdx + 1) % MINI_DESTINATIONS.length);
  }

  // Render
  const canvas = document.getElementById('miniCanvas');
  if (!canvas || canvas.width === 0) {
    miniState.raf = requestAnimationFrame(miniLoop);
    return;
  }
  if(miniState.mode==='2d'){
    if(!miniState.lastDrawAt || now-miniState.lastDrawAt>66){
      miniState.lastDrawAt=now;
      miniDraw2D(canvas);
    }
    miniState.raf = requestAnimationFrame(miniLoop);
    return;
  }
  const prog=miniState.prog;
  if(!gl || !prog){ miniState.raf = requestAnimationFrame(miniLoop); return; }
  // Frame cap + adaptive quality
  if(miniState.lastDrawAt && now-miniState.lastDrawAt<1000/miniState.fpsCap-2){ miniState.raf=requestAnimationFrame(miniLoop); return; }
  if(miniState.lastDrawAt){ const d=now-miniState.lastDrawAt; miniState.emaMs=miniState.emaMs?miniState.emaMs*0.9+d*0.1:d; miniState.frames++; }
  miniState.lastDrawAt=now;
  miniAdapt(now);
  // Cross-fade between destinations (alpha was computed but never applied)
  const op=Math.round(miniState.alpha*50)/50;
  if(op!==miniState.lastOpacity){ miniState.lastOpacity=op; canvas.style.opacity=String(op); }
  gl.useProgram(prog);
  gl.uniform2f(miniState.uRes, canvas.width, canvas.height);
  gl.uniform2f(miniState.uCenter, miniState.cx, miniState.cy);
  gl.uniform1f(miniState.uScale, miniState.scale);
  gl.uniform1i(miniState.uIter, Math.max(150, Math.round(miniState.tIter*miniState.iterMul)));
  gl.uniform1i(miniState.uType, miniState.tType||0);
  gl.uniform1i(miniState.uSS||(miniState.uSS=gl.getUniformLocation(prog,'uSS')), miniState.ss||1);
  gl.uniform1f(miniState.uJre, miniState.tJre||0.0);
  gl.uniform1f(miniState.uJim, miniState.tJim||0.0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  miniState.raf = requestAnimationFrame(miniLoop);
}

function miniPause() {
  miniState.paused = true;
  if (miniState.raf) { cancelAnimationFrame(miniState.raf); miniState.raf = null; }
}
function miniResume() {
  if (TEST_MODE) return;   // no home animation in test mode
  if (!miniState.running) { miniInit(); return; }
  if(!miniState.paused && miniState.raf) return;
  miniState.paused = false;
  miniResize();
  miniLoop();
}

function finalizeBoot(){
  const hasHash=location.hash&&location.hash.length>1;
  const splash=$('splash');
  if(!hasHash){
    document.body.classList.add('at-home');
    if(splash){ splash.classList.remove('out'); splash.style.pointerEvents='auto'; }
    // Start the mini-canvas after the splash layout is settled
    miniStartWhenVisible();
  }else{
    document.body.classList.remove('at-home');
    miniPause();
    if(splash){ splash.classList.add('out'); splash.style.pointerEvents='none'; }
  }
  setLocale(getPreferredLocale(),{persist:false});
  if(window.innerWidth>1000) $('appRoot').classList.add('sb-collapsed');
  syncUiOverlayClass();
  Scheduler.requestRender();
}
