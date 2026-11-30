import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {assetFiles} from "../../tools/asset-files.mjs";

function rules(source){
 const clean=source.replace(/\/\*[\s\S]*?\*\//g,m=>m.replace(/[^\n]/g," "));
 let stack=[],from=0,found=[];
 for(let i=0;i<clean.length;i++){
  if(clean[i]==="{"){
   const header=clean.slice(from,i).trim();
   stack.push({header,open:i,at:header.startsWith("@")});
   from=i+1;
  }else if(clean[i]==="}"){
   const entry=stack.pop();
   assert.ok(entry,"Unexpected closing brace in CSS");
   if(!entry.at){
    const scope=stack.filter(x=>x.at).map(x=>x.header.replace(/\s+/g," ")).join("|");
    const selector=entry.header.replace(/\s+/g," ");
    let start=entry.open+1,quote="",depth=0;
    for(let j=start;j<=i;j++){
     const char=clean[j]||";";
     if(quote){if(char==="\\")j++;else if(char===quote)quote="";}
     else if(char==="'"||char==='"')quote=char;
     else if(char==="(")depth++;
     else if(char===")")depth--;
     else if((char===";"&&depth===0)||j===i){
      const segment=clean.slice(start,j).trim();
      const match=segment.match(/^([-\w]+)\s*:\s*([\s\S]+)$/);
      if(match)found.push({key:scope+"::"+selector+"::"+match[1].toLowerCase(),
       selector,prop:match[1],rule:entry.open,line:source.slice(0,start).split("\n").length});
      start=j+1;
     }
    }
   }
   from=i+1;
  }
 }
 assert.equal(stack.length,0,"Unclosed CSS blocks");
 return found;
}
const rootEntries=await readdir(".");
for(const folder of ["tests","tools","supabase","docs"])
 assert.ok(!rootEntries.includes(folder),folder+": development-only files belong under _development");
const cssFiles=await assetFiles("assets/css",".css");
for(const file of cssFiles){
 const found=rules(await readFile("assets/css/"+file,"utf8")),visited=new Map;
 for(const decl of found){
  const earlier=visited.get(decl.key);
  assert.ok(!earlier||earlier.rule===decl.rule,
   file+": "+decl.selector+" -> "+decl.prop+
   " is redeclared in separate CSS rules at lines "+earlier?.line+" and "+decl.line+
   " with identical selector and at-rule context");
  visited.set(decl.key,{line:decl.line,rule:decl.rule});
 }
}
function assetIdentity(source,file){
 const base=new URL(file,"https://vatra.invalid/VATRA/");
 const url=new URL(source,base);
 return url.origin===base.origin&&url.pathname.startsWith("/VATRA/assets/")?url.pathname:source;
}
assert.equal(assetIdentity("./assets/js/shared/core.js?rev=old","feed.html"),assetIdentity("assets/js/shared/core.js?rev=new#fragment","feed.html"));
assert.notEqual(assetIdentity("https://cdn.example/script.js?v=1","feed.html"),assetIdentity("https://cdn.example/script.js?v=2","feed.html"));
function resourceImports(html){
 const tags=/<(?:!--[\s\S]*?-->|[a-z][a-z0-9:-]*(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>)/gi;
 const scripts=[],styles=[];
 for(let token;(token=tags.exec(html));){
  const tag=token[0];
  const name=tag.match(/^<([a-z][a-z0-9:-]*)/i)?.[1]?.toLowerCase();
  if(!name)continue;
  if(name==="script"||name==="link"){
   const attrs=new Map();
   const body=tag.slice(name.length+1,-1);
   const attribute=/(?:^|\s)([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
   for(const a of body.matchAll(attribute)){
    const key=a[1].toLowerCase();
    if(!attrs.has(key))attrs.set(key,a[2]??a[3]??a[4]??"");
   }
   if(name==="script"&&attrs.get("src"))scripts.push(attrs.get("src"));
   if(name==="link"&&attrs.get("href")&&attrs.get("rel")?.toLowerCase().split(/\s+/).includes("stylesheet"))styles.push(attrs.get("href"));
  }
  if(["script","style","textarea","title","xmp","iframe","noembed","noframes"].includes(name)){
   const closing=new RegExp("</"+name+"\\s*>","gi");closing.lastIndex=tags.lastIndex;
   const end=closing.exec(html);tags.lastIndex=end?closing.lastIndex:html.length;
  }
 }
 return {scripts,styles};
}
const importFixture="<!-- <script src=\"ignored.js\"></script> --><SCRIPT data-src=\"ignored.js\" SRC=assets/js/a.js?rev=1></SCRIPT><script src='assets/js/a.js?rev=2'></script><link HREF='assets/css/a.css?rev=1' REL='alternate Stylesheet'><LINK rel=stylesheet href=assets/css/a.css?rev=2><link data-rel=stylesheet href=ignored.css><div title='<script src=\"ignored.js\">'></div><script>const s='<link rel=\"stylesheet\" href=\"ignored.css\">';</script><style>p:after{content:'<script src=\"ignored.js\">'}</style>";
const fixtureImports=resourceImports(importFixture);
assert.deepEqual(fixtureImports.scripts,["assets/js/a.js?rev=1","assets/js/a.js?rev=2"]);
assert.deepEqual(fixtureImports.styles,["assets/css/a.css?rev=1","assets/css/a.css?rev=2"]);
assert.equal(new Set(fixtureImports.scripts.map(s=>assetIdentity(s,"feed.html"))).size,1);
assert.equal(new Set(fixtureImports.styles.map(s=>assetIdentity(s,"feed.html"))).size,1);
const htmlFiles=(await readdir(".")).filter(x=>x.endsWith(".html"));
for(const file of htmlFiles){
 const html=await readFile(file,"utf8");
 const imports=resourceImports(html);
 const scripts=imports.scripts.map(s=>assetIdentity(s,file));
 const styles=imports.styles.map(s=>assetIdentity(s,file));
 assert.equal(scripts.length,new Set(scripts).size,file+": duplicate JavaScript import");
 assert.equal(styles.length,new Set(styles).size,file+": duplicate CSS import");
}
const jsFiles=await assetFiles("assets/js",".js");
for(const [folder,files] of [["assets/js",jsFiles],["assets/css",cssFiles]]){
 for(const file of files){
  const source=await readFile(folder+"/"+file,"utf8");
  assert.ok(!/^[ \t]*\/\/|^[ \t]*\/\*/m.test(source),folder+"/"+file+": explanatory code comment");
  assert.ok(!/\bvt-[a-z0-9_-]+/i.test(source),folder+"/"+file+": legacy vt- identifier");
 }
}
for(const file of htmlFiles){
 const markup=await readFile(file,"utf8");
 assert.ok(!markup.includes("<!--"),file+": explanatory HTML comment");
 assert.ok(!/\bvt-[a-z0-9_-]+/i.test(markup),file+": legacy vt- identifier");
}
console.log("VATRA CSS/JS audit: "+cssFiles.length+" canonical stylesheets and "+htmlFiles.length+" page imports clean; no prose comments or vt- selectors.");

// Shared semantic palette for the section shell; do not duplicate these literals.
const sectionCss=await readFile("assets/css/shared/core.css","utf8");
const sectionTokens={"--section-surface-border":"#e2e9f4","--section-soft-bg":"#edf3ff","--section-selected-bg":"#eaf1ff","--section-action-ink":"#285fc9","--section-info-ink":"#365d9c","--section-error-ink":"#a43a4c","--section-link-ink":"#2861d8"};
const sectionHeader=sectionCss.slice(0,sectionCss.indexOf("}"));
for(const [token,value] of Object.entries(sectionTokens)){
 assert.ok(sectionHeader.includes(token+":"+value+";"),token+" must be defined in the shared section scope");
 const css=sectionCss.slice(sectionCss.indexOf("}")+1);
 assert.ok(!css.includes(value),token+" must be consumed instead of hard-coded in shared core");
 assert.ok(css.includes("var("+token+")"),token+" must have a consumer");
 for(const path of ["marketplace/marketplace.css","clips/clips.css"]){
  const page=await readFile("assets/css/"+path,"utf8");
  assert.ok(!page.includes(value),path+": use the shared section palette for "+token);
 }
}
for(const path of ["clips.html","marketplace.html","settings.html","vatra-id.html"]){
 const html=await readFile(path,"utf8");
 assert.ok(html.includes("assets/css/shared/core.css"),path+": section token provider missing");
}
console.log("VATRA shared section design tokens verified.");

// Preserve deliberate vendor-specific rules. Group only adjacent identical rules
// with supported selectors, without moving their declarations in the cascade.
const feedCss=await readFile("assets/css/feed/feed.css","utf8");
const profileCss=await readFile("assets/css/profile/profile.css","utf8");
assert.ok(feedCss.includes(".ui-feed-reading-lane-001 > .feed-status,\nbody.feed-page:not(.profile-page):not(.community-page) .feed-top-controls > .ui-feed-reading-lane-001 > .feed-posts-section{"));
assert.ok(feedCss.includes('.vatra-auth-loading[hidden],\nbody.feed-page .vatra-route-skeleton[hidden],\nbody.feed-page > .vatra-auth-loading:not([data-loading-error="true"]) .vatra-auth-loading-content{'));
assert.ok(profileCss.includes(".vatra-profile-locked-heading-001,\nbody.profile-page .vatra-profile-locked-description-001{margin:0}"));
assert.ok(profileCss.includes(".profile-media-viewer.is-photo-deleted .profile-avatar-engagement,\nbody.profile-page .profile-media-viewer.is-photo-deleted .ui-profile-photo-footer-actions-001{opacity:.35;pointer-events:none}"));
console.log("VATRA shared declarations preserve individual selectors.");

const communityTokensCss=await readFile("assets/css/communities/communities.css","utf8");
const friendsTokensCss=await readFile("assets/css/friends/friends.css","utf8");
assert.ok(!communityTokensCss.includes("background:#eaf1ff")&&communityTokensCss.includes("background:var(--vatra-action-selected)"));
assert.ok(communityTokensCss.includes("border-radius:var(--vatra-card-radius)")&&friendsTokensCss.includes("border-radius:var(--vatra-card-radius)")&&friendsTokensCss.includes("border-radius:var(--vatra-control-radius)"));
console.log("VATRA social sections reuse shared design tokens.");
