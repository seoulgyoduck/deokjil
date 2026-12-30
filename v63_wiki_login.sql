-- v63 위키백과 계정으로 가입·로그인 (서버 함수 wiki-login이 씀)
-- · 위키백과(메타위키 OAuth 2.0) 사람 번호 sub → 덕질역 계정: auth.users.raw_app_meta_data.wm_sub
-- · 위키백과로 처음 온 사람은 가짜 주소 wm<sub>.wiki@deokjil.site로 만들고, 가입 마무리에서 진짜 이메일로 바꾸며 인증번호 확인
-- · confirm_email: 가짜 주소(@deokjil.site)인 채로는 회원이 될 수 없게 (위키 로그인 세션은 magiclink라 amr만으로는 못 가림)

create or replace function public.wm_find(p_sub text) returns uuid
language sql security definer set search_path = auth, public as $$
  select id from auth.users where raw_app_meta_data->>'wm_sub' = p_sub order by created_at limit 1
$$;
revoke all on function public.wm_find(text) from public, anon, authenticated;
grant execute on function public.wm_find(text) to service_role;

create or replace function public.confirm_email() returns boolean
language plpgsql security definer set search_path = public as $$
declare amr jsonb := coalesce(auth.jwt()->'amr', '[]'::jsonb); em text;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  if jsonb_typeof(amr) <> 'array' or not exists (
    select 1 from jsonb_array_elements(amr) e
    where e->>'method' in ('otp', 'magiclink', 'email/signup', 'email_signup', 'signup', 'email_change')) then
    raise exception '이메일 인증을 먼저 마쳐 주세요.';
  end if;
  select email into em from auth.users where id = auth.uid();
  if em is null or em ilike '%@deokjil.site' then raise exception '진짜 이메일 인증을 먼저 마쳐 주세요.'; end if;
  perform set_config('deokjil.sys', '1', true);
  update public.profiles set verified = true where id = auth.uid() and nick is not null;
  return found;
end $$;
grant execute on function public.confirm_email() to authenticated;
