-- v41: 레일포털(KRIC) 인증키를 DB 금고(Vault)에 두고 rail 함수(service_role)만 읽게 해요.
--      (이 앱에서 함수 비밀값 입력 창을 못 띄워서. 함수 비밀값 KRIC_SERVICE_KEY 가 있으면 그걸 먼저 써요.)
-- 키 넣기/바꾸기 (SQL Editor에서, 키는 이 파일에 적지 마세요):
--   select vault.create_secret('<서비스 키>', 'kric_service_key');            -- 처음
--   select vault.update_secret((select id from vault.secrets where name='kric_service_key'), '<서비스 키>');  -- 바꿀 때
create or replace function public.kric_key() returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'kric_service_key' limit 1
$$;
revoke all on function public.kric_key() from public, anon, authenticated;
grant execute on function public.kric_key() to service_role;
