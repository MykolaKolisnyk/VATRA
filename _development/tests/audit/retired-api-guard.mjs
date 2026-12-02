import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync,lstatSync} from "node:fs";
const manifest=JSON.parse(readFileSync("_development/docs/final-alias-retirement-manifest.json","utf8"));
const retired=[...manifest.views,...manifest.functions].map(x=>x.name);
assert.equal(retired.length,18);
assert.equal(new Set(retired).size,18);
assert.ok(retired.every(n=>/^[a-z][a-z0-9_-]*$/.test(n)));
const pattern=new RegExp("(^|[^A-Za-z0-9_-])("+retired.join("|")+")(?=$|[^A-Za-z0-9_-])","g");
const decode=s=>s.replace(/%([0-9a-f]{2})|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi,(_,a,b,c)=>String.fromCharCode(parseInt(a||b||c,16)));
function scan(source){
 const hits=[];
 for(const [i,line] of source.split(/\r?\n/).entries()){
  for(const match of decode(line).matchAll(pattern))hits.push({line:i+1,name:match[2]});
 }
 return hits;
}
for(const name of retired){
 assert.deepEqual(scan('client.rpc("'+name+'")'),[{line:1,name}]);
 assert.deepEqual(scan('/rest/v1/'+name+'?select=id'),[{line:1,name}]);
 assert.deepEqual(scan(name.replaceAll("_","%5F")),[{line:1,name}]);
 assert.deepEqual(scan("prefix_"+name+"-suffix"),[]);
}
assert.deepEqual(scan('client.rpc("post_engagement-page")\nclient.from("post_poll-voters")\nclient.rpc("my_sessions")\nclient.rpc("register_browser-session")'),[]);
const tracked=execFileSync("git",["ls-files","-z"],{encoding:"utf8",maxBuffer:32*1024*1024}).split("\0").filter(Boolean);
const files=tracked.filter(p=>(!p.startsWith("_development/")&&!p.startsWith(".github/")&&/\.(?:html|js|mjs|cjs|ts|tsx|jsx|json)$/i.test(p))||(/^_development\/supabase\/functions\//.test(p)&&/\.(?:ts|js|json)$/i.test(p)));
assert.ok(files.includes("feed.html")&&files.includes("assets/js/account-guard.js"),"Runtime inventory incomplete");
assert.ok(files.some(p=>p.startsWith("_development/supabase/functions/public-profile-names/")),"Edge inventory incomplete");
const hits=[];
for(const path of files){
 const st=lstatSync(path);
 assert.ok(st.isFile()&&st.size<=32*1024*1024,"Unscannable runtime file: "+path);
 const source=readFileSync(path,"utf8");
 assert.ok(!source.includes("\uFFFD"),"Invalid UTF-8: "+path);
 for(const hit of scan(source))hits.push({path,...hit});
}
assert.deepEqual(hits,[],"Retired API references in runtime sources (paths/lines only)");
console.log("VATRA retired API guard: "+retired.length+" retired names checked across "+files.length+" runtime and Edge source files.");
