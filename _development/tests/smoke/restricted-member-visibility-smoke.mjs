import {readFileSync} from "node:fs";
const mk=(tag,cls,value)=>({tag,cls,value,children:[],attrs:{},append(...a){this.children.push(...a)},setAttribute(k,v){this.attrs[k]=v}});
const ctx={officialKind:()=>false,make:mk,node:mk,t:x=>x,counterpart:()=> "42",accountStates:new Map([["42","blocked"]]),names:new Map([["42","SECRET NAME"]]),window:{VATRA_AVATAR:{fallback(el,state){el.state=state}}}};
function check(source,start,end,invoke){
 const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
 if(a<0||b<=a)throw Error("Missing renderer "+start);
 const row=new Function(...Object.keys(ctx),source.slice(a,b)+"\n"+invoke)(...Object.values(ctx));
 if(row.children.length!==1||row.children[0].state!=="blocked"||row.children[0].tag!=="span"||JSON.stringify(row).includes("SECRET")||JSON.stringify(row).includes("href"))throw Error("Restricted member leaked identity or actions: "+start);
}

const specs=[["assets/js/friends.js","function person(item,index){","function switchTo(mode){","person","return person({id:42},1);"],["assets/js/profile.js"," function personCard(member,compact){"," async function resolveFriendships(friendships){","personCard","return personCard({id:42,name:'SECRET NAME',state:'blocked',avatar:'SECRET PHOTO'},true);"],["assets/js/notifications.js","function createRow(record,name,index,onChange,photoUrl,accountState=null,form=null){","async function renderRows(","createRow","return createRow({id:'secret',actor_vatra_id:42,kind:'post_like'},'SECRET NAME',1,()=>{},'SECRET PHOTO','blocked');"]];
for(const [path,start,end,_name,call] of specs)check(readFileSync(path,"utf8"),start,end,call);
console.log("VATRA restricted member lists: no names, profile links or personal avatars.");
