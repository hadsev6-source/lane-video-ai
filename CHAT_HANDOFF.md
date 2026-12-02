# LANE VIDEO AI — Chat Handoff

Updated: 2026-11-29

## Purpose
This file is the durable project handoff note for continuing work in a new assistant chat. It is not a transcript of ChatGPT conversations and does not change ChatGPT's own chat/message limits.

## Connected project
- GitHub repository: hadsev6-source/lane-video-ai
- Default branch: main
- Vercel team: LANE VIDEO AI
- Vercel projects visible in the team: lane-video-ai and dance-studio
- Main app is a static HTML/JavaScript site backed by Supabase Auth, Database, Storage, and Edge Functions.

## User's explicit requirements
1. Preserve project/work context across new chats. Before ending a work session, update this file with the latest completed work, exact files changed, commit/deployment identifiers, outstanding tasks, and verification results. In a new chat, read this file before changing anything.
2. Remove Runway completely from all active product flows, sections, server functions, provider routing, configuration checks, billing calculations, and UI. Never call Runway automatically or as a fallback. Avoid deleting unrelated user data or historical billing records.
3. Keep existing working features, account access, credits/refunds, generated media, and WaveSpeed flows intact unless a change is required to meet the above requirements.

## Verified repository structure and observations
- `index.html`: main app UI and client-side JavaScript; Supabase client is configured with persisted auth session.
- `admin.html`: admin/analytics UI.
- `api/generate.js`: currently reports that a video provider is not configured.
- `supabase/functions/generate-video/index.ts`: currently contains both WaveSpeed flows and legacy Runway API code; also uses the legacy database field `runway_task_id` for task IDs from more than one provider.
- `supabase/functions/check-video-status/index.ts`: contains Runway-specific status polling.
- `supabase/functions/generate-music-video/index.ts`, `wavespeed-music-video/index.ts`, and `dance-studio/index.ts`: WaveSpeed flows; some also use the legacy `runway_task_id` database column as a generic task-ID field.
- `supabase/migrations/20261124000200_add_runway_estimated_cost_to_video_jobs.sql`: historical migration adds `owner_provider_cost_usd`; keep migration history intact and add a forward migration if the database column needs renaming/removal.
- Vercel environment-variable listing returned no visible project variables for `lane-video-ai` and `dance-studio`; this does not inspect Supabase Edge Function secrets.

## Important implementation notes
- The main site already uses Supabase Auth with `persistSession: true` and `localStorage` for the login session. This preserves sign-in, not chat transcripts or arbitrary unsaved page state.
- No dedicated ChatGPT-like conversation/transcript feature has been confirmed in the inspected app. Do not claim that a website change can extend ChatGPT's own conversation limit.
- A project handoff file can preserve engineering context for future chats, but it does not automatically transfer the ChatGPT conversation transcript.
- Before removing the legacy `runway_task_id` field, inspect every use and preserve existing provider task IDs by renaming the database column to a neutral name such as `provider_task_id`, with a forward migration and coordinated code changes.
- Before declaring Runway removed, search all tracked source files and Supabase Edge Function secrets, inspect any deployed functions that may differ from GitHub, and verify the resulting deployment/functions. Do not trigger paid generation jobs as a test.

## Current status — 2026-11-29

### Continuity / handoff
- Created this durable handoff file in commit `32d04d09b33e24fc5dc0a8d7e234494ded613281`.
- This preserves engineering context between new ChatGPT chats. It does not extend or remove ChatGPT's own chat limit and does not transfer a complete chat transcript automatically.
- The main site already persists Supabase sign-in, but it does not contain a ChatGPT-style transcript feature. Do not confuse auth-session persistence with conversation persistence.

### Provider retirement changes completed
- Added `provider_task_id` and copied all 15 existing task IDs without loss in Supabase migration `20261129081217_add_provider_task_id`.
- Deployed the following updated Supabase Edge Functions:
  - `generate-video` v54
  - `check-video-status` v37
  - `generate-music-video` v35
  - `wavespeed-music-video` v8
  - `dance-studio` v23
  - `omn-music-video` v3
- All active Edge Functions in the Supabase project were scanned after deployment; none contain retired provider API calls, key reads, or legacy task-column references.
- Main repository frontend/server source files (`index.html`, `admin.html`, `analytics.html`, `api/generate.js`, `sw.js`, `vercel.json`) were scanned; none contain retired provider references.
- Dropped `public.video_generations.runway_task_id` in migration `20261129081424_drop_legacy_task_id_column`. The table now has `provider_task_id` only. Verification: 15 rows retained; 0 missing provider task IDs.
- The old status endpoint now returns saved links for already-saved videos and refuses to contact the retired provider for unfinished legacy jobs.
- WaveSpeed generation and task polling remain active. No paid generation job was submitted as a test.
- GitHub main branch includes the code changes and migrations. Vercel `lane-video-ai` production deployment `dpl_A4UphbWg2WEhtwvJWTRRs2NDEGXr` is READY at commit `4c8b5a79b2779a76d753a299d9d54f360404ceb3`.
- The separate Vercel `dance-studio` frontend is V0-connected and its source is not available in the linked GitHub repository list; its Supabase Edge Function was updated and deployed.

### Remaining manual cleanup / historical records
- The active functions no longer read `RUNWAY_API_KEY`, but the current connected Supabase tools do not expose Edge Function secret deletion. Remove the now-unused `RUNWAY_API_KEY` manually in Supabase Dashboard → Project Settings → Edge Functions → Secrets. Until then it is dormant, not used by deployed functions.
- Preserve the 7 historical `owner_api_costs` rows with provider `Runway` and the already-applied historical migration `20261124121040_add_runway_estimated_cost_to_video_jobs`; these are accounting/migration history, not active integrations. Do not delete or rewrite historical financial records.
- Recheck the secret deletion in a later session and update this file when confirmed.

## Four-section audit — 2026-11-29

### Current front-end routes
- AI Music Video: 10–30 sec calls `generate-music-video`; 60–240 sec calls `wavespeed-music-video`. Both are WaveSpeed music-video generation.
- Dance to My Music: 10/15/30 sec calls the shared `startWaveSpeedVideoFlow` → `wavespeed-music-video`.
- Dance Choreography Studio: 10/15 sec calls `dance-studio` → WaveSpeed Seedance 2.0 Fast reference-to-video (480p); 30 sec calls the shared WaveSpeed music-video flow.
- Video Studio: calls `generate-video` → WaveSpeed Wan 3.0 text-to-video (480p).
- AI song composition is separate from the four video routes: the current UI calls `generate-music-songgpt` for SongGPT audio; uploaded MP3 is then used by WaveSpeed for video.
- Corrected the 10–30 sec AI Music Video request body from `audio_url` to `audio` after WaveSpeed returned the exact validation error that `audio` is required. Deployed Edge Function `generate-music-video` v38. Commit `5933ca37e8ef2599c0292456de22286c2e1a36a8`.
- Corrected the 30-second choreography price-check UI label from OmnAPI to WaveSpeed. Vercel production deployment READY: `dpl_BNXD6W1T4kkf6qK2wWaPJWcRvAhT`, commit `30a1bad3d84dcc06d57f2cfc7a72debac5f364b9`.
- Re-audited all 16 active Supabase Edge Functions; none contains Runway references.

### Database evidence at audit time
- One 30-second `dance-to-music` WaveSpeed video completed successfully and was saved in `generated-videos` (job `9d139218-27d2-4ace-a54d-4f976be7b723`).
- Video generations: 4 historical `gen4.5` successes stored; 3 historical `seedance2_5` successes stored; 1 WaveSpeed music-video success stored; 3 failed 15-sec `wavespeed-music-video-short` attempts with provider validation error “field audio is required”. Those 3 attempts were under the owner account; owner jobs bypass customer credit debit, so `subscription_credits_used` and `purchased_credits_used` are zero and no customer refund is due. No generated video was saved for those failures.
- Existing historical saved video records remain accessible through the storage-path branch of `generate-video` status handling.
- Three current route-level statements are code-verified but not live generation-tested after the payload fix: short AI Music Video, 10/15-sec Dance Choreography Seedance Fast, and Video Studio Wan 3.0. Do not trigger a paid generation without user approval.
- Two older music-generation jobs (`wavespeed-ai/ace-step`) remain in `processing` since 2026-11-24, with no stored audio. The current visible AI music generation UI routes to SongGPT instead. Investigate these legacy jobs separately; do not assume they are active or charge/refund them without provider-state verification.
- Storage object counts at audit: generated-videos 8, user-songs 26, dance-studio-references 3.
- No live paid generation was submitted during this audit. WaveSpeed key existence is inferred from deployed function configuration references and historical successful jobs; no direct provider-authenticated health check was available from the connected tools.


## AI Music Video migration to HeyGen — 2026-11-29
- User explicitly requested the AI Music Video section to use HeyGen only, with durations limited to 5, 10, 15, and 30 seconds; remove the InfiniteTalk/WaveSpeed provider selector from this section. Preserve customer-facing pricing and customer credit deductions.
- Added and deployed Supabase Edge Function `generate-heygen-music-video` v1 (ACTIVE). It uses HeyGen Video 1 Reference-to-Video with the selected MP3 as an audio reference and optional uploaded performer image as an image reference; output resolution is 480p.
- Function validates only 5/10/15/30 seconds, stores the video in `generated-videos`, refunds failed jobs using the existing refund RPC, and records owner-only supplier cost in `owner_api_costs` under service `music_video_generation`, provider HeyGen, model `heygen-video-1/reference-to-video/480p`.
- Owner ledger rate is set to the current published HeyGen API Reference-to-Video 480p rate of $0.035 per output second; records are explicitly tagged `published_rate_estimate` because no provider billing lookup is available in this implementation. Image/audio reference inputs are described as free in HeyGen's current price article. The published rate is subject to provider changes.
- For non-owner customers, the pre-existing customer credit formula remains unchanged: $0.03/sec base × existing FX/CPE × existing 1.5 markup. Owner account cost display uses $0.035/sec and corresponding owner credits.
- Updated `index.html`: AI Music Video duration dropdown now only has 5/10/15/30 seconds, provider selector removed, UI routes exclusively to `generate-heygen-music-video`, and owner pricing estimate uses $0.035/sec while customer pricing stays at $0.03/sec base.
- Git commits: frontend provider/duration change `ce28df2262a6bb2f88a97cb48d05fd09649fcd2d`; owner pricing expression cleanup `778e9dd1e9a2971924f9715399d70d5604cc6a15`.
- Supabase function deployment: `generate-heygen-music-video` version 1, function id `6b065a9c-66b6-4ea3-8164-4375b1f792e1`.
- No paid generation was submitted as a test. HeyGen's exact raw REST payload field names and account key availability have not yet been live-validated; verify with a single owner-approved test before considering the integration fully live. Existing InfiniteTalk and WaveSpeed functions remain deployed but are no longer selectable or called by the AI Music Video frontend.


## AI Music Video owner price display — 2026-11-29
- User clarified the owner view should show the price in the AI Music Video section as duration + HeyGen cost in cents + equivalent LANE credits, like the prior breakdown.
- Updated `index.html` function `updateDanceMvPrice()`: owner rows now explicitly show 5/10/15/30 seconds, cents at $0.035/sec, and owner credits using existing owner conversion. Non-owner display continues to use the unchanged customer calculation ($0.03/sec base and existing 1.5 markup).
- Owner values: 5 sec = 17.5¢ / 22 credits; 10 sec = 35¢ / 45 credits; 15 sec = 52.5¢ / 67 credits; 30 sec = 105¢ / 135 credits.
- Commit `ab5e73c3051bd5d7947df1f020cc3bb87dbf7012`. Vercel production deployment `dpl_EhHZFAwety1xxyRTbMPQQokLww7Y` was still BUILDING at last check; verify READY before closing.


## AI Music Video owner EUR display — 2026-11-29
- Updated the owner-only AI Music Video pricing table in `index.html` to show duration, HeyGen estimated cost in EUR, and LANE credit equivalent for 5/10/15/30 seconds.
- EUR conversion uses the ECB reference rate published 2026-11-27: EUR 1 = USD 1.0957. Displayed rounded estimates: 5 sec €0.16 / 22 credits; 10 sec €0.32 / 45 credits; 15 sec €0.48 / 67 credits; 30 sec €0.96 / 135 credits.
- Fixed both duration-change handlers that previously obscured/overwrote the pricing display: the owner now gets an inline selected-duration highlight and no modal; customer behavior and customer credit pricing remain unchanged.
- Visibility remains gated by the existing Supabase-authenticated owner user ID check (`isLaneOwnerAccount`); no customer pricing, balances, or database records were changed.
- Git commits: `75bd405c6cd9f7ec3aebfa5e7bdd14ae4fa2866f` (owner profile table) and `f9f8833572dda603327c8be275c0859bd8ef731b` (persistent EUR table and modal/overwrite fix).
- Production deployment for `f9f8833572dda603327c8be275c0859bd8ef731b` was BUILDING at the last check; verify READY before calling the change live.


## Photo Effects button initialization fix — 2026-12-02
- User reported that the Photo Effects buttons were not working.
- Root cause found in `index.html`: the Photo Effects Studio IIFE referenced the lexical `const textApprove` in two `insertBefore(...)` calls before its declaration. This triggered a Temporal Dead Zone `ReferenceError` during studio initialization, stopping the remainder of the script and preventing most editor event handlers from being registered.
- Fixed by creating and appending the text-approval button immediately after the text editor is moved into its section, before the style and position-hint nodes are inserted relative to it. Removed the later duplicate declaration. Scope limited to Photo Effects initialization; no other product flows or data were changed.
- Git branch: `photo-effects-text-music-video`. Code commit: `6c8d6fddaba8e90dab17c71c688a13d82a37e8c8` (`Fix Photo Effects initialization blocking all editor buttons`).
- Preview deployment: `dpl_5Tspz8rTASXj3VdkBYzdxBSfuKQG` READY.
- Production redeploy from that verified build: `dpl_5zRC85naZQFVnLL9VJFKLfdfKckn`, URL `lane-video-abdhikhyb-lane-video-ai.vercel.app`; production build status to be checked before declaring the fix live.
- No paid generation jobs, customer credits, account data, or unrelated features were touched. Browser/device-level interaction testing remains outstanding; ask user to hard-refresh and confirm the buttons after production deployment is READY.
