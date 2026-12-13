-- The automatic logbook: one row per local day (built from the track by the hourly job),
-- plus the lines the crew taps in (engine, sails, reef, sightings, notes).
create table if not exists public.log_days (
  day          date primary key,
  tz           text not null,
  kind         text not null check (kind in ('sail', 'harbour', 'ashore', 'mixed')),
  kind_auto    text not null check (kind_auto in ('sail', 'harbour', 'ashore', 'mixed')),
  kind_set_by  uuid references auth.users (id) on delete set null,  -- set when the crew corrected it
  device_id    text,
  points       int not null default 0,
  from_name    text,
  to_name      text,
  departed_at  timestamptz,
  arrived_at   timestamptz,
  nm           real not null default 0,
  underway_s   int not null default 0,
  avg_kn       real,
  max_kn       real,
  land_km      real not null default 0,
  weather      jsonb,                       -- wind, gusts, waves, temperature over the passage (or the day)
  hourly       jsonb not null default '[]', -- automatic log lines: position, course, speed, wind each full hour
  track        jsonb,                       -- simplified lines: {"sea": [[[lon,lat],...]], "land": [...]}
  planned      jsonb,                       -- what our plan said for this day
  detection    jsonb,                       -- why the day got its kind (segments, speeds, motion)
  built_at     timestamptz not null default now()
);
alter table public.log_days enable row level security;
create policy "members read log days" on public.log_days for select using (public.is_member());
create policy "crew correct log days" on public.log_days for update using (public.is_crew());
grant select, update on public.log_days to authenticated;
grant all on public.log_days to service_role;

create table if not exists public.log_events (
  id          uuid primary key default gen_random_uuid(),
  day         date not null,
  at          timestamptz not null default now(),
  kind        text not null check (kind in ('engine_on', 'engine_off', 'sails_up', 'sails_down', 'reef', 'sighting', 'crew', 'note')),
  body        text not null default '' check (length(body) <= 2000),
  lat         double precision,
  lon         double precision,
  visibility  text not null default 'all' check (visibility in ('all', 'crew')),
  author_id   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists log_events_day_idx on public.log_events (day, at);
alter table public.log_events enable row level security;
create policy "read log events" on public.log_events for select
  using ((visibility = 'all' and public.is_member()) or public.is_crew());
create policy "crew add log events" on public.log_events for insert with check (public.is_crew() and author_id = auth.uid());
create policy "crew delete log events" on public.log_events for delete using (public.is_crew());
grant select, insert, delete on public.log_events to authenticated;
grant all on public.log_events to service_role;

-- A story belongs to a day of the voyage (the day it was written for).
alter table public.posts add column if not exists day date;
create index if not exists posts_day_idx on public.posts (day);
