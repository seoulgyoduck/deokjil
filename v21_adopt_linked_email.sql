-- 덕질역 v21: 예전 닉네임 계정에 연동한 이메일을 진짜 로그인 이메일로
--   · 이메일 없이 닉네임으로 가입하던 시절 계정은 로그인 주소가 …@deokjil.site(가짜)예요.
--     그래서 연동한 Google·GitHub 이메일로 비밀번호 찾기를 하면 "Signups not allowed for otp"가 나요.
--   · 이 SQL은 그런 계정의 로그인 주소를 연동한 이메일(Google 우선, 없으면 GitHub)로 바꿔요.
--     비밀번호·닉네임·글·댓글은 그대로예요. 닉네임으로 로그인하는 것도 계속 돼요(v20 login_email).
--   · 앞으로 예전 계정이 Google·GitHub를 새로 연동해도 자동으로 바뀌어요.
--   · 그 이메일을 이미 다른 계정이 쓰고 있으면 건드리지 않아요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v20 다음에 실행)

create or replace function public.adopt_linked_email(p_uid uuid) returns text
language plpgsql volatile security definer set search_path = public, auth as $$
declare cur text; e text;
begin
  select email into cur from auth.users where id = p_uid;
  if cur is null or cur not ilike '%@deokjil.site' then return null; end if;   -- 이미 진짜 이메일

  select lower(btrim(i.identity_data->>'email')) into e
  from auth.identities i
  where i.user_id = p_uid and i.provider in ('google', 'github')
    and coalesce(btrim(i.identity_data->>'email'), '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  order by (i.provider = 'google') desc, i.created_at
  limit 1;
  if e is null then return null; end if;
  if exists (select 1 from auth.users where lower(email) = e and id <> p_uid) then return null; end if;

  update auth.users
     set email = e, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
   where id = p_uid;
  update auth.identities
     set identity_data = identity_data || jsonb_build_object('email', e), updated_at = now()
   where user_id = p_uid and provider = 'email';
  return e;
end $$;
revoke all on function public.adopt_linked_email(uuid) from public, anon, authenticated;

-- 새로 연동할 때 자동으로
create or replace function public.on_identity_linked() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if new.provider in ('google', 'github') then perform public.adopt_linked_email(new.user_id); end if;
  return new;
end $$;
drop trigger if exists on_identity_linked on auth.identities;
create trigger on_identity_linked after insert or update of identity_data on auth.identities
  for each row execute function public.on_identity_linked();

-- 이미 연동해 둔 예전 계정들 한꺼번에 바꾸기 (바뀐 계정을 보여 줘요)
select p.nick, public.adopt_linked_email(u.id) as new_login_email
from auth.users u left join public.profiles p on p.id = u.id
where u.email ilike '%@deokjil.site';
