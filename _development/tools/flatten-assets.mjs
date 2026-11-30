import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFile,writeFile,rename,readdir,rmdir} from "node:fs/promises";
import {posix as p} from "node:path";

const files=execFileSync("git",["ls-files","-z"],{encoding:"utf8"}).split("\0").filter(Boolean);
const moved=new Map(files.filter(f=>/^assets\/(js|css)\/[^/]+\/.+\.(js|css)$/.test(f)).map(f=>[f,"assets/"+f.split("/")[1]+"/"+p.basename(f)]));
assert.ok(moved.size>80,"Unexpected asset inventory");
assert.equal(new Set(moved.values()).size,moved.size,"Duplicate basename");
for(const dest of moved.values())assert.ok(!files.includes(dest),"Destination exists: "+dest);
const isText=f=>/\.(?:html|js|css|mjs|cjs|json|md|yml|yaml|txt|webmanifest|ts|py)$/.test(f)&&!f.startsWith("assets/i18n/")&&!f.startsWith("_development/supabase/")&&!f.startsWith("assets/fonts/")&&!f.endsWith("flatten-assets.mjs")&&!f.endsWith("flatten-assets.yml");
const short=new Map();
for(const [old,next] of moved){
 const suffix=old.split("/").slice(2).join("/");
 assert.ok(!short.has(suffix),"Ambiguous short path "+suffix);
 short.set(suffix,p.basename(next));
}
const escapeRe=s=>s.replace(/[.*+?^$()|[\]\\]/g,"\\$&");
const replacements=[...moved,...short].sort((a,b)=>b[0].length-a[0].length);
const mapping=new Map(replacements);
const replacePaths=new RegExp("(?<![A-Za-z0-9_-])(?:"+replacements.map(([s])=>escapeRe(s)).join("|")+")(?![A-Za-z0-9_.-])","g");
const escapedMapping=new Map(replacements.map(([a,b])=>[a.replaceAll("/","\\/"),b.replaceAll("/","\\/")]));
const escapedPaths=new RegExp("(?:"+[...escapedMapping.keys()].map(escapeRe).join("|")+")(?![A-Za-z0-9_.-])","g");
const edits=[];
function rebase(raw,old,next){
 if(!raw.startsWith("./")&&!raw.startsWith("../"))return raw;
 const [pathname,suffix=""]=raw.split(/(?=[?#])/s,2);
 const target=p.normalize(p.join(p.dirname(old),pathname));
 const resolved=moved.get(target)||target;
 let relative=p.relative(p.dirname(next),resolved)||".";
 if(!relative.startsWith("."))relative="./"+relative;
 if(pathname.endsWith("/")&&!relative.endsWith("/"))relative+="/";
 return relative+suffix;
}
for(const file of files.filter(isText)){
 const before=await readFile(file,"utf8");
 let after=before;
 const next=moved.get(file)||file;
 if(moved.has(file)&&file.endsWith(".css")){
  after=after.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi,(all,q,value)=>{
   const target=value.trim();
   if(!/^\.\.?\//.test(target))return all;
   return "url("+q+rebase(target,file,next)+q+")";
  });
  after=after.replace(/(@import\s+)(["'])(\.\.?\/[^"']+)\2/g,(_,prefix,q,value)=>prefix+q+rebase(value,file,next)+q);
 }
 if(moved.has(file)&&file.endsWith(".js")){
  after=after.replace(/(["'])((?:\.\.\/)+[^"' \r\n]+)\1/g,(all,q,value)=>{
   const resolved=p.normalize(p.join(p.dirname(file),value.split(/[?#]/,1)[0]));
   return files.includes(resolved)&&resolved.startsWith("assets/")&&!moved.has(resolved)?q+rebase(value,file,next)+q:all;
  });
  after=after.replace(/new URL\((["'])((?:\.\.\/){2,}[^"']*)\1\s*,/g,(all,q,value)=>"new URL("+q+rebase(value,file,next)+q+",");
  after=after.replace(/(["'])(\.\.?\/(?:\.\.\/)*[^"']+\.(?:js|css))\1/g,(all,q,value)=>{
   const resolved=p.normalize(p.join(p.dirname(file),value));
   return moved.has(resolved)?q+rebase(value,file,next)+q:all;
  });
 }
 after=after.replace(replacePaths,s=>mapping.get(s));
 after=after.replace(escapedPaths,s=>escapedMapping.get(s));
 if(file==="_development/tests/audit/check-asset-structure.mjs"){
  assert.ok(after.includes('assert.ok(file.includes("/"),'));
  after=after.replace('assert.ok(file.includes("/"),root+"/"+file+": missing section directory");','assert.ok(!file.includes("/"),root+"/"+file+": unexpected section directory");');
 }
 if(file==="sw.js"){
  const updated=after.replace(/const CACHE="vatra-offline-shell-([^"]+)"/,(_,v)=>'const CACHE="vatra-offline-shell-'+v+'-flat"');
  assert.notEqual(updated,after,"Service worker cache version not updated");
  after=updated;
 }
 if(after!==before){await writeFile(file,after);edits.push(file);}
}
for(const [old,next] of moved)await rename(old,next);
async function clean(dir){
 for(const entry of await readdir(dir,{withFileTypes:true}))if(entry.isDirectory()){
  const child=dir+"/"+entry.name;await clean(child);
  if(!(await readdir(child)).length)await rmdir(child);
 }
}
for(const kind of ["js","css"]){
 const dir="assets/"+kind;await clean(dir);
 const children=await readdir(dir,{withFileTypes:true});
 assert.ok(children.every(e=>e.isFile()),dir+": unexpected nested entries");
}
execFileSync(process.execPath,["_development/tools/revision-assets.mjs","--write"],{stdio:"inherit"});
execFileSync(process.execPath,["_development/tools/revision-assets.mjs"],{stdio:"inherit"});
execFileSync(process.execPath,["_development/tests/audit/check-asset-structure.mjs"],{stdio:"inherit"});
for(const next of moved.values()){
 const s=await readFile(next,"utf8");
 if(next.endsWith(".js"))execFileSync(process.execPath,["--check",next],{stdio:"inherit"});
 assert.ok(!/assets\/(?:js|css)\/[a-z0-9-]+\/[a-z0-9-]+\.(?:js|css)/i.test(s),next+": stale nested asset reference");
}
console.log("Flat assets: "+JSON.stringify({js:[...moved.values()].filter(f=>f.endsWith(".js")).length,css:[...moved.values()].filter(f=>f.endsWith(".css")).length,edited:edits.length}));
