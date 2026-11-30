(() => {
  "use strict";
  const allowed=location.protocol==="https:" &&
    location.hostname==="mykolakolisnyk.github.io" &&
    /^\/VATRA(?:\/|$)/.test(location.pathname);
  window.VATRA_HOST_ALLOWED = allowed;
  if (allowed) {
    if(window.VATRA_NAME_CACHE_EDGE_ENABLED!==false)window.VATRA_NAME_CACHE_EDGE_ENABLED=true;
    if(window.VATRA_COMMUNITY_EDGE_ENABLED!==false)window.VATRA_COMMUNITY_EDGE_ENABLED=true;
    const root=new URL("/VATRA/",location.origin);
    const path=location.pathname;
    const maintenancePage=/^\/VATRA\/maintenance(?:\.html)?$/.test(path);
    const endpoint="https://cxrcycxrlkufozomsxcs.supabase.co";
    const key="sb_publishable_oKypZDxi8PP1oxSylfh5wQ_H6HxeM-i";
    let pending=null;
    function getStatus(){
      if(pending)return pending;
      pending=(async()=>{
        const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),3500);
        try{
          const response=await fetch(endpoint+"/rest/v1/site_maintenance?select=enabled&id=eq.1",{
            headers:{apikey:key,Accept:"application/json"},cache:"no-store",signal:abort.signal
          });
          if(!response.ok)return null;
          const data=await response.json();
          return typeof data?.[0]?.enabled==="boolean"?data[0].enabled:null;
        }catch(_){return null;}finally{clearTimeout(timer);}
      })().finally(()=>{pending=null;});
      return pending;
    }
    window.VATRA_MAINTENANCE_STATUS=getStatus;
    if(maintenancePage)return;
    // Prevent a flash of normal content before the initial server check.
    // Keep the offline/network-error fallback usable if the status cannot be reached.
    const gate=document.createElement("style");
    gate.textContent="html[data-maintenance-check] body{visibility:hidden!important}";
    document.documentElement.setAttribute("data-maintenance-check","");
    document.head.append(gate);
    let checking=false,initial=true,redirecting=false,recheck=false;
    function reveal(){
      document.documentElement.removeAttribute("data-maintenance-check");
      gate.remove();
    }
    async function check(){
      if(redirecting)return;
      if(checking){recheck=true;return;}
      if(!initial&&document.visibilityState==="hidden")return;
      checking=true;
      try{
        const enabled=await getStatus();
        if(enabled===true){
          redirecting=true;
          location.replace(new URL("maintenance.html",root).href);
          return true;
        }
        return false;
      }finally{
        checking=false;initial=false;
        if(!redirecting)reveal();
        if(recheck&&!redirecting){recheck=false;void check();}
      }
    }
    window.VATRA_MAINTENANCE_READY=check();
    const timer=setInterval(check,15000);
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void check();});
    window.addEventListener("pageshow",event=>{if(event.persisted)void check();});
    window.addEventListener("vatra-maintenance-changed",check);
    window.addEventListener("storage",event=>{if(event.key==="vatra-maintenance-refresh")void check();});
    window.addEventListener("online",check);
    window.addEventListener("focus",check);
    window.addEventListener("pagehide",event=>{if(!event.persisted)clearInterval(timer);},{once:false});
    return;
  }
  document.documentElement.setAttribute("data-vatra-denied", "");
  const style = document.createElement("style");
  style.textContent = 'html[data-vatra-denied] body{visibility:hidden!important}body.vatra-access-blocked{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f8f9fd;font-family:Onest,system-ui,sans-serif;color:#2C3850}body.vatra-access-blocked main{width:min(100% - 32px,460px);padding:36px 30px;background:#fff;border:1px solid #e3e8f2;border-radius:19px;text-align:center}body.vatra-access-blocked h1{margin:0 0 12px;font-size:25px}body.vatra-access-blocked p{color:#627187;line-height:1.6}body.vatra-access-blocked a{color:#2865D8;font-weight:700;text-decoration:none}';
  document.head.append(style);
  document.addEventListener("DOMContentLoaded", () => {
    const container = document.createElement("main");
    container.className = "ui-host-blocked-container";
    const heading = document.createElement("h1");
    heading.className = "vatra-host-blocked-heading";
    heading.textContent = "VATRA";
    const p = document.createElement("p");
    p.className = "vatra-host-blocked-explanation";
    p.textContent = "Будь ласка, відкрийте VATRA на офіційному сайті.";
    const a = document.createElement("a");
    a.className = "vatra-host-blocked-link";
    a.href = "https://mykolakolisnyk.github.io/VATRA/";
    a.textContent = "Перейти до VATRA";
    container.append(heading, p, a);
    document.body.replaceChildren(container);
    document.body.className = "vatra-access-blocked";
    document.title = "VATRA";
    document.documentElement.removeAttribute("data-vatra-denied");
  }, { once:true });
})();
