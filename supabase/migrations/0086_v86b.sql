-- =====================================================================
-- 0086 · Bản 86b (28/12/2026) — Sổ hóa đơn: tab "Theo xe hàng" tải nhanh
--  so_hd(xem = 'xe') quét lại toàn bộ sổ cho từng dòng nháp (1.600 × 1.500) → 6,4 giây trên dữ liệu thật. Nay gộp sổ theo dòng nháp 1 lần rồi ghép.
--  Kết quả không đổi (test 99zz_v86). Chèn vào đúng thân hàm đang chạy; khác bản mong đợi thì dừng cả migration.
-- =====================================================================
set search_path = public, app, extensions;
do $mig$
declare f text := replace(pg_get_functiondef('public.so_hd(jsonb)'::regprocedure), E'\r', ''); r record;
begin
  for r in select * from (values
    ($a$with d as materialized (select * from app.so_hd_dong(null, v_nay, v_acc, v_tree, null, null)),
    l as ($a$,
     $b$with d as materialized (select acc_line_id, jsonb_build_object('n', count(*), 'con', coalesce(sum(greatest(con, 0)), 0), 'tien', round(sum(sl_nhap * dg_nhap)), 't_con', round(sum(greatest(con, 0) * dg_nhap)), 'hd', string_agg(distinct hd, ' ')) x
                               from app.so_hd_dong(null, v_nay, v_acc, v_tree, null, null) where acc_line_id is not null group by acc_line_id),
    l as ($b$),
    ($a$(select jsonb_build_object('n', count(*), 'con', coalesce(sum(greatest(d.con, 0)), 0), 'tien', round(sum(d.sl_nhap * d.dg_nhap)), 't_con', round(sum(greatest(d.con, 0) * d.dg_nhap)), 'hd', string_agg(distinct d.hd, ' ')) from d where d.acc_line_id = a.id) x$a$,
     $b$coalesce(d.x, '{"n": 0, "con": 0}'::jsonb) x$b$),
    ($a$from public.acc_lines a join public.acc_trucks k on k.id = a.truck_id left join public.customers c on c.id = a.customer_id$a$,
     $b$from public.acc_lines a join public.acc_trucks k on k.id = a.truck_id left join public.customers c on c.id = a.customer_id left join d on d.acc_line_id = a.id$b$)) v(cu, moi)
  loop
    if (length(f) - length(replace(f, r.cu, ''))) / length(r.cu) <> 1 then raise exception 'Hàm so_hd khác bản mong đợi ở: %', left(r.cu, 80); end if;
    f := replace(f, r.cu, r.moi);
  end loop;
  execute f;
end $mig$;
revoke all on function public.so_hd(jsonb) from public, anon;
grant execute on function public.so_hd(jsonb) to authenticated;
reset search_path;
