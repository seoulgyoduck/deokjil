-- v56: 덕질호 봉인석을 9호차 9D → 8호차 9D로 옮겨요 (열차는 기본 8칸이라 9호차가 없을 때가 많아서)
-- buy_train_ticket · train_admin 함수 안의 좌석 확인만 바꿔요. (이미 적용됨)
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('buy_train_ticket', 'train_admin') and p.prosrc like '%p_car = 9 and s = ''9D''%' loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, 'p_car = 9 and s = ''9D''', 'p_car = 8 and s = ''9D''');
    d := replace(d, '9호차 9D', '8호차 9D');
    execute d;
  end loop;
end $$;
