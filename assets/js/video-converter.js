const base="https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/",limit=52428800;
async function engineBytes(response,maxBytes,signal,expires=Infinity){
 const length=response.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes)){void response.body?.cancel().catch(()=>{});throw Error("engine size");}
 if(!response.body)throw Error("engine unavailable");
 const reader=response.body.getReader();
 let bytes=null,size=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 signal?.addEventListener("abort",cancel,{once:true});
 if(signal?.aborted)cancel();
 try{
  while(true){
   if(signal?.aborted||Date.now()>=expires)throw Error("engine unavailable");
   const {done,value}=await reader.read();
   if(signal?.aborted||Date.now()>=expires)throw Error("engine unavailable");
   if(done)break;
   if(!value.byteLength)continue;
   const needed=size+value.byteLength;if(needed>maxBytes)throw Error("engine size");
   if(!bytes){bytes=value;size=needed;continue;}
   if(needed>bytes.byteLength){
    const next=new Uint8Array(Math.min(maxBytes,Math.max(needed,65536,bytes.byteLength*2)));
    next.set(bytes.subarray(0,size));bytes=next;
   }
   bytes.set(value,size);size=needed;
  }
  if(!size)throw Error("engine size");
  return size===bytes.byteLength?bytes:bytes.subarray(0,size);
 }catch(error){if(!signal?.aborted)cancel();throw error;}
 finally{signal?.removeEventListener("abort",cancel);reader.releaseLock();}
}
async function verified(name,hash,type,maxBytes,signal,expires=Infinity){
 if(signal?.aborted||Date.now()>=expires)throw Error("engine unavailable");
 const response=await fetch(base+name,{credentials:"omit",referrerPolicy:"no-referrer",cache:"force-cache",redirect:"error",signal});
 if(!response.ok||signal?.aborted||Date.now()>=expires){void response.body?.cancel().catch(()=>{});throw Error("engine unavailable");}
 const bytes=await engineBytes(response,maxBytes,signal,expires);
 if(signal?.aborted||Date.now()>=expires)throw Error("engine unavailable");
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
 if(digest!==hash)throw Error("engine integrity");
 if(signal?.aborted||Date.now()>=expires)throw Error("engine unavailable");
 return URL.createObjectURL(new Blob([bytes],{type}));
}
async function loadEngine(){
 const controller=new AbortController(),expires=Date.now()+60000;
 const load=(...args)=>verified(...args,controller.signal,expires).catch(error=>{controller.abort();throw error;});
 const timer=setTimeout(()=>controller.abort(),60000);
 try{
  const engine=await Promise.allSettled([
    load("ffmpeg-core.js","67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3","text/javascript",2097152),
    load("ffmpeg-core.wasm","9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7","application/wasm",41943040)
  ]);
  if(!controller.signal.aborted&&Date.now()<expires&&engine.every(item=>item.status==="fulfilled"))return engine.map(item=>item.value);
  for(const item of engine)if(item.status==="fulfilled")URL.revokeObjectURL(item.value);
  throw Error("engine unavailable");
 }finally{clearTimeout(timer);}
}
function readProbe(core,path){
 try{
  let probeError=false;
  core.setLogger(({type,message})=>{if(type==="stderr"&&String(message).trim())probeError=true;});
  core.setTimeout(5000);
  const result=core.ffprobe("-v","error","-protocol_whitelist","file,pipe","-i",path,"-show_streams","-show_format","-of","json","-o","probe.json");
  if(probeError||(result!==0&&result!==-1))return null;
  const size=core.FS.stat("probe.json").size;
  if(!Number.isSafeInteger(size)||size<1||size>1048576)return null;
  const probe=core.FS.readFile("probe.json");
  if(probe.byteLength!==size)return null;
  const info=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(probe));
  return info&&Array.isArray(info.streams)?info:null;
 }catch(_){return null;}
 finally{core.setLogger(()=>{});core.reset();try{core.FS.unlink("probe.json");}catch(_){}}
}
function boundedRate(value){
 if(typeof value!=="string"||!/^\d{1,16}\/\d{1,16}$/.test(value))return 0;
 const [n,d]=value.split("/").map(Number);
 return Number.isSafeInteger(n)&&Number.isSafeInteger(d)&&n>0&&d>0&&n/d<=60?n/d:0;
}
function compatibleVideoShape(v){
 if(!v||v.codec_name!=="h264"||!["Baseline","Constrained Baseline","Main","High"].includes(v.profile)||v.pix_fmt!=="yuv420p"||v.field_order!=="progressive"||v.sample_aspect_ratio!=="1:1")return false;
 if(!Number.isSafeInteger(v.width)||!Number.isSafeInteger(v.height)||v.width<2||v.height<2||v.width>1280||v.height>1280||v.width%2||v.height%2||!Number.isSafeInteger(v.level)||v.level<=0||v.level>41)return false;
 const avg=boundedRate(v.avg_frame_rate),nominal=boundedRate(v.r_frame_rate);
 return avg>0&&nominal>0&&Math.ceil(v.width/16)*Math.ceil(v.height/16)*Math.max(avg,nominal)<=245760;
}
function compatibleStreams(core,info=readProbe(core,"input.bin")){
 try{
  if(!info)return false;
  const streams=info.streams||[],v=streams.find(s=>s.codec_type==="video"&&!s.disposition?.attached_pic&&!s.disposition?.timed_thumbnails),a=streams.find(s=>s.codec_type==="audio");
  const duration=Number(info.format?.duration),bitrate=Number(v?.bit_rate);
  return compatibleVideoShape(v)&&
   Number.isFinite(duration)&&duration>0&&bitrate>0&&bitrate<=4000000&&
   !v.disposition?.attached_pic&&!v.side_data_list?.length&&!v.tags?.rotate&&
   (!a||(a.codec_name==="aac"&&a.profile==="LC"&&Number.isSafeInteger(a.channels)&&a.channels>0&&a.channels<=2&&Number(a.sample_rate)<=48000&&Number(a.sample_rate)>0));
 }catch(_){return false;}
}
function durationPreserved(before,after){
 const expected=Number(before?.duration),actual=Number(after?.duration);
 if(!Number.isFinite(expected)||expected<=0)return true;
 if(!Number.isFinite(actual)||actual<=0)return false;
 const [n,d]=String(before.avg_frame_rate||"").split("/").map(Number),rate=n/d;
 const tolerance=Number.isFinite(rate)&&rate>0?Math.max(0.5,Math.min(2,2/rate)):0.5;
 return Math.abs(actual-expected)<=tolerance;
}
function validOutput(core,input=null){
 try{
  const info=readProbe(core,"output.mp4");if(!info)return false;
  const streams=info.streams,video=streams.filter(s=>s.codec_type==="video"),audio=streams.filter(s=>s.codec_type==="audio");
  const v=video[0],a=audio[0],duration=Number(info.format?.duration),frames=Number(v?.nb_frames);
  const sourceVideo=input?.streams.find(s=>s.codec_type==="video"&&!s.disposition?.attached_pic&&!s.disposition?.timed_thumbnails),sourceAudio=input?.streams.find(s=>s.codec_type==="audio");
  if(input&&(!sourceVideo||(!sourceAudio&&a)))return false;
  if(sourceVideo&&!durationPreserved(sourceVideo,v)||sourceAudio&&(!a||!durationPreserved(sourceAudio,a)))return false;
  if(sourceVideo&&input.streams.length===1&&!(Number(sourceVideo.duration)>0)&&!durationPreserved({...sourceVideo,duration:input.format?.duration},info.format))return false;
  return video.length===1&&audio.length<=1&&streams.length===video.length+audio.length&&
   String(info.format?.format_name||"").split(",").includes("mp4")&&Number.isFinite(duration)&&duration>0&&
   compatibleVideoShape(v)&&!v.disposition?.attached_pic&&!v.disposition?.timed_thumbnails&&!v.tags?.rotate&&!v.side_data_list?.some(item=>item.side_data_type==="Display Matrix"||Number(item.rotation||0)!==0)&&
   Number.isSafeInteger(frames)&&frames>0&&
   (!a||(a.codec_name==="aac"&&a.profile==="LC"&&Number.isSafeInteger(a.channels)&&a.channels>0&&a.channels<=2&&Number(a.sample_rate)>0&&Number(a.sample_rate)<=48000));
 }catch(_){return false;}
}
function outputArgs(maxBytes=limit){return ["-fs",String(maxBytes+1048576),"-movflags","+faststart","output.mp4"];}
function outputSize(core){
 const size=core.FS.stat("output.mp4").size;
 if(!Number.isSafeInteger(size)||size<1||size>limit)throw Error("output limit");return size;
}
function boundedOutput(core){
 const size=outputSize(core);
 const output=core.FS.readFile("output.mp4");
 if(output.length!==size)throw Error("output limit");
 return output;
}
function transferableOutput(output){
 if(output.buffer instanceof ArrayBuffer&&output.byteOffset===0&&output.byteLength===output.buffer.byteLength)return output.buffer;
 return output.slice().buffer;
}
self.onmessage=async({data:file})=>{
 let js,wasm;
 try{
  if(!(file instanceof Blob)||!file.size||file.size>limit)throw Error("input limit");
  [js,wasm]=await loadEngine();
  const {default:createCore}=await import(js);
  const core=await createCore({mainScriptUrlOrBlob:js+"#"+btoa(JSON.stringify({wasmURL:wasm,workerURL:""}))});
  core.FS.writeFile("input.bin",new Uint8Array(await file.arrayBuffer()));
  let mode="transcode";
  const common=["-nostdin","-protocol_whitelist","file,pipe","-i","input.bin","-map","0:V:0","-map","0:a:0?","-sn","-dn","-map_metadata","-1","-map_metadata:s","-1","-map_chapters","-1"];
  const input=readProbe(core,"input.bin");
  if(compatibleStreams(core,input)){
   try{
    core.setTimeout(15000);
    core.exec(...common,"-c","copy",...outputArgs());
    if(core.ret===0){const bytes=core.FS.stat("output.mp4").size;if(bytes>0&&bytes<=limit&&validOutput(core,input))mode="remux";}
   }catch(_){}
   if(mode!=="remux"){core.reset();try{core.FS.unlink("output.mp4");}catch(_){}}
  }
  if(mode==="transcode"){
   core.setTimeout(140000);
   core.exec(...common,"-vf","yadif=mode=send_frame:parity=auto:deint=interlaced,scale=w='max(2,trunc(min(min(iw,1280),min(ih,1280)*dar)/2)*2)':h='max(2,trunc(min(min(ih,1280),min(iw,1280)/dar)/2)*2)',setsar=1","-c:v","libx264","-pix_fmt","yuv420p","-preset","ultrafast","-fpsmax","30","-level:v","4.1","-crf","25","-maxrate","4M","-bufsize","8M","-c:a","aac","-ac","2","-ar","48000","-b:a","128k",...outputArgs());
   if(core.ret!==0)throw Error("conversion failed");
   outputSize(core);if(!validOutput(core,input))throw Error("invalid converted video");
  }
  try{core.FS.unlink("input.bin");}catch(_){}
  const bytes=transferableOutput(boundedOutput(core));
  self.postMessage({bytes,mode},[bytes]);
 }catch(_){self.postMessage({error:true});}
 finally{if(js)URL.revokeObjectURL(js);if(wasm)URL.revokeObjectURL(wasm);}
};
