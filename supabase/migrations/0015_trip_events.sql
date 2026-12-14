-- Fixed dates during the trip (weddings, visits): the boat has to wait in a harbour, ideally near an airport.
-- kind 'away': the crew leaves the boat; 'harbour': someone stays aboard but the boat does not sail.
create table if not exists public.trip_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 80),
  starts      date not null,
  ends        date not null check (ends >= starts),
  kind        text not null default 'away' check (kind in ('away', 'harbour')),
  destination text check (length(destination) <= 80),
  created_at  timestamptz not null default now()
);
alter table public.trip_events enable row level security;
create policy "members read trip events" on public.trip_events for select using (public.is_member());
create policy "crew write trip events" on public.trip_events for all using (public.is_crew()) with check (public.is_crew());
grant select, insert, update, delete on public.trip_events to authenticated;
grant all on public.trip_events to service_role;

insert into public.trip_events (title, starts, ends, kind, destination)
select * from (values
  ('Wedding in Paris', date '2027-06-18', date '2027-06-22', 'away', 'Paris'),
  ('Wedding in Alsace', date '2027-08-19', date '2027-08-23', 'away', 'Alsace (Strasbourg, Basel-Mulhouse)'),
  ('Wedding near Paris (skipper stays aboard)', date '2027-09-04', date '2027-09-07', 'harbour', 'Paris')
) v where not exists (select 1 from public.trip_events);
