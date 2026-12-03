import { createClient } from "npm:@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const APP_URL = Deno.env.get("SOCIAL_APP_URL") || "https://www.lane-video-ai.com";
const CALLBACK_URL = PROJECT_URL + "/functions/v1/social-oauth";
const cors = {
  "Access-Control-Allow-Origin": APP_URL,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function redirect(url: string) {
  return new Response(null, { status: 302, headers: { Location: url, ...cors } });
}
function b64(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)); }
function unb64(value: string) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
}
async function encryptionKey() {
  const raw = Deno.env.get("SOCIAL_TOKEN_ENCRYPTION_KEY");
  if (!raw) throw new Error("Social token encryption is not configured.");
  const bytes = unb64(raw);
  if (bytes.length !== 32) throw new Error("SOCIAL_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
}
async function encryptToken(value: string) {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return "v1." + b64(iv) + "." + b64(new Uint8Array(cipher));
}
function secret(name: string) { return Deno.env.get(name)?.trim() || ""; }
function providerConfig(provider: string) {
  if (provider === "facebook") {
    return { clientId: secret("META_APP_ID"), clientSecret: secret("META_APP_SECRET"),
      scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish"] };
  }
  if (provider === "tiktok") {
    return { clientId: secret("TIKTOK_CLIENT_KEY"), clientSecret: secret("TIKTOK_CLIENT_SECRET"),
      scopes: ["user.info.basic", "video.publish", "video.upload"] };
  }
  if (provider === "youtube") {
    return { clientId: secret("GOOGLE_CLIENT_ID"), clientSecret: secret("GOOGLE_CLIENT_SECRET"),
      scopes: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"] };
  }
  throw new Error("Unsupported social provider.");
}
function adminClient() {
  // The legacy service-role JWT is still supplied to Edge Functions and works with supabase-js Authorization headers.
  // New sb_secret keys must be sent only as apikey, so do not pass them to createClient here.
  const key = secret("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new Error("Supabase server secret is unavailable.");
  return createClient(PROJECT_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function currentUser(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const keys = secret("SUPABASE_PUBLISHABLE_KEYS");
  const apiKey = keys ? JSON.parse(keys).default : secret("SUPABASE_ANON_KEY");
  const response = await fetch(PROJECT_URL + "/auth/v1/user", {
    headers: { Authorization: "Bearer " + token, apikey: apiKey || "" },
  });
  if (!response.ok) return null;
  return await response.json();
}
async function exchange(provider: string, code: string) {
  const cfg = providerConfig(provider);
  const form = new URLSearchParams();
  if (provider === "facebook") {
    const url = new URL("https://graph.facebook.com/v24.0/oauth/access_token");
    url.search = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: CALLBACK_URL, code }).toString();
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error?.message || "Facebook token exchange failed.");
    return { accessToken: data.access_token, refreshToken: null, expiresIn: data.expires_in || 3600, scopes: cfg.scopes };
  }
  if (provider === "tiktok") {
    form.set("client_key", cfg.clientId); form.set("client_secret", cfg.clientSecret);
    form.set("code", code); form.set("grant_type", "authorization_code"); form.set("redirect_uri", CALLBACK_URL);
    const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error_description || data.error?.message || "TikTok token exchange failed.");
    return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresIn: data.expires_in || 86400, scopes: (data.scope || "").split(",").filter(Boolean) };
  }
  form.set("code", code); form.set("client_id", cfg.clientId); form.set("client_secret", cfg.clientSecret);
  form.set("redirect_uri", CALLBACK_URL); form.set("grant_type", "authorization_code");
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error_description || "Google token exchange failed.");
  return { accessToken: data.access_token, refreshToken: data.refresh_token || null, expiresIn: data.expires_in || 3600, scopes: (data.scope || "").split(" ").filter(Boolean) };
}
async function accountRows(provider: string, token: string) {
  const rows: any[] = [];
  if (provider === "facebook") {
    const res = await fetch("https://graph.facebook.com/v24.0/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=" + encodeURIComponent(token));
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error?.message || "Could not read Facebook Pages.");
    for (const page of data.data || []) {
      rows.push({ provider: "facebook", provider_account_id: page.id, account_name: page.name || "Facebook Page", account_type: "page", accessToken: page.access_token || token, metadata: {} });
      if (page.instagram_business_account?.id) rows.push({ provider: "instagram", provider_account_id: page.instagram_business_account.id, account_name: page.instagram_business_account.username || page.name || "Instagram professional account", account_type: "professional", parent_account_id: page.id, accessToken: page.access_token || token, metadata: {} });
    }
    if (!rows.length) throw new Error("No Facebook Pages were found. Connect a Page and an eligible Instagram professional account in Meta Accounts Center.");
  } else if (provider === "tiktok") {
    const res = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", { headers: { Authorization: "Bearer " + token } });
    const data = await res.json();
    if (!res.ok || data.error?.code !== "ok") throw new Error(data.error?.message || "Could not read TikTok profile.");
    const user = data.data?.user || {};
    rows.push({ provider: "tiktok", provider_account_id: user.open_id, account_name: user.display_name || "TikTok account", account_type: "profile", accessToken: token, metadata: { avatar_url: user.avatar_url || null } });
  } else {
    const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + token } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || "Could not read YouTube channels.");
    for (const channel of data.items || []) rows.push({ provider: "youtube", provider_account_id: channel.id, account_name: channel.snippet?.title || "YouTube channel", account_type: "channel", accessToken: token, metadata: { custom_url: channel.snippet?.customUrl || null } });
    if (!rows.length) throw new Error("No YouTube channel was found for this Google account.");
  }
  return rows;
}
async function handleCallback(req: Request, admin: any) {
  const url = new URL(req.url);
  const state = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  const provider = url.searchParams.get("provider") || "";
  const error = url.searchParams.get("error_description") || url.searchParams.get("error");
  const finish = (status: string, detail = "") => redirect(APP_URL + "/?social_" + status + (detail ? "&social_message=" + encodeURIComponent(detail) : "") + "#social-accounts");
  if (error) return finish("error", error);
  if (!state || !code) return finish("error", "Missing OAuth callback parameters.");
  const { data: stateRow, error: stateErr } = await admin.from("social_oauth_states").select("*").eq("state_hash", await sha256(state)).is("used_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (stateErr || !stateRow || (provider && provider !== stateRow.provider)) return finish("error", "This connection request expired. Please try again.");
  await admin.from("social_oauth_states").update({ used_at: new Date().toISOString() }).eq("state_hash", stateRow.state_hash);
  try {
    await encryptionKey();
    const tokens = await exchange(stateRow.provider, code);
    const rows = await accountRows(stateRow.provider, tokens.accessToken);
    for (const row of rows) {
      const encryptedAccess = await encryptToken(row.accessToken);
      const encryptedRefresh = tokens.refreshToken ? await encryptToken(tokens.refreshToken) : null;
      const { error: saveError } = await admin.from("social_connections").upsert({
        user_id: stateRow.user_id, provider: row.provider, provider_account_id: row.provider_account_id,
        account_name: row.account_name, account_type: row.account_type, parent_account_id: row.parent_account_id || null,
        access_token_ciphertext: encryptedAccess, refresh_token_ciphertext: encryptedRefresh,
        token_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
        scopes: tokens.scopes, metadata: row.metadata || {}, updated_at: new Date().toISOString()
      }, { onConflict: "user_id,provider,provider_account_id" });
      if (saveError) throw saveError;
    }
    return finish("connected", stateRow.provider);
  } catch (e) {
    return finish("error", e instanceof Error ? e.message : "Could not complete the social connection.");
  }
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = adminClient();
  if (req.method === "GET") return handleCallback(req, admin);
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const user = await currentUser(req);
  if (!user?.id) return json({ error: "Please sign in first." }, 401);
  try {
    const body = await req.json();
    if (body.action === "status") {
      const { data, error } = await admin.from("social_connections").select("id,provider,provider_account_id,account_name,account_type,parent_account_id,scopes,connected_at").eq("user_id", user.id).order("connected_at", { ascending: false });
      if (error) throw error;
      return json({ accounts: data || [] });
    }
    if (body.action === "disconnect") {
      if (!body.connectionId) return json({ error: "Missing connection id." }, 400);
      const { error } = await admin.from("social_connections").delete().eq("id", body.connectionId).eq("user_id", user.id);
      if (error) throw error;
      return json({ success: true });
    }
    if (body.action === "connect") {
      const provider = String(body.provider || "");
      const cfg = providerConfig(provider);
      if (!cfg.clientId || !cfg.clientSecret) return json({ error: provider.toUpperCase() + " is not configured yet. The platform app credentials must be added by the site owner." }, 503);
      await encryptionKey();
      const state = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      const { error } = await admin.from("social_oauth_states").insert({ state_hash: await sha256(state), user_id: user.id, provider, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
      if (error) throw error;
      const url = new URL(provider === "facebook" ? "https://www.facebook.com/v24.0/dialog/oauth" : provider === "tiktok" ? "https://www.tiktok.com/v2/auth/authorize/" : "https://accounts.google.com/o/oauth2/v2/auth");
      const params = new URLSearchParams();
      params.set("client_id", cfg.clientId); params.set("redirect_uri", CALLBACK_URL); params.set("response_type", "code"); params.set("state", state);
      if (provider === "tiktok") { params.set("scope", cfg.scopes.join(",")); params.set("client_key", cfg.clientId); }
      else { params.set("scope", cfg.scopes.join(" ")); params.set("access_type", "offline"); params.set("prompt", "consent"); }
      url.search = params.toString();
      return json({ url: url.toString() });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unexpected error." }, 500);
  }
});