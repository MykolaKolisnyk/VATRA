import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {randomUUID} from "node:crypto";
const window={};
for(const name of ["article-model","article-persistence"])runInNewContext(await readFile("assets/js/posts/"+name+".js","utf8"),{window,crypto:{randomUUID}});
const {create,list}=window.VATRA_ARTICLE_PERSISTENCE;
const uid=randomUUID(),other=randomUUID(),post=randomUUID(),rows=new Map(),calls=[];
let failPublish=false;
const client={
 from(table){
  assert.equal(table,"article_drafts");
  let op="select",payload,fields,filters=[],orders=[],range;
  const q={
   select(value){fields=value;return q;},insert(value){op="insert";payload=value;return q;},update(value){op="update";payload=value;return q;},
   eq(key,value){filters.push([key,value]);return q;},order(key,value){orders.push([key,value]);return q;},range(a,b){range=[a,b];return q;},
   async single(){return q.maybeSingle();},
   async maybeSingle(){
    calls.push({op,filters,fields});
    if(op==="insert"){const row={...payload,revision:0};rows.set(row.id,row);return {data:row};}
    const row=[...rows.values()].find(r=>filters.every(([k,v])=>r[k]===v));
    if(!row)return {data:null};
    if(op==="update"){const next={...row,...payload,revision:row.revision+1};rows.set(next.id,next);return {data:next};}
    return {data:row};
   },
   then(resolve,reject){calls.push({op,filters,fields,orders,range});return Promise.resolve({data:[...rows.values()].filter(r=>filters.every(([k,v])=>r[k]===v)).map(({blocks,user_id,...r})=>r)}).then(resolve,reject);}
  };return q;
 },
 async rpc(name,args){assert.equal(name,"vatra_publish_article_draft");const row=rows.get(args.p_id);assert.equal(row.revision,args.p_revision);if(failPublish)return {error:new Error("publish failed")};rows.delete(args.p_id);return {data:post};}
};
const value=(title,text="Body")=>({title,blocks:[{type:"paragraph",text}],cover:null,visibility:"friends",comments_enabled:false});
const a=create(client,{userId:uid,owner:"42"});
assert.equal((await a.load()).title,"");
await Promise.all([a.saveDraft(value("First")),a.saveDraft(value("Second"))]);
const id=a.getId();assert.equal(rows.size,1);assert.equal(rows.get(id).title,"Second");
const b=create(client,{userId:uid,owner:"42",draftId:id});
assert.equal((await b.load()).title,"Second");
await a.saveDraft(value("Third"));
await assert.rejects(b.saveDraft(value("Stale")),/conflict/);assert.equal(rows.get(id).title,"Third");
await assert.rejects(create(client,{userId:other,owner:"99",draftId:id}).load(),/unavailable/);
const summaries=await list(client,uid);assert.equal(summaries.length,1);assert.equal(calls.at(-1).fields.includes("blocks"),false);assert.deepEqual(calls.at(-1).range,[0,29]);
failPublish=true;await assert.rejects(a.publish(value("Final")),/publish failed/);assert.equal(rows.get(id).title,"Final");
failPublish=false;assert.equal(await a.publish(value("Final")),post);assert.equal(rows.size,0);
await assert.rejects(a.saveDraft(value("After publication")),/closed/);
b.dispose();await assert.rejects(b.load(),/closed/);
console.log("VATRA article persistence: serialized writes, owner scope, stale revision rejection, bounded listing and atomic publish contract");
