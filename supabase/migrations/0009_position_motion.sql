-- Motion state the iPhone reports with each fix (Overland "motion": walking, running, cycling,
-- driving, stationary). Used later to tell sailing days from trips ashore.
alter table public.positions add column if not exists motion text[];
