// Version shown in the footers: the one place to change at each release.
const APP_VERSION='2026.11.26';
// Test mode (?test=1, for automated tests on machines without a GPU): no home
// animation, no anti-aliasing, no progressive refinement, no performance
// measurement. Without the parameter it changes nothing.
const TEST_MODE=(()=>{try{return new URLSearchParams(location.search).get('test')==='1';}catch(e){return false;}})();
// Pristine copy of the page, captured before any script mutates the DOM
// (the offline download must not carry runtime state or extension attributes).
const PRISTINE_HTML='<!DOCTYPE html>\n'+document.documentElement.outerHTML.replace(/\s+cz-shortcut-listen="[^"]*"/g,'');
// ── SHADERS ─────────────────────────────────────────────────────────
const canvas=document.getElementById('glc');
const transitionCanvas=document.getElementById('transitionCanvas');
const transitionCtx=transitionCanvas?transitionCanvas.getContext('2d',{alpha:true}):null;
const cpuCanvas=document.getElementById('cpuCanvas');
const cpuCtx=cpuCanvas.getContext('2d',{alpha:false});
const wrap=document.getElementById('canvasWrap');
const runtimeProfile={name:'balanced',degraded:false,dprCap:2,maxIterCap:6000,disableEffects:false,disablePerturbation:false,allowExports:true};
const gpuCaps={maxTextureSize:0,maxViewportDims:[0,0],renderer:'',floatTex:false,webglAvailable:false,creationError:'',contextName:'',attrs:null,isMobile:/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent||''),cores:navigator.hardwareConcurrency||0,memory:navigator.deviceMemory||0};
function tryCreateGL(){
  // WebGL2 only: every 2D shader is GLSL ES 3.00. Without WebGL2 the app
  // falls back to the CPU legacy renderer instead of showing a black screen.
  const names=['webgl2'];
  const attrsList=[
    {antialias:false,alpha:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'default',failIfMajorPerformanceCaveat:false},
    {antialias:false,alpha:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true},
    {antialias:false,alpha:false,depth:false,stencil:false,preserveDrawingBuffer:false}
  ];
  let last='';
  for(const name of names){
    for(const attrs of attrsList){
      try{
        const ctx=canvas.getContext(name,attrs);
        if(ctx){gpuCaps.contextName=name;gpuCaps.attrs=attrs;return ctx;}
      }catch(err){last=String(err&&err.message||err);}
    }
  }
  gpuCaps.creationError=last||'WebGL context unavailable';
  return null;
}
let gl=tryCreateGL();
let glLost=false;
let floatTexExt=null;
if(gl){
  gpuCaps.webglAvailable=true;
  floatTexExt=gl.texStorage2D?true:gl.getExtension('OES_texture_float');
  gpuCaps.floatTex=!!floatTexExt;
  gpuCaps.maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE)||0;
  gpuCaps.maxViewportDims=gl.getParameter(gl.MAX_VIEWPORT_DIMS)||[0,0];
  try{gpuCaps.renderer=gl.getParameter(gl.RENDERER)||'';}catch(e){}
}
function chooseRuntimeProfile(){
  const mobile=gpuCaps.isMobile;
  const mem=gpuCaps.memory||0;
  const cores=gpuCaps.cores||0;
  const tex=gpuCaps.maxTextureSize||0;
  if(!gpuCaps.webglAvailable){
    Object.assign(runtimeProfile,{name:'legacy',degraded:true,dprCap:1,maxIterCap:1200,disableEffects:true,disablePerturbation:true,allowExports:false});
    return;
  }
  if(!gpuCaps.floatTex || tex<4096 || (mem>0&&mem<=2) || (cores>0&&cores<=2&&!mobile)){
    Object.assign(runtimeProfile,{name:'safe',degraded:true,dprCap:1.2,maxIterCap:2200,disableEffects:true,disablePerturbation:true,allowExports:false});
    return;
  }
  if(mobile || tex<8192 || (mem>0&&mem<=4) || (cores>0&&cores<=4)){
    Object.assign(runtimeProfile,{name:'balanced',degraded:false,dprCap:1.6,maxIterCap:6000,disableEffects:false,disablePerturbation:false,allowExports:true});
    return;
  }
  Object.assign(runtimeProfile,{name:'ultra',degraded:false,dprCap:Math.min(2,window.devicePixelRatio||1),maxIterCap:12000,disableEffects:false,disablePerturbation:false,allowExports:true});
}
chooseRuntimeProfile();
if(gpuCaps.isMobile||runtimeProfile.degraded)document.body.classList.add('lowfx'); // refined by the GPU benchmark
  // _ssInitFromProfile() is called on first 3D-mode access in _init3d()

const VS=`#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}`;

const GLSL_PAL=`
vec3 pal(float tin){
  float t=fract(tin*uPalCyc+uPalShift);
  if(uPal==0)return vec3(clamp(t*2.5,0.,1.),clamp((t-.314)*2.5,0.,1.),clamp((t-.627)*2.,0.,1.));
  if(uPal==1)return vec3(0.,clamp(t*.5+.08,0.,1.),clamp(t*1.2+.24,0.,1.));
  if(uPal==2){float s=abs(sin(t*18.85));return vec3(clamp(s*.8+t*.3,0.,1.),clamp(t*.5,0.,1.),clamp(cos(t*12.57)*.6+t*.5,0.,1.));}
  if(uPal==3){float a=t*12.566;return vec3(clamp(sin(a)*.4+.12,0.,1.),clamp(t*1.2,0.,1.),clamp(cos(a*.7)*.6+.31,0.,1.));}
  if(uPal==4)return vec3(t);
  if(uPal==5)return vec3(.5+.5*cos(6.2832*(t*3.)),.5+.5*cos(6.2832*(t*3.+.33)),.5+.5*cos(6.2832*(t*3.+.67)));
  if(uPal==6)return vec3(.5+.4*sin(t*6.28),.5+.4*sin(t*6.28+2.09),.5+.4*sin(t*6.28+4.19));
  if(uPal==8){
    // Custom 5-stop palette with free stop positions
    // Stops aux positions : 0, uCPS1, uCPS2, uCPS3, 1
    vec3 c;
    if(t<uCPS1)       c=mix(uCP0,uCP1,t/max(uCPS1,0.001));
    else if(t<uCPS2)  c=mix(uCP1,uCP2,(t-uCPS1)/max(uCPS2-uCPS1,0.001));
    else if(t<uCPS3)  c=mix(uCP2,uCP3,(t-uCPS2)/max(uCPS3-uCPS2,0.001));
    else              c=mix(uCP3,uCP4,(t-uCPS3)/max(1.0-uCPS3,0.001));
    return clamp(c,0.,1.);
  }
  return vec3(clamp(abs(sin(t*9.42))*1.2,0.,1.),abs(sin(t*12.57+1.)),abs(cos(t*7.85)));
}`;

// Integer exponent known at compile time (IEXP = 2..8): z^d and z^(d-1) become
// a few complex multiplications, with no run-time branch and no atan/pow/cos/sin.
// (Run-time `if` chains on a uniform are flattened by shader compilers: every
// branch would be evaluated on every iteration.)
const GLSL_IPOW=`
#ifdef IEXP
vec2 zpw(vec2 z){
#if IEXP==2
  return vec2(z.x*z.x-z.y*z.y,2.*z.x*z.y);
#elif IEXP==3
  vec2 a=cmul(z,z);return cmul(a,z);
#elif IEXP==4
  vec2 a=cmul(z,z);return cmul(a,a);
#elif IEXP==5
  vec2 a=cmul(z,z);return cmul(cmul(a,a),z);
#elif IEXP==6
  vec2 a=cmul(z,z);return cmul(cmul(a,a),a);
#elif IEXP==7
  vec2 a=cmul(z,z);return cmul(cmul(cmul(a,a),a),z);
#else
  vec2 a=cmul(z,z);a=cmul(a,a);return cmul(a,a);
#endif
}
vec2 zpw1(vec2 z){
#if IEXP==2
  return z;
#elif IEXP==3
  return cmul(z,z);
#elif IEXP==4
  return cmul(cmul(z,z),z);
#elif IEXP==5
  vec2 a=cmul(z,z);return cmul(a,a);
#elif IEXP==6
  vec2 a=cmul(z,z);return cmul(cmul(a,a),z);
#elif IEXP==7
  vec2 a=cmul(z,z);return cmul(cmul(a,a),a);
#else
  vec2 a=cmul(z,z);return cmul(cmul(cmul(a,a),a),z);
#endif
}
#else
vec2 zpw(vec2 z){return cpow(z,uExp);}
#endif`;

// Colouring of one pixel from its iteration data. Shared by the fractal
// shaders (single pass) and by the colour pass of split rendering.
// t = smooth iteration count / 64, not wrapped; t<0 interior, t<-1.5 glitch.
const GLSL_SHADE=`
// Colour density adapted to the view (1, 0 = classic 64 iterations per cycle).
uniform float uColScale,uColOff;
vec4 shadeT(float t,float de,float stripe,float trap,vec2 dz){
  if(t<-1.5)return vec4(0.,0.,0.,0.5); // glitch : alpha=0.5
  if(t<0.)return vec4(0.,0.,0.,1.);
  float sc=uColScale>0.?uColScale:1.;
  float tu=(t-uColOff)*sc;
  // Keep the cycle index: the palette's own cycles (uPalCyc) then stay
  // continuous across cycle boundaries, even for non-integer values.
  float cyc=floor(tu);t=tu-cyc;
  float tBase=t;
  if(uDoStripe==1)tBase=mix(t,fract(t+stripe*.5),uStripeM);
  if(uDoTrap==1){float tn=clamp(1.-trap/uTrapRad,0.,1.);tn*=tn;tBase=mix(tBase,fract(tBase*.3+tn*.7),uTrapInt);}
  vec3 col=pal(cyc+tBase);
  if(uDoDE==1){float edge=clamp(de/uDEThick,0.,1.);float halo=exp(-edge*edge*6.);col=col*(.3+.7*edge)+vec3(halo*.6);}
  if(uDoNormal==1){float dzMag=length(dz)+1e-10;vec2 dzN=dz/dzMag;float h=uNHeight*.008;vec3 N=normalize(vec3(-dzN.x*h,-dzN.y*h,1.));vec3 L=normalize(vec3(cos(uNAngle)*cos(uNElev),sin(uNAngle)*cos(uNElev),sin(uNElev)));float diff=clamp(dot(N,L),0.,1.);float spec=pow(clamp(dot(N,normalize(L+vec3(0.,0.,1.))),0.,1.),48.)*uNSpec;col=col*(.45+diff*.55)+vec3(spec);}
  return vec4(clamp(col,0.,1.),1.);
}`;

const FS_STD=`#version 300 es
precision highp float;
layout(location=0) out vec4 fragColor;
layout(location=1) out vec4 fragData;
uniform int uDataOut; // 1: write iteration data (split rendering) instead of a colour
uniform vec2 uRes;uniform vec2 uChi,uClo;uniform float uScale;
uniform int uMaxIter;
#ifdef FTYPE
const int uType=FTYPE;
#else
uniform int uType;
#endif
uniform vec2 uJulia;uniform float uPhoenixP;
uniform float uExp;uniform float uNewtonN;
uniform int uPal;uniform float uPalShift,uPalCyc;uniform vec3 uCP0,uCP1,uCP2,uCP3,uCP4;uniform float uCPS1,uCPS2,uCPS3;
uniform int uDoNormal;uniform float uNHeight,uNAngle,uNElev,uNSpec,uEps;
uniform int uDoDE;uniform float uDEThick;
uniform int uDoTrap,uTrapType;uniform float uTrapInt,uTrapRad;
uniform int uDoStripe;uniform float uStripeF,uStripeM;
float worldX(float u){float s=uChi.x+u;return s+(uChi.x-s)+u+uClo.x;}
float worldY(float u){float s=uChi.y+u;return s+(uChi.y-s)+u+uClo.y;}
${GLSL_PAL}
${GLSL_SHADE}
vec2 cmul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
vec2 cdiv(vec2 a,vec2 b){float d=b.x*b.x+b.y*b.y;return vec2((a.x*b.x+a.y*b.y)/d,(a.y*b.x-a.x*b.y)/d);}
float _cosh(float v){return(exp(v)+exp(-v))*.5;}
float _sinh(float v){return(exp(v)-exp(-v))*.5;}
vec2 ccos(vec2 z){return vec2(cos(z.x)*_cosh(z.y),-sin(z.x)*_sinh(z.y));}
vec2 cexp(vec2 z){return exp(z.x)*vec2(cos(z.y),sin(z.y));}
vec2 cpow(vec2 z,float n){float r=length(z);if(r<1e-10)return vec2(0.);float a=atan(z.y,z.x);return pow(r,n)*vec2(cos(a*n),sin(a*n));}
${GLSL_IPOW}
vec2 csin(vec2 z){return vec2(sin(z.x)*_cosh(z.y),cos(z.x)*_sinh(z.y));}
// Bitwise fractal helpers
// Principle: express x,y in base 2 and combine them bit by bit
// To reveal fractal hierarchy, color by the HIGHEST differing bit
// AND: Sierpinski — black if AND(xi,yi)==0, colored otherwise (Pascal triangle)
// XOR: recursive quadrant pattern — XOR(xi,yi) mod 2^k reveals the structure
float fbitAnd(float a, float b){
  // Returns log2 of the AND result — reveals the Sierpinski hierarchy
  float r=0.0, f=1.0;
  for(int i=0;i<20;i++){
    float ba=floor(mod(a,2.0));
    float bb=floor(mod(b,2.0));
    r+=ba*bb*f;
    a=floor(a*0.5); b=floor(b*0.5); f*=2.0;
    if(a<1.0&&b<1.0) break;
  }
  return r;
}
float fbitXor(float a, float b){
  float r=0.0, f=1.0;
  for(int i=0;i<20;i++){
    float ba=floor(mod(a,2.0));
    float bb=floor(mod(b,2.0));
    r+=abs(ba-bb)*f;
    a=floor(a*0.5); b=floor(b*0.5); f*=2.0;
    if(a<1.0&&b<1.0) break;
  }
  return r;
}
vec4 iterate2(vec2 C,vec2 Z0,out vec2 out_dz){
  float x=Z0.x,y=Z0.y,x2=x*x,y2=y*y,px=0.,py=0.,dx=1.,dy=0.;
  float stripeAcc=0.,trapMin=1e9,iterCount=0.,escaped=-1.,ex2=0.,ey2=0.;
  float fMax=float(uMaxIter);
  bool julia=(uType==1||uType==32||uType==22);
  mat2 J=julia?mat2(1.):mat2(0.);
  for(int i=0;i<12000;i++){
    if(float(i)>=fMax)break;
    float r2=x2+y2;
    if(r2>65536.){escaped=float(i);ex2=x2;ey2=y2;break;}
    if(uType==4&&i>0){float dx2=(x-px)*(x-px)+(y-py)*(y-py);if(dx2<1e-10){iterCount=float(i);break;}}
    if(uDoStripe==1)stripeAcc+=.5+.5*sin(uStripeF*atan(y,x));
    if(uDoTrap==1){float d;if(uTrapType==0)d=abs(sqrt(r2)-uTrapRad);else if(uTrapType==1)d=min(abs(x),abs(y));else if(uTrapType==2)d=sqrt(r2);else d=max(abs(x),abs(y));if(d<trapMin)trapMin=d;}
    if(uDoNormal==1||uDoDE==1){
      vec2 z=vec2(x,y);mat2 fold=mat2(1.);
      if(uType==2||uType==32){z=abs(z);fold=mat2(sign(x),0.,0.,sign(y));}
      else if(uType==3){z.y=-z.y;fold=mat2(1.,0.,0.,-1.);}
#ifdef IEXP
      vec2 derivative=float(IEXP)*zpw1(z);
      mat2 A=mat2(derivative.x,derivative.y,-derivative.y,derivative.x)*fold;
      if(uType==8){float side=sign(zpw(z).x);A=mat2(side,0.,0.,1.)*A;}
#else
      float power=(uType==0)?2.:(uType==22?1.5:uExp);
      vec2 derivative=power*cpow(z,power-1.);
      mat2 A=mat2(derivative.x,derivative.y,-derivative.y,derivative.x)*fold;
      if(uType==8){float side=sign(cpow(z,power).x);A=mat2(side,0.,0.,1.)*A;}
#endif
      // abs() formulas that are not a folded z^d: exact Jacobian (columns = d/dx, d/dy)
      if(uType==6){float sxy=sign(x*y);A=mat2(2.*x-sign(x),2.*sxy*y,-2.*y,2.*sxy*x-sign(y));}
      else if(uType==11){float s=sign(x2-y2);A=mat2(2.*s*x,-2.*y,-2.*s*y,-2.*x);}
      J=A*J+(julia?mat2(0.):mat2(1.));
    }
    float nx,ny;
    if(uType==0){nx=x2-y2+C.x;ny=2.*x*y+C.y;}
    else if(uType==1){vec2 zp=zpw(vec2(x,y));nx=zp.x+C.x;ny=zp.y+C.y;}
    else if(uType==2){vec2 zp=zpw(vec2(abs(x),abs(y)));nx=zp.x+C.x;ny=zp.y+C.y;}
    else if(uType==3){vec2 zp=zpw(vec2(x,-y));nx=zp.x+C.x;ny=zp.y+C.y;}
    else if(uType==4){
      px=x;py=y;vec2 z=vec2(x,y);float rz=dot(z,z);
      if(rz<1e-8){nx=1.;ny=0.;}
      else{
        vec2 zn=cpow(z,uNewtonN);
        vec2 zn1=cpow(z,uNewtonN-1.);
        vec2 nz=z-cdiv(zn-vec2(1.,0.),uNewtonN*zn1);
        nx=nz.x;ny=nz.y;
      }
    }
    else if(uType==5){vec2 z=vec2(x,y);vec2 f=cdiv(cmul(z,z)+C-vec2(1.,0.),2.*z+C-vec2(2.,0.));nx=f.x*f.x-f.y*f.y;ny=2.*f.x*f.y;}
    else if(uType==6){nx=abs(x2)-abs(y2)-abs(x)+C.x;ny=2.*abs(x*y)-abs(y)+C.y;}
    else if(uType==7){nx=x2-y2+C.x+uPhoenixP*px;ny=2.*x*y+C.y+uPhoenixP*py;px=x;py=y;}
    else if(uType==8){vec2 zp=zpw(vec2(x,y));nx=abs(zp.x)+C.x;ny=zp.y+C.y;}
    else if(uType==9){vec2 cz=ccos(vec2(x,y));nx=C.x*cz.x-C.y*cz.y;ny=C.x*cz.y+C.y*cz.x;}
    else if(uType==10){
      // Multibrot z^d+c: polynomial for integer d (compile-time), cpow otherwise
      vec2 zp=zpw(vec2(x,y));nx=zp.x+C.x;ny=zp.y+C.y;
    }
    else if(uType==48){
      // Φ-Spiral : z² + c·exp(i·arg(z)·φ)  φ=(1+√5)/2
      const float PHI=1.6180339887;
      float theta=atan(y,x)*PHI;      // arg(z)·φ
      float er=cos(theta),ei=sin(theta); // exp(i·θ)
      // c·exp(i·θ) = (cx·er - cy·ei, cx·ei + cy·er)
      float cex=C.x*er-C.y*ei, cey=C.x*ei+C.y*er;
      nx=x2-y2+cex;
      ny=2.*x*y+cey;
    }
    else if(uType==60){
      // McMullen: z^3 + lambda/z^3 (parameter plane)
      vec2 z3=vec2(x*(x2-3.*y2),y*(3.*x2-y2));
      vec2 q=cdiv(C,z3);nx=z3.x+q.x;ny=z3.y+q.y;
    }
    else if(uType==61){
      // McMullen: z^2 + lambda/z^2 (Julia set, lambda = the constant c)
      vec2 z2=vec2(x2-y2,2.*x*y);
      vec2 q=cdiv(C,z2);nx=z2.x+q.x;ny=z2.y+q.y;
    }
    else if(uType==62){
      // Tetration: z -> c^z = exp(z*ln c)
      vec2 lc=vec2(.5*log(max(dot(C,C),1e-30)),atan(C.y,C.x));
      vec2 w=cmul(vec2(x,y),lc);
      float ew=exp(clamp(w.x,-40.,20.));
      nx=ew*cos(w.y);ny=ew*sin(w.y);
    }
    else if(uType==52){
      float a=x2-y2, b=2.*x*y;
      nx=sinh(a)*cos(b)+C.x;
      ny=cosh(a)*sin(b)+C.y;
    }
    else if(uType==53){
      float ex=exp(clamp(x,-4.,4.)); // Clamp to avoid overflow
      float cosy=cos(y), siny=sin(y);
      nx=ex*(C.x*cosy-C.y*siny)-1.0;
      ny=ex*(C.x*siny+C.y*cosy);
    }
    else if(uType==77){
      // Peau d'etoile : membrane rayonnante, granuleuse et stellaire
      float r=sqrt(x2+y2)+1e-6;
      float th=atan(y,x);
      float star=1.0+0.34*cos(5.0*th)+0.16*cos(11.0*th);
      vec2 p=star*vec2(x,y);
      vec2 q=cmul(p,p);
      vec2 flare=0.24*vec2(cos(7.0*th),sin(7.0*th))/(1.0+0.7*r);
      nx=0.58*q.x+flare.x+C.x;
      ny=0.58*q.y+flare.y+C.y;
    }
    else if(uType==11){nx=abs(x2-y2)+C.x;ny=-2.*x*y+C.y;}
    else if(uType==12){
      // Feather : z² · |z| / (1 + x² + y²·i) + c
      // Amplification by |z| -> normally diverges, characteristic plumes
      float r_=sqrt(x2+y2);
      float a=(x2-y2)*r_, b=2.*x*y*r_; // z²·|z|
      float dc=1.0+x2, dd=y2;           // Complex denominator
      float den=dc*dc+dd*dd+1e-10;
      nx=(a*dc+b*dd)/den+C.x;
      ny=(b*dc-a*dd)/den+C.y;
    }
    else if(uType==13){vec2 z=vec2(x,y);vec2 zm=vec2(1.-x,-y);vec2 r2=cmul(z,zm);vec2 rr=cmul(C,r2);nx=rr.x;ny=rr.y;}
    else if(uType==18){vec2 sz=csin(vec2(x,y));nx=C.x*sz.x-C.y*sz.y;ny=C.x*sz.y+C.y*sz.x;}
    else if(uType==21){float rz=dot(vec2(x,y),vec2(x,y));if(rz<1e-8){nx=C.x;ny=C.y;}else{vec2 z=vec2(x,y);vec2 z2=cmul(z,z);vec2 z3=cmul(z2,z);vec2 nz=z-cdiv(z3-vec2(1.,0.),3.*z2)+C;nx=nz.x;ny=nz.y;}}
    else if(uType==22){vec2 zp=cpow(vec2(x,y),1.5);nx=zp.x+C.x;ny=zp.y+C.y;}
    // 31: Mandelbox 2D — box-fold + sphere-inversion avant z²+c
    // Formula: fold z into [-1,1], then spherical inversion, then z^2+c
    else if(uType==31){
      float foldR=1.0;
      // Box fold : replie chaque composante dans [-foldR, foldR]
      float bx=clamp(x,-foldR,foldR)*2.0-x;
      float by=clamp(y,-foldR,foldR)*2.0-y;
      // Sphere inversion
      float r2=bx*bx+by*by;
      float minR2=0.25,fixedR2=1.0;
      float scale;
      if(r2<minR2) scale=fixedR2/minR2;
      else if(r2<fixedR2) scale=fixedR2/r2;
      else scale=1.0;
      bx*=scale; by*=scale;
      // z^2+c iteration
      nx=bx*bx-by*by+C.x; ny=2.0*bx*by+C.y;
    }
    // 32: Burning Ship Julia — mode Julia de BS : abs sur z avant z²+c
    else if(uType==32){vec2 zp=zpw(vec2(abs(x),abs(y)));nx=zp.x+C.x;ny=zp.y+C.y;}
    // 34: Collatz complexe — formule Roquen qui diverge
    // z_{n+1} = (2 + 7z - (2 + 5z)*cos(πz)) / 4
    // Normalized version: add C for a Julia-like variation
    else if(uType==34){
      vec2 z=vec2(x,y);
      // cos(πz) complexe
      vec2 piz=3.14159265*z;
      vec2 cpiz=ccos(piz);
      // (2 + 5z)
      vec2 a=vec2(2.,0.)+5.*z;
      // (2 + 7z) - (2+5z)*cos(πz)
      vec2 num=(vec2(2.,0.)+7.*z)-vec2(a.x*cpiz.x-a.y*cpiz.y, a.x*cpiz.y+a.y*cpiz.x);
      vec2 res=num*0.25+C;
      nx=res.x; ny=res.y;
    }
    // 35: Barnsley 2 — formule Barnsley (1988), version Fractint
    // dot(z,c) > 0 : z = (z-1)*c, sinon z = (z+1)*c
    else if(uType==35){
      vec2 z=vec2(x,y);
      float d=x*C.x+y*C.y;
      // Formule franche (le mix cassait la dynamique)
      vec2 zm=(d>0.)?vec2(x-1.,y):vec2(x+1.,y);
      vec2 res=cmul(zm,C);
      nx=res.x;ny=res.y;
    }
    // 36: Barnsley 3 — formule Barnsley/Fractint
    // Re(z) > 0 : z = z² + c - 1
    // Re(z) < 0 : z = z² + c - 1 + 2i*Re(c)*Im(z)
    // Lissage : mix progressif autour de Re(z)=0
    else if(uType==36){
      float zx2=x2-y2;
      float zy2=2.*x*y;
      float w=clamp(x*6.0+0.5,0.,1.); // Smooth transition across about 0.17 units
      float extraY=2.*C.x*y;
      nx=zx2+C.x-1.;
      ny=zy2+C.y+extraY*(1.-w); // 0 quand x>0, extraY quand x<0
    }
    // 37: Manowar — z = z^2 + c + z_prev (orbit memory, Phoenix cousin)
    else if(uType==37){
      float nx2=x2-y2+C.x+px;
      float ny2=2.*x*y+C.y+py;
      px=x;py=y;
      nx=nx2;ny=ny2;
    }
    // 38: Spider — z = z² + c_iter, puis c_iter = c_iter/2 + z
    // px/py store the current c_iter (initialized to C on the first step)
    else if(uType==38){
      // Init c_iter au premier passage
      float cx=(iterCount<0.5)?C.x:px;
      float cy=(iterCount<0.5)?C.y:py;
      nx=x2-y2+cx;
      ny=2.*x*y+cy;
      // c_iter = c_iter/2 + z_nouveau
      px=cx*0.5+nx;
      py=cy*0.5+ny;
    }
    else{vec2 zp=cpow(vec2(x,y),1.5);nx=zp.x+C.x;ny=zp.y+C.y;}
    x=nx;y=ny;x2=x*x;y2=y*y;iterCount+=1.;
  }
  // Gradient of |z| with respect to screen-world coordinates: J^T * z/|z|.
  vec2 radial=vec2(x,y)/max(length(vec2(x,y)),1e-20);
  vec2 gradient=vec2(dot(J[0],radial),dot(J[1],radial));
  dx=gradient.x;dy=gradient.y;
  out_dz=gradient;
  if(uType==4||uType==21){
    vec2 pf=vec2(x,y);float root=0.;
    if(uType==4){
      float best2=1e9;
      for(int ri=0;ri<12;ri++){
        if(float(ri)>=uNewtonN) break;
        float a=6.28318530718*float(ri)/uNewtonN;
        float d=length(pf-vec2(cos(a),sin(a)));
        if(d<best2){best2=d;root=float(ri)/max(uNewtonN,1.);}
      }
    }
    else if(uType==21){float d0=length(pf-vec2(1.,0.));float d1=length(pf-vec2(-1.,0.));float d2=length(pf-vec2(0.,1.));float d3=length(pf-vec2(0.,-1.));float mi=min(min(d0,d1),min(d2,d3));root=(d0<=mi)?0.:(d1<=mi)?0.25:(d2<=mi)?0.5:0.75;}
    float speed=clamp(1.-iterCount/fMax,0.,1.);
    return vec4(clamp(root*0.88+speed*0.10+0.01,0.001,0.999),0.,0.,1e9);
  }
  float dm=sqrt(dx*dx+dy*dy);
  float deVal=(dm>0.&&(ex2+ey2)>0.)?sqrt(ex2+ey2)*log(ex2+ey2)/(2.*dm):0.;
  if(escaped<0.)return vec4(-1.,deVal,0.,trapMin);
  float sl=log(log(ex2+ey2)/log(65536.))/log((uType==0||uType==61||uType==62)?2.:(uType==22?1.5:(uType==60?3.:max(uExp,1.01))));
  float smoothT=(escaped+1.-sl)/64.; // wrapped at colouring time
  return vec4(smoothT,deVal,(iterCount>0.)?stripeAcc/iterCount:0.,trapMin);
}
uniform vec2 uJit; // sub-pixel offset (anti-aliasing at rest)
void main(){
  float aspect=uRes.x/uRes.y;
  vec2 uv=((gl_FragCoord.xy+uJit)/uRes-.5)*vec2(1.,1./aspect);
  vec2 wpos=vec2(worldX(uv.x*uScale),worldY(uv.y*uScale));
  // ── Bitwise fractals: direct rendering, no iteration ──
  // ── Apollonian Gasket (id:45) ─────────────────────────────
  if(uType==45){
    // Inversive IFS: 4 generator circles
    // Measure the minimum distance to generator circles after N inversions
    vec2 p=wpos;
    float scale45=1.0;
    float minDist=1e9;
    for(int i=0;i<80;i++){
      // Symmetry: fold space onto the fundamental domain
      p=abs(p);
      // Spherical inversion inside the unit circle
      float r2=dot(p,p);
      if(r2<1e-10) break;
      p/=r2; scale45/=r2;
      // Translation toward the generator circle
      p-=vec2(1.0,0.0);
      // Distance to the current circle
      float d=abs(length(p)-0.5)*scale45;
      if(d<minDist) minDist=d;
      // Autre inversion
      p=abs(p);
      r2=dot(p,p);
      if(r2<1e-10) break;
      p/=r2; scale45/=r2;
      p-=vec2(0.5,0.866025);
      d=abs(length(p)-0.5)*scale45;
      if(d<minDist) minDist=d;
    }
    float t=clamp(1.0-minDist*8.0,0.0,1.0);
    float glow=exp(-minDist*20.0)*0.4;
    vec3 col=pal(t*0.7+glow);
    col+=vec3(glow)*0.6;
    fragColor=vec4(clamp(col,0.,1.),1.);
    return;
  }
  if(uType==29||uType==30){
    // Correct approach: fixed integer coordinates, not adapted to zoom.
    // Set 512 cells per world unit. The engine's natural zoom
    // enlarges cells and reveals the fractal hierarchy level by level.
    // Symmetry: abs() centers the pattern on the origin.
    float CELLS = 512.0;
    float xi = floor(abs(wpos.x) * CELLS);
    float yi = floor(abs(wpos.y) * CELLS);
    // Limit values to avoid float precision artifacts
    xi = mod(xi, 1048576.0);
    yi = mod(yi, 1048576.0);
    float v;
    if(uType==29){
      // AND: Sierpinski — black when AND==0, colored otherwise
      float a = fbitAnd(xi, yi);
      if(a < 0.5){ fragColor=vec4(0.,0.,0.,1.); return; }
      // Highest-bit height -> color by hierarchy level
      float level = 0.0;
      float tmp = a;
      for(int b=0;b<20;b++){ if(tmp<1.0) break; tmp=floor(tmp*0.5); level+=1.0; }
      v = level / 20.0;
    } else {
      // XOR: fractal checkerboard — mod(XOR,2) gives the base checkerboard,
      // but color by bit level to make recursion visible
      float x2 = fbitXor(xi, yi);
      float level = 0.0;
      float tmp = x2 + 1.0;
      for(int b=0;b<20;b++){ if(tmp<1.0) break; tmp=floor(tmp*0.5); level+=1.0; }
      v = level / 20.0;
    }
    fragColor=vec4(clamp(pal(v),0.,1.),1.);
    return;
  }
  vec2 C,Z;
  if(uType==1||uType==7||uType==13||uType==18||uType==22||uType==32||uType==61){C=uJulia;Z=wpos;}
  else if(uType==4){C=wpos;Z=wpos;}
  else if(uType==60){C=wpos;Z=cpow(wpos,1./6.);}   // McMullen: start on a critical point, z^6 = lambda
  else if(uType==62){C=wpos;Z=vec2(1.,0.);}         // Tetration: c^c^c..., starting from 1
  else{C=wpos;Z=vec2(0.);}
  if(uType==0){
    // Main cardioid and period-2 bulb: known interior, no need to iterate.
    float q=(C.x-.25)*(C.x-.25)+C.y*C.y;
    if(q*(q+(C.x-.25))<.25*C.y*C.y||(C.x+1.)*(C.x+1.)+C.y*C.y<.0625){fragColor=(uDataOut==1)?vec4(-1.,0.,0.,0.):vec4(0.,0.,0.,1.);fragData=vec4(0.);return;}
  }
  vec2 dz;vec4 res=iterate2(C,Z,dz);
  float t=res.x,de=res.y,stripe=res.z,trap=res.w;
  if(uDataOut==1){fragColor=vec4(t,de,stripe,trap);fragData=vec4(dz/(length(dz)+1e-10),0.,0.);return;}
  fragColor=shadeT(t,de,stripe,trap,dz);
}`;

// Perturbation shader — deep zoom via reference orbit + per-pixel delta
const FS_PERTURB=`#version 300 es
precision highp float;
layout(location=0) out vec4 fragColor;
layout(location=1) out vec4 fragData;
uniform int uDataOut; // 1: write iteration data (split rendering) instead of a colour
uniform vec2 uRes;uniform float uScaleF;uniform vec2 uDcOffset;
uniform int uMaxIter,uRefLen;uniform sampler2D uOrbit;
uniform int uJuliaMode;uniform vec2 uJuliaC;uniform float uPrevK;
uniform sampler2D uBlaAB,uBlaR;uniform int uBlaLevels,uBlaN,uUseBla;
uniform float uExp;
uniform int uPal;uniform float uPalShift,uPalCyc;uniform vec3 uCP0,uCP1,uCP2,uCP3,uCP4;uniform float uCPS1,uCPS2,uCPS3;
uniform int uDoNormal;uniform float uNHeight,uNAngle,uNElev,uNSpec,uEps;
uniform int uDoDE;uniform float uDEThick;
uniform int uDoTrap,uTrapType;uniform float uTrapInt,uTrapRad;
uniform int uDoStripe;uniform float uStripeF,uStripeM;
${GLSL_PAL}
${GLSL_SHADE}
vec2 cpow(vec2 z,float n){float r=length(z);if(r<1e-10)return vec2(0.);float a=atan(z.y,z.x);return pow(r,n)*vec2(cos(a*n),sin(a*n));}
vec2 cmul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
#ifndef IEXP
#define IEXP 2
#endif
// PFORM: 0 = z^d+c (Mandelbrot, Multibrot, Julia), 1 = Burning Ship,
// 2 = Celtic, 3 = Perpendicular, 4 = Buffalo (all degree 2, with abs()),
// 5 = Multicorn / Tricorn (conj(z)^2+c: not analytic either, same machinery),
// 6 = Lambda (c*z*(1-z), analytic, Julia-type),
// 7 = Phoenix / Manowar (z^2+c+k*previous z), 8 = Spider (z^2+c_n, c_n+1=c_n/2+z).
// 7 and 8 carry a second variable: they cannot rebase onto the start of the
// reference, so they switch to direct iteration once the delta is large.
#ifndef PFORM
#define PFORM 0
#endif
#define ABSF (PFORM>=1&&PFORM<=5)
${GLSL_IPOW}
// |c+d| - |c| without cancellation (exact case analysis on the signs).
float diffabs(float c,float d){float cd=c+d;if(c>=0.)return cd>=0.?d:-d-2.*c;return cd>0.?d+2.*c:-d;}
const int ORBW=1024;
vec2 orb(int i){return texelFetch(uOrbit,ivec2(i%ORBW,i/ORBW),0).xy;}
// Bilinear approximation table (see BLA in the script): level k skips
// BLA_MIN<<k iterations from reference index m; its texel is k*uBlaN+m.
#define BLA_MIN 8
float blaR(int k,int m){int i=k*uBlaN+m;return texelFetch(uBlaR,ivec2(i%ORBW,i/ORBW),0).r;}
vec4 blaAB(int k,int m){int i=k*uBlaN+m;return texelFetch(uBlaAB,ivec2(i%ORBW,i/ORBW),0);}
vec4 perturbIter2(vec2 dc,out vec2 out_dez){
// Julia mode: the reference orbit starts at the view centre, the pixel offset is
// the initial delta and nothing is added per step. Once the delta is no longer
// small (or the reference is exhausted) the pixel is iterated directly (z^2+c),
// which is exact in float32 from that point on.
bool jul=(uJuliaMode==1);bool direct=false;
vec2 e=jul?dc:vec2(0.);vec2 add=jul?vec2(0.):dc;float dOne=jul?0.:1.;vec2 Zc=vec2(0.);
float stripeAcc=0.,trapMin=1e9,iterCount=0.,escaped=-1.,ex2=0.,ey2=0.;
float fMax=float(uMaxIter);float dex=1.,dey=0.;
vec2 ep=vec2(0.),sf=add,cr=vec2(0.); // delta of the previous z (7); delta of c_n and reference c_n (8)
#if ABSF
mat2 Jm=jul?mat2(1.):mat2(0.); // full Jacobian: these maps are not complex-analytic
#endif
int m=0,it=0,blaWait=0; // it: iteration number (a BLA step advances it by many)
for(int pass=0;pass<12000;pass++){
  if(it>=uMaxIter)break;
  vec2 Zn=direct?vec2(0.):orb(m);vec2 Z=Zn+e;
  // Rebasing (Zhuoran) : repart de l'origine de l'orbite quand |Z|<|e|
  // ou quand l'orbite de référence est épuisée -> ni glitch ni pixels noirs.
#if PFORM>=7
#if PFORM==8
  if(!direct)cr=(m==0)?orb(1):.5*cr+Zn; // c_n of the reference (c_0 = Z_1)
#endif
  if(!direct&&(m>=uRefLen-1||(dot(Z,Z)<dot(e,e)&&dot(e,e)>1e-6))){
    // from here on the pixel is iterated directly, with its full state
#if PFORM==7
    ep=(m>0?orb(m-1):vec2(0.))+ep;add=jul?uJuliaC:orb(1)+dc;
#else
    sf=cr+sf;
#endif
    e=Z;direct=true;Zn=vec2(0.);
  }
#else
  if(!direct&&(m>=uRefLen-1||dot(Z,Z)<dot(e,e))){
    e=Z;
    if(jul){direct=true;Zn=vec2(0.);
#if PFORM!=6
      add=uJuliaC;
#endif
    }
    else{m=0;Zn=orb(0);}
  }
#endif
  Zc=Z;
  float r2=dot(Z,Z);
  if(r2>65536.){escaped=float(it);ex2=Z.x*Z.x;ey2=Z.y*Z.y;break;}
#if PFORM==0
  // While the delta is tiny compared with the reference orbit, its square is
  // below float precision and 2^k iterations reduce to e' = A*e + B*dc.
  // The derivative follows the same linear map. The validity radius decreases
  // with the level, so the longest valid skip is found by bisection.
  if(uUseBla==1&&!direct){
    if(blaWait>0)blaWait--;
    else{
      int room=min(uRefLen-1-m,uMaxIter-it);
      float ae=max(abs(e.x),abs(e.y));
      if(room>=BLA_MIN&&ae<blaR(0,m)){
        int lo=0,hi=uBlaLevels-1;
        for(int s=0;s<5;s++){
          if(lo>=hi)break;
          int mid=(lo+hi+1)/2;
          if((BLA_MIN<<mid)<=room&&ae<blaR(mid,m))lo=mid;else hi=mid-1;
        }
        vec4 ab=blaAB(lo,m);
        vec2 ne=cmul(ab.xy,e)+cmul(ab.zw,add);
        vec2 nd=cmul(ab.xy,vec2(dex,dey))+ab.zw*dOne;
        e=ne;dex=nd.x;dey=nd.y;
        int len=BLA_MIN<<lo;
        m+=len;it+=len;iterCount+=float(len);
        continue;
      }
      blaWait=3; // not applicable here: look again in a few iterations
    }
  }
#endif
    if(uDoStripe==1)stripeAcc+=.5+.5*sin(uStripeF*atan(Z.y,Z.x));
    if(uDoTrap==1){float d;float ax=abs(Z.x),ay=abs(Z.y);if(uTrapType==0)d=abs(sqrt(r2)-uTrapRad);else if(uTrapType==1)d=min(ax,ay);else if(uTrapType==2)d=sqrt(r2);else d=max(ax,ay);if(d<trapMin)trapMin=d;}
    // Derivative for distance estimation and normal map: dz' = d*z^(d-1)*dz + 1
    // (the exponent d = IEXP is a compile-time constant: one program per exponent)
#if ABSF
    {
      float x=Z.x,y=Z.y;mat2 A;
#if PFORM==1
      float sxy=sign(x*y);A=mat2(2.*x,2.*sxy*y,-2.*y,2.*sxy*x);
#elif PFORM==2
      float s=sign(x*x-y*y);A=mat2(2.*s*x,2.*y,-2.*s*y,2.*x);
#elif PFORM==3
      float s=sign(x*x-y*y);A=mat2(2.*s*x,-2.*y,-2.*s*y,-2.*x);
#elif PFORM==5
      A=mat2(2.*x,-2.*y,-2.*y,-2.*x);
#else
      float sxy=sign(x*y);A=mat2(2.*x-sign(x),2.*sxy*y,-2.*y,2.*sxy*x-sign(y));
#endif
      Jm=A*Jm+mat2(dOne);
    }
#elif IEXP==2
    {float ndex=2.*(Z.x*dex-Z.y*dey)+dOne;float ndey=2.*(Z.x*dey+Z.y*dex);dex=ndex;dey=ndey;}
#else
    {vec2 nd=float(IEXP)*cmul(zpw1(Z),vec2(dex,dey))+vec2(dOne,0.);dex=nd.x;dey=nd.y;}
#endif
    // Perturbation: e_{n+1} = (Z+e)^d - Z^d + dc
    // Expanded via binomial theorem to avoid catastrophic cancellation
#if ABSF
    {
      // abs() family: (Z+e)^2 - Z^2 expanded, abs() differences via diffabs
      float X=Zn.x,Y=Zn.y,a=e.x,b=e.y;
      float re=(2.*X+a)*a-(2.*Y+b)*b;
      float dxy=X*b+a*Y+a*b;           // (X+a)(Y+b) - XY
#if PFORM==1
      e=vec2(re,2.*diffabs(X*Y,dxy))+add;
#elif PFORM==2
      e=vec2(diffabs(X*X-Y*Y,re),2.*dxy)+add;
#elif PFORM==3
      e=vec2(diffabs(X*X-Y*Y,re),-2.*dxy)+add;
#elif PFORM==5
      e=vec2(re,-2.*dxy)+add;
#else
      e=vec2(re-diffabs(X,a),2.*diffabs(X*Y,dxy)-diffabs(Y,b))+add;
#endif
    }
#elif PFORM==7
    {vec2 en=cmul(2.*Zn+e,e)+add+uPrevK*ep;ep=e;e=en;}
#elif PFORM==8
    {e=cmul(2.*Zn+e,e)+sf;sf=.5*sf+e;}
#elif PFORM==6
    // Lambda: c*((Z+e)(1-Z-e) - Z(1-Z)) = c*e*(1-2Z-e)
    e=cmul(uJuliaC,cmul(e,vec2(1.,0.)-2.*Zn-e));
#elif IEXP==2
    {
      float ex0=e.x,ey0=e.y;
      float rx=2.*Zn.x;
      float ry=2.*Zn.y;
      e=vec2(rx*ex0-ry*ey0+ex0*ex0-ey0*ey0+add.x,
             rx*ey0+ry*ex0+2.*ex0*ey0+add.y);
    }
#elif IEXP==3
    {
      vec2 Z2=cmul(Zn,Zn);
      vec2 Ze=cmul(Zn,e);
      vec2 e2=cmul(e,e);
      vec2 e3=cmul(e2,e);
      e=3.*cmul(Z2,e)+3.*cmul(Ze,e)+e3+add;
    }
#elif IEXP==4
    {
      vec2 Z2=cmul(Zn,Zn);vec2 Z3=cmul(Z2,Zn);
      vec2 e2=cmul(e,e);vec2 e3=cmul(e2,e);vec2 e4=cmul(e3,e);
      e=4.*cmul(Z3,e)+6.*cmul(Z2,e2)+4.*cmul(Zn,e3)+e4+add;
    }
#elif IEXP==5
    {
      vec2 Z2=cmul(Zn,Zn);vec2 Z3=cmul(Z2,Zn);vec2 Z4=cmul(Z3,Zn);
      vec2 e2=cmul(e,e);vec2 e3=cmul(e2,e);vec2 e4=cmul(e3,e);vec2 e5=cmul(e4,e);
      e=5.*cmul(Z4,e)+10.*cmul(Z3,e2)+10.*cmul(Z2,e3)+5.*cmul(Zn,e4)+e5+add;
    }
#else
    {
      // Integer d (6..8): exact binomial expansion (Z+e)^d - Z^d, no cancellation
      const int d=IEXP;vec2 acc=vec2(0.);vec2 ek=e;float bin=float(d);
      for(int k=1;k<=d;k++){
        vec2 zp=vec2(1.,0.);
        for(int j=0;j<d-k;j++){zp=cmul(zp,Zn);}
        acc+=bin*cmul(zp,ek);ek=cmul(ek,e);bin=bin*float(d-k)/float(k+1);
      }
      e=acc+add;
    }
#endif
    m++;it++;
    iterCount+=1.;
  }
  vec2 radial=vec2(sqrt(ex2),sqrt(ey2));
  // Keep the signed escape point; squares alone lose quadrant information.
  vec2 escapeZ=Zc;
  radial=escapeZ/max(length(escapeZ),1e-20);
  out_dez=vec2(dex*radial.x+dey*radial.y,-dey*radial.x+dex*radial.y);
#if ABSF
  // Gradient of |z|: J^T * z/|z| (same as the standard shader)
  out_dez=vec2(dot(Jm[0],radial),dot(Jm[1],radial));dex=out_dez.x;dey=out_dez.y;
#endif
  float dm=sqrt(dex*dex+dey*dey);float deVal=(dm>0.&&(ex2+ey2)>0.)?sqrt(ex2+ey2)*log(ex2+ey2)/(2.*dm):0.;
  if(escaped<0.)return vec4(-1.,deVal,0.,trapMin);
  float sl=log(log(ex2+ey2)/log(65536.))/log(max(uExp,1.01));
  float smoothT=(escaped+1.-sl)/64.; // wrapped at colouring time
  return vec4(smoothT,deVal,(iterCount>0.)?stripeAcc/iterCount:0.,trapMin);
}
uniform vec2 uJit; // sub-pixel offset (anti-aliasing at rest)
void main(){
  float aspect=uRes.x/uRes.y;
  vec2 uv=((gl_FragCoord.xy+uJit)/uRes-.5)*vec2(1.,1./aspect);
  vec2 dc=uDcOffset+uv*uScaleF;vec2 dez;
  vec4 res=perturbIter2(dc,dez);
  float t=res.x,de=res.y,stripe=res.z,trap=res.w;
  if(uDataOut==1){fragColor=vec4(t,de,stripe,trap);fragData=vec4(dez/(length(dez)+1e-10),0.,0.);return;}
  fragColor=shadeT(t,de,stripe,trap,dez);
}`;

// Compile shaders and bind quad geometry
function mkShader(t,s){const sh=gl.createShader(t);gl.shaderSource(sh,s);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))console.error('Shader:',gl.getShaderInfoLog(sh));return sh;}
function mkProg(fs){const p=gl.createProgram();gl.attachShader(p,mkShader(gl.VERTEX_SHADER,VS));gl.attachShader(p,mkShader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))console.error('Link:',gl.getProgramInfoLog(p));return p;}
const EFF=['uColScale','uColOff','uExp','uNewtonN','uPal','uPalShift','uPalCyc','uDoNormal','uNHeight','uNAngle','uNElev','uNSpec','uEps','uDoDE','uDEThick','uDoTrap','uTrapType','uTrapInt','uTrapRad','uDoStripe','uStripeF','uStripeM'];
// Programs are compiled lazily, one specialized program per fractal type
// (FTYPE is a compile-time constant, so the driver drops every other branch).
// Nothing is compiled at load time: the home screen stays responsive.
const STD_UNIFORMS=['uRes','uJit','uDataOut','uChi','uClo','uScale','uMaxIter','uType','uJulia','uPhoenixP','uCP0','uCP1','uCP2','uCP3','uCP4','uCPS1','uCPS2','uCPS3',...EFF];
const PT_UNIFORMS=['uRes','uJit','uDataOut','uScaleF','uDcOffset','uMaxIter','uRefLen','uOrbit','uJuliaMode','uJuliaC','uPrevK','uBlaAB','uBlaR','uBlaLevels','uBlaN','uUseBla','uCP0','uCP1','uCP2','uCP3','uCP4','uCPS1','uCPS2','uCPS3',...EFF];
let progStd=null,progPerturb=null,vbuf=null,USTD={},UPT={};
const GLProgs={std:new Map(),pt:new Map()};
// Integer exponent (2..8) baked into the program, or 0 when the generic cpow path is needed.
const IEXP_TYPES=new Set([1,2,3,8,10,32]);
function stdIExp(ftype,st=state){
  if(ftype===0)return 2;
  if(!IEXP_TYPES.has(ftype))return 0;
  const e=(ftype===3&&!st.fracExp)?2:+st.fracExp,r=Math.round(e);
  return(Math.abs(e-r)<1e-6&&r>=2&&r<=8)?r:0;
}
function ptIExp(st=state){const r=(st.ftype===10||st.ftype===1)?Math.round(st.fracExp||2):2;return Math.max(2,Math.min(8,r));}
// abs() family handled by perturbation (degree 2): fractal type -> PFORM
const ABS_PFORM={2:1,8:2,11:3,6:4,3:5,32:1,13:6,7:7,37:7,38:8}; // 3 = Multicorn, 32 = Burning Ship Julia, 13 = Lambda, 7 = Phoenix, 37 = Manowar, 38 = Spider
// Julia-type perturbation: the orbit starts at the view centre, c is a constant.
function ptJulia(st=state){return st.ftype===1||st.ftype===32||st.ftype===13||st.ftype===7;}
// Weight of the previous z in the recurrence (Phoenix: its parameter; Manowar: 1).
function ptPrevK(st=state){return st.ftype===7?Math.fround(st.phoenixP):1;}
function ptPForm(st=state){return ABS_PFORM[st.ftype]||0;}
function stdSource(ftype,iexp=stdIExp(ftype)){return FS_STD.replace('#version 300 es\n','#version 300 es\n#define FTYPE '+(ftype|0)+'\n'+(iexp?'#define IEXP '+(iexp|0)+'\n':''));}
function ptSource(iexp=ptIExp(),pform=ptPForm()){return FS_PERTURB.replace('#version 300 es\n','#version 300 es\n#define IEXP '+(iexp|0)+'\n#define PFORM '+(pform|0)+'\n');}
function startProg(fs){
  // Submit compile + link without querying status: in Chrome/ANGLE (and with
  // KHR_parallel_shader_compile) this does not block the main thread.
  const p=gl.createProgram();
  const vs=gl.createShader(gl.VERTEX_SHADER);gl.shaderSource(vs,VS);gl.compileShader(vs);
  const f=gl.createShader(gl.FRAGMENT_SHADER);gl.shaderSource(f,fs);gl.compileShader(f);
  gl.attachShader(p,vs);gl.attachShader(p,f);gl.linkProgram(p);
  p._shaders=[vs,f];
  return p;
}
function finishProg(p){
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
    (p._shaders||[]).forEach(s=>{if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))console.error('Shader:',gl.getShaderInfoLog(s));});
    console.error('Link:',gl.getProgramInfoLog(p));
  }
}
function ensureQuad(){
  if(!vbuf){vbuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vbuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);}
  else gl.bindBuffer(gl.ARRAY_BUFFER,vbuf);
}
function ensureStdProgram(ftype=state.ftype,iexp=stdIExp(ftype)){
  if(!gl)return null;
  ensureQuad();
  const key=ftype*16+iexp;
  let e=GLProgs.std.get(key);
  if(!e){e={p:startProg(stdSource(ftype,iexp)),U:null};GLProgs.std.set(key,e);}
  if(!e.U){finishProg(e.p);e.U=getU(e.p,STD_UNIFORMS);}
  progStd=e.p;USTD=e.U;
  return e;
}
function ensurePerturbProgram(iexp=ptIExp(),pform=ptPForm()){
  if(!gl)return null;
  ensureQuad();
  const key=iexp*8+pform;
  let e=GLProgs.pt.get(key);
  if(!e){e={p:startProg(ptSource(iexp,pform)),U:null};GLProgs.pt.set(key,e);}
  if(!e.U){finishProg(e.p);e.U=getU(e.p,PT_UNIFORMS);}
  progPerturb=e.p;UPT=e.U;
  return e;
}
// Pre-submit compilation while the user is still on the home screen.
function warmGLPrograms(types=[state.ftype,0]){
  if(!gl||glLost)return;
  try{
    gl.getExtension('KHR_parallel_shader_compile');
    ensureQuad();
    for(const ft of types){
      if(isFractal3D(ft)||isCpuFractal(ft))continue;
      const ie=stdIExp(ft),key=ft*16+ie;
      if(GLProgs.std.has(key))continue;
      GLProgs.std.set(key,{p:startProg(stdSource(ft,ie)),U:null});
    }
    if(!GLProgs.pt.has(16)&&!runtimeProfile.disablePerturbation)GLProgs.pt.set(16,{p:startProg(ptSource(2,0)),U:null});
  }catch(e){console.warn('warmGLPrograms',e);}
}
function bindQuad(p){if(!gl||!p)return;const a=gl.getAttribLocation(p,'p');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);}
function getU(p,ns){const o={};if(!gl||!p)return o;ns.forEach(n=>o[n]=gl.getUniformLocation(p,n));return o;}

// ── Offscreen render target ─────────────────────────────────────────
// The fractal is drawn into a full-size texture, possibly in a smaller
// sub-rectangle while the user interacts (dynamic resolution), then blitted
// to the canvas. No canvas re-allocation per gesture, and the last frame
// stays readable (exports, thumbnails, transitions) without
// preserveDrawingBuffer.
const mainRT={fbo:null,tex:null,w:0,h:0,lastW:0,lastH:0};
function rtObjEnsure(rt,W,H){
  if(!gl||!gl.blitFramebuffer)return false;
  if(rt.fbo&&rt.w===W&&rt.h===H)return true;
  if(!rt.tex)rt.tex=gl.createTexture();
  if(!rt.fbo)rt.fbo=gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D,rt.tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,rt.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,rt.tex,0);
  const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  if(!ok){try{gl.deleteFramebuffer(rt.fbo);gl.deleteTexture(rt.tex);}catch(e){}rt.fbo=null;rt.tex=null;rt.w=rt.h=0;return false;}
  rt.w=W;rt.h=H;rt.lastW=rt.lastH=0;
  return true;
}
function rtEnsure(W,H){return rtObjEnsure(mainRT,W,H);}
// Final images whose estimated cost exceeds the budget are rendered in
// horizontal bands of ~BAND_MS each, one band per animation frame, waiting
// for the GPU after each one: whatever the machine, the GPU never receives
// more than ~BAND_MS of work at once (no freeze, no context loss), and the
// depth of the final image is never capped by the machine class.
const BAND_MS=35;
const finalRT={fbo:null,tex:null,w:0,h:0,lastW:0,lastH:0};
let displayRT=mainRT; // render target holding the image currently on screen
const bandJob={gen:0,active:null};

// ── Split rendering: iteration data, then colour ─────────────────────
// Final frames are computed in two passes: the fractal shader writes its
// iteration data (smooth count, distance, stripes, trap, normal direction)
// into float textures, then a light colour pass turns it into pixels. The
// data of the last final frame is kept, so changing the palette, its shift
// or cycles, or the lighting only reruns the colour pass: instant, even on
// deep views. Without renderable float textures, the single pass is used.
const Split={ok:null,fbo:null,t0:null,t1:null,w:0,h:0,prog:null,U:null,key:null,frameKey:null};
const SPLIT_DIRECT_TYPES=new Set([29,30,45]); // colour computed directly by the shader
const SPLIT_MAX_BYTES=128*1024*1024;
const FS_COLOR=`#version 300 es
precision highp float;
out vec4 fragColor;
uniform int uPal;uniform float uPalShift,uPalCyc;uniform vec3 uCP0,uCP1,uCP2,uCP3,uCP4;uniform float uCPS1,uCPS2,uCPS3;
uniform int uDoNormal;uniform float uNHeight,uNAngle,uNElev,uNSpec,uEps;
uniform int uDoDE;uniform float uDEThick;
uniform int uDoTrap,uTrapType;uniform float uTrapInt,uTrapRad;
uniform int uDoStripe;uniform float uStripeF,uStripeM;
uniform sampler2D uD0,uD1;
${GLSL_PAL}
${GLSL_SHADE}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 a=texelFetch(uD0,p,0);vec4 b=texelFetch(uD1,p,0);
  fragColor=shadeT(a.x,a.y,a.z,a.w,b.xy);
}`;
function splitReset(){
  Split.ok=null;Split.fbo=null;Split.t0=null;Split.t1=null;Split.w=Split.h=0;
  Split.prog=null;Split.U=null;Split.key=null;Split.frameKey=null;
}
function splitEnsure(W,H){
  if(Split.fbo&&Split.w===W&&Split.h===H)return true;
  try{
    const mk=(tex,ifmt,type)=>{
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,ifmt,W,H,0,gl.RGBA,type,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    };
    if(!Split.t0)Split.t0=gl.createTexture();
    if(!Split.t1)Split.t1=gl.createTexture();
    if(!Split.fbo)Split.fbo=gl.createFramebuffer();
    mk(Split.t0,gl.RGBA32F,gl.FLOAT);     // smooth count, distance, stripes, trap: exact
    mk(Split.t1,gl.RGBA16F,gl.HALF_FLOAT); // normal direction
    gl.bindFramebuffer(gl.FRAMEBUFFER,Split.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,Split.t0,0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,Split.t1,0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(!ok){try{gl.deleteFramebuffer(Split.fbo);gl.deleteTexture(Split.t0);gl.deleteTexture(Split.t1);}catch(e){}splitReset();Split.ok=false;return false;}
  }catch(e){console.warn('splitEnsure',e);splitReset();Split.ok=false;return false;}
  Split.w=W;Split.h=H;Split.key=null;Split.frameKey=null;
  return true;
}
function splitUsable(kind,W,H){
  if(kind!=='std'&&kind!=='pt')return false;
  if(!gl||glLost||runtimeProfile.name==='legacy'||SPLIT_DIRECT_TYPES.has(state.ftype))return false;
  if(W*H*24>SPLIT_MAX_BYTES)return false;
  if(Split.ok===null){try{Split.ok=!!gl.getExtension('EXT_color_buffer_float');}catch(e){Split.ok=false;}}
  return !!Split.ok&&splitEnsure(W,H);
}
// Everything the iteration data depends on.
function splitIterKey(kind,W,H,iters){
  const s=state;
  return [kind,W,H,iters,String(s.cx),String(s.cy),s.scale,s.ftype,s.jre,s.jim,s.phoenixP,s.fracExp,s.newtonDegree,
    s.doNormal,s.doDE,s.doTrap,s.trapType,s.trapRad,s.doStripe,s.stripeF,s.quality,
    supportsDerivativeEffects(),kind==='pt'?perturb.genID:0].join('|');
}
// Everything the colour pass depends on (besides the data).
function splitColorKey(){
  const s=state;
  return [ColorAuto.scale,ColorAuto.off,s.palette,s.palShift,s.palCycles,s.nHeight,s.nAngle,s.nElev,s.nSpec,s.deThick,s.trapInt,s.stripeM,
    s.palette===8?JSON.stringify([s.customPalette,s.customPalPos]):''].join('|');
}
// ── Colour density adapted to the view ───────────────────────────────
// The palette normally repeats every 64 iterations. In deep zoom a view can
// span hundreds of iterations, which shows as dozens of colour cycles, i.e.
// coloured noise. After each final frame, the spread of smooth iteration
// counts is measured on the stored data (a few rows only); when it is wide,
// the palette is stretched to about 2.5 cycles across the view and anchored
// on its outer regions. Narrow spreads (all shallow views) keep the classic
// mapping exactly. Changes fade in over ~0.5 s through the colour pass.
// Off by default: it changes the look of existing views (darker backgrounds).
const ColorAuto={enabled:false,scale:1,off:0,animating:false,raf:0,KEY:'fractal.autoColor'};
try{ColorAuto.enabled=localStorage.getItem(ColorAuto.KEY)==='1';}catch(e){}
function colorAutoTarget(){
  if(!ColorAuto.enabled||!Split.key||!Split.fbo)return{scale:1,off:0};
  const W=Split.w,H=Split.h,rows=Math.min(48,H),vals=[];
  const buf=new Float32Array(W*4);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,Split.fbo);gl.readBuffer(gl.COLOR_ATTACHMENT0);
  for(let r=0;r<rows;r++){
    const y=Math.min(H-1,Math.floor((r+0.5)*H/rows));
    gl.readPixels(0,y,W,1,gl.RGBA,gl.FLOAT,buf);
    for(let x=0;x<W;x+=2){const t=buf[x*4];if(t>=0&&isFinite(t))vals.push(t);}
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
  if(vals.length<Math.max(50,rows*W/2*0.01))return{scale:ColorAuto.scale,off:ColorAuto.off}; // almost all interior: keep
  vals.sort((a,b)=>a-b);
  const q=f=>vals[Math.min(vals.length-1,Math.floor(f*(vals.length-1)))];
  const p10=q(0.10),p90=q(0.90);
  const spread=(p90-p10)*64;                 // iterations
  const period=Math.max(64,spread/2.5);      // iterations per palette cycle
  const w=Math.max(0,Math.min(1,(period-64)/64)); // 0 at the threshold: continuous with the classic mapping
  return{scale:64/period,off:p10*w};
}
function colorAutoUpdate(){
  if(!gl||glLost)return;
  let tg;try{tg=colorAutoTarget();}catch(e){console.warn('colorAuto',e);return;}
  const s0=ColorAuto.scale,o0=ColorAuto.off;
  // Ignore changes too small to see (avoids needless recolouring).
  if(Math.abs(Math.log(tg.scale/s0))<0.02&&Math.abs((tg.off-o0)*tg.scale)<0.01)return;
  cancelAnimationFrame(ColorAuto.raf);
  const t0=performance.now(),D=450;
  ColorAuto.animating=true;
  const step=()=>{
    const k=Math.min(1,(performance.now()-t0)/D),e=k*k*(3-2*k);
    ColorAuto.scale=Math.exp(Math.log(s0)+(Math.log(tg.scale)-Math.log(s0))*e);
    ColorAuto.off=o0+(tg.off-o0)*e;
    if(k>=1){ColorAuto.scale=tg.scale;ColorAuto.off=tg.off;ColorAuto.animating=false;}
    requestRender();
    if(k<1)ColorAuto.raf=requestAnimationFrame(step);
  };
  ColorAuto.raf=requestAnimationFrame(step);
}
function colorAutoSchedule(){setTimeout(colorAutoUpdate,0);}
function splitScissor(W,H,y0,y1){
  if(y0>0||y1<H){gl.enable(gl.SCISSOR_TEST);gl.scissor(0,y0,W,y1-y0);}else gl.disable(gl.SCISSOR_TEST);
}
function splitDataPass(kind,W,H,iters,y0,y1){
  gl.bindFramebuffer(gl.FRAMEBUFFER,Split.fbo);gl.viewport(0,0,W,H);gl.disable(gl.BLEND);
  splitScissor(W,H,y0,y1);
  fracSetup(kind,W,H,iters);
  const U=kind==='pt'?UPT:USTD;
  gl.uniform1i(U.uDataOut,1);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.uniform1i(U.uDataOut,0);
}
function splitColorPass(fbo,W,H,y0,y1){
  if(!Split.prog){Split.prog=mkProg(FS_COLOR);Split.U=getU(Split.prog,['uD0','uD1',...EFF]);}
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,W,H);
  splitScissor(W,H,y0,y1);
  gl.useProgram(Split.prog);ensureQuad();bindQuad(Split.prog);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,Split.t0);
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,Split.t1);
  gl.activeTexture(gl.TEXTURE0);
  gl.uniform1i(Split.U.uD0,1);gl.uniform1i(Split.U.uD1,2);
  setEffU(Split.U,W);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.disable(gl.SCISSOR_TEST);
}
function splitPresent(rt,W,H){
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,rt.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
  gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
// Handles a render request from the stored data when possible. Returns true
// when nothing else has to be drawn.
function splitTryReuse(kind,W,H,iters,inter){
  if(!Split.key||!Split.ok||!gl||glLost)return false;
  if(Split.key!==splitIterKey(kind,W,H,iters))return false;
  const ck=splitColorKey();
  try{
    if(Split.frameKey===Split.key+'#'+ck){
      // The very same picture is already on screen (or being refined).
      if(!displayRT||!displayRT.fbo||displayRT.lastW!==W||displayRT.lastH!==H)return false;
      splitPresent(displayRT,W,H);
      if(!inter&&!aaJob.active&&displayRT!==aaOutRT){bandJob.gen++;bandJob.active=null;reprojCapture();aaStart(kind,W,H,iters);}
      return true;
    }
    // Only colours changed: recolour the stored data (instant).
    if(!rtEnsure(W,H))return false;
    bandJob.gen++;bandJob.active=null;aaJob.active=null;AA.jit=[0,0];
    splitColorPass(mainRT.fbo,W,H,0,H);
    mainRT.lastW=W;mainRT.lastH=H;displayRT=mainRT;
    splitPresent(mainRT,W,H);
    Split.frameKey=Split.key+'#'+ck;
    if(!inter&&!ColorAuto.animating){reprojCapture();aaStart(kind,W,H,iters);}
    return true;
  }catch(e){console.warn('splitTryReuse',e);Split.key=null;return false;}
}

// ── Anti-aliasing at rest ────────────────────────────────────────────
// Once a final frame is on screen and the view is still, the fractal is
// rendered again several times, each time shifted by a fraction of a pixel
// (Halton sequence), and the results are averaged in a half-float texture.
// Thin filaments stop turning into noise and edges become smooth. Each pass
// is rendered in bands (same budget as the band renderer), the picture is
// refined on screen after every band, and any interaction cancels the job.
const AA={enabled:!TEST_MODE,maxSamples:16,budgetMs:3000,jit:[0,0],prog:null,U:null,half:null};
const aaAccRT={fbo:null,tex:null,w:0,h:0,lastW:0,lastH:0,half:false};
const aaOutRT={fbo:null,tex:null,w:0,h:0,lastW:0,lastH:0};
const aaJob={active:null};
const FS_COPY=`#version 300 es
precision highp float;
out vec4 fragColor;
uniform sampler2D uTex;
void main(){fragColor=vec4(texelFetch(uTex,ivec2(gl_FragCoord.xy),0).rgb,1.);}`;
function aaHalton(i,b){let f=1,r=0;while(i>0){f/=b;r+=f*(i%b);i=Math.floor(i/b);}return r;}
function aaReset(){
  aaJob.active=null;AA.jit=[0,0];AA.prog=null;AA.U=null;AA.half=null;
  for(const rt of [aaAccRT,aaOutRT]){rt.fbo=null;rt.tex=null;rt.w=rt.h=rt.lastW=rt.lastH=0;}
}
// Accumulation target: RGBA16F when renderable (exact averaging), RGBA8 otherwise.
function aaAccEnsure(W,H){
  if(aaAccRT.fbo&&aaAccRT.w===W&&aaAccRT.h===H)return true;
  if(AA.half===null){try{AA.half=!!gl.getExtension('EXT_color_buffer_float');}catch(e){AA.half=false;}}
  for(const half of AA.half?[true,false]:[false]){
    if(!aaAccRT.tex)aaAccRT.tex=gl.createTexture();
    if(!aaAccRT.fbo)aaAccRT.fbo=gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D,aaAccRT.tex);
    if(half)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,W,H,0,gl.RGBA,gl.HALF_FLOAT,null);
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,aaAccRT.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,aaAccRT.tex,0);
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(ok){aaAccRT.w=W;aaAccRT.h=H;aaAccRT.half=half;return true;}
  }
  try{gl.deleteFramebuffer(aaAccRT.fbo);gl.deleteTexture(aaAccRT.tex);}catch(e){}
  aaAccRT.fbo=null;aaAccRT.tex=null;aaAccRT.w=aaAccRT.h=0;
  return false;
}
// Draw texture `tex` into framebuffer `fbo` (null = canvas), pixel for pixel.
function aaCopy(tex,fbo,W,H){
  if(!AA.prog){AA.prog=mkProg(FS_COPY);AA.U=getU(AA.prog,['uTex']);}
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,W,H);gl.disable(gl.SCISSOR_TEST);gl.disable(gl.BLEND);
  gl.useProgram(AA.prog);ensureQuad();bindQuad(AA.prog);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(AA.U.uTex,0);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
}
// Start refining the final frame now held by displayRT.
function aaStart(kind,W,H,iters){
  aaJob.active=null;AA.jit=[0,0];
  if(!AA.enabled||!gl||glLost||runtime.interacting||runtimeProfile.name==='legacy')return;
  if(kind!=='std'&&kind!=='pt')return;
  const src=displayRT;
  if(!src||!src.fbo||src.lastW!==W||src.lastH!==H)return;
  // A frame that alone would eat the whole budget is left as it is.
  const est=predictFrameMs(W,H,iters);
  if(est>AA.budgetMs*0.6)return;
  try{
    if(!aaAccEnsure(W,H)||!rtObjEnsure(aaOutRT,W,H))return;
    aaCopy(src.tex,aaAccRT.fbo,W,H); // sample 0 = the frame already computed
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }catch(e){console.warn('aaStart',e);return;}
  const first=Math.max(8,Math.min(H,Math.round(H*BAND_MS/Math.max(est,1))));
  const job={gen:bandJob.gen,kind,W,H,iters,k:1,n:AA.maxSamples,y:H,bandH:first,sampleMs:0,spent:0};
  aaJob.active=job;
  requestAnimationFrame(()=>aaStep(job));
}
function aaStep(job){
  if(job!==aaJob.active)return;
  if(job.gen!==bandJob.gen||runtime.interacting||glLost||!gl||(job.kind==='pt'&&!perturb.canRender())){aaJob.active=null;AA.jit=[0,0];return;}
  const W=job.W,H=job.H,y1=job.y,y0=Math.max(0,y1-job.bandH);
  try{
    AA.jit=[aaHalton(job.k,2)-0.5,aaHalton(job.k,3)-0.5];
    gl.bindFramebuffer(gl.FRAMEBUFFER,aaAccRT.fbo);gl.viewport(0,0,W,H);
    gl.enable(gl.SCISSOR_TEST);gl.scissor(0,y0,W,y1-y0);
    // running average: acc = acc*(1-1/(k+1)) + sample/(k+1)
    gl.enable(gl.BLEND);gl.blendColor(0,0,0,1/(job.k+1));gl.blendFunc(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA);
    fracSetup(job.kind,W,H,job.iters);
    const t=performance.now();
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    gl.disable(gl.BLEND);gl.disable(gl.SCISSOR_TEST);
    const px=new Uint8Array(4);gl.bindFramebuffer(gl.FRAMEBUFFER,aaOutRT.fbo);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); // wait for this band
    const ms=Math.max(0.5,performance.now()-t);
    job.sampleMs+=ms;job.spent+=ms;
    job.bandH=Math.max(8,Math.min(H,Math.round((y1-y0)*BAND_MS/ms)));
    job.y=y0;
    AA.jit=[0,0];
    // Present the refined picture; it also becomes the frame used by reprojection, exports and transitions.
    aaCopy(aaAccRT.tex,aaOutRT.fbo,W,H);
    aaOutRT.lastW=W;aaOutRT.lastH=H;displayRT=aaOutRT;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,aaOutRT.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
    gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }catch(e){
    console.warn('aaStep',e);try{gl.disable(gl.BLEND);gl.disable(gl.SCISSOR_TEST);}catch(_){}
    AA.jit=[0,0];aaJob.active=null;if(gl.isContextLost())glLost=true;return;
  }
  if(y0===0){
    // One more sample done: adjust the number of samples to the measured cost.
    if(job.k===1)job.n=Math.max(2,Math.min(AA.maxSamples,Math.floor(AA.budgetMs/Math.max(1,job.sampleMs))+1));
    job.k++;job.sampleMs=0;job.y=H;
    if(job.k>=job.n||job.spent>AA.budgetMs*1.5){aaJob.active=null;reprojCapture();return;}
  }
  requestAnimationFrame(()=>aaStep(job));
}

// ── Reprojection of the last sharp frame ─────────────────────────────
// Every finished full-quality frame is copied (GPU to GPU) into keepRT with
// the view it was rendered for. While the user pans or zooms, that image is
// redrawn at its new place on top of the quick low-resolution frame: the
// picture follows the gesture immediately and stays sharp wherever the old
// frame still covers the screen. No pixel is read back to the CPU.
const keepRT={fbo:null,tex:null,w:0,h:0,lastW:0,lastH:0};
const Reproj={valid:false,dropped:false,cx:null,cy:null,scale:1,W:0,H:0,key:'',prog:null,U:null};
const FS_REPROJ=`#version 300 es
precision highp float;
out vec4 fragColor;
uniform sampler2D uTex;uniform vec4 uRect;
void main(){
  vec2 uv=(gl_FragCoord.xy-uRect.xy)/(uRect.zw-uRect.xy);
  if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)discard;
  fragColor=vec4(texture(uTex,uv).rgb,1.);
}`;
// Everything that changes the picture except the view itself.
function reprojKey(){
  const s=state;
  return [ColorAuto.scale,ColorAuto.off,s.ftype,s.maxIter,s.quality,s.palette,s.palShift,s.palCycles,s.doNormal,s.nHeight,s.nAngle,s.nElev,s.nSpec,
    s.doDE,s.deThick,s.doTrap,s.trapType,s.trapInt,s.trapRad,s.doStripe,s.stripeF,s.stripeM,
    s.jre,s.jim,s.phoenixP,s.fracExp,s.newtonDegree,
    s.palette===8?JSON.stringify([s.customPalette,s.customPalPos]):''].join('|');
}
function reprojReset(){
  keepRT.fbo=null;keepRT.tex=null;keepRT.w=keepRT.h=keepRT.lastW=keepRT.lastH=0;
  Reproj.valid=false;Reproj.prog=null;Reproj.U=null;
}
// Remember the frame now held by displayRT (must be a full-resolution final frame).
function reprojCapture(){
  const src=displayRT,W=canvas.width,H=canvas.height;
  Reproj.valid=false;
  if(!gl||glLost||!src.fbo||src.lastW!==W||src.lastH!==H)return;
  try{
    if(!rtObjEnsure(keepRT,W,H))return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,src.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,keepRT.fbo);
    gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    keepRT.lastW=W;keepRT.lastH=H;
    Object.assign(Reproj,{valid:true,dropped:false,cx:state.cx,cy:state.cy,scale:state.scale,W,H,key:reprojKey()});
  }catch(e){console.warn('reprojCapture',e);}
}
// Rectangle (canvas pixels, GL orientation) covered by the kept frame in the
// current view, or null when it must not be used.
function reprojRect(maxMag){
  const R=Reproj,W=canvas.width,H=canvas.height;
  if(!R.valid||R.dropped||!keepRT.tex||R.W!==W||R.H!==H||!(state.scale>0))return null;
  if(R.key!==reprojKey()){R.valid=false;return null;}
  const mag=R.scale/state.scale;
  if(!(mag>=0.2)||mag>maxMag){R.dropped=true;return null;} // too far from the kept view: live image only
  let x0=R.cx.minus(state.cx).toNumber()/state.scale*W+W/2-mag*W/2;
  let y0=R.cy.minus(state.cy).toNumber()/state.scale*W+H/2-mag*H/2;
  if(!Number.isFinite(x0)||!Number.isFinite(y0))return null;
  if(Math.abs(mag-1)<1e-9){x0=Math.round(x0);y0=Math.round(y0);} // pure pan: pixel-exact
  const x1=x0+mag*W,y1=y0+mag*H;
  if(x1<=0||y1<=0||x0>=W||y0>=H)return null;
  return[x0,y0,x1,y1];
}
// Draw the kept frame over the default framebuffer. `live` is the resolution
// factor of the image underneath: the kept frame is used only while it is at
// least as sharp as that image.
function reprojDraw(live=1){
  if(!gl||glLost)return false;
  const r=reprojRect(Math.max(1.02,0.9/Math.max(0.05,live)));
  if(!r)return false;
  try{
    if(!Reproj.prog){
      Reproj.prog=mkProg(FS_REPROJ);
      Reproj.U=getU(Reproj.prog,['uTex','uRect']);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.useProgram(Reproj.prog);ensureQuad();bindQuad(Reproj.prog);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,keepRT.tex);
    gl.uniform1i(Reproj.U.uTex,0);gl.uniform4f(Reproj.U.uRect,r[0],r[1],r[2],r[3]);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    return true;
  }catch(e){console.warn('reprojDraw',e);Reproj.valid=false;return false;}
}
// Resolution factor of the frame currently held by displayRT.
function displayLiveScale(){
  const W=canvas.width;
  return(displayRT&&displayRT.lastW&&W)?Math.min(1,displayRT.lastW/W):1;
}
// Redraw what is on screen into the drawing buffer (it is cleared after each
// composite): lets a 2D canvas copy it with drawImage, without readPixels.
function rtRepresent(){
  if(!gl||glLost||!gl.blitFramebuffer)return false;
  const W=canvas.width,H=canvas.height,src=displayRT;
  if(!src||!src.fbo||!src.lastW)return false;
  try{
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,src.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
    gl.blitFramebuffer(0,0,src.lastW,src.lastH,0,0,W,H,gl.COLOR_BUFFER_BIT,(src.lastW===W&&src.lastH===H)?gl.NEAREST:gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(src.lastW!==W||runtime.interacting)reprojDraw(displayLiveScale());
    const job=bandJob.active;
    if(job&&job.gen===bandJob.gen&&job.y<job.H&&finalRT.fbo){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,finalRT.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
      gl.blitFramebuffer(0,job.y,W,H,0,job.y,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    }
    return true;
  }catch(e){console.warn('rtRepresent',e);return false;}
}
// Deep zoom while no reference orbit is usable yet: nothing new can be
// rendered, but the kept frame can still follow the gesture.
function reprojPresentOnly(){
  if(!gl||glLost)return false;
  if(!reprojRect(16))return false;
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.SCISSOR_TEST);
  gl.viewport(0,0,canvas.width,canvas.height);
  gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
  return reprojDraw(0.0625);
}
function fracSetup(kind,w,h,iters){
  if(kind==='pt'){
    ensurePerturbProgram();const P=perturb;
    gl.useProgram(progPerturb);bindQuad(progPerturb);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,P.tex);
    gl.uniform2f(UPT.uRes,w,h);gl.uniform1f(UPT.uScaleF,state.scale);gl.uniform2f(UPT.uJit,AA.jit[0],AA.jit[1]);
    gl.uniform2f(UPT.uDcOffset,state.cx.minus(P.ref.cx).toNumber(),state.cy.minus(P.ref.cy).toNumber());
    gl.uniform1i(UPT.uMaxIter,iters);gl.uniform1i(UPT.uRefLen,P.ref.len);
    gl.uniform1i(UPT.uOrbit,0);
    gl.uniform1i(UPT.uJuliaMode,ptJulia()?1:0);gl.uniform1f(UPT.uPrevK,ptPrevK());gl.uniform2f(UPT.uJuliaC,state.jre,state.jim);
    BLA.use(gl,UPT,P,Math.hypot(state.cx.minus(P.ref.cx).toNumber(),state.cy.minus(P.ref.cy).toNumber())+state.scale*0.5*Math.hypot(1,h/w));
    setEffU(UPT,w);
  }else{
    ensureStdProgram(state.ftype);
    const[cxhi,cxlo]=split(state.cx.toNumber());const[cyhi,cylo]=split(state.cy.toNumber());
    gl.useProgram(progStd);bindQuad(progStd);
    gl.uniform2f(USTD.uRes,w,h);gl.uniform2f(USTD.uJit,AA.jit[0],AA.jit[1]);gl.uniform2f(USTD.uChi,cxhi,cyhi);
    gl.uniform2f(USTD.uClo,cxlo,cylo);gl.uniform1f(USTD.uScale,state.scale);
    gl.uniform1i(USTD.uMaxIter,iters);gl.uniform1i(USTD.uType,state.ftype);
    gl.uniform2f(USTD.uJulia,state.jre,state.jim);gl.uniform1f(USTD.uPhoenixP,state.phoenixP);
    setEffU(USTD,w);
  }
}
// Estimated GPU time (ms) of a full-resolution frame, from the measured throughput.
function predictFrameMs(W,H,iters){
  const g=Math.max(0.02,(BENCH2D.gips||0.2)*0.4); // real views run ~40% of the interior throughput
  return W*H*iters*0.35/(g*1e6);
}
function drawFractal(kind,W,H,iters,{noBand=false}={}){
  const inter=!!runtime.interacting;
  if(!noBand&&splitTryReuse(kind,W,H,iters,inter))return; // colour-only change: no recompute
  bandJob.gen++;bandJob.active=null; // a new frame supersedes any band job
  gl.disable(gl.SCISSOR_TEST);
  const split=!inter&&splitUsable(kind,W,H);
  if(!inter&&!noBand&&predictFrameMs(W,H,iters)>BAND_MS*1.5&&startBandJob(kind,W,H,iters,split))return;
  const t0=GpuTimer.begin(inter);
  const r=rtBegin(W,H);
  if(split&&!r.direct){
    Split.key=null;
    splitDataPass(kind,W,H,iters,0,H);
    splitColorPass(mainRT.fbo,W,H,0,H);
    Split.key=splitIterKey(kind,W,H,iters);Split.frameKey=Split.key+'#'+splitColorKey();
    if(!inter)colorAutoSchedule();
  }else{
    fracSetup(kind,r.w,r.h,iters);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    Split.frameKey=null;
  }
  rtPresent(W,H,r);
  GpuTimer.end(t0,inter);
  if(!r.direct){
    if(inter)reprojDraw(r.w/W);   // sharp previous frame, moved to the current view
    else{reprojCapture();aaStart(kind,W,H,iters);} // final frame: reference image, then anti-aliasing
  }
}
function startBandJob(kind,W,H,iters,split=false){
  if(!rtObjEnsure(finalRT,W,H)||!rtObjEnsure(mainRT,W,H))return false;
  if(displayRT===finalRT&&finalRT.lastW){
    // bands will overwrite finalRT: keep the current image as the background
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,finalRT.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,mainRT.fbo);
    gl.blitFramebuffer(0,0,finalRT.lastW,finalRT.lastH,0,0,finalRT.lastW,finalRT.lastH,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    mainRT.lastW=finalRT.lastW;mainRT.lastH=finalRT.lastH;displayRT=mainRT;
  }
  const est=predictFrameMs(W,H,iters);
  // First band deliberately small (the estimate may be off); later bands are sized from measurements.
  const first=Math.max(8,Math.min(Math.ceil(H/8),Math.round(H*BAND_MS/Math.max(est,1))));
  const job={gen:bandJob.gen,kind,W,H,iters,y:H,bandH:first,t0:performance.now(),split:!!split};
  bandJob.active=job;
  Split.frameKey=null;if(split)Split.key=null; // the stored data is about to be overwritten
  bandStep(job);
  return true;
}
function bandStep(job){
  if(job!==bandJob.active||job.gen!==bandJob.gen||glLost||!gl)return;
  if(job.kind==='pt'&&!perturb.canRender()){bandJob.active=null;return;}
  const W=job.W,H=job.H,y1=job.y,y0=Math.max(0,y1-job.bandH);
  try{
    const t=performance.now();
    if(job.split){
      splitDataPass(job.kind,W,H,job.iters,y0,y1);
      splitColorPass(finalRT.fbo,W,H,y0,y1);
    }else{
      gl.bindFramebuffer(gl.FRAMEBUFFER,finalRT.fbo);gl.viewport(0,0,W,H);
      gl.enable(gl.SCISSOR_TEST);gl.scissor(0,y0,W,y1-y0);
      fracSetup(job.kind,W,H,job.iters);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.disable(gl.SCISSOR_TEST);
    }
    const px=new Uint8Array(4);gl.readPixels(0,y0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); // wait for this band
    const ms=Math.max(0.5,performance.now()-t);
    job.bandH=Math.max(8,Math.min(H,Math.round((y1-y0)*BAND_MS/ms)));
    job.y=y0;
    // Present: current image (scaled) as background + finished bands at full resolution
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
    if(y0>0&&displayRT.fbo&&displayRT.lastW){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,displayRT.fbo);
      gl.blitFramebuffer(0,0,displayRT.lastW,displayRT.lastH,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      reprojDraw(displayLiveScale()); // keep the sharp previous frame until the bands replace it
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,finalRT.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
    gl.blitFramebuffer(0,y0,W,H,0,y0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }catch(e){console.warn('bandStep',e);try{gl.disable(gl.SCISSOR_TEST);}catch(_){}bandJob.active=null;if(gl.isContextLost())glLost=true;return;}
  if(y0>0){requestAnimationFrame(()=>bandStep(job));return;}
  finalRT.lastW=W;finalRT.lastH=H;displayRT=finalRT;bandJob.active=null;
  perfState.lastBandedMs=performance.now()-job.t0;
  if(job.split){Split.key=splitIterKey(job.kind,W,H,job.iters);Split.frameKey=Split.key+'#'+splitColorKey();colorAutoSchedule();}
  reprojCapture();
  aaStart(job.kind,W,H,job.iters);
}
// Returns the size actually rendered (reduced while interacting).
function rtBegin(W,H){
  const s=runtime.interacting?Math.max(0.3,Math.min(1,runtime.renderScale||1)):1;
  if(!rtEnsure(W,H)){gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);mainRT.lastW=0;return{w:W,h:H,direct:true};}
  const w=Math.max(1,Math.round(W*s)),h=Math.max(1,Math.round(H*s));
  gl.bindFramebuffer(gl.FRAMEBUFFER,mainRT.fbo);gl.viewport(0,0,w,h);
  mainRT.lastW=w;mainRT.lastH=h;displayRT=mainRT;
  return{w,h,direct:false};
}
function rtPresent(W,H,r){
  if(!r||r.direct){return;}
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,mainRT.fbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
  gl.blitFramebuffer(0,0,r.w,r.h,0,0,W,H,gl.COLOR_BUFFER_BIT,(r.w===W&&r.h===H)?gl.NEAREST:gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
// Copy of the last displayed 2D frame into a 2D canvas (or null).
let _rtCopyCanvas=null;
function rtSnapshotCanvas(){
  const src=displayRT;
  if(!gl||glLost||!src.fbo||!src.lastW)return null;
  const w=src.lastW,h=src.lastH;
  const px=new Uint8Array(w*h*4);
  gl.bindFramebuffer(gl.FRAMEBUFFER,src.fbo);
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  if(!_rtCopyCanvas)_rtCopyCanvas=document.createElement('canvas');
  const c=_rtCopyCanvas;if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
  const ctx=c.getContext('2d',{alpha:false});const img=ctx.createImageData(w,h);const row=w*4;
  for(let y=0;y<h;y++)img.data.set(px.subarray((h-1-y)*row,(h-y)*row),y*row);
  ctx.putImageData(img,0,0);
  return c;
}

// ── Real GPU timing ─────────────────────────────────────────────────
// drawArrays() returns immediately; measuring around it gives ~0 ms.
// We use timer queries when available, otherwise an occasional forced sync
// (1-pixel readPixels) on low-resolution interaction frames only.
const GpuTimer={ext:undefined,q:null,active:false,pending:false,pendingInteract:false,frame:0,
  init(){if(this.ext===undefined){try{this.ext=gl&&gl.getExtension('EXT_disjoint_timer_query_webgl2')||null;}catch(e){this.ext=null;}}},
  begin(interacting){
    if(TEST_MODE)return performance.now();
    this.init();this.frame++;
    if(this.ext&&!this.pending){try{this.q=gl.createQuery();gl.beginQuery(this.ext.TIME_ELAPSED_EXT,this.q);this.active=true;this.pendingInteract=interacting;}catch(e){this.active=false;}}
    return performance.now();
  },
  end(t0,interacting){
    if(TEST_MODE)return;
    if(this.active){gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.active=false;this.pending=true;return;}
    if(!this.ext&&interacting&&this.frame%3===0){
      const px=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
      noteGpuFrame(performance.now()-t0,true);
    }
  },
  poll(){
    if(!this.pending||!this.ext)return;
    try{
      const avail=gl.getQueryParameter(this.q,gl.QUERY_RESULT_AVAILABLE);
      const disjoint=gl.getParameter(this.ext.GPU_DISJOINT_EXT);
      if(!avail&&!disjoint)return;
      if(avail&&!disjoint)noteGpuFrame(gl.getQueryParameter(this.q,gl.QUERY_RESULT)/1e6,this.pendingInteract);
      gl.deleteQuery(this.q);
    }catch(e){}
    this.q=null;this.pending=false;
  }
};
// Dynamic resolution while interacting, driven by the measured GPU time.
function noteGpuFrame(ms,interacting){
  if(!Number.isFinite(ms))return;
  perfState.gpuMs=ms;
  if(!interacting)return;
  perfState.gpuInteractMs=ms;perfState.msFresh=true;
  const target=(PERF_PROFILES[activePerfProfile]||PERF_PROFILES.balanced).targetMs2d||33;
  let s=runtime.renderScale||1;
  let im=runtime.interIterMul||1;
  if(ms>target*1.15){
    if(s<=0.31)im=Math.max(0.1,im*0.8);   // resolution already at its floor: fewer preview iterations
    s*=Math.max(0.6,Math.min(0.95,Math.sqrt(target/ms)));
  }else if(ms<target*0.55){
    if(im<1)im=Math.min(1,im*1.15);else s*=1.08;
  }
  runtime.renderScale=Math.max(0.3,Math.min(1,s));
  runtime.interIterMul=im;
}

function rebuildGL(){
  if(!gl)return;
  floatTexExt=gl.texStorage2D?true:gl.getExtension('OES_texture_float');
  gpuCaps.floatTex=!!floatTexExt;
  GLProgs.std.clear();GLProgs.pt.clear();progStd=null;progPerturb=null;USTD={};UPT={};
  vbuf=null;ensureQuad();
  mainRT.fbo=null;mainRT.tex=null;mainRT.w=mainRT.h=mainRT.lastW=mainRT.lastH=0;
  finalRT.fbo=null;finalRT.tex=null;finalRT.w=finalRT.h=finalRT.lastW=finalRT.lastH=0;displayRT=mainRT;bandJob.active=null;bandJob.gen++;
  reprojReset();aaReset();splitReset();
  GpuTimer.ext=undefined;GpuTimer.pending=false;GpuTimer.active=false;
  perturb.reset();
}

// Recover from WebGL context loss (mobile GPU sleep, tab switch)
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();glLost=true;perturb.reset();
  setStatus('WebGL context lost','warn');toast(t('ui.webglLost'),t('ui.webglLostDesc'));
});
canvas.addEventListener('webglcontextrestored',()=>{
  glLost=false;perturb.hardInvalidate();
  try{rebuildGL();resizeCanvas();requestRender();setStatus('WebGL restored','ok');toast(t('ui.restored'),t('ui.restoredDesc'));}
  catch(e){toast(t('ui.webglRecoveryFail'),t('ui.webglRecoveryFailDesc'));}
});

// Orbit stored as RG32F texels in rows of ORBIT_TEX_W (must match ORBW in FS_PERTURB).
const ORBIT_TEX_W=1024;
function uploadOrbitTexture(g,pairs,tex){
  const n=pairs.length/2;
  const rows=Math.max(1,Math.ceil(n/ORBIT_TEX_W));
  const w=rows>1?ORBIT_TEX_W:Math.max(1,n);
  const data=new Float32Array(w*rows*2);
  data.set(pairs.subarray(0,n*2));
  if(!tex)tex=g.createTexture();
  g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,tex);
  g.pixelStorei(g.UNPACK_ALIGNMENT,1);
  g.texImage2D(g.TEXTURE_2D,0,g.RG32F,w,rows,0,g.RG,g.FLOAT,data);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
  return{tex,n};
}

// ██  GLOBAL INTERACTION STATE                                   ██

// ██  PERTURBATION ENGINE  — centralized state & lifecycle       ██
// ── Bilinear approximation (BLA) ────────────────────────────────────
// Deep zooms spend thousands of iterations per pixel while the pixel's delta
// from the reference orbit is far too small for its square to matter. Over
// such a stretch the iteration is linear: e(m+l) = A*e(m) + B*dc. For every
// reference index m and every skip length 2^k, the table holds A, B and the
// radius r under which the neglected term stays below EPS (relative):
//   one step      A = d*Z^(d-1), B = 1, r = EPS*|Z|/(d-1)
//   x then y      A = Ay*Ax, B = Ay*Bx+By, r = min(rx, (ry-|Bx|*cmax)/|Ax|)
// cmax is the largest |dc| of the picture, so the table is rebuilt (a few ms)
// when the view moves far from, or zooms far into, the area it was made for.
// Used for z^d+c (Mandelbrot, Multibrot, Julia); not while orbit traps or
// stripes are on, since those need every point of the orbit.
// What to expect: deltas are float32, so only the part of the orbit where the
// delta is below ~1e-6 of the reference can be skipped. Measured on deep
// views: 25 to 55 % of the iterations in chaotic areas, nearly all of them in
// quiet areas; nothing below a zoom of about 10^7.
const BLA={
  enabled:true,
  K0:3,                    // shortest skip kept: 2^3 iterations (BLA_MIN in the shader)
  EPS:1e-6,                // tolerated relative error of one step; measured: the picture moves by ~1/1000 of a pixel
  build(orbit,d,cmax,julia){
    const n=orbit.length/2,last=n-1,c=julia?0:cmax;
    const level=()=>({ax:new Float64Array(n),ay:new Float64Array(n),bx:new Float64Array(n),by:new Float64Array(n),r:new Float64Array(n)});
    let prev=level();
    for(let m=0;m<last;m++){
      const x=orbit[2*m],y=orbit[2*m+1];
      let px=1,py=0;
      for(let k=1;k<d;k++){const t=px*x-py*y;py=px*y+py*x;px=t;}
      prev.ax[m]=d*px;prev.ay[m]=d*py;prev.bx[m]=1;prev.r[m]=this.EPS*Math.hypot(x,y)/(d-1);
    }
    const kept=[];
    for(let k=1,len=2;len<=last;k++,len*=2){
      const cur=level(),h=len/2;
      for(let m=0;m+len<=last;m++){
        const j=m+h,ax=prev.ax[m],ay=prev.ay[m],bx=prev.bx[m],by=prev.by[m],cx=prev.ax[j],cy=prev.ay[j];
        const Ax=cx*ax-cy*ay,Ay=cx*ay+cy*ax,Bx=cx*bx-cy*by+prev.bx[j],By=cx*by+cy*bx+prev.by[j];
        const na=Math.hypot(ax,ay);
        const r=Math.min(prev.r[m],na>0?(prev.r[j]-Math.hypot(bx,by)*c)/na:prev.r[m]);
        // beyond float32 range the skip is simply not offered
        if(r>0&&Math.abs(Ax)<1e37&&Math.abs(Ay)<1e37&&Math.abs(Bx)<1e37&&Math.abs(By)<1e37){cur.ax[m]=Ax;cur.ay[m]=Ay;cur.bx[m]=Bx;cur.by[m]=By;cur.r[m]=r;}
      }
      if(k>=this.K0)kept.push(cur);
      prev=cur;
    }
    const rows=Math.max(1,Math.ceil(kept.length*n/ORBIT_TEX_W));
    const ab=new Float32Array(rows*ORBIT_TEX_W*4),rr=new Float32Array(rows*ORBIT_TEX_W);
    kept.forEach((L,k)=>{
      for(let m=0;m<n;m++){
        const i=k*n+m;
        ab[4*i]=L.ax[m];ab[4*i+1]=L.ay[m];ab[4*i+2]=L.bx[m];ab[4*i+3]=L.by[m];
        rr[i]=L.r[m]*Math.SQRT1_2; // the shader compares max(|x|,|y|): no square, no underflow
      }
    });
    return{ab,r:rr,rows,levels:kept.length,n,cmax:julia?Infinity:cmax};
  },
  upload(g,t,tex){
    tex=tex||{ab:g.createTexture(),r:g.createTexture()};
    const put=(unit,texture,ifmt,fmt,data)=>{
      g.activeTexture(unit);g.bindTexture(g.TEXTURE_2D,texture);g.pixelStorei(g.UNPACK_ALIGNMENT,1);
      g.texImage2D(g.TEXTURE_2D,0,ifmt,ORBIT_TEX_W,t.rows,0,fmt,g.FLOAT,data);
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
    };
    put(g.TEXTURE3,tex.ab,g.RGBA32F,g.RGBA,t.ab);put(g.TEXTURE4,tex.r,g.R32F,g.RED,t.r);
    g.activeTexture(g.TEXTURE0);
    tex.table=t;
    return tex;
  },
  // Sets the BLA uniforms of perturbation program U (context g) for a picture
  // whose largest |dc| is `reach`. holder keeps the textures of that context.
  use(g,U,P,reach,st=state,holder=P){
    let t=null;
    if(this.enabled&&P.orbit&&ptPForm(st)===0&&!st.doTrap&&!st.doStripe){
      t=P.blaTable;
      if(!t||reach>t.cmax||(isFinite(t.cmax)&&reach<t.cmax/16))t=P.blaTable=this.build(P.orbit,ptIExp(st),reach*2,st.ftype===1);
      if(!t.levels)t=null;
    }
    if(t){
      if(!holder.blaTex||holder.blaTex.table!==t)holder.blaTex=this.upload(g,t,holder.blaTex);
      g.activeTexture(g.TEXTURE3);g.bindTexture(g.TEXTURE_2D,holder.blaTex.ab);
      g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,holder.blaTex.r);
      g.activeTexture(g.TEXTURE0);
    }
    // without a table both samplers stay on the orbit texture (never read)
    g.uniform1i(U.uBlaAB,t?3:0);g.uniform1i(U.uBlaR,t?4:0);
    g.uniform1i(U.uBlaLevels,t?t.levels:0);g.uniform1i(U.uBlaN,t?t.n:1);g.uniform1i(U.uUseBla,t?1:0);
  }
};
const perturb={
  // State
  tex:null, len:0, ready:false, building:false, genID:0,
  ref:null,         // {cx:Decimal, cy:Decimal, len, iters}
  pin:null,         // {x,y} Decimal: point the view is diving toward (hold-to-zoom); orbits are built there
  lastPairs:null,   // Float32Array for export
  rebuildTimer:null,
  // Overlay helper
  _ov(){return $('computingOverlay');},
  showOverlay(){
    const o=this._ov();
    if(o){
      clearTimeout(this._hideOverlayTimer);
      o.style.display='';
      o.dataset.visibleSince=String(performance.now());
    }
  },
  hideOverlay(){
    const o=this._ov();
    if(!o)return;
    const since=+(o.dataset.visibleSince||0);
    const wait=Math.max(0,220-(performance.now()-since));
    clearTimeout(this._hideOverlayTimer);
    this._hideOverlayTimer=setTimeout(()=>{
      if(!this.building)o.style.display='none';
    },wait);
  },

  // ── Lifecycle transitions ──────────────────────────────────────
  // With rebasing, a reference orbit stays valid for every nearby view of the
  // same fractal: it does not need to sit inside the view. Zooming or panning
  // therefore keeps the current orbit (the image keeps being really rendered)
  // and a new orbit is computed in the background once the view has drifted
  // too far from it for float32 deltas.
  REF_REBUILD_RATIO:16,   // start a background rebuild beyond this offset (in view widths)
  REF_MAX_RATIO:256,      // beyond this, float32 deltas lose pixel precision
  _def(st=state){
    // Julia: the orbit also depends on the constant c (as seen by the shader, in float32).
    if(ptJulia(st))return st.ftype+':'+ptIExp(st)+':'+Math.fround(st.jre)+','+Math.fround(st.jim)+(st.ftype===7?','+ptPrevK(st):'');
    return st.ftype+':'+(st.ftype===10?(st.fracExp||2):2);
  },
  _ratio(ref){
    if(!ref||!state.scale)return Infinity;
    return Math.hypot(state.cx.minus(ref.cx).toNumber(),state.cy.minus(ref.cy).toNumber())/state.scale;
  },
  // View changed (zoom/pan): keep the orbit if it is still usable.
  invalidate(){
    if(this.ref&&this.ref.def!==this._def())this.hardInvalidate();
  },
  // Fractal definition changed: the orbit is meaningless.
  hardInvalidate(){
    this.ref=null;this.ready=false;
    this.genID++;this.building=false;// cancel any in-flight build
  },
  canRender(){
    return this.ready&&this.ref&&this.tex&&!glLost&&this.ref.def===this._def()&&this._ratio(this.ref)<=this.REF_MAX_RATIO;
  },
  // Decide whether a new orbit is needed for the current view (cheap; called every frame).
  maybeRebuild(){
    if(glLost||!gl||!usePerturb())return;
    const maxIt=currentIter({exporting:true});
    if(this.building){
      // Restart only if the view has moved far away from the orbit being computed.
      if(this.buildTarget&&this._ratio(this.buildTarget)>this.REF_MAX_RATIO/4)this.requestBuild(true);
      return;
    }
    const ref=this.ref;
    if(!ref||ref.def!==this._def()||!this.ready){this.requestBuild(true);return;}
    if(this._ratio(ref)>this.REF_REBUILD_RATIO){this.requestBuild(true);return;}
    if(!ref.escaped&&ref.iters<maxIt){this.requestBuild(true);return;}
  },
  scheduleRebuild(){
    if(!usePerturb())return;
    if(this.rebuildTimer)clearTimeout(this.rebuildTimer);
    this.rebuildTimer=setTimeout(()=>{
      this.rebuildTimer=null;
      if(!glLost) this.maybeRebuild();
    },120);
  },
  // Resolves once an orbit centred on the current view is available (used by exports).
  ensureFresh(){
    return new Promise(resolve=>{
      if(!usePerturb()){resolve();return;}
      const ok=()=>this.ready&&this.ref&&this.ref.def===this._def()&&this._ratio(this.ref)<=2&&(this.ref.escaped||this.ref.iters>=currentIter({exporting:true}));
      if(ok()){resolve();return;}
      this.requestBuild(true);
      const t0=performance.now();
      const poll=()=>{ if(ok()||performance.now()-t0>60000||glLost)resolve(); else setTimeout(poll,50); };
      poll();
    });
  },

  requestBuild(force){
    if(glLost||!gl||!usePerturb())return;
    const maxIt=currentIter({exporting:true});
    if(!force&&this.canRender()&&this.ref.iters>=maxIt){return;}
    if(this.building&&!force)return;
    this.building=true;
    // The previous orbit stays displayed while the new one is computed;
    // the "computing" badge only shows when there is nothing usable.
    if(!this.canRender())this.showOverlay();
    this.genID++;
    const my=this.genID;
    const pin=this.pin;
    this.buildTarget=pin?{cx:new D(pin.x),cy:new D(pin.y)}:{cx:state.cx,cy:state.cy};
    const buildDef=this._def();
    let escaped=false;
    const isMultibrot=state.ftype===10||(state.ftype===1&&Math.round(state.fracExp||2)!==2); // z^d by repeated multiplication (Multibrot, Julia of degree 3..8)
    const isJulia=ptJulia(state);
    const absForm=ptPForm(state); // 0, or the abs() formula (1 ship, 2 celtic, 3 perpendicular, 4 buffalo)
    const dF=state.fracExp||2;
    // Julia: the orbit must start at the view centre itself. abs() family: the
    // centre too (the Mandelbrot reference search does not apply to them).
    // During a continuous dive the view converges on the pinned point: an orbit
    // there stays usable for the whole dive, while one at the current centre
    // would drift out of range within seconds (the image then jumped about).
    const best=pin?{x:new D(pin.x).toNumber(),y:new D(pin.y).toNumber()}:
      (isJulia||absForm)?{x:state.cx.toNumber(),y:state.cy.toNumber()}:this._findRef(maxIt);
    // Reference point in full Decimal precision
    const offX=new D(best.x-state.cx.toNumber());
    const offY=new D(best.y-state.cy.toNumber());
    const hcx=pin?new D(pin.x):state.cx.plus(offX),hcy=pin?new D(pin.y):state.cy.plus(offY);
    // The orbit itself is iterated in BigInt fixed point (2^-PB units): far faster
    // than Decimal, with a precision that follows the zoom depth.
    const PBn=Math.max(128,Math.ceil(Math.log2(BASE/Math.max(state.scale,1e-300)))+80);
    const PB=BigInt(PBn),PB1=PB-1n,ONE=1n<<PB,BAIL=65536n<<PB,TEN70=10n**70n;
    const INV=Math.pow(2,-PBn);
    const toFix=d=>{const s=d.toFixed(70);const neg=s[0]==='-';const parts=(neg?s.slice(1):s).split('.');const v=BigInt(parts[0]+(parts[1]||'').padEnd(70,'0'))*ONE/TEN70;return neg?-v:v;};
    const toNum=v=>Number(v)*INV;
    // Exact fixed-point value of a float (binary, so no decimal rounding): at deep
    // zoom the Julia constant must be bit-for-bit the one the shader uses.
    const f2fix=v=>{
      if(!v||!isFinite(v))return 0n;
      const a=Math.abs(v),ex=Math.floor(Math.log2(a))-60,sh=ex+PBn;
      const m=BigInt(a/Math.pow(2,ex)); // integer in [2^59,2^62): exact
      const r=sh>=0?m<<BigInt(sh):m>>BigInt(-sh);
      return v<0?-r:r;
    };
    // Added at each step: c_ref (Mandelbrot/Multibrot) or the Julia constant.
    const aX=isJulia?f2fix(Math.fround(state.jre)):toFix(hcx);
    const aY=isJulia?f2fix(Math.fround(state.jim)):toFix(hcy);
    let zx=isJulia?toFix(hcx):0n,zy=isJulia?toFix(hcy):0n,i=0;
    const pairs=isJulia?[toNum(zx),toNum(zy)]:[0,0]; // Mandelbrot: z0=0 is required by rebasing (orb(0)=0)
    let pzx=0n,pzy=0n,cnx=aX,cny=aY;const kPrev=f2fix(ptPrevK(state)); // previous z (Phoenix, Manowar), c_n (Spider)
    const self=this;
    const dI=Math.round(dF); // integer exponent (guaranteed by usePerturb)
    function chunk(){
      if(my!==self.genID)return;
      if(glLost){self.building=false;self.hideOverlay();return;}
      const tEnd=performance.now()+10; // ~10 ms slices keep the UI responsive
      while(i<maxIt&&performance.now()<tEnd){
        if(isMultibrot){
          // Multibrot: z^d by repeated multiplication
          const lx=pairs[pairs.length-2],ly=pairs[pairs.length-1];
          if(lx*lx+ly*ly>65536){escaped=true;i=maxIt;break;}
          let rx=zx,ry=zy;
          for(let k=1;k<dI;k++){const nx=(rx*zx-ry*zy)>>PB;ry=(rx*zy+ry*zx)>>PB;rx=nx;}
          zx=rx+aX;zy=ry+aY;
          const fx=toNum(zx),fy=toNum(zy);
          if(!isFinite(fx)||!isFinite(fy)){escaped=true;i=maxIt;break;}
          pairs.push(fx,fy);i++;
        } else if(absForm===7||absForm===8){
          // Phoenix / Manowar: z^2 + c + k*previous z.  Spider: z^2 + c_n, c_n+1 = c_n/2 + z
          const zx2=(zx*zx)>>PB,zy2=(zy*zy)>>PB;
          if(zx2+zy2>BAIL){escaped=true;i=maxIt;break;}
          let nx=zx2-zy2,ny=(zx*zy)>>PB1;
          if(absForm===7){nx+=aX+((kPrev*pzx)>>PB);ny+=aY+((kPrev*pzy)>>PB);pzx=zx;pzy=zy;}
          else{nx+=cnx;ny+=cny;cnx=(cnx>>1n)+nx;cny=(cny>>1n)+ny;}
          zx=nx;zy=ny;
          const fx=toNum(zx),fy=toNum(zy);
          if(!isFinite(fx)||!isFinite(fy)){escaped=true;i=maxIt;break;}
          pairs.push(fx,fy);i++;
        } else if(absForm===6){
          // Lambda: z -> c*z*(1-z), c = the Julia constant
          const zx2=(zx*zx)>>PB,zy2=(zy*zy)>>PB;
          if(zx2+zy2>BAIL){escaped=true;i=maxIt;break;}
          const wx=ONE-zx,wy=-zy;
          const qx=(zx*wx-zy*wy)>>PB,qy=(zx*wy+zy*wx)>>PB;
          zx=(aX*qx-aY*qy)>>PB;zy=(aX*qy+aY*qx)>>PB;
          const fx=toNum(zx),fy=toNum(zy);
          if(!isFinite(fx)||!isFinite(fy)){escaped=true;i=maxIt;break;}
          pairs.push(fx,fy);i++;
        } else if(absForm){
          // abs() family, degree 2 (same formulas as the shaders)
          const zx2=(zx*zx)>>PB,zy2=(zy*zy)>>PB;
          if(zx2+zy2>BAIL){escaped=true;i=maxIt;break;}
          const ab=v=>v<0n?-v:v;
          const xy2=(zx*zy)>>PB1, re=zx2-zy2;   // 2xy, x^2-y^2
          let nx,ny;
          if(absForm===1){nx=re;ny=ab(xy2);}                       // Burning Ship
          else if(absForm===2){nx=ab(re);ny=xy2;}                  // Celtic
          else if(absForm===3){nx=ab(re);ny=-xy2;}                 // Perpendicular
          else if(absForm===5){nx=re;ny=-xy2;}                     // Multicorn
          else{nx=re-ab(zx);ny=ab(xy2)-ab(zy);}                    // Buffalo
          zx=nx+aX;zy=ny+aY;
          const fx=toNum(zx),fy=toNum(zy);
          if(!isFinite(fx)||!isFinite(fy)){escaped=true;i=maxIt;break;}
          pairs.push(fx,fy);i++;
        } else {
          // Reference orbit: z^2 + c (c = c_ref for Mandelbrot, the Julia constant for Julia)
          const zx2=(zx*zx)>>PB,zy2=(zy*zy)>>PB;
          if(zx2+zy2>BAIL){escaped=true;i=maxIt;break;}
          const nzy=((zx*zy)>>PB1)+aY;
          zx=zx2-zy2+aX;zy=nzy;
          const fx=toNum(zx),fy=toNum(zy);
          if(!isFinite(fx)||!isFinite(fy)){escaped=true;i=maxIt;break;}
          pairs.push(fx,fy);i++;
        }
      }
      if(i<maxIt){setTimeout(chunk,0);return;}
      if(my!==self.genID)return;
      if(glLost||!gl||gl.isContextLost()){self.building=false;self.hideOverlay();return;}
      // Upload texture (2D layout: no MAX_TEXTURE_SIZE truncation)
      const src=new Float32Array(pairs);
      if(!gl.texStorage2D){self.building=false;self.hideOverlay();toast(t('ui.perturbUnavail'),t('ui.perturbUnavailDesc'));return;}
      const up=uploadOrbitTexture(gl,src,self.tex);
      self.tex=up.tex;const n=up.n;
      self.len=n;self.lastPairs=src;self.ready=true;
      self.orbit=Float64Array.from(pairs);self.blaTable=null; // the BLA table is rebuilt from the new orbit on first use
      self.ref={cx:hcx,cy:hcy,len:n,iters:maxIt,def:buildDef,escaped};
      self.building=false;self.buildTarget=null;
      requestRender();
      requestAnimationFrame(()=>self.hideOverlay());
    }
    setTimeout(chunk,0);
  },

  // ── Render with current orbit ──────────────────────────────────
  render(){
    if(!this.canRender())return;
    if(gl.isContextLost()){glLost=true;return;}
    try{
      const W=canvas.width,H=canvas.height;if(!W||!H)return;
      const iters=currentIter();
      drawFractal('pt',W,H,iters);
    }catch(e){console.warn('perturb.render:',e);if(gl&&gl.isContextLost())glLost=true;}
  },

  // ── Reset on context loss / fractal change ─────────────────────
  reset(){
    this.tex=null;this.len=0;this.ready=false;this.building=false;
    this.orbit=null;this.blaTable=null;this.blaTex=null;
    this.genID++;this.ref=null;this.lastPairs=null;this.hideOverlay();
    if(this._hideOverlayTimer){clearTimeout(this._hideOverlayTimer);this._hideOverlayTimer=null;}
    if(this.rebuildTimer){clearTimeout(this.rebuildTimer);this.rebuildTimer=null;}
  },

  // ── Find best reference point ──────────────────────────────────
  _findRef(maxIt){
    const cx0=state.cx.toNumber(),cy0=state.cy.toNumber();
    const aspect=canvas.width/canvas.height||1;
    const testLimit=Math.min(maxIt,2000);
    const isMbrot=(state.ftype===0);
    const d=state.fracExp||2;
    // Quick cardioid/period-2 check (Mandelbrot only)
    if(isMbrot){
      const q0=(cx0-0.25)*(cx0-0.25)+cy0*cy0;
      if(q0*(q0+(cx0-0.25))<0.25*cy0*cy0) return{x:cx0,y:cy0,len:testLimit};
      if((cx0+1)*(cx0+1)+cy0*cy0<0.0625) return{x:cx0,y:cy0,len:testLimit};
    }
    // Reuse previous ref if still close enough AND had enough iterations
    if(this.ref && this.ref.iters>=maxIt){
      const dx=cx0-this.ref.cx.toNumber(),dy=cy0-this.ref.cy.toNumber();
      if(Math.sqrt(dx*dx+dy*dy)<state.scale*0.7){
        return{x:this.ref.cx.toNumber(),y:this.ref.cy.toNumber(),len:testLimit};
      }
    }
    // Complex multiply helper
    function cm(ar,ai,br,bi){return[ar*br-ai*bi,ar*bi+ai*br];}
    function intPow(zr,zi,n){
      if(n===2)return cm(zr,zi,zr,zi);
      if(n===3){const[r2,i2]=cm(zr,zi,zr,zi);return cm(r2,i2,zr,zi);}
      if(n===4){const[r2,i2]=cm(zr,zi,zr,zi);return cm(r2,i2,r2,i2);}
      if(n===5){const[r2,i2]=cm(zr,zi,zr,zi);const[r4,i4]=cm(r2,i2,r2,i2);return cm(r4,i4,zr,zi);}
      const r=Math.sqrt(zr*zr+zi*zi);if(r<1e-30)return[0,0];
      const a=Math.atan2(zi,zr),rd=Math.pow(r,n);
      return[rd*Math.cos(a*n),rd*Math.sin(a*n)];
    }
    function testPt(px,py){
      let zx=0,zy=0,len=0;
      for(let k=0;k<testLimit;k++){
        if(zx*zx+zy*zy>65536)break;
        if(isMbrot){
          const nzx=zx*zx-zy*zy+px;zy=2*zx*zy+py;zx=nzx;
        } else {
          const[nx,ny]=intPow(zx,zy,d);zx=nx+px;zy=ny+py;
        }
        len=k+1;
      }
      return len;
    }
    const coarse=[-0.45,-0.35,-0.25,-0.15,-0.08,-0.03,0,0.03,0.08,0.15,0.25,0.35,0.45];
    let bestLen=testPt(cx0,cy0),bestX=cx0,bestY=cy0;
    if(bestLen>=testLimit) return{x:cx0,y:cy0,len:bestLen};
    for(const dx of coarse) for(const dy of coarse){
      if(dx===0&&dy===0)continue;
      const rx=cx0+dx*state.scale,ry=cy0+dy*state.scale/aspect;
      if(isMbrot){
        const qr=(rx-0.25)*(rx-0.25)+ry*ry;
        if(qr*(qr+(rx-0.25))<0.25*ry*ry) return{x:rx,y:ry,len:testLimit};
        if((rx+1)*(rx+1)+ry*ry<0.0625) return{x:rx,y:ry,len:testLimit};
      }
      const len=testPt(rx,ry);
      if(len>bestLen){bestLen=len;bestX=rx;bestY=ry;}
      if(bestLen>=testLimit) return{x:bestX,y:bestY,len:bestLen};
    }
    if(bestLen<testLimit){
      const fineR=state.scale*0.15;
      for(let dx=-10;dx<=10;dx++) for(let dy=-10;dy<=10;dy++){
        const len=testPt(bestX+dx*fineR/10,bestY+dy*fineR/(10*aspect));
        if(len>bestLen){bestLen=len;bestX+=dx*fineR/10;bestY+=dy*fineR/(10*aspect);}
        if(bestLen>=testLimit) return{x:bestX,y:bestY,len:bestLen};
      }
    }
    return{x:bestX,y:bestY,len:bestLen};
  }
};

// ██  INTERACTION STATE  — centralized                           ██


function endInteraction(){
  runtime.interacting=false;
  perturb.scheduleRebuild();
  requestRender();

}

