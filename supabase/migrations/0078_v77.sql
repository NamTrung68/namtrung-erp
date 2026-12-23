-- =====================================================================
-- 0078 · Bản 77 (23/12/2026) — Mã hàng tự sinh có thêm STT dòng trên HĐ đầu vào
--  HĐ chính thức APT nạp bằng XML TỪ BẢN NÀY: mã = {mã khai báo}-{số HĐ}-{STT}, VD MD3354-1-153-2
--  (STT = thẻ <STT> của dòng trong file XML = cột STT trên hóa đơn APT).
--  · Cột out_items.ma_stt = true: dòng dùng mã có STT. Dòng đã có trước bản này ma_stt = false → GIỮ mã cũ
--    {mã khai báo}-{số HĐ}, kể cả khi nạp lại file, ghép tay, sửa mã khai báo (mã đã dùng trên AMIS / MISA).
--  · app.out_item_automa, out_items_import: sinh mã theo cờ ma_stt.
--  · Dòng HĐ tồn nạp tay mang mã dạng cũ: nạp XML nhận lại đúng dòng; giữ mã kế toán đã nhập; ngược lại nạp HĐ tồn không
--    tạo trùng dòng XML.
--  · out_items_khoi_phuc: khôi phục được dòng loại trước bản này (bản ghi lưu chưa có cột ma_stt).
--  Không đổi mã của dòng có sẵn.
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 77');

alter table public.out_items add column if not exists ma_stt boolean not null default false;
comment on column public.out_items.ma_stt is 'Bản 77: mã hàng tự sinh có STT dòng HĐ; false = dòng có trước bản 77, giữ mã {mã khai báo}-{số HĐ}';

-- Mã có STT / mã dạng cũ của cùng 1 dòng HĐ. Mã tạm CHUAKB-{số HĐ}-{STT} giữ nguyên ở cả 2 dạng.
create or replace function app.out_ma_stt(p_ma text, p_so text, p_stt int) returns text language sql immutable as $$
  select case when p_stt is null or p_ma like 'CHUAKB-%' or right(p_ma, length(d.duoi)) = d.duoi then p_ma else p_ma || '-' || p_stt end
    from (select '-' || coalesce(nullif(ltrim(p_so, '0'), ''), '0') || '-' || p_stt as duoi) d
$$;
create or replace function app.out_ma_cu(p_ma text, p_so text, p_stt int) returns text language sql immutable as $$
  select case when p_stt is null or p_ma like 'CHUAKB-%' or right(p_ma, length(d.duoi)) <> d.duoi then p_ma else left(p_ma, -length('-' || p_stt)) end
    from (select '-' || coalesce(nullif(ltrim(p_so, '0'), ''), '0') || '-' || p_stt as duoi) d
$$;
revoke all on function app.out_ma_stt(text, text, int) from public, anon;
revoke all on function app.out_ma_cu(text, text, int) from public, anon;

/** Mã hàng chuẩn của dòng nạp từ XML: {mã khai báo}-{số HĐ}-{STT} (dòng trước bản 77: không có STT); chưa có mã khai báo → CHUAKB-{số HĐ}-{STT} */
create or replace function app.out_item_automa(p_id uuid) returns void language plpgsql security definer set search_path = public, app as $$
declare t public.out_items; v_kb text; v_ma text;
begin
  select * into t from public.out_items where id = p_id;
  if t.id is null or not t.ma_auto then return; end if;
  v_kb := t.ma_kb;
  if v_kb is null and t.acc_line_id is not null then
    select nullif(btrim(coalesce(l.ma_dong, l.ma_kb_apt)), '') into v_kb from public.acc_lines l where l.id = t.acc_line_id;
  end if;
  -- dòng HĐ tồn nạp tay, chưa ghép nháp: giữ mã kế toán đã nhập, không đổi thành CHUAKB
  if v_kb is null and t.match_src = 'ton' then return; end if;
  v_ma := case when v_kb is not null then upper(v_kb) || '-' || coalesce(nullif(ltrim(t.so_hd_vao, '0'), ''), '0')
                                                || case when t.ma_stt and t.stt_hd is not null then '-' || t.stt_hd else '' end
               else 'CHUAKB-' || coalesce(nullif(ltrim(t.so_hd_vao, '0'), ''), '0') || '-' || coalesce(t.stt_hd::text, '0') end;
  if v_ma is distinct from t.ma_hang and not exists(select 1 from public.out_items x where x.ma_hang = v_ma and x.part = t.part and x.id <> t.id) then
    update public.out_items set ma_hang = v_ma, ma_kb = coalesce(ma_kb, v_kb) where id = p_id;
  end if;
end $$;

-- Khôi phục dòng đã loại (bản 76) + bản ghi lưu trước bản 77 chưa có ma_stt
create or replace function public.out_items_khoi_phuc(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare l public.out_items_loai; n int := 0;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / BGĐ / Admin được khôi phục dòng HĐ'; end if;
  for l in select * from public.out_items_loai where id = any(p_ids) order by so_hd_vao, stt_hd, ma_hang, part for update loop
    if exists(select 1 from public.out_items where id = l.id or (ma_hang = l.ma_hang and part = l.part)) then
      raise exception 'Mã % đã có lại trong ERP — không khôi phục được', l.ma_hang; end if;
    insert into public.out_items select (jsonb_populate_record(null::public.out_items, '{"ma_stt":false}'::jsonb || l.data)).*;
    update public.out_items set updated_at = now(), updated_by = auth.uid() where id = l.id;
    update public.out_events set item_id = l.id where item_id is null and data->>'item_loai' = l.id::text;
    delete from public.out_items_loai where id = l.id;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Không tìm thấy dòng đã loại nào'; end if;
  insert into public.out_events(action, data) values ('khoi_phuc', jsonb_build_object('n', n, 'ids', to_jsonb(p_ids)));
  return jsonb_build_object('n', n);
end $$;
revoke all on function public.out_items_khoi_phuc(uuid[]) from public, anon;
grant execute on function public.out_items_khoi_phuc(uuid[]) to authenticated;

-- Nạp HĐ chính thức APT (bản 35, 76) + mã có STT cho dòng mới
create or replace function public.out_items_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb; v_id uuid; n_new int := 0; n_upd int := 0; v_ids uuid[] := '{}'; v_line uuid; t public.out_items; v_xml boolean; v_part int; n_loai int := 0; v_ma text; v_stt int; v_so text;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_xml := coalesce(r->>'src', '') = 'xml'; v_part := coalesce((r->>'part')::int, 1); t := null;
    v_ma := r->>'ma_hang'; v_stt := (r->>'stt_hd')::int; v_so := r->>'so_hd_vao';
    -- Bản 76: dòng kế toán đã loại khỏi hệ thống → nạp lại HĐ không đưa vào lại
    if app.out_item_da_loai(r) then n_loai := n_loai + 1; continue; end if;
    -- Bản 35: nạp lại XML → nhận dòng cũ theo số HĐ + ký hiệu + STT dòng (mã hàng có thể đã đổi do ghép lại)
    if v_xml and v_stt is not null then
      select * into t from public.out_items x
       where x.ma_auto and ltrim(x.so_hd_vao, '0') = ltrim(v_so, '0') and coalesce(right(x.ky_hieu, 6), '') = coalesce(right(r->>'ky_hieu', 6), '')
         and x.stt_hd = v_stt limit 1;
      -- Bản 77: dòng nạp tay (HĐ tồn) mang mã dạng cũ {mã khai báo}-{số HĐ} → nhận lại, không tạo dòng thứ 2
      if t.id is null and v_ma not like 'CHUAKB-%' then
        select * into t from public.out_items x where not x.ma_auto and x.ma_hang = app.out_ma_cu(v_ma, v_so, v_stt)
         order by (x.stt_hd is not distinct from v_stt) desc, x.part limit 1;
      end if;
      -- Bản 77: dòng mới → mã có STT (kể cả khi trình duyệt còn chạy bản cũ); dòng có trước bản 77 → giữ dạng mã cũ
      if t.id is null or t.ma_stt then v_ma := app.out_ma_stt(v_ma, v_so, v_stt); v_part := 1;
      else v_ma := app.out_ma_cu(v_ma, v_so, v_stt); v_part := t.part; end if;
      if t.id is not null and t.ma_hang is distinct from v_ma
         and not exists(select 1 from public.out_items x where x.ma_hang = v_ma and x.part = v_part and x.id <> t.id) then
        update public.out_items set ma_hang = v_ma, part = v_part where id = t.id;
        select * into t from public.out_items where id = t.id;
      end if;
    end if;
    if t.id is null then select * into t from public.out_items where ma_hang = v_ma and part = v_part; end if;
    v_id := t.id;
    if v_id is null then n_new := n_new + 1; else n_upd := n_upd + 1; end if;
    v_line := nullif(r->>'acc_line_id', '')::uuid;
    if v_line is not null and not exists(select 1 from public.acc_lines where id = v_line) then v_line := null; end if;
    insert into public.out_items as x(ma_hang, part, stt_so, ten, dvt, vat, sl_nhap, dg_nhap, so_hd_vao, ky_hieu, ngay_vao, ncc, stt_hd, md, nvkd, username, gia_so, legacy, ma_auto, ma_stt, updated_at, updated_by)
    values (coalesce(t.ma_hang, v_ma), coalesce(t.part, v_part), (r->>'stt_so')::numeric, r->>'ten', r->>'dvt', (r->>'vat')::numeric, coalesce((r->>'sl_nhap')::numeric, 0), (r->>'dg_nhap')::numeric,
            r->>'so_hd_vao', r->>'ky_hieu', nullif(r->>'ngay_vao','')::date, r->>'ncc', (r->>'stt_hd')::int,
            case when r->>'md' ~* 'md' then app.norm_md(r->>'md') else nullif(btrim(r->>'md'), '') end, nullif(btrim(r->>'nvkd'), ''), nullif(btrim(r->>'username'), ''),
            nullif((r->>'gia_so')::numeric, 0), r->'legacy', v_xml, v_xml and v_stt is not null, now(), auth.uid())
    on conflict (ma_hang, part) do update set stt_so = excluded.stt_so, ten = excluded.ten, dvt = excluded.dvt, vat = excluded.vat, sl_nhap = excluded.sl_nhap, dg_nhap = excluded.dg_nhap,
      so_hd_vao = excluded.so_hd_vao, ky_hieu = excluded.ky_hieu, ngay_vao = excluded.ngay_vao, ncc = excluded.ncc, stt_hd = excluded.stt_hd,
      md = case when coalesce(x.match_src, '') = 'tay' then x.md else coalesce(excluded.md, x.md) end, nvkd = coalesce(excluded.nvkd, x.nvkd),
      username = case when coalesce(x.match_src, '') = 'tay' then x.username else coalesce(excluded.username, x.username) end,
      sale_id = case when coalesce(x.match_src, '') <> 'tay' and excluded.nvkd is not null and app.match_sale(excluded.nvkd) is not null then app.match_sale(excluded.nvkd) else x.sale_id end,
      gia_so = coalesce(excluded.gia_so, x.gia_so), legacy = excluded.legacy, ma_auto = x.ma_auto or excluded.ma_auto, updated_at = now(), updated_by = auth.uid()
    returning id into v_id;
    -- gắn đúng dòng nháp đã đối chiếu trên màn hình (trừ dòng kế toán đã ghép tay)
    if v_line is not null and coalesce(t.match_src, '') <> 'tay' and t.acc_line_id is distinct from v_line then
      if exists(select 1 from public.out_items o where o.acc_line_id = v_line and o.id <> v_id) then
        update public.out_items set acc_line_id = null where acc_line_id = v_line and id <> v_id and coalesce(match_src, '') <> 'tay';
      end if;
      update public.out_items set acc_line_id = v_line, match_src = 'ten', ma_kb = null,
        md = case when t.id is null or t.acc_line_id is null then md else null end,
        sale_id = case when t.id is null or t.acc_line_id is null then sale_id else null end,
        customer_id = case when t.id is null or t.acc_line_id is null then customer_id else null end,
        username = case when t.id is null or t.acc_line_id is null then username else null end,
        gia_khach = case when gia_src = 'sale' then gia_khach else null end, gia_src = case when gia_src = 'sale' then gia_src else null end,
        lech = false, lech_note = null, lech_ok_by = null, lech_ok_at = null, lech_ok_note = null
      where id = v_id;
    end if;
    perform app.out_item_match(v_id); perform app.out_item_automa(v_id); v_ids := v_ids || v_id;
  end loop;
  for v_id in select id from public.out_items where id = any(v_ids) and md is not null and (sale_id is null or username is null) loop perform app.out_item_match(v_id); end loop;
  insert into public.out_events(action, data) values ('import', jsonb_build_object('new', n_new, 'upd', n_upd, 'loai', n_loai, 'xml', exists(select 1 from jsonb_array_elements(p_rows) e where e->>'src' = 'xml')));
  return jsonb_build_object('new', n_new, 'upd', n_upd, 'loai', n_loai);
end $$;
revoke all on function public.out_items_import(jsonb) from public, anon;
grant execute on function public.out_items_import(jsonb) to authenticated;

-- Nạp HĐ tồn (bản 51, 76) + nhận ra dòng XML đã mang mã có STT
create or replace function public.out_items_import_ton(p_rows jsonb, p_dry boolean default true, p_he_so numeric default 1.03) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb; i int := -1; out jsonb := '[]'; v_ma text; v_part int; v_sale uuid; v_c uuid; v_kh text; v_md text; v_user text; v_gia numeric; v_st text; v_ly text;
        n_moi int := 0; n_co int := 0; n_sale int := 0; n_loi int := 0; v_id uuid;
begin
  if not app.has_role('admin', 'ke_toan') then raise exception 'Chỉ Kế toán / Admin nạp HĐ tồn'; end if;
  if p_he_so is null or p_he_so < 1.02 or p_he_so > 1.04 then raise exception 'Hệ số giá xuất phải trong 1,02 – 1,04 (biên 2–4%%)'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; v_st := 'moi'; v_ly := null; v_sale := null; v_c := null; v_kh := null;
    v_ma := upper(nullif(btrim(r->>'ma_hang'), '')); v_part := coalesce((r->>'part')::int, 1);
    v_md := case when r->>'md' ~* 'md' then app.norm_md(r->>'md') else nullif(btrim(r->>'md'), '') end;
    v_user := app.norm_username(nullif(btrim(r->>'username'), ''));
    v_gia := round(coalesce((r->>'dg_nhap')::numeric, 0) * p_he_so);
    if v_ma is null or coalesce(btrim(r->>'ten'), '') = '' then v_st := 'loi'; v_ly := 'Thiếu mã hàng / tên hàng';
    elsif coalesce((r->>'sl_nhap')::numeric, 0) <= 0 then v_st := 'loi'; v_ly := 'Số lượng nhập phải > 0';
    elsif coalesce((r->>'dg_nhap')::numeric, 0) <= 0 then v_st := 'loi'; v_ly := 'Thiếu đơn giá nhập';
    elsif app.out_item_da_loai(r || jsonb_build_object('ma_hang', v_ma, 'part', v_part)) then v_st := 'da_co'; v_ly := 'Dòng đã loại khỏi hệ thống — bỏ qua';
    elsif nullif(btrim(r->>'nvkd'), '') is null then v_st := 'thieu_sale'; v_ly := 'Không có tên sale — không nạp';
    else
      v_sale := app.match_sale(r->>'nvkd');
      if v_sale is null then v_st := 'thieu_sale'; v_ly := 'Không nhận ra sale "' || btrim(r->>'nvkd') || '" — sửa đúng tên trên ERP';
      elsif exists(select 1 from public.out_items x where (x.ma_hang = v_ma and x.part = v_part) or (x.ma_stt and x.ma_hang = v_ma || '-' || x.stt_hd)) then v_st := 'da_co'; v_ly := 'Mã hàng đã có trong ERP — bỏ qua';
      end if;
    end if;
    if v_user is not null then
      select c.id, coalesce(nullif(btrim(c.company_name), ''), c.contact_name) into v_c, v_kh from public.customers c where c.deleted_at is null
        and (lower(btrim(c.sys_username)) = lower(v_user) or upper(btrim(c.sys_code)) = upper(v_user)) limit 1;
    end if;
    if v_st = 'moi' and not p_dry then
      insert into public.out_items(ma_hang, part, stt_so, ten, dvt, vat, sl_nhap, dg_nhap, so_hd_vao, ky_hieu, ngay_vao, ncc, stt_hd, md, nvkd, username,
                                   sale_id, customer_id, gia_khach, gia_src, match_src, ma_auto, note, updated_at, updated_by)
      values (v_ma, v_part, (r->>'stt_so')::numeric, btrim(r->>'ten'), nullif(btrim(r->>'dvt'), ''), (r->>'vat')::numeric, (r->>'sl_nhap')::numeric, (r->>'dg_nhap')::numeric,
              nullif(btrim(r->>'so_hd_vao'), ''), nullif(btrim(r->>'ky_hieu'), ''), nullif(r->>'ngay_vao', '')::date, nullif(btrim(r->>'ncc'), ''), (r->>'stt_hd')::int,
              v_md, btrim(r->>'nvkd'), v_user, v_sale, v_c, v_gia, 'ton', 'ton', false, 'HĐ tồn nạp tay', now(), auth.uid())
      returning id into v_id;
      insert into public.out_events(item_id, action, data) values (v_id, 'import_ton', jsonb_build_object('he_so', p_he_so));
    end if;
    case v_st when 'moi' then n_moi := n_moi + 1; when 'da_co' then n_co := n_co + 1; when 'thieu_sale' then n_sale := n_sale + 1; else n_loi := n_loi + 1; end case;
    out := out || jsonb_build_object('i', i, 'st', v_st, 'ly_do', v_ly, 'sale_id', v_sale, 'kh', v_kh, 'co_kh', v_c is not null, 'gia', v_gia, 'md', v_md, 'username', v_user);
  end loop;
  if not p_dry and n_moi > 0 then
    insert into public.out_events(action, data) values ('import_ton', jsonb_build_object('moi', n_moi, 'bo_qua', n_co + n_sale + n_loi, 'he_so', p_he_so));
  end if;
  return jsonb_build_object('rows', out, 'moi', n_moi, 'da_co', n_co, 'thieu_sale', n_sale, 'loi', n_loi);
end $$;
revoke all on function public.out_items_import_ton(jsonb, boolean, numeric) from public, anon;
grant execute on function public.out_items_import_ton(jsonb, boolean, numeric) to authenticated;
