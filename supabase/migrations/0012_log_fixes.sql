-- Track points for building the log (server only), and the local days that have any.
create or replace function public.log_fixes(p_from timestamptz, p_to timestamptz)
returns table (device_id text, recorded_at timestamptz, lat double precision, lon double precision, speed_kn real, course_deg real, motion text[])
language sql stable as $$
  select device_id, recorded_at, st_y(geom::geometry), st_x(geom::geometry), speed_kn, course_deg, motion
  from public.positions
  where not flagged and recorded_at >= p_from and recorded_at < p_to
  order by recorded_at;
$$;

create or replace function public.position_days()
returns table (day date, points bigint)
language sql stable as $$
  select (recorded_at at time zone 'Europe/Copenhagen')::date, count(*)
  from public.positions where not flagged group by 1 order by 1;
$$;

revoke execute on function public.log_fixes(timestamptz, timestamptz), public.position_days() from public, anon, authenticated;
grant execute on function public.log_fixes(timestamptz, timestamptz), public.position_days() to service_role;
