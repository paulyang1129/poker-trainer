-- Cloud save (src/platform/cloudSync.js): one row per signed-in account with
-- that account's save (a snapshot of the app's synced localStorage keys, see
-- src/engine/cloudSave.js) and a revision number that every write bumps.
-- Row Level Security: an account can only see, add, change or delete its own row.

create table if not exists public.cloud_saves (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  rev        bigint not null default 1 check (rev >= 1),
  updated_at timestamptz not null default now(),
  -- engine/cloudSave.js MAX_SAVE_BYTES keeps saves well under this
  constraint cloud_saves_size check (pg_column_size(data) < 2000000)
);

alter table public.cloud_saves enable row level security;

create policy "cloud_saves_select_own" on public.cloud_saves
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "cloud_saves_insert_own" on public.cloud_saves
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "cloud_saves_update_own" on public.cloud_saves
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "cloud_saves_delete_own" on public.cloud_saves
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Signed-out visitors (the anon role) get nothing.
revoke all on public.cloud_saves from anon;
grant select, insert, update, delete on public.cloud_saves to authenticated;
