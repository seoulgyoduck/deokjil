-- v47 디스코드 유튜브 새 영상 알림
-- · 디스코드 관리 패널(#/discord → 📺 영상 알림)에서 유튜브 채널을 등록하면
--   함수 supabase/functions/discord-youtube 가 5분마다 유튜브 RSS 를 보고 새 영상을 지정한 디스코드 채널에 알려요.
-- · 등록·고치기·지우기는 함수 discord-panel(서버 관리 권한 확인)만 해요. 표에는 RLS 정책이 없어서 사이트에서는 못 읽어요.

create table if not exists public.discord_yt_subs (
  id          bigserial primary key,
  guild_id    text not null,
  yt_id       text not null,              -- 유튜브 채널 번호 UC…
  yt_name     text,
  yt_thumb    text,
  channel_id  text not null,              -- 알림 보낼 디스코드 채널
  message     text,                       -- {mention} {channel} {title} {url}
  role_id     text not null default '',   -- '' 없음 · 'everyone' · 역할 번호
  shorts      boolean not null default true,
  seen        text[] not null default '{}',
  last_title  text,
  last_at     timestamptz,
  last_error  text,
  checked_at  timestamptz,
  created_by  text,
  created_at  timestamptz not null default now(),
  unique (guild_id, yt_id, channel_id)
);
create index if not exists discord_yt_subs_guild on public.discord_yt_subs (guild_id);
alter table public.discord_yt_subs enable row level security;
revoke all on public.discord_yt_subs from anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'discord-youtube';
select cron.schedule('discord-youtube', '*/5 * * * *',
  $$select net.http_post(url := 'https://hwkcgmressjfwlxbrkpk.supabase.co/functions/v1/discord-youtube', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000)$$);

-- v47b: 유튜브가 Supabase 함수 서버의 RSS 요청을 503으로 막아서, RSS 는 DB 서버(pg_net)가 받아요.
-- 함수가 discord_yt_fetch(채널 번호들) → 요청 번호들 → 잠시 뒤 discord_yt_result(요청 번호들) 로 내용을 읽어요. service_role 만.
create or replace function public.discord_yt_fetch(p_ids text[]) returns bigint[]
language plpgsql security definer set search_path = public, net as $$
declare r bigint[] := '{}'; i text;
begin
  if coalesce(array_length(p_ids, 1), 0) > 50 then raise exception 'too many'; end if;
  foreach i in array coalesce(p_ids, '{}') loop
    if i !~ '^UC[A-Za-z0-9_-]{22}$' then raise exception 'bad channel id'; end if;
    r := r || net.http_get('https://www.youtube.com/feeds/videos.xml?channel_id=' || i, timeout_milliseconds := 10000);
  end loop;
  return r;
end $$;
create or replace function public.discord_yt_result(p_reqs bigint[]) returns table(id bigint, status int, body text, err text)
language sql security definer set search_path = public, net stable as $$
  select r.id, r.status_code, r.content, r.error_msg from net._http_response r where r.id = any(p_reqs) $$;
revoke all on function public.discord_yt_fetch(text[]) from public, anon, authenticated;
revoke all on function public.discord_yt_result(bigint[]) from public, anon, authenticated;
grant execute on function public.discord_yt_fetch(text[]) to service_role;
grant execute on function public.discord_yt_result(bigint[]) to service_role;

-- v47c: 5분마다 도는 함수 호출이 pg_net 통로를 잡고 있는 동안엔 그 안에서 보낸 요청이 처리되지 않아서 두 단계로 나눔.
--   'discord-youtube-fetch' (*/5) discord_yt_queue() 가 RSS 를 미리 받아 두고 → 'discord-youtube' (1-59/5) 함수가 읽어서 알림.
create table if not exists public.discord_yt_reqs (yt_id text primary key, req_id bigint not null, at timestamptz not null default now());
alter table public.discord_yt_reqs enable row level security;
revoke all on public.discord_yt_reqs from anon, authenticated;
create or replace function public.discord_yt_queue() returns int
language plpgsql security definer set search_path = public, net as $$
declare i text; n int := 0;
begin
  delete from discord_yt_reqs where yt_id not in (select yt_id from discord_yt_subs);
  for i in select distinct yt_id from discord_yt_subs where yt_id ~ '^UC[A-Za-z0-9_-]{22}$' loop
    insert into discord_yt_reqs (yt_id, req_id, at) values (i, net.http_get('https://www.youtube.com/feeds/videos.xml?channel_id=' || i, timeout_milliseconds := 10000), now())
      on conflict (yt_id) do update set req_id = excluded.req_id, at = excluded.at;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.discord_yt_queue() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname in ('discord-youtube', 'discord-youtube-fetch');
select cron.schedule('discord-youtube-fetch', '*/5 * * * *', $$select public.discord_yt_queue()$$);
select cron.schedule('discord-youtube', '1-59/5 * * * *',
  $$select net.http_post(url := 'https://hwkcgmressjfwlxbrkpk.supabase.co/functions/v1/discord-youtube', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000)$$);
