-- Push tokens for the iPhone and Android app (APP_BUILD.md "Push
-- notifications"). NOT APPLIED: Paul applies it when he turns on push
-- (OWNER_STEPS.md). The app works without it: a token that can't be saved is
-- simply not saved.
--
-- One row per phone: the push token Apple or Google gave the app, the platform,
-- and player_hash = SHA-256 of the phone's Friends player id (hex). The raw id
-- (which proves a seat is yours) is never stored. The friends-table function,
-- which knows each seat's player id, hashes it the same way to find the phones
-- to tell "your turn". Anyone may add a row (a phone has no sign-in to prove);
-- nobody can read, change or delete rows from the app. A trigger caps it at
-- 20,000 rows added a day in all.
create table if not exists public.push_tokens (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  token       text not null unique check (char_length(token) between 20 and 4096),
  platform    text not null check (platform in ('ios', 'android')),
  player_hash text not null check (player_hash ~ '^[0-9a-f]{64}$'),
  app         text not null default '' check (char_length(app) <= 40)
);
create index if not exists push_tokens_player_idx on public.push_tokens (player_hash);

alter table public.push_tokens enable row level security;

create policy "push_tokens_insert_anyone" on public.push_tokens
  for insert to anon, authenticated with check (true);

revoke all on public.push_tokens from anon, authenticated;
grant insert on public.push_tokens to anon, authenticated;

create or replace function public.push_tokens_daily_cap() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.push_tokens where created_at > now() - interval '1 day') >= 20000 then
    raise exception 'rate_limited';
  end if;
  return new;
end $$;

drop trigger if exists push_tokens_daily_cap on public.push_tokens;
create trigger push_tokens_daily_cap before insert on public.push_tokens
  for each row execute function public.push_tokens_daily_cap();
