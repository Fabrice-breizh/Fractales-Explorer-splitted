// State serialization — snapshot, apply, URL sync
function snapshot(){
  const base={ftype:state.ftype,cx:state.cx.toFixed(60),cy:state.cy.toFixed(60),scale:state.scale,maxIter:state.maxIter,
    palette:state.palette,palShift:state.palShift,palCycles:state.palCycles,quality:state.quality,customPalette:state.customPalette?JSON.parse(JSON.stringify(state.customPalette)):null,customPalPos:state.customPalPos?[...state.customPalPos]:null,
    doNormal:state.doNormal,nHeight:state.nHeight,nAngle:state.nAngle,nElev:state.nElev,nSpec:state.nSpec,
    doDE:state.doDE,deThick:state.deThick,doTrap:state.doTrap,trapType:state.trapType,trapInt:state.trapInt,trapRad:state.trapRad,
    doStripe:state.doStripe,stripeF:state.stripeF,stripeM:state.stripeM,
    jre:state.jre,jim:state.jim,phoenixP:state.phoenixP,fracExp:state.fracExp,newtonDegree:state.newtonDegree};
  if(isAttractorFractal(state.ftype))attractorParams().forEach((v,i)=>{base[ATTR_KEYS[i]]=v;});
  if(isFractal3D(state.ftype)){
    base.s3d={
      fractal:state3d.fractal,
      trapType:state3d.trapType,trapScale:state3d.trapScale,
      yaw:state3d.yaw,pitch:state3d.pitch,
      distance:state3d.distance,
      target:[state3d.target[0],state3d.target[1],state3d.target[2]],
      fov:state3d.fov,power:state3d.power,bailout:state3d.bailout,
      epsilon:state3d.epsilon,maxSteps:state3d.maxSteps,
      palette3d:state3d.palette,exposure:state3d.exposure,
      glow:state3d.glow,shadows:state3d.shadows?1:0,ao:state3d.ao?1:0,
      far:state3d.far,fog:state3d.fog,autoRotate:state3d.autoRotate,rotSpeed:state3d.rotSpeed,interactiveScale:state3d.interactiveScale,accumulate:state3d.accumulate
    };
  }
  return base;
}
const URL_STATE_DEFAULTS=snapshot();
const URL_ALIAS_TO_KEY={
  v:'version',f:'ftype',x:'cx',y:'cy',z:'scale',i:'maxIter',p:'palette',h:'palShift',c:'palCycles',q:'quality',
  cp:'customPalette',pp:'customPalPos',n:'doNormal',nh:'nHeight',na:'nAngle',ne:'nElev',ns:'nSpec',
  d:'doDE',dt:'deThick',ot:'doTrap',tt:'trapType',ti:'trapInt',tr:'trapRad',s:'doStripe',sf:'stripeF',sm:'stripeM',
  jr:'jre',ji:'jim',pm:'phoenixP',e:'fracExp',nd:'newtonDegree',m:'s3d',aa:'attrA',ab:'attrB',ac:'attrC',ad:'attrD'
};
const URL_KEY_TO_ALIAS=Object.fromEntries(Object.entries(URL_ALIAS_TO_KEY).map(([a,k])=>[k,a]));
const URL_BOOL_KEYS=new Set(['doNormal','doDE','doTrap','doStripe']);
const URL_JSON_KEYS=new Set(['customPalette','customPalPos','s3d']);
const URL_ALWAYS_KEYS=new Set(['ftype','cx','cy','scale','maxIter','palette','palShift','palCycles','quality']);
function compactDecimalString(value){
  const s=String(value);
  if(/[eE]/.test(s)) return s.replace(/\.0+(?=e)/i,'');
  return s.replace(/(\.\d*?[1-9])0+$/,'$1').replace(/\.0+$/,'').replace(/^-0$/,'0');
}
function encodeUrlValue(key,value){
  if(URL_JSON_KEYS.has(key)) return JSON.stringify(value);
  if(URL_BOOL_KEYS.has(key)) return value?'1':'0';
  if(key==='cx'||key==='cy'||key==='scale'||typeof value==='number') return compactDecimalString(value);
  return String(value);
}
function valuesEqual(a,b){
  if(Array.isArray(a)||Array.isArray(b)||(a&&typeof a==='object')||(b&&typeof b==='object')){
    try{return JSON.stringify(a)===JSON.stringify(b);}catch(e){return false;}
  }
  return String(a)===String(b);
}
function shouldIncludeUrlState(key,value){
  if(value===null||value===undefined) return false;
  if(URL_ALWAYS_KEYS.has(key)) return true;
  return !valuesEqual(value,URL_STATE_DEFAULTS[key]);
}
function buildCompactHash(){
  const s=snapshot();
  const params=new URLSearchParams();
  params.set('v','2');
  Object.entries(s).forEach(([key,value])=>{
    if(!shouldIncludeUrlState(key,value)) return;
    const alias=URL_KEY_TO_ALIAS[key]||key;
    params.set(alias,encodeUrlValue(key,value));
  });
  return params.toString();
}
function decodeUrlValue(key,value){
  if(URL_JSON_KEYS.has(key)){
    try{return JSON.parse(value);}catch(e){return undefined;}
  }
  if(URL_BOOL_KEYS.has(key)) return value==='1'||value==='true';
  if(key==='cx'||key==='cy'||key==='quality') return value;
  if(['ftype','maxIter','palette','trapType','newtonDegree'].includes(key)) return +value;
  return isNaN(+value)?value:+value;
}
function parseHashState(hash){
  if(!hash||!hash.startsWith('#')) return null;
  const raw=hash.slice(1);
  if(!raw) return null;
  const params=new URLSearchParams(raw);
  if(!params.size) return null;
  const next={};
  params.forEach((value,paramKey)=>{
    const key=URL_ALIAS_TO_KEY[paramKey]||paramKey;
    if(key==='version') return;
    const decoded=decodeUrlValue(key,value);
    if(decoded!==undefined) next[key]=decoded;
  });
  return next;
}
function sanitizeStatePatch(input){
  if(!input||typeof input!=='object'||Array.isArray(input))return {};
  const out={};
  const number=(obj,key,lo,hi,integer=false)=>{
    const v=obj[key];
    if((typeof v!=='number'&&typeof v!=='string')||v===''||!Number.isFinite(+v))return undefined;
    const n=Math.max(lo,Math.min(hi,+v));return integer?Math.round(n):n;
  };
  const limits={scale:[SAFE_MIN_SCALE,1e6],maxIter:[50,MAX_ITER,true],palette:[0,8,true],palShift:[0,1],palCycles:[0.1,8],
    nHeight:[0.1,8],nAngle:[0,360],nElev:[0,90],nSpec:[0,2],deThick:[0.1,10],trapType:[0,3,true],trapInt:[0,1],trapRad:[1/30,10],
    stripeF:[0.1,20],stripeM:[0,1],jre:[-2,2],jim:[-2,2],phoenixP:[-1,1],fracExp:[2,8],newtonDegree:[3,10,true],
    attrA:[-5,5],attrB:[-5,5],attrC:[-5,5],attrD:[-5,5]};
  for(const [k,r] of Object.entries(limits)){const v=number(input,k,...r);if(v!==undefined)out[k]=v;}
  if(Number.isInteger(+input.ftype)&&FRACTAL_MAP[+input.ftype])out.ftype=+input.ftype;
  for(const k of ['cx','cy']){
    try{if(input[k]!==undefined&&String(input[k]).length<=256){const v=new D(input[k]);if(v.isFinite()&&v.abs().lte(1e6))out[k]=v;}}catch(e){}
  }
  if(['progressive','full','fast'].includes(input.quality))out.quality=input.quality;
  for(const k of ['doNormal','doDE','doTrap','doStripe'])if([true,false,0,1].includes(input[k]))out[k]=!!input[k];
  const cp=input.customPalette;
  if(Array.isArray(cp)&&cp.length===5&&cp.every(c=>Array.isArray(c)&&c.length===3&&c.every(v=>typeof v==='number'&&Number.isFinite(v))))out.customPalette=cp.map(c=>c.map(v=>Math.max(0,Math.min(1,v))));
  const pp=input.customPalPos;
  if(Array.isArray(pp)&&pp.length===3&&pp.every(v=>typeof v==='number'&&Number.isFinite(v))&&pp[0]>0&&pp[2]<1&&pp[0]<pp[1]&&pp[1]<pp[2])out.customPalPos=pp.slice();
  const s=input.s3d;
  if(s&&typeof s==='object'&&!Array.isArray(s)){
    const p={};
    const bounds={fractal:[0,4,true],trapType:[0,4,true],trapScale:[0.01,100],yaw:[-1e6,1e6],pitch:[-1.54,1.54],distance:[0.35,45],fov:[10,120],power:[2,16],bailout:[2,16],epsilon:[0.000001,0.01],maxSteps:[16,512,true],palette3d:[0,8,true],exposure:[0.01,10],glow:[0,10],far:[1,100],rotSpeed:[-1,1]};
    for(const [k,r] of Object.entries(bounds)){const v=number(s,k,...r);if(v!==undefined)p[k]=v;}
    for(const k of ['shadows','ao','fog','autoRotate','interactiveScale','accumulate'])if([true,false,0,1].includes(s[k]))p[k]=!!s[k];
    if(Array.isArray(s.target)&&s.target.length===3&&s.target.every(v=>typeof v==='number'&&Number.isFinite(v)))p.target=s.target.map(v=>Math.max(-1e4,Math.min(1e4,v)));
    if(isFractal3D(out.ftype))p.fractal=getFractal3dIndex(out.ftype);
    out.s3d=p;
  }
  return out;
}
function applyState(next,{push=false,renderNow=true}={}){
  next=sanitizeStatePatch(next);
  if(next.cx!==undefined||next.cy!==undefined||next.ftype!==undefined)clearZoomAnchor();
  if(push)historyStack.push(snapshot());
  state={...state,...next};
  if(next.cx!==undefined)state.cx=next.cx instanceof D?next.cx:new D(next.cx);
  if(next.cy!==undefined)state.cy=next.cy instanceof D?next.cy:new D(next.cy);
  if(historyStack.length>80)historyStack.shift();
  if(next.scale!==undefined||next.ftype!==undefined||next.fracExp!==undefined){perturb.invalidate();}
  // a link or favourite saved before the parameters existed gets the classic ones
  if(next.ftype!==undefined&&ATTR_DEFAULTS[next.ftype]&&next.attrA===undefined)Object.assign(state,ATTR_DEFAULTS[next.ftype]);
  if(next.s3d){
    globalThis.__restore3DState=true;
    const s=next.s3d;
    if(s.fractal!==undefined) state3d.fractal=s.fractal;
    if(s.trapType!==undefined) state3d.trapType=s.trapType;
    if(s.trapScale!==undefined) state3d.trapScale=s.trapScale;
    if(s.yaw!==undefined) state3d.yaw=s.yaw;
    if(s.pitch!==undefined) state3d.pitch=s.pitch;
    if(s.distance!==undefined) state3d.distance=s.distance;
    if(s.target) state3d.target=s.target;
    if(s.fov!==undefined) state3d.fov=s.fov;
    if(s.power!==undefined) state3d.power=s.power;
    if(s.bailout!==undefined) state3d.bailout=s.bailout;
    if(s.epsilon!==undefined) state3d.epsilon=s.epsilon;
    if(s.maxSteps!==undefined) state3d.maxSteps=s.maxSteps;
    if(s.palette3d!==undefined) state3d.palette=s.palette3d;
    if(s.exposure!==undefined) state3d.exposure=s.exposure;
    if(s.glow!==undefined) state3d.glow=s.glow;
    if(s.shadows!==undefined) state3d.shadows=!!s.shadows;
    if(s.ao!==undefined) state3d.ao=!!s.ao;
    for(const key of ['far','fog','autoRotate','rotSpeed','interactiveScale','accumulate']) if(s[key]!==undefined)state3d[key]=s[key];
    state3d.accumFrame=0;
    if(document.body.classList.contains('mode3d'))delete globalThis.__restore3DState;
  }
  if(next.ftype!==undefined && isFractal3D(next.ftype) && renderNow){
    const idx3d=next.ftype-FRACTAL_3D_BASE;
    if(!document.body.classList.contains('mode3d')){
      enterMode3D(idx3d);
    }else{
      syncFractalSelectors(next.ftype);
      if(typeof syncUI3d==='function') syncUI3d();
      updateUI();
      syncURL();
      if(typeof requestRender3dImmediate==='function') requestRender3dImmediate();
    }
    return;
  }
  if(!isFractal3D(state.ftype) && document.body.classList.contains('mode3d')) leaveMode3DFor2D();
  updateUI();syncURL();
  if(renderNow)requestRender();
}
function syncURL(){
  history.replaceState(null,'',location.pathname+location.search+'#'+buildCompactHash());
}
function loadURLState(){
  const next=parseHashState(location.hash);
  if(!next) return;
  applyState(next,{renderNow:false});
  if(next.ftype!==undefined && isFractal3D(next.ftype)){
    const idx3d=next.ftype-FRACTAL_3D_BASE;
    globalThis.__pendingEnterMode3D=idx3d;
  }
}

