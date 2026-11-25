// ═══════════════════════════════════════════
// 3D FRACTAL ENGINE — WebGL raymarching
// ═══════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════
// 3D FRACTALS — Standalone engine (WebGL1 raymarching)
// Integration into the main project:
//   1. Copy the <style> block into the main CSS (same variables)
//   2. Copy the sidebar HTML + gl3canvas into a new section
//   3. Copy this whole <script> block into the main JS under the guard:
//      if(state3d.ftype === FRACTAL_3D_BASE) { ... }
//   4. Call Fractal3D.init(canvasId) when the fractal changes
//   5. Call Fractal3D.destroy() when returning to 2D fractals
//   CSS variables shared with the project: --bg, --panel, --panel2, --panel3,
//   --text, --text2, --muted, --line, --accent, --accent2
// ══════════════════════════════════════════════════════════════════════════

// ── SHADERS ────────────────────────────────────────────────────────────────
// ── 3D supersampling parameters (declared early for boot access) ──
const SS_STEPS=[0.60,1.0,1.5,2.0,2.5];

const SS_QUALITY_PROFILES={
  ultralight:{targetMs:100,maxStep:0},
  comfort:{targetMs:50,maxStep:1},
  balanced:{targetMs:33,maxStep:2},
  quality:{targetMs:50,maxStep:SS_STEPS.length-1}
};

const SS_CTRL={
  targetMs:  33,
  maxStep:   SS_STEPS.length-1, // the controller manages the cap itself
  slowCount: 0,
  fastCount: 0,
  SLOW_THRESH: 5,
  FAST_THRESH: 25,
  benchDone: TEST_MODE,  // calibration benchmark completed?
  benchFrames: 0,    // accumulated benchmark frames
  benchTotalMs: 0,   // accumulated total time
  BENCH_FRAMES: 12,  // frames pour le benchmark
};



const VS3D_GL2=`#version 300 es
in vec2 p;
void main(){gl_Position=vec4(p,0.0,1.0);}
`;
const VS3D_GL1=`
attribute vec2 p;
void main(){gl_Position=vec4(p,0.0,1.0);}
`;

const FS3D=`
uniform vec2  uRes;
uniform vec3  uCamPos, uCamTarget;
uniform float uFov;
#ifdef FR
const int uFractal=FR;
#else
uniform int uFractal;
#endif
uniform float uBound;
uniform float uPixK;   // surface precision in pixels (0 = fixed epsilon only)
uniform float uPower, uBailout, uEpsilon;
uniform int   uMaxSteps;
uniform float uFar;
uniform float uExposure, uGlow;
uniform int   uShadows, uAO, uFog;
// Orbit traps
uniform int   uTrapType;   // 0=classic 1=sphere 2=planeXY 3=axisZ 4=cube
uniform float uTrapScale;  // trap scale
// Progressive accumulation
uniform int   uFrame;      // frame number (for jitter)

#define AO_STEPS     4
#define FRACTAL_MANDELBULB 0
#define FRACTAL_MANDELBOX  1
#define FRACTAL_MENGER     2
#define FRACTAL_SIERPINSKI 3
#define FRACTAL_JULIA3     4

// ── Utilitaires ────────────────────────────────────────────────
vec3 safeNorm(vec3 v){ return v/max(length(v),1e-8); }
mat3 camBasis(vec3 ro,vec3 ta){
  vec3 ww=safeNorm(ta-ro);
  vec3 ref=abs(ww.y)>0.985?vec3(0,0,1):vec3(0,1,0);
  vec3 uu=safeNorm(cross(ref,ww));
  return mat3(uu,safeNorm(cross(ww,uu)),ww);
}

// Palette: same code and uniforms as the 2D shaders
uniform int   uPal;
uniform float uPalShift, uPalCyc;
uniform vec3  uCP0, uCP1, uCP2, uCP3, uCP4;
uniform float uCPS1, uCPS2, uCPS3;
${GLSL_PAL}

// ── Orbit trap ─────────────────────────────────────────────────
// Return the distance from z to the chosen trap
float orbitTrap(vec3 z, int trapType, float scale){
  if(trapType==1) return abs(length(z)-scale);           // sphere of radius scale
  if(trapType==2) return length(z.xy);                   // plan XY (axe Z)
  if(trapType==3) return abs(z.z);                       // plan XZ (axe Y)
  if(trapType==4){                                        // cube
    vec3 q=abs(z)-vec3(scale);
    return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0);
  }
  return length(z);  // classic: distance to origin
}

// ── Distance estimators ────────────────────────────────────────
vec4 mandelbulbDE(vec3 p){
  vec3 z=p; float dr=1.0,r=0.0,trap=1e9,it=0.0;
  for(int i=0;i<24;i++){
    r=length(z);
    trap=min(trap, orbitTrap(z, uTrapType, uTrapScale));
    if(r>uBailout) break;
    float theta=acos(clamp(z.z/max(r,1e-9),-1.0,1.0));
    float phi=atan(z.y,z.x);
    float zr=pow(r,uPower-1.0);
    dr=zr*uPower*dr+1.0;
    float zr2=zr*r; theta*=uPower; phi*=uPower;
    z=zr2*vec3(sin(theta)*cos(phi),sin(theta)*sin(phi),cos(theta))+p;
    it+=1.0;
  }
  return vec4(0.5*log(max(r,1.000001))*r/max(dr,1e-6), trap, it, r);
}
vec4 mandelboxDE(vec3 p){
  vec3 z=p; float dr=1.0,trap=1e9,it=0.0;
  float scale=mix(1.65,3.25,clamp((uPower-2.0)/14.0,0.0,1.0));
  float fold=mix(0.85,1.8,clamp((uBailout-2.0)/14.0,0.0,1.0));
  float minRad2=0.20,fixedRad2=1.0;
  for(int i=0;i<14;i++){
    z=clamp(z,-fold,fold)*2.0-z;
    float r2=dot(z,z);
    trap=min(trap, orbitTrap(z, uTrapType, uTrapScale));
    float k=1.0;
    if(r2<minRad2) k=fixedRad2/minRad2;
    else if(r2<fixedRad2) k=fixedRad2/max(r2,1e-6);
    z*=k; dr*=abs(k); z=scale*z+p; dr=dr*abs(scale)+1.0; it+=1.0;
  }
  return vec4((length(z)-0.55)/max(abs(dr),1e-6), trap, it, length(z));
}
float sdBox(vec3 p,vec3 b){
  vec3 q=abs(p)-b;
  return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0);
}
vec4 mengerDE(vec3 p){
  float base=mix(0.92,1.18,clamp((uPower-2.0)/14.0,0.0,1.0));
  float gap=mix(0.90,1.12,clamp((uBailout-2.0)/14.0,0.0,1.0));
  float d=sdBox(p,vec3(base)),trap=1e9,it=0.0,s=1.0;
  for(int i=0;i<5;i++){
    vec3 a=mod(p*s,2.0)-1.0; s*=3.0; vec3 r=gap-3.0*abs(a);
    d=max(d,(min(max(r.x,r.y),min(max(r.y,r.z),max(r.z,r.x)))-0.02)/s);
    trap=min(trap,length(r)); it+=1.0;
  }
  return vec4(d,trap,it,s);
}
vec4 sierpinskiDE(vec3 p){
  const float sc=2.0;
  vec3 a1=vec3(1,1,1),a2=vec3(-1,-1,1),a3=vec3(1,-1,-1),a4=vec3(-1,1,-1);
  vec3 z=p; int n=0;
  for(int i=0;i<12;i++){
    vec3 c=a1; float d=dot(z-a1,z-a1);
    float tt=dot(z-a2,z-a2); if(tt<d){d=tt;c=a2;}
    tt=dot(z-a3,z-a3); if(tt<d){d=tt;c=a3;}
    tt=dot(z-a4,z-a4); if(tt<d){c=a4;}
    z=sc*z-c*(sc-1.0); n=i+1;
  }
  return vec4((length(z)-2.0)/pow(sc,float(n)), 0.5+0.5*sin(float(n)*0.8), float(n), length(z));
}
vec4 julia3DE(vec3 p){
  vec4 z=vec4(p,0.0),c=vec4(-0.2,0.6,0.2,0.2);
  float dr=1.0,r=0.0,trap=1e9;
  for(int i=0;i<16;i++){
    r=length(z); if(r>4.0) break;
    trap=min(trap, orbitTrap(z.xyz, uTrapType, uTrapScale));
    z=vec4(z.x*z.x-z.y*z.y-z.z*z.z-z.w*z.w,
           2.0*z.x*z.y,2.0*z.x*z.z,2.0*z.x*z.w)+c;
    dr=2.0*r*dr+1.0;
  }
  return vec4(0.5*log(max(r,1.000001))*r/max(dr,1e-6), trap, 8.0, r);
}
vec4 fractalDE(vec3 p){
  if(uFractal==FRACTAL_MANDELBOX)  return mandelboxDE(p);
  if(uFractal==FRACTAL_MENGER)     return mengerDE(p);
  if(uFractal==FRACTAL_SIERPINSKI) return sierpinskiDE(p);
  if(uFractal==FRACTAL_JULIA3)     return julia3DE(p);
  return mandelbulbDE(p);
}
float mapDE(vec3 p){ return fractalDE(p).x; }

vec3 estimateNormal(vec3 p,float eps){
  float nEps=eps*(uFractal==FRACTAL_MANDELBOX?3.6:2.0);
  vec2 e=vec2(1.0,-1.0)*0.5773*nEps;
  return safeNorm(
    e.xyy*mapDE(p+e.xyy)+e.yyx*mapDE(p+e.yyx)+
    e.yxy*mapDE(p+e.yxy)+e.xxx*mapDE(p+e.xxx));
}
float softShadow(vec3 ro,vec3 rd,float mint,float maxt,float k,float eps){
  float res=1.0,t=mint;
  for(int i=0;i<32;i++){
    float h=mapDE(ro+rd*t);
    if(h<eps*0.5) return 0.0;
    res=min(res,k*h/max(t,1e-4));
    t+=clamp(h,0.02,0.6); if(t>maxt) break;
  }
  return clamp(res,0.0,1.0);
}
float ambientOcclusion(vec3 p,vec3 n){
  float occ=0.0,sca=1.0;
  for(int i=0;i<AO_STEPS;i++){
    float h=0.02+0.06*float(i);
    occ+=(h-mapDE(p+n*h))*sca; sca*=0.7;
  }
  return clamp(1.0-occ,0.0,1.0);
}

// ── Sub-pixel jitter hash ──────────────────────────────────
float hash(vec2 p){
  return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);
}

void main(){
  // Sub-pixel jitter for progressive accumulation
  vec2 jitter=vec2(0.0);
  if(uFrame>0){
    float h=hash(gl_FragCoord.xy+float(uFrame)*17.31);
    jitter=(vec2(h,fract(h*317.0))-0.5)*0.8;
  }
  vec2 uv=(gl_FragCoord.xy+jitter-0.5*uRes)/max(uRes.y,1.0);
  float fl=1.0/tan(radians(uFov)*0.5);
  mat3 cb=camBasis(uCamPos,uCamTarget);
  vec3 ro=uCamPos, rd=safeNorm(cb*vec3(uv,fl));

  float t=0.02,glowAcc=0.0,hitEps=uEpsilon,tMax=uFar;
  // Size of one pixel at unit distance: the surface is resolved to a fraction
  // of a pixel, no finer (finer detail only shows up as grain).
  float pixEps=uPixK/(fl*max(uRes.y,1.0));
  vec4 info=vec4(0.0); bool hit=false,miss=false;
  // Bounding sphere: rays that miss the fractal skip the march entirely,
  // the others start at the entry point and stop at the exit point.
  if(uBound>0.0){
    float bb=dot(ro,rd),hh=bb*bb-dot(ro,ro)+uBound*uBound;
    if(hh<0.0) miss=true;
    else{ hh=sqrt(hh); if(-bb+hh<0.0) miss=true; else{ t=max(t,-bb-hh); tMax=min(tMax,-bb+hh); } }
  }
  // Per-fractal caps: GPU optimization improves with compile-time bounds
  // In GL2, the loop stops at break() without unrolling all MAX_STEPS
  int stepLimit=uMaxSteps;
  if(uFractal==FRACTAL_MANDELBOX  && stepLimit>160) stepLimit=160;
  if(uFractal==FRACTAL_MENGER     && stepLimit>132) stepLimit=132;
  if(uFractal==FRACTAL_SIERPINSKI && stepLimit>96)  stepLimit=96;
  if(uFractal==FRACTAL_JULIA3     && stepLimit>120) stepLimit=120;

  // Overrelaxation: reduces stepping artifacts
  float prevD=1e9, os=0.0;
  for(int i=0;i<LOOPMAX;i++){
    if(i>=stepLimit||miss) break;
    vec3 pos=ro+rd*t;
    info=fractalDE(pos);
    float d=info.x;
    float adaptiveEps=max(uEpsilon*(1.0+0.045*t),pixEps*t);
    if(uFractal==FRACTAL_MANDELBOX) adaptiveEps*=1.25;
    glowAcc+=exp(-9.0*abs(d))*0.013;
    if(d<adaptiveEps){ hit=true; hitEps=adaptiveEps; break; }
    // Overrelaxation: step faster when the surface moves away
    if(d>os){ os=0.38*d*d/max(prevD,1e-6); } else { os=0.0; }
    t+=clamp(d+os, adaptiveEps*0.7, 1.2);
    prevD=d;
    if(uFractal==FRACTAL_MANDELBOX && t>uFar*0.98) break;
    if(t>tMax) break;
  }

  vec3 skyTop=vec3(0.05,0.08,0.14);
  vec3 skyBot=vec3(0.005,0.008,0.015);
  vec3 col=mix(skyBot,skyTop,clamp(0.5+0.5*rd.y,0.0,1.0));
  col+=uGlow*glowAcc*vec3(1.0,0.72,0.35);

  if(hit){
    vec3 pos=ro+rd*t;
    float surfEps=max(uEpsilon,pixEps*t);
    vec3 nor=estimateNormal(pos,surfEps);
    vec3 lightDir=safeNorm(vec3(0.7,0.45,0.55));
    float diff=max(dot(nor,lightDir),0.0);
    float sh=uShadows==1?softShadow(pos+nor*hitEps*6.0,lightDir,0.02,8.0,14.0,surfEps):1.0;
    float ao=uAO==1?ambientOcclusion(pos,nor):1.0;
    vec3 halfV=safeNorm(lightDir-rd);
    float spec=pow(max(dot(nor,halfV),0.0),48.0)*0.35;

    // ── Coloration ──────────────────────────────────────────────
    float itN=clamp(info.z/24.0,0.0,1.0);
    if(uFractal==FRACTAL_MANDELBOX) itN=clamp(info.z/18.0,0.0,1.0);
    if(uFractal==FRACTAL_MENGER)    itN=clamp(info.z/5.0,0.0,1.0);

    // Orbit trap: normalize according to trap type
    float trapMax = uTrapType==0 ? 2.5 :
                    uTrapType==1 ? 1.0 :
                    uTrapType==2 ? 2.0 :
                    uTrapType==3 ? 2.0 : 1.5;
    if(uFractal==FRACTAL_MANDELBOX) trapMax*=0.8;
    float trapN=1.0-clamp(info.y/trapMax,0.0,1.0);

    float bandFreq=uFractal==FRACTAL_MANDELBOX?2.4:6.0;
    float bandMix =uFractal==FRACTAL_MANDELBOX?0.10:0.25;
    float edgeAmp =uFractal==FRACTAL_MANDELBOX?0.08:0.20;
    float rimAmp  =uFractal==FRACTAL_MANDELBOX?0.28:0.55;
    float specAmp =uFractal==FRACTAL_MANDELBOX?0.75:1.20;

    float band=0.5+0.5*cos(bandFreq*info.w+1.8*info.z);
    float edge=pow(1.0-abs(dot(nor,rd)),2.0);

    // Mix orbit trap according to type
    float trapMix = uTrapType==0 ? 0.5 : 0.75; // geometric traps dominate more
    float colorT=mix(itN, trapN, trapMix);
    colorT=mix(colorT,band,bandMix);
    colorT+=edge*edgeAmp;
    colorT=clamp(pow(colorT, uFractal==FRACTAL_MANDELBOX?0.95:0.85),0.0,1.0);

    vec3 base=pal(colorT);
    if(uFractal==FRACTAL_MANDELBOX){
      float luma=dot(base,vec3(0.299,0.587,0.114));
      base=mix(base,vec3(luma),0.18);
    }

    // ── Fresnel ─────────────────────────────────────────────────
    float cosTheta=max(dot(nor,-rd),0.0);
    float F0=0.04; // non-metallic
    float fresnel=F0+(1.0-F0)*pow(1.0-cosTheta,5.0);
    // Fresnel boost on edges -> bright glow
    vec3 fresnelCol=mix(base,vec3(1.0),fresnel*0.6);

    // ── Physical lighting assembly ────────────────────────────
    // Main sun light
    vec3 sunColor=vec3(1.64,1.27,0.99)*0.7;
    // Sky light (hemisphere)
    float sky=0.5+0.5*max(dot(nor,vec3(0.0,1.0,0.0)),0.0);
    vec3 skyColor=vec3(0.16,0.20,0.28)*sky*ao;
    // Back fill light
    float bac=max(0.3+0.7*dot(nor,vec3(-lightDir.x,-0.2,-lightDir.z)),0.0);
    vec3 bacLight=fresnelCol*bac*0.12;
    // Assemblage
    vec3 rim=fresnelCol*pow(1.0-cosTheta,2.2)*rimAmp;
    vec3 amb=fresnelCol*skyColor;
    vec3 lit=fresnelCol*sunColor*diff*sh*ao;
    vec3 hi =mix(vec3(1.0),fresnelCol,0.35)*spec*sh*specAmp;
    col=amb+lit+rim+hi+bacLight;

    if(uFog==1){
      float fog=1.0-exp(-0.04*t*t);
      col=mix(col,mix(skyBot,skyTop,0.75),fog);
    }
  }
  // Exposure tone mapping
  col=vec3(1.0)-exp(-col*(uExposure*0.82));
  // Sigmoid contrast (micro-details)
  col=col*0.6+0.4*col*col*(3.0-2.0*col);
  // Gamma 0.45 (standard sRGB)
  col=pow(clamp(col,0.0,1.0),vec3(0.45));
  // Slight desaturation
  col=mix(col,vec3(dot(col,vec3(0.299,0.587,0.114))),-0.15);
  // Vignettage subtil
  vec2 vUv=gl_FragCoord.xy/uRes;
  float vig=0.5+0.5*pow(16.0*vUv.x*vUv.y*(1.0-vUv.x)*(1.0-vUv.y),0.35);
  col*=vig;
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}

`;

function t3(key){return t('d3.'+key);}

// ── CONSTANTES ─────────────────────────────────────────────────────────────
const FRACTALS3D={MANDELBULB:0,MANDELBOX:1,MENGER:2,SIERPINSKI:3,JULIA3:4};
const FRACTAL_META={
  [FRACTALS3D.MANDELBULB]:{
    name:'Mandelbulb',badge:'Mandelbulb 3D',
    powerLabel:'Puissance',bailoutLabel:'Bailout',
    home:{yaw:0.9,pitch:0.28,distance:8.0,target:[0,0,0],fov:45},
    preset:{power:8.0,bailout:8.0,epsilon:0.00060,maxSteps:180,far:40,
            palette:2,exposure:1.20,glow:0.40,shadows:true,ao:true,fog:false},
    presetUltralight:{power:8.0,bailout:8.0,epsilon:0.00080,maxSteps:48,far:28,
            palette:2,exposure:1.20,glow:0.20,shadows:false,ao:false,fog:false}
  },
  [FRACTALS3D.MANDELBOX]:{
    name:'Mandelbox',badge:'Mandelbox 3D',
    powerLabel:'Scale',bailoutLabel:'Box fold',
    home:{yaw:0.55,pitch:0.15,distance:26.0,target:[0,0,0],fov:62},
    preset:{power:7.2,bailout:6.8,epsilon:0.00035,maxSteps:144,far:45,
            palette:1,exposure:1.10,glow:0.22,shadows:false,ao:true,fog:false},
    presetUltralight:{power:7.2,bailout:6.8,epsilon:0.00060,maxSteps:40,far:32,
            palette:1,exposure:1.10,glow:0.10,shadows:false,ao:false,fog:false}
  },
  [FRACTALS3D.MENGER]:{
    name:'Menger Sponge',badge:'Menger Sponge',
    powerLabel:'Size',bailoutLabel:'Spacing',
    home:{yaw:0.9,pitch:0.28,distance:8.0,target:[0,0,0],fov:42},
    preset:{power:8.2,bailout:8.6,epsilon:0.00055,maxSteps:120,far:22,
            palette:1,exposure:0.95,glow:0.18,shadows:true,ao:true,fog:false},
    presetUltralight:{power:8.2,bailout:8.6,epsilon:0.00080,maxSteps:40,far:16,
            palette:1,exposure:0.95,glow:0.10,shadows:false,ao:false,fog:false}
  },
  [FRACTALS3D.SIERPINSKI]:{
    name:'Sierpiński Tetrahedron',badge:'Sierpiński 3D',
    powerLabel:'—',bailoutLabel:'—',
    home:{yaw:0.6,pitch:0.35,distance:5.0,target:[0,0,0],fov:45},
    preset:{power:8.0,bailout:8.0,epsilon:0.00040,maxSteps:80,far:12,
            palette:0,exposure:1.0,glow:0.45,shadows:true,ao:true,fog:false},
    presetUltralight:{power:8.0,bailout:8.0,epsilon:0.00060,maxSteps:32,far:10,
            palette:0,exposure:1.0,glow:0.20,shadows:false,ao:false,fog:false}
  },
  [FRACTALS3D.JULIA3]:{
    name:'Quaternion Julia',badge:'Julia 3D',
    powerLabel:'—',bailoutLabel:'—',
    home:{yaw:1.1,pitch:0.20,distance:6.0,target:[0,0,0],fov:45},
    preset:{power:8.0,bailout:8.0,epsilon:0.00050,maxSteps:120,far:18,
            palette:1,exposure:0.95,glow:0.28,shadows:true,ao:true,fog:false},
    presetUltralight:{power:8.0,bailout:8.0,epsilon:0.00070,maxSteps:40,far:14,
            palette:1,exposure:0.95,glow:0.15,shadows:false,ao:false,fog:false}
  }
};

// ── STATE ────────────────────────────────────────────────────────────────────
const state3d={
  fractal:FRACTALS3D.MANDELBULB,
  power:8.0, bailout:8.0, epsilon:0.00060,
  maxSteps:180, far:40, palette:2,
  exposure:0.90, glow:0.34,
  shadows:true, ao:true, fog:false, fov:45,
  interactiveScale:true,
  // Camera
  yaw:0.9, pitch:0.28, distance:8.0,
  target:[0,0,0],
  // Automatic rotation
  autoRotate:true, rotSpeed:0.003,
  // Orbit trap
  trapType:0, trapScale:1.0,
  // Progressive accumulation
  accumulate:false, accumFrame:0,
  // Progressive supersampling (internal)
  _ssStep:0, _ssFrameCount:0
};

// ── MATHS ───────────────────────────────────────────────────────────────────
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function mix(a,b,t){return a*(1-t)+b*t;}
function fmt(n,d=2){return Number(n).toFixed(d);}
function add(a,b){return[a[0]+b[0],a[1]+b[1],a[2]+b[2]];}
function sub(a,b){return[a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
function mul(a,s){return[a[0]*s,a[1]*s,a[2]*s];}
function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function cross(a,b){return[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function len(a){return Math.hypot(a[0],a[1],a[2]);}
function norm(a){const l=len(a);return l<1e-9?[0,0,1]:[a[0]/l,a[1]/l,a[2]/l];}
function sanitizeVec(v,fb=[0,0,0]){return v.map((x,i)=>Number.isFinite(x)?x:fb[i]);}

// ── CAMERA ──────────────────────────────────────────────────────────────────
function forward3d(){
  const cp=Math.cos(state3d.pitch);
  return norm([cp*Math.cos(state3d.yaw),Math.sin(state3d.pitch),cp*Math.sin(state3d.yaw)]);
}
function right3d(){
  const f=forward3d();
  let r=cross(f,[0,1,0]);
  if(len(r)<1e-6) r=cross(f,[0,0,1]);
  return norm(r);
}
function up3d(){return norm(cross(right3d(),forward3d()));}
function cameraPos3d(){
  return sub(state3d.target, mul(forward3d(), state3d.distance));
}
function stabilizeCamera3d(){
  state3d.pitch=clamp(state3d.pitch,-1.54,1.54);
  state3d.distance=clamp(state3d.distance,0.35,state3d.fractal===FRACTALS3D.MANDELBOX?45.0:30.0);
  state3d.target=sanitizeVec(state3d.target,[0,0,0]);
}

// ── WEBGL ───────────────────────────────────────────────────────────────────
// GL variables initialized in Fractal3D._init()
let gl3canvas,wrap3d,gl3,prog3d,U3d={},prev3d=0;
let gl3_vbo,canvasW3d=0,canvasH3d=0;
function syncFractalSelectors(ftype=state.ftype){
  const meta=getFractalMeta(ftype);
  const mainSel=$('fracType');
  if(mainSel) mainSel.value=String(ftype);
  const sel3d=$('fractalType3d');
  if(sel3d && meta?.renderer==='3d' && meta.fractal3d!==undefined) sel3d.value=String(meta.fractal3d);
}
let dragging3d=false,lastX3d=0,lastY3d=0,shiftDrag3d=false;
let touches3d={},pinchDist03d=0,pinchScale03d=1;
let interactionUntil3d=0;
let fps3d=0,frameCount3d=0,fpsTime3d=0,toastTimer3d=null;

function applyPreset3d(){
  const meta=FRACTAL_META[state3d.fractal];
  if(!meta||!meta.preset) return; // Guard: unknown fractal
  const isUltralight=(activePerfProfile==='ultralight'||ssQualityProfile==='ultralight');
  const p=(isUltralight&&meta.presetUltralight)?meta.presetUltralight:meta.preset;
  Object.assign(state3d,p);
}
function applyHome3d(){
  const meta2=FRACTAL_META[state3d.fractal];
  if(!meta2||!meta2.home) return; // guard
  const h=meta2.home;
  state3d.yaw=h.yaw; state3d.pitch=h.pitch;
  state3d.distance=h.distance; state3d.target=h.target.slice();
  state3d.fov=h.fov;
  stabilizeCamera3d();
}
function syncUI3d(){
  const meta=FRACTAL_META[state3d.fractal];
  if(!meta) return; // guard: unknown 3D fractal
  const dom=get3dDOM();
  smartSetText(dom.fractalBadge3d,meta.badge);
  const label3d=ux('labels3d');
  let pLabel=meta.powerLabel, bLabel=meta.bailoutLabel;
  if(state3d.fractal===FRACTALS3D.MANDELBULB){pLabel=label3d.power;bLabel='Bailout';}
  if(state3d.fractal===FRACTALS3D.MANDELBOX){pLabel=label3d.scale;bLabel=label3d.box;}
  if(state3d.fractal===FRACTALS3D.MENGER){pLabel=label3d.size;bLabel=label3d.spacing;}
  smartSetText(dom.powerLabel3d,pLabel);
  smartSetText(dom.bailoutLabel3d,bLabel);
  smartSetValue(dom.fractalType3d,state3d.fractal);
  smartSetValue(dom.power3d,state3d.power);
  smartSetValue(dom.bailout3d,state3d.bailout);
  smartSetValue(dom.epsilon3d,Math.round(1+99*(state3d.epsilon-0.00005)/(0.0015-0.00005)));
  smartSetValue(dom.steps3d,state3d.maxSteps);
  smartSetValue(dom.exposure3d,Math.round(state3d.exposure*100));
  smartSetValue(dom.glow3d,Math.round(state3d.glow*100));
  smartSetChecked(dom.shadows3d,state3d.shadows);
  smartSetChecked(dom.ao3d,state3d.ao);
  smartSetValue(dom.fov3d,state3d.fov);
  smartSetChecked(dom.interactiveScale3d,state3d.interactiveScale);
  smartSetChecked(dom.autoRotate3d,state3d.autoRotate);
  smartSetValue(dom.rotSpeed3d,Math.round(state3d.rotSpeed/0.001));
  smartSetText(dom.powerVal3d,fmt(state3d.power,1));
  smartSetText(dom.bailoutVal3d,fmt(state3d.bailout,1));
  smartSetText(dom.epsVal3d,fmt(state3d.epsilon,5));
  smartSetText(dom.stepsVal3d,state3d.maxSteps);
  smartSetText(dom.exposureVal3d,Math.round(state3d.exposure*100)+'%');
  smartSetText(dom.glowVal3d,Math.round(state3d.glow*100)+'%');
  smartSetText(dom.fovVal3d,state3d.fov+'°');
  smartSetText(dom.rotSpeedVal3d,fmt(state3d.rotSpeed/0.001*0.1,1));
  smartSetValue($('trapType3d'),state3d.trapType);
  smartSetValue($('trapScale3d'),Math.round(state3d.trapScale*100));
  smartSetText($('trapScaleVal3d'),fmt(state3d.trapScale,2));
}


// SS_STEPS, SS_QUALITY_PROFILES and SS_CTRL are declared before the 3D block

function _ssApplyProfile(profileKey,persist=true){
  const p=SS_QUALITY_PROFILES[profileKey];
  if(!p) return;
  ssQualityProfile=profileKey;
  SS_CTRL.targetMs=p.targetMs;
  SS_CTRL.maxStep=p.maxStep;
  SS_CTRL.slowCount=0;
  SS_CTRL.fastCount=0;
  // Sync with the global profile when applicable
  // 3D settings no longer overwrite the 2D profile.
  if(persist) storageSet('ss3d_profile_manual',profileKey);
  // Button bar will be refreshed by _ssUpdateProfileUI → buildProfileBtns3d
}
function _ssBenchmark(frameMs){
  if(SS_CTRL.benchDone) return;
  SS_CTRL.benchFrames++;
  SS_CTRL.benchTotalMs+=frameMs;
  if(SS_CTRL.benchFrames<SS_CTRL.BENCH_FRAMES) return;
  // Benchmark completed
  SS_CTRL.benchDone=true;
  const avgMs=SS_CTRL.benchTotalMs/SS_CTRL.BENCH_FRAMES;
  // Recommend a profile based on average frame time at native resolution
  if(avgMs>90)      ssRecommendedProfile='ultralight';
  else if(avgMs>55) ssRecommendedProfile='comfort';
  else if(avgMs>28) ssRecommendedProfile='balanced';
  else              ssRecommendedProfile='quality';
  // Apply the saved profile or the recommended one
  let saved='';
  saved=storageGet('ss3d_profile_manual','');
  const toApply=(saved&&SS_QUALITY_PROFILES[saved])?saved:ssRecommendedProfile;
  _ssApplyProfile(toApply,false);
  // For ultralight: immediately cap maxSteps to avoid further freeze
  if(toApply==='ultralight' && typeof state3d!=='undefined'){
    const cap=PERF_PROFILES.ultralight.maxSteps3d||48;
    state3d.maxSteps=Math.min(state3d.maxSteps, cap);
    if(typeof syncUI3d==='function') syncUI3d();
  }
  // Update the UI with the recommendation
  _ssUpdateProfileUI();
}

// Active SS quality profile
let ssQualityProfile='balanced';
// Benchmark-recommended profile
let ssRecommendedProfile='balanced';

function _ssInitFromProfile(){
  // Start conservatively: the benchmark calibrates afterward
  SS_CTRL.targetMs=50;
  SS_CTRL.maxStep=1; // max native at startup, increases after benchmark
  SS_CTRL.benchDone=TEST_MODE; // test mode: no 3D benchmark
  SS_CTRL.benchFrames=0;
  SS_CTRL.benchTotalMs=0;
  // Load a saved profile if available
  try{
    const saved=storageGet('ss3d_profile_manual','');
    if(saved&&SS_QUALITY_PROFILES[saved]) ssQualityProfile=saved;
  }catch(e){}
}

function buildProfileBtns3d(){
  const bar=document.getElementById('profileBtnBar3d');
  if(!bar) return;
  bar.innerHTML=Object.keys(SS_QUALITY_PROFILES).map(k=>{
    const active=k===ssQualityProfile;
    const rec=k===ssRecommendedProfile;
    const i18nLabel=t3(k);
    return `<button class="prof-btn${active?' active':''}${rec?' rec':''}" data-k="${k}">${i18nLabel}${rec?' ★':''}</button>`;
  }).join('');
  bar.querySelectorAll('.prof-btn').forEach(btn=>{
    btn.onclick=()=>{
      pushHistory3dPoint();
      _ssApplyProfile(btn.dataset.k);
      buildProfileBtns3d();
    };
  });
}
function _ssUpdateProfileUI(){
  buildProfileBtns3d();
}


function _ssMaxStep(){
  // In manual mode: cap defined by the user's slider
  if(ssQualityProfile==='manual') return state3d._ssManualMax||SS_STEPS.length-1;
  return SS_CTRL.maxStep;
}

function _updateSSBar(factor){
  const maxFactor=SS_STEPS[SS_STEPS.length-1];
  const pct=Math.round((factor/maxFactor)*100);
  const stepIdx=SS_STEPS.indexOf(factor);
  const labels=['60%','100%','150%','200%','250%'];
  const stepLabel=stepIdx>=0?labels[stepIdx]:Math.round(factor*100)+'%';
  const bar=document.getElementById('ssProgress3d');
  const fill=document.getElementById('ssFill3d');
  const step=document.getElementById('ssStep3d');
  if(!bar) return;
  const cap=_ssMaxStep();
  const isAtCap=(state3d._ssStep||0)>=cap;
  const isStable=!dragging3d&&!state3d.autoRotate;
  const isBench=!SS_CTRL.benchDone;
  // Always visible while ramping up, benchmarking or interacting
  if(isAtCap&&isStable&&!isBench){
    // Keep visible for 2 seconds after reaching max, then hide
    if(!bar._hideTimer){
      bar._hideTimer=setTimeout(()=>{
        bar.classList.remove('visible');
        bar._hideTimer=null;
      },2000);
    }
  } else {
    if(bar._hideTimer){clearTimeout(bar._hideTimer);bar._hideTimer=null;}
    bar.classList.add('visible');
    if(fill) fill.style.width=pct+'%';
    const prefix=isBench?'⟳ ':'';
    if(step) step.textContent=prefix+stepLabel;
  }
}

// ── Adaptive 3D resolution (R3) ─────────────────────────────────────────────
// Moving (drag, auto-rotation, slider): one full frame per display frame, at a
// resolution level driven by the measured frame time.
// At rest: the image is refined level by level into an offscreen texture, in
// horizontal bands of ~bandMs each, then shown at once. No single draw call can
// stall the GPU for long, whatever the device.
const R3={
  levels:[0.3,0.4,0.55,0.7,0.85,1.0], i:2, ema:0, fast:0, cool:0, vs:16.7,
  ceil:5, ceilUntil:0, penalty:8000, upAt:0,
  baseW:0, baseH:0, sig:'', changeAt:0, needMotion:true, prevMotion:false, lastFull:null,
  rest:null, restDone:false, mspp:0, settleMs:160,
  bandMs:24, restBudgetMs:3000, maxPix:14e6, maxTex:4096,
  PROF:12, pixK:0.5, progs:{}, warm:{}, fbo:null, tex:null, fboW:0, fboH:0, blit:null, px:new Uint8Array(4), lost:false
};
const U3D_NAMES=['uRes','uCamPos','uCamTarget','uFov','uFractal','uPower','uBailout','uEpsilon',
  'uMaxSteps','uFar','uExposure','uGlow','uShadows','uAO','uFog','uBound','uPixK',
  'uTrapType','uTrapScale','uFrame',
  'uPal','uPalShift','uPalCyc','uCP0','uCP1','uCP2','uCP3','uCP4','uCPS1','uCPS2','uCPS3'];
function r3Link(vsSrc,fsSrc){
  const g=gl3;
  const mk=(type,src)=>{const sh=g.createShader(type);g.shaderSource(sh,src);g.compileShader(sh);
    if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw new Error(g.getShaderInfoLog(sh));return sh;};
  const p=g.createProgram();
  g.attachShader(p,mk(g.VERTEX_SHADER,vsSrc));g.attachShader(p,mk(g.FRAGMENT_SHADER,fsSrc));
  g.bindAttribLocation(p,0,'p');g.linkProgram(p);
  if(!g.getProgramParameter(p,g.LINK_STATUS))throw new Error(g.getProgramInfoLog(p));
  return p;
}
// One program per fractal: the fractal index is a compile-time constant, so each
// shader only contains its own distance estimator (shorter compile, no branches).
function prog3dFor(fr){
  let P=R3.progs[fr]; if(P) return P;
  const gl2=gl3._isWebGL2;
  const head=(gl2?'#version 300 es\nprecision highp float;\nout vec4 fragColor;\n#define LOOPMAX uMaxSteps\n'
                 :'precision highp float;\n#define LOOPMAX 256\n')+'#define FR '+fr+'\n';
  const prog=r3Link(gl2?VS3D_GL2:VS3D_GL1,head+(gl2?FS3D.replace(/gl_FragColor/g,'fragColor'):FS3D));
  P={prog,U:{}}; U3D_NAMES.forEach(n=>P.U[n]=gl3.getUniformLocation(prog,n));
  return R3.progs[fr]=P;
}
function _glSetup3d(){
  const g=gl3;
  R3.progs={};R3.warm={};R3.fbo=null;R3.tex=null;R3.fboW=R3.fboH=0;R3.blit=null;R3.rest=null;R3.restDone=false;R3.sig='';R3.lastFull=null;
  R3.maxTex=Math.min(g.getParameter(g.MAX_TEXTURE_SIZE)||4096,(g.getParameter(g.MAX_VIEWPORT_DIMS)||[4096])[0]||4096);
  gl3_vbo=g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER,gl3_vbo);
  g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);
  g.enableVertexAttribArray(0);g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
  g.disable(g.DEPTH_TEST);g.disable(g.CULL_FACE);
  runtime3d.attribLocation=0;runtime3d.dirty=true;
  const P=prog3dFor(state3d.fractal);prog3d=P.prog;U3d=P.U;
}
function bound3d(){
  const s=state3d,k=x=>clamp((x-2)/14,0,1);
  switch(s.fractal){
    case FRACTALS3D.MANDELBOX:{const sc=mix(1.65,3.25,k(s.power)),f=mix(0.85,1.8,k(s.bailout));return 2*f*(sc+1)/(sc-1)*1.7321+0.6;}
    case FRACTALS3D.MENGER:return mix(0.92,1.18,k(s.power))*1.7321+0.6;
    case FRACTALS3D.SIERPINSKI:return 2.35;
    case FRACTALS3D.JULIA3:return 2.1;
    default:return Math.pow(2,1/Math.max(1,s.power-1))+0.7;
  }
}
function r3Dims(f){
  const w=R3.baseW*f,h=R3.baseH*f;
  const k=Math.min(1,Math.sqrt(R3.maxPix/(w*h)),R3.maxTex/w,R3.maxTex/h);
  return [Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k))];
}
function r3SetCanvas(w,h){
  if(gl3canvas.width!==w||gl3canvas.height!==h){gl3canvas.width=w;gl3canvas.height=h;}
  canvasW3d=w;canvasH3d=h;
}
function resize3d(){
  if(!wrap3d||!gl3canvas||!document.body.classList.contains('mode3d')) return;
  const rect=wrap3d.getBoundingClientRect();
  if(rect.width<2 || rect.height<2){
    setTimeout(()=>{ if(document.body.classList.contains('mode3d')) force3DLayoutRecovery(); },50);
    return;
  }
  const dprCap=state3d.fractal===FRACTALS3D.MANDELBOX?0.9:1.0; // DPR max 1.0, supersampling compensates
  const dpr=Math.min(window.devicePixelRatio||1,dprCap);
  const bw=Math.max(rect.width,gl3canvas.clientWidth||0,1)*dpr;
  const bh=Math.max(rect.height,gl3canvas.clientHeight||0,1)*dpr;
  if(bw!==R3.baseW||bh!==R3.baseH||!canvasW3d){R3.baseW=bw;R3.baseH=bh;R3.sig='';wake3d();}
}

// Signature of everything that affects the 3D image.
function sig3d(){
  const c=cameraPos3d(),s=state3d;
  return [c[0],c[1],c[2],s.target[0],s.target[1],s.target[2],s.fov,s.fractal,s.power,s.bailout,s.epsilon,s.maxSteps,s.far,
    state.palette,state.palShift,state.palCycles,s.exposure,s.glow,s.shadows,s.ao,s.trapType,s.trapScale,R3.baseW,R3.baseH,
    JSON.stringify(state.customPalette||0),JSON.stringify(state.customPalPos||0)].join('|');
}
function wake3d(){runtime3d.idle=false;runtime3d.sameFrames=0;}
function r3Uniforms(w,h){
  const g=gl3,P=prog3dFor(state3d.fractal),U=P.U,s=state3d;
  prog3d=P.prog;U3d=U;
  g.useProgram(P.prog);
  g.bindBuffer(g.ARRAY_BUFFER,gl3_vbo);g.enableVertexAttribArray(0);g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
  const cam=cameraPos3d();
  g.uniform2f(U.uRes,w,h);
  g.uniform3f(U.uCamPos,cam[0],cam[1],cam[2]);
  g.uniform3f(U.uCamTarget,s.target[0],s.target[1],s.target[2]);
  g.uniform1f(U.uFov,s.fov);
  g.uniform1f(U.uPower,s.power);
  g.uniform1f(U.uBailout,s.bailout);
  g.uniform1f(U.uEpsilon,s.epsilon);
  g.uniform1i(U.uMaxSteps,s.maxSteps);
  g.uniform1f(U.uFar,s.far);
  g.uniform1f(U.uBound,R3.noBound?0:bound3d());
  g.uniform1f(U.uPixK,R3.pixK);
  g.uniform1i(U.uTrapType,s.trapType|0);
  g.uniform1f(U.uTrapScale,s.trapScale);
  g.uniform1i(U.uFrame,0);
  setPaletteU(g,U);
  g.uniform1f(U.uExposure,s.exposure);
  g.uniform1f(U.uGlow,s.glow);
  g.uniform1i(U.uShadows,s.shadows?1:0);
  g.uniform1i(U.uAO,s.ao?1:0);
  g.uniform1i(U.uFog,0);
}
// Frame-time driven resolution while moving. Only the frame interval is
// available here, so climbing is a cautious trial: a level that proves too
// slow is locked out for a while (doubling each time).
function r3Adapt(ms,now){
  if(!state3d.interactiveScale) return;
  R3.vs=Math.min(R3.vs*1.002,Math.max(ms,4));
  R3.ema=R3.ema?R3.ema*0.75+ms*0.25:ms;
  if(R3.cool>0){R3.cool--;return;}
  const slowT=Math.max(31,R3.vs*1.6),fastT=Math.max(21,R3.vs*1.25);
  if(R3.ema>slowT){
    R3.fast=0;
    if(R3.i>0){
      if(now-R3.upAt<1500){R3.ceil=R3.i-1;R3.ceilUntil=now+R3.penalty;R3.penalty=Math.min(R3.penalty*2,120000);}
      R3.i-=(R3.ema>70&&R3.i>1)?2:1;R3.ema=0;R3.cool=4;
    }
  }else if(R3.ema<fastT){
    if(++R3.fast>=40&&R3.i<R3.levels.length-1&&(R3.i<R3.ceil||now>R3.ceilUntil)){R3.i++;R3.upAt=now;R3.fast=0;R3.ema=0;R3.cool=4;}
  }else R3.fast=0;
}
function r3EnsureTarget(w,h){
  const g=gl3;
  if(!R3.blit){
    const gl2=g._isWebGL2;
    const fs=gl2?'#version 300 es\nprecision mediump float;\nuniform sampler2D T;uniform vec2 R;out vec4 o;\nvoid main(){o=texture(T,gl_FragCoord.xy/R);}'
                :'precision mediump float;\nuniform sampler2D T;uniform vec2 R;\nvoid main(){gl_FragColor=texture2D(T,gl_FragCoord.xy/R);}';
    const prog=r3Link(gl2?VS3D_GL2:VS3D_GL1,fs);
    R3.blit={prog,T:g.getUniformLocation(prog,'T'),R:g.getUniformLocation(prog,'R')};
  }
  if(!R3.fbo){R3.fbo=g.createFramebuffer();R3.tex=g.createTexture();R3.fboW=R3.fboH=0;}
  if(R3.fboW!==w||R3.fboH!==h){
    g.bindTexture(g.TEXTURE_2D,R3.tex);
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
    g.bindFramebuffer(g.FRAMEBUFFER,R3.fbo);
    g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,R3.tex,0);
    const ok=g.checkFramebufferStatus(g.FRAMEBUFFER)===g.FRAMEBUFFER_COMPLETE&&!g.getError();
    g.bindFramebuffer(g.FRAMEBUFFER,null);
    if(!ok){R3.fboW=R3.fboH=0;return false;}
    R3.fboW=w;R3.fboH=h;
  }
  return true;
}
// Fraction of each of n horizontal screen slices (bottom to top) covered by
// the bounding sphere, with the same camera as the shader.
function r3Coverage(n){
  const ro=cameraPos3d(),R=R3.noBound?1e9:bound3d(),out=[];
  if(dot(ro,ro)<=R*R){for(let j=0;j<n;j++)out.push(1);return out;}
  const ww=norm(sub(state3d.target,ro));
  const uu=norm(cross(Math.abs(ww[1])>0.985?[0,0,1]:[0,1,0],ww)),vv=norm(cross(ww,uu));
  const fl=1/Math.tan(state3d.fov*Math.PI/360),asp=R3.baseW/Math.max(R3.baseH,1),c=dot(ro,ro)-R*R,M=24;
  for(let j=0;j<n;j++){
    let hit=0;const v=(j+0.5)/n-0.5;
    for(let i=0;i<M;i++){
      const u=((i+0.5)/M-0.5)*asp;
      const rd=norm(add(add(mul(uu,u),mul(vv,v)),mul(ww,fl))),bq=dot(ro,rd);
      if(bq<0&&bq*bq-c>=0)hit++;
    }
    out.push(hit/M);
  }
  return out;
}
function r3RestLevel(){
  const r=R3.rest;
  [r.w,r.h]=r3Dims(SS_STEPS[r.k]);r.y=0;r.ms=0;r.px=0;
  if(!r3EnsureTarget(r.w,r.h)){
    // No offscreen target: fall back to the smallest level, drawn directly.
    R3.maxPix=Math.max(2e5,Math.min(R3.maxPix,r.w*r.h)/2);r.direct=true;
  }
}
function r3RestStart(){
  const cap=TEST_MODE?0:_ssMaxStep(); // test mode: first level only, no refinement
  let k=Math.min(1,cap);
  const d=r3Dims(SS_STEPS[k]);
  // The last moving frame may already be this exact image at this exact size.
  if(R3.lastFull&&R3.lastFull.sig===R3.sig&&R3.lastFull.w===d[0]&&R3.lastFull.h===d[1]){
    state3d._ssStep=k;
    if(k+1>cap){R3.restDone=true;r3HideBar();return false;}
    k++;
  }
  R3.rest={k,cap,w:0,h:0,y:0,ms:0,px:0,prof:null,fix:0,cal:1.5,direct:false};R3.restDone=false;
  r3RestLevel();
  return true;
}
function r3HideBar(){
  const bar=document.getElementById('ssProgress3d');
  if(bar&&!bar._hideTimer) bar._hideTimer=setTimeout(()=>{bar.classList.remove('visible');bar._hideTimer=null;},1200);
}
function r3RestStep(){
  const r=R3.rest,g=gl3,fr=state3d.fractal;
  if(r.direct){
    r3SetCanvas(r.w,r.h);g.bindFramebuffer(g.FRAMEBUFFER,null);g.disable(g.SCISSOR_TEST);g.viewport(0,0,r.w,r.h);
    r3Uniforms(r.w,r.h);g.drawArrays(g.TRIANGLE_STRIP,0,4);
    state3d._ssStep=r.k;R3.rest=null;R3.restDone=true;r3HideBar();return;
  }
  g.bindFramebuffer(g.FRAMEBUFFER,R3.fbo);
  g.enable(g.SCISSOR_TEST);
  const N=R3.PROF;
  if(!r.prof){
    // Probe (two short timed draws): the fixed cost of a synchronised draw
    // call, then the view at 1/6 scale. Sky is nearly free and the fractal is
    // not, so the measured cost is spread over horizontal slices according to
    // how much of each one the bounding sphere covers; band heights follow it.
    const pw=Math.max(4,Math.min(r.w,Math.round(R3.baseW/6))),ph=Math.max(N,Math.min(r.h,Math.round(R3.baseH/6)));
    g.viewport(0,0,pw,ph);r3Uniforms(pw,ph);
    const sync=()=>{g.drawArrays(g.TRIANGLE_STRIP,0,4);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,R3.px);};
    g.scissor(0,0,1,1);
    sync();R3.warm[fr]=true; // drains pending GPU work (and driver warm-up): not a measurement
    let t0=performance.now();sync();r.fix=performance.now()-t0;
    g.scissor(0,0,pw,ph);
    t0=performance.now();sync();
    const tAll=Math.max(performance.now()-t0-r.fix,0.05);
    g.disable(g.SCISSOR_TEST);
    const cov=r3Coverage(N);let tot=0;for(const c of cov)tot+=c;
    const c=tAll/(pw*ph*Math.max(tot/N,0.02));
    r.prof=cov.map(f=>c*Math.max(f,0.02));
    return;
  }
  const slice=y=>Math.min(N-1,Math.floor(y/r.h*N));
  const worst=(y0,n)=>{let c=0;for(let j=slice(y0),e=slice(y0+n-1);j<=e;j++)c=Math.max(c,r.prof[j]);return c*r.cal;};
  // A band should cost ~bandMs, but never be so small that the fixed cost dominates.
  const budget=Math.max(R3.bandMs,3*r.fix)-r.fix;
  let rows=Math.max(2,Math.min(r.h-r.y,Math.floor(budget/(worst(r.y,1)*r.w))));
  rows=Math.max(2,Math.min(r.h-r.y,Math.floor(budget/(worst(r.y,rows)*r.w))));
  rows=Math.min(rows,r.h-r.y);
  const pred=worst(r.y,rows)*r.w*rows;
  g.viewport(0,0,r.w,r.h);g.scissor(0,r.y,r.w,rows);
  r3Uniforms(r.w,r.h);
  g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,R3.px); // drain pending work (page compositing) so that only this band is timed
  const t0=performance.now();
  g.drawArrays(g.TRIANGLE_STRIP,0,4);
  g.readPixels(0,r.y,1,1,g.RGBA,g.UNSIGNED_BYTE,R3.px); // waits for the band: real cost
  const ms=performance.now()-t0;
  g.disable(g.SCISSOR_TEST);
  r.y+=rows;r.ms+=ms;r.px+=rows*r.w;R3.lastBandMs=ms;
  if(ms-r.fix>2||pred>2){const q=Math.max(ms-r.fix,0.05)/Math.max(pred,0.05);r.cal=clamp(r.cal*(q>1?Math.min(q,4):0.7+0.3*q),0.3,12);}
  if(r.y<r.h) return;
  // Level complete: show it at once.
  if(r.px) R3.mspp=r.ms/r.px;
  g.bindFramebuffer(g.FRAMEBUFFER,null);
  r3SetCanvas(r.w,r.h);g.viewport(0,0,r.w,r.h);
  g.useProgram(R3.blit.prog);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,R3.tex);
  g.uniform1i(R3.blit.T,0);g.uniform2f(R3.blit.R,r.w,r.h);
  g.drawArrays(g.TRIANGLE_STRIP,0,4);
  state3d._ssStep=r.k;
  if(!SS_CTRL.benchDone&&R3.mspp>0){
    // One measured level replaces the former 12-frame benchmark.
    const est=R3.mspp*R3.baseW*R3.baseH;
    SS_CTRL.benchFrames=SS_CTRL.BENCH_FRAMES-1;SS_CTRL.benchTotalMs=est*(SS_CTRL.BENCH_FRAMES-1);
    _ssBenchmark(est);r.cap=_ssMaxStep();
  }
  _updateSSBar(SS_STEPS[r.k]);
  const nk=r.k+1;
  if(nk<=r.cap){
    const [nw,nh]=r3Dims(SS_STEPS[nk]);
    if(nw*nh>r.w*r.h*1.15&&R3.mspp*nw*nh<=R3.restBudgetMs){r.k=nk;r3RestLevel();return;}
  }
  R3.rest=null;R3.restDone=true;r3HideBar();
}
function render3d(force=false){
  if(!gl3||R3.lost||!gl3_vbo) return;
  const now=performance.now();
  const rawDt=(now-prev3d)/1000;          // real frame interval (for measurements)
  const dt=Math.min(rawDt,0.05);          // capped (for animation only)
  prev3d=now;

  if(state3d.autoRotate && !dragging3d){
    state3d.yaw+=state3d.rotSpeed*dt*60;
  }

  stabilizeCamera3d();
  resize3d();
  if(R3.baseW<2||R3.baseH<2) return;

  if(force) R3.sig='';
  const sig=sig3d();
  if(sig!==R3.sig){R3.sig=sig;R3.changeAt=now;R3.rest=null;R3.restDone=false;R3.needMotion=true;}
  const g=gl3;

  if(R3.needMotion){
    // ── Moving: one full frame at the current level ──
    R3.needMotion=false;runtime3d.idle=false;
    const f=state3d.interactiveScale?R3.levels[R3.i]:1.0;
    const [w,h]=r3Dims(f);
    r3SetCanvas(w,h);
    g.bindFramebuffer(g.FRAMEBUFFER,null);g.disable(g.SCISSOR_TEST);g.viewport(0,0,w,h);
    r3Uniforms(w,h);
    g.drawArrays(g.TRIANGLE_STRIP,0,4);
    R3.warm[state3d.fractal]=true;
    R3.lastFull={sig,w,h};
    const frameMs=Math.min(rawDt*1000,250);
    if(R3.prevMotion){
      r3Adapt(frameMs,now);
      // Watchdog: resolution is already at its floor and frames are still
      // very slow -> reduce the number of steps.
      if(frameMs>90&&(R3.i===0||!state3d.interactiveScale)){
        state3d._wdSlowCount=(state3d._wdSlowCount||0)+1;
        if(state3d._wdSlowCount>=6&&state3d.maxSteps>32){
          state3d.maxSteps=Math.max(32,Math.round(state3d.maxSteps*0.75));
          state3d._wdSlowCount=0;
          if(now-(state3d._wdLastToastAt||0)>4000){
            state3d._wdLastToastAt=now;
            if(typeof toast==='function') toast('🌿',t3('autoQualityReduced'));
            if(typeof syncUI3d==='function') syncUI3d();
          }
        }
      }else state3d._wdSlowCount=Math.max(0,(state3d._wdSlowCount||0)-1);
    }
    R3.prevMotion=true;
    _updateSSBar(f);
    frameCount3d++;
  }else{
    R3.prevMotion=false;
    if(dragging3d||now-R3.changeAt<R3.settleMs){runtime3d.idle=false;}
    else if(!R3.restDone){
      // ── At rest: refine by bands, level by level ──
      runtime3d.idle=false;
      if(R3.rest||r3RestStart()) r3RestStep();
    }else{runtime3d.idle=true;}
  }
  if(now-fpsTime3d>=1000){
    fps3d=frameCount3d; frameCount3d=0; fpsTime3d=now;
    if(runtime3d.hudFpsEl){ const nextFps=String(fps3d); if(runtime3d.lastHudFps!==nextFps){ runtime3d.lastHudFps=nextFps; runtime3d.hudFpsEl.textContent=nextFps; } }
    if(runtime3d.hudResEl){ const nextRes=canvasW3d+'×'+canvasH3d; if(runtime3d.lastHudRes!==nextRes){ runtime3d.lastHudRes=nextRes; runtime3d.hudResEl.textContent=nextRes; } }
    updateSideInfos();
  }
  // No requestAnimationFrame here: handled by the loop inside Fractal3D.start
}

let last3dWheelHistoryAt=0;
function pushHistory3dPoint(){
  if(!document.body.classList.contains('mode3d')) return;
  historyStack.push(snapshot());
  if(historyStack.length>80) historyStack.shift();
}
function prepare3dControlHistory(el){
  if(!el || el.dataset.hist3d==='1') return;
  pushHistory3dPoint();
  el.dataset.hist3d='1';
}
function clear3dControlHistory(el){ if(el) delete el.dataset.hist3d; }
function startInteraction3d(){interactionUntil3d=performance.now()+2000; runtime3d.dirty=true; wake3d(); scheduleResize3d(); requestUIUpdate('view');}
function requestRender3dImmediate(){
  runtime3d.dirty=true;
  wake3d();
  if(!document.body.classList.contains('mode3d')) return;
  if(Fractal3D && Fractal3D._running){
    requestAnimationFrame(()=>{
      if(document.body.classList.contains('mode3d') && Fractal3D._running) render3d(true);
    });
  }
}
function _init3d(){
  if(gl3) return;
  _ssInitFromProfile(); // calibrate SS for this session // already initialized
  gl3canvas=document.getElementById('glc3d');
  wrap3d=document.getElementById('canvasWrap');
  gl3=gl3canvas.getContext('webgl2',{antialias:false,powerPreference:'high-performance',preserveDrawingBuffer:true})
       || gl3canvas.getContext('webgl',{antialias:false,powerPreference:'high-performance',preserveDrawingBuffer:true});
  if(!gl3)throw new Error('WebGL is unavailable for 3D rendering');
  gl3._isWebGL2 = !!(gl3 && typeof WebGL2RenderingContext!=='undefined' && gl3 instanceof WebGL2RenderingContext);
  // Check highp support
  if(gl3){
    const pf=gl3.getShaderPrecisionFormat(gl3.FRAGMENT_SHADER,gl3.HIGH_FLOAT);
    if(!pf||pf.precision===0) console.warn('highp float non supporté en fragment shader');
  }

  if(gpuCaps.isMobile){R3.i=1;R3.maxPix=4e6;R3.restBudgetMs=2000;}
  _glSetup3d();
  // Context loss (GPU overload, tab in background on mobile): stop drawing,
  // then rebuild everything with a lower pixel ceiling when the context returns.
  gl3canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();R3.lost=true;},false);
  gl3canvas.addEventListener('webglcontextrestored',()=>{
    R3.maxPix=Math.max(1e6,R3.maxPix/2);R3.i=0;
    try{_glSetup3d();R3.lost=false;wake3d();}catch(err){console.warn('3D context restore failed',err);}
  },false);

  // ── RESIZE (once per actual change) ─────────────────────────────
  canvasW3d=0, canvasH3d=0;
  interactionUntil3d=0;
  const dom3d=get3dDOM();
  runtime3d.hudFpsEl=document.getElementById('sideFps');
  runtime3d.hudResEl=document.getElementById('sideRes');
  runtime3d.autoRotateInput=dom3d.autoRotate3d;

  if(!runtime3d.windowResizeBound){
    runtime3d.windowResizeBound=true;
    window.addEventListener('resize',scheduleResize3d); // force recalc, but grouped by frame
  }

  // ── RENDER LOOP ─────────────────────────────────────────────────────────
  prev3d=performance.now();
  frameCount3d=0, fpsTime3d=0, fps3d=0;


  // ── INTERACTION ──────────────────────────────────────────────────────────────
  dragging3d=false, lastX3d=0, lastY3d=0, shiftDrag3d=false;

 // kept for adaptive resize

  gl3canvas.addEventListener('pointerdown',e=>{
    pushHistory3dPoint();
    dragging3d=true; gl3canvas.classList.add('dragging3d');
    lastX3d=e.clientX; lastY3d=e.clientY;
    shiftDrag3d=e.shiftKey;
    gl3canvas.setPointerCapture(e.pointerId);
    // Permanently disable auto-rotation as soon as the user interacts
    if(state3d.autoRotate){
      state3d.autoRotate=false;
      if(runtime3d.autoRotateInput) runtime3d.autoRotateInput.checked=false;
    }
    startInteraction3d();
  });
  gl3canvas.addEventListener('pointermove',e=>{
    if(!dragging3d) return;
    const dx=e.clientX-lastX3d, dy=e.clientY-lastY3d;
    lastX3d=e.clientX; lastY3d=e.clientY;
    if(shiftDrag3d||e.shiftKey){
      // Panoramique
      const r=right3d(), u=up3d();
      const s=state3d.distance*0.002;
      state3d.target=sub(state3d.target,mul(r,dx*s));
      state3d.target=add(state3d.target,mul(u,dy*s));
    } else {
      // Orbite
      state3d.yaw-=dx*0.005;
      state3d.pitch=clamp(state3d.pitch-dy*0.005,-1.54,1.54);
    }
    stabilizeCamera3d();
    startInteraction3d();
  });
  function stopDrag(){dragging3d=false;gl3canvas.classList.remove('dragging3d');}
  gl3canvas.addEventListener('pointerup',stopDrag);
  gl3canvas.addEventListener('pointercancel',stopDrag);

  // Wheel = zoom
  gl3canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const nowWheel=performance.now();
    if(nowWheel-last3dWheelHistoryAt>700){pushHistory3dPoint();last3dWheelHistoryAt=nowWheel;} 
    const factor=Math.exp(e.deltaY*0.0012);
    state3d.distance=clamp(state3d.distance*factor,0.35,state3d.fractal===FRACTALS3D.MANDELBOX?45.0:30.0);
    startInteraction3d();
  },{passive:false});

  // Double-click = center on this point (simplified JS raycast)
  gl3canvas.addEventListener('dblclick',e=>{
    pushHistory3dPoint();
    const rect=gl3canvas.getBoundingClientRect();
    const x=((e.clientX-rect.left)/rect.width)*2-1;
    const y=1-((e.clientY-rect.top)/rect.height)*2;
    const fl=1.0/Math.tan((state3d.fov*Math.PI/180)*0.5);
    const f=forward3d(),r=right3d(),u=up3d();
    const asp=rect.width/Math.max(rect.height,1);
    const rd=norm([r[0]*x*asp+u[0]*y+f[0]*fl,
                    r[1]*x*asp+u[1]*y+f[1]*fl,
                    r[2]*x*asp+u[2]*y+f[2]*fl]);
    const ro=cameraPos3d();
    // March rapide
    let t=0.1;
    for(let i=0;i<80;i++){
      const p=[ro[0]+rd[0]*t,ro[1]+rd[1]*t,ro[2]+rd[2]*t];
      const d=fractalDistanceJS3d(p);
      if(Math.abs(d)<state3d.epsilon*4){
        state3d.target=p;
        stabilizeCamera3d();
        startInteraction3d();
        toast(t('ui.pointCentered'));
        return;
      }
      t+=Math.max(d,state3d.epsilon*2);
      if(t>state3d.far) break;
    }
  });

  // Touch (mobile)
  touches3d={}, pinchDist03d=0, pinchScale03d=1;
  gl3canvas.addEventListener('touchstart',e=>{
    e.preventDefault();
    pushHistory3dPoint();
    if(window.innerWidth<=1000&&$('sidebar')&&$('sidebar').classList.contains('open')){
      toggleSidebar(false);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(document.body.classList.contains('mode3d')) force3DLayoutRecovery();
      }));
      return;
    }
    if(state3d.autoRotate){
      state3d.autoRotate=false;
      if(runtime3d.autoRotateInput) runtime3d.autoRotateInput.checked=false;
    }
    Array.from(e.changedTouches).forEach(t=>{touches3d[t.identifier]={x:t.clientX,y:t.clientY};});
    const ids=Object.keys(touches3d);
    if(ids.length===2){
      const a=touches3d[ids[0]], b=touches3d[ids[1]];
      pinchDist03d=Math.hypot(a.x-b.x,a.y-b.y);
      pinchScale03d=state3d.distance;
    }
    startInteraction3d();
  },{passive:false});
  gl3canvas.addEventListener('touchmove',e=>{
    e.preventDefault();
    const ids=Object.keys(touches3d);
    if(ids.length===2){
      Array.from(e.changedTouches).forEach(t=>{touches3d[t.identifier]={x:t.clientX,y:t.clientY};});
      const a=touches3d[ids[0]], b=touches3d[ids[1]];
      const d=Math.hypot(a.x-b.x,a.y-b.y);
      state3d.distance=clamp(pinchScale03d*(pinchDist03d/Math.max(d,1)),0.35,34);
    } else if(ids.length===1 && e.changedTouches.length===1){
      const t=e.changedTouches[0];
      const prev=touches3d[t.identifier];
      if(prev){
        state3d.yaw-=(t.clientX-prev.x)*0.005;
        state3d.pitch=clamp(state3d.pitch-(t.clientY-prev.y)*0.005,-1.54,1.54);
        touches3d[t.identifier]={x:t.clientX,y:t.clientY};
      }
    }
    stabilizeCamera3d();
    startInteraction3d();
  },{passive:false});
  gl3canvas.addEventListener('touchend',e=>{
    Array.from(e.changedTouches).forEach(t=>delete touches3d[t.identifier]);
  },{passive:false});

  // ── DISTANCE JS (pour double-clic raycast) ──────────────────────────────────
  function fractalDistanceJS3d(p){
    if(state3d.fractal===FRACTALS3D.MANDELBOX){
      let z=p.slice(),dr=1.0;
      const scale=mix(1.65,3.25,Math.max(0,Math.min(1,(state3d.power-2)/14)));
      const fold=mix(0.85,1.8,Math.max(0,Math.min(1,(state3d.bailout-2)/14)));
      const minRad2=0.20,fixedRad2=1.0;
      for(let i=0;i<14;i++){
        z=[Math.max(-fold,Math.min(fold,z[0]))*2-z[0],
           Math.max(-fold,Math.min(fold,z[1]))*2-z[1],
           Math.max(-fold,Math.min(fold,z[2]))*2-z[2]];
        const r2=z[0]*z[0]+z[1]*z[1]+z[2]*z[2];
        const k=r2<minRad2?fixedRad2/minRad2:(r2<fixedRad2?fixedRad2/Math.max(r2,1e-6):1.0);
        z=[z[0]*k,z[1]*k,z[2]*k]; dr*=Math.abs(k);
        z=[scale*z[0]+p[0],scale*z[1]+p[1],scale*z[2]+p[2]]; dr=dr*Math.abs(scale)+1;
      }
      return (Math.hypot(z[0],z[1],z[2])-0.55)/Math.max(Math.abs(dr),1e-6);
    }
    if(state3d.fractal===FRACTALS3D.MENGER){
      const base=mix(0.92,1.18,Math.max(0,Math.min(1,(state3d.power-2)/14)));
      const gap=mix(0.90,1.12,Math.max(0,Math.min(1,(state3d.bailout-2)/14)));
      const ax=Math.abs(p[0]),ay=Math.abs(p[1]),az=Math.abs(p[2]);
      let d=Math.hypot(Math.max(ax-base,0),Math.max(ay-base,0),Math.max(az-base,0))
            +Math.min(Math.max(ax-base,Math.max(ay-base,az-base)),0),s=1;
      for(let i=0;i<5;i++){
        const a=[((p[0]*s)%2+2)%2-1,((p[1]*s)%2+2)%2-1,((p[2]*s)%2+2)%2-1];
        s*=3;
        const r=[gap-3*Math.abs(a[0]),gap-3*Math.abs(a[1]),gap-3*Math.abs(a[2])];
        d=Math.max(d,(Math.min(Math.max(r[0],r[1]),Math.min(Math.max(r[1],r[2]),Math.max(r[2],r[0])))-0.02)/s);
      }
      return d;
    }
    if(state3d.fractal===FRACTALS3D.SIERPINSKI){
      let z=p.slice(); const scale=2;
      const verts=[[1,1,1],[-1,-1,1],[1,-1,-1],[-1,1,-1]];
      for(let i=0;i<12;i++){
        let best=0,bd=1e9;
        for(let j=0;j<verts.length;j++){
          const d=(z[0]-verts[j][0])**2+(z[1]-verts[j][1])**2+(z[2]-verts[j][2])**2;
          if(d<bd){bd=d;best=j;}
        }
        z=[scale*z[0]-verts[best][0]*(scale-1),
           scale*z[1]-verts[best][1]*(scale-1),
           scale*z[2]-verts[best][2]*(scale-1)];
      }
      return (Math.hypot(z[0],z[1],z[2])-2)/Math.pow(scale,12);
    }
    let z=p.slice(),dr=1,r=0;
    for(let i=0;i<24;i++){
      r=Math.hypot(z[0],z[1],z[2]);
      if(r>state3d.bailout) break;
      const theta=Math.acos(Math.max(-1,Math.min(1,z[2]/Math.max(r,1e-9))));
      const phi=Math.atan2(z[1],z[0]);
      const zr=Math.pow(r,state3d.power-1); dr=zr*state3d.power*dr+1;
      const zr2=zr*r,tt=theta*state3d.power,pp=phi*state3d.power;
      z=[zr2*Math.sin(tt)*Math.cos(pp)+p[0],zr2*Math.sin(tt)*Math.sin(pp)+p[1],zr2*Math.cos(tt)+p[2]];
    }
    return 0.5*Math.log(Math.max(r,1.000001))*r/Math.max(dr,1e-6);
  }

  // ── UI ───────────────────────────────────────────────────────────────────────
  toastTimer3d=null;


  function bindRange3d(id,setter){
    const el=document.getElementById(id);
    if(!el) return;
    el.addEventListener('input',e=>{prepare3dControlHistory(el);setter(+e.target.value);syncUI3d(); requestRender3dImmediate();});
    el.addEventListener('change',()=>clear3dControlHistory(el));
    el.addEventListener('pointerup',()=>clear3dControlHistory(el));
  }
  function bindSelect3d(id,setter){
    const el=document.getElementById(id);
    if(!el) return;
    el.addEventListener('change',e=>{
      pushHistory3dPoint();
      const raw=e.target.value;
      const parsed=Number(raw);
      setter(Number.isFinite(parsed)?parsed:e.target.selectedIndex);
      syncUI3d();
      requestRender3dImmediate();
    });
  }
  function bindCheck3d(id,setter){
    const el=document.getElementById(id);
    if(!el) return;
    el.addEventListener('change',e=>{pushHistory3dPoint();setter(e.target.checked);syncUI3d(); requestRender3dImmediate();});
  }

  // Fractal (hidden selector, synced through the Explorer tab)
  const fractalType3dEl=document.getElementById('fractalType3d');
  if(fractalType3dEl) fractalType3dEl.addEventListener('change',e=>{
    pushHistory3dPoint();
    const idx=+e.target.value;
    const ft=FRACTAL_3D_BASE+idx;
    state.ftype=ft;
    state3d.fractal=idx;
    applyPreset3d(); applyHome3d();
    syncFractalSelectors(ft);
    syncUI3d();
    updateUI();
    syncURL();
    const _m3=FRACTAL_META[state3d.fractal]; if(_m3) toast(_m3.name);
  });

  // Parameters
  bindRange3d('power3d',v=>{state3d.power=v;});
  bindRange3d('bailout3d',v=>{state3d.bailout=v;});
  bindRange3d('epsilon3d',v=>{state3d.epsilon=0.00005+(v-1)/(99)*(0.0015-0.00005);});
  bindRange3d('steps3d',v=>{state3d.maxSteps=v;});
  bindRange3d('exposure3d',v=>{state3d.exposure=v/100;});
  bindRange3d('glow3d',v=>{state3d.glow=v/100;});
  bindRange3d('fov3d',v=>{state3d.fov=v;});
  bindRange3d('rotSpeed3d',v=>{state3d.rotSpeed=v*0.001;});
  bindCheck3d('shadows3d',v=>{state3d.shadows=v;});
  bindCheck3d('ao3d',v=>{state3d.ao=v;});
  bindCheck3d('interactiveScale3d',v=>{state3d.interactiveScale=v;canvasW3d=0;canvasH3d=0;});
  bindCheck3d('autoRotate3d',v=>{state3d.autoRotate=v;if(v) startInteraction3d();syncUI3d(); requestRender3dImmediate();});

  // Actions


  // SS quality profile — boutons générés (même UI que la 2D)
  buildProfileBtns3d();
  bindSelect3d('trapType3d',v=>{state3d.trapType=v;state3d.accumFrame=0;});
  bindRange3d('trapScale3d',v=>{state3d.trapScale=v/100;state3d.accumFrame=0;});
  bindCheck3d('accumulate3d',v=>{state3d.accumulate=v;state3d.accumFrame=0;});
  document.getElementById('resetBtn3d').onclick=()=>{pushHistory3dPoint();applyHome3d();syncUI3d();requestRender3dImmediate();toast(t('ui.viewReset'));};
  document.getElementById('presetBtn3d').onclick=()=>{pushHistory3dPoint();applyPreset3d();syncUI3d();requestRender3dImmediate();toast(t('ui.settingsApplied'));};
  document.getElementById('restartRotateBtn3d').onclick=()=>{pushHistory3dPoint();state3d.autoRotate=true;syncUI3d();requestRender3dImmediate();toast(t('ui.rotationRestarted'));};

  // Mobile sidebar
  // v15 : suppression de l'ancienne logique display:block/none qui perturbait
  // the mobile layout. All opening/closing now goes through
  // toggleSidebar() and the .open class, with forced 3D-render recovery.

  // ── STARTUP ────────────────────────────────────────────────────────────────
  // Started by Fractal3D.start()

  // ── INTERFACE PUBLIQUE Fractal3D ──────────────────────────────────────────

}

var Fractal3D = {
  // Start the 3D engine for a given fractal
  start(fractal3dIndex,{preserveState=false}={}){
    _init3d(); // initialiser le contexte GL si pas encore fait
    state.ftype = FRACTAL_3D_BASE+fractal3dIndex;
    state3d.fractal = fractal3dIndex;
    runtime3d.dirty=true;
    syncFractalSelectors(FRACTAL_3D_BASE+fractal3dIndex);
    if(!preserveState){applyPreset3d();applyHome3d();}
    else stabilizeCamera3d();
    syncUI3d();
    resize3d();
    // Apply ultralight maxSteps cap if the profile is already set
    if(activePerfProfile==='ultralight' && PERF_PROFILES.ultralight.maxSteps3d){
      state3d.maxSteps=Math.min(state3d.maxSteps, PERF_PROFILES.ultralight.maxSteps3d);
    }
    if(!Fractal3D._running){
      Fractal3D._running = true;
      Fractal3D._gen++;
      const gen = Fractal3D._gen;
      const loop = () => {
        if(!Fractal3D._running || gen !== Fractal3D._gen) return;
        if(!document.hidden){
          // When idle, only re-check the scene a few times per second.
          const n=performance.now();
          if(!runtime3d.idle || n-(runtime3d.lastIdleCheck||0)>150){runtime3d.lastIdleCheck=n;render3d();}
        }
        requestAnimationFrame(loop);
      };
      if(!Fractal3D._wakeBound){
        Fractal3D._wakeBound=true;
        ['pointerdown','pointermove','wheel','keydown','input','change','touchstart'].forEach(ev=>
          window.addEventListener(ev,()=>{ if(runtime3d.idle&&document.body.classList.contains('mode3d')) wake3d(); },{passive:true,capture:true}));
      }
      requestAnimationFrame(loop);
      // Pause/resume on page visibility change (screen off, tab switch, app background)
      if(!Fractal3D._visibilityBound){
        Fractal3D._visibilityBound=true;
        document.addEventListener('visibilitychange',()=>{
          if(!document.hidden && Fractal3D._running){
            // Reset prev3d to avoid a huge dt spike on resume
            prev3d=performance.now();
          }
        });
      }
    }
    force3DLayoutRecovery();
  },
  // Change fractal without restarting the loop
  setFractal3d(fractal3dIndex){
    if(state3d.fractal !== fractal3dIndex || state.ftype !== FRACTAL_3D_BASE+fractal3dIndex){
      state.ftype = FRACTAL_3D_BASE+fractal3dIndex;
      state3d.fractal = fractal3dIndex;
      runtime3d.dirty=true;
      syncFractalSelectors(FRACTAL_3D_BASE+fractal3dIndex);
      applyPreset3d();
      applyHome3d();
      syncUI3d();
      requestUIUpdate();
      syncDesktopShell();
      force3DLayoutRecovery();
    }
  },
  // Stop the 3D engine
  stop(){
    Fractal3D._running = false;
    Fractal3D._gen++;
    state3d.autoRotate = true;
    const autoRotateInput=$('autoRotate3d');
    if(autoRotateInput) autoRotateInput.checked = true;
  },
  _running: false,
  _gen: 0,
  _visibilityBound: false
};
// ── END PUBLIC INTERFACE ────────────────────────────────────────────────
