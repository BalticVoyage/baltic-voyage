-- Expense tracking for the crew: what we paid, in which currency, converted to euros at the day's rate.
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  day         date not null,
  amount      numeric(12, 2) not null check (amount > 0),
  currency    text not null check (currency ~ '^[A-Z]{3}$'),
  rate        numeric(14, 6) not null check (rate > 0),   -- units of currency per euro
  eur         numeric(12, 2) not null,
  category    text not null check (category in ('harbour', 'fuel', 'canal', 'food', 'eating_out', 'baby', 'travel', 'boat', 'insurance', 'sights', 'other')),
  note        text not null default '' check (length(note) <= 500),
  place       text check (length(place) <= 120),
  author_id   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists expenses_day_idx on public.expenses (day desc);
alter table public.expenses enable row level security;
create policy "crew read expenses" on public.expenses for select using (public.is_crew());
create policy "crew add expenses" on public.expenses for insert with check (public.is_crew() and author_id = auth.uid());
create policy "crew edit expenses" on public.expenses for update using (public.is_crew());
create policy "crew delete expenses" on public.expenses for delete using (public.is_crew());
grant select, insert, update, delete on public.expenses to authenticated;
grant all on public.expenses to service_role;

-- Budget per category in euros (starting from the estimate made before the trip).
create table if not exists public.expense_budgets (
  category  text primary key,
  eur       numeric(12, 2) not null check (eur >= 0)
);
alter table public.expense_budgets enable row level security;
create policy "crew read budgets" on public.expense_budgets for select using (public.is_crew());
create policy "crew write budgets" on public.expense_budgets for all using (public.is_crew()) with check (public.is_crew());
grant select, insert, update, delete on public.expense_budgets to authenticated;
grant all on public.expense_budgets to service_role;
insert into public.expense_budgets (category, eur) values
  ('harbour', 2800), ('fuel', 800), ('canal', 950), ('food', 7500), ('eating_out', 1200), ('baby', 450),
  ('travel', 2800), ('boat', 2000), ('insurance', 450), ('sights', 800), ('other', 500)
on conflict (category) do nothing;
