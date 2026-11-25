// Lists CSS rules / selectors that target a class or id appearing nowhere else in the page.
// Usage: node tools/css-unused.js [page.html]     Report only: edit src/css/ by hand afterwards.
// Classes built in JS from a prefix ('flag-'+code…) look unused: list such prefixes in DYNAMIC.
const {readPage}=require('./_common');
const DYNAMIC=['flag-'];
const html=readPage(process.argv[2]);
let outside=html;for(const m of html.matchAll(/<style[^>]*>[\s\S]*?<\/style>/g))outside=outside.replace(m[0],'');
const cache=new Map();
const alive=tok=>{
  if(DYNAMIC.some(p=>tok.startsWith(p)))return true;
  if(!cache.has(tok))cache.set(tok,new RegExp('(?<![\\w-])'+tok.replace(/[-]/g,'\\-')+'(?![\\w-])').test(outside));
  return cache.get(tok);
};
const found=[];
function scan(css,ctx){
  let i=0;
  while(i<css.length){
    const j=css.indexOf('{',i);if(j<0)break;
    let d=0,k=j;for(;k<css.length;k++){if(css[k]==='{')d++;else if(css[k]==='}'&&--d===0)break;}
    const head=css.slice(i,j).trim(),body=css.slice(j+1,k);
    if(/^@(media|supports)/.test(head))scan(body,head);
    else if(!head.startsWith('@')){
      const sels=head.split(/,(?![^(]*\))/).map(s=>s.trim());
      const dead=sels.filter(s=>(s.match(/[.#]([A-Za-z_][\w-]*)/g)||[]).some(t=>!alive(t.slice(1))));
      if(dead.length)found.push((dead.length===sels.length?'rule    ':'selector')+'  '+dead.join(', ')+(ctx?'   ['+ctx.slice(0,40)+']':''));
    }
    i=k+1;
  }
}
for(const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g))scan(m[1],'');
console.log(found.length+' unused CSS rule(s)/selector(s):');found.forEach(f=>console.log('  '+f));
