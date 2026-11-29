import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(v:any,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const OWNER="dce2d514-964d-49be-b83d-45e6721b49a7";
const BASE="https://api.wavespeed.ai/api/v3";
const USD_EUR=0.9168, CREDITS_PER_EUR=140, MARKUP=1.50, RATE_480=0.03;
const isOwner=(id:string)=>id===OWNER;
const ownerCredits=(usd:number)=>Math.max(1,Math.round(usd*USD_EUR*CREDITS_PER_EUR));
const customerCredits=(seconds:number)=>Math.ceil(seconds*RATE_480*USD_EUR*CREDITS_PER_EUR*MARKUP);
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out({error:"Method not allowed."},405);
 try{
  const auth=req.headers.get("Authorization")||"",url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("MY_SERVICE_ROLE_KEY")!,key=Deno.env.get("WAVESPEED_API_KEY");
  if(!key)return out({error:"WaveSpeed is not configured in Supabase secrets."},503);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user}}=await userClient.auth.getUser();if(!user)return out({error:"Please sign in."},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const isForm=(req.headers.get("content-type")||"").includes("multipart/form-data");
  let body:any={},form:FormData|null=null;
  if(isForm){form=await req.formData();for(const k of ["action","mode","prompt","duration","ratio","songPath","resolution"])body[k]=form.get(k);}
  else body=await req.json();
  const action=String(body.action||"quote");
  if(action==="quote"){
   const duration=Number(body.duration),mode=String(body.mode||"music"),prompt=String(body.prompt||"").trim();
   if(![10,15,20,30,60,120,180,240].includes(duration))return out({error:"Choose 10, 15 or 30 seconds, or 1–4 minutes."},400);
   if(prompt.length<10||prompt.length>3000)return out({error:"Please provide a description from 10 to 3,000 characters."},400);
   if(!["music","music-prompt","dance-to-music","choreography"].includes(mode))return out({error:"Unsupported long-video mode."},400);
   const jobId=crypto.randomUUID(),assets:string[]=[];let audioPath="",audioBucket="",audioUrl="";
   const promptOnly=mode==="music-prompt";
   if(promptOnly){
    if(duration>30)return out({error:"Prompt-only WaveSpeed videos support up to 30 seconds. Enable the audio reference for longer videos."},400);
   }else{
    const uploaded=form?.get("musicFile");
    if(uploaded instanceof File&&uploaded.size){
     if(uploaded.size>128*1024*1024||!(/\.(mp3|wav|aac|m4a)$/i.test(uploaded.name)||["audio/mpeg","audio/mp3","audio/wav","audio/x-wav","audio/aac","audio/mp4","audio/x-m4a"].includes(uploaded.type)))return out({error:"Upload a valid MP3, WAV, AAC or M4A audio file under 128 MB."},400);
     audioBucket="dance-studio-references";audioPath=user.id+"/wavespeed-mv/"+jobId+"-audio.mp3";
     const {error}=await admin.storage.from(audioBucket).upload(audioPath,await uploaded.arrayBuffer(),{contentType:uploaded.type||"audio/mpeg",upsert:false});if(error)throw error;assets.push(audioPath);
    }else{
     audioBucket="user-songs";audioPath=String(body.songPath||"");
     if(!audioPath.startsWith(user.id+"/")||audioPath.includes("..")||! /\.(mp3|wav|aac|m4a)$/i.test(audioPath))return out({error:"Choose a valid saved song."},400);
    }
    const {data:audioSigned,error:audioErr}=await admin.storage.from(audioBucket).createSignedUrl(audioPath,86400);
    if(audioErr||!audioSigned?.signedUrl)throw new Error("Could not prepare the audio securely.");
    audioUrl=audioSigned.signedUrl;
   }
   const imageUrls:string[]=[];
   if(form){const imgs=[...form.getAll("referenceImage"),...form.getAll("referenceImage0"),...form.getAll("referenceImage1"),...form.getAll("referenceImage2")].filter(x=>x instanceof File&&x.size) as File[];
    if(imgs.length>3)return out({error:"Upload no more than three reference images."},400);
    for(let i=0;i<imgs.length;i++){const f=imgs[i];if(f.size>10*1024*1024||!["image/jpeg","image/png","image/webp"].includes(f.type))return out({error:"Reference images must be JPG, PNG or WEBP and under 10 MB."},400);
     const ext=f.type==="image/jpeg"?"jpg":f.type==="image/png"?"png":"webp",path=user.id+"/wavespeed-mv/"+jobId+"-image-"+i+"."+ext;
     const {error}=await admin.storage.from("dance-studio-references").upload(path,await f.arrayBuffer(),{contentType:f.type,upsert:false});if(error)throw error;assets.push(path);
     const {data:img,error:ie}=await admin.storage.from("dance-studio-references").createSignedUrl(path,86400);if(ie||!img?.signedUrl)throw new Error("Could not prepare a reference image.");imageUrls.push(img.signedUrl);
    }
   }
   const owner=isOwner(user.id),rate=promptOnly?0.045:RATE_480,providerUsd=duration*rate,credits=owner?ownerCredits(providerUsd):Math.ceil(providerUsd*USD_EUR*CREDITS_PER_EUR*MARKUP);
   const stored={audioPath,audioBucket,assets,providerUsd,mode,promptOnly,ratio:body.ratio==="9:16"?"9:16":"16:9",resolution:"480p",prompt,audioUrl,imageUrls};
   const {data:job,error:insertError}=await admin.from("video_generations").insert({id:jobId,user_id:user.id,provider_task_id:"wavespeed-mv-quote:"+jobId,prompt:JSON.stringify(stored),model:"wavespeed_music_video",duration,status:"QUOTED",credits_charged:credits}).select("id").single();
   if(insertError||!job)throw new Error("Could not save your WaveSpeed price quote.");
   return out({success:true,generationId:jobId,duration,credits,owner,resolution:"480p",...(owner?{providerCostUsd:providerUsd}:{})});
  }
  if(action==="purchase"){
   const id=String(body.generationId||"");
   const {data:job,error}=await admin.from("video_generations").select("*").eq("id",id).eq("user_id",user.id).eq("model","wavespeed_music_video").maybeSingle();
   if(error||!job)return out({error:"Price quote not found."},404);
   if(job.status!=="QUOTED")return out({error:"This quote has already been used."},409);
   let stored:any;try{stored=JSON.parse(job.prompt)}catch{return out({error:"Saved quote is invalid."},500);}
   const credits=Number(job.credits_charged||0);
   {const {data:debited,error:de}=await admin.rpc("debit_video_credits",{p_job_id:id});if(de||debited!==true)return out({error:"Not enough LANE credits.",requiredCredits:credits},402);}
   await admin.from("video_generations").update({status:"SUBMITTING",updated_at:new Date().toISOString()}).eq("id",id).eq("status","QUOTED");
   const payload:any=stored.promptOnly?{prompt:stored.prompt,aspect_ratio:stored.ratio,resolution:stored.resolution,duration:Number(job.duration),enable_prompt_expansion:false,generate_audio:false}:{audio:stored.audioUrl,prompt:stored.prompt,aspect_ratio:stored.ratio,resolution:stored.resolution};if(!stored.promptOnly&&stored.imageUrls?.length)payload.images=stored.imageUrls;
   let response:Response;try{response=await fetch(BASE+(stored.promptOnly?"/alibaba/wan-3.0/text-to-video":"/wavespeed-ai/music-video-generator"),{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(payload)});}
   catch(e){await admin.from("video_generations").update({status:"SUBMISSION_UNKNOWN",error_message:"WaveSpeed submission outcome unknown. Check provider history before retrying."}).eq("id",id);return out({error:"WaveSpeed connection outcome is unknown. Do not submit again; contact support with generation ID "+id,generationId:id},502);}
   const raw=await response.text();let env:any={};try{env=JSON.parse(raw)}catch{env={message:raw}}const task=env.data||env,pid=task.id;
   if(!response.ok||!pid){const msg=String(task.error||env.message||env.error||"WaveSpeed rejected the request.").slice(0,1200);let refunded=false;{const {data}=await admin.rpc("refund_video_credits",{p_job_id:id});refunded=data===true;}
    await admin.from("video_generations").update({status:"FAILED",error_message:msg,refunded,updated_at:new Date().toISOString()}).eq("id",id);return out({error:"WaveSpeed: "+msg,refunded},502);}
   await admin.from("video_generations").update({provider_task_id:pid,status:String(task.status||"PROCESSING").toUpperCase(),updated_at:new Date().toISOString()}).eq("id",id);
   if(isOwner(user.id))await admin.from("owner_api_costs").insert({user_id:user.id,service:stored.promptOnly?"prompt_only_music_video":"long_music_video",provider:"WaveSpeed",model:stored.promptOnly?"alibaba/wan-3.0/text-to-video":"music-video-generator",amount_usd:stored.providerUsd,usd_to_eur:USD_EUR,amount_eur:stored.providerUsd*USD_EUR,credits_charged:credits,generation_id:id,duration_seconds:job.duration,metadata:{publishedRateUsdPerSecond:RATE_480,laneMarkupPercent:0,costSource:"published_rate_estimate"}});
   return out({success:true,generationId:id,taskId:pid,creditsUsed:credits,status:"PROCESSING"});
  }
  if(action==="status"){
   const id=String(body.generationId||"");const {data:job,error}=await admin.from("video_generations").select("*").eq("id",id).eq("user_id",user.id).eq("model","wavespeed_music_video").maybeSingle();
   if(error||!job)return out({error:"Generation not found."},404);
   if(job.storage_path){const {data}=await admin.storage.from("generated-videos").createSignedUrl(job.storage_path,3600);return out({success:true,status:"SUCCEEDED",videoUrl:data?.signedUrl||null,generationId:id});}
   if(job.status==="FAILED")return out({success:false,status:"FAILED",error:job.error_message||"WaveSpeed generation failed.",refunded:job.refunded===true});
   if(!job.provider_task_id||job.provider_task_id.startsWith("wavespeed-mv-quote:"))return out({success:true,status:job.status,generationId:id});
   const pr=await fetch(BASE+"/predictions/"+encodeURIComponent(job.provider_task_id)+"/result",{headers:{Authorization:"Bearer "+key}});
   const raw=await pr.text();let env:any={};try{env=JSON.parse(raw)}catch{env={message:raw}}if(!pr.ok)return out({error:env.message||"Could not check WaveSpeed status."},502);
   const task=env.data||env,state=String(task.status||"processing").toLowerCase();
   if(state==="completed"){
    const videoUrl=(task.outputs||[]).find((x:any)=>typeof x==="string")||task.output||task.video_url;if(!videoUrl)throw new Error("WaveSpeed completed without a video URL.");
    const file=await fetch(videoUrl);if(!file.ok)throw new Error("Could not download the generated video.");
    const path=user.id+"/wavespeed-mv/"+id+".mp4";const {error:up}=await admin.storage.from("generated-videos").upload(path,await file.arrayBuffer(),{contentType:"video/mp4",upsert:true});if(up)throw up;
    await admin.from("video_generations").update({status:"SUCCEEDED",storage_path:path,output_url:null,updated_at:new Date().toISOString()}).eq("id",id);
    const {data:signed}=await admin.storage.from("generated-videos").createSignedUrl(path,3600);
    for(const asset of (JSON.parse(job.prompt||"{}").assets||[])){await admin.storage.from("dance-studio-references").remove([asset]);}
    return out({success:true,status:"SUCCEEDED",videoUrl:signed?.signedUrl,generationId:id});
   }
   if(["failed","cancelled","timeout","deleted"].includes(state)){let refunded=false;{const {data}=await admin.rpc("refund_video_credits",{p_job_id:id});refunded=data===true;}
    await admin.from("video_generations").update({status:"FAILED",error_message:String(task.error||task.message||"WaveSpeed generation failed."),refunded,updated_at:new Date().toISOString()}).eq("id",id);
    return out({success:false,status:"FAILED",error:"WaveSpeed generation failed. "+(refunded?"Credits refunded.":"Refund pending review."),refunded});}
   return out({success:true,status:"PROCESSING",generationId:id});
  }
  return out({error:"Unsupported action."},400);
 }catch(e){console.error("WaveSpeed music video error",e);return out({error:e instanceof Error?e.message:"Unexpected generation error."},500);}
});