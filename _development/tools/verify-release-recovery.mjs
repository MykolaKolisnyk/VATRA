import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,readdir,realpath} from 'node:fs/promises';
import {join,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const counts=['accounts','auth_users','feed_posts','community_posts','post_comments','member_notifications','verified_accounts','account_restrictions','admin_audit'];
const tables=['articles','article_drafts','restriction_appeals','dispatches'];
const signatures=['public.claim_post-media-cleanup(text)','private.queue_post-media(bigint,text,text,text)','admin_private.require_staff()','security_private.allowed()'];
const normalizedSignature=k=>k.replaceAll('"','').replace(/\s+/g,'');
const fail=()=>{throw Error('Invalid or incomplete recovery evidence');};
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const sameKeys=(obj,keys)=>record(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const bucketName=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(x);

export function validateInventory(value){
 const v=Array.isArray(value)&&value.length===1?value[0]?.recovery_inventory:value;
 if(!record(v)||typeof v.server_version!=='string'||!/^\d{6}$/.test(v.server_version)||!sameKeys(v.counts,counts)||!counts.every(k=>integer(v.counts[k]))||!sameKeys(v.release_tables,tables)||!tables.every(k=>typeof v.release_tables[k]==='boolean')||typeof v.realtime_notifications!=='boolean')fail();
 if(!record(v.storage)||!Object.keys(v.storage).length||!Object.entries(v.storage).every(([k,b])=>bucketName(k)&&sameKeys(b,['public','objects'])&&typeof b.public==='boolean'&&integer(b.objects)))fail();
 if(!record(v.rpc_fingerprints)||Object.keys(v.rpc_fingerprints).length!==4||!Object.values(v.rpc_fingerprints).every(x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x))||!signatures.every(name=>Object.keys(v.rpc_fingerprints).some(k=>normalizedSignature(k)===name)))fail();
 return v;
}
const stable=x=>record(x)?JSON.stringify(Object.keys(x).sort().map(k=>[k,stable(x[k])])):JSON.stringify(x);
export function compareInventories(source,restored){
 const a=validateInventory(source),b=validateInventory(restored);
 return ['server_version','counts','storage','rpc_fingerprints','realtime_notifications','release_tables'].filter(k=>stable(a[k])!==stable(b[k]));
}
async function digest(path){
 const h=createHash('sha256');
 for await(const chunk of createReadStream(path))h.update(chunk);
 return h.digest('hex');
}
async function storageManifest(root,inventory){
 const rootStat=await lstat(root);if(!rootStat.isDirectory()||rootStat.isSymbolicLink())fail();
 const expected=Object.keys(inventory.storage).sort(), actual=(await readdir(root)).sort();
 if(JSON.stringify(expected)!==JSON.stringify(actual))fail();
 const out=new Map();
 async function walk(path,key){
  const s=await lstat(path);
  if(s.isSymbolicLink())fail();
  if(s.isDirectory()){
   for(const name of await readdir(path))await walk(join(path,name),key+'/'+name);
  }else if(s.isFile()){
   if(s.nlink!==1)fail();
   out.set(key,{size:s.size,sha256:await digest(path)});
  }
  else fail();
 }
 for(const bucket of expected){
  const dir=join(root,bucket),s=await lstat(dir);
  if(!s.isDirectory()||s.isSymbolicLink())fail();
  const before=out.size;await walk(dir,bucket);
  if(out.size-before!==inventory.storage[bucket].objects)fail();
 }
 return out;
}
function nested(a,b){const r=relative(a,b);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));}
export async function verifyRecovery(sourceDir,restoredDir){
 const roots=await Promise.all([lstat(sourceDir),lstat(restoredDir)]);
 if(roots.some(s=>!s.isDirectory()||s.isSymbolicLink()))fail();
 const a=await realpath(sourceDir),b=await realpath(restoredDir);
 if(nested(a,b)||nested(b,a))fail();
 const load=async dir=>{const path=join(dir,'inventory.json'),s=await lstat(path);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>1048576)fail();return validateInventory(JSON.parse(await readFile(path,'utf8')));};
 const [source,restored]=await Promise.all([load(a),load(b)]);
 const differences=compareInventories(source,restored);
 const [left,right]=await Promise.all([storageManifest(join(a,'storage'),source),storageManifest(join(b,'storage'),restored)]);
 let mismatched=0;
 for(const [key,value] of left)if(stable(value)!==stable(right.get(key)))mismatched++;
 for(const key of right.keys())if(!left.has(key))mismatched++;
 return {ok:!differences.length&&!mismatched,differences,sourceObjects:left.size,restoredObjects:right.size,mismatchedObjects:mismatched};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==4)throw Error('Usage: node verify-release-recovery.mjs SOURCE_DIR RESTORED_DIR');
  const result=await verifyRecovery(process.argv[2],process.argv[3]);
  console.log(JSON.stringify(result));
  console.log('Evidence comparison only. This does not certify a complete backup, Auth/RLS functionality or safe production migration.');
  if(!result.ok)process.exitCode=1;
 }catch{console.error('Recovery comparison failed: invalid, missing or unreadable evidence. No file paths or data printed.');process.exitCode=1;}
}
