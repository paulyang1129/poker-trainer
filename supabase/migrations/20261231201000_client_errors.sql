-- Client error reports (second gap review #8): when the app's error screen
-- shows, or a script error or unhandled rejection reaches the window, the app
-- sends a short report (platform/errorReports.js). No personal data: the
-- error's message and the first lines of its stack (file names and line
-- numbers of the app's own code), the screen it happened on, the app's version
-- and a random id for this browser. Anyone may add a row; nobody can read,
-- change or delete rows from the app (read them in the Supabase dashboard).
-- A trigger keeps it small: 10 reports an hour per visitor, 2,000 a day in all.
create table if not exists public.client_errors (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text not null default 'error' check (kind in ('render', 'error', 'rejection')),
  message    text not null check (char_length(message) between 1 and 300),
  stack      text not null default '' check (char_length(stack) <= 1000),
  screen     text not null default '' check (char_length(screen) <= 60),
  version    text not null default '' check (char_length(version) <= 40),
  visitor    text not null default '' check (char_length(visitor) <= 40),
  ip_hash    text not null default '' check (char_length(ip_hash) <= 40)
);
create index if not exists client_errors_created_at_idx on public.client_errors (created_at);

alter table public.client_errors enable row level security;

create policy "client_errors_insert_anyone" on public.client_errors
  for insert to anon, authenticated with check (true);

revoke all on public.client_errors from anon, authenticated;
grant insert on public.client_errors to anon, authenticated;

create or replace function public.client_errors_rate_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n_all int;
  n_hour int;
begin
  new.ip_hash := public.request_ip_hash();
  select count(*) into n_all from public.client_errors where created_at > now() - interval '1 day';
  if n_all >= 2000 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  if new.visitor <> '' or new.ip_hash <> '' then
    select count(*) into n_hour from public.client_errors
     where created_at > now() - interval '1 hour'
       and ((new.visitor <> '' and visitor = new.visitor) or (new.ip_hash <> '' and ip_hash = new.ip_hash));
    if n_hour >= 10 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;

revoke all on function public.client_errors_rate_limit() from public, anon, authenticated;

drop trigger if exists client_errors_rate_limit on public.client_errors;
create trigger client_errors_rate_limit before insert on public.client_errors
  for each row execute function public.client_errors_rate_limit();
