// Shared helpers for the tools: locate the assembled page and its main script.
const fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const PAGE=path.join(ROOT,'fractal-explorer.html');
function readPage(p=PAGE){return fs.readFileSync(p,'utf8');}
// The main script is the largest <script> block (the other one is decimal.js).
function mainScript(html){
  let best=null;
  for(const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))if(!best||m[1].length>best.text.length)best={text:m[1],start:m.index+m[0].indexOf('>')+1};
  return best;
}
module.exports={fs,path,ROOT,PAGE,readPage,mainScript};
