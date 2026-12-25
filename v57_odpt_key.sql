-- v57: 일본 전철 실시간(jp-rail 함수)용 ODPT 개발자 키를 DB 금고(Vault)에 두고 service_role만 읽게 해요.
--      키가 없어도 도에이(都営) 노선은 공개 API로 나와요. 키를 넣으면 도쿄메트로·JR동일본 등도 나와요.
-- 키 받기: https://developer.odpt.org/ 에서 회원 가입 → 개발자 키(consumerKey)
-- 키 넣기 (SQL Editor에서, 키는 이 파일에 적지 마세요):
--   select vault.create_secret('<ODPT 키>', 'odpt_key');
--   select vault.update_secret((select id from vault.secrets where name='odpt_key'), '<ODPT 키>');  -- 바꿀 때
create or replace function public.odpt_key() returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'odpt_key' limit 1
$$;
revoke all on function public.odpt_key() from public, anon, authenticated;
grant execute on function public.odpt_key() to service_role;
