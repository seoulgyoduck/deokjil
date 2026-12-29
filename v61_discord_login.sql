-- v61: 디스코드 로그인 (덕질역·덕톡) — Google·GitHub와 똑같이 다룸
-- Supabase 대시보드 → Authentication → Sign In / Providers → Discord 켜기 (Client ID·Secret = 디스코드 개발자 포털 앱의 OAuth2)
-- 디스코드 앱 OAuth2 → Redirects 에 https://hwkcgmressjfwlxbrkpk.supabase.co/auth/v1/callback
create or replace function public.member_emails()
returns table (user_id uuid, email text, providers text[], linked jsonb)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '운영진만 볼 수 있어요.'; end if;
  return query
  select u.id,
         (case when u.email ilike '%@deokjil.site' then null else u.email end)::text,
         coalesce(array_agg(distinct i.provider) filter (where i.provider is not null), '{}')::text[],
         coalesce(jsonb_object_agg(i.provider, i.identity_data->>'email')
                    filter (where i.provider in ('google', 'github', 'discord')), '{}'::jsonb)
  from auth.users u
  left join auth.identities i on i.user_id = u.id
  group by u.id, u.email;
end $$;

create or replace function public.adopt_linked_email(p_uid uuid) returns text
language plpgsql volatile security definer set search_path = public, auth as $$
declare cur text; e text;
begin
  select email into cur from auth.users where id = p_uid;
  if cur is null or cur not ilike '%@deokjil.site' then return null; end if;
  select lower(btrim(i.identity_data->>'email')) into e
  from auth.identities i
  where i.user_id = p_uid and i.provider in ('google', 'github', 'discord')
    and coalesce(btrim(i.identity_data->>'email'), '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  order by (i.provider = 'google') desc, (i.provider = 'github') desc, i.created_at
  limit 1;
  if e is null then return null; end if;
  if exists (select 1 from auth.users where lower(email) = e and id <> p_uid) then return null; end if;
  update auth.users set email = e, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = p_uid;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', e), updated_at = now() where user_id = p_uid and provider = 'email';
  return e;
end $$;
revoke all on function public.adopt_linked_email(uuid) from public, anon, authenticated;

create or replace function public.on_identity_linked() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if new.provider in ('google', 'github', 'discord') then perform public.adopt_linked_email(new.user_id); end if;
  return new;
end $$;
