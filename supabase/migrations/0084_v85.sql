-- =====================================================================
-- 0084 · Bản 85 (28/12/2026) — Đối soát xe tải nhanh + bộ lọc đủ thông tin ở Hóa đơn của tôi
--  1. Quy tắc xem (RLS) của dòng đối soát / xe / nhật ký / dòng HĐ vào / phiếu HĐ: trước đây PostgreSQL chạy lại hàm
--     kiểm quyền cho TỪNG DÒNG (1.600 dòng ≈ 0,8–0,9 giây mỗi lần mở trang). Nay bọc trong (select …) → mỗi lần gọi chỉ
--     kiểm quyền 1 lần. Ai xem được gì GIỮ NGUYÊN, chỉ đổi cách tính (test 99zy_v85 so từng người, trước và sau).
--  2. out_invoices_page(p) nhận thêm p.loc = { q, kh, hang, md, so, xe, tu, den, tien_tu, tien_den }:
--     q = tìm mọi thông tin; các ô còn lại lọc riêng từng mục. Không phân biệt dấu / hoa thường, nhiều từ = phải có đủ.
--     counts cũng đếm theo loc (lấy bằng lần gọi limit = 0; gọi kèm status + limit > 0 thì counts chỉ có trạng thái đó). Dòng trả thêm hang_khop = tên hàng khớp từ khóa. Không truyền loc → chạy y như cũ.
--  Không đổi dữ liệu.
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 85');

-- ---------- 1. Quy tắc xem: kiểm quyền 1 lần / truy vấn ----------
drop policy if exists acc_lines_read on public.acc_lines;
create policy acc_lines_read on public.acc_lines for select to authenticated using (
  (select app.is_acc()) or (not is_test and (
    sale_id = any((select app.my_scope())::uuid[])
    or ((select app.is_acc_approver()) and status = 'pending_approval')
    or (sale_id is null and luong in ('A', 'B') and (select app.has_role('sale', 'tn_kd', 'tp_kd'))))));
drop policy if exists acc_lines_write on public.acc_lines;
create policy acc_lines_write on public.acc_lines for all to authenticated using ((select app.is_acc())) with check ((select app.is_acc()));

drop policy if exists acc_trucks_read on public.acc_trucks;
create policy acc_trucks_read on public.acc_trucks for select to authenticated using (
  (select app.is_acc()) or (select app.is_acc_approver()) or exists(select 1 from public.acc_lines l where l.truck_id = acc_trucks.id and not l.is_test
    and (l.sale_id = any((select app.my_scope())::uuid[]) or (l.sale_id is null and l.luong in ('A', 'B') and (select app.has_role('sale', 'tn_kd', 'tp_kd'))))));
drop policy if exists acc_trucks_write on public.acc_trucks;
create policy acc_trucks_write on public.acc_trucks for all to authenticated using ((select app.is_acc())) with check ((select app.is_acc()));

drop policy if exists acc_ev_read on public.acc_events;
create policy acc_ev_read on public.acc_events for select to authenticated using (
  (select app.is_acc()) or exists(select 1 from public.acc_lines l where l.id = acc_events.line_id
    and (l.sale_id = any((select app.my_scope())::uuid[]) or (select app.is_acc_approver()))));

-- Khung chi tiết dòng đối soát đọc out_items_v (dòng HĐ vào + phiếu đã lập)
drop policy if exists out_items_read on public.out_items;
create policy out_items_read on public.out_items for select to authenticated using (
  (select app.is_acc()) or sale_id = any((select app.my_scope())::uuid[]) or (sale_id is null and (select app.has_role('sale', 'tn_kd', 'tp_kd'))));
drop policy if exists out_invoices_read on public.out_invoices;
create policy out_invoices_read on public.out_invoices for select to authenticated using (
  (select app.is_acc()) or sale_id = any((select app.my_scope())::uuid[]));
drop policy if exists out_invoice_lines_read on public.out_invoice_lines;
create policy out_invoice_lines_read on public.out_invoice_lines for select to authenticated using (
  exists(select 1 from public.out_invoices i where i.id = out_invoice_lines.invoice_id
    and ((select app.is_acc()) or i.sale_id = any((select app.my_scope())::uuid[]))));

-- ---------- 2. Bộ lọc phiếu HĐ ----------
/* Bỏ ô trống; không còn ô nào → null (= không lọc) */
create or replace function app.loc_gon(p jsonb) returns jsonb language sql immutable set search_path = public, app as $$
  select jsonb_object_agg(k, btrim(v)) from jsonb_each_text(case when jsonb_typeof(p) = 'object' then p end) x(k, v)
   where btrim(v) <> '' and k in ('q', 'kh', 'hang', 'md', 'so', 'xe', 'tu', 'den', 'tien_tu', 'tien_den')
$$;
/* Tách từ khóa: cách nhau bằng khoảng trắng, bỏ dấu; "12.345.000" → 12345000; "MD3354-1" giữ thành cụm "md3354 1" */
create or replace function app.loc_tu(p text) returns text[] language sql immutable set search_path = public, app as $$
  select coalesce(array_agg(w), '{}') from (
    select case when t ~ '^[0-9]{1,3}([.,][0-9]{3})+$' then regexp_replace(t, '[.,]', '', 'g') else app.norm_text(t) end w
      from regexp_split_to_table(btrim(coalesce(p, '')), '\s+') t) z where w <> ''
$$;
/* Chuỗi đã bỏ dấu có đủ mọi từ khóa không (không có từ khóa → khớp) */
create or replace function app.loc_khop(p_chuoi text, p_tu text[]) returns boolean language sql immutable as $$
  select not exists(select 1 from unnest(p_tu) w where strpos(coalesce(p_chuoi, ''), w) = 0)
$$;
/* Phiếu khớp bộ lọc, trong phạm vi được xem; p_st: chỉ xét 1 trạng thái (đỡ quét cả nghìn HĐ đã ký khi mở tab khác) */
create or replace function app.out_inv_loc(p jsonb, p_acc boolean, p_tree uuid[], p_st text) returns uuid[]
language sql stable security definer set search_path = public, app as $$
  with i as (
    select i.*, coalesce(i.ngay_hd, (i.status_at at time zone 'Asia/Ho_Chi_Minh')::date) ngay,
           concat_ws(' ', c.code, c.sys_code, c.sys_username, c.company_name, c.contact_name) kh, s.full_name sale
      from public.out_invoices i left join public.customers c on c.id = i.customer_id left join public.profiles s on s.id = i.sale_id
     where (p_acc or i.sale_id = any(p_tree)) and (p_st is null or i.status = p_st)),
  d as (
    select l.invoice_id, sum(round(l.sl * l.don_gia) + round(round(l.sl * l.don_gia) * coalesce(l.vat, t.vat, 0))) tong,
           case when p ? 'q' then app.norm_text(string_agg(distinct concat_ws(' ', t.ten, t.ma_hang, t.ma_kb), ' | ')) end hang,
           case when p ? 'hang' then bool_or(app.loc_khop(app.norm_text(concat_ws(' ', t.ten, t.ma_hang, t.ma_kb)), app.loc_tu(p->>'hang'))) end co_hang,
           app.norm_text(string_agg(distinct t.md, ' ')) md, app.norm_text(string_agg(distinct t.username, ' ')) username,
           string_agg(distinct app.hd_of(t.so_hd_vao, t.ma_hang), ' ') hd_vao,
           case when p ?| '{q,xe}' then app.norm_text(string_agg(distinct concat_ws(' ', k.name, x.xe), ' ')) end xe
      from public.out_invoice_lines l join public.out_items t on t.id = l.item_id join i on i.id = l.invoice_id
      left join public.acc_lines a on a.id = t.acc_line_id left join public.acc_trucks k on k.id = a.truck_id
      left join public.out_hd_xe x on x.so_hd = ltrim(t.so_hd_vao, '0')
     group by l.invoice_id)
  select coalesce(array_agg(i.id), '{}') from i left join d on d.invoice_id = i.id
   where (p->>'q' is null or app.loc_khop(concat_ws(' ', app.norm_text(concat_ws(' ', i.code, i.so_hd, i.ma_tra_cuu, i.buyer_name, i.tax_code, i.address, i.email, i.buyer_info, i.note, i.kh, i.sale,
            to_char(i.ngay, 'DD/MM/YYYY'))), d.hang, d.md, d.username, d.hd_vao, d.xe, d.tong::bigint::text), app.loc_tu(p->>'q')))
     and (p->>'kh' is null or app.loc_khop(concat_ws(' ', app.norm_text(concat_ws(' ', i.buyer_name, i.tax_code, i.buyer_info, i.kh)), d.username), app.loc_tu(p->>'kh')))
     and (p->>'hang' is null or d.co_hang)
     and (p->>'md' is null or app.loc_khop(d.md, app.loc_tu(p->>'md')))
     and (p->>'so' is null or app.loc_khop(concat_ws(' ', app.norm_text(concat_ws(' ', i.so_hd, i.code)), d.hd_vao), app.loc_tu(p->>'so')))
     and (p->>'xe' is null or app.loc_khop(d.xe, app.loc_tu(p->>'xe')))
     and (p->>'tu' is null or i.ngay >= (p->>'tu')::date) and (p->>'den' is null or i.ngay <= (p->>'den')::date)
     and (p->>'tien_tu' is null or coalesce(d.tong, 0) >= (p->>'tien_tu')::numeric) and (p->>'tien_den' is null or coalesce(d.tong, 0) <= (p->>'tien_den')::numeric)
$$;
revoke all on function app.out_inv_loc(jsonb, boolean, uuid[], text) from public, anon, authenticated;

-- Danh sách phiếu: như bản 31, thêm p.loc
create or replace function public.out_invoices_page(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_st text := nullif(p->>'status', ''); v_q text := nullif(btrim(p->>'q'), ''); v_sale uuid := nullif(p->>'sale', '')::uuid;
        v_off int := coalesce((p->>'offset')::int, 0); v_flag text := nullif(p->>'flag', ''); v_next text := nullif(p->>'next', ''); v_sort text := coalesce(nullif(p->>'sort', ''), 'at'); v_dir text := coalesce(nullif(p->>'dir', ''), 'desc'); v_sua int; v_misa int; v_lim int := least(coalesce((p->>'limit')::int, 20), 500); r jsonb; n bigint; c jsonb; v_cg int;
        v_acc boolean := app.is_acc(); v_tree uuid[] := app.my_scope(); v_hd text := nullif(ltrim(btrim(p->>'hd'), '0'), '');
        v_from date := nullif(p->>'from', '')::date; v_to date := nullif(p->>'to', '')::date; mf jsonb;
        v_loc jsonb := app.loc_gon(p->'loc'); v_ids uuid[]; v_tk text[];
begin
  if v_loc is not null then
    v_ids := app.out_inv_loc(v_loc, v_acc, v_tree, case when v_lim > 0 then v_st end); v_tk := app.loc_tu(coalesce(v_loc->>'hang', v_loc->>'q'));
  end if;
  select coalesce(jsonb_object_agg(status, k), '{}') into c
    from (select status, count(*) k from public.out_invoices i where (v_acc or i.sale_id = any(v_tree)) and (v_sale is null or i.sale_id = v_sale)
       and (v_from is null or i.created_at >= v_from) and (v_to is null or i.created_at < v_to + 1)
       and (v_hd is null or exists(select 1 from public.out_invoice_lines l join public.out_items t on t.id = l.item_id where l.invoice_id = i.id and app.hd_of(t.so_hd_vao, t.ma_hang) = v_hd))
       and (v_ids is null or i.id = any(v_ids)) group by status) z;
  -- nháp mới nhất chưa gửi khách
  select count(*) into v_cg from public.out_invoices i
   where i.status = 'da_nhap' and (v_acc or i.sale_id = any(v_tree)) and (v_sale is null or i.sale_id = v_sale)
     and exists(select 1 from public.out_invoice_files f where f.invoice_id = i.id and f.kind = 'nhap' and f.sent_at is null
                  and f.version = (select max(x.version) from public.out_invoice_files x where x.invoice_id = i.id and x.kind = 'nhap'));
  select count(*) filter (where i.sua_sau_nhap), count(*) filter (where i.misa_at is null),
         jsonb_build_object(
           'api_san_sang', count(*) filter (where i.misa_at is null and mm.id is null),
           'api_cu', count(*) filter (where mm.trang_thai = 'da_tao' and mm.invoice_version < i.version),
           'api_loi', count(*) filter (where ml.trang_thai = 'loi' or mm.khop is false),
           'api_co', count(*) filter (where mm.trang_thai in ('dang_tao','da_tao') and mm.invoice_version >= i.version),
           'tay', count(*) filter (where i.misa_at is not null and mm.id is null))
    into v_sua, v_misa, mf
    from public.out_invoices i
    left join lateral (select m.id, m.trang_thai, m.invoice_version, m.khop from public.out_misa m where m.invoice_id = i.id and m.trang_thai in ('dang_tao','da_tao','da_phat_hanh') limit 1) mm on true
    left join lateral (select m.trang_thai from public.out_misa m where m.invoice_id = i.id order by m.lan desc limit 1) ml on true
   where i.status = 'cho_nhap' and (v_acc or i.sale_id = any(v_tree)) and (v_sale is null or i.sale_id = v_sale);
  if v_lim = 0 then return jsonb_build_object('total', 0, 'rows', '[]'::jsonb, 'counts', c, 'chua_gui', v_cg, 'sua', v_sua, 'misa_chua', v_misa, 'mf', mf); end if;
  with base as materialized (select v.*, ml.misa from public.out_invoices v
                               left join lateral (select jsonb_build_object('hd_id', m.id, 'lan', m.lan, 'st', m.trang_thai, 'khop', m.khop, 'cu', m.invoice_version < v.version and m.trang_thai = 'da_tao',
                                   'so_hd', m.so_hd, 'loi', left(m.loi_text, 300), 'pdf', m.file_id is not null, 'at', m.updated_at) misa
                                   from public.out_misa m where m.invoice_id = v.id order by m.lan desc limit 1) ml on true
                              where (v_acc or v.sale_id = any(v_tree)) and (v_sale is null or v.sale_id = v_sale)
                               and (v_ids is null or v.id = any(v_ids))
                               and (v_from is null or v.created_at >= v_from) and (v_to is null or v.created_at < v_to + 1)
                               and (v_hd is null or exists(select 1 from public.out_invoice_lines l join public.out_items t on t.id = l.item_id where l.invoice_id = v.id and app.hd_of(t.so_hd_vao, t.ma_hang) = v_hd))
                               and (v_st is null and v.status <> 'huy' or v.status = v_st)
                               and (v_flag is null or v_flag = 'sua' and v.sua_sau_nhap or v_flag = 'misa_chua' and v.misa_at is null
                                    or v_flag = 'api_san_sang' and v.misa_at is null and not exists(select 1 from public.out_misa m where m.invoice_id = v.id and m.trang_thai in ('dang_tao','da_tao','da_phat_hanh'))
                                    or v_flag = 'api_cu' and exists(select 1 from public.out_misa m where m.invoice_id = v.id and m.trang_thai = 'da_tao' and m.invoice_version < v.version)
                                    or v_flag = 'api_loi' and (ml.misa->>'st' = 'loi' or ml.misa->>'khop' = 'false')
                                    or v_flag = 'api_co' and exists(select 1 from public.out_misa m where m.invoice_id = v.id and m.trang_thai in ('dang_tao','da_tao') and m.invoice_version >= v.version)
                                    or v_flag = 'tay' and v.misa_at is not null and not exists(select 1 from public.out_misa m where m.invoice_id = v.id and m.trang_thai in ('dang_tao','da_tao','da_phat_hanh')))),
  a as (select l.invoice_id, count(*) n, sum(round(l.sl * l.don_gia)) tt, sum(round(round(l.sl * l.don_gia) * coalesce(l.vat, t.vat, 0))) thue,
               bool_or(t.dg_nhap is not null and l.don_gia < t.dg_nhap) duoi_gia, string_agg(t.ma_hang || ' ' || coalesce(t.md, ''), ' ') tim,
               string_agg(distinct t.md, ', ') mds, bool_or(coalesce(l.vat, t.vat) >= 0.095) vat10,
               string_agg(distinct t.ma_hang, ', ') mas, string_agg(distinct app.hd_of(t.so_hd_vao, t.ma_hang), ', ') hds
          from public.out_invoice_lines l join public.out_items t on t.id = l.item_id where l.invoice_id in (select id from base) group by l.invoice_id),
  fl as (select distinct on (invoice_id, kind) invoice_id, kind, version, sent_at from public.out_invoice_files
          where invoice_id in (select id from base) order by invoice_id, kind, version desc),
  f as (select b.*, coalesce(a.n, 0) so_dong, coalesce(a.tt, 0) tien_hang, coalesce(a.thue, 0) tien_thue, coalesce(a.duoi_gia, false) duoi_gia, a.mds, coalesce(a.vat10, false) vat10, a.mas, a.hds,
               fn.version nhap_v, fn.sent_at is not null nhap_sent, fk.version ky_v,
               case when cardinality(v_tk) > 0 then (select jsonb_agg(distinct t.ten) from public.out_invoice_lines l join public.out_items t on t.id = l.item_id
                 where l.invoice_id = b.id and app.loc_khop(app.norm_text(concat_ws(' ', t.ten, t.ma_hang, t.ma_kb)), v_tk)) end hang_khop
          from base b left join a on a.invoice_id = b.id
          left join fl fn on fn.invoice_id = b.id and fn.kind = 'nhap' left join fl fk on fk.invoice_id = b.id and fk.kind = 'ky'
         where (v_q is null or concat_ws(' ', b.code, b.buyer_name, b.tax_code, b.so_hd, b.buyer_info, a.tim) ilike '%' || v_q || '%')
           and (v_next is null or b.status = 'da_nhap' and fn.version is not null and (v_next = 'chua_gui' and fn.sent_at is null or v_next = 'cho_khach' and fn.sent_at is not null))),
  o as (select f.*, row_number() over (order by
          case when v_dir = 'asc' then case v_sort when 'code' then f.code when 'buyer' then lower(coalesce(f.buyer_name, f.buyer_info)) when 'status' then f.status when 'md' then f.mds when 'sale' then f.sale_id::text end end asc nulls last,
          case when v_dir <> 'asc' then case v_sort when 'code' then f.code when 'buyer' then lower(coalesce(f.buyer_name, f.buyer_info)) when 'status' then f.status when 'md' then f.mds when 'sale' then f.sale_id::text end end desc nulls last,
          case when v_sort = 'tien' and v_dir = 'asc' then f.tien_hang + f.tien_thue end asc nulls last,
          case when v_sort = 'tien' and v_dir <> 'asc' then f.tien_hang + f.tien_thue end desc nulls last,
          case when v_dir = 'asc' and v_sort = 'at' then f.status_at end asc, f.status_at desc) rn, count(*) over () tot from f)
  select max(tot), coalesce(jsonb_agg(to_jsonb(o) - 'rn' - 'tot' order by rn) filter (where rn > v_off and rn <= v_off + v_lim), '[]') into n, r from o;
  return jsonb_build_object('total', coalesce(n, 0), 'rows', r, 'counts', c, 'chua_gui', v_cg, 'sua', v_sua, 'misa_chua', v_misa, 'mf', mf);
end $$;
revoke all on function public.out_invoices_page(jsonb) from public, anon;
grant execute on function public.out_invoices_page(jsonb) to authenticated;

reset search_path;
