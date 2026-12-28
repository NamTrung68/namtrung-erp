-- =====================================================================
-- 0087 · Bản 88 (28/12/2026) — Sổ hóa đơn: xem kỳ cũ không gây hiểu nhầm
--  Xem tháng 11, hàng xuất HĐ ngày 02/12 đang hiện "Chưa xuất" (đúng tại 30/11 nhưng dễ tưởng là sót). Nay mỗi dòng trả thêm:
--   · phieu[].tt: 'ky' = đã ký tính đến cuối kỳ · 'dang' = đã lập phiếu, đến cuối kỳ chưa ký · 'sau' = lập sau kỳ
--   · sau = SL ký HĐ sau kỳ, nay = SL đến hôm nay chưa lên phiếu; tổng: sau, n_sau, nay, n_nay
--  Số tồn đầu / nhập / xuất / tồn cuối KHÔNG đổi. Chỉ sửa hàm đọc. Chèn vào đúng thân hàm đang chạy; khác bản mong đợi thì dừng.
-- =====================================================================
set search_path = public, app, extensions;
create or replace function pg_temp.va(f text, cap text[]) returns text language plpgsql as $$
begin
  for i in 1..array_length(cap, 1) loop
    if (length(f) - length(replace(f, cap[i][1], ''))) / length(cap[i][1]) <> 1 then raise exception 'Hàm khác bản mong đợi ở: %', left(cap[i][1], 80); end if;
    f := replace(f, cap[i][1], cap[i][2]);
  end loop; return f;
end $$;
do $mig$
declare d text := replace(pg_get_functiondef('app.so_hd_dong(date,date,boolean,uuid[],text,jsonb)'::regprocedure), E'\r', ''); s text := replace(pg_get_functiondef('public.so_hd(jsonb)'::regprocedure), E'\r', '');
begin
  d := pg_temp.va(d, array[
    ['duoi_gia boolean, phieu jsonb)', 'duoi_gia boolean, phieu jsonb, sau numeric, nay numeric)'],
    [$a$'st', status, 'kh', buyer_name) order by ngay, code)
             filter (where ky or (created_at at time zone 'Asia/Ho_Chi_Minh')::date <= p_den) phieu,$a$,
     $b$'st', status, 'kh', buyer_name, 'tt', case when ky then 'ky' when (created_at at time zone 'Asia/Ho_Chi_Minh')::date <= p_den then 'dang' else 'sau' end) order by ngay, code) phieu,
           coalesce(sum(sl) filter (where status = 'da_ky' and not ky), 0) sau, sum(sl) het,$b$],
    [$a$coalesce(x.duoi, false) duoi, x.phieu,$a$, $b$coalesce(x.duoi, false) duoi, coalesce(x.sau, 0) sau, t.sl_nhap - coalesce(x.het, 0) nay, x.phieu,$b$],
    [$a$r.duoi, coalesce(r.phieu, '[]')$a$, $b$r.duoi, coalesce(r.phieu, '[]'), r.sau, r.nay$b$]]);
  s := pg_temp.va(s, array[[$a$'n_con', count(*) filter (where con > 0.0001),$a$,
     $b$'n_con', count(*) filter (where con > 0.0001), 'sau', coalesce(sum(round(sau * dg_nhap)), 0), 'n_sau', count(*) filter (where sau > 0.0001), 'nay', coalesce(sum(round(nay * dg_nhap)), 0), 'n_nay', count(*) filter (where nay > 0.0001),$b$]]);
  drop function app.so_hd_dong(date, date, boolean, uuid[], text, jsonb);
  execute d; execute s;
end $mig$;
revoke all on function app.so_hd_dong(date, date, boolean, uuid[], text, jsonb) from public, anon, authenticated;
revoke all on function public.so_hd(jsonb) from public, anon;
grant execute on function public.so_hd(jsonb) to authenticated;
reset search_path;
