-- v42: 디스코드 서버스탯 — 음성 채널 이름에 덕질역 숫자(회원 수 등)를 5분마다 반영
-- · 봇 토큰은 금고(Vault) 'discord_bot_token' (넣기: select vault.create_secret('<토큰>', 'discord_bot_token');)
-- · 채널 목록은 discord_counters 표 (운영진/SQL만). 예:
--     insert into discord_counters(channel_id, kind, template) values ('123…', 'members', '👥 덕질역 회원: {n}명');
--   kind: members(회원) · posts(글) · today(오늘 가입)
-- · 함수 supabase/functions/discord-stats 를 pg_cron 이 5분마다 불러요(디스코드는 채널 이름을 10분에 2번까지만 바꿀 수 있어요).
create extension if not exists pg_net;

create table if not exists public.discord_counters (
  channel_id text primary key check (channel_id ~ '^[0-9]{5,25}$'),
  kind text not null default 'members' check (kind in ('members', 'posts', 'today')),
  template text not null default '👥 덕질역 회원: {n}명' check (char_length(template) between 1 and 90 and position('{n}' in template) > 0),
  last_name text, last_at timestamptz, last_error text
);
alter table public.discord_counters enable row level security;
drop policy if exists dc_admin on public.discord_counters;
create policy dc_admin on public.discord_counters for all using (public.is_admin()) with check (public.is_admin());

-- 숫자 (누구나 볼 수 있는 통계)
create or replace function public.site_counts() returns json
language sql security definer set search_path = public stable as $$
  select json_build_object(
    'members', (select count(*) from profiles where nick is not null and (verified or role in ('admin', 'author'))),
    'posts', (select count(*) from posts where publish_at is null or publish_at <= now()),
    'today', (select count(*) from profiles where nick is not null and (verified or role in ('admin', 'author'))
               and created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')));
$$;
grant execute on function public.site_counts() to anon, authenticated, service_role;

-- 봇 토큰 (함수만)
create or replace function public.discord_token() returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'discord_bot_token' limit 1
$$;
revoke all on function public.discord_token() from public, anon, authenticated;
grant execute on function public.discord_token() to service_role;

-- 5분마다
select cron.unschedule(jobid) from cron.job where jobname = 'discord-stats';
select cron.schedule('discord-stats', '*/5 * * * *',
  $$select net.http_post(url := 'https://hwkcgmressjfwlxbrkpk.supabase.co/functions/v1/discord-stats', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 15000)$$);
