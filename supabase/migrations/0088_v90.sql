-- =====================================================================
-- 0088 · Bản 90 (29/12/2026) — Kế toán sửa đơn giá nhập của 1 dòng hàng
--  Chỉ Kế toán / Admin, bắt buộc ghi lý do, chỉ khi dòng chưa lên phiếu nào (trừ phiếu đã hủy) để không đổi giá vốn của HĐ đã làm.
--  Dòng HĐ tồn (giá xuất = giá nhập × hệ số) thì tính lại giá xuất theo đúng hệ số cũ; giá do sale nhập thì giữ nguyên. Lưu vết ở out_events.
-- =====================================================================
set search_path = public, app, extensions;
create or replace function public.out_item_sua_gia_nhap(p_id uuid, p_gia numeric, p_ly_do text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare t public.out_items; v_khach numeric; v_phieu text;
begin
  if not app.has_role('admin', 'ke_toan') then raise exception 'Chỉ Kế toán / Admin được sửa giá nhập'; end if;
  if coalesce(p_gia, 0) <= 0 then raise exception 'Giá nhập phải > 0'; end if;
  if coalesce(btrim(p_ly_do), '') = '' then raise exception 'Ghi lý do sửa (ví dụ: theo HĐ đầu vào số …)'; end if;
  select * into t from public.out_items where id = p_id for update;
  if t.id is null then raise exception 'Không tìm thấy dòng hàng'; end if;
  select string_agg(distinct i.code, ', ') into v_phieu from public.out_invoice_lines l join public.out_invoices i on i.id = l.invoice_id where l.item_id = p_id and i.status <> 'huy';
  if v_phieu is not null then raise exception 'Dòng này đã lên phiếu % — không sửa giá nhập được', v_phieu; end if;
  v_khach := case when t.gia_src = 'ton' and t.gia_khach is not null and t.dg_nhap > 0 then round(p_gia * t.gia_khach / t.dg_nhap) else t.gia_khach end;
  update public.out_items set dg_nhap = p_gia, gia_khach = v_khach, updated_at = now(), updated_by = auth.uid() where id = p_id;
  insert into public.out_events(item_id, action, note, data)
  values (p_id, 'sua_gia_nhap', btrim(p_ly_do), jsonb_build_object('gia_cu', t.dg_nhap, 'gia_moi', p_gia, 'gia_khach_cu', t.gia_khach, 'gia_khach_moi', v_khach));
  return jsonb_build_object('gia_nhap', p_gia, 'gia_khach', v_khach);
end $$;
revoke all on function public.out_item_sua_gia_nhap(uuid, numeric, text) from public, anon;
grant execute on function public.out_item_sua_gia_nhap(uuid, numeric, text) to authenticated;
reset search_path;
