-- v48 ⚡ 덕질전송 (js/xfer.js) — '서버 거쳐 받기'용 임시 저장소
-- 보통은 브라우저끼리 직접(WebRTC) 보내서 서버를 안 써요. 직접 연결이 안 되는 망에서만
-- 보내는 회원이 xfer 버킷에 올리고(파일마다 50MB), 1시간 지나면 supabase/functions/xfer-clean 이 지워요(pg_cron 매시).
-- 경로: xfer/<회원 uid>/<번호>-<임의>/<파일 순번>  (주소를 아는 사람만 받을 수 있게 임의 글자)

insert into storage.buckets (id, name, public, file_size_limit)
values ('xfer', 'xfer', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;

drop policy if exists xfer_insert on storage.objects;
create policy xfer_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'xfer' and (storage.foldername(name))[1] = auth.uid()::text and public.is_member());

drop policy if exists xfer_delete on storage.objects;
create policy xfer_delete on storage.objects for delete to authenticated
  using (bucket_id = 'xfer' and owner = auth.uid());

-- 1시간 지난 파일 목록 (지우는 함수만 씀)
create or replace function public.xfer_old() returns setof text
language sql stable security definer set search_path = public, storage as $$
  select name from storage.objects where bucket_id = 'xfer' and created_at < now() - interval '1 hour' order by created_at limit 1000;
$$;
revoke all on function public.xfer_old() from public, anon, authenticated;
grant execute on function public.xfer_old() to service_role;

select cron.unschedule('xfer-clean') where exists (select 1 from cron.job where jobname = 'xfer-clean');
select cron.schedule('xfer-clean', '17 * * * *', $c$
  select net.http_post(url := 'https://hwkcgmressjfwlxbrkpk.supabase.co/functions/v1/xfer-clean', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 20000);
$c$);
