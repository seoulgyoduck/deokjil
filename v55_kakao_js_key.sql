-- v55: 길찾기 지도(카카오맵 JavaScript SDK) 키 금고
-- 카카오 디벨로퍼스 → 덕질역 앱 → 앱 키의 'JavaScript 키' + 플랫폼 → Web 사이트 도메인에 https://deokjil.xyz (www 도) 등록
--   select vault.create_secret('<JavaScript 키>', 'kakao_js_key');
-- JS 키는 원래 화면 코드에 드러나는 공개 키예요(등록한 도메인에서만 동작). trip 함수 /kjs 가 돌려줘요.
create or replace function public.kakao_js_key() returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'kakao_js_key' limit 1
$$;
revoke all on function public.kakao_js_key() from public, anon, authenticated;
grant execute on function public.kakao_js_key() to service_role;
