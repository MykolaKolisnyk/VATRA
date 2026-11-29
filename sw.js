const CACHE="vatra-offline-shell-v105";
const ROOT=new URL("./",self.location.href).pathname;
const OFFLINE=ROOT+"offline.html";
const ASSETS=[
 OFFLINE,
 ROOT+"assets/js/shared/lang.js",
 ROOT+"assets/js/shared/public-name-cache.js",
 ROOT+"assets/css/shared/base.css",
 ROOT+"assets/css/errors/not-found.css",
 ROOT+"assets/js/errors/not-found.js",
 ROOT+"assets/css/errors/offline.css",
 ROOT+"assets/vatryk/vatryk_offline.webp",
 ROOT+"assets/js/errors/offline.js",
 ROOT+"assets/css/log-in/log-in.css",
 ROOT+"assets/css/create-account/create-account.css",
 ROOT+"assets/css/recovery/recovery.css",
 ROOT+"assets/js/shared/auth-core.js",
 ROOT+"assets/js/log-in/log-in.js",
 ROOT+"assets/js/create-account/create-account.js",
 ROOT+"assets/i18n/uk.json",
 ROOT+"assets/i18n/en.json",
 ROOT+"assets/logo/logo.svg",
 ROOT+"assets/logo/logo_symbol.svg",
 ROOT+"assets/logo/logo_app-icon.svg",
 ROOT+"assets/logo/logo_app-icon.webp",
 ROOT+"assets/vatryk/vatryk_detective.webp",
 ROOT+"assets/fonts/Onest-Variable.ttf"
];
const INSTALL_ASSETS=[
 OFFLINE,
 ROOT+"assets/css/errors/offline.css",
 ROOT+"assets/vatryk/vatryk_offline.webp",
 ROOT+"assets/js/errors/offline.js",
 ROOT+"assets/css/shared/base.css",
 ROOT+"assets/logo/logo_symbol.svg"
];
self.addEventListener("install",event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.add(new Request(OFFLINE,{cache:"reload"}));
  await Promise.allSettled(INSTALL_ASSETS.filter(path=>path!==OFFLINE)
   .map(path=>cache.add(new Request(path,{cache:"reload"}))));
  await self.skipWaiting();
 })());
});
self.addEventListener("activate",event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith("vatra-offline-shell")&&key!==CACHE).map(key=>caches.delete(key)));
  if(self.registration?.navigationPreload){
   try{await self.registration.navigationPreload.enable();}catch(_){}
  }
  await self.clients.claim();
 })());
});
async function matchesAssetRevision(response,revision){
 try{
  const data=new Uint8Array(await response.arrayBuffer());
  const prefix=new TextEncoder().encode("blob "+data.length+"\u0000");
  const bytes=new Uint8Array(prefix.length+data.length);bytes.set(prefix);bytes.set(data,prefix.length);
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-1",bytes));
  return Array.from(digest,n=>n.toString(16).padStart(2,"0")).join("")===revision;
 }catch(_){return false;}
}
const pendingStatic=new Map();
const pendingTranslations=new Map();
const lastPublicRefresh=new Map();
const PUBLIC_REFRESH_MS=60000;
const restrictedControl=value=>/(?:^|,)\s*(?:private|no-store)(?:\s*[=,]|\s*$)/i.test(value||"");
function cacheable(response){
 return response.status===200&&!response.redirected&&
  !restrictedControl(response.headers.get("Cache-Control"))&&
  !response.headers.get("Vary")?.split(",").some(value=>["*","authorization","cookie"].includes(value.trim().toLowerCase()));
}
function rememberPublicAttempt(url){
 lastPublicRefresh.delete(url);lastPublicRefresh.set(url,Date.now());
 while(lastPublicRefresh.size>64)lastPublicRefresh.delete(lastPublicRefresh.keys().next().value);
}
const publicAsset=pathname=>/^(?:assets\/i18n\/(?:uk|en|pl|de|fr|it|ka|bg)\.json|assets\/fonts\/[a-zA-Z0-9_.-]+\.(?:ttf|woff2?)|assets\/logo\/[a-zA-Z0-9_.-]+\.(?:svg|webp|png))$/.test(pathname.slice(ROOT.length));
self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET"||request.cache==="no-store"||
  request.headers?.has("Authorization")||request.headers?.has("Range")||
  restrictedControl(request.headers?.get("Cache-Control")))return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin||!url.pathname.startsWith(ROOT))return;
 if(request.mode==="navigate"){
  event.respondWith((async()=>{
   try{
    const preloaded=await Promise.resolve(event.preloadResponse).catch(()=>null);
    return preloaded||await fetch(request,{cache:"no-cache"});
   }catch(_){
    return await caches.match(OFFLINE)||new Response("VATRA: Offline",{
     status:503,headers:{"Content-Type":"text/plain;charset=utf-8"}
    });
   }
  })());
  return;
 }
 const staticAsset=url.pathname.startsWith(ROOT+"assets/")&&
  /^(?:assets\/js\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.js|assets\/css\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.css|assets\/flags\/[a-z0-9-]+\.svg)$/.test(url.pathname.slice(ROOT.length));
 const reusablePublic=publicAsset(url.pathname)&&!url.search;
 const revision=url.searchParams.get("rev")||"";
 const versionedHero=/^assets\/illustrations\/login_hero-0[1-3]\.webp$/.test(url.pathname.slice(ROOT.length));
 const fingerprinted=(staticAsset&&/\.(?:js|css)$/i.test(url.pathname)||versionedHero)&&/^[a-f0-9]{40}$/.test(revision)&&url.searchParams.size===1;
 if(!fingerprinted&&(url.search||!staticAsset&&!reusablePublic&&!ASSETS.includes(url.pathname)))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  if(fingerprinted){
   const cached=await cache.match(request);
   if(cached)return cached;
   let pending=pendingStatic.get(request.url);
   if(!pending){
    pending=(async()=>{
     try{
      const fresh=await fetch(request,{cache:"no-cache"});
      if(cacheable(fresh)&&await matchesAssetRevision(fresh.clone(),revision)){
       await cache.put(request,fresh.clone()).catch(()=>{});
       try{
        const keys=(await cache.keys()).filter(key=>new URL(key.url).searchParams.has("rev"));
        if(keys.length>80)await Promise.allSettled(keys.slice(0,keys.length-80).map(key=>cache.delete(key)));
       }catch(_){}
      }
      return fresh;
     }catch(_){return Response.error();}
    })();
    pendingStatic.set(request.url,pending);
    void pending.finally(()=>{
     if(pendingStatic.get(request.url)===pending)pendingStatic.delete(request.url);
    }).catch(()=>{});
   }
   return (await pending).clone();
  }
  if(reusablePublic){
   const saved=await cache.match(request);
   if(saved){
    const last=lastPublicRefresh.get(request.url)||0;
    if(Date.now()-last<PUBLIC_REFRESH_MS)return saved;
    let refresh=pendingTranslations.get(request.url);
    if(!refresh){
     rememberPublicAttempt(request.url);
     refresh=fetch(request,{cache:"no-cache"}).then(async fresh=>{
      if(cacheable(fresh))await cache.put(request,fresh.clone());
      else if(fresh.ok)await cache.delete(request);
     }).catch(()=>{});
     pendingTranslations.set(request.url,refresh);
     void refresh.finally(()=>{
      if(pendingTranslations.get(request.url)===refresh)pendingTranslations.delete(request.url);
     });
    }
    event.waitUntil?.(refresh);
    return saved;
   }
  }
  try{
   const fresh=await fetch(request);
   if(cacheable(fresh))await cache.put(request,fresh.clone()).catch(()=>{});
   else if(fresh.ok)await cache.delete(request).catch(()=>{});
   return fresh;
  }catch(_){
   return await cache.match(request)||Response.error();
  }
 })());
});
