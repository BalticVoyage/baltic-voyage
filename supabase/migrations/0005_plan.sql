-- Slice 3: voyage settings (family limits), route plans with waypoints.

-- One row of settings for the whole voyage. All limits adjustable by the crew.
create table public.voyage_settings (
  id                     int primary key default 1 check (id = 1),
  start_date             date not null default '2027-06-15',
  end_date               date not null default '2027-09-30',
  -- sailing day
  max_hours_per_day      real not null default 6,
  hard_max_hours_per_day real not null default 8,
  max_stage_nm           real not null default 35,
  night_sailing          boolean not null default false,
  harbour_days_per_week  real not null default 2,
  max_days_in_a_row      int  not null default 3,
  preferred_departure    time not null default '09:00',
  arrive_before_sunset_h real not null default 1,
  -- weather limits
  max_wind_kn            real not null default 18,
  max_gust_kn            real not null default 24,
  max_wave_m             real not null default 1.2,
  max_upwind_wind_kn     real not null default 14,
  -- boat
  sail_speed_kn          real not null default 4.5,   -- average planning speed under sail
  motor_speed_kn         real not null default 4.75,
  canal_speed_kn         real not null default 2.5,   -- incl. time in locks
  motor_below_kn         real not null default 3,     -- motor when sailing would be slower
  polar_factor           real not null default 0.85,  -- loaded cruising boat vs. polar
  draft_m                real not null default 1.2,
  air_draft_m            real not null default 10,
  route_factor           real not null default 1.1,   -- real track vs. straight lines between waypoints
  updated_at             timestamptz not null default now()
);
insert into public.voyage_settings (id) values (1) on conflict do nothing;

create table public.route_plans (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  color       text not null default '#2563eb',
  is_active   boolean not null default false,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

-- kind: 'harbour' = overnight stop, 'turn' = shapes the line only.
-- mode: how the leg INTO this waypoint is travelled.
create table public.waypoints (
  id           uuid primary key default gen_random_uuid(),
  plan_id      uuid not null references public.route_plans (id) on delete cascade,
  seq          int not null,
  name         text not null,
  lat          double precision not null,
  lon          double precision not null,
  kind         text not null default 'harbour' check (kind in ('harbour', 'turn')),
  mode         text not null default 'sail' check (mode in ('sail', 'motor', 'canal')),
  stay_nights  int not null default 0,      -- extra harbour days planned here
  target_date  date,
  notes        text,
  unique (plan_id, seq)
);
create index waypoints_plan_idx on public.waypoints (plan_id, seq);

alter table public.voyage_settings enable row level security;
alter table public.route_plans enable row level security;
alter table public.waypoints enable row level security;

create policy "members read settings" on public.voyage_settings for select using (public.is_member());
create policy "crew edit settings" on public.voyage_settings for update using (public.is_crew()) with check (public.is_crew());

create policy "members read plans" on public.route_plans for select using (public.is_member());
create policy "crew write plans" on public.route_plans for all using (public.is_crew()) with check (public.is_crew());

create policy "members read waypoints" on public.waypoints for select using (public.is_member());
create policy "crew write waypoints" on public.waypoints for all using (public.is_crew()) with check (public.is_crew());

grant select, update on public.voyage_settings to authenticated;
grant select, insert, update, delete on public.route_plans, public.waypoints to authenticated;
grant all on public.voyage_settings, public.route_plans, public.waypoints to service_role;
