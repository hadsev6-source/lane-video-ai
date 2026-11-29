import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const OWNER="dce2d514-964d-49be-b83d-45e6721b49a7",FX=0.9168,CPE=140;
const HEYGEN_RATE_480P_REFERENCE=0.035;
const CUSTOMER_LEGACY_RATE=0.03,MARKUP=1.5;
const isOwner=(id:string)=>id===OWNER;
const ownerCredits=(usd:number)=>Math.max(1,Math.round(usd*FX*CPE));
const customerCredits=(usd:number)=>Math.ceil(usd*FX*CPE*MARKUP);
async function heygenStatus(key:string,id:string){
 const r=await fetch("https://api.heygen.com/v3/models/videos/"+encodeURIComponent(id),{headers:{"x-api-key":key}});
 const env=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error("HeyGen status lookup failed ("+r.status+").");
 return env.data||env;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out({error:"Method not allowed."},405);
 let generationId="";
 try{
  const auth=req.headers.get("Authorization")||"",url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("MY_SERVICE_ROLE_KEY")!,key=Deno.env.get("HEYGEN_API_KEY");
  if(!key)return out({error:"HeyGen is not configured in Supabase Secrets (HEYGEN_API_KEY)."},503);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user}}=await userClient.auth.getUser();if(!user)return out({error:"Please sign in."},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json().catch(()=>({})),action=String(body.action||"start");
  if(action==="status"){
   const id=String(body.generationId||"");
   const {data:job,error}=await admin.from("video_generations").select("*").eq("id",id).eq("user_id",user.id).eq("model","heygen-reference-music-video").maybeSingle();
   if(error||!job)return out({error:"Generation not found."},404);
   if(job.storage_path){const {data}=await admin.storage.from("generated-videos").createSignedUrl(job.storage_path,3600);return out({success:true,status:"SUCCEEDED",videoUrl:data?.signedUrl||null,output:data?.signedUrl||null,generationId:id});}
   if(job.status==="FAILED")return out({success:false,status:"FAILED",error:job.error_message||"HeyGen generation failed.",refunded:job.refunded===true});
   const videoId=String(job.provider_task_id||"");
   if(!videoId||videoId.startsWith("pending-"))return out({success:true,status:job.status||"SUBMITTING",generationId:id});
   const task=await heygenStatus(key,videoId),state=String(task.status||"processing").toLowerCase();
   if(state==="completed"||state==="succeeded"){
    const remote=String(task.video_url||task.url||"");
    if(!remote.startsWith("https://"))return out({error:"HeyGen completed without a usable video URL."},502);
    const media=await fetch(remote);if(!media.ok)return out({error:"Video is ready but could not be downloaded yet."},502);
    const path=user.id+"/music-video/"+id+".mp4",bytes=await media.arrayBuffer();
    const {error:up}=await admin.storage.from("generated-videos").upload(path,bytes,{contentType:"video/mp4",upsert:true});if(up)throw up;
    const {error:save}=await admin.from("video_generations").update({status:"SUCCEEDED",storage_path:path,output_url:null,error_message:null,updated_at:new Date().toISOString()}).eq("id",id).eq("user_id",user.id);if(save)throw save;
    if(isOwner(user.id)){
     const usd=Number(job.duration||0)*HEYGEN_RATE_480P_REFERENCE;
     await admin.from("owner_api_costs").upsert({user_id:user.id,service:"music_video_generation",provider:"HeyGen",model:"heygen-video-1/reference-to-video/480p",amount_usd:usd,usd_to_eur:FX,amount_eur:usd*FX,credits_charged:ownerCredits(usd),generation_id:id,duration_seconds:job.duration,metadata:{costSource:"configured_rate_estimate",resolution:"480p",mode:"reference_to_video",audioReference:true,configuredRateUsdPerSecond:HEYGEN_RATE_480P_REFERENCE}},{onConflict:"user_id,service,generation_id"});
    }
    const {data:signed}=await admin.storage.from("generated-videos").createSignedUrl(path,3600);
    const audioPath=String(job.prompt||"").match(/"uploadedAudioPath":"([^"]+)"/)?.[1],imagePath=String(job.prompt||"").match(/"uploadedImagePath":"([^"]+)"/)?.[1];
    if(audioPath)await admin.storage.from("user-songs").remove([audioPath]);if(imagePath)await admin.storage.from("user-songs").remove([imagePath]);
    return out({success:true,status:"SUCCEEDED",videoUrl:signed?.signedUrl||null,output:signed?.signedUrl||null,generationId:id});
   }
   if(["failed","cancelled","canceled","error"].includes(state)){
    const {data:refund}=await admin.rpc("refund_video_credits",{p_job_id:id});
    await admin.from("video_generations").update({status:state.startsWith("cancel")?"CANCELED":"FAILED",error_message:String(task.error||task.message||"HeyGen generation failed."),refunded:refund===true,updated_at:new Date().toISOString()}).eq("id",id);
    const audioPath=String(job.prompt||"").match(/"uploadedAudioPath":"([^"]+)"/)?.[1],imagePath=String(job.prompt||"").match(/"uploadedImagePath":"([^"]+)"/)?.[1];
    if(audioPath)await admin.storage.from("user-songs").remove([audioPath]);if(imagePath)await admin.storage.from("user-songs").remove([imagePath]);
    return out({success:false,status:"FAILED",error:String(task.error||task.message||"HeyGen generation failed."),refunded:refund===true});
   }
   const normalized=state.toUpperCase();await admin.from("video_generations").update({status:normalized,updated_at:new Date().toISOString()}).eq("id",id).neq("status","SUCCEEDED");
   return out({success:true,status:normalized,generationId:id});
  }
  const prompt=typeof body.promptText==="string"?body.promptText.trim():"",duration=Number(body.duration),songPath=typeof body.songPath==="string"?body.songPath:"",imagePath=typeof body.imagePath==="string"?body.imagePath:"",ratio=body.ratio==="landscape"?"16:9":"9:16";
  if(prompt.length<10||prompt.length>3000)return out({error:"Visual description must be 10–3,000 characters."},400);
  if(![5,10,15].includes(duration))return out({error:"HeyGen Video 1 Reference-to-Video supports 5, 10 or 15 seconds per generation. A single 30-second clip is not supported in this mode."},400);
  if(!songPath.startsWith(user.id+"/.lane_mv_clip_")||!songPath.endsWith(".mp3")||songPath.includes(".."))return out({error:"Invalid selected MP3 excerpt."},400);
  const {data:audio,error:audioError}=await admin.storage.from("user-songs").download(songPath);
  if(audioError||!audio||audio.size<512||audio.size>15*1024*1024)return out({error:"Selected MP3 excerpt could not be found or is too large."},400);
  const {data:audioSigned,error:audioSignError}=await admin.storage.from("user-songs").createSignedUrl(songPath,3600);
  if(audioSignError||!audioSigned?.signedUrl)return out({error:"Could not prepare the MP3 securely."},500);
  let imageSignedUrl="";
  if(imagePath){
   if(!imagePath.startsWith(user.id+"/.lane_mv_image_")||imagePath.includes(".."))return out({error:"Invalid performer image."},400);
   const {data:imageFile,error:imageError}=await admin.storage.from("user-songs").download(imagePath);
   if(imageError||!imageFile||imageFile.size>10*1024*1024||!["image/jpeg","image/png","image/webp"].includes(imageFile.type))return out({error:"Upload a JPG, PNG or WEBP image under 10 MB."},400);
   const {data:signed,error}=await admin.storage.from("user-songs").createSignedUrl(imagePath,3600);if(error||!signed?.signedUrl)return out({error:"Could not prepare the performer image."},500);imageSignedUrl=signed.signedUrl;
  }
  const owner=isOwner(user.id),providerUsd=duration*HEYGEN_RATE_480P_REFERENCE,credits=owner?ownerCredits(providerUsd):customerCredits(duration*CUSTOMER_LEGACY_RATE);
  const id=crypto.randomUUID();generationId=id;
  const jobPrompt=JSON.stringify({visualPrompt:prompt,uploadedAudioPath:songPath,uploadedImagePath:imagePath||"",provider:"HeyGen",mode:"reference_to_video"});
  const {error:insert}=await admin.from("video_generations").insert({id,user_id:user.id,provider_task_id:"pending-"+id,prompt:jobPrompt,model:"heygen-reference-music-video",duration,status:"SUBMITTING",credits_charged:credits});
  if(insert)throw insert;
  const {data:debited,error:debitError}=await admin.rpc("debit_video_credits",{p_job_id:id});
  if(debitError||debited!==true){await admin.from("video_generations").delete().eq("id",id);return out({error:"Not enough LANE credits.",requiredCredits:credits},402);}
  const payload:any={model:"heygen-video-1",mode:"reference_to_video",prompt:prompt+" Create a cinematic music video that follows the supplied audio track. Synchronize the visual rhythm, scene changes and performance energy to the music. Do not generate subtitles or unrelated text.",duration,resolution:"480p",aspect_ratio:ratio,reference_audio:[{url:audioSigned.signedUrl}]};
  if(imageSignedUrl)payload.reference_images=[{url:imageSignedUrl}];
  let response:Response;
  try{response=await fetch("https://api.heygen.com/v3/models/videos",{method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json"},body:JSON.stringify(payload)});}
  catch{const msg="HeyGen submission outcome is unknown. Check the generation history before retrying.";await admin.from("video_generations").update({status:"SUBMISSION_UNKNOWN",error_message:msg}).eq("id",id);return out({error:msg,generationId:id,refunded:false},502);}
  const env=await response.json().catch(()=>({})),task=env.data||env,videoId=String(task.video_id||task.id||env.video_id||"");
  if(!response.ok||!videoId){
   const msg=String(task.error||task.message||env.message||"HeyGen rejected the music video request.").slice(0,1000);
   const {data:refund}=await admin.rpc("refund_video_credits",{p_job_id:id});
   await admin.from("video_generations").update({status:"FAILED",error_message:msg,refunded:refund===true}).eq("id",id);
   if(songPath)await admin.storage.from("user-songs").remove([songPath]);if(imagePath)await admin.storage.from("user-songs").remove([imagePath]);
   return out({error:msg,refunded:refund===true},502);
  }
  await admin.from("video_generations").update({provider_task_id:videoId,status:String(task.status||"PROCESSING").toUpperCase(),owner_provider_cost_usd:providerUsd,updated_at:new Date().toISOString()}).eq("id",id);
  return out({success:true,generationId:id,taskId:videoId,model:"heygen-video-1/reference-to-video",duration,creditsUsed:credits,resolution:"480p",providerCostUsd:providerUsd});
 }catch(e){console.error("HeyGen music video error:",e);return out({error:e instanceof Error?e.message:"Unexpected server error.",generationId:generationId||undefined},500);}
});