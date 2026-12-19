-- Backup harbours: every harbour from the map data within 15 nm of the route counts, without the crew confirming it.
-- The crew can hide one that is unsuitable; `hop` marks the ones the planner offers as a shorter day.
alter table public.fallback_harbours drop constraint if exists fallback_harbours_status_check;
update public.fallback_harbours set status = 'proposed' where status <> 'proposed';
alter table public.fallback_harbours add constraint fallback_harbours_status_check check (status in ('proposed', 'hidden'));
alter table public.fallback_harbours add column if not exists hop boolean not null default false;
