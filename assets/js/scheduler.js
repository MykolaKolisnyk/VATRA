(()=>{
 "use strict";
 if(window.VATRA_HOST_ALLOWED===false||window.VATRA_SCHEDULER)return;
 const priorities=["user-blocking","user-visible","background"];
 const order=[0,0,0,0,1,1,2];
 const queues=priorities.map(()=>new Set());
 const MAX_TASKS=32,BUDGET_MS=6;
 let cursor=0,timer=null,draining=false;
 const hasWork=()=>queues.some(queue=>queue.size);
 const now=()=>window.performance?.now?.()??Date.now();
 function next(){
  for(let i=0;i<order.length;i++){
   const queue=queues[order[cursor]];
   cursor=(cursor+1)%order.length;
   if(queue.size){
    const entry=queue.values().next().value;
    queue.delete(entry);return entry;
   }
  }
  return null;
 }
 function schedule(){
  if(timer!==null||draining||!hasWork())return;
  timer=window.setTimeout(drain,0);
 }
 function drain(){
  timer=null;draining=true;
  const start=now();
  try{
   for(let count=0;count<MAX_TASKS&&hasWork();count++){
    if(count&&now()-start>=BUDGET_MS)break;
    const entry=next();
    if(!entry)break;
    entry.signal?.removeEventListener("abort",entry.cancel);
    if(entry.signal?.aborted){entry.reject(entry.signal.reason??new DOMException("Aborted","AbortError"));continue;}
    try{entry.resolve(entry.task());}catch(error){entry.reject(error);}
   }
  }finally{draining=false;schedule();}
 }
 function postTask(task,{priority="user-visible",signal}={}){
  if(typeof task!=="function")return Promise.reject(new TypeError("Expected a task function"));
  const index=priorities.indexOf(priority);
  if(index<0)return Promise.reject(new TypeError("Unknown task priority"));
  if(signal?.aborted)return Promise.reject(signal.reason??new DOMException("Aborted","AbortError"));
  return new Promise((resolve,reject)=>{
   const queue=queues[index];
   const entry={task,resolve,reject,signal,cancel:null};
   entry.cancel=()=>{
    if(!queue.delete(entry))return;
    signal.removeEventListener("abort",entry.cancel);
    reject(signal.reason??new DOMException("Aborted","AbortError"));
    if(!hasWork()&&timer!==null){window.clearTimeout(timer);timer=null;}
   };
   queue.add(entry);
   signal?.addEventListener("abort",entry.cancel,{once:true});
   schedule();
  });
 }
 window.VATRA_SCHEDULER=Object.freeze({postTask});
})();
