-- v54: 길찾기 장소 검색(카카오 로컬) 키 금고
-- 카카오 디벨로퍼스 → 내 애플리케이션 → 앱 키의 'REST API 키' (제품 설정 → 카카오맵 '사용 설정' ON)
-- SQL Editor 에서 아래 한 줄을 키를 넣어 실행:
--   select vault.create_secret('<REST API 키>', 'kakao_rest_key');            -- 처음
--   select vault.update_secret((select id from vault.secrets where name='kakao_rest_key'), '<REST API 키>');  -- 바꿀 때
create or replace function public.kakao_key() returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'kakao_rest_key' limit 1
$$;
revoke all on function public.kakao_key() from public, anon, authenticated;
grant execute on function public.kakao_key() to service_role;
