import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const path="_development/docs/applied-migration-history-20261201.json";
const manifest=JSON.parse(await readFile(path,"utf8"));
assert.equal(manifest.status,"applied");
assert.equal(manifest.through,"20261201153429");
assert.equal(manifest.migrations.length,39);
const versions=new Set(),expectedFiles=[];
for(const entry of manifest.migrations){
 assert.match(entry.version,/^20261201\d{6}$/);
 assert.match(entry.name,/^[a-z0-9_]+$/);
 assert.match(entry.md5,/^[a-f0-9]{32}$/);
 assert.ok(!versions.has(entry.version),"Duplicate migration version "+entry.version);
 versions.add(entry.version);
 const name=entry.version+"_"+entry.name+".sql";
 assert.equal(entry.path,"_development/supabase/migrations/"+name);
 const bytes=await readFile(entry.path);
 assert.equal(bytes.length,entry.bytes,"Length mismatch: "+name);
 assert.equal(createHash("md5").update(bytes).digest("hex"),entry.md5,"SQL drift: "+name);
 expectedFiles.push(name);
}
assert.deepEqual([...versions],[...versions].sort());
assert.equal([...versions].at(-1),manifest.through);
const files=(await readdir("_development/supabase/migrations")).filter(name=>/^20261201\d{6}_.*\.sql$/.test(name)&&name.slice(0,14)<=manifest.through).sort();
assert.deepEqual(files,expectedFiles.sort(),"Archived migration inventory mismatch");
console.log("VATRA applied migration archive: 39 exact file lengths and MD5 hashes, unique versions, complete recorded interval.");
