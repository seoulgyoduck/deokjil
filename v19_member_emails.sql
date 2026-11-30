-- 덕질역 v19: 회원 이메일 보기
--   · 이메일 가입·Google·GitHub로 받은 이메일은 Supabase 인증 데이터(auth.users, auth.identities)에 저장돼 있어요.
--   · 관리자 센터 회원 목록에서 볼 수 있게, 운영진만 부를 수 있는 함수를 만들어요.
--   · profiles 표는 누구나 읽을 수 있어서 이메일을 거기에 복사하지 않아요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v18 다음에 실행)

drop function if exists public.member_emails();
create function public.member_emails()
returns table (user_id uuid, email text, providers text[], linked jsonb)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '운영진만 볼 수 있어요.'; end if;
  return query
  select u.id,
         -- 운영진 계정의 닉네임용 가짜 이메일(…@deokjil.site)은 빼요
         (case when u.email ilike '%@deokjil.site' then null else u.email end)::text,
         coalesce(array_agg(distinct i.provider) filter (where i.provider is not null), '{}')::text[],
         -- Google·GitHub 계정이 알려 준 이메일: {"google": "...", "github": "..."}
         coalesce(jsonb_object_agg(i.provider, i.identity_data->>'email')
                    filter (where i.provider in ('google', 'github')), '{}'::jsonb)
  from auth.users u
  left join auth.identities i on i.user_id = u.id
  group by u.id, u.email;
end $$;
revoke all on function public.member_emails() from public, anon;
grant execute on function public.member_emails() to authenticated;
