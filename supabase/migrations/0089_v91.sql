-- =====================================================================
-- 0089 · Bản 91 (31/12/2026) — HĐ đã phát hành trên MISA nhưng phiếu kẹt "chờ export"
--  Lỗi: sale trả sửa → kế toán sửa + ký thẳng trên MISA → bấm "Gửi lại kế toán" (phiếu lên v2) → lần dò sau ERP coi là "phát hành nháp cũ",
--  không nhận HĐ; phiếu không tạo nháp lại được, không gắn PDF được, cũng không có ô nhập mã tra cứu.
--  · Dò MISA: phiếu tăng phiên bản mà nội dung vẫn y như nháp đã ký → chuyển "Đã ký" như thường
--  · Nội dung có đổi: kế toán bấm "Nhận HĐ đã phát hành" (đúng MST + tổng tiền, khác chỗ khác thì phải ghi lý do)
--  · Sửa luôn các phiếu đang kẹt có nội dung trùng nháp đã ký
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 91');

-- Phần nội dung in trên HĐ (bỏ ngày giờ, RefID, email, mã nội bộ)
create or replace function app.misa_noi_dung(p jsonb) returns jsonb language sql immutable set search_path = public, app as $$
  select jsonb_build_object('ten', btrim(p->>'AccountObjectName'), 'mst', btrim(p->>'AccountObjectTaxCode'), 'dc', btrim(p->>'AccountObjectAddress'),
    'tt', p->>'PaymentMethod', 'tong', p->'TotalAmountOC', 'thue', p->'TotalVATAmountOC',
    'dong', (select jsonb_agg(jsonb_build_array(d->'InventoryItemCode', d->'Description', d->'UnitName', d->'Quantity', d->'UnitPrice', d->'VATRate', d->'AmountOC') order by (d->>'SortOrder')::int)
               from jsonb_array_elements(coalesce(p->'InvoiceDetails', '[]')) d))
$$;
revoke all on function app.misa_noi_dung(jsonb) from public, anon;

-- Phiếu hiện tại có y như nháp MISA này không (p_tong: tổng tiền MISA đang ghi, nếu biết)
create or replace function app.out_misa_cung_noi_dung(p_hd uuid, p_tong numeric default null) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((select m.payload is not null and app.misa_noi_dung(m.payload) = app.misa_noi_dung(app.out_misa_payload(m.invoice_id, null))
                      and (p_tong is null or abs(p_tong - m.tong_tt) < 0.5)
                     from public.out_misa m where m.id = p_hd), false)
$$;
revoke all on function app.out_misa_cung_noi_dung(uuid, numeric) from public, anon;

create or replace function public.out_misa_sync_result(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb; h public.out_misa; v public.out_invoices; n_pub int := 0; n_del int := 0; n_ok int := 0; so text; ma text; cfg jsonb;
begin
  if not (app.is_acc() or app.is_service()) then raise exception 'Chỉ Kế toán / Admin'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    select * into h from public.out_misa where id = (r->>'hd_id')::uuid for update;
    if h.id is null or h.trang_thai not in ('dang_tao','da_tao') then continue; end if;
    select * into v from public.out_invoices where id = h.invoice_id;
    so := nullif(btrim(r->>'inv_no'), ''); ma := nullif(upper(regexp_replace(coalesce(r->>'ma_tra_cuu', ''), '[[:space:]]+', '', 'g')), '');
    if ma is not null and ma !~ '^[A-Z0-9_-]{6,30}$' then ma := null; end if;
    if coalesce((r->>'found')::boolean, false) then
      if so is not null and so ~ '[0-9]' and so !~* 'chưa' then
        update public.out_misa set trang_thai = 'da_phat_hanh', so_hd = so, ma_tra_cuu = ma, phat_hanh_at = now(), synced_at = now(), updated_at = now() where id = h.id;
        if h.invoice_version >= v.version and v.status <> 'huy' then
          perform app.out_sign_apply(v.id, ma, so);
        elsif v.status not in ('huy', 'da_ky') and app.out_misa_cung_noi_dung(h.id, nullif(r->>'misa_tong_tt', '')::numeric) then
          -- Bản 91: phiếu chỉ tăng phiên bản (bấm "Gửi lại kế toán"), nội dung vẫn y như nháp đã ký → nhận HĐ luôn
          if ma is not null then update public.out_invoices set sua_sau_nhap = false where id = v.id; end if;
          perform app.out_sign_apply(v.id, ma, so);
        else
          perform app.notify_roles(array['ke_toan','admin'], 'acc', '⚠ MISA phát hành NHÁP CŨ lần ' || h.lan || ' (HĐ ' || so || '): ' || v.code,
            'Phiếu đã ' || case when v.status = 'huy' then 'hủy' else 'sửa sau nháp này' end || ' — kiểm tra, xử lý điều chỉnh/thay thế trên MISA', '#/out?inv=' || v.id);
          insert into public.out_events(invoice_id, action, note, data) values (v.id, 'misa', '⚠ MISA phát hành nháp cũ lần ' || h.lan || ', HĐ ' || so, jsonb_build_object('ref_id', h.ref_id, 'so_hd', so));
        end if;
        n_pub := n_pub + 1;
      else
        if h.trang_thai = 'dang_tao' then
          perform public.out_misa_result(jsonb_build_array(jsonb_build_object('hd_id', h.id, 'ok', true, 'misa_tong_tt', r->'misa_tong_tt', 'misa_tien_thue', r->'misa_tien_thue')));
        else
          update public.out_misa set synced_at = now(), misa_tong_tt = coalesce(nullif(r->>'misa_tong_tt', '')::numeric, misa_tong_tt) where id = h.id;
        end if;
        n_ok := n_ok + 1;
      end if;
    else
      if h.trang_thai = 'dang_tao' then
        update public.out_misa set trang_thai = 'loi', loi_ma = 'KhongCoTrenMISA', loi_text = 'Không có trên MISA (gửi chưa tới) — bấm tạo lại', synced_at = now(), updated_at = now() where id = h.id;
      else
        update public.out_misa set trang_thai = 'da_xoa', deleted_at = now(), synced_at = now(), loi_text = 'Không còn trên MISA (đã bị xóa trên web MISA)', updated_at = now() where id = h.id;
        insert into public.out_events(invoice_id, action, note, data) values (v.id, 'misa', 'Nháp MISA lần ' || h.lan || ' không còn trên MISA (xóa trên web)', jsonb_build_object('ref_id', h.ref_id));
        perform app.notify_roles(array['ke_toan'], 'acc', 'Nháp MISA bị xóa trên web MISA: ' || v.code, coalesce(v.buyer_name, '') || ' — tạo lại nếu cần', '#/out?inv=' || v.id);
        n_del := n_del + 1;
      end if;
    end if;
  end loop;
  select value into cfg from public.settings where key = 'accounting';
  update public.settings set value = jsonb_set(value, '{misa}', coalesce(value->'misa', '{}') || jsonb_build_object('last_sync_at', now(), 'last_sync_pub', n_pub))
   where key = 'accounting';
  return jsonb_build_object('phat_hanh', n_pub, 'con_nhap', n_ok, 'bi_xoa', n_del);
end $$;
revoke all on function public.out_misa_sync_result(jsonb) from public, anon;
grant execute on function public.out_misa_sync_result(jsonb) to authenticated;

-- Kế toán nhận HĐ MISA đã phát hành cho phiếu còn kẹt → "Đã ký" (p_ma: nhập tay khi dò chưa lấy được mã tra cứu)
create or replace function public.out_misa_nhan_ky(p_hd uuid, p_ly_do text default null, p_ma text default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare h public.out_misa; v public.out_invoices; m text; dup text; v_cung boolean; v_ly text := nullif(btrim(p_ly_do), '');
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin'; end if;
  select * into h from public.out_misa where id = p_hd for update;
  if h.id is null then raise exception 'Không có nháp MISA này'; end if;
  if h.trang_thai <> 'da_phat_hanh' then raise exception 'MISA chưa phát hành HĐ này — bấm Kiểm tra MISA trước'; end if;
  select * into v from public.out_invoices where id = h.invoice_id for update;
  if v.status in ('da_ky', 'huy') then raise exception 'Phiếu % đã % — không cần nhận', v.code, case v.status when 'huy' then 'hủy' else 'ký' end; end if;
  m := upper(regexp_replace(coalesce(nullif(h.ma_tra_cuu, ''), p_ma, ''), '[[:space:]]+', '', 'g'));
  if m !~ '^[A-Z0-9_-]{6,30}$' then raise exception 'Nhập mã tra cứu MISA của HĐ % (6–30 ký tự chữ / số)', h.so_hd; end if;
  select code into dup from public.out_invoices where upper(ma_tra_cuu) = m and id <> v.id;
  if dup is not null then raise exception 'Mã tra cứu % đã gắn cho phiếu %', m, dup; end if;
  if btrim(coalesce(h.payload->>'AccountObjectTaxCode', '')) <> btrim(coalesce(v.tax_code, '')) then
    raise exception 'MST trên HĐ đã phát hành (%) khác phiếu (%) — xử lý điều chỉnh / thay thế trên MISA', coalesce(h.payload->>'AccountObjectTaxCode', 'trống'), coalesce(v.tax_code, 'trống'); end if;
  if abs(coalesce(h.tong_tt, 0) - app.out_inv_total(v.id)) >= 0.5 then
    raise exception 'Tổng tiền HĐ đã phát hành (%) khác phiếu (%) — xử lý điều chỉnh / thay thế trên MISA', h.tong_tt, app.out_inv_total(v.id); end if;
  v_cung := app.out_misa_cung_noi_dung(h.id);
  if not v_cung and v_ly is null then raise exception 'Phiếu đã sửa khác nháp đã ký — ghi lý do nhận HĐ này (ví dụ: đã sửa đúng trên MISA trước khi ký)'; end if;
  update public.out_misa set ma_tra_cuu = m, updated_at = now() where id = h.id;
  update public.out_invoices set sua_sau_nhap = false, status_by = auth.uid(),
    ngay_hd = coalesce(ngay_hd, (h.phat_hanh_at at time zone 'Asia/Ho_Chi_Minh')::date) where id = v.id;
  insert into public.out_events(invoice_id, action, note, data)
  values (v.id, 'misa', 'Kế toán nhận HĐ đã phát hành ' || coalesce(h.so_hd, '') || ' (nháp lần ' || h.lan || ')' || coalesce(' — ' || v_ly, ''),
          jsonb_build_object('ref_id', h.ref_id, 'so_hd', h.so_hd, 'cung_noi_dung', v_cung));
  perform app.out_sign_apply(v.id, m, h.so_hd);
  return jsonb_build_object('code', v.code, 'so_hd', h.so_hd, 'ma_tra_cuu', m);
end $$;
revoke all on function public.out_misa_nhan_ky(uuid, text, text) from public, anon;
grant execute on function public.out_misa_nhan_ky(uuid, text, text) to authenticated;

-- Gỡ các phiếu đang kẹt: MISA đã phát hành, có mã tra cứu, nội dung phiếu trùng nháp đã ký
do $$ declare r record; begin
  for r in select m.id hd, m.invoice_id, m.ma_tra_cuu, m.so_hd, m.phat_hanh_at from public.out_misa m join public.out_invoices v on v.id = m.invoice_id
            where m.trang_thai = 'da_phat_hanh' and coalesce(m.ma_tra_cuu, '') <> '' and m.invoice_version < v.version and v.status not in ('da_ky', 'huy') loop
    if app.out_misa_cung_noi_dung(r.hd) then
      update public.out_invoices set sua_sau_nhap = false, ngay_hd = coalesce(ngay_hd, (r.phat_hanh_at at time zone 'Asia/Ho_Chi_Minh')::date) where id = r.invoice_id;
      perform app.out_sign_apply(r.invoice_id, r.ma_tra_cuu, r.so_hd);
    end if;
  end loop;
end $$;
reset search_path;
