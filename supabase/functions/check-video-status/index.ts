import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function refundCredits(admin: any, jobId: string): Promise<boolean> {
  const { data, error } = await admin.rpc("refund_video_credits", { p_job_id: jobId });
  if (error || data !== true) {
    console.error("Credit refund failed:", error || data);
    return false;
  }
  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return respond({ error: "Please sign in first." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("MY_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) return respond({ error: "Server configuration is incomplete." }, 500);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return respond({ error: "Invalid session." }, 401);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return respond({ error: "Invalid request body." }, 400);
      body = parsed as Record<string, unknown>;
    } catch {
      return respond({ error: "Invalid JSON request." }, 400);
    }

    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    if (!taskId || taskId.length > 512) return respond({ error: "Invalid task ID." }, 400);

    const { data: task, error: findError } = await admin
      .from("video_generations")
      .select("id, provider_task_id, storage_path, status, error_message, refunded")
      .eq("provider_task_id", taskId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (findError) {
      console.error("Task lookup failed:", findError);
      return respond({ error: "Could not retrieve video task." }, 500);
    }
    if (!task) return respond({ error: "Video task not found." }, 404);

    if (task.storage_path) {
      const { data: signedFile, error: signedError } = await admin.storage
        .from("user-videos")
        .createSignedUrl(task.storage_path, 3600);
      if (signedError || !signedFile?.signedUrl) {
        console.error("Signed URL error:", signedError);
        return respond({ error: "Video is saved, but its access link could not be created." }, 500);
      }
      return respond({
        success: true,
        taskId,
        status: "SUCCEEDED",
        output: signedFile.signedUrl,
        storagePath: task.storage_path,
        message: "Video is already saved.",
      });
    }

    if (task.status === "FAILED" || task.status === "CANCELLED") {
      let refunded = task.refunded === true;
      if (!refunded) {
        refunded = await refundCredits(admin, task.id);
        if (refunded) {
          await admin.from("video_generations").update({
            refunded: true,
            updated_at: new Date().toISOString(),
          }).eq("id", task.id).eq("user_id", user.id);
        }
      }
      return respond({
        success: false,
        taskId,
        status: task.status,
        failure: task.error_message || task.status,
        refunded,
      });
    }

    return respond({
      success: false,
      taskId,
      status: task.status || "UNKNOWN",
      error: "This legacy generation route is disabled. No external provider was contacted.",
    }, 410);
  } catch (error) {
    console.error("check-video-status error:", error);
    return respond({ error: "Unexpected server error." }, 500);
  }
});
