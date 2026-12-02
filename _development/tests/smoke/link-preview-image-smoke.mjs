import assert from "node:assert/strict";
import {test} from "node:test";
import {deflateSync} from "node:zlib";
import {extractImageCandidate} from "../../supabase/functions/link-preview/resolver.mjs";
import {makePngThumbnail,resolveThumbnail,inspectCompressedImage,imageEnvelope} from "../../supabase/functions/link-preview/image-thumbnail.mjs";
const crc32=bytes=>{let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}return (crc^0xffffffff)>>>0;};
const chunk=(name,data)=>{const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(name,4);data.copy(b,8);b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;};
function png(w=320,h=180,{animation=false,extra=false}={}){
 const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
 const data=Buffer.alloc((w*3+1)*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*(w*3+1)+1+x*3;data[i]=255;data[i+1]=x%32;data[i+2]=y%32;}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),...(animation?[chunk("acTL",Buffer.alloc(8))]:[]),...(extra?[chunk("tEXt",Buffer.from("Comment\0private metadata"))]:[]),chunk("IDAT",deflateSync(data)),chunk("IEND",Buffer.alloc(0))]);
}
const pageUrl="https://example.com/news",allowedPageHosts=new Set(["example.com"]),allowedImageHosts=new Set(["img.example.com"]);
const html='<head><meta property="og:image" content="https://img.example.com/photo.png"><meta property="og:title" content="Title"></head>';
test("only explicitly approved image hosts and non-sensitive URLs",()=>{
 assert.equal(extractImageCandidate(html,pageUrl,allowedImageHosts),"https://img.example.com/photo.png");
 assert.equal(extractImageCandidate(html,pageUrl,new Set()),null);
 assert.equal(extractImageCandidate('<head><meta property="og:image" content="https://img.example.com/a.png?token=secret"></head>',pageUrl,allowedImageHosts),null);
 assert.equal(extractImageCandidate('<head><meta property="og:image" content="https://127.0.0.1/a.png"></head>',pageUrl,new Set(["127.0.0.1"])),null);
});
test("bounded actual PNG re-encoding, metadata removal, malformed and animated fallback",()=>{
 const result=makePngThumbnail(png(320,180,{extra:true}));
 assert.ok(result);assert.equal(result.contentType,"image/png");assert.equal(result.width,192);assert.equal(result.height,108);
 assert.ok(result.bytes.length<=8192);assert.equal(result.bytes.includes(Buffer.from("private metadata")),false);
 assert.ok(makePngThumbnail(result.bytes));assert.equal(makePngThumbnail(png(20,20,{animation:true})),null);
 assert.equal(makePngThumbnail(Buffer.from("<svg/>")),null);
 const corrupted=png();corrupted[30]^=1;assert.equal(makePngThumbnail(corrupted),null);
 assert.equal(makePngThumbnail(Buffer.concat([png(),Buffer.from("trailing")])),null);
 assert.equal(makePngThumbnail(png(2048,1024)),null);
});
test("pinned retrieval, mixed DNS blocked and missing image fallback",async()=>{
 let fetches=0;
 const options={html,pageUrl,allowedPageHosts,allowedImageHosts,transport:async(url,ip)=>{fetches++;assert.equal(url.hostname,"img.example.com");assert.equal(ip,"8.8.8.8");return png();}};
 assert.equal(await resolveThumbnail({...options,lookup:async()=>["8.8.8.8","10.0.0.1"]}),null);
 assert.equal(await resolveThumbnail({...options,allowedPageHosts:new Set(),lookup:async()=>["8.8.8.8"]}),null);
 assert.equal(fetches,0);assert.ok(await resolveThumbnail({...options,lookup:async()=>["8.8.8.8"]}));assert.equal(fetches,1);
});

test("compressed format headers, limits and no source URL in image envelope",()=>{
 const jpeg=Buffer.from([255,216,255,192,0,17,8,0,32,0,48,3,1,17,0,2,17,0,3,17,0,255,217]);
 assert.deepEqual(inspectCompressedImage(jpeg),{type:"image/jpeg",width:48,height:32});
 assert.equal(imageEnvelope(jpeg).sourceImage.type,"image/jpeg");
 const oversized=Buffer.from(jpeg);oversized[9]=16;assert.equal(inspectCompressedImage(oversized),null);
 const webp=Buffer.alloc(26);webp.write("RIFF");webp.writeUInt32LE(18,4);webp.write("WEBPVP8L",8);webp.writeUInt32LE(5,16);webp[20]=47;webp.writeUInt32LE(47|(31<<14),21);
 assert.deepEqual(inspectCompressedImage(webp),{type:"image/webp",width:48,height:32});
 assert.equal(imageEnvelope(webp).sourceImage.type,"image/webp");
 assert.ok(imageEnvelope(png()).thumbnail);
 assert.equal(imageEnvelope(Buffer.from("<svg/>")),null);
});
