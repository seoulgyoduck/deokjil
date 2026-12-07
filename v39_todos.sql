-- 덕질역 v39: ✅ 할 일 (#/todo, js/todo.js)
--   · 회원마다 따로 저장되는 할 일 목록. 행 보안(RLS)으로 내 것만 보고·쓰고·고치고·지울 수 있어요.
--   · 예전 /todo/ 페이지가 쓰던 todos 테이블을 그대로 쓰고, 글자 수 제한·인덱스만 더해요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text text not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.todos alter column user_id set default auth.uid();
alter table public.todos alter column user_id set not null;
alter table public.todos alter column done set not null;
alter table public.todos alter column created_at set not null;
alter table public.todos drop constraint if exists todos_text_len;
alter table public.todos add constraint todos_text_len check (length(btrim(text)) between 1 and 200);
create index if not exists todos_user_created on public.todos (user_id, created_at desc);

alter table public.todos enable row level security;
drop policy if exists todos_select_own on public.todos;
drop policy if exists todos_insert_own on public.todos;
drop policy if exists todos_update_own on public.todos;
drop policy if exists todos_delete_own on public.todos;
create policy todos_select_own on public.todos for select to authenticated using (user_id = auth.uid());
create policy todos_insert_own on public.todos for insert to authenticated with check (user_id = auth.uid());
create policy todos_update_own on public.todos for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy todos_delete_own on public.todos for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.todos to authenticated;
revoke all on public.todos from anon;
