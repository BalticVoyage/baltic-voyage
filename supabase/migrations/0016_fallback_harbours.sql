-- Fallback harbours: where to go in on a longer leg if the weather turns. Proposed by supabase/seed/fallbacks.py
-- (depth-checked against EMODnet for our draft); the crew keeps or deletes each one on the route page.
create table if not exists public.fallback_harbours (
  id          uuid primary key default gen_random_uuid(),
  plan_id     uuid not null references public.route_plans(id) on delete cascade,
  from_wp     uuid not null references public.waypoints(id) on delete cascade,
  to_wp       uuid not null references public.waypoints(id) on delete cascade,
  name        text not null check (length(name) between 1 and 120),
  lat         double precision not null,
  lon         double precision not null,
  off_nm      real not null,
  along_nm    real not null,
  depth_m     real,
  approach_m  real,
  source      text not null default 'overture' check (source in ('route', 'overture', 'crew')),
  status      text not null default 'proposed' check (status in ('proposed', 'kept')),
  created_at  timestamptz not null default now()
);
create index if not exists fallback_harbours_leg on public.fallback_harbours (plan_id, from_wp);
alter table public.fallback_harbours enable row level security;
create policy "members read fallbacks" on public.fallback_harbours for select using (public.is_member());
create policy "crew update fallbacks" on public.fallback_harbours for update using (public.is_crew()) with check (public.is_crew());
create policy "crew delete fallbacks" on public.fallback_harbours for delete using (public.is_crew());
grant select, update, delete on public.fallback_harbours to authenticated;
grant all on public.fallback_harbours to service_role;
