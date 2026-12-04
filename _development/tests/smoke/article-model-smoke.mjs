import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const source=await readFile("assets/js/article-model.js","utf8");
const window={};
runInNewContext(source,{window,URL});
const m=window.ARTICLE_MODEL;
const id="abc12345-1234-1234-1234-abcdef123456";
const image={media_kind:"image",media_path:"42/posts/"+id+".webp"};
const cover={media_kind:"image",media_path:"42/posts/"+id+".png"};
const article={title:"VATRA",blocks:[{type:"paragraph",text:"Український текст"},{type:"media",media:image}],cover:null,visibility:"friends",comments_enabled:false};
assert.equal(m.preview(article,"42").image.media_path,image.media_path);
assert.equal(m.preview({...article,cover},"42").image.media_path,cover.media_path);
assert.equal(m.preview({...article,blocks:[article.blocks[0]]},"42").image,null);
assert.equal(m.preview(article,"42").excerpt,"Український текст");
assert.equal(m.normalize(article,"42",{publish:true}).comments_enabled,false);
assert.equal(m.normalize(article,"42").visibility,"friends");
assert.throws(()=>m.normalize({...article,visibility:"anyone"},"42"),/article-settings/);
assert.throws(()=>m.normalize({...article,cover:{...image,media_path:"43/posts/"+id+".webp"}},"42"),/article-media-path/);
assert.throws(()=>m.normalize({...article,blocks:[{type:"html",text:"<script>"}]},"42"),/article-block-type/);
assert.throws(()=>m.normalize({...article,title:""},"42",{publish:true}),/article-empty/);
const original="🔥".repeat(20000)+"\n  залишити пробіли  ";
assert.equal(m.fromPost(original,"only_me",false).blocks[0].text,original);
assert.equal(m.fromPost(original,"only_me",false).visibility,"only_me");
assert.equal(m.fromPost(original,"only_me",false).comments_enabled,false);
assert.throws(()=>m.fromPost("a".repeat(m.ARTICLE_LIMIT+1)),/article-text-limit/);
assert.throws(()=>m.normalize({...article,blocks:[{type:"paragraph",text:"a".repeat(150000)},{type:"quote",text:"a".repeat(100000)}]},"42"),/article-text-limit/);
assert.equal(Array.from(m.preview({...article,blocks:[{type:"paragraph",text:"🔥".repeat(400)}]},"42").excerpt).length,m.PREVIEW_LIMIT);
assert.equal(m.permalink(id,"https://example.com/VATRA/"),"https://example.com/VATRA/article?id="+id);
assert.throws(()=>m.permalink("../draft","https://example.com/VATRA/"),/article-id/);
console.log("VATRA article model: preview precedence, bounded blocks, audience, media ownership, permalink and lossless post conversion passed.");

const withPreview={...image,preview_path:"42/posts/11111111-1111-4111-8111-111111111111.webp"};
const rich={...article,blocks:[article.blocks[0],{type:"media",media:withPreview,caption:"Caption"}],cover:withPreview};
assert.equal(m.normalize(rich,"42").cover.preview_path,withPreview.preview_path);
assert.equal(m.normalize(rich,"42").blocks[1].media.preview_path,withPreview.preview_path);
assert.throws(()=>m.normalize({...rich,cover:image},"42"),/article-media-conflict/);
assert.throws(()=>m.normalize({...rich,cover:{...withPreview,preview_path:"43/posts/11111111-1111-4111-8111-111111111111.webp"}},"42"),/article-preview-path/);
assert.throws(()=>m.normalize({...rich,cover:{...withPreview,preview_path:image.media_path}},"42"),/article-preview-path/);
assert.throws(()=>m.normalize({...article,cover:{...image,media_path:"42/posts/"+id+".gif"}},"42"),/article-media-kind/);
const distinct=(n,kind="image")=>({type:"media",caption:"",media:{media_kind:kind,media_path:"42/posts/00000000-0000-4000-8000-"+String(n).padStart(12,"0")+(kind==="image"?".webp":".mp4")}});
assert.throws(()=>m.normalize({...article,blocks:Array.from({length:13},(_,i)=>distinct(i))},"42"),/article-media-limit/);
assert.throws(()=>m.normalize({...article,blocks:Array.from({length:5},(_,i)=>distinct(i,"video"))},"42"),/article-media-limit/);
assert.equal(m.normalize({...article,blocks:Array.from({length:12},(_,i)=>distinct(i))},"42").blocks.length,12);
console.log("Article media: private gallery formats, preview ownership, duplicate safety and existing gallery limits verified.");

{
 const reference=blocks=>{
  const normalized=blocks.filter(b=>["paragraph","heading","quote","list"].includes(b.type)).map(b=>b.text).join(" ").replace(/\s+/g," ").trim();
  const chars=Array.from(normalized);
  return chars.length>m.PREVIEW_LIMIT?chars.slice(0,m.PREVIEW_LIMIT-1).join("").trimEnd()+"…":normalized;
 };
 const scenarios=[
  ["   ","\n\t",""],["  Привіт ","🔥\u00a0  світ","\n"],["a".repeat(279),"b"],["a".repeat(278),"🔥"],["🔥".repeat(280)],["🔥".repeat(281)],["a".repeat(279)+" "],["a".repeat(279)+" ", " b"],[" \n".repeat(99990)+"hello"],["a".repeat(199999)+"🔥"]
 ];
 for(const parts of scenarios){
  const blocks=parts.map((text,i)=>({type:i%2?"quote":"paragraph",text}));
  if(parts.length>1)blocks.splice(1,0,{type:"media",media:image});
  assert.equal(m.preview({...article,blocks},"42").excerpt,reference(blocks));
 }
 let random=19;
 for(let i=0;i<120;i++){
  const parts=Array.from({length:i%7+1},()=>Array.from({length:i*3+1},()=>{random=(random*48271)%2147483647;return ["а","😀"," ","\t","\n","\u00a0","x"][random%7];}).join(""));
  const blocks=parts.map(text=>({type:"paragraph",text}));
  assert.equal(m.preview({...article,blocks},"42").excerpt,reference(blocks));
 }
 console.log("Article excerpt: bounded Unicode preview, whitespace and 120 parity fixtures passed.");
}

{
 for(const invalid of ["a\u0000b","a\uD800b","a\uDC00b","\uDC00\uD800"]){
  assert.throws(()=>m.normalize({...article,title:invalid},"42"),/article-text-encoding/);
  assert.throws(()=>m.normalize({...article,blocks:[{type:"paragraph",text:invalid}]},"42"),/article-text-encoding/);
  assert.throws(()=>m.normalize({...article,blocks:[{type:"media",media:image,caption:invalid}]},"42"),/article-text-encoding/);
  assert.throws(()=>m.fromPost(invalid),/article-text-encoding/);
 }
 const unicode="Україна 🇺🇦 🔥 e\u0301 𐍈\n";
 assert.equal(m.fromPost(unicode).blocks[0].text,unicode);
 assert.equal(m.normalize({...article,blocks:[{type:"quote",text:unicode}]},"42").blocks[0].text,unicode);
 console.log("Article text: PostgreSQL-incompatible NUL and isolated surrogates rejected without changing valid Unicode.");
}

for(const bad of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,"9223372036854775808","9999999999999999999","042","42\n",{},true,42n]){
 assert.equal(m.validMember(bad),false);assert.throws(()=>m.normalize(article,bad),/article-settings/);
}
for(const good of [42,"42",Number.MAX_SAFE_INTEGER,"9223372036854775807"])assert.equal(m.validMember(good),true);
console.log("Article identity: canonical positive PostgreSQL bigint strings and safe numeric IDs only.");
