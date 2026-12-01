-- 덕질역 v20: 등록된 이메일 어느 것으로든 로그인
--   · 로그인 칸에 가입 이메일, Google·GitHub로 연동한 이메일, 닉네임 중 무엇을 넣어도
--     그 계정의 실제 로그인 주소(auth.users.email)를 찾아 줘요.
--   · 예전 닉네임 방식 계정(…@deokjil.site)도 연동한 진짜 이메일로 로그인할 수 있어요.
--   · 이메일이 새지 않게, 비밀번호가 맞을 때만 주소를 돌려줘요. 틀리면 null.
--   · 같은 접속에서 10분에 10번 넘게 틀리면 잠시 막아요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v18 다음에 실행)

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.login_fails (
  hsh text not null,
  at  timestamptz not null default now()
);
create index if not exists login_fails_hsh_at on public.login_fails (hsh, at);
alter table public.login_fails enable row level security;   -- 정책 없음: 함수로만 씀

drop function if exists public.login_email(text, text);
create function public.login_email(p_id text, p_pw text) returns text
language plpgsql volatile security definer set search_path = public, auth, extensions as $$
declare
  v_id  text := lower(btrim(coalesce(p_id, '')));
  v_hsh text := public.client_hash();
  u   record;
begin
  if v_id = '' or coalesce(p_pw, '') = '' then return null; end if;
  delete from public.login_fails where at < now() - interval '1 day';
  if (select count(*) from public.login_fails where hsh = v_hsh and at > now() - interval '10 minutes') >= 10 then
    raise exception '로그인을 너무 많이 틀렸어요. 10분쯤 뒤에 다시 해 주세요.';
  end if;

  for u in
    select distinct au.email, au.encrypted_password
    from auth.users au
    where au.encrypted_password is not null and au.encrypted_password <> ''
      and (
        lower(au.email) = v_id                                             -- 가입 이메일
        or au.id in (select i.user_id from auth.identities i                -- 연동한 Google·GitHub 이메일
                     where lower(i.identity_data->>'email') = v_id)
        or au.id in (select p.id from public.profiles p where lower(p.nick) = v_id)   -- 닉네임
      )
  loop
    if extensions.crypt(p_pw, u.encrypted_password) = u.encrypted_password then
      return u.email;
    end if;
  end loop;

  insert into public.login_fails (hsh) values (v_hsh);
  return null;
end $$;
revoke all on function public.login_email(text, text) from public;
grant execute on function public.login_email(text, text) to anon, authenticated;
