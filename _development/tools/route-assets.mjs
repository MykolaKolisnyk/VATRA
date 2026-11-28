import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {assetFiles} from "./asset-files.mjs";

// Direct local references in HTML, in document order. This is not a runtime trace.
export function directAssetReferences(html){
 const pattern=/(?:src|href)\s*=\s*["'](?:\.\/|\/VATRA\/|\/)?(assets\/(?:js|css)\/[^"'?#\s]+)(?:[?#][^"']*)?["']/gi;
 return [...html.matchAll(pattern)].map(match=>match[1]);
}
export async function routeAssets(root="."){
 const inventory=[];
 for(const kind of ["js","css"]){
  const dir="assets/"+kind;
  for(const path of await assetFiles(join(root,dir),"."+kind))inventory.push(dir+"/"+path);
 }
 const consumers=Object.fromEntries(inventory.sort().map(path=>[path,[]]));
 const routes={};
 for(const page of (await readdir(root)).filter(file=>file.endsWith(".html")).sort()){
  const references=directAssetReferences(await readFile(join(root,page),"utf8"));
  const seen=new Set();
  for(const path of references){
   assert.ok(Object.hasOwn(consumers,path),page+": missing "+path);
   assert.ok(!seen.has(path),page+": duplicate direct reference "+path);
   seen.add(path);consumers[path].push(page);
  }
  routes[page]=references;
 }
 const direct=inventory.filter(path=>consumers[path].length>0).length;
 return {routes,consumers,counts:{routes:Object.keys(routes).length,assets:inventory.length,direct,notDirect:inventory.length-direct}};
}
