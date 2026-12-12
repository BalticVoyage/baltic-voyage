-- Jump detection compares against the last good fix BEFORE a given time, so
-- batches that arrive late (phone was offline) are not flagged as jumps.
drop function if exists public.last_good_position(text);

create function public.last_good_position(p_device text, p_before timestamptz)
returns table (recorded_at timestamptz, lat double precision, lon double precision)
language sql stable as $$
  select recorded_at, st_y(geom::geometry), st_x(geom::geometry)
  from public.positions
  where device_id = p_device and not flagged and recorded_at < p_before
  order by recorded_at desc
  limit 1;
$$;

revoke execute on function public.last_good_position(text, timestamptz) from public, anon, authenticated;
grant execute on function public.last_good_position(text, timestamptz) to service_role;
