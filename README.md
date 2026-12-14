# Baltic Voyage

Private family sailing journal for a Baltic summer (Brøndby → Göta Canal → Stockholm → Finland → Estonia → home).
Crew post logbook entries and photos; invited family and friends follow the live track and comment.

**Stack:** Next.js (web app, installable on iPhone/iPad home screen) · Supabase (Postgres + PostGIS, login, storage) ·
MapLibre + OpenFreeMap + OpenSeaMap · Overland iPhone app for background GPS tracking · Open-Meteo for weather.

## Status

- [x] Slice 1: invite-only login (DE/FR/EN), Overland ingest with GPS-jamming filter, live track map
- [x] Slice 2: logbook posts with photos/videos (crew), crew-only notes, comments + reactions (followers), auto-translation via DeepL
- [ ] Slice 3: planned route (two return options), plan vs actual
- [ ] Slice 4: weather windows (Open-Meteo + polars + family limits), baby tools
- [ ] Later: photo book PDF

## Setup

1. **Supabase**: create a project (region: EU, e.g. Frankfurt). In the SQL editor run the files in `supabase/migrations/` in order.
   - Authentication → URL configuration: Site URL `https://voyage.mo-de-sign.de`, redirect URL `https://voyage.mo-de-sign.de/auth/callback`
     (and `http://localhost:3000/auth/callback` for development).
   - Invite people: Authentication → Users → Invite user. Make the crew crew:
     `update profiles set role = 'crew' where id in (select id from auth.users where email in ('…', '…'));`
2. **Environment**: copy `.env.example` to `.env.local` and fill in the values (same values in the hosting provider).
3. **Run locally**: `npm install`, `npm run dev`, open http://localhost:3000. Tests: `npm test`.
4. **Overland** (each crew iPhone): install *Overland GPS Tracker* from the App Store → Settings → Receiver Endpoint
   `https://voyage.mo-de-sign.de/api/overland?device=<name>`, Access Token = `OVERLAND_TOKEN`.
   Suggested: tracking mode "significant change" off, desired accuracy "best", points per batch 50, send interval 5 min.
5. **Subdomain**: in the DNS settings of mo-de-sign.de add a CNAME `voyage` pointing to the hosting provider.

## Deploys

Every push to `main` deploys to Netlify (https://baltic-voyage.netlify.app). The repository is public because the
Netlify free plan blocks builds of private repositories for unrecognised commit authors. No secrets live in the repo:
keys are set as environment variables in Netlify and Supabase.

## Track filtering

`src/lib/track.ts` flags fixes with poor accuracy or impossible jumps (> 25 kn between fixes) — GPS jamming and spoofing
are common in the Gulf of Finland and near Kaliningrad. Flagged points are stored but hidden from the map.

## Weather windows (`/weather`)

For the next stages of the active plan, the app sails each stage through the Open-Meteo forecast
(wind: DMI HARMONIE → DWD ICON → ECMWF; waves: Open-Meteo marine) using the boat polars
(`src/lib/polar.ts` × polar factor), and motors when sailing speed drops below the motor threshold.
Each departure time is judged against the family limits in `voyage_settings`
(wind, gusts, waves, beating wind, hours per day, arrival before sunset) and the best departure per day is shown.
Logic: `src/lib/weather.ts` (pure, tested), data: `src/lib/openMeteo.ts`, glue: `src/lib/windows.ts`.

Only stages within *weather reach* (Plan settings: day trips × max stage around the last GPS fix) get forecasts.

### Plan → our plan → day
- `/weather/plan`: three options (steady, make miles, easy for the baby) from `src/lib/planner.ts` (pure, tested):
  waits for weather, rests after `max_days_in_a_row` and planned harbour nights, doubles short stages when making miles.
  Every day can be changed by hand (⚓ stay, or tap a departure time); the choices live in the address
  (`?fix=2027-06-20~stay,2027-06-21~<unix>`) and the days after them are planned again.
  The crew saves one as the plan (`stage_plans`).
- `/weather`: matrix of stages × days with the saved plan outlined; planned cells and the list show the saved
  departure (as forecast now), so the times match the plan page; every cell opens the day.
- `/weather/day`: hourly wind with the spread of the three models, what each model says, departures,
  "sail this stage on …" (later stages move to the next good day) and "leave at … instead".
- `/weather/harbour`: harbour-day ideas from `harbour_places` (Overture places near each harbour,
  `supabase/seed/places_fetch.py` + `places_near.py`) plus the crew's harbour notes.
- Confidence = spread between the models (under 4 kn high, under 8 kn medium, else low).

### Forecast store and hourly job
Open-Meteo answers are saved in `forecast_cache` (server only). `netlify/functions/weather-cron.mjs`
runs hourly and calls `/api/cron/weather`, which refreshes forecasts older than ~3 h for the stages in reach
and sends alerts. Pages use saved forecasts; if Open-Meteo refuses (shared daily quota), an older one
(up to 36 h) is shown with its time. The route refuses to run more than once in 50 minutes.
For local testing without quota: `OPEN_METEO_FAKE=1 npm run dev` (made-up data, bypasses the store).

### Phone alerts (Web Push)
`/weather` → "Turn on alerts" (on the iPhone: add the site to the Home Screen first). Subscriptions in
`push_subscriptions`, keys in `app_state` (`vapid`), service worker `public/sw.js`, sending in `src/lib/push.ts`,
rules in `src/lib/alerts.ts`: a planned day changing Good/Possible/Stay, wind or gusts changing by 5 kn or more
(each change once), and an optional morning summary after 07:00.

## Direction of the routes

Both routes run counter-clockwise: out along the south (Germany and Poland, or Bornholm, Öland and Gotland), north to Estonia and Helsinki, back over the Finnish archipelago, Åland, Stockholm, the Göta Canal and the Swedish west coast. With the prevailing south-westerly to westerly winds of the Baltic summer that keeps most long open legs on a reach or downwind, and leaves the sheltered archipelagos and the canal for the end of the season. The seed scripts write the routes clockwise; `supabase/seed/reverse_routes.sql` turns them around (it moves each leg's mode, source and notes to the other end of the leg and keeps a copy of the old order in `app_state.routes_clockwise_backup`).

## Routes around land and shallows (`supabase/seed/route_auto.py`)

The stops of both plans live in `supabase/seed/gen_routes.py`. `route_auto.py` routes every sailing leg on the
EMODnet Bathymetry depth grid (~115 m cells): least-cost path through water of at least 3 m (2 m with a warning),
staying ~500 m off shallows where there is room and outside Russian waters off Kaliningrad, then simplified to turn
points. Legs it cannot route stay straight lines with a note (`waypoints.leg_note`): canals, rivers and lakes
(no sea depth data), passages narrower than the grid, long detours, harbours far from usable water.
See `route_report.md` for the latest run.

    pip install numpy scipy scikit-image tifffile
    python3 supabase/seed/route_auto.py   # writes routes.sql + route_report.md; depth tiles cached in .bathy-cache/

Legs the depth grid cannot do (canals, rivers, lakes, some coastal approaches) are then traced by
`route_inland.py` on OpenStreetMap water (lake/river polygons, canal centre lines, coastline), read from the
Overture Maps open data on S3 (`pip install pyarrow shapely pillow`). These carry a note: no depth data there.

Then run `routes.sql` in the Supabase SQL editor (it replaces both seeded plans).
**Not for navigation**: small rocks, buoyed channels, bridges, wind farms and restricted areas are not in the data.

## Wind map (`/weather/map?stage=N&dep=<unix>`)

Linked from every departure time on the weather page. Shows the forecast wind on a coarse grid around the stage
(≤ 56 Open-Meteo points, cached for an hour) as colour shading plus animated particles, with a time slider, and the
boat at its simulated position along the planned route (`simulate(..., { trace: true })`).
Open-Meteo's free quota is counted per internet address; cloud servers share addresses, so a request is retried once
and cached forecasts are served while they refresh.

## Logbook (crew) and our days (family)

- The hourly job (`/api/cron/weather`) also runs `runLogJob` (`src/lib/logbook.ts`): it rebuilds today and
  yesterday (boat time, `src/lib/tz.ts`) from the track and fills in up to three older days that have a track
  but no log yet. One row per day in `log_days`; the crew's taps in `log_events`.
- `src/lib/logDay.ts` (pure, tested) splits the day into moving segments and calls each one water or land:
  faster than 9 kn = vehicle or ferry; iPhone motion "walking"/"cycling" = land; slow and short without motion
  data = probably a walk (marked unsure). Day kind: sailing, harbour, ashore or mixed; the crew can correct it.
- Weather that was: Open-Meteo for the day at the middle of the track (historical forecast API after 80 days).
- `/log` and `/log/<day>` (crew only): track, numbers, weather vs. plan, log lines (A = automatic, T = tapped),
  quick buttons (engine on/off gives engine hours), notes (optionally crew only), "Write today's story".
- `/journal` (everyone): one card per day, newest first, as Story (posts of that day) or Sea log (numbers, wind,
  log lines). Posts carry the day they belong to (`posts.day`).
- At 20:00 boat time on sailing days the crew gets a phone alert that the day's log is ready.
- Track points older than 3 days are thinned to one a minute per phone (`thin_positions`, run by the hourly job).
- Family can see Plan and Weather but not change anything (database policies allow writes for crew only); the Log tab is crew only.

## Costs (crew only, `/expenses`)

- Enter an amount, a currency (EUR, DKK, SEK, PLN, NOK, CHF, GBP, USD) and a category. Date, place and note are optional; the place defaults to today's harbour from the log.
- Each expense is turned into euros with that day's ECB rate (Frankfurter, saved once a day in `app_state.fx`) and keeps that rate. If the rates can't be reached, fixed approximate rates are used.
- Budgets per category live in `expense_budgets` and can be changed on the page. Groceries were cut from €7,500 to €3,500, so the budget is now €16,250 in total.
- The daily pace leaves out boat, insurance and travel, and anything outside the trip dates. From the third day of the trip it projects the total.
- `/expenses/export` gives a CSV that opens in Excel or Numbers.
- Tables `expenses` and `expense_budgets` (migration 0014): only crew can read or write them. Family never sees the tab, and the page sends them back to the map.
- **So far:** from the first day of the trip the page also compares what was spent up to today with what the budget allows by today. The daily categories share their budget evenly over the trip days, and one-off costs (flights, boat, insurance) count as planned up to their budget. A running-total chart shows both lines day by day, and each category bar has a mark for where it should be today. `?on=YYYY-MM-DD` looks at another day.

## Fixed dates on the route (`/plan`)

- Table `trip_events` (migration 0015): weddings and other fixed dates. `away` means everyone leaves the boat; `harbour` means someone stays aboard but the boat does not sail. Everyone can read them, and the crew adds or removes them on the plan page.
- `src/lib/schedule.ts` works out a rough day-by-day schedule from the plan settings: one stage per sailing day, harbour days per week, the most sailing days in a row, the nights planned at a harbour, and no sailing on fixed dates. There is no weather in it. Once the trip has started it works from today and the next stage.
- The plan page shows this as a timeline (sailing days, harbour days, fixed dates and the planned end), a card per fixed date with the harbour and the nearest airport (`src/lib/airports.ts`, straight-line distance), numbered pins on the map, and an approximate date on each stage.

## Wind map: hour by hour

`/weather/map` has a table with one row per hour of the passage. Each row shows the course to steer along the route, the wind (speed, gusts and where it comes from), the wind angle with the side it comes over, and the point of sail (upwind, close-hauled, beam reach, broad reach, running). It also shows the expected boat speed, or "motor". A small boat drawing shows where the wind comes from. Tap a row to move the map to that hour.

## Login by code

The login email holds a 6-digit code and a link. On the iPhone, email links always open in Safari, and Safari keeps a separate login from the app on the home screen. So the login page asks for the code, which works inside the home-screen app: iOS offers the code from Mail above the keyboard. The link still works for computers.

- The address waiting for its code sits in an httpOnly cookie (`login_email`, 1 h, path `/login`).
- Supabase settings, changed through the Management API: `mailer_otp_length` 6, and the magic-link template shows `{{ .Token }}` above the links. The code and the link are valid for 1 hour, and only the newest code counts.
- Sessions in this project have no time limit and no inactivity timeout, and the cookie lasts about 400 days. So a device stays logged in until it logs out.
