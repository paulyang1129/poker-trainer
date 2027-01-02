-- Reports on a player at a Friends table (APP_READINESS.md blocker 3: App Store
-- guideline 1.2 and Google Play's user-generated content policy ask for a way
-- to report abusive users). A player taps another person's seat → Report this
-- player; the friends-table function (engine/friendServer.js op 'report')
-- makes the row and stores it with the service role key.
--
-- Nobody can read, add, change or delete rows from the app: row level security
-- is on with no policies, and anon/authenticated have no grants. Read them in
-- the Supabase dashboard. People are named only by a per-table hash
-- (friendServer.js watcherKey), never by their player id; the reported seat's
-- name and the last 20 chat lines of the table are kept as they were.
-- The function allows 3 reports per person per table (REPORTS_PER_PLAYER).
--
-- NOT applied yet: Paul applies it in Supabase (with the friends-table redeploy).
create table if not exists public.friend_reports (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  table_code    text not null check (char_length(table_code) between 1 and 8),
  reported_name text not null default '' check (char_length(reported_name) <= 16),
  reported_key  text not null default '' check (char_length(reported_key) <= 40),
  reporter_key  text not null check (char_length(reporter_key) between 1 and 40),
  chat          jsonb not null default '[]'::jsonb check (jsonb_typeof(chat) = 'array' and pg_column_size(chat) < 20000),
  status        text not null default 'new' check (status in ('new', 'reviewed', 'actioned', 'dismissed'))
);
create index if not exists friend_reports_created_at_idx on public.friend_reports (created_at);

alter table public.friend_reports enable row level security;
revoke all on public.friend_reports from anon, authenticated;
