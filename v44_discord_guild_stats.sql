-- v44: 디스코드 서버스탯 확장 — 그 디스코드 서버의 전체·사람·봇 수도 (통계 채널은 음성 채널만)
--   kind: members·posts·today(덕질역) / all·humans·bots(그 디스코드 서버)
--   서버 인원은 함수가 디스코드에 물어봐요(전체=approximate_member_count, 사람·봇=멤버 목록. 봇에 Server Members Intent 필요).
alter table public.discord_counters add column if not exists guild_id text;
alter table public.discord_counters drop constraint if exists discord_counters_kind_check;
alter table public.discord_counters add constraint discord_counters_kind_check check (kind in ('members', 'posts', 'today', 'all', 'humans', 'bots'));
alter table public.discord_counters drop constraint if exists discord_counters_guild_check;
alter table public.discord_counters add constraint discord_counters_guild_check check (kind in ('members', 'posts', 'today') or guild_id ~ '^[0-9]{5,25}$');

drop function if exists public.discord_counter_set(text, text, text, text, boolean);
drop function if exists public.discord_counter_set(text, text, text, text, boolean, text, text);
create or replace function public.discord_counter_set(p_token text, p_channel text, p_kind text default 'members', p_template text default null,
  p_delete boolean default false, p_guild text default null)
returns json language plpgsql security definer set search_path = public as $$
declare t text := public.discord_token();
begin
  if t is null or p_token is distinct from t then raise exception '봇 토큰이 맞지 않아요.'; end if;
  if p_delete then delete from discord_counters where channel_id = p_channel; return json_build_object('deleted', p_channel); end if;
  insert into discord_counters(channel_id, kind, template, guild_id)
    values (p_channel, coalesce(p_kind, 'members'),
      coalesce(nullif(p_template, ''), case p_kind when 'posts' then '📝 덕질역 글: {n}개' when 'today' then '🆕 오늘 가입: {n}명'
        when 'all' then '👪 전체 인원: {n}명' when 'humans' then '🙋 사람: {n}명' when 'bots' then '🤖 봇: {n}개' else '👥 덕질역 회원: {n}명' end),
      p_guild)
    on conflict (channel_id) do update set kind = excluded.kind, template = excluded.template, guild_id = excluded.guild_id,
      last_name = null, last_at = null, last_error = null;
  return (select row_to_json(c) from (select channel_id, kind, template, guild_id from discord_counters where channel_id = p_channel) c);
end $$;
revoke all on function public.discord_counter_set(text, text, text, text, boolean, text) from public;
grant execute on function public.discord_counter_set(text, text, text, text, boolean, text) to anon, authenticated;
alter table public.discord_counters drop constraint if exists discord_counters_ch_type_check;
alter table public.discord_counters drop column if exists ch_type;
