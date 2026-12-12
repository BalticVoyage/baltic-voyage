-- Baltic Voyage: initial schema (slice 1: people + live track)
-- Run in the Supabase SQL editor, or with `supabase db push`.

create extension if not exists postgis;

-- ---------------------------------------------------------------------------
-- People. Every auth user gets a profile; access is invite-only.
-- role: 'crew' can write the logbook, 'follower' can read and comment.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  role        text not null default 'follower' check (role in ('crew', 'follower')),
  locale      text not null default 'en' check (locale in ('de', 'fr', 'en')),
  created_at  timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

create function public.is_crew() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'crew');
$$;

alter table public.profiles enable row level security;

create policy "members read profiles" on public.profiles
  for select using (public.is_member());

create policy "own profile update" on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Track: positions sent by the Overland app on the crew phones.
-- Written only by the server (service key); read by all members.
-- flagged = implausible point (GPS jamming / spoofing / bad fix); kept for
-- the record but hidden from the map and distance stats.
-- ---------------------------------------------------------------------------
create table public.positions (
  id           bigint generated always as identity primary key,
  device_id    text not null,
  recorded_at  timestamptz not null,
  geom         geography (point, 4326) not null,
  speed_kn     real,
  course_deg   real,
  accuracy_m   real,
  battery      real,
  flagged      boolean not null default false,
  flag_reason  text,
  received_at  timestamptz not null default now(),
  unique (device_id, recorded_at)
);

create index positions_recorded_at_idx on public.positions (recorded_at);
create index positions_geom_idx on public.positions using gist (geom);

alter table public.positions enable row level security;

create policy "members read positions" on public.positions
  for select using (public.is_member());

-- Last accepted point per device, used by the ingest endpoint for jump detection.
create function public.last_good_position(p_device text)
returns table (recorded_at timestamptz, lat double precision, lon double precision)
language sql stable as $$
  select recorded_at, st_y(geom::geometry), st_x(geom::geometry)
  from public.positions
  where device_id = p_device and not flagged
  order by recorded_at desc
  limit 1;
$$;

-- Track for the map: unflagged points thinned to one per bucket (default 2 min)
-- across all crew devices, oldest first.
create function public.track_points(p_since timestamptz default '-infinity', p_bucket_minutes int default 2)
returns table (recorded_at timestamptz, lat double precision, lon double precision, speed_kn real)
language sql stable as $$
  select distinct on (date_bin(make_interval(mins => p_bucket_minutes), recorded_at, 'epoch'))
         recorded_at, st_y(geom::geometry), st_x(geom::geometry), speed_kn
  from public.positions
  where not flagged and recorded_at >= p_since
  order by date_bin(make_interval(mins => p_bucket_minutes), recorded_at, 'epoch'), recorded_at desc;
$$;

grant execute on function public.track_points(timestamptz, int) to authenticated;
revoke execute on function public.last_good_position(text) from anon, authenticated;
