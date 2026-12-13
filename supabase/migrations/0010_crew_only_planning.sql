-- The day-by-day sailing plan is for the crew only (family sees the journal and the map).
drop policy if exists "members read stage plans" on public.stage_plans;
create policy "crew read stage plans" on public.stage_plans for select using (public.is_crew());
