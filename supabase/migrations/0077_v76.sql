-- =====================================================================
-- 0077 · Bản 76 (21/12/2026) — Loại dòng HĐ đầu vào không thuộc hệ thống
--  Dòng HĐ chính thức APT không phải hàng Nam Trung (APT xuất gộp chung HĐ, nạp nhầm, trùng) nằm mãi ở khu
--  "Dòng HĐ cần kế toán xử lý". Kế toán / BGĐ / Admin loại các dòng này khỏi ERP, có lý do, khôi phục được.
--  · Bảng out_items_loai: lưu nguyên dòng bị loại (data = bản ghi out_items đầy đủ) + lý do, người loại, lúc loại.
--    Dòng bị loại RỜI bảng out_items → tự biến khỏi mọi màn hình, báo cáo tồn, Excel HĐ chính thức / VTHH, đếm.
--  · out_items_loai_bo(p_ids, p_ly_do): chỉ loại dòng CHƯA ghép nháp xe và chưa nằm trong phiếu xuất HĐ nào.
--  · out_items_khoi_phuc(p_ids): đưa dòng về lại out_items như cũ.
--  · out_items_import / out_items_import_ton: nạp lại HĐ bỏ qua dòng đã loại (khớp mã hàng + phần,
--    hoặc số HĐ + ký hiệu + STT dòng), trả thêm số dòng bỏ qua 'loai'.
--  Không đổi dữ liệu có sẵn.
-- =====================================================================
set search_path = public, app, extensions;

create table if not exists public.out_items_loai(
  id uuid primary key,                       -- = out_items.id cũ, khôi phục giữ nguyên id
  ma_hang text not null, part int not null default 1,
  so_hd_vao text, ky_hieu text, stt_hd int, ngay_vao date, ncc text,
  ten text, dvt text, sl_nhap numeric, dg_nhap numeric,
  data jsonb not null,                       -- bản ghi out_items đầy đủ lúc loại
  ly_do text not null,
  loai_by uuid references public.profiles(id), loai_at timestamptz not null default now()
);
create index if not exists out_items_loai_ma on public.out_items_loai(ma_hang, part);
create index if not exists out_items_loai_hd on public.out_items_loai(ltrim(so_hd_vao, '0'), stt_hd);
alter table public.out_items_loai enable row level security;
drop policy if exists oil_read on public.out_items_loai;
create policy oil_read on public.out_items_loai for select to authenticated using (app.is_acc());
revoke insert, update, delete, truncate on public.out_items_loai from anon, authenticated;
grant select on public.out_items_loai to authenticated;

-- Dòng nạp (jsonb 1 dòng HĐ) có trùng dòng đã loại không
create or replace function app.out_item_da_loai(r jsonb) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists(select 1 from public.out_items_loai l
     where (l.ma_hang = r->>'ma_hang' and l.part = coalesce((r->>'part')::int, 1))
        or ((r->>'stt_hd') is not null and nullif(r->>'so_hd_vao', '') is not null
            and ltrim(l.so_hd_vao, '0') = ltrim(r->>'so_hd_vao', '0') and l.stt_hd = (r->>'stt_hd')::int
            and coalesce(right(l.ky_hieu, 6), '') = coalesce(right(r->>'ky_hieu', 6), '')))
$$;
revoke all on function app.out_item_da_loai(jsonb) from public, anon;

drop function if exists public.out_items_loai_bo(uuid[], text);
create function public.out_items_loai_bo(p_ids uuid[], p_ly_do text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare t public.out_items; n int := 0; v_ly text := nullif(btrim(p_ly_do), '');
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / BGĐ / Admin được loại dòng HĐ'; end if;
  if v_ly is null or length(v_ly) < 3 then raise exception 'Nhập lý do loại (ít nhất 3 ký tự)'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Chưa chọn dòng nào'; end if;
  for t in select * from public.out_items where id = any(p_ids) order by so_hd_vao, stt_hd, ma_hang, part for update loop
    if t.acc_line_id is not null then raise exception 'Dòng % đã ghép nháp xe — chỉ loại được dòng chưa ghép', t.ma_hang; end if;
    if exists(select 1 from public.out_invoice_lines where item_id = t.id) then raise exception 'Dòng % đã nằm trong phiếu xuất HĐ — không loại được', t.ma_hang; end if;
    insert into public.out_items_loai(id, ma_hang, part, so_hd_vao, ky_hieu, stt_hd, ngay_vao, ncc, ten, dvt, sl_nhap, dg_nhap, data, ly_do, loai_by)
    values (t.id, t.ma_hang, t.part, t.so_hd_vao, t.ky_hieu, t.stt_hd, t.ngay_vao, t.ncc, t.ten, t.dvt, t.sl_nhap, t.dg_nhap, to_jsonb(t), v_ly, auth.uid());
    -- giữ lịch sử sự kiện của dòng (FK on delete cascade) — gỡ liên kết, đánh dấu để khôi phục gắn lại
    update public.out_events set item_id = null, data = coalesce(data, '{}'::jsonb) || jsonb_build_object('item_loai', t.id) where item_id = t.id;
    delete from public.out_items where id = t.id;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Không tìm thấy dòng nào — có thể đã được loại trước đó'; end if;
  insert into public.out_events(action, note, data) values ('loai', v_ly, jsonb_build_object('n', n, 'ids', to_jsonb(p_ids)));
  return jsonb_build_object('n', n);
end $$;
revoke all on function public.out_items_loai_bo(uuid[], text) from public, anon;
grant execute on function public.out_items_loai_bo(uuid[], text) to authenticated;

drop function if exists public.out_items_khoi_phuc(uuid[]);
create function public.out_items_khoi_phuc(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare l public.out_items_loai; n int := 0;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / BGĐ / Admin được khôi phục dòng HĐ'; end if;
  for l in select * from public.out_items_loai where id = any(p_ids) order by so_hd_vao, stt_hd, ma_hang, part for update loop
    if exists(select 1 from public.out_items where id = l.id or (ma_hang = l.ma_hang and part = l.part)) then
      raise exception 'Mã % đã có lại trong ERP — không khôi phục được', l.ma_hang; end if;
    insert into public.out_items select (jsonb_populate_record(null::public.out_items, l.data)).*;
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

-- Nạp HĐ chính thức APT (bản 35) + bỏ qua dòng đã loại
create or replace function public.out_items_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb; v_id uuid; n_new int := 0; n_upd int := 0; v_ids uuid[] := '{}'; v_line uuid; t public.out_items; v_xml boolean; v_part int; n_loai int := 0;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_xml := coalesce(r->>'src', '') = 'xml'; v_part := coalesce((r->>'part')::int, 1); t := null;
    -- Bản 76: dòng kế toán đã loại khỏi hệ thống → nạp lại HĐ không đưa vào lại
    if app.out_item_da_loai(r) then n_loai := n_loai + 1; continue; end if;
    -- Bản 35: nạp lại XML → nhận dòng cũ theo số HĐ + ký hiệu + STT dòng (mã hàng có thể đã đổi do ghép lại)
    if v_xml and (r->>'stt_hd') is not null then
      select * into t from public.out_items x
       where x.ma_auto and ltrim(x.so_hd_vao, '0') = ltrim(r->>'so_hd_vao', '0') and coalesce(right(x.ky_hieu, 6), '') = coalesce(right(r->>'ky_hieu', 6), '')
         and x.stt_hd = (r->>'stt_hd')::int limit 1;
      if t.id is not null and t.ma_hang is distinct from r->>'ma_hang'
         and not exists(select 1 from public.out_items x where x.ma_hang = r->>'ma_hang' and x.part = v_part and x.id <> t.id) then
        update public.out_items set ma_hang = r->>'ma_hang', part = v_part where id = t.id;
        select * into t from public.out_items where id = t.id;
      end if;
    end if;
    if t.id is null then select * into t from public.out_items where ma_hang = r->>'ma_hang' and part = v_part; end if;
    v_id := t.id;
    if v_id is null then n_new := n_new + 1; else n_upd := n_upd + 1; end if;
    v_line := nullif(r->>'acc_line_id', '')::uuid;
    if v_line is not null and not exists(select 1 from public.acc_lines where id = v_line) then v_line := null; end if;
    insert into public.out_items as x(ma_hang, part, stt_so, ten, dvt, vat, sl_nhap, dg_nhap, so_hd_vao, ky_hieu, ngay_vao, ncc, stt_hd, md, nvkd, username, gia_so, legacy, ma_auto, updated_at, updated_by)
    values (coalesce(t.ma_hang, r->>'ma_hang'), coalesce(t.part, v_part), (r->>'stt_so')::numeric, r->>'ten', r->>'dvt', (r->>'vat')::numeric, coalesce((r->>'sl_nhap')::numeric, 0), (r->>'dg_nhap')::numeric,
            r->>'so_hd_vao', r->>'ky_hieu', nullif(r->>'ngay_vao','')::date, r->>'ncc', (r->>'stt_hd')::int,
            case when r->>'md' ~* 'md' then app.norm_md(r->>'md') else nullif(btrim(r->>'md'), '') end, nullif(btrim(r->>'nvkd'), ''), nullif(btrim(r->>'username'), ''),
            nullif((r->>'gia_so')::numeric, 0), r->'legacy', v_xml, now(), auth.uid())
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

-- Nạp HĐ tồn (bản 51) + bỏ qua dòng đã loại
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
      elsif exists(select 1 from public.out_items x where x.ma_hang = v_ma and x.part = v_part) then v_st := 'da_co'; v_ly := 'Mã hàng đã có trong ERP — bỏ qua';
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
