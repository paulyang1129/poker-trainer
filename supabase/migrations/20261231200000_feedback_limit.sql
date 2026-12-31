-- Feedback rate limit (second gap review #9). Anyone may still add feedback,
-- but a database trigger refuses a row when the same visitor has sent 3 in the
-- last minute or 20 in the last day, or when the table has taken 500 rows in the
-- last day from everyone together (it protects the free database from a script).
-- A visitor is the browser's own random id (visitor, sent by the app) and, when
-- the request carries one, a hash of the caller's IP address (the address itself
-- is never kept). The app shows "try again later" for the refusal (message
-- 'rate_limited').
alter table public.feedback add column if not exists visitor text not null default '' check (char_length(visitor) <= 40);
alter table public.feedback add column if not exists ip_hash text not null default '' check (char_length(ip_hash) <= 40);
create index if not exists feedback_created_at_idx on public.feedback (created_at);

-- The caller's IP address as PostgREST passes it (first x-forwarded-for entry),
-- hashed; '' when there is none.
create or replace function public.request_ip_hash() returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare
  h json;
  ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    h := null;
  end;
  ip := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1));
  ip := trim(coalesce(ip, ''));
  if ip = '' then return ''; end if;
  return md5('poker-trainer:' || ip);
end $$;

create or replace function public.feedback_rate_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n_min int;
  n_day int;
  n_all int;
begin
  new.ip_hash := public.request_ip_hash();
  new.visitor := left(coalesce(new.visitor, ''), 40);
  select count(*) into n_all from public.feedback where created_at > now() - interval '1 day';
  if n_all >= 500 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  if new.visitor <> '' or new.ip_hash <> '' then
    select count(*) filter (where created_at > now() - interval '1 minute'),
           count(*)
      into n_min, n_day
      from public.feedback
     where created_at > now() - interval '1 day'
       and ((new.visitor <> '' and visitor = new.visitor) or (new.ip_hash <> '' and ip_hash = new.ip_hash));
    if n_min >= 3 or n_day >= 20 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;

revoke all on function public.feedback_rate_limit() from public, anon, authenticated;
revoke all on function public.request_ip_hash() from public, anon, authenticated;

drop trigger if exists feedback_rate_limit on public.feedback;
create trigger feedback_rate_limit before insert on public.feedback
  for each row execute function public.feedback_rate_limit();
