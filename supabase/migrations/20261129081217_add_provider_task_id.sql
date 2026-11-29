alter table public.video_generations
  add column if not exists provider_task_id text;

update public.video_generations
set provider_task_id = runway_task_id
where provider_task_id is null;

alter table public.video_generations
  alter column provider_task_id set not null;

create unique index if not exists video_generations_provider_task_id_key
  on public.video_generations (provider_task_id);
