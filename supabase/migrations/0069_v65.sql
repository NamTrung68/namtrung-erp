-- =====================================================================
-- 0069 · Bản 65 (01/12/2026) — Admin / BGĐ sửa sale gắn sai theo mã đơn (MD)
--  Lỗi gặp ở XHD00287 (khách nguyenvu93 của Vũ Thị Huệ): file xe ghi đơn MD2945 cho sale "thuyltp"
--  → dòng đối soát + dòng sổ HĐ đầu vào nhận sale Thúy → phiếu xuất HĐ lấy sale của dòng đầu tiên = Thúy.
--  Trước bản này chỉ sửa được dòng đối soát (Bản 60) và bị chặn khi phiếu đã gửi kế toán.
--  · sale_fix_preview(mds): xem sale hiện tại của từng đơn ở dòng đối soát, sổ HĐ đầu vào, phiếu xuất HĐ, sale phụ trách khách.
--  · sale_fix(mds, sale, lý do): đổi sale cho cả đơn ở mọi nơi, kể cả phiếu đã xuất nháp / đã ký
--    (sale chỉ là người phụ trách — không đổi người mua, hàng, giá, số tiền gửi MISA).
--    Ghi vào acc_lines.manual như Bản 60 → nạp lại file xe vẫn giữ sale đã sửa.
--  Chỉ thêm hàm, không đổi bảng / dữ liệu có sẵn.
-- =====================================================================
set search_path = public, app, extensions;

-- Chuẩn hóa danh sách mã đơn (bỏ trống / trùng / sai dạng)
create or replace function app.md_list(p_mds text[]) returns text[] language sql stable set search_path = public, app as $$
  select coalesce(array_agg(distinct m order by m), '{}') from (select app.norm_md(btrim(x)) m from unnest(coalesce(p_mds, '{}')) x) t where m is not null
$$;

-- Xem trước: mỗi đơn → dòng đối soát, dòng sổ HĐ đầu vào (kèm phiếu), khách + sale phụ trách khách
drop function if exists public.sale_fix_preview(text[]);
create function public.sale_fix_preview(p_mds text[]) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_mds text[] := app.md_list(p_mds);
begin
  if not app.has_role('admin', 'bgd') then raise exception 'Chỉ Admin / BGĐ được sửa sale'; end if;
  if cardinality(v_mds) = 0 then raise exception 'Nhập mã đơn (VD MD2945)'; end if;
  if cardinality(v_mds) > 50 then raise exception 'Tối đa 50 mã đơn mỗi lần'; end if;
  return jsonb_build_object('mds', to_jsonb(v_mds), 'don', coalesce((select jsonb_agg(d order by d->>'md') from (
    select jsonb_build_object('md', m,
      'doi_soat', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'xe', t.name, 'ma_dong', l.ma_dong, 'username', l.ma_kh,
                     'sale_id', l.sale_id, 'sale_file', l.sale_name, 'sua_tay', l.manual ? 'sale_id') order by t.created_at, l.apt_stt nulls last)
                   from public.acc_lines l join public.acc_trucks t on t.id = l.truck_id where l.md = m and not l.is_test), '[]'),
      'so_hd', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'ma_hang', o.ma_hang, 'username', o.username, 'sale_id', o.sale_id, 'nvkd', o.nvkd,
                     'phieu', (select string_agg(i.code || ':' || i.status, ', ' order by i.code) from public.out_invoice_lines il join public.out_invoices i on i.id = il.invoice_id
                                where il.item_id = o.id and i.status <> 'huy')) order by o.ma_hang)
                   from public.out_items o where o.md = m), '[]'),
      'khach', coalesce((select jsonb_agg(distinct jsonb_build_object('id', c.id, 'username', c.sys_username, 'ten', coalesce(nullif(btrim(c.company_name), ''), c.contact_name), 'owner_id', c.owner_id))
                   from public.customers c where c.id in (select l.customer_id from public.acc_lines l where l.md = m and not l.is_test
                                                          union select o.customer_id from public.out_items o where o.md = m)), '[]')) d
    from unnest(v_mds) m) x), '[]'),
    'phieu', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'status', i.status, 'sale_id', i.sale_id, 'buyer_name', i.buyer_name,
                 'mds', (select string_agg(distinct o2.md, ', ') from public.out_invoice_lines l2 join public.out_items o2 on o2.id = l2.item_id where l2.invoice_id = i.id)) order by i.code)
               from public.out_invoices i where i.status <> 'huy' and exists(select 1 from public.out_invoice_lines il join public.out_items o on o.id = il.item_id
                                                                          where il.invoice_id = i.id and o.md = any(v_mds))), '[]'));
end $$;
revoke all on function public.sale_fix_preview(text[]) from public, anon;
grant execute on function public.sale_fix_preview(text[]) to authenticated;

-- Đổi sale cho cả đơn: dòng đối soát (mọi xe) + sổ HĐ đầu vào + phiếu xuất HĐ (sale phiếu = sale dòng đầu tiên, như lúc lập phiếu)
drop function if exists public.sale_fix(text[], uuid, text);
create function public.sale_fix(p_mds text[], p_sale uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v_mds text[] := app.md_list(p_mds); v_ten text; r record; v_new uuid; n_l int := 0; n_o int := 0; n_i int := 0;
        v_cu uuid[] := '{}'; v_codes text[] := '{}'; v_so jsonb;
begin
  if not app.has_role('admin', 'bgd') then raise exception 'Chỉ Admin / BGĐ được sửa sale'; end if;
  if cardinality(v_mds) = 0 then raise exception 'Nhập mã đơn (VD MD2945)'; end if;
  if cardinality(v_mds) > 50 then raise exception 'Tối đa 50 mã đơn mỗi lần'; end if;
  if p_sale is null then raise exception 'Chọn sale đúng'; end if;
  select full_name into v_ten from public.profiles where id = p_sale;
  if v_ten is null then raise exception 'Không tìm thấy nhân sự'; end if;
  if coalesce(btrim(p_note), '') = '' then raise exception 'Nhập lý do sửa'; end if;

  -- chụp sale cũ của sổ HĐ trước khi trigger acc_line_out đổi (để ghi nhật ký đúng cũ → mới)
  select coalesce(jsonb_object_agg(o.id, o.sale_id), '{}') into v_so from public.out_items o where o.md = any(v_mds) and o.sale_id is distinct from p_sale;

  -- 1) dòng đối soát: ghi sửa tay (giữ giá trị gốc của file) → nạp lại file xe vẫn giữ; trigger acc_line_out đẩy sale sang sổ HĐ
  for r in select l.* from public.acc_lines l where l.md = any(v_mds) and l.sale_id is distinct from p_sale for update loop
    n_l := n_l + 1; if r.sale_id is not null then v_cu := v_cu || r.sale_id; end if;
    update public.acc_lines set sale_id = p_sale, sale_acc = v_ten,
      issues = array(select x from unnest(issues) x where x not like 'Tên sale %'),
      manual = manual || jsonb_build_object('sale_id', jsonb_build_object('goc', coalesce(manual->'sale_id'->'goc', to_jsonb(r.sale_id)), 'moi', to_jsonb(p_sale), 'by', auth.uid(), 'at', now())),
      updated_at = now()
    where id = r.id;
    insert into public.acc_events(line_id, truck_id, action, note, data) values (r.id, r.truck_id, 'admin_edit', btrim(p_note),
      jsonb_build_object('thay_doi', jsonb_build_object('sale_id', jsonb_build_object('cu', r.sale_id, 'moi', p_sale)), 'sale_fix', true));
  end loop;

  -- 2) sổ HĐ đầu vào cùng đơn (cả dòng ghép tay / chưa ghép nháp mà trigger không đụng)
  for r in select e.key::uuid id, nullif(e.value #>> '{}', '')::uuid sale_cu from jsonb_each(v_so) e loop
    n_o := n_o + 1; if r.sale_cu is not null then v_cu := v_cu || r.sale_cu; end if;
    update public.out_items set sale_id = p_sale, updated_by = auth.uid(), updated_at = now() where id = r.id and sale_id is distinct from p_sale;
    insert into public.out_events(item_id, action, note, data) values (r.id, 'doi_sale', btrim(p_note), jsonb_build_object('cu', r.sale_cu, 'moi', p_sale));
  end loop;

  -- 3) phiếu xuất HĐ có dòng thuộc đơn: sale phiếu = sale của dòng đầu tiên
  for r in select i.id, i.code, i.sale_id from public.out_invoices i where i.status <> 'huy'
             and exists(select 1 from public.out_invoice_lines il join public.out_items o on o.id = il.item_id where il.invoice_id = i.id and o.md = any(v_mds)) for update loop
    select o.sale_id into v_new from public.out_invoice_lines il join public.out_items o on o.id = il.item_id
     where il.invoice_id = r.id and o.sale_id is not null order by il.stt limit 1;
    if v_new is null or v_new is not distinct from r.sale_id then continue; end if;
    n_i := n_i + 1; v_codes := v_codes || r.code; if r.sale_id is not null then v_cu := v_cu || r.sale_id; end if;
    update public.out_invoices set sale_id = v_new, updated_at = now() where id = r.id;
    insert into public.out_events(invoice_id, action, note, data) values (r.id, 'doi_sale', btrim(p_note), jsonb_build_object('cu', r.sale_id, 'moi', v_new, 'mds', to_jsonb(v_mds)));
  end loop;

  -- 4) báo sale mới + sale cũ
  if n_l + n_o + n_i > 0 then
    if p_sale <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) then
      perform app.notify(p_sale, 'acc', 'Bạn được gắn làm sale đơn ' || array_to_string(v_mds, ', '),
        btrim(p_note) || case when cardinality(v_codes) > 0 then ' · phiếu ' || array_to_string(v_codes, ', ') else '' end, '#/hd');
    end if;
    for r in select distinct x from unnest(v_cu) x where x <> p_sale loop
      perform app.notify(r.x, 'acc', 'Đơn ' || array_to_string(v_mds, ', ') || ' đã chuyển cho ' || v_ten, btrim(p_note), '#/hd');
    end loop;
  end if;
  return jsonb_build_object('mds', to_jsonb(v_mds), 'doi_soat', n_l, 'so_hd', n_o, 'phieu', n_i, 'phieu_codes', to_jsonb(v_codes));
end $$;
revoke all on function public.sale_fix(text[], uuid, text) from public, anon;
grant execute on function public.sale_fix(text[], uuid, text) to authenticated;
