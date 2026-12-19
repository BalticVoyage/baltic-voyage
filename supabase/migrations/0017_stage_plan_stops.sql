-- Flexible stops: a stage can be sailed in two days with a night at a fallback harbour.
-- The first part ('to') and the rest ('from') are separate rows of the same stage, on different days.
alter table public.stage_plans add column if not exists stop_id uuid references public.fallback_harbours(id) on delete set null;
alter table public.stage_plans add column if not exists part text check (part in ('to', 'from'));
alter table public.stage_plans drop constraint if exists stage_plans_pkey;
alter table public.stage_plans add primary key (plan_id, from_wp, day);
