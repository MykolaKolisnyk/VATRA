import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile,readdir} from "node:fs/promises";
import {assetFiles} from "../../tools/asset-files.mjs";
import {directAssetReferences,routeAssets} from "../../tools/route-assets.mjs";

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

const map=await routeAssets();
assert.equal(map.counts.assets,assets.size);
assert.equal(map.counts.direct+map.counts.notDirect,assets.size);
assert.deepEqual(directAssetReferences('<script src="./assets/js/shared/test_file.js?rev=123"></script><link href="/VATRA/assets/css/shared/test.v2.css#x"><script src="https://example.org/assets/js/external.js"></script>'),["assets/js/shared/test_file.js","assets/css/shared/test.v2.css"]);
assert.deepEqual(directAssetReferences('<script src="assets/js/shared/a.js"></script><script src="assets/js/shared/a.js?rev=2"></script>'),["assets/js/shared/a.js","assets/js/shared/a.js"]);
for(const [page,paths] of Object.entries(map.routes))for(const path of paths)
 assert.ok(map.consumers[path].includes(page),"Reverse dependency missing "+path+" -> "+page);
for(const path of ["assets/js/stories/story-views.js","assets/js/stories/story-view-progress.js","assets/js/stories/story-reactions.js"])
 assert.deepEqual(map.consumers[path],[],path+" is lazy, not a direct HTML dependency");
const pages=Object.keys(map.routes);

console.log("VATRA asset structure: "+assets.size+" canonical files and "+pages.length+" HTML routes checked.");
