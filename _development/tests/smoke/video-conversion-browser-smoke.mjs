import assert from "node:assert/strict";
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:http";
import {createHash,webcrypto} from "node:crypto";
import {execFileSync} from "node:child_process";
import {chromium} from "playwright";
import {runInNewContext} from "node:vm";
const source=await readFile("assets/js/video-converter.js","utf8");
const rotationArgs=execFileSync("ffmpeg",["-hide_banner","-h","full"],{encoding:"utf8",maxBuffer:4*1024*1024}).includes("-display_rotation");
const rotateFixture=(input,output)=>execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y",...(rotationArgs?["-display_rotation:v:0","90"]:[]),"-i",input,"-c","copy",...(!rotationArgs?["-metadata:s:v:0","rotate=90"]:[]),output],{timeout:30000});
{
 const start=source.indexOf("function outputArgs("),end=source.indexOf("self.onmessage=",start);
 assert.ok(start>=0&&end>start);
 const context={limit:52428800,ArrayBuffer};
 runInNewContext(source.slice(start,end)+"\nglobalThis.readOutput=boundedOutput;globalThis.transferOutput=transferableOutput;globalThis.outputArgs=outputArgs;",context);
 let reads=0;
 const fixture=(size,bytes)=>({FS:{stat(path){assert.equal(path,"output.mp4");return {size};},readFile(path){assert.equal(path,"output.mp4");reads++;return bytes;}}});
 for(const size of [0,-1,52428801,NaN,Infinity,1.5])assert.throws(()=>context.readOutput(fixture(size,new Uint8Array(0))),/output limit/);
 assert.equal(reads,0,"Invalid output sizes must not allocate a second copy in JS");
 const bytes=new Uint8Array([1,2,3]);
 assert.equal(context.readOutput(fixture(3,bytes)),bytes);
 assert.throws(()=>context.readOutput(fixture(4,bytes)),/output limit/);
 assert.equal(reads,2);
 assert.equal(context.transferOutput(bytes),bytes.buffer,"Whole owned buffer must not be copied");
 const surrounding=new Uint8Array([99,1,2,88]),view=surrounding.subarray(1,3);
 const isolated=context.transferOutput(view);
 assert.notEqual(isolated,surrounding.buffer);
 assert.deepEqual(new Uint8Array(isolated),new Uint8Array([1,2]),"Never transfer bytes outside the view");
 const shared=new Uint8Array(new SharedArrayBuffer(2));shared.set([7,8]);
 assert.deepEqual(new Uint8Array(context.transferOutput(shared)),new Uint8Array([7,8]));
 assert.deepEqual(Array.from(context.outputArgs()),["-fs","53477376","-movflags","+faststart","output.mp4"]);
 assert.ok(source.includes('core.exec(...common,"-c","copy",...outputArgs())'));
 assert.ok(source.includes('"-b:a","128k",...outputArgs())'));
 const nativeTemp=await mkdtemp(join(tmpdir(),"vatra-video-budget-"));
 try{
  const path=join(nativeTemp,"capped.mp4"),budget=65536;
  const args=Array.from(context.outputArgs(budget));args[args.length-1]=path;
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=640x360:rate=30","-t","12","-c:v","libx264","-preset","ultrafast","-crf","18","-threads","1","-an",...args],{timeout:30000});
  const info=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","format=duration,size","-of","json",path],{encoding:"utf8"})).format;
  assert.ok(Number(info.duration)<11,"Fixture must exercise the encoder size guard");
  assert.ok(Number(info.size)>budget,"Guard leaves rejection headroom instead of accepting a truncated success");
  context.limit=budget;const before=reads;
  assert.throws(()=>context.readOutput(fixture(Number(info.size),new Uint8Array(0))),/output limit/);
  assert.equal(reads,before,"Capped oversized file must not be copied to JS");
 }finally{await rm(nativeTemp,{recursive:true,force:true});}
 console.log("VATRA video: soft encoder output guard, strict receipt cap, native truncation rejection and exact transferable buffer verified.");
}

{
 const start=source.indexOf("async function engineBytes("),end=source.indexOf("function readProbe(",start);
 assert.ok(start>=0&&end>start);
 let response,fetchOptions,now=1000;
 const context={Date:{now:()=>now},base:"https://engine.invalid/",crypto:webcrypto,Uint8Array,Blob,URL,fetch:async(url,opts)=>{fetchOptions=opts;return response;}};
 runInNewContext(source.slice(start,end)+"\nglobalThis.engineBytes=engineBytes;globalThis.verified=verified;",context);
 const bytes=new Uint8Array([1,2,3]),hash=createHash("sha256").update(bytes).digest("hex");
 const single=new Uint8Array([4,5,6]);
 const singleStream=new ReadableStream({start(c){c.enqueue(single);c.close();}});
 assert.equal(await context.engineBytes(new Response(singleStream),3),single,"One engine chunk needs no assembly copy");
 const emptyFragments=new ReadableStream({start(c){c.enqueue(new Uint8Array(0));c.enqueue(single);c.enqueue(new Uint8Array(0));c.close();}});
 assert.equal(await context.engineBytes(new Response(emptyFragments),3),single,"Empty stream fragments must not force a copy");
 const fragmented=Uint8Array.from({length:13001},(_,i)=>i%251);
 const chunks=new ReadableStream({start(c){for(let i=0;i<fragmented.length;i+=17)c.enqueue(fragmented.subarray(i,i+17));c.close();}});
 const assembled=await context.engineBytes(new Response(chunks),14000);
 assert.deepEqual(assembled,fragmented);assert.ok(assembled.buffer.byteLength<=14000);
 response=new Response(new ReadableStream({start(c){for(let i=0;i<fragmented.length;i+=19)c.enqueue(fragmented.subarray(i,i+19));c.close();}}));
 const fragmentURL=await context.verified("core.js",createHash("sha256").update(fragmented).digest("hex"),"text/javascript",14000);
 assert.deepEqual(new Uint8Array(await (await fetch(fragmentURL)).arrayBuffer()),fragmented);URL.revokeObjectURL(fragmentURL);

 response=new Response(bytes);
 const abortedDuringRead=new AbortController();let digests=0;
 context.crypto={subtle:{digest(...args){digests++;return webcrypto.subtle.digest(...args);}}};
 let engineReads=0,cancels=0,releases=0;
 response={ok:true,headers:new Headers(),body:{getReader(){return {async read(){if(++engineReads===1)return {done:false,value:bytes};abortedDuringRead.abort();return {done:false,value:bytes};},async cancel(){cancels++;},releaseLock(){releases++;}};}}};
 await assert.rejects(context.verified("core.js",hash,"text/javascript",3,abortedDuringRead.signal),/engine unavailable/);
 assert.equal(digests,0,"An engine whose peer has cancelled must not start hashing");
 assert.equal(engineReads,2);assert.equal(cancels,1);assert.equal(releases,1,"Abort during a chunk must stop reading and release the reader");
 context.crypto=webcrypto;
 response=new Response(bytes);
 const controller=new AbortController();
 const url=await context.verified("core.js",hash,"text/javascript",3,controller.signal);
 assert.equal(fetchOptions.redirect,"error");assert.equal(fetchOptions.credentials,"omit");assert.equal(fetchOptions.signal,controller.signal);
 assert.deepEqual(new Uint8Array(await (await fetch(url)).arrayBuffer()),bytes);URL.revokeObjectURL(url);
 response=new Response(bytes);await assert.rejects(context.verified("core.js","0".repeat(64),"text/javascript",3),/engine integrity/);
 for(const status of [503,200]){
  let dropped=false;
  response=new Response(new ReadableStream({cancel(){dropped=true;}}),{status});
  const request=new AbortController(),fetcher=context.fetch;if(status===200)context.fetch=async(...args)=>{const result=await fetcher(...args);request.abort();return result;};
  try{await assert.rejects(context.verified("core.js",hash,"text/javascript",3,request.signal),/engine unavailable/);}finally{context.fetch=fetcher;}
  assert.equal(dropped,true,"Unusable engine responses must release their body");
 }
 for(const headers of [{"content-length":"999"},{"content-length":"invalid"}])await assert.rejects(context.engineBytes(new Response(bytes,{headers}),3),/engine size/);
 let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array([1,2]));c.enqueue(new Uint8Array([3,4]));},cancel(){cancelled=true;}});
 await assert.rejects(context.engineBytes(new Response(stream,{headers:{"content-length":"2"}}),3),/engine size/);
 assert.equal(cancelled,true,"Actual bytes must be bounded even with a misleading length");
 await assert.rejects(context.engineBytes(new Response(new Uint8Array(0)),3),/engine size/);
 await assert.rejects(context.engineBytes(new Response(null),3),/engine unavailable/);
 response=new Response(bytes);const oldFetch=fetchOptions;
 await assert.rejects(context.verified("core.js",hash,"text/javascript",3,undefined,now),/engine unavailable/);assert.equal(fetchOptions,oldFetch,"Expired engine must not start a fetch");
 const expires=now+100;
 context.crypto={subtle:{digest:async(...args)=>{now=expires;return webcrypto.subtle.digest(...args);}}};
 await assert.rejects(context.verified("core.js",hash,"text/javascript",3,undefined,expires),/engine unavailable/);
 const paused=new AbortController();let cancelledPaused=false;
 const pausedStream=new ReadableStream({cancel(){cancelledPaused=true;}});
 const pausedRead=context.engineBytes(new Response(pausedStream),3,paused.signal);await Promise.resolve();paused.abort();
 await assert.rejects(pausedRead,/engine unavailable/);assert.equal(cancelledPaused,true);assert.equal(pausedStream.locked,false);
 context.crypto=webcrypto;
 console.log("VATRA video: bounded engine download, integrity and redirect denial passed.");
}

{
 const start=source.indexOf("function readProbe("),end=source.indexOf("function boundedOutput(",start);
 assert.ok(start>=0&&end>start);
 const context={TextDecoder};
 runInNewContext(source.slice(start,end)+"\nglobalThis.compatible=compatibleStreams;globalThis.validOutput=validOutput;",context);
 const metadata=new TextEncoder().encode(JSON.stringify({streams:[{codec_type:"video",codec_name:"h264",profile:"Main",pix_fmt:"yuv420p",field_order:"progressive",width:96,height:64,level:31,sample_aspect_ratio:"1:1",avg_frame_rate:"12/1",r_frame_rate:"12/1",bit_rate:"100000"}],format:{duration:"1"}}));
 let reads=0,resets=0,unlinks=0;
 const mock=(size,bytes)=>({setLogger(){},setTimeout(){},ffprobe(){return 0;},reset(){resets++;},FS:{stat(){return {size};},readFile(){reads++;return bytes;},unlink(){unlinks++;}}});
 for(const size of [0,-1,1048577,NaN,Infinity,1.5])assert.equal(context.compatible(mock(size,metadata)),false);
 assert.equal(reads,0,"Invalid probe sizes must not copy or parse metadata");
 assert.equal(context.compatible(mock(metadata.length+1,metadata)),false);
 assert.equal(context.compatible(mock(2,new Uint8Array([255,255]))),false);
 assert.equal(context.compatible(mock(metadata.length,metadata)),true);
 assert.equal(reads,3);assert.equal(resets,9);assert.equal(unlinks,9);
 console.log("VATRA video: bounded probe metadata, malformed UTF-8 and fallback cleanup verified.");
 const valid=JSON.parse(new TextDecoder().decode(metadata));
 const checkRates=(avg,nominal)=>{
  const bytes=new TextEncoder().encode(JSON.stringify({...valid,streams:[{...valid.streams[0],avg_frame_rate:avg,r_frame_rate:nominal}]}));
  return context.compatible(mock(bytes.length,bytes));
 };
 for(const [avg,nominal] of [["12/1","90/1"],["90/1","12/1"],["12/1",undefined],["12/1","0/0"],["12/1","-12/-1"],["12/1","12/1/1"],["12/1","1e1/1"],["12/1","9007199254740992/9007199254740992"]])assert.equal(checkRates(avg,nominal),false,"Uncertain or excessive frame rate must transcode");
 for(const rate of ["12/1","30000/1001","60000/1001","60/1"])assert.equal(checkRates(rate,rate),true);
 console.log("VATRA video: both average and nominal frame rates must be valid and within the remux ceiling.");
 const checkStreams=streams=>{const bytes=new TextEncoder().encode(JSON.stringify({...valid,streams}));return context.compatible(mock(bytes.length,bytes));};
 const video=valid.streams[0],cover={codec_type:"video",codec_name:"mjpeg",disposition:{attached_pic:1}},thumbnail={codec_type:"video",codec_name:"mjpeg",disposition:{timed_thumbnails:1}};
 assert.equal(checkStreams([cover,thumbnail,video]),true,"Probe must evaluate the mapped real video, not cover art");
 assert.equal(checkStreams([cover,thumbnail]),false,"Cover-only files must not qualify");
 assert.equal(checkStreams([cover,{...video,codec_name:"hevc"},video]),false,"Do not pick a later compatible video in place of the first mapped stream");
 assert.equal(checkStreams([{...video,width:1280,height:1280,avg_frame_rate:"60/1",r_frame_rate:"60/1",level:41}]),false,"Reject macroblock rate exceeding H.264 level 4.1");
 assert.equal(checkStreams([{...video,width:1280,height:720,avg_frame_rate:"60/1",r_frame_rate:"60/1",level:41}]),true);
 assert.equal(checkStreams([{...video,width:1280,height:1280,avg_frame_rate:"30/1",r_frame_rate:"30/1",level:41}]),true);
 console.log("VATRA video: mapped primary video and level 4.1 macroblock throughput guards passed.");
 const outputVideo={...video,nb_frames:"12"},outputInfo={streams:[outputVideo],format:{duration:"1",format_name:"mov,mp4,m4a,3gp,3g2,mj2"}};
 const outputCheck=(info,input)=>{const bytes=new TextEncoder().encode(JSON.stringify(info));return context.validOutput(mock(bytes.length,bytes),input);};
 assert.equal(outputCheck(outputInfo),true);
 for(const patch of [{profile:"High 10"},{level:42},{level:"31"},{width:"96"},{avg_frame_rate:"61/1"},{r_frame_rate:"0/0"},{width:1280,height:1280,avg_frame_rate:"60/1",r_frame_rate:"60/1",level:41}])assert.equal(outputCheck({...outputInfo,streams:[{...outputVideo,...patch}]}),false,"Converted receipt must satisfy the same H.264 compatibility envelope");
 assert.equal(outputCheck({...outputInfo,streams:[{...outputVideo,width:1280,height:720,avg_frame_rate:"60/1",r_frame_rate:"60/1",level:41}]}),true);
 const audio={codec_type:"audio",codec_name:"aac",profile:"LC",channels:2,sample_rate:"48000"};
 assert.equal(outputCheck({...outputInfo,streams:[outputVideo,audio]}),true);
 for(const streams of [[],[audio],[{...outputVideo,nb_frames:"0"}],[{...outputVideo,nb_frames:undefined}],[{...outputVideo,field_order:"tt"}],[outputVideo,cover],[outputVideo,{...audio,channels:6}],[outputVideo,{...audio,channels:1.5}],[outputVideo,{...audio,channels:"2"}],[outputVideo,{codec_type:"subtitle"}]])assert.equal(outputCheck({...outputInfo,streams}),false);
 for(const format of [{duration:"0",format_name:"mp4"},{duration:"1",format_name:"matroska,webm"}])assert.equal(outputCheck({...outputInfo,format}),false);
 const inputInfo={streams:[{...video,duration:"10"},{...audio,duration:"12"}]};
 const preserved={...outputInfo,streams:[{...outputVideo,duration:"9.8"},{...audio,duration:"11.8"}],format:{...outputInfo.format,duration:"12"}};
 assert.equal(outputCheck(preserved,inputInfo),true);
 assert.equal(outputCheck({...preserved,streams:[{...preserved.streams[0],duration:"1"},preserved.streams[1]]},inputInfo),false,"Long audio must not hide truncated video");
 assert.equal(outputCheck({...preserved,streams:[preserved.streams[0]]},inputInfo),false,"Mapped audio may not silently vanish");
 assert.equal(outputCheck({...preserved,streams:[preserved.streams[0],{...preserved.streams[1],duration:"2"}]},inputInfo),false,"Mapped audio may not silently truncate");
 assert.equal(outputCheck({...preserved,streams:[{...preserved.streams[0],duration:"20"},preserved.streams[1]]},inputInfo),false,"Mapped video must not unexpectedly extend");
 assert.equal(outputCheck({...preserved,streams:[preserved.streams[0],{...preserved.streams[1],duration:"24"}]},inputInfo),false,"Mapped audio must not unexpectedly extend");
 assert.equal(outputCheck(outputInfo,{streams:[video]}),true,"Missing input stream duration cannot prove truncation");
 assert.equal(outputCheck(outputInfo,{streams:[video],format:{duration:"10"}}),false,"Single-stream container duration prevents silent truncation");
 assert.equal(outputCheck(outputInfo,{streams:[video],format:{duration:"1.2"}}),true,"Single-stream container duration permits normal rounding");
 assert.equal(outputCheck(outputInfo,{streams:[video],format:{duration:"0.1"}}),false,"Single-stream container duration prevents extension");
 assert.equal(outputCheck(outputInfo,{streams:[video,{codec_type:"subtitle"}],format:{duration:"10"}}),true,"Unmapped streams may explain a longer container duration");
 assert.equal(outputCheck({...outputInfo,streams:[outputVideo,audio]},{streams:[video]}),false,"Silent input cannot gain audio");
 assert.equal(outputCheck(outputInfo,{streams:[cover]}),false,"Cover-only source cannot validate output");
 for(const rotation of [{tags:{rotate:"90"}},{side_data_list:[{side_data_type:"Display Matrix",rotation:90}]}])assert.equal(outputCheck({...outputInfo,streams:[{...outputVideo,...rotation}]}),false,"Output orientation must be baked into frames");
 console.log("VATRA video: converted output must contain playable H.264 frames, permitted audio and MP4 metadata before transfer.");

 const coverTemp=await mkdtemp(join(tmpdir(),"vatra-video-cover-"));
 try{
  const path=join(coverTemp,"source.mp4"),out=join(coverTemp,"mapped.mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=96x64:rate=12","-f","lavfi","-i","color=red:size=64x64:rate=1","-map","0:v","-map","1:v","-c:v:0","libx264","-pix_fmt:v:0","yuv420p","-profile:v:0","main","-level:v:0","3.1","-c:v:1","mjpeg","-frames:v:1","1","-disposition:v:1","attached_pic","-t","1","-threads","1",path],{timeout:30000});
  const probe=path=>JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-show_format","-of","json",path],{encoding:"utf8"}));
  const input=probe(path);assert.equal(input.streams.length,2);assert.equal(input.streams[1].disposition.attached_pic,1);
  assert.equal(checkStreams([input.streams[1],input.streams[0]]),true);
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",path,"-map","0:V:0","-c","copy",out],{timeout:30000});
  const mapped=probe(out);assert.equal(outputCheck(mapped),true);assert.equal(mapped.streams.length,1);assert.equal(mapped.streams[0].codec_name,"h264");assert.equal(mapped.streams[0].disposition.attached_pic,0);
  const rotated=join(coverTemp,"rotated.mp4"),upright=join(coverTemp,"upright.mp4");
  rotateFixture(out,rotated);
  const beforeRotation=probe(rotated);assert.ok(beforeRotation.streams[0].side_data_list.some(item=>Math.abs(item.rotation)===90));
  assert.equal(checkStreams(beforeRotation.streams),false);assert.equal(outputCheck(beforeRotation),false);
  const rotationFilter=source.match(/"-vf","([^"]+)"/)?.[1];assert.ok(rotationFilter);
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",rotated,"-vf",rotationFilter,"-c:v","libx264","-pix_fmt","yuv420p","-threads","1",upright],{timeout:30000});
  const normalized=probe(upright);assert.equal(normalized.streams[0].width,64);assert.equal(normalized.streams[0].height,96);assert.equal(outputCheck(normalized,beforeRotation),true);
  const highRate=join(coverTemp,"high-rate.mp4"),bounded=join(coverTemp,"bounded-rate.mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=96x64:rate=120","-t","1","-c:v","libx264","-pix_fmt","yuv420p","-threads","1",highRate],{timeout:30000});
  const fast=probe(highRate);assert.equal(outputCheck(fast),false,"Actual 120 fps output must fail the compatibility envelope");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",highRate,"-c:v","libx264","-pix_fmt","yuv420p","-fpsmax","30","-level:v","4.1","-threads","1",bounded],{timeout:30000});
  assert.equal(outputCheck(probe(bounded),fast),true,"Actual rate-bounded output satisfies the receipt");
  const empty=join(coverTemp,"empty.mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",path,"-map","0:V:0","-frames:v","0","-c:v","libx264",empty],{timeout:30000});
  assert.equal(outputCheck(probe(empty)),false,"A genuine zero-frame MP4 must not be accepted");
  const withAudio=join(coverTemp,"audio.mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",out,"-f","lavfi","-i","sine=frequency=440:sample_rate=48000","-map","0:v","-map","1:a","-c:v","copy","-c:a","aac","-ac","2","-shortest","-threads","1",withAudio],{timeout:30000});
  assert.equal(outputCheck(probe(withAudio)),true,"Native H.264/AAC output satisfies the receipt guard");
  const short=join(coverTemp,"short.mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",out,"-map","0:v","-c:v","copy","-t","0.2",short],{timeout:30000});
  const shortened=probe(short);
  assert.equal(outputCheck(shortened),true,"Truncated MP4 can still have valid output metadata");
  assert.equal(outputCheck(shortened,mapped),false,"Real shortened MP4 must fail the source duration guard");
  assert.equal(outputCheck(mapped,shortened),false,"Real extended MP4 must fail the source duration guard");

 }finally{await rm(coverTemp,{recursive:true,force:true});}
 console.log("VATRA native video: a real attached-cover fixture maps only playable video.");


 for(const field_order of ["tt","bb","tb","bt","unknown",undefined]){
  const bytes=new TextEncoder().encode(JSON.stringify({...valid,streams:[{...valid.streams[0],field_order}]}));
  assert.equal(context.compatible(mock(bytes.length,bytes)),false,"Interlaced or unknown field order must not remux");
 }
 const temp=await mkdtemp(join(tmpdir(),"vatra-video-interlace-"));
 try{
  const input=join(temp,"interlaced.mp4"),out=join(temp,"progressive.mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=96x64:rate=24","-t","2","-vf","tinterlace=mode=interleave_top","-c:v","libx264","-flags","+ilme+ildct","-x264-params","tff=1","-pix_fmt","yuv420p","-threads","1","-an",input],{timeout:30000});
  const probe=path=>JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-show_format","-of","json",path],{encoding:"utf8"}));
  const before=probe(input);assert.notEqual(before.streams[0].field_order,"progressive");
  const bytes=new TextEncoder().encode(JSON.stringify(before));
  assert.equal(context.compatible(mock(bytes.length,bytes)),false);
  const filter=source.match(/"-vf","([^"]+)"/)?.[1];
  assert.ok(filter?.startsWith("yadif="),"Exercise production deinterlacing filter");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",input,"-vf",filter,"-c:v","libx264","-pix_fmt","yuv420p","-threads","1","-an",out],{timeout:30000});
  const after=probe(out);assert.equal(outputCheck(after),true);assert.equal(after.streams[0].field_order,"progressive");
  assert.equal(after.streams[0].width,96);assert.equal(after.streams[0].height,64);
  assert.ok(Math.abs(Number(after.format.duration)-Number(before.format.duration))<0.15);
 }finally{await rm(temp,{recursive:true,force:true});}
 console.log("VATRA video: interlaced inputs bypass remux; native conversion produces progressive frames with preserved dimensions and duration.");
}

{
 const start=source.indexOf("async function loadEngine("),end=source.indexOf("function readProbe(",start);
 assert.ok(start>=0&&end>start);
 const calls=[],revoked=[],timers=new Map();let mode="success",timerId=0;
 const context={AbortController,setTimeout(fn,ms){assert.equal(ms,60000);timers.set(++timerId,fn);return timerId;},clearTimeout(id){timers.delete(id);},URL:{revokeObjectURL:url=>revoked.push(url)},verified:(name,_hash,_type,_size,signal)=>{
  calls.push({name,signal});
  if(mode==="success")return Promise.resolve("blob:"+name);
  if(mode==="wasm-fails"&&name.endsWith(".js"))return Promise.resolve("blob:"+name);
  if(mode==="wasm-fails")return Promise.reject(Error("bad digest"));
  if(mode==="timeout"&&name.endsWith(".js"))return Promise.resolve("blob:"+name);
  if(mode!=="timeout"&&name.endsWith(".js"))return Promise.reject(Error("bad download"));
  return new Promise((_,reject)=>{if(signal.aborted)reject(Error("aborted"));else signal.addEventListener("abort",()=>reject(Error("aborted")),{once:true});});
 }};
 runInNewContext(source.slice(start,end)+"\nglobalThis.load=loadEngine;",context);
 assert.deepEqual(Array.from(await context.load()),["blob:ffmpeg-core.js","blob:ffmpeg-core.wasm"]);
 assert.equal(calls[0].signal,calls[1].signal);assert.equal(calls[0].signal.aborted,false);assert.deepEqual(revoked,[]);
 mode="wasm-fails";calls.length=0;await assert.rejects(context.load(),/engine unavailable/);
 assert.deepEqual(revoked,["blob:ffmpeg-core.js"]);assert.equal(calls[0].signal.aborted,true);
 mode="js-fails";calls.length=0;await assert.rejects(context.load(),/engine unavailable/);
 assert.equal(calls.length,2);assert.equal(calls[1].signal.aborted,true,"Failed JS must cancel pending WASM download");
 assert.equal(timers.size,0);
 mode="timeout";calls.length=0;revoked.length=0;const pending=context.load();
 assert.equal(timers.size,1);[...timers.values()][0]();
 await assert.rejects(pending,/engine unavailable/);assert.equal(calls[1].signal.aborted,true);assert.deepEqual(revoked,["blob:ffmpeg-core.js"]);assert.equal(timers.size,0);
 mode="success";assert.equal((await context.load()).length,2);assert.equal(timers.size,0);
 console.log("VATRA video: peer failure, bounded download deadline, partial URL cleanup and retry passed.");
}

const files=new Map();
for(const [name,type] of [["ffmpeg-core.js","text/javascript"],["ffmpeg-core.wasm","application/wasm"]]){
 const bytes=await readFile("node_modules/@ffmpeg/core/dist/esm/"+name);
 assert.ok(bytes.length<=(name.endsWith(".wasm")?41943040:2097152),"Pinned engine exceeds download budget: "+name);
 const hash=createHash("sha256").update(bytes).digest("hex");
 assert.ok(source.includes(hash),"Pinned engine digest differs from installed npm package: "+name+" "+hash);
 files.set("/engine/"+name,{bytes,type});
}
const originalBase="https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/";
assert.ok(source.includes(originalBase));
files.set("/worker.js",{bytes:source.replace(originalBase,"/engine/"),type:"text/javascript"});
files.set("/",{bytes:"<!doctype html><title>VATRA isolated video fixture</title>",type:"text/html"});
let engineRequests=0;
const server=createServer((req,res)=>{
 const file=files.get(req.url);
 if(!file){res.writeHead(404);res.end();return;}
 if(req.url.startsWith("/engine/"))engineRequests++;
 res.writeHead(200,{"Content-Type":file.type,"Cache-Control":"public,max-age=3600"});
 res.end(file.bytes);
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const temp=await mkdtemp(join(tmpdir(),"vatra-video-"));
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();
 await page.goto("http://127.0.0.1:"+server.address().port+"/");
 assert.equal(engineRequests,0,"Conversion engine must not be fetched on page load");
 const cases=[["mov","mpeg4","aac","transcode"],["avi","mpeg4","mp3","transcode"],["mkv","libvpx","libopus","transcode"],["webm","libvpx-vp9","libopus","transcode"],["mp4","libx264","aac","remux"],["mp4","libx264","aac","transcode",true],["mov","mpeg4",null,"transcode",false,true],["mov","mpeg4",null,"transcode",false,false,"4/3"],["mov","mpeg4",null,"transcode",false,true,"3/4"],["mp4","libx264",null,"transcode",false,false,null,true],["mp4","libx264",null,"transcode",false,false,null,false,true],["mp4","libx264",null,"transcode",false,false,null,false,false,true]];
 for(const [ext,v,a,mode,highRate=false,portrait=false,sar=null,variableRate=false,interlaced=false,rotated=false] of cases){
  const variant=ext+(rotated?"-rotated":interlaced?"-interlaced":variableRate?"-variable-rate":sar?(portrait?"-anamorphic-portrait":"-anamorphic-landscape"):highRate?"-high-rate":portrait?"-silent-portrait":"");
  const input=join(temp,"input-"+variant+"."+ext),out=join(temp,"output-"+variant+".mp4");
  execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size="+(portrait?"64x96":"96x64")+":rate="+(interlaced?24:highRate||variableRate?90:12),...(a?["-f","lavfi","-i",highRate?"anullsrc=channel_layout=5.1:sample_rate=48000":"sine=frequency=440:sample_rate=44100"]:[]),"-t",variableRate?"2":"1","-c:v",v,...(a?["-c:a",a]:["-an"]),"-threads","1",...(sar?["-vf","setsar="+sar]:[]),...(mode==="remux"?["-vf","setsar=1","-pix_fmt","yuv420p","-profile:v","main","-level:v","3.1","-metadata","title=private title"]:[]),...(interlaced?["-vf","tinterlace=mode=interleave_top","-flags","+ilme+ildct","-x264-params","tff=1","-pix_fmt","yuv420p"]:[]),...(variableRate?["-vf","select='lt(n,6)+not(mod(n,9))'","-fps_mode","vfr","-pix_fmt","yuv420p","-profile:v","main","-level:v","3.1"]:[]),input],{timeout:30000});
  if(rotated){
   const rotatedPath=join(temp,"rotation-tag.mp4");
   rotateFixture(input,rotatedPath);
   await writeFile(input,await readFile(rotatedPath));
   const fixture=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_streams","-of","json",input],{encoding:"utf8"})).streams[0];
   assert.ok(fixture.side_data_list.some(item=>Math.abs(item.rotation)===90));
  }
  const rate=value=>{const [n,d]=value.split("/").map(Number);return n/d;};
  if(variableRate){
   const video=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_streams","-of","json",input],{encoding:"utf8"})).streams[0];
   assert.ok(rate(video.avg_frame_rate)<60&&rate(video.r_frame_rate)>60,"Fixture must have low average and high nominal frame rate");
  }
  if(interlaced){
   const video=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_streams","-of","json",input],{encoding:"utf8"})).streams[0];
   assert.ok(["tt","bb","tb","bt"].includes(video.field_order),"Fixture must be interlaced");
  }
  const bytes=Array.from(await readFile(input));
  const result=await page.evaluate(async ({bytes,ext})=>await new Promise((resolve,reject)=>{
   const worker=new Worker("/worker.js",{type:"module"});
   const timer=setTimeout(()=>{worker.terminate();reject(Error("Conversion timed out"));},180000);
   const finish=(fn,value)=>{clearTimeout(timer);worker.terminate();fn(value);};
   worker.onerror=e=>finish(reject,Error(e.message));
   worker.onmessage=({data})=>data.bytes?finish(resolve,{bytes:Array.from(new Uint8Array(data.bytes)),mode:data.mode}):finish(reject,Error("Conversion rejected "+ext));
   worker.postMessage(new File([Uint8Array.from(bytes)],"input."+ext,{type:"application/octet-stream"}));
  }),{bytes,ext});
  assert.equal(result.mode,mode,"Expected encoding path for "+ext);
  const output=Buffer.from(result.bytes);await writeFile(out,output);
  const info=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-show_format","-of","json",out],{encoding:"utf8"}));
  assert.equal(info.streams.find(x=>x.codec_type==="video")?.codec_name,"h264");
  assert.equal(info.streams.find(x=>x.codec_type==="video")?.pix_fmt,"yuv420p");
  if(interlaced)assert.equal(info.streams.find(x=>x.codec_type==="video")?.field_order,"progressive");
  if(a)assert.equal(info.streams.find(x=>x.codec_type==="audio")?.codec_name,"aac");
  else assert.equal(info.streams.some(x=>x.codec_type==="audio"),false,"Silent input must not gain an audio track");
  if(sar){
   const video=info.streams.find(x=>x.codec_type==="video");
   assert.equal(video.width,portrait?48:96,"Anamorphic video width must preserve display proportions");
   assert.equal(video.height,portrait?96:48,"Anamorphic video height must preserve display proportions");
   assert.equal(video.sample_aspect_ratio,"1:1");
   assert.equal(video.display_aspect_ratio,portrait?"1:2":"2:1");
  }
  if(rotated){const video=info.streams.find(x=>x.codec_type==="video");assert.equal(video.width,64);assert.equal(video.height,96);assert.ok(!video.side_data_list?.some(item=>item.side_data_type==="Display Matrix"));}
  if(portrait&&!sar){
   const video=info.streams.find(x=>x.codec_type==="video");
   assert.equal(video.width,64,"Portrait width must be preserved");
   assert.equal(video.height,96,"Portrait height must be preserved");
   assert.equal(video.sample_aspect_ratio,"1:1");
  }
  if(highRate){
   const video=info.streams.find(x=>x.codec_type==="video"),audio=info.streams.find(x=>x.codec_type==="audio");
   const [numerator,denominator]=video.avg_frame_rate.split("/").map(Number);
   assert.ok(numerator/denominator<=30.01,"High frame rate input must be bounded during transcoding");
   assert.ok(video.level<=41,"Transcoded video must use a compatible H.264 level");
   assert.equal(audio.channels,2);assert.equal(Number(audio.sample_rate),48000);
  }
  if(variableRate){
   const video=info.streams.find(x=>x.codec_type==="video");
   assert.ok(rate(video.avg_frame_rate)<=30.01&&rate(video.r_frame_rate)<=30.01);
   assert.ok(Number(info.format.duration)>1.7&&Number(info.format.duration)<2.3);
  }else assert.ok(Number(info.format.duration)>.8&&Number(info.format.duration)<1.3);
  assert.ok(output.indexOf("moov")>0&&output.indexOf("moov")<output.indexOf("mdat"),"MP4 must have fast-start metadata");
  assert.equal(info.format.tags?.title,undefined,"Container title metadata must not survive");
  if(mode==="remux"){
   const packetHashes=path=>JSON.parse(execFileSync("ffprobe",["-v","error","-show_packets","-show_data_hash","sha256","-show_entries","packet=stream_index,data_hash","-of","json",path],{encoding:"utf8"})).packets;
   const before=packetHashes(input),after=packetHashes(out);
   for(const index of [0,1])assert.deepEqual(after.filter(p=>p.stream_index===index).map(p=>p.data_hash),before.filter(p=>p.stream_index===index).map(p=>p.data_hash),"Remux preserves encoded packet bytes");
  }
  console.log(variant+" -> "+(a?"H.264/AAC":"H.264 without audio")+" verified ("+mode+")");
 }
 assert.ok(engineRequests>0);
 const invalid=await page.evaluate(()=>new Promise((resolve,reject)=>{
  const worker=new Worker("/worker.js",{type:"module"});
  const timer=setTimeout(()=>{worker.terminate();reject(Error("Invalid input timed out"));},180000);
  worker.onmessage=({data})=>{clearTimeout(timer);worker.terminate();resolve(data.error===true);};
  worker.onerror=e=>{clearTimeout(timer);worker.terminate();reject(Error(e.message));};
  worker.postMessage(new Blob(["not a video"]));
 }));
 assert.equal(invalid,true,"Corrupt video must be rejected");
 console.log("VATRA video: lazy engine, exact package hashes, actual conversion, fast-start and invalid input passed.");
}finally{
 await browser?.close();server.close();await rm(temp,{recursive:true,force:true});
}
