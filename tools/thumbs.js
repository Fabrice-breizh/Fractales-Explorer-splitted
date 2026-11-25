// Regenerates the embedded WebP thumbnails (home strip and gallery) by drawing each fractal in headless Chrome.
// Usage: node tools/thumbs.js [--ids=63,64] [--quality=50]
//   Default: every fractal. Writes the entries into the src/ file that holds `const EMBEDDED_THUMBS={`,
//   then run `node build.js`. Slow without a GPU (a few minutes for all of them).
const {fs,path,ROOT,PAGE}=require('./_common');
const {chromium}=require('playwright');
const arg=k=>{const a=process.argv.find(x=>x.startsWith('--'+k+'='));return a&&a.split('=')[1];};
const ids=arg('ids')?arg('ids').split(',').map(Number):null,quality=+(arg('quality')||50)/100;
const findSrc=dir=>{for(const f of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,f.name);
  if(f.isDirectory()){const r=findSrc(p);if(r)return r;}else if(/\.js$/.test(f.name)&&fs.readFileSync(p,'utf8').includes('const EMBEDDED_THUMBS={'))return p;}return null;};
(async()=>{
  const srcFile=findSrc(path.join(ROOT,'src'));
  if(!srcFile)throw new Error('EMBEDDED_THUMBS not found under src/');
  const b=await chromium.launch({args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const p=await b.newPage({viewport:{width:800,height:500}});
  await p.addInitScript(()=>{Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
    try{localStorage.setItem('fractal-interface-tour-seen-v3','1');}catch(e){}});
  p.setDefaultTimeout(0);
  await p.goto('file://'+PAGE);await p.waitForTimeout(1500);
  await p.evaluate(()=>{if(typeof miniPause==='function')miniPause();else if(window.miniState)miniState.paused=true;});
  const list=ids||await p.evaluate(()=>FRACTALS.map(f=>f.id));
  const out={};
  for(const ft of list){
    const t0=Date.now();
    out[ft]=await p.evaluate(async([ft,q])=>{
      const W=200,H=125;Thumbs.W=W;Thumbs.H=H;Thumbs.enabled=true;
      // Framing tweaks that make a few thumbnails read better than the default view.
      if(isFractal3D(ft)&&typeof FRACTALS3D!=='undefined'&&ft-FRACTAL_3D_BASE===FRACTALS3D.MANDELBULB)FRACTAL_META[FRACTALS3D.MANDELBULB].home.distance=6.2;
      let url;
      if(ft===24){const c=document.createElement('canvas');c.width=W;c.height=H;const v=Thumbs.view(24);v.scale=2.45;v.cy=new D('0.45');
        await renderBuddhabrotToCtx(c.getContext('2d'),W,H,1200000,true,v);url=c.toDataURL();}
      else if(isFractal3D(ft))url=Thumbs.draw3d(ft);
      else if(isCpuFractal(ft)){const v=Thumbs.view(ft);if(ft===63)v.scale*=0.58;if(ft===46)v.scale*=0.62;url=await Thumbs.drawCpu(ft,v);}
      else url=Thumbs.drawGpu(ft,Thumbs.view(ft));
      const img=new Image();img.src=url;await img.decode();
      const c=document.createElement('canvas');c.width=W;c.height=H;c.getContext('2d').drawImage(img,0,0,W,H);
      return c.toDataURL('image/webp',q).split(',')[1];
    },[ft,quality]);
    console.log('  '+ft+'  '+out[ft].length+' chars  '+((Date.now()-t0)/1000).toFixed(1)+' s');
  }
  await b.close();
  // Chrome embeds an sRGB colour profile (~470 bytes) in each WebP: drop it, browsers assume sRGB anyway.
  const stripIcc=b64=>{
    const buf=Buffer.from(b64,'base64');
    if(buf.toString('ascii',12,16)!=='VP8X')return b64;
    const parts=[];let o=12;
    while(o+8<=buf.length){const id=buf.toString('ascii',o,o+4),len=buf.readUInt32LE(o+4),end=o+8+len+(len&1);
      if(id!=='ICCP')parts.push(buf.subarray(o,end));o=end;}
    const body=Buffer.concat(parts);body[8]&=~0x20;   // VP8X flags: ICC profile bit off
    const head=Buffer.alloc(12);head.write('RIFF',0,'ascii');head.writeUInt32LE(body.length+4,4);head.write('WEBP',8,'ascii');
    return Buffer.concat([head,body]).toString('base64');
  };
  for(const k in out)out[k]=stripIcc(out[k]);
  // Rewrite the entries in place, keeping the existing order; new ids are appended.
  let src=fs.readFileSync(srcFile,'utf8');
  const a=src.indexOf('const EMBEDDED_THUMBS={'),bEnd=src.indexOf('\n};',a);
  const entries=new Map([...src.slice(a,bEnd).matchAll(/(\d+):'([A-Za-z0-9+/=]*)'/g)].map(m=>[+m[1],m[2]]));
  for(const [k,v] of Object.entries(out))entries.set(+k,v);
  const block='const EMBEDDED_THUMBS={\n'+[...entries].map(([k,v])=>k+":'"+v+"'").join(',\n');
  fs.writeFileSync(srcFile,src.slice(0,a)+block+src.slice(bEnd));
  console.log(Object.keys(out).length+' thumbnail(s) written to '+path.relative(ROOT,srcFile)+' — now run: node build.js');
})().catch(e=>{console.error(e);process.exit(1);});
