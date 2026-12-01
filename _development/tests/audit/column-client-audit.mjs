#!/usr/bin/env node
// Read-only exact identifier inventory; never print source lines or credentials.
import {execFileSync} from "node:child_process";
import {readFileSync,lstatSync,realpathSync} from "node:fs";
import {resolve,basename,sep} from "node:path";
import assert from "node:assert/strict";
const doc=readFileSync(new URL("../../docs/column-naming-transition-inventory.md",import.meta.url),"utf8");
const inventory=doc.split("\n").filter(l=>/^\| (public|admin_private|private|session_api|security_private|scheduler|market_private|internal|guest_private|restriction_private) \|/.test(l)).map(l=>{
 const [schema,relation,oldName,newName]=l.slice(1,-1).split("|").map(x=>x.trim());return {schema,relation,oldName,newName};
});
assert.equal(inventory.length,63,"Original scope changed; review inventory deliberately");
assert.ok(inventory.every(x=>/^[a-z][a-z0-9_]*$/.test(x.oldName)&&/^[a-z][a-z0-9_-]*$/.test(x.newName)&&(x.newName.match(/_/g)||[]).length<=1&&!x.newName.includes("vatra_")));
const names=new Set(inventory.map(x=>x.oldName));
const aliases=new Set(["album_photo_likes","avatar_comment_likes","avatar_photo_descriptions","avatar_photo_tags","photo_album_comments","photo_album_summaries","post_comment_likes","post_like_members","post_poll_counts","post_poll_visible_choices","post_poll_voters","post_poll_votes","scheduled_feed_posts","comment_reply_counts","post_engagement_page","vatra_avatar_comment_page","vatra_claim_post_media_cleanup","vatra_comment_page","vatra_comment_thread_page","vatra_finish_post_media_cleanup","vatra_has_block_between","vatra_maintenance_access","vatra_my_restriction","vatra_my_sessions","vatra_my_sessions_v2","vatra_my_sessions_v3","vatra_poll_valid","vatra_register_browser_session","vatra_restriction_notice","vatra_revoke_browser_sessions","vatra_revoke_session","vatra_set_post_pin"]);
const allNames=new Set([...names,...aliases]);
function scan(source){
 const result=[];
 for(const [i,line] of source.split(/\r?\n/).entries()){
  const normalized=line.replace(/%5f|\\u005f|\\x5f/gi,"_");
  const counts=new Map();
  for(const token of normalized.match(/[a-zA-Z_][a-zA-Z0-9_]*/g)||[])if(allNames.has(token))counts.set(token,(counts.get(token)||0)+1);
  for(const [name,count] of counts)result.push({name,line:i+1,count});
 }
 return result;
}
if(process.argv[2]==="--self-test"){
 assert.deepEqual(scan('row.vatra_id; ["vatra_id"]\nfilter=author%5Fvatra%5fid\n"last\\u005fseen\\x5fat"\nmy_vatra_id other_vatra_id_suffix'),[
  {name:"vatra_id",line:1,count:2},{name:"author_vatra_id",line:2,count:1},{name:"last_seen_at",line:3,count:1}
 ]);
 assert.deepEqual(scan("vatra_my_sessions_v3; post_poll_votes; post_poll_votes_other"),[{name:"vatra_my_sessions_v3",line:1,count:1},{name:"post_poll_votes",line:1,count:1}]);
 console.log(JSON.stringify({targets:inventory.length,distinctNames:names.size,legacyAliases:aliases.size,selfTest:"passed"}));
 process.exit(0);
}
const roots=process.argv.slice(2);
assert.equal(roots.length,3);
assert.deepEqual(roots.map(x=>basename(resolve(x)).toLowerCase()).sort(),["audit-source","vatra","vatra-admin"]);
const reports=[];
for(const root of roots){
 const cwd=realpathSync(root);
 const git=args=>execFileSync("git",args,{cwd,encoding:"utf8",maxBuffer:64*1024*1024});
 assert.equal(realpathSync(git(["rev-parse","--show-toplevel"]).trim()),cwd);
 assert.equal(git(["status","--porcelain","--untracked-files=no"]).trim(),"","Checkout must be clean");
 const commit=git(["rev-parse","HEAD"]).trim(),files=[...new Set(git(["ls-files","-z","--cached"]).split("\0").filter(Boolean))];
 const report={repo:basename(cwd),commit,tracked:files.length,textFiles:0,binaryFiles:0,skipped:[],hits:[],totals:{}};
 for(const path of files){
  try{
   const full=resolve(cwd,path),stat=lstatSync(full);
   if(!stat.isFile()||!realpathSync(full).startsWith(cwd+sep)){report.skipped.push({path,reason:"not-regular-file"});continue;}
   if(stat.size>64*1024*1024){report.skipped.push({path,reason:"over-size-limit"});continue;}
   const b=readFileSync(full);
   if(b.includes(0)){report.binaryFiles++;continue;}
   const source=b.toString("utf8");
   if(source.includes("\uFFFD")){report.skipped.push({path,reason:"non-UTF8-or-replacement-character"});continue;}
   report.textFiles++;
   const category=path.startsWith("_development/")||path.startsWith(".github/")?"development":/\.(md|txt|rst)$/i.test(path)?"documentation":"client-candidate";
   for(const hit of scan(source)){
    report.hits.push({path,category,...hit});
    report.totals[category]=(report.totals[category]||0)+hit.count;
   }
  }catch(e){report.skipped.push({path,reason:e.code||"read-failed"});}
 }
 const client=report.hits.filter(x=>x.category==="client-candidate");
 report.aliasNames=Object.fromEntries([...aliases].sort().map(n=>[n,client.filter(x=>x.name===n).reduce((sum,x)=>sum+x.count,0)]));
 report.clientNames=Object.fromEntries([...names].sort().map(n=>[n,client.filter(x=>x.name===n).reduce((s,x)=>s+x.count,0)]));
 reports.push(report);
}
console.log(JSON.stringify({targets:inventory,distinctNames:names.size,legacyAliases:[...aliases],reports,warning:"Exact token scan only. Hits may be DTO keys or unrelated symbols, and absence of hits does not prove disuse. Review dynamic strings, API output fields, generated columns, deployed/cached clients and RLS/Realtime before any DDL."},null,2));
// Known client references are expected here. Only coverage failures fail this inventory job.
process.exitCode=reports.some(r=>r.skipped.length)?1:0;
