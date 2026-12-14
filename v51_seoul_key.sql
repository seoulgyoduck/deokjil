-- v51: 서울 열린데이터광장 인증키를 DB 금고(Vault)에 두고 rail 함수(service_role)만 읽게 해요.
--      열차 시각표를 레일포털 대신 서울 열린데이터광장(SearchSTNTimeTableByIDService)에서 받아요.
-- 키 넣기/바꾸기 (SQL Editor에서, 키는 이 파일에 적지 마세요):
--   select vault.create_secret('<인증키>', 'seoul_open_key');            -- 처음
--   select vault.update_secret((select id from vault.secrets where name='seoul_open_key'), '<인증키>');  -- 바꿀 때
create or replace function public.seoul_open_key() returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'seoul_open_key' limit 1
$$;
revoke all on function public.seoul_open_key() from public, anon, authenticated;
grant execute on function public.seoul_open_key() to service_role;
