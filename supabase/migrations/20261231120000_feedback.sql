-- Feedback (Help → Send feedback, src/platform/cloudSync.js sendFeedback): one
-- row per message. Anyone using the app may add a row; nobody can read, change
-- or delete rows from the app (read them in the Supabase dashboard).
create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text not null default 'idea' check (kind in ('idea', 'problem', 'other')),
  message    text not null check (char_length(message) between 1 and 2000),
  contact    text not null default '' check (char_length(contact) <= 200),
  page       text not null default '' check (char_length(page) <= 100),
  user_agent text not null default '' check (char_length(user_agent) <= 300)
);

alter table public.feedback enable row level security;

create policy "feedback_insert_anyone" on public.feedback
  for insert to anon, authenticated with check (true);

revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon, authenticated;
