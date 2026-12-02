import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,writeFile,rm,symlink,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compareInventories,verifyRecovery} from '../../tools/verify-release-recovery.mjs';
const inventory={server_version:'170012',counts:{accounts:1,auth_users:1,feed_posts:1,community_posts:0,post_comments:0,member_notifications:0,verified_accounts:0,account_restrictions:0,admin_audit:0},storage:{media:{public:false,objects:1}},rpc_fingerprints:{'public."claim_post-media-cleanup"(text)':'1'.repeat(32),'private."queue_post-media"(bigint,text,text,text)':'2'.repeat(32),'admin_private.require_staff()':'3'.repeat(32),'security_private.allowed()':'4'.repeat(32)},realtime_notifications:true,release_tables:{articles:false,article_drafts:false,restriction_appeals:false,dispatches:false}};
test('complete inventory, differences, and missing evidence',()=>{
 assert.deepEqual(compareInventories(inventory,[{recovery_inventory:inventory}]),[]);
 const changed=structuredClone(inventory);changed.counts.accounts++;changed.realtime_notifications=false;
 assert.deepEqual(compareInventories(inventory,changed),['counts','realtime_notifications']);
 delete changed.counts.auth_users;assert.throws(()=>compareInventories(inventory,changed));
 const wrong=structuredClone(inventory);delete wrong.rpc_fingerprints['admin_private.require_staff()'];wrong.rpc_fingerprints['public.require_staff(text)']='3'.repeat(32);assert.throws(()=>compareInventories(inventory,wrong));
});
test('storage comparison checks bytes, missing files, and independent locations',async()=>{
 const root=await mkdtemp(join(tmpdir(),'vatra-recovery-'));
 try{
  const a=join(root,'source'),b=join(root,'restored');
  for(const dir of [a,b]){await mkdir(join(dir,'storage','media'),{recursive:true});await writeFile(join(dir,'inventory.json'),JSON.stringify(inventory));await writeFile(join(dir,'storage','media','fixture.bin'),'abc');}
  assert.equal((await verifyRecovery(a,b)).ok,true);
  await rm(join(b,'storage','media','fixture.bin'));
  await link(join(a,'storage','media','fixture.bin'),join(b,'storage','media','fixture.bin'));
  await assert.rejects(verifyRecovery(a,b),"Hard-linked media is not independent evidence");
  await rm(join(b,'storage','media','fixture.bin'));
  await writeFile(join(b,'storage','media','fixture.bin'),'abc');
  await rm(join(b,'inventory.json'));
  await link(join(a,'inventory.json'),join(b,'inventory.json'));
  await assert.rejects(verifyRecovery(a,b),"Hard-linked inventory is not independent evidence");
  await rm(join(b,'inventory.json'));await writeFile(join(b,'inventory.json'),JSON.stringify(inventory));
  if(process.platform!=='win32'){
   const alias=join(root,'alias');await symlink(b,alias,'dir');
   await assert.rejects(verifyRecovery(a,alias),"Symlinked evidence root is not accepted");
   await rm(alias);
  }
  assert.equal((await verifyRecovery(a,b)).ok,true);
  await writeFile(join(b,'storage','media','fixture.bin'),'abd');
  assert.equal((await verifyRecovery(a,b)).mismatchedObjects,1);
  await rm(join(b,'storage','media','fixture.bin'));
  await assert.rejects(verifyRecovery(a,b));
  await assert.rejects(verifyRecovery(a,a));
  if(process.platform!=='win32'){
   await symlink(join(a,'storage','media','fixture.bin'),join(b,'storage','media','fixture.bin'));await assert.rejects(verifyRecovery(a,b));
   await rm(join(b,'storage'),{recursive:true});await symlink(join(a,'storage'),join(b,'storage'),'dir');await assert.rejects(verifyRecovery(a,b));
  }
 }finally{await rm(root,{recursive:true,force:true});}
});
