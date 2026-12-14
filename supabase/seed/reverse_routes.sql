-- One-off (Dec 2026): sail both routes the other way round, counter-clockwise:
-- out along the south (Germany/Poland or Bornholm/Gotland), back over Finland, Stockholm and the Göta Canal.
-- In the prevailing westerlies that puts the long open legs on a reach or downwind.
--
-- Each waypoint carries what describes the leg INTO it (mode, source, leg_note). Reversed, the leg
-- between old points j-1 and j runs into j-1, so those three move one point back. Waypoint ids stay.
-- Running this a second time turns the routes back (apart from the start point's own attributes).
begin;

-- Keep a copy of the old order and the saved day plans (they point the wrong way now).
insert into app_state (key, value)
select 'routes_clockwise_backup', jsonb_build_object(
  'waypoints', (select jsonb_agg(to_jsonb(w)) from waypoints w),
  'stage_plans', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from stage_plans s))
on conflict (key) do nothing;

delete from stage_plans;

with w as (
  select id, seq, max(seq) over (partition by plan_id) n,
         lead(mode)     over (partition by plan_id order by seq) nmode,
         lead(source)   over (partition by plan_id order by seq) nsource,
         lead(leg_note) over (partition by plan_id order by seq) nnote
  from waypoints
)
update waypoints set seq = w.n - w.seq + 100000,
       mode = coalesce(w.nmode, 'sail'),
       source = coalesce(w.nsource, 'manual'),
       leg_note = w.nnote
from w where waypoints.id = w.id;
update waypoints set seq = seq - 100000;

-- Karlskrona: the straight (unrouted) leg now starts at Karlskrona and runs past "Karlskrona approach"
-- to Kristianopel, so its note belongs on Kristianopel.
update waypoints k set leg_note = a.leg_note
from waypoints a
where a.name = 'Karlskrona approach' and k.plan_id = a.plan_id and k.seq = a.seq + 1 and a.leg_note is not null;
update waypoints set leg_note = null where name = 'Karlskrona approach';

-- Auto turn points are named "From – To (n)": swap the ends and count from the new start.
with t as (
  select id, m[1] a, m[2] b, m[3]::int k, count(*) over (partition by plan_id, m[1], m[2]) c
  from (select id, plan_id, regexp_match(name, '^(.*?) – (.*) \((\d+)\)$') m from waypoints where kind = 'turn') x
  where m is not null
)
update waypoints set name = t.b || ' – ' || t.a || ' (' || (t.c + 1 - t.k) || ')' from t where waypoints.id = t.id;

update route_plans set description = 'Counter-clockwise: out along Møn, Rügen and the Polish coast, past Kaliningrad (one overnight leg) to Lithuania, Latvia and west Estonia, then Helsinki, the Finnish archipelago, Åland, Stockholm, the Göta Canal and the Swedish west coast home.'
where name like 'A:%';
update route_plans set description = 'Counter-clockwise: out via Skåne, Bornholm, the Swedish south-east coast, Öland and Gotland, across to Latvia (one overnight leg Fårösund–Ventspils), west Estonia, Helsinki, the Finnish archipelago, Åland, Stockholm, the Göta Canal and the Swedish west coast home.'
where name like 'B:%';

commit;
