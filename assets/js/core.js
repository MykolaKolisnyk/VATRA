(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const root=new URL("../../",document.currentScript.src);
let locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";
const t=(uk,en)=>locale==="uk"?uk:locale==="en"?en:(window.VATRA_LANGUAGE?.translate?.(uk)||uk);
const $=s=>document.querySelector(s);
const make=(tag,cls,txt)=>{const el=document.createElement(tag);el.className=cls;if(txt!==undefined)el.textContent=txt;return el;};
const link=(label,url,cls)=>{const el=make("a",cls,label);el.href=new URL(url,root).href;return el;};
const btn=(label,cls,fn)=>{const el=make("button",cls,label);el.type="button";el.addEventListener("click",fn);return el;};
const valid=id=>/^[1-9][0-9]{0,18}$/.test(String(id??""));
const title=$("#vatra-section-title"),subtitle=$("#vatra-section-subtitle"),action=$("#vatra-section-action"),content=$("#vatra-section-content"),notice=$("#vatra-section-status");
let client,user,ownId;
const message=(text,error=false)=>{const target=notice||document.querySelector("#club-business-status");if(target){target.hidden=!text;target.dataset.kind=error?"error":"info";target.textContent=text;}
 const local=document.querySelector("dialog[open] .vatra-section-dialog-status-001");if(local){local.hidden=!text;local.dataset.kind=error?"error":"info";local.textContent=text;}};
const empty=(text)=>make("p","vatra-section-empty-001",text);
const card=(cls)=>make("section","ui-vatra-section-card-001 "+cls);
const field=(form,key,label,type="text",max=100,required=false)=>{const wrap=make("div","ui-vatra-section-field-"+key),lab=make("label","vatra-section-label-"+key,label),el=make(type==="textarea"?"textarea":"input","ui-vatra-section-input-"+key);
el.id="vatra-section-"+key;lab.htmlFor=el.id;if(type!=="textarea")el.type=type;el.maxLength=max;el.required=required;if(type==="textarea")el.rows=4;wrap.append(lab,el);form.append(wrap);return el;};
const submit=(form,label,fn)=>{const b=make("button","vatra-section-submit-001",label);b.type="submit";form.append(b);form.addEventListener("submit",async e=>{e.preventDefault();if(b.disabled)return;b.disabled=true;message("");try{await fn();}catch(error){window.VATRA_SERVICE_NOTICE?.report(error,{session:true});message(t("Не вдалося зберегти. Спробуйте ще раз.","Could not save. Please retry."),true);}finally{b.disabled=false;}});return b;};
let confirmationSerial=0;
async function confirmRemove(heading=t("Видалити оголошення?","Delete listing?"),description=t("Цю дію неможливо скасувати.","This action cannot be undone."),accept=t("Видалити","Delete"),tone="danger"){
 return new Promise(resolve=>{
  const d=make("dialog","ui-vatra-section-confirm-001"),id="vatra-section-confirm-"+(++confirmationSerial);
  d.dataset.tone=tone==="primary"?"primary":"danger";
  const head=make("h2","vatra-section-dialog-title-001",heading),copy=make("p","vatra-section-form-note-001",description);
  head.id=id+"-heading";copy.id=id+"-description";d.setAttribute("aria-labelledby",head.id);d.setAttribute("aria-describedby",copy.id);
  const buttons=make("div","ui-vatra-market-controls-001");let accepted=false;
  const cancel=btn(t("Скасувати","Cancel"),"vatra-section-confirm-cancel-001",()=>d.close());cancel.autofocus=true;
  buttons.append(cancel,btn(accept,"vatra-section-confirm-delete-001",()=>{accepted=true;d.close();}));
  d.append(head,copy,buttons);document.body.append(d);d.addEventListener("close",()=>{d.remove();resolve(accepted);},{once:true});d.showModal();
 });
}
function tabs(items,onChange,cls="ui-vatra-section-tabs-001"){const bar=make("div",cls);bar.setAttribute("role","group");for(const [id,label] of items){const b=btn(label,"vatra-section-tab-"+id,()=>{for(const el of bar.children){el.classList.toggle("is-active",el===b);el.setAttribute("aria-pressed",String(el===b));}onChange(id);});b.dataset.tab=id;b.setAttribute("aria-pressed","false");bar.append(b);}bar.firstElementChild?.classList.add("is-active");bar.firstElementChild?.setAttribute("aria-pressed","true");return bar;}
const dialog=(heading)=>{const d=make("dialog","ui-vatra-section-dialog-001"),head=make("header","ui-vatra-section-dialog-head-001");head.append(make("h2","vatra-section-dialog-title-001",heading),btn("×","vatra-section-dialog-close-001",()=>d.close()));const form=make("form","ui-vatra-section-dialog-form-001");const status=make("p","vatra-section-dialog-status-001");status.hidden=true;status.setAttribute("role","status");const scroll=make("div","ui-vatra-section-dialog-scroll-001");scroll.append(form,status);d.append(head,scroll);document.body.append(d);d.addEventListener("close",()=>message(""));d.addEventListener("click",e=>{if(e.target===d)d.close();});return {d,form};};
async function nameOf(id){
 const fallback=t("Учасник VATRA","VATRA member");
 if(window.VATRA_PUBLIC_NAMES){const result=await window.VATRA_PUBLIC_NAMES.get(client,[String(id)]);return result.data?.[0]?.display_name||fallback;}
 const {data}=await window.VATRA_COLUMN_CONTRACT.run(client,"public_profiles",fields=>client.from("public_profiles").select("display_name").eq(fields.column("vatra_id"),id).maybeSingle());return data?.display_name||fallback;
}
const sectionPaths={listings:"M5 3.5h14a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1ZM8 8h8m-8 4h8m-8 4h5",videoMine:"M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 7.5l5 3-5 3ZM8 21h8",smartphone:"M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm4 17h2",watch:"M9 3h6l1 3H8l1-3Zm3 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm0 3v3l2 1M8 18h8l-1 3H9z",furniture:"M5 10V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4M5 10a3 3 0 0 0-3 3v5h20v-5a3 3 0 0 0-6 0v2H8v-2a3 3 0 0 0-3-3Zm0 8v3m14-3v3",baby:"M12 7V4a2 2 0 1 1 2 2h-2m0 1a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm-3 6h.1m6 0h.1M9 17q3 2 6 0",briefcase:"M3 7h18v14H3zM8 7V3h8v4M3 12h18M10 11v3h4v-3",printer:"M6 3h12v5H6zM3 8h18v10H3zM6 15h12v7H6zM17 11h1",carpart:"M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM9 3h6l.6 3 2 .9 2.6-1.3 2 3.5-2 2.1v2l2 2.1-2 3.5-2.6-1.3-2 .9-.6 3H9l-.6-3-2-.9-2.6 1.3-2-3.5 2-2.1v-2l-2-2.1 2-3.5 2.6 1.3 2-.9L9 3Z",tractor:"M3 12h10V4h6v9h3v5h-4M6 18a4 4 0 1 0 8 0 4 4 0 0 0-8 0ZM18 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM13 8h6",collect:"M12 2.7 20.5 7.5v9L12 21.3 3.5 16.5v-9L12 2.7ZM3.5 7.5 12 12l8.5-4.5M12 12v9.3M7.8 5l8.4 4.8",brush:"M15 3l6 6-10 10-5-5L15 3ZM6 14c-3 0-4 3-4 7 4 0 7-1 7-4",filter:"M3 4h18l-7 8v7l-4 2v-9z",chat:"M4 4h16v13H9l-5 4zM8 9h8m-8 4h5",share:"M8 12l8-5m-8 5 8 5M5 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm14-6a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",plus:"M12 5v14M5 12h14",check:"m4 12 5 5L20 6",trash:"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",bag:"M4 7h16l1 14H3L4 7Zm4 0V5a4 4 0 0 1 8 0v2",house:"m2 11 10-9 10 9M5 10v11h14V10M10 21v-7h4v7",key:"M14 10a5 5 0 1 0-4-4l-8 8v5h5v-3h3v-3z",gift:"M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8H8a3 3 0 1 1 3-3l1 3Zm0 0h4a3 3 0 1 0-3-3l-1 3Z",leaf:"M4 20c0-11 5-16 16-16 0 11-5 16-16 16Zm0 0L15 9",tool:"M15 4a6 6 0 0 0-7 8L3 17a2 2 0 0 0 4 3l5-5a6 6 0 0 0 8-7l-4 4-4-4z",game:"M7 7h10a4 4 0 0 1 4 4l1 5a3 3 0 0 1-5 3l-3-3h-4l-3 3a3 3 0 0 1-5-3l1-5a4 4 0 0 1 4-4Zm0 3v6m-3-3h6m6-2h1m2 3h1",music:"M9 18V5l12-3v13M9 18a3 2 0 1 1-6 0 3 2 0 1 1 6 0Zm12-3a3 2 0 1 1-6 0 3 2 0 1 1 6 0Z",book:"M12 6c-3-3-7-3-10-2v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2Zm0 0v15",paw:"M12 11c4 0 8 5 7 8-1 3-4 1-7 1s-6 2-7-1c-1-3 3-8 7-8ZM4 10a2 3 0 1 1 0-6 2 3 0 1 1 0 6Zm6-3a2 3 0 1 1 0-6 2 3 0 1 1 0 6Zm5 0a2 3 0 1 1 0-6 2 3 0 1 1 0 6Zm5 3a2 3 0 1 1 0-6 2 3 0 1 1 0 6Z",gem:"M3 8l4-5h10l4 5-9 13zM3 8h18M7 3l5 18 5-18",spark:"m12 2 2 7 7 3-7 2-2 8-2-8-7-2 7-3z",palette:"M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 1-4c-1-1 0-3 2-3h2c3-1 3-11-7-11ZM7 10h.1M10 6h.1M15 6h.1M6 15h.1",tent:"m2 21 10-18 10 18H2Zm6 0 4-9 4 9",person:"M12 10.8a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM4.5 20v-1.8c0-3.2 2.8-5.2 7.5-5.2s7.5 2 7.5 5.2V20",friends:"M9 11.1a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2ZM3.2 19.7v-1.5c0-3 2.2-4.8 5.8-4.8s5.8 1.8 5.8 4.8v1.5M16.6 5.3a3 3 0 0 1 0 5.9M17.6 14.1c2.1.5 3.2 2 3.2 4.1v1.5",catalog:"M4 6h16M4 12h12M4 18h8",all:"M4 3.5h5.5A1 1 0 0 1 10.5 4.5V10H4a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1ZM14.5 3.5H20a1 1 0 0 1 1 1V9a1 1 0 0 1-1 1h-6.5V4.5a1 1 0 0 1 1-1ZM4 14h6.5v5.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V15a1 1 0 0 1 1-1ZM13.5 14H20a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-5.5a1 1 0 0 1-1-1Z",clothes:"m8 4 4 2 4-2 5 4-3 5-2-1v8H8v-8l-2 1-3-5z",electronics:"M4 4h16v12H4zM2 20h20",home:"M4 11V8a3 3 0 0 1 6 0v1h4V8a3 3 0 0 1 6 0v3M4 11a2 2 0 0 0-2 2v5h20v-5a2 2 0 0 0-4 0v1H6v-1a2 2 0 0 0-2-2zM5 18v3m14-3v3",transport:"m5 10 2-6h10l2 6M3 10h18v8H3zM5 18v2m14-2v2M6 14h2m8 0h2",sport:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM5 5l14 14M5 19 19 5M3 9c7 1 12 6 12 12M9 3c1 7 6 12 12 12",other:"M4 7h16v14H4zM3 3h18v4H3zM9 11h6",bookmark:"M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1Z",up:"m6 14 6-6 6 6",down:"m6 10 6 6 6-6",volume:"M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",mute:"M3 9h4l5-5v16l-5-5H3zM16 9l5 6m0-6-5 6",pin:"M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",film:"M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 8.5l5.5 3.5-5.5 3.5Z",search:"M10.7 17.5a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6ZM16 16l5 5"};
function sectionIcon(key){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");svg.setAttribute("class","ui-vatra-section-icon-"+key);svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","25");svg.setAttribute("height","25");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");path.setAttribute("class","ui-vatra-section-path-"+key);path.setAttribute("d",sectionPaths[key]||sectionPaths.other);svg.append(path);return svg;}
function sectionIconButton(key,label,cls,fn){const b=btn("",cls,fn);b.title=label;b.setAttribute("aria-label",label);b.append(sectionIcon(key));return b;}
function discoveryIcons(bar,keys){for(const button of bar.children){const icon=make("span","vatra-discovery-nav-icon ui-vatra-discovery-icon-"+button.dataset.tab);icon.append(sectionIcon(keys[button.dataset.tab]||"catalog"));const label=make("span","vatra-discovery-label-"+button.dataset.tab,button.textContent);button.replaceChildren(icon,label);}}
function sectionDeadline(task,ms=15000){
 let timer;
 return Promise.race([Promise.resolve(task),new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Object.assign(Error("Section request timed out"),{code:"VATRA_FEED_TIMEOUT"})),ms);
 })]).finally(()=>clearTimeout(timer));
}
async function boot(init){
 try{
 client=window.supabase?.createClient("https://cxrcycxrlkufozomsxcs.supabase.co","sb_publishable_oKypZDxi8PP1oxSylfh5wQ_H6HxeM-i",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:"pkce"}});
 if(!client)throw Error("client");
 const [result]=await Promise.all([sectionDeadline(client.auth.getUser()),window.VATRA_LANGUAGE?.ready]);locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";user=result.data?.user;
 if(result.error||!user?.id||!user.email_confirmed_at){if(result.error&&window.VATRA_SERVICE_NOTICE?.report(result,{session:true,access:false,retry:()=>location.reload()})){const loader=$("#feed-loading");if(loader)loader.textContent=t("Не вдалося підключитися до VATRA.","Could not connect to VATRA.");return;}location.replace(root.href);return;}
 const accountResult=await sectionDeadline(window.VATRA_COLUMN_CONTRACT.run(client,"accounts",fields=>client.from("accounts").select(fields.select("vatra_id")).eq("user_id",user.id).maybeSingle()));if(accountResult.error){window.VATRA_SERVICE_NOTICE?.report(accountResult,{session:true,retry:()=>location.reload()});throw accountResult.error;}if(!valid(accountResult.data?.vatra_id))throw Error("account");ownId=String(accountResult.data.vatra_id);
 window.VATRA_PUBLIC_NAMES?.bindViewer?.(client,user.id);
 const name=String(user.user_metadata?.first_name||user.user_metadata?.full_name||"VATRA");window.VATRA_AVATAR?.setHeader({client,email:user.email,name:name.split(/\s+/)[0].slice(0,28),initials:name.slice(0,1),id:ownId});window.VATRA_AVATAR?.applyRemembered($("#feed-header-avatar"),user.email);
 const avatarLookup=window.VATRA_AVATAR?.paths?window.VATRA_AVATAR.paths(client,[ownId]):window.VATRA_COLUMN_CONTRACT.run(client,"profile_media",fields=>client.from("profile_media").select("avatar_path").eq(fields.column("vatra_id"),ownId).maybeSingle()).then(({data,error})=>({data:data?[data]:[],error}));
 void avatarLookup.then(({data,error})=>{const path=data?.[0]?.avatar_path;if(!error&&path)window.VATRA_AVATAR?.fromPath(client,user.email,ownId,path);}).catch(()=>{});
 void window.VATRA_PRESENCE?.start(client,ownId,user.user_metadata?.gender);window.VATRA_NOTIFICATIONS?.start(client,ownId);
 const id=$("#feed-header-id");if(id)id.textContent="VATRA ID "+ownId;
 for(const el of document.querySelectorAll("[data-social-uk]"))el.textContent=t(el.dataset.socialUk,el.dataset.socialEn);
 for(const a of document.querySelectorAll('a[href="profile"]'))a.href=new URL("id"+ownId,root).href;
 $("#feed-search-form")?.addEventListener("submit",e=>{e.preventDefault();const query=$("#feed-search-input")?.value.trim()||"";location.assign(new URL("feed"+(query?"?q="+encodeURIComponent(query):""),root).href);});
 $("#feed-logout")?.addEventListener("click",async()=>{const {error}=await client.auth.signOut({scope:"local"});if(error)return;window.VATRA_AVATAR?.clearHeader();location.replace(root.href);});
 $("#feed-app").hidden=false;$("#feed-loading").hidden=true;document.body.dataset.authReady="true";document.body.dataset.feedReady="true";document.body.classList.remove("vatra-shell-pending");
 try{await init({root,locale,t,$,make,link,btn,valid,title,subtitle,action,content,notice,client,user,ownId,message,empty,card,field,submit,confirmRemove,tabs,dialog,nameOf,sectionIcon,sectionIconButton,discoveryIcons});}finally{content.setAttribute("aria-busy","false");}
 document.title=title.textContent;
 }catch(_){const loader=$("#feed-loading");if(loader&&!loader.hidden)loader.textContent=t("Не вдалося відкрити VATRA. Оновіть сторінку.","Could not open VATRA. Refresh the page.");else message(t("Не вдалося завантажити розділ.","Could not load section."),true);}
}
let started=false;
window.VATRA_SECTION_CORE=Object.freeze({embedded({client:activeClient,ownId:memberId,user:activeUser,content:host,notice:statusHost,t:translate}){
 client=activeClient;ownId=String(memberId);user=activeUser;
 const report=(copy,error=false)=>{if(statusHost){statusHost.hidden=!copy;statusHost.dataset.kind=error?"error":"info";statusHost.textContent=copy;}const local=document.querySelector("dialog[open] .vatra-section-dialog-status-001");if(local){local.hidden=!copy;local.dataset.kind=error?"error":"info";local.textContent=copy;}};
 return {root,locale,t:translate||t,$,make,link,btn,valid,title:make("span","vatra-club-tools-title-001"),subtitle:make("span","vatra-club-tools-subtitle-001"),content:host,notice:statusHost,client,user,ownId,message:report,empty,card,field,submit,confirmRemove,tabs,dialog,nameOf,sectionIcon,sectionIconButton,discoveryIcons,embedded:true};
 },start(init){
 if(started||typeof init!=="function")return;started=true;
 const ready=()=>void boot(init);
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",ready,{once:true});else ready();
}});
})();
