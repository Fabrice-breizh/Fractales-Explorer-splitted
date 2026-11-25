// Lists declarations (any scope: functions, const/let/var) whose name is never referenced anywhere.
// Usage: node tools/deadcode.js [page.html]     Report only: check each hit before deleting it.
// Names are matched across the whole script, so a name reused elsewhere hides a dead one (never the reverse).
const {readPage,mainScript}=require('./_common');
const acorn=require('acorn'),walk=require('acorn-walk');
const html=readPage(process.argv[2]),{text}=mainScript(html);
const ast=acorn.parse(text,{ecmaVersion:'latest',sourceType:'script',locations:true});
const decls=[],refs=new Map();
walk.full(ast,n=>{
  if(n.type==='FunctionDeclaration'&&n.id)decls.push({name:n.id.name,node:n,kind:'function'});
  if(n.type==='VariableDeclarator'&&n.id.type==='Identifier')decls.push({name:n.id.name,node:n,kind:'variable'});
});
walk.fullAncestor(ast,(n,anc)=>{
  if(n.type!=='Identifier')return;
  const p=anc[anc.length-2];
  if(p.type==='MemberExpression'&&p.property===n&&!p.computed)return;
  if((p.type==='Property'||p.type==='MethodDefinition')&&p.key===n&&!p.computed&&!p.shorthand)return;
  if((p.type==='VariableDeclarator'||p.type==='FunctionDeclaration')&&p.id===n)return;
  refs.set(n.name,(refs.get(n.name)||0)+1);
});
// names also used as strings in the page markup (onclick="…", data attributes…) count as used
const markup=html.replace(text,'');
const dead=decls.filter(d=>!refs.has(d.name)&&!new RegExp('\\b'+d.name+'\\b').test(markup));
dead.sort((a,b)=>(b.node.end-b.node.start)-(a.node.end-a.node.start));
console.log(dead.length+' unused declaration(s), '+dead.reduce((s,d)=>s+d.node.end-d.node.start,0)+' bytes:');
for(const d of dead)console.log('  '+d.kind+' '+d.name+'  (assembled line '+d.node.loc.start.line+', '+(d.node.end-d.node.start)+' bytes)');
