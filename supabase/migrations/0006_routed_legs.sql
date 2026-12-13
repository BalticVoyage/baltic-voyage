-- Auto-routed legs: where a turn point came from, and what to watch on the leg INTO a waypoint.
alter table public.waypoints
  add column if not exists source text not null default 'manual' check (source in ('manual', 'auto')),
  add column if not exists leg_note jsonb;

comment on column public.waypoints.source is 'auto = placed by supabase/seed/route_auto.py on the depth grid; manual = placed by hand (straight line, route factor applies)';
comment on column public.waypoints.leg_note is 'Warnings for the leg ending here, e.g. [{"kind":"canal"}], [{"kind":"narrow","spots":[...]}]';
