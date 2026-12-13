-- Forecasts saved by the hourly job (and by page views), so pages rarely ask Open-Meteo themselves
-- and an older forecast can still be shown when Open-Meteo refuses. Server only (secret key).
create table if not exists public.forecast_cache (
  key text primary key,
  body jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.forecast_cache enable row level security;

-- Small server-only key/value store: last job run, push keys, sent alerts.
create table if not exists public.app_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_state enable row level security;

-- The saved day-by-day plan: which day each stage is sailed, and what the forecast said then.
create table if not exists public.stage_plans (
  plan_id uuid not null references public.route_plans(id) on delete cascade,
  from_wp uuid not null references public.waypoints(id) on delete cascade,
  to_wp uuid not null references public.waypoints(id) on delete cascade,
  day date not null,
  departure timestamptz,
  arrival timestamptz,
  verdict text,
  wind_kn real,
  gust_kn real,
  option text,
  saved_by uuid references auth.users(id) on delete set null,
  saved_at timestamptz not null default now(),
  primary key (plan_id, from_wp)
);
alter table public.stage_plans enable row level security;
create policy "members read stage plans" on public.stage_plans for select using (public.is_member());
create policy "crew write stage plans" on public.stage_plans for insert with check (public.is_crew());
create policy "crew update stage plans" on public.stage_plans for update using (public.is_crew());
create policy "crew delete stage plans" on public.stage_plans for delete using (public.is_crew());

-- Phones that want forecast alerts (Web Push).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  prefs jsonb not null default '{"verdict": true, "wind": true, "morning": false}',
  locale text not null default 'en',
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy "own subscriptions read" on public.push_subscriptions for select using (user_id = auth.uid());
create policy "own subscriptions add" on public.push_subscriptions for insert with check (user_id = auth.uid() and public.is_member());
create policy "own subscriptions change" on public.push_subscriptions for update using (user_id = auth.uid());
create policy "own subscriptions remove" on public.push_subscriptions for delete using (user_id = auth.uid());

-- Things to do near each harbour on a harbour day (from OpenStreetMap / Overture places).
create table if not exists public.harbour_places (
  harbour text primary key,
  lat double precision not null,
  lon double precision not null,
  places jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
alter table public.harbour_places enable row level security;
create policy "members read harbour places" on public.harbour_places for select using (public.is_member());

grant select, insert, update, delete on public.stage_plans, public.push_subscriptions to authenticated;
grant select on public.harbour_places to authenticated;
grant all on public.forecast_cache, public.app_state, public.stage_plans, public.push_subscriptions, public.harbour_places to service_role;
