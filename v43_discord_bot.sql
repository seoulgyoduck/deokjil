-- v43: 디스코드 봇(S봇)이 /통계채널 로 서버스탯 채널을 스스로 등록·삭제.
--      봇은 자기 토큰을 보내서 증명하고, 서버가 금고의 'discord_bot_token' 과 같을 때만 받아요(HTTPS로만 오가요).
create or replace function public.discord_counter_set(p_token text, p_channel text, p_kind text default 'members', p_template text default null, p_delete boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare t text := public.discord_token();
begin
  if t is null or p_token is distinct from t then raise exception '봇 토큰이 맞지 않아요.'; end if;
  if p_delete then delete from discord_counters where channel_id = p_channel; return json_build_object('deleted', p_channel); end if;
  insert into discord_counters(channel_id, kind, template)
    values (p_channel, coalesce(p_kind, 'members'), coalesce(nullif(p_template, ''), case p_kind when 'posts' then '📝 덕질역 글: {n}개' when 'today' then '🆕 오늘 가입: {n}명' else '👥 덕질역 회원: {n}명' end))
    on conflict (channel_id) do update set kind = excluded.kind, template = excluded.template, last_name = null, last_at = null, last_error = null;
  return (select row_to_json(c) from (select channel_id, kind, template from discord_counters where channel_id = p_channel) c);
end $$;
revoke all on function public.discord_counter_set(text, text, text, text, boolean) from public;
grant execute on function public.discord_counter_set(text, text, text, text, boolean) to anon, authenticated;

create or replace function public.discord_counter_list(p_token text) returns setof public.discord_counters
language plpgsql security definer set search_path = public stable as $$
begin
  if public.discord_token() is null or p_token is distinct from public.discord_token() then raise exception '봇 토큰이 맞지 않아요.'; end if;
  return query select * from discord_counters order by channel_id;
end $$;
revoke all on function public.discord_counter_list(text) from public;
grant execute on function public.discord_counter_list(text) to anon, authenticated;
