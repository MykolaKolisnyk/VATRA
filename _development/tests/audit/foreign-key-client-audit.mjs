#!/usr/bin/env node
// Inventory captured from production metadata on 2026-12-01.
// Read-only scanner: does not modify source files, run SQL, or print file contents.
// Usage: node foreign-key-client-audit.mjs <VATRA> <VATRA-ADMIN> <VATRA-BETA>
// Supply clean, current checkouts of the deployed versions, not merely feature branches.
import {execFileSync} from "node:child_process";
import {readFileSync,lstatSync,realpathSync} from "node:fs";
import {resolve,basename} from "node:path";
const names = [
  "account_restrictions_vatra_id_fkey",
  "accounts_user_id_fkey",
  "admin_staff_user_id_fkey",
  "album_photo_likes_liker_id_fkey",
  "album_photo_likes_photo_id_fkey",
  "album_photos_album_id_fkey",
  "album_photos_owner_vatra_id_fkey",
  "avatar_photo_descriptions_owner_vatra_id_fkey",
  "avatar_photo_tags_created_by_fkey",
  "avatar_photo_tags_owner_vatra_id_fkey",
  "avatar_photo_tags_tagged_vatra_id_fkey",
  "browser_sessions_session_id_fkey",
  "communities_owner_id_fkey",
  "feed_posts_author_id_fkey",
  "feed_posts_author_vatra_id_fkey",
  "member_notifications_actor_vatra_id_fkey",
  "member_notifications_recipient_vatra_id_fkey",
  "photo_album_comments_album_id_fkey",
  "photo_album_comments_author_id_fkey",
  "photo_album_comments_author_vatra_id_fkey",
  "photo_album_comments_photo_album_fkey",
  "photo_albums_owner_vatra_id_fkey",
  "post_comments_person_post_fk",
  "post_likes_person_post_fk",
  "post_poll_counts_post_id_fkey",
  "post_poll_visible_choices_post_id_fkey",
  "post_poll_visible_choices_voter_vatra_id_fkey",
  "post_poll_votes_post_id_fkey",
  "post_poll_votes_voter_id_fkey",
  "post_poll_votes_voter_vatra_id_fkey",
  "post_saves_owner_vatra_id_fkey",
  "post_saves_person_post_fk",
  "profile_presence_vatra_id_fkey",
  "scheduled_feed_posts_author_id_fkey",
  "scheduled_feed_posts_author_vatra_id_fkey",
  "scheduled_feed_posts_published_post_id_fkey",
  "story_reactions_reactor_vatra_id_fkey",
  "story_reactions_story_id_fkey",
  "story_views_story_id_fkey",
  "story_views_viewer_vatra_id_fkey",
  "vatra_avatar_comment_likes_comment_id_fkey",
  "vatra_avatar_comments_author_id_fkey",
  "vatra_avatar_comments_author_vatra_id_fkey",
  "vatra_avatar_comments_owner_vatra_id_fkey",
  "vatra_avatar_likes_liker_id_fkey",
  "vatra_avatar_likes_owner_vatra_id_fkey",
  "vatra_blocks_blocked_vatra_id_fkey",
  "vatra_blocks_blocker_vatra_id_fkey",
  "vatra_community_follows_club_id_fkey",
  "vatra_community_follows_member_vatra_id_fkey",
  "vatra_community_posts_author_vatra_id_fkey",
  "vatra_community_posts_club_id_fkey",
  "vatra_directory_vatra_id_fkey",
  "vatra_friendships_recipient_id_fkey",
  "vatra_friendships_requester_id_fkey",
  "vatra_market_moderators_user_id_fkey",
  "vatra_market_suspensions_seller_vatra_id_fkey",
  "vatra_marketplace_listings_seller_id_fkey",
  "vatra_marketplace_listings_seller_vatra_id_fkey",
  "vatra_onboarding_done_vatra_id_fkey",
  "vatra_post_comment_likes_comment_id_fkey",
  "vatra_post_comments_author_vatra_id_fkey",
  "vatra_post_comments_parent_comment_id_fkey",
  "vatra_post_like_members_liker_vatra_id_fkey",
  "vatra_profile_details_vatra_id_fkey",
  "vatra_profile_gifts_recipient_vatra_id_fkey",
  "vatra_profile_media_vatra_id_fkey",
  "vatra_profile_preferences_vatra_id_fkey",
  "vatra_profile_reports_reporter_user_id_fkey",
  "vatra_profile_reports_target_vatra_id_fkey",
  "vatra_public_profiles_vatra_id_fkey",
  "vatra_stories_author_vatra_id_fkey",
  "verification_requests_vatra_id_fkey",
  "verified_accounts_vatra_id_fkey"
];
function findReferences(source,names){
 const hits=[]; const lookup=new Set(names);
 for (const [i,line] of source.split(/\r?\n/).entries()){
   const normalized=line.replace(/%21/gi,"!").replace(/%5f/gi,"_").replace(/\\u0021|\\x21/gi,"!").replace(/\\u005f|\\x5f/gi,"_");
   const identifiers=new Set(normalized.match(/[a-zA-Z_][a-zA-Z0-9_]*/g)||[]);
   for(const id of identifiers){if(lookup.has(id))hits.push({line:i+1,kind:"old-name",name:id});}
   for(const match of normalized.matchAll(/!([a-zA-Z_][\w-]*)/g)){
     if(match[1]==="inner"||match[1]==="left"||lookup.has(match[1]))continue;
     if(/(?:_fkey|_fk)$/.test(match[1]))hits.push({line:i+1,kind:"other-fk-hint",name:match[1]});
   }
 }
 return hits;
}
function selfTest(names){
 const n=names[0];const source=["x!"+n,"x%21"+n.replaceAll("_","%5F"),"x\\u0021"+n,"prefKey","x!inner","x!legacy_fkey","x"+n].join("\n");
 const hits=findReferences(source,names);
 const expected=["1:old-name","2:old-name","3:old-name","6:other-fk-hint"];
 if(JSON.stringify(hits.map(x=>x.line+":"+x.kind))!==JSON.stringify(expected))throw Error("Foreign-key scanner self-test failed");
 return expected.length;
}
if(process.argv[2]==="--self-test"){console.log(JSON.stringify({passed:selfTest(names)}));process.exit(0);}
const roots=process.argv.slice(2);
if(roots.length!==3||new Set(roots.map(x=>basename(resolve(x)).toLowerCase())).size!==3||
 !["vatra","vatra-admin","vatra-beta"].every(x=>roots.some(r=>basename(resolve(r)).toLowerCase()===x))){
 console.error("Provide all three checkout roots (VATRA, VATRA-ADMIN, VATRA-BETA).");process.exit(2);
}
const reports=[];
for(const root of roots){
 const cwd=realpathSync(root);
 const git=(args)=>execFileSync("git",args,{cwd,encoding:"utf8",maxBuffer:64*1024*1024});
 const actualRoot=realpathSync(git(["rev-parse","--show-toplevel"]).trim());
 if(actualRoot!==cwd)throw Error("Expected repository root: "+root);
 const status=git(["status","--porcelain","--untracked-files=no"]);
 const commit=git(["rev-parse","HEAD"]).trim();
 if(status.trim())throw Error("Tracked files are modified: "+root);
 const files=git(["ls-files","-z","--cached"]).split("\0").filter(Boolean);
 const report={repo:basename(cwd),commit,tracked:files.length,textFiles:0,binaryFiles:0,skipped:[],hits:[]};
 for(const path of new Set(files)){
   try{
     const full=resolve(cwd,path);
     const stat=lstatSync(full);
     if(!stat.isFile()||!realpathSync(full).startsWith(cwd+"/")){report.skipped.push({path,reason:"not-regular-file"});continue;}
     if(stat.size>64*1024*1024){report.skipped.push({path,reason:"over-size-limit"});continue;}
     const buffer=readFileSync(full);
     if(buffer.includes(0)){report.binaryFiles++;continue;}
     report.textFiles++;
     for(const hit of findReferences(buffer.toString("utf8"),names)){
       report.hits.push({path,...hit,historical:/^_development\/(?:supabase|tests)\//.test(path)});
     }
   }catch(error){report.skipped.push({path,reason:error.code||"read-failed"});}
 }
 reports.push(report);
}
const unresolved=reports.reduce((count,r)=>count+r.skipped.length+r.hits.filter(h=>!h.historical).length,0);
console.log(JSON.stringify({inventory:names.length,reports,unresolved,warning:"Static scan only. Review historical SQL, dynamic names, cached and externally deployed clients and API tests before renaming."},null,2));
process.exitCode=unresolved?1:0;
