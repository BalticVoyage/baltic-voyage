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
Forecasts are cached for 30 minutes.
