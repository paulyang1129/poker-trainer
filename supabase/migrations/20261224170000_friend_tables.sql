-- Play with friends, dealt by the server: one row per open table, holding the
-- whole table (deck, hole cards, pot, whose turn, chat) as the friends-table
-- Edge Function keeps it (src/engine/friendServer.js). Row Level Security is on
-- with no policies, so only the service role (the function) can read or write
-- it: no player's browser can see the deck or anyone else's cards.
create table if not exists public.friend_tables (
  code text primary key check (code ~ '^[A-Z0-9]{5}$'),
  rev integer not null default 0,
  record jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.friend_tables enable row level security;
revoke all on public.friend_tables from anon, authenticated;

create index if not exists friend_tables_updated_at on public.friend_tables (updated_at);

-- New projects don't give the service role table rights by default: the function needs them.
grant select, insert, update, delete on public.friend_tables to service_role;
