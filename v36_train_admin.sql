-- 덕질역 v36: 운영진 센터 > 🎫 승차권 관리 (v35 다음에 실행)
--   train_admin(action, …) — 운영진(is_admin)만. 승차권 주인에게 알림(notify)을 보내요.
--   action: 'board' 개찰 처리 · 'unboard' 개찰 취소 · 'move' 좌석 옮기기(p_car, p_seat) · 'refund' 반환(p_give_back 이면 쓴 포인트 돌려줌)
--           'refund_waiting' 탑승 전 승차권 모두 반환 · 'reset_all' 모든 승차권 지우기 · 'clear_role' 역할 해제(p_uid)
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create or replace function public.train_admin(p_action text, p_id bigint default null, p_car int default null, p_seat text default null,
  p_give_back boolean default false, p_uid uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare t public.train_tickets; s text := upper(btrim(coalesce(p_seat, ''))); n int := 0;
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  if p_action in ('board', 'unboard', 'move', 'refund') then
    select * into t from public.train_tickets where id = p_id for update;
    if t.id is null then raise exception '승차권을 찾을 수 없어요.'; end if;
  end if;
  if p_action = 'board' then
    update public.train_tickets set boarded_at = coalesce(boarded_at, now()) where id = p_id; n := 1;
  elsif p_action = 'unboard' then
    update public.train_tickets set boarded_at = null where id = p_id; n := 1;
  elsif p_action = 'move' then
    if p_car is null or p_car < 1 or p_car > 40 or s !~ '^([1-9]|1[0-5])[A-D]$' then raise exception '좌석을 확인해 주세요. (예: 5호차 12C)'; end if;
    if p_car = 9 and s = '9D' then raise exception '9호차 9D는 봉인된 자리예요.'; end if;
    if exists (select 1 from public.train_tickets where car = p_car and seat = s and id <> p_id) then raise exception '그 좌석엔 이미 승객이 있어요.'; end if;
    update public.train_tickets set car = p_car, seat = s where id = p_id; n := 1;
    perform public.notify(t.user_id, 'system', '운영진', format('덕질호 승차권 No.%s 좌석이 %s호차 %s → %s호차 %s(으)로 바뀌었어요.', t.ticket_no, t.car, t.seat, p_car, s), '#/train');
  elsif p_action = 'refund' then
    delete from public.train_tickets where id = p_id; n := 1;
    if p_give_back and t.fare > 0 then perform public.add_points(t.user_id, t.fare, 'shop', 'train_refund:' || t.ticket_no); end if;
    perform public.notify(t.user_id, 'system', '운영진', format('덕질호 승차권 No.%s (%s호차 %s)이 운영진에 의해 반환됐어요.%s', t.ticket_no, t.car, t.seat,
      case when p_give_back and t.fare > 0 then format(' %sP를 돌려드렸어요.', t.fare) else '' end), '#/train');
  elsif p_action = 'refund_waiting' then
    for t in select * from public.train_tickets where boarded_at is null loop
      delete from public.train_tickets where id = t.id; n := n + 1;
      if p_give_back and t.fare > 0 then perform public.add_points(t.user_id, t.fare, 'shop', 'train_refund:' || t.ticket_no); end if;
    end loop;
  elsif p_action = 'reset_all' then
    for t in select * from public.train_tickets loop
      if p_give_back and t.fare > 0 then perform public.add_points(t.user_id, t.fare, 'shop', 'train_refund:' || t.ticket_no); end if;
      n := n + 1;
    end loop;
    delete from public.train_tickets where true;
  elsif p_action = 'clear_role' then
    update public.train_seats set role = '' where user_id = p_uid; get diagnostics n = row_count;
  else
    raise exception '모르는 작업이에요.';
  end if;
  return n;
end $$;
revoke all on function public.train_admin(text, bigint, int, text, boolean, uuid) from public, anon;
grant execute on function public.train_admin(text, bigint, int, text, boolean, uuid) to authenticated;
