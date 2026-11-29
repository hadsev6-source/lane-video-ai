import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(x:any,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const OUTPUT_BUCKET="generated-videos", REFERENCE_BUCKET="dance-studio-references", BASE="https://api.wavespeed.ai/api/v3";
const OWNER_USER_ID="dce2d514-964d-49be-b83d-45e6721b49a7";
const OWNER_CREDITS_PER_EUR=140, OWNER_USD_TO_EUR=0.9168;
const isOwner=(id:string)=>id===OWNER_USER_ID;
const ownerCredits=(usd:number)=>Math.max(1,Math.ceil(usd*Number(Deno.env.get("OWNER_USD_TO_EUR")||OWNER_USD_TO_EUR)*OWNER_CREDITS_PER_EUR));
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return out({error:"Method not allowed"},405);
 try{
  const auth=req.headers.get("Authorization")||"";
  const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("MY_SERVICE_ROLE_KEY")!, key=Deno.env.get("WAVESPEED_API_KEY");
  if(!key) return out({error:"WaveSpeed is not configured."},500);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user}}=await userClient.auth.getUser(); if(!user) return out({error:"Please sign in."},401);
  const admin=createClient(url,service);
  const bodyType=req.headers.get("content-type")||"";
  let form:FormData|null=null, body:any={};
  if(bodyType.includes("multipart/form-data")){form=await req.formData();body=Object.fromEntries(["action","generationId","prompt","duration","ratio","location","cast","dancers","outfits","danceStyle","choreography","energy","genre","bpm","lyrics","musicPrompt","videoDirection","resolution","simpleMode"].map(k=>[k,form!.get(k)]));}
  else body=await req.json();
  if(body.action==="status"){
   const {data:job,error}=await admin.from("video_generations").select("*").eq("id",body.generationId).eq("user_id",user.id).maybeSingle();
   if(error||!job) return out({error:"Generation not found."},404);
   if(job.storage_path){const {data}=await admin.storage.from(OUTPUT_BUCKET).createSignedUrl(job.storage_path,3600);return out({success:true,status:"SUCCEEDED",videoUrl:data?.signedUrl||null,generationId:job.id});}
   const pid=job.provider_task_id;
   const pr=await fetch(`${BASE}/predictions/${pid}/result`,{headers:{Authorization:`Bearer ${key}`}});
   const envelope=await pr.json(), result=envelope.data||envelope, status=String(result.status||"processing").toLowerCase();
   if(status==="completed"||status==="succeeded"){
    const videoUrl=(result.outputs||[])[0]||result.output||result.video_url;
    if(!videoUrl) return out({error:"Provider completed without a video URL.",status:"FAILED"},502);
    const file=await fetch(videoUrl); if(!file.ok) throw new Error("Could not download generated video.");
    const path=`${user.id}/dance-studio/${job.id}.mp4`;
    const {error:upErr}=await admin.storage.from(OUTPUT_BUCKET).upload(path,await file.arrayBuffer(),{contentType:"video/mp4",upsert:true});
    if(upErr) throw upErr;
    await admin.from("video_generations").update({status:"SUCCEEDED",storage_path:path,output_url:null,updated_at:new Date().toISOString()}).eq("id",job.id);
    const {data:signed}=await admin.storage.from(OUTPUT_BUCKET).createSignedUrl(path,3600);
    return out({success:true,status:"SUCCEEDED",videoUrl:signed?.signedUrl,generationId:job.id});
   }
   if(["failed","cancelled","timeout","deleted"].includes(status)){
    const {data:refund,error:refundError}=await admin.rpc("refund_video_credits",{p_job_id:job.id});
    await admin.from("video_generations").update({status:"FAILED",error_message:String(result.error||result.message||"Provider generation failed."),refunded:refund===true,updated_at:new Date().toISOString()}).eq("id",job.id);
    return out({success:false,status:"FAILED",error:"Generation failed. Credits refund: "+(refund===true?"completed":"pending review")});
   }
   return out({success:true,status:"PROCESSING",generationId:job.id});
  }
  if(!form) return out({error:"Upload form data is required."},400);
  const duration=Number(body.duration), useFast480=[10,15].includes(duration), providerCostUsd=duration*(useFast480?0.10:0.216), modelName=useFast480?"seedance2_0_fast_dance":"seedance2_0_dance", owner=isOwner(user.id), clientCredits=Math.ceil(providerCostUsd*Number(Deno.env.get("OWNER_USD_TO_EUR")||OWNER_USD_TO_EUR)*OWNER_CREDITS_PER_EUR*1.50), credits=owner?ownerCredits(providerCostUsd):clientCredits;
  if(!credits) return out({error:"Choose 5, 10 or 15 seconds."},400);
  const simpleMode=String(body.simpleMode||"") === "1";
  const prompt=String(body.prompt||"").trim();
  const videoDirection=String(body.videoDirection||"").trim();
  if(simpleMode){
   if(![10,15].includes(duration))return out({error:"Dance to My Music supports 10- or 15-second videos."},400);
   if(prompt.length<10||prompt.length>1000)return out({error:"Your dance description must be between 10 and 1,000 characters."},400);
   if(!form.get("musicFile"))return out({error:"An MP3 music file is required."},400);
  }else{
   if(videoDirection.length<10||videoDirection.length>1000)return out({error:"Your video prompt must be between 10 and 1,000 characters."},400);
   if(prompt.length<10||prompt.length>5000)return out({error:"Please provide a valid video description."},400);
  }
  const ratio=body.ratio==="9:16"?"9:16":"16:9";
  const pieces=simpleMode?[
   "Dance performance using the uploaded MP3 as the exact music reference. Synchronize dancer movement, rhythm and scene timing to the uploaded track.",
   "Number of dancers: "+body.dancers+".",
   "Creative direction: "+prompt,
   "Keep the dancers visually consistent with the supplied reference images, coordinated, anatomically plausible and on-beat. Use clear full-body framing and readable group formations."
  ]:[
   "Dance music video. "+prompt,
   "Location: "+body.location, "Cast: "+body.cast+", "+body.dancers+" dancers.",
   "Wardrobe and appearance: "+body.outfits, "Dance style: "+body.danceStyle,
   "Choreography: "+body.choreography, "Performance energy: "+body.energy,
   "Music genre: "+body.genre+", tempo: "+body.bpm+" BPM.",
   "Lyrics or on-screen text: "+body.lyrics, "Music direction: "+body.musicPrompt,
   "Video direction: "+body.videoDirection,
   "Keep dancers visually consistent, coordinated, anatomically plausible and on-beat. Use clear full-body framing and readable group formations."
  ].filter(x=>x&&!x.endsWith("undefined")&&!x.endsWith("null"));
  const promptFinal=pieces.join("\n");
  const jobId=crypto.randomUUID(), uploaded:string[]=[];
  const putFile=async(field:string,kind:"image"|"audio")=>{
   const f=form!.get(field); if(!(f instanceof File)||!f.size)return null;
   const max=kind==="image"?10*1024*1024:30*1024*1024;
   if(f.size>max) throw new Error(kind==="image"?"Reference image max 10 MB.":"Audio reference max 30 MB.");
   const allowed=kind==="image"?["image/jpeg","image/png","image/webp"]:["audio/mpeg"];
   if(!allowed.includes(f.type))throw new Error("Unsupported "+kind+" file format.");
   const ext=f.name.split(".").pop()?.replace(/[^a-z0-9]/gi,"").slice(0,8)|| (kind==="image"?"jpg":"mp3");
   const path=`${user.id}/dance-studio/${jobId}-${kind}-${field}.${ext}`;
   const {error}=await admin.storage.from(REFERENCE_BUCKET).upload(path,await f.arrayBuffer(),{contentType:f.type,upsert:false});
   if(error)throw error; uploaded.push(path);
   const {data:signed,error:signErr}=await admin.storage.from(REFERENCE_BUCKET).createSignedUrl(path,86400);
   if(signErr||!signed?.signedUrl)throw new Error("Could not prepare secure reference upload.");
   return signed.signedUrl;
  };
  const imageUrls:string[]=[];
  if(simpleMode){
   for(let i=0;i<3;i++){const imageUrl=await putFile("referenceImage"+i,"image");if(imageUrl)imageUrls.push(imageUrl);}
  }else{
   const imageUrl=await putFile("referenceImage","image");if(imageUrl)imageUrls.push(imageUrl);
  }
  const audio=await putFile("musicFile","audio");
  if(simpleMode&&!audio)throw new Error("An MP3 music file is required.");
  const {data:job,error:insertErr}=await admin.from("video_generations").insert({id:jobId,user_id:user.id,provider_task_id:"pending-"+jobId,prompt:promptFinal,model:modelName,duration,status:"SUBMITTING",credits_charged:credits}).select("id").single();
  if(insertErr||!job)throw new Error("Could not create generation record.");
  const {data:debited,error:debitErr}=await admin.rpc("debit_video_credits",{p_job_id:jobId});
  if(debitErr||debited!==true){await admin.from("video_generations").delete().eq("id",jobId);return out({error:"Not enough credits.",requiredCredits:credits},402);}
  const payload:any={prompt:audio?promptFinal+"\nUse @Audio 1 as the uploaded music reference. Synchronize the dance and video timing to this audio; do not replace it with different music.":promptFinal,aspect_ratio:ratio,duration,resolution:useFast480?"480p":"720p",generate_audio:!audio};
  if(imageUrls.length)payload.reference_images=imageUrls; if(audio)payload.reference_audios=[audio];
  let response:Response;
  try{response=await fetch(BASE+(useFast480?"/bytedance/seedance-2.0-fast/reference-to-video":"/bytedance/seedance-2.0/reference-to-video"),{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify(payload)});}
  catch(e){await admin.from("video_generations").update({status:"SUBMISSION_UNKNOWN",error_message:"Provider submission outcome unknown. Check provider history before retrying."}).eq("id",jobId);return out({error:"Submission outcome is unknown. Do not submit again yet.",generationId:jobId},502);}
  const providerText=await response.text(); let envelope:any={};
  try{envelope=JSON.parse(providerText);}catch{envelope={raw:providerText};}
  const task=envelope.data||envelope,pid=task.id;
  if(!response.ok||!pid){
   const providerMessage=String(task.error||envelope.message||envelope.error||envelope.detail||providerText||"WaveSpeed rejected the request.").slice(0,1200);
   console.error("Dance Studio provider rejection",{httpStatus:response.status,providerMessage});
   const {data:refund}=await admin.rpc("refund_video_credits",{p_job_id:jobId});
   await admin.from("video_generations").update({status:"FAILED",error_message:"WaveSpeed HTTP "+response.status+": "+providerMessage,refunded:refund===true,updated_at:new Date().toISOString()}).eq("id",jobId);
   return out({error:"WaveSpeed HTTP "+response.status+": "+providerMessage,refunded:refund===true},502);
  }
  await admin.from("video_generations").update({provider_task_id:pid,status:String(task.status||"PROCESSING").toUpperCase(),updated_at:new Date().toISOString()}).eq("id",jobId);
  if(owner){const fx=Number(Deno.env.get("OWNER_USD_TO_EUR")||OWNER_USD_TO_EUR);await admin.from("owner_api_costs").insert({user_id:user.id,service:"video_generation",provider:"WaveSpeed",model:modelName,amount_usd:providerCostUsd,usd_to_eur:fx,amount_eur:providerCostUsd*fx,credits_charged:credits,generation_id:jobId,duration_seconds:duration,metadata:{costSource:"published_rate_estimate",referenceImage:imageUrls.length>0,referenceImageCount:imageUrls.length,referenceAudio:!!audio}});}
  return out({success:true,generationId:jobId,taskId:pid,status:"PROCESSING",model:useFast480?"Seedance 2.0 Fast":"Seedance 2.0",resolution:useFast480?"480p":"720p",creditsUsed:credits,providerEstimateUsd:providerCostUsd,ownerPricing:owner});
 }catch(e){console.error("Dance Studio error",e);return out({error:e instanceof Error?e.message:"Unexpected Dance Studio error."},500);}
});