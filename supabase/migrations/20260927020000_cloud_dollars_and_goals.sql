create table if not exists public.dollar_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  entry_date date not null,
  usd_amount numeric(14, 2) not null check (usd_amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check (id ~ '^[A-Za-z0-9-]{1,80}$')
);

create index if not exists dollar_entries_user_date_idx
  on public.dollar_entries (user_id, entry_date desc, id desc);

alter table public.dollar_entries enable row level security;

drop policy if exists "dollar_entries_owner_select" on public.dollar_entries;
drop policy if exists "dollar_entries_owner_insert" on public.dollar_entries;
drop policy if exists "dollar_entries_owner_update" on public.dollar_entries;
drop policy if exists "dollar_entries_owner_delete" on public.dollar_entries;

create policy "dollar_entries_owner_select" on public.dollar_entries
  for select using (auth.uid() = user_id);
create policy "dollar_entries_owner_insert" on public.dollar_entries
  for insert with check (auth.uid() = user_id);
create policy "dollar_entries_owner_update" on public.dollar_entries
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "dollar_entries_owner_delete" on public.dollar_entries
  for delete using (auth.uid() = user_id);

create table if not exists public.financial_goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  target_amount numeric(14, 2) not null check (target_amount > 0),
  manual_current numeric(14, 2) not null default 0 check (manual_current >= 0),
  monthly_contribution numeric(14, 2) not null default 0 check (monthly_contribution >= 0),
  linked_account_id uuid references public.accounts (id) on delete set null,
  color text not null default 'lime' check (color in ('lime', 'purple', 'orange')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check (id ~ '^[A-Za-z0-9-]{1,80}$')
);

create index if not exists financial_goals_user_idx
  on public.financial_goals (user_id, created_at, id);

alter table public.financial_goals enable row level security;

drop policy if exists "financial_goals_owner_select" on public.financial_goals;
drop policy if exists "financial_goals_owner_insert" on public.financial_goals;
drop policy if exists "financial_goals_owner_update" on public.financial_goals;
drop policy if exists "financial_goals_owner_delete" on public.financial_goals;

create policy "financial_goals_owner_select" on public.financial_goals
  for select using (auth.uid() = user_id);
create policy "financial_goals_owner_insert" on public.financial_goals
  for insert with check (
    auth.uid() = user_id
    and (
      linked_account_id is null
      or exists (
        select 1 from public.accounts account
        where account.id = linked_account_id and account.user_id = auth.uid()
      )
    )
  );
create policy "financial_goals_owner_update" on public.financial_goals
  for update using (auth.uid() = user_id) with check (
    auth.uid() = user_id
    and (
      linked_account_id is null
      or exists (
        select 1 from public.accounts account
        where account.id = linked_account_id and account.user_id = auth.uid()
      )
    )
  );
create policy "financial_goals_owner_delete" on public.financial_goals
  for delete using (auth.uid() = user_id);
