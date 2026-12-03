# LANE AI STUDIO — Social account integrations

## Current implementation

- Per-user social account records are stored in `public.social_connections`.
- OAuth state records are stored in `public.social_oauth_states`.
- Both tables have RLS enabled. Table privileges are revoked from `anon` and `authenticated`; only `service_role` can access them.
- OAuth tokens are encrypted by the `social-oauth` Supabase Edge Function with AES-256-GCM before being stored.
- The frontend connection panel is committed to the main branch; production rollout is pending the Vercel deployment quota reset. Once deployed, signed-in users will see their own Facebook Pages, linked Instagram professional accounts, TikTok profile, and YouTube channel.
- Users can disconnect an account. No user's account list is shared with another user.

## Required Supabase Edge Function secrets

Add these in Supabase Dashboard → Edge Functions → Secrets. Never commit them to Git or place them in browser code.

- `SOCIAL_APP_URL=https://www.lane-video-ai.com`
- `SOCIAL_TOKEN_ENCRYPTION_KEY`: base64-encoded random 32-byte key (generate with `openssl rand -base64 32`; keep a secure backup because losing it makes stored tokens unreadable)
- `META_APP_ID`
- `META_APP_SECRET`
- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

Supabase provides its own `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Do not copy the service-role key into the website.

## OAuth callback URL

Register this exact callback URL in each platform's developer console:

`https://lguqdvdjtkgepbhqznts.supabase.co/functions/v1/social-oauth`

## Platform setup and approval

### Meta (Facebook Pages + Instagram professional accounts)

- Create a Meta developer app and enable Facebook Login.
- Configure the callback URL above.
- Request the permissions used by the integration: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, and `instagram_content_publish`.
- Complete Meta App Review / business verification as required before public users can grant publishing permissions.
- Instagram must be a professional account linked to a Facebook Page.

### TikTok

- Create a TikTok developer app and configure Login Kit.
- Request `user.info.basic`, `video.upload`, and `video.publish`.
- Apply for Content Posting API access and complete TikTok's app review.
- TikTok may require verification of the domain used for pull-from-URL video publishing.

### YouTube

- Create a Google Cloud project, enable YouTube Data API v3, and configure the OAuth consent screen.
- Create a Web OAuth client with the callback URL above.
- Request `youtube.upload` and `youtube.readonly`.
- Complete Google's verification requirements for external production use.

## Important

The Supabase OAuth connection and account-listing backend is deployed. The website panel is committed to GitHub but has not reached production yet because the Vercel daily deployment limit was reached. Direct video publishing is a separate API workflow and is not yet enabled. It must be completed and tested per platform, including media URL handling, privacy settings, API review, rate limits, and platform-specific publishing status. Until then, the existing share sheet remains the manual sharing fallback.
