-- How many day trips around the boat get a weather forecast (Open-Meteo is not asked about the rest).
alter table public.voyage_settings
  add column if not exists weather_reach_days int not null default 5 check (weather_reach_days between 1 and 10);
