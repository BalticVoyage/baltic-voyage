-- Family and friends may look at the sailing plan again (read only; writes stay crew-only).
drop policy if exists "crew read stage plans" on public.stage_plans;
create policy "members read stage plans" on public.stage_plans for select using (public.is_member());

-- Older track points thinned to one a minute per phone (the hourly job, for points older than 3 days).
-- Keeps a good fix over a flagged one, and the first of the minute.
create or replace function public.thin_positions(p_from timestamptz, p_to timestamptz)
returns int language sql as $$
  with ranked as (
    select id, row_number() over (partition by device_id, date_trunc('minute', recorded_at) order by flagged, recorded_at) as rn
    from public.positions
    where recorded_at >= p_from and recorded_at < p_to
  ), gone as (
    delete from public.positions p using ranked r where p.id = r.id and r.rn > 1 returning 1
  )
  select count(*)::int from gone;
$$;
revoke execute on function public.thin_positions(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.thin_positions(timestamptz, timestamptz) to service_role;
