-- =====================================================================
-- 0081 · Bản 82 (26/12/2026) — Tờ khai của sale chỉ gồm trang hàng
--  · tk_phieu không trả 2 trang chung của tờ khai nữa (khách chỉ cần trang có mặt hàng của mình; trang chung còn lộ tổng trị giá cả lô).
--  · Bản đầy đủ trong Kho tờ khai (tk_ban_day_du) giữ nguyên. Không đổi bảng / dữ liệu, không phải up lại tờ khai.
-- =====================================================================
set search_path = public, app, extensions;

/** Nội dung tờ khai cắt theo 1 phiếu đã ký: chỉ trang hàng của phiếu (Bản 82: bỏ 2 trang chung) */
create or replace function public.tk_phieu(p_invoice uuid) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare i public.out_invoices; r jsonb;
begin
  select * into i from public.out_invoices where id = p_invoice;
  if auth.uid() is null or i.id is null or not (app.is_acc() or app.in_tree(i.sale_id)) then raise exception 'Không có quyền xem phiếu này'; end if;
  if i.status <> 'da_ky' then raise exception 'Tờ khai chỉ lấy được khi hóa đơn đã ký'; end if;
  with h as (
    select distinct h.tk_id, h.stt from public.out_invoice_lines il join public.out_items s on s.id = il.item_id join public.tk_ghep g on g.line_id = s.acc_line_id join public.tk_hang h on h.id = g.hang_id where il.invoice_id = i.id
  ), f as (
    select f.so_tk, f.ngay_dk, f.thu_tu, t.khung, (select jsonb_agg(t.trang->(h.stt::text) order by h.stt) from h where h.tk_id = f.id) trang
      from public.tk_files f join public.tk_trang t on t.tk_id = f.id where f.id in (select tk_id from h)
  ) select jsonb_agg(jsonb_build_object('so_tk', so_tk, 'dau', '[]'::jsonb, 'khung', khung, 'trang', trang) order by ngay_dk nulls last, thu_tu, so_tk) into r from f;
  if r is null then raise exception 'Phiếu này chưa có tờ khai'; end if;
  insert into public.audit_logs(actor_id, action, table_name, record_id) values (auth.uid(), 'VIEW_TO_KHAI', 'out_invoices', i.id::text);
  return jsonb_build_object('code', i.code, 'so_hd', i.so_hd, 'buyer_name', i.buyer_name, 'phan', r) || (select to_jsonb(t) - 'id' from app.tk_tt(array[i.id]) t);
end $$;
revoke all on function public.tk_phieu(uuid) from public, anon; grant execute on function public.tk_phieu(uuid) to authenticated;

reset search_path;
