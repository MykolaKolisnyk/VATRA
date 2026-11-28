import assert from "node:assert/strict";
import {cp,mkdir,readdir,readFile,writeFile,rm,stat} from "node:fs/promises";
import {resolve,join,extname} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
import {gzipSync} from "node:zlib";
import {assetFiles} from "./asset-files.mjs";
import {transform,version} from "esbuild";
const root=fileURLToPath(new URL("../../",import.meta.url));
const output=resolve(root,"dist");
assert.equal(version,"0.28.2","Use the pinned esbuild version");
assert.notEqual(output,resolve(root),"Refusing to replace source");
await rm(output,{recursive:true,force:true});await mkdir(output,{recursive:true});
const publicFiles=(await readdir(root,{withFileTypes:true})).filter(x=>x.isFile()&&(/\.html$/.test(x.name)||["sw.js","site.webmanifest","sitemap.xml","CNAME","robots.txt","ads.txt",".nojekyll"].includes(x.name)));
for(const entry of publicFiles)await cp(join(root,entry.name),join(output,entry.name));
await cp(join(root,"assets"),join(output,"assets"),{recursive:true});
await writeFile(join(output,".nojekyll"),"");
// Keep the original font in source control; ship only the lossless WOFF2 build.
const fontDir=join(output,"assets","fonts");
const ttf=join(fontDir,"Onest-Variable.ttf"),woff2=join(fontDir,"Onest-Variable.woff2");
const font=JSON.parse(execFileSync(process.env.PYTHON||"python3",[join(root,"_development","tools","convert-onest.py"),ttf,woff2],{encoding:"utf8"}));
const fontReferences=[
 ...publicFiles.filter(file=>file.name.endsWith(".html")||file.name==="sw.js").map(file=>file.name),
 ...(await assetFiles(join(output,"assets","css"),".css")).map(path=>"assets/css/"+path),
 ...(await assetFiles(join(output,"assets","js"),".js")).map(path=>"assets/js/"+path)
];
let fontRefCount=0;
for(const path of fontReferences){
 const file=join(output,path),source=await readFile(file,"utf8");
 if(!source.includes("Onest-Variable.ttf"))continue;
 let updated=source.replaceAll("Onest-Variable.ttf","Onest-Variable.woff2")
  .replaceAll('type="font/ttf"','type="font/woff2"')
  .replaceAll('format("truetype")','format("woff2")');
 if(path==="sw.js")updated=updated.replace(/(const CACHE="vatra-offline-shell-[^"]+)"/,'$1-woff2"');
 assert.ok(!updated.includes("Onest-Variable.ttf"),path+": stale font URL");
 await writeFile(file,updated);
 fontRefCount++;
}
assert.ok(fontRefCount>=3,"Onest references must include HTML, CSS and service worker");
assert.ok((await readFile(join(output,"assets/css/shared/base.css"),"utf8")).includes('format("woff2")'));
assert.ok((await readFile(join(output,"sw.js"),"utf8")).includes('-woff2"'));
assert.ok((await readFile(join(output,"index.html"),"utf8")).includes('type="font/woff2"'));
assert.equal(await readFile(join(fontDir,"OFL.txt"),"utf8"),await readFile(join(root,"assets/fonts/OFL.txt"),"utf8"),"Onest license must ship unchanged");
await rm(ttf);
console.log("VATRA Onest font: "+JSON.stringify(font)+"; "+fontRefCount+" updated files");
let before=0,after=0,count=0;
async function minify(path){
 for(const entry of await readdir(path,{withFileTypes:true})){
  const file=join(path,entry.name);
  if(entry.isDirectory()){await minify(file);continue;}
  const ext=extname(entry.name);if(ext!==".js"&&ext!==".css")continue;
  if(path===output&&entry.name!=="sw.js")continue;
  const original=await readFile(file,"utf8");
  const options=ext===".js"?{loader:"js",minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,legalComments:"inline",charset:"utf8"}:{loader:"css",minify:true,legalComments:"inline",charset:"utf8"};
  const result=await transform(original,{...options,sourcefile:entry.name,target:"esnext"});
  assert.ok(typeof result.code==="string",file+": minifier did not return a string");
  for(const warning of result.warnings)console.warn(file+": "+warning.text);
  await writeFile(file,result.code);before+=Buffer.byteLength(original);after+=Buffer.byteLength(result.code);count++;
 }
}
await minify(output);
execFileSync(process.execPath,[join(root,"_development","tools","revision-assets.mjs"),"--write"],{cwd:output,stdio:"inherit"});
execFileSync(process.execPath,[join(root,"_development","tools","revision-assets.mjs")],{cwd:output,stdio:"inherit"});
for(const page of ["index.html","feed.html","profile.html","marketplace.html","clips.html","club.html","vatra-id.html"]){
 assert.ok((await stat(join(output,page))).size>0,page+" missing from static build");
}
assert.ok(count>10&&after<before,"Expected smaller production assets");
assert.ok(!(await readdir(output)).includes("_development"),"Development files must never ship");
assert.equal(await readFile(join(output,"ads.txt"),"utf8"),await readFile(join(root,"ads.txt"),"utf8"),"Publisher authorization must ship unchanged at /ads.txt");
// Report direct local startup asset references, not network transfer timings.
const routePayloads={};
const assetSizes=new Map();
async function measureAsset(path){
 if(!assetSizes.has(path)){
  const source=await readFile(join(output,path));
  assetSizes.set(path,{bytes:source.length,gzipBytes:gzipSync(source).length});
 }
 return assetSizes.get(path);
}
const localRef=/(?:src|href)\s*=\s*["'](?:\.\/|\/VATRA\/|\/)?(assets\/(?:js|css)\/[a-z0-9/-]+\.(?:js|css))(?:[?#][^"']*)?["']/gi;
for(const entry of publicFiles.filter(file=>file.name.endsWith(".html")).sort((a,b)=>a.name.localeCompare(b.name))){
 const markup=await readFile(join(output,entry.name));
 const refs=[...new Set([...markup.toString("utf8").matchAll(localRef)].map(match=>match[1]))].sort();
 const route={htmlBytes:markup.length,htmlGzipBytes:gzipSync(markup).length,js:{files:0,bytes:0,gzipBytes:0},css:{files:0,bytes:0,gzipBytes:0}};
 for(const path of refs){
  const kind=path.endsWith(".js")?"js":"css";
  const size=await measureAsset(path);
  route[kind].files++;
  route[kind].bytes+=size.bytes;
  route[kind].gzipBytes+=size.gzipBytes;
 }
 routePayloads[entry.name]=route;
 console.log("VATRA startup references "+entry.name+": "+route.js.files+" JS / "+route.css.files+" CSS; "+(route.htmlGzipBytes+route.js.gzipBytes+route.css.gzipBytes)+" estimated gzip bytes");
}
assert.equal(Object.keys(routePayloads).length,publicFiles.filter(file=>file.name.endsWith(".html")).length,"Every public HTML route must have a payload measurement");
const summary={files:count,originalBytes:before,minifiedBytes:after,savedBytes:before-after,font,routePayloads};
console.log("VATRA static build: "+JSON.stringify(summary));
await writeFile(join(root,"build-summary.json"),JSON.stringify(summary,null,2)+"\n");
