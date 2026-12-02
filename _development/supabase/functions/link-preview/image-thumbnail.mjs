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
function fetchImage(url,ip,{signal}){
 return new Promise((resolve,reject)=>{
  const options=pinnedOptions(url,ip,signal);options.headers.Accept="image/png";
  const req=request(options,res=>{
   const type=String(res.headers["content-type"]||"").split(";")[0].trim().toLowerCase(),length=Number(res.headers["content-length"]||0);
   if(res.statusCode!==200||type!=="image/png"||length>MAX_INPUT||!["","identity"].includes(String(res.headers["content-encoding"]||"").toLowerCase())){res.destroy();resolve(null);return;}
   let size=0,done=false;const parts=[];
   const finish=(value,error)=>{if(done)return;done=true;res.destroy();error?reject(error):resolve(value);};
   res.on("data",part=>{size+=part.length;if(size>MAX_INPUT){finish(null);return;}parts.push(part);});
   res.on("end",()=>finish(Buffer.concat(parts)));
   res.on("error",error=>finish(null,error));
   res.on("aborted",()=>finish(null,Error("Interrupted image")));
   res.on("close",()=>finish(null));
  });
  req.on("error",reject);req.end();
 });
}
export async function resolveThumbnail({html,pageUrl,allowedPageHosts,allowedImageHosts,lookup=resolve4,transport=fetchImage,signal:externalSignal}){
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
  return signal.aborted?null:makePngThumbnail(bytes);
 })()]);}catch{return null;}finally{signal.removeEventListener("abort",abort);}
}
