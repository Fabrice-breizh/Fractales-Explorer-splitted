// Syntax check of the assembled page's main script, plus identifiers used but declared nowhere.
// Usage: node tools/lint.js [page.html]      (default: fractal-explorer.html; run node build.js first)
// "Event" is reported as undeclared: known false positive.
const {readPage,mainScript}=require('./_common');
const acorn=require('acorn'),walk=require('acorn-walk');
const GLOBALS=new Set(('window document navigator location history localStorage sessionStorage performance console Math JSON Object Array Number String Boolean Date Error TypeError RangeError RegExp Map Set WeakMap WeakSet Promise Symbol Proxy Reflect Intl '+
 'requestAnimationFrame cancelAnimationFrame setTimeout clearTimeout setInterval clearInterval queueMicrotask structuredClone isFinite isNaN parseFloat parseInt undefined NaN Infinity globalThis self '+
 'Float32Array Float64Array Int32Array Uint8Array Uint16Array Uint8ClampedArray Uint32Array ArrayBuffer DataView BigInt TextEncoder TextDecoder URL URLSearchParams Blob File Worker FileReader ImageData Image '+
 'MutationObserver ResizeObserver IntersectionObserver WebGL2RenderingContext OffscreenCanvas VideoFrame VideoEncoder Decimal innerWidth innerHeight devicePixelRatio getComputedStyle '+
 'matchMedia atob btoa prompt alert confirm fetch encodeURIComponent decodeURIComponent arguments HTMLElement Node CustomEvent KeyboardEvent MouseEvent').split(' '));
const html=readPage(process.argv[2]),{text}=mainScript(html);
let ast;
try{ast=acorn.parse(text,{ecmaVersion:'latest',sourceType:'script',locations:true});}
catch(e){console.error('SYNTAX ERROR (main script) line',e.loc&&e.loc.line,':',e.message);process.exit(1);}
const declared=new Set();
const addPattern=p=>{if(!p)return;
  if(p.type==='Identifier')declared.add(p.name);
  else if(p.type==='ObjectPattern')p.properties.forEach(q=>addPattern(q.type==='RestElement'?q.argument:q.value));
  else if(p.type==='ArrayPattern')p.elements.forEach(addPattern);
  else if(p.type==='AssignmentPattern')addPattern(p.left);
  else if(p.type==='RestElement')addPattern(p.argument);};
walk.full(ast,n=>{
  if(n.type==='VariableDeclarator')addPattern(n.id);
  if(/Function/.test(n.type)){if(n.id)declared.add(n.id.name);n.params.forEach(addPattern);}
  if(n.type==='CatchClause')addPattern(n.param);
  if(/Class/.test(n.type)&&n.id)declared.add(n.id.name);
});
const undef=new Map();
walk.fullAncestor(ast,(n,anc)=>{
  if(n.type!=='Identifier')return;
  const p=anc[anc.length-2];
  if(p.type==='MemberExpression'&&p.property===n&&!p.computed)return;
  if((p.type==='Property'||p.type==='PropertyDefinition'||p.type==='MethodDefinition')&&p.key===n&&!p.computed&&!p.shorthand)return;
  if(['LabeledStatement','BreakStatement','ContinueStatement'].includes(p.type))return;
  if(!declared.has(n.name)&&!GLOBALS.has(n.name)&&!undef.has(n.name))undef.set(n.name,n.loc.start.line);
});
console.log('syntax: OK');
console.log('undeclared identifiers:',undef.size?[...undef].map(([k,l])=>k+' (line '+l+')').join(', '):'none');
