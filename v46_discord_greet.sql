-- v46: 디스코드 환영·작별 인사 — 설정은 discord_guild_settings.data.welcome / .goodbye (덕질역 디스코드 관리 패널에서 바꿈)
--      { on, channel, text, card, theme, bg, title, subtitle, footer }
--      S봇(cogs/greet.py)이 이 RPC 로 서버 설정을 읽어요(1분 캐시). 봇 토큰으로 증명.
create or replace function public.discord_guild_get(p_token text, p_guild text)
returns jsonb language plpgsql security definer set search_path = public stable as $$
begin
  if not discord_bot_ok(p_token) then raise exception '봇 토큰이 맞지 않아요.'; end if;
  return coalesce((select data from discord_guild_settings where guild_id = p_guild), '{}'::jsonb);
end $$;
revoke all on function public.discord_guild_get(text, text) from public;
grant execute on function public.discord_guild_get(text, text) to anon, authenticated;
