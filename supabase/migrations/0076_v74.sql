-- =====================================================================
-- 0076 · Bản 74 (10/12/2026) — Hóa đơn của tôi: thông tin xe hàng dưới mã HĐ đã ký
--  out_invoice_xe(p_ids): với mỗi phiếu HĐ, trả số xe + danh sách xe (tên / mã xe đối soát + ngày xe)
--  đi theo đường: dòng phiếu → dòng HĐ APT (out_items) → dòng nháp đã ghép (acc_lines) → xe (acc_trucks).
--  Phạm vi xem như out_invoices_page: kế toán / BGĐ thấy hết, sale / trưởng nhóm / CSKH thấy phiếu trong phạm vi.
--  Chỉ thêm hàm, không đổi bảng / dữ liệu.
-- =====================================================================
set search_path = public, app, extensions;

drop function if exists public.out_invoice_xe(uuid[]);
create function public.out_invoice_xe(p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_acc boolean := app.is_acc(); v_tree uuid[] := app.my_scope(); r jsonb;
begin
  if auth.uid() is null then raise exception 'Chưa đăng nhập'; end if;
  select coalesce(jsonb_object_agg(z.id, jsonb_build_object('n', z.n, 'xe', z.xe)), '{}'::jsonb) into r from (
    select i.id::text id, count(distinct t.id) n,
           (select jsonb_agg(jsonb_build_object('ten', x.name, 'ngay', x.truck_date) order by x.truck_date nulls last, x.name)
              from public.acc_trucks x where x.id = any(array_agg(distinct t.id))) xe
      from public.out_invoices i
      join public.out_invoice_lines il on il.invoice_id = i.id
      join public.out_items s on s.id = il.item_id
      join public.acc_lines l on l.id = s.acc_line_id
      join public.acc_trucks t on t.id = l.truck_id
     where i.id = any(p_ids) and (v_acc or i.sale_id = any(v_tree))
     group by i.id) z;
  return r;
end $$;
revoke all on function public.out_invoice_xe(uuid[]) from public, anon;
grant execute on function public.out_invoice_xe(uuid[]) to authenticated;

reset search_path;
