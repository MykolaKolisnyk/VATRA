import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile,readdir} from "node:fs/promises";
import {assetFiles} from "../../tools/asset-files.mjs";

const assets=new Set();
const digests=new Map();
for(const [kind,extension] of [["js",".js"],["css",".css"]]){
 const root="assets/"+kind;
 for(const file of await assetFiles(root,extension)){
  assert.ok(file.includes("/"),root+"/"+file+": missing section directory");
  const path=root+"/"+file;
  const hash=createHash("sha256").update(await readFile(path)).digest("hex");
  assert.ok(!digests.has(hash),path+": identical copy of "+digests.get(hash));
  digests.set(hash,path);
  assets.add(path);
 }
}

const pages=(await readdir(".")).filter(file=>file.endsWith(".html"));
const localRef=/(?:src|href)\s*=\s*["'](?:\.\/|\/VATRA\/|\/)?(assets\/(?:js|css)\/[^"'?#\s]+)(?:[?#][^"']*)?["']/gi;
for(const page of pages){
 const html=await readFile(page,"utf8"),seen=new Set();
 for(const match of html.matchAll(localRef)){
  const path=match[1];
  assert.ok(assets.has(path),page+": missing "+path);
  assert.ok(!seen.has(path),page+": duplicate direct reference "+path);
  seen.add(path);
 }
}

console.log("VATRA asset structure: "+assets.size+" canonical files and "+pages.length+" HTML routes checked.");
