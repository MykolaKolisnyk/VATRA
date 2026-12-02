import {inflateSync,deflateSync} from "node:zlib";
import {resolve4} from "node:dns/promises";
import {request} from "node:https";
import {extractImageCandidate,validateRequest,publicIPv4,pinnedOptions} from "./resolver.mjs";

const SIGNATURE=Buffer.from([137,80,78,71,13,10,26,10]);
const MAX_INPUT=1024*1024,MAX_PIXELS=2000000,MAX_OUTPUT=8192;
const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{
 for(let i=0;i<8;i++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;
 return n>>>0;
});
function crc32(data){
 let crc=0xffffffff;
 for(const byte of data)crc=CRC_TABLE[(crc^byte)&255]^(crc>>>8);
 return (crc^0xffffffff)>>>0;
}
function chunk(type,data){
 const payload=Buffer.concat([Buffer.from(type,"ascii"),data]),header=Buffer.alloc(4),crc=Buffer.alloc(4);
 header.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(payload));
 return Buffer.concat([header,payload,crc]);
}
function paeth(a,b,c){
 const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);
 return pa<=pb&&pa<=pc?a:pb<=pc?b:c;
}
export function makePngThumbnail(input){
 try{
  if(!(input instanceof Uint8Array)||input.byteLength>MAX_INPUT||input.byteLength<45)return null;
  const bytes=Buffer.from(input.buffer,input.byteOffset,input.byteLength);
  if(!bytes.subarray(0,8).equals(SIGNATURE))return null;
  let offset=8,width=0,height=0,bpp=0,started=false,ended=false,idatEnded=false;
  const compressed=[];
  while(offset<bytes.length){
   if(offset+12>bytes.length)return null;
   const size=bytes.readUInt32BE(offset),end=offset+12+size;
   if(end>bytes.length)return null;
   const type=bytes.toString("ascii",offset+4,offset+8),data=bytes.subarray(offset+8,end-4);
   if(!/^[A-Za-z]{4}$/.test(type)||crc32(bytes.subarray(offset+4,end-4))!==bytes.readUInt32BE(end-4))return null;
   if(!width&&type!=="IHDR")return null;
   if(type==="IHDR"){
    if(width||size!==13)return null;
    width=data.readUInt32BE(0);height=data.readUInt32BE(4);
    if(!width||!height||width>2048||height>2048||width*height>MAX_PIXELS||data[8]!==8||![2,6].includes(data[9])||data[10]||data[11]||data[12])return null;
    bpp=data[9]===2?3:4;
   }else if(type==="IDAT"){
    if(idatEnded)return null;started=true;compressed.push(data);
   }else if(type==="IEND"){
    if(!started||size||end!==bytes.length)return null;ended=true;break;
   }else{
    if(started)idatEnded=true;
    if(type==="acTL"||type==="fcTL"||type==="fdAT"||type==="tRNS"||type.charCodeAt(0)<97)return null;
   }
   offset=end;
  }
  if(!ended||!compressed.length)return null;
  const stride=width*bpp,expected=(stride+1)*height;
  const raw=inflateSync(Buffer.concat(compressed),{maxOutputLength:expected});
  if(raw.length!==expected)return null;
  const pixels=Buffer.alloc(stride*height);
  for(let y=0;y<height;y++){
   const filter=raw[y*(stride+1)];if(filter>4)return null;
   for(let x=0;x<stride;x++){
    const i=y*stride+x,left=x>=bpp?pixels[i-bpp]:0,above=y?pixels[i-stride]:0,diag=y&&x>=bpp?pixels[i-stride-bpp]:0;
    const correction=filter===1?left:filter===2?above:filter===3?((left+above)>>1):filter===4?paeth(left,above,diag):0;
    pixels[i]=(raw[y*(stride+1)+1+x]+correction)&255;
   }
  }
  // Re-encode only RGB pixels: strip source metadata and transparency.
  for(const maxWidth of [192,144,112,80]){
   const scale=Math.min(1,maxWidth/width,108/height),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
   const out=Buffer.alloc((w*3+1)*h);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(Math.min(height-1,Math.floor((y+.5)*height/h))*width+Math.min(width-1,Math.floor((x+.5)*width/w)))*bpp;
    const j=y*(w*3+1)+1+x*3,alpha=bpp===4?pixels[i+3]:255;
    for(let c=0;c<3;c++)out[j+c]=Math.round((pixels[i+c]*alpha+255*(255-alpha))/255);
   }
   const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
   const result=Buffer.concat([SIGNATURE,chunk("IHDR",header),chunk("IDAT",deflateSync(out,{level:6})),chunk("IEND",Buffer.alloc(0))]);
   if(result.length<=MAX_OUTPUT)return {bytes:result,width:w,height:h,contentType:"image/png"};
  }
  return null;
 }catch{return null;}
}
const MAX_SOURCE=128*1024;
const dimensionsOk=(w,h)=>Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=2048&&h<=2048&&w*h<=MAX_PIXELS;
export function inspectCompressedImage(input){
 if(!(input instanceof Uint8Array)||input.byteLength<12||input.byteLength>MAX_SOURCE)return null;
 const b=Buffer.from(input.buffer,input.byteOffset,input.byteLength);
 if(b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217){
  let pos=2;
  while(pos+4<=b.length){
   if(b[pos++]!==255)return null;
   while(b[pos]===255)pos++;
   const marker=b[pos++];if(marker===0xda||marker===0xd9||pos+2>b.length)return null;
   const size=b.readUInt16BE(pos);if(size<2||pos+size>b.length)return null;
   if(marker===0xc0||marker===0xc2){
    if(size<8||b[pos+2]!==8)return null;
    const height=b.readUInt16BE(pos+3),width=b.readUInt16BE(pos+5),components=b[pos+7];
    return dimensionsOk(width,height)&&[1,3].includes(components)&&size===8+3*components?{type:"image/jpeg",width,height}:null;
   }
   if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker))return null;
   pos+=size;
  }
 }else if(b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"&&b.readUInt32LE(4)+8===b.length){
  let pos=12,canvas=null,frame=null;
  while(pos+8<=b.length){
   const name=b.toString("ascii",pos,pos+4),size=b.readUInt32LE(pos+4),start=pos+8,end=start+size;
   if(end+(size&1)>b.length)return null;
   if(name==="ANIM"||name==="ANMF")return null;
   if(name==="VP8X"){
    if(canvas||frame||pos!==12||size!==10||(b[start]&0x02))return null;
    canvas=[1+b.readUIntLE(start+4,3),1+b.readUIntLE(start+7,3)];
   }else if(name==="VP8 "){
    if(frame||size<10||(b[start]&1)||b[start+3]!==157||b[start+4]!==1||b[start+5]!==42)return null;
    frame=[b.readUInt16LE(start+6)&0x3fff,b.readUInt16LE(start+8)&0x3fff];
   }else if(name==="VP8L"){
    if(frame||size<5||b[start]!==47)return null;
    const bits=b.readUInt32LE(start+1);if(bits>>>29)return null;
    frame=[1+(bits&0x3fff),1+((bits>>>14)&0x3fff)];
   }
   pos=end+(size&1);
  }
  if(pos===b.length&&frame&&(!canvas||canvas[0]===frame[0]&&canvas[1]===frame[1])&&dimensionsOk(...frame))return {type:"image/webp",width:frame[0],height:frame[1]};
 }
 return null;
}
export function imageEnvelope(input){
 const png=makePngThumbnail(input);
 if(png)return {thumbnail:png.bytes.toString("base64")};
 const info=inspectCompressedImage(input);
 return info?{sourceImage:{type:info.type,bytes:Buffer.from(input).toString("base64"),width:info.width,height:info.height}}:null;
}
function fetchImage(url,ip,{signal}){
 return new Promise((resolve,reject)=>{
  const options=pinnedOptions(url,ip,signal);options.headers.Accept="image/png,image/jpeg,image/webp";
  const req=request(options,res=>{
   const type=String(res.headers["content-type"]||"").split(";")[0].trim().toLowerCase(),length=Number(res.headers["content-length"]||0);
   if(res.statusCode!==200||!["image/png","image/jpeg","image/webp"].includes(type)||length>(type==="image/png"?MAX_INPUT:MAX_SOURCE)||!["","identity"].includes(String(res.headers["content-encoding"]||"").toLowerCase())){res.destroy();resolve(null);return;}
   let size=0,done=false;const parts=[];
   const finish=(value,error)=>{if(done)return;done=true;res.destroy();error?reject(error):resolve(value);};
   res.on("data",part=>{size+=part.length;if(size>(type==="image/png"?MAX_INPUT:MAX_SOURCE)){finish(null);return;}parts.push(part);});
   res.on("end",()=>finish(Buffer.concat(parts)));
   res.on("error",error=>finish(null,error));
   res.on("aborted",()=>finish(null,Error("Interrupted image")));
   res.on("close",()=>finish(null));
  });
  req.on("error",reject);req.end();
 });
}
export async function resolveThumbnail({html,pageUrl,allowedPageHosts,allowedImageHosts,lookup=resolve4,transport=fetchImage,signal:externalSignal,envelope=false}){
 const page=validateRequest(pageUrl);
 if(!page||!allowedPageHosts?.has(page.hostname))return null;
 const candidate=extractImageCandidate(html,pageUrl,allowedImageHosts);
 if(!candidate)return null;
 const url=validateRequest(candidate),timer=AbortSignal.timeout(3000),signal=externalSignal?AbortSignal.any([timer,externalSignal]):timer;
 let abort;
 const stopped=new Promise((_,reject)=>{abort=()=>reject(Error("Image cancelled"));signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();});
 try{return await Promise.race([stopped,(async()=>{
  if(signal.aborted)return null;
  const ips=await lookup(url.hostname);
  if(signal.aborted||!Array.isArray(ips)||!ips.length||ips.length>16||!ips.every(publicIPv4))return null;
  const bytes=await transport(url,ips[0],{signal});
  return signal.aborted?null:envelope?imageEnvelope(bytes):makePngThumbnail(bytes);
 })()]);}catch{return null;}finally{signal.removeEventListener("abort",abort);}
}
