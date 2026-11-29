import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(v:any,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const OWNER="dce2d514-964d-49be-b83d-45e6721b49a7";
const OMN_USD_PER_CREDIT=0.002943; // Starter package incl. published 3% platform fee
const USD_EUR=0.9168, LANE_CREDITS_PER_EUR=140, MARKUP=1.30;
const laneCredits=(omnCredits:number)=>Math.max(1,Math.ceil(omnCredits*OMN_USD_PER_CREDIT*USD_EUR*LANE_CREDITS_PER_EUR*MARKUP));
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out({error:"Method not allowed."},405);
 try{
  const auth=req.headers.get("Authorization")||"",url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,key=Deno.env.get("OMNAPI_API_KEY");
  if(!key)return out({error:"OmnAPI is not configured. Add OMNAPI_API_KEY to Supabase Edge Function secrets."},503);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user}}=await userClient.auth.getUser();if(!user)return out({error:"Please sign in."},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const isForm=(req.headers.get("content-type")||"").includes("multipart/form-data");
  let body:any={},form:FormData|null=null;
  if(isForm){form=await req.formData();for(const k of ["action","mode","prompt","duration","ratio","songPath","resolution","title"])body[k]=form.get(k);}
  else body=await req.json();
  const action=String(body.action||"quote");
  if(action==="quote"){
   const duration=Number(body.duration);
   if(!Number.isFinite(duration)||duration<10||duration>600)return out({error:"OmnAPI supports audio selections from 10 to 600 seconds."},400);
   const mode=String(body.mode||"music");
   const prompt=String(body.prompt||"").trim();
   if(prompt.length<10||prompt.length>3000)return out({error:"Please provide a creative direction between 10 and 3,000 characters."},400);
   const ratio=body.ratio==="9:16"?"9:16":"16:9";
   const resolution=["480p","768p","1080p","1440p"].includes(String(body.resolution))?String(body.resolution):"480p";
   const jobId=crypto.randomUUID(),assets:string[]=[];
   let audioPath="",audioUrl="";
   if(form && form.get("musicFile") instanceof File){
    const f=form.get("musicFile") as File;
    if(f.size<512||f.size>128*1024*1024)return out({error:"Audio must be a valid MP3/WAV/AAC/M4A file under 128 MB."},400);
    if(!["audio/mpeg","audio/mp3","audio/wav","audio/x-wav","audio/aac","audio/mp4","audio/x-m4a"].includes(f.type)&&! /\.(mp3|wav|aac|m4a)$/i.test(f.name))return out({error:"Unsupported audio format."},400);
    audioPath=user.id+"/omn-mv/"+jobId+"-audio.mp3";
    const {error}=await admin.storage.from("dance-studio-references").upload(audioPath,await f.arrayBuffer(),{contentType:f.type||"audio/mpeg",upsert:false});
    if(error)throw error;assets.push(audioPath);
   }else{
    audioPath=String(body.songPath||"");
    if(!audioPath.startsWith(user.id+"/")||audioPath.includes("..")||!audioPath.endsWith(".mp3"))return out({error:"Select a valid MP3 from your saved music library."},400);
   }
   const audioBucket=form?"dance-studio-references":"user-songs";
   const {data:signedAudio,error:signAudio}=await admin.storage.from(audioBucket).createSignedUrl(audioPath,604800);
   if(signAudio||!signedAudio?.signedUrl)throw new Error("Could not create a secure audio URL.");
   audioUrl=signedAudio.signedUrl;
   const refs:any={};
   const imageFiles=form?[...form.getAll("referenceImage"),...form.getAll("referenceImage0"),...form.getAll("referenceImage1"),...form.getAll("referenceImage2")].filter(x=>x instanceof File&&x.size) as File[]:[];
   if(imageFiles.length>4)return out({error:"Upload no more than four reference images."},400);
   const imageUrls:string[]=[];
   for(let i=0;i<imageFiles.length;i++){
    const f=imageFiles[i];if(f.size>10*1024*1024||!["image/jpeg","image/png","image/webp"].includes(f.type))return out({error:"Reference images must be JPG, PNG or WEBP and no larger than 10 MB."},400);
    const path=user.id+"/omn-mv/"+jobId+"-image-"+i+"."+({ "image/jpeg":"jpg","image/png":"png","image/webp":"webp"} as any)[f.type];
    const {error}=await admin.storage.from("dance-studio-references").upload(path,await f.arrayBuffer(),{contentType:f.type,upsert:false});if(error)throw error;assets.push(path);
    const {data:signed,error:se}=await admin.storage.from("dance-studio-references").createSignedUrl(path,604800);if(se||!signed?.signedUrl)throw new Error("Could not sign reference image.");
    imageUrls.push(signed.signedUrl);
   }
   if(mode==="choreography"&&!imageUrls.length)return out({error:"Upload the dancer reference photo before requesting choreography."},400);
   const creativeMode="auto";
   const spec:any={source:{type:"audio_url",url:audioUrl,range:{startSec:0,endSec:duration}},creative:{mode:creativeMode,people:"auto",brief:prompt,style:"Cinematic music video, expressive full-body performance, dynamic camera movement, polished professional color grading."},output:{resolution,aspectRatio:ratio},captions:{mode:"auto",required:false}};
   if(imageUrls.length){refs.performer={imageUrl:imageUrls[0],description:mode==="choreography"?"Use this person as the main dancer and maintain their visual identity throughout the music video.":"Main performer in the music video."};if(imageUrls.length>1)refs.styles=imageUrls.slice(1,4);spec.references=refs;}
   const q=await fetch("https://api.omnapi.com/api/v2/mv/quotes",{method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json"},body:JSON.stringify(spec)});
   const qt=await q.json();if(!q.ok||!qt.id||!qt.price?.credits) return out({error:qt.error?.message||qt.message||"OmnAPI could not quote this audio. Check the track length and file URL."},502);
   const providerCredits=Number(qt.price.credits),credits=isOwner(user.id)?0:laneCredits(providerCredits);
   const stored={spec,assets,audioBucket,providerCredits,quoteExpiresAt:qt.expiresAt,mode,resolution,ratio};
   const {data:job,error:insertError}=await admin.from("video_generations").insert({id:jobId,user_id:user.id,provider_task_id:"omn-quote:"+qt.id,prompt:JSON.stringify(stored),model:"omn_music_video",duration:Math.round(Number(qt.price.billableSeconds||duration)),status:"QUOTED",credits_charged:credits}).select("id").single();
   if(insertError||!job)throw new Error("Could not save your OmnAPI quote.");
   return out({success:true,generationId:jobId,quoteId:qt.id,providerCredits,credits,markupPercent:30,billableSeconds:qt.price.billableSeconds,expiresAt:qt.expiresAt,resolution,owner:isOwner(user.id),estimatedUsd:providerCredits*OMN_USD_PER_CREDIT,customerUsd:providerCredits*OMN_USD_PER_CREDIT*MARKUP});
  }
  if(action==="purchase"){
   const generationId=String(body.generationId||"");
   const {data:job,error}=await admin.from("video_generations").select("*").eq("id",generationId).eq("user_id",user.id).eq("model","omn_music_video").maybeSingle();
   if(error||!job)return out({error:"Quote not found."},404);
   if(job.status!=="QUOTED")return out({error:"This quote has already been used or is no longer available."},409);
   let stored:any;try{stored=JSON.parse(job.prompt);}catch{return out({error:"Saved quote data is invalid."},500);}
   if(new Date(stored.quoteExpiresAt).getTime()<=Date.now())return out({error:"This quote has expired. Request a fresh quote."},409);
   const providerCredits=Number(stored.providerCredits),credits=isOwner(user.id)?0:Number(job.credits_charged||0);
   if(!isOwner(user.id)){
    const {data:debited,error:debitError}=await admin.rpc("debit_video_credits",{p_job_id:generationId});
    if(debitError||debited!==true)return out({error:"Not enough LANE credits.",requiredCredits:credits},402);
   }
   const idem="lane-omn-"+generationId;
   const buy=await fetch("https://api.omnapi.com/api/v2/mv/videos",{method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json","Idempotency-Key":idem},body:JSON.stringify({quoteId:job.provider_task_id.replace("omn-quote:" ,""),maxCredits:providerCredits})});
   const result=await buy.json();
   if(!buy.ok||!result.id){
    if(!isOwner(user.id))await admin.rpc("refund_video_credits",{p_job_id:generationId});
    await admin.from("video_generations").update({status:"FAILED",refunded:!isOwner(user.id),error_message:String(result.error?.message||result.message||"OmnAPI rejected the purchase.").slice(0,1500),updated_at:new Date().toISOString()}).eq("id",generationId);
    return out({error:result.error?.message||result.message||"OmnAPI purchase failed. LANE credits have been refunded."},502);
   }
   await admin.from("video_generations").update({provider_task_id:String(result.id),status:String(result.status||"QUEUED").toUpperCase(),updated_at:new Date().toISOString()}).eq("id",generationId);
   if(isOwner(user.id)){const eur=providerCredits*OMN_USD_PER_CREDIT*USD_EUR;await admin.from("owner_api_costs").insert({user_id:user.id,service:"music_video_generation",provider:"OmnAPI",model:"omn_music_video",amount_usd:providerCredits*OMN_USD_PER_CREDIT,usd_to_eur:USD_EUR,amount_eur:eur,credits_charged:0,generation_id:generationId,duration_seconds:job.duration,metadata:{omnCredits:providerCredits,laneMarkupPercent:30,customerChargeFactor:1.3}});}
   return out({success:true,generationId,taskId:result.id,status:result.status||"queued",creditsUsed:credits,providerCredits});
  }
  if(action==="status"){
   const generationId=String(body.generationId||"");
   const {data:job,error}=await admin.from("video_generations").select("*").eq("id",generationId).eq("user_id",user.id).eq("model","omn_music_video").maybeSingle();
   if(error||!job)return out({error:"Generation not found."},404);
   if(job.storage_path){const {data}=await admin.storage.from("generated-videos").createSignedUrl(job.storage_path,3600);return out({success:true,status:"SUCCEEDED",videoUrl:data?.signedUrl||null,generationId});}
   if(job.status==="QUOTED")return out({success:true,status:"QUOTED",generationId});
   const task=await fetch("https://api.omnapi.com/api/v2/mv/videos/"+encodeURIComponent(job.provider_task_id),{headers:{"x-api-key":key}});
   const t=await task.json();if(!task.ok)return out({error:t.error?.message||"Could not read OmnAPI task."},502);
   const state=String(t.status||"").toLowerCase();
   if(state==="completed"){
    const fr=await fetch("https://api.omnapi.com/api/v2/mv/videos/"+encodeURIComponent(job.provider_task_id)+"/file",{headers:{"x-api-key":key}});
    const fileInfo=await fr.json();if(!fr.ok||!fileInfo.url)return out({success:true,status:"PROCESSING",progress:t.progress||95,generationId});
    const media=await fetch(fileInfo.url);if(!media.ok)throw new Error("OmnAPI video download failed.");
    const path=user.id+"/omn-mv/"+generationId+".mp4";
    const {error:up}=await admin.storage.from("generated-videos").upload(path,await media.arrayBuffer(),{contentType:"video/mp4",upsert:true});if(up)throw up;
    await admin.from("video_generations").update({status:"SUCCEEDED",storage_path:path,output_url:null,updated_at:new Date().toISOString()}).eq("id",generationId);
    const {data:signed}=await admin.storage.from("generated-videos").createSignedUrl(path,3600);
    return out({success:true,status:"SUCCEEDED",videoUrl:signed?.signedUrl,generationId});
   }
   if(["failed","cancelled","deleted"].includes(state)){
    const providerTotal=Number(t.price?.credits||0),refunded=Number(t.price?.refundedCredits||0);
    let localRefund=false;if(!isOwner(user.id)&&providerTotal>0&&refunded>=providerTotal){const {data}=await admin.rpc("refund_video_credits",{p_job_id:generationId});localRefund=data===true;}
    await admin.from("video_generations").update({status:"FAILED",error_message:String(t.failure?.message||"OmnAPI generation "+state).slice(0,1500),refunded:localRefund,updated_at:new Date().toISOString()}).eq("id",generationId);
    return out({success:false,status:"FAILED",error:t.failure?.message||"OmnAPI generation "+state,refunded:localRefund,providerRefundConfirmed:refunded>=providerTotal});
   }
   return out({success:true,status:"PROCESSING",progress:Number(t.progress||0),stage:t.stage||state,generationId});
  }
  return out({error:"Unknown action."},400);
 }catch(e){console.error("Omn Music Video error",e);return out({error:e instanceof Error?e.message:"Unexpected server error."},500);}
});