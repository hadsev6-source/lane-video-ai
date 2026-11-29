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

## Current status
- Repository and Vercel access were confirmed in the previous session.
- No code changes or deployments have been made yet.
- First task: improve safe project handoff/context continuity.
- Second task: remove all active Runway integrations and references without damaging WaveSpeed generation, task polling, credit charging/refunds, or saved jobs.
