-- =====================================================================
-- 0085 · Bản 86 (28/12/2026) — Sổ hóa đơn: Nhập – Xuất – Tồn (thay màn "Duyệt giá & tồn HĐ")
--  so_hd(p)          : 4 cách xem cùng 1 nguồn số — p.xem = 'hang' (mặt hàng) | 'vao' (HĐ nhập) | 'ra' (HĐ xuất) | 'xe' (xe hàng)
--                      p.tu / p.den (kỳ), p.sale, p.tt (tình trạng), p.loc (bộ lọc như bản 85), p.hd_key / p.xe_id (mở 1 HĐ / 1 xe), offset, limit
--  so_hd_di(p_item)  : đường đi của 1 mặt hàng (nhập → từng HĐ xuất → tồn sau mỗi lần)
--  so_hd_canh_bao()  : số việc cần chú ý, tính đến hôm nay
--  Quy tắc số:
--   · Nhập = dòng HĐ chính thức APT (out_items), theo ngày HĐ vào. Thiếu ngày → tính là có từ trước (tồn đầu kỳ).
--   · Xuất = dòng phiếu của HĐ ĐÃ KÝ, theo ngày HĐ (thiếu thì ngày chuyển Đã ký). Tiền xuất tính theo GIÁ NHẬP để cộng trừ được với tồn; doanh số riêng.
--   · Tồn đầu + nhập − xuất = tồn cuối. Trong tồn cuối: "đang làm" = đã lên phiếu nhưng chưa ký; "còn" = chưa lên phiếu nào.
--  Phạm vi: kế toán / BGĐ thấy hết, trưởng nhóm / trưởng phòng thấy nhóm mình (app.my_scope). Chỉ thêm hàm đọc, không đổi bảng / dữ liệu.
-- =====================================================================
set search_path = public, app, extensions;

/* Ngày tính xuất của phiếu đã ký */
create or replace function app.hd_ngay_ky(p_ngay date, p_at timestamptz) returns date language sql immutable as $$
  select coalesce(p_ngay, (p_at at time zone 'Asia/Ho_Chi_Minh')::date) $$;

/* Mỗi dòng HĐ nhập: tồn đầu, nhập, xuất, tồn cuối trong kỳ [p_tu, p_den]; p_tu null = từ đầu */
create or replace function app.so_hd_dong(p_tu date, p_den date, p_acc boolean, p_tree uuid[], p_sale text, p_loc jsonb)
returns table(id uuid, ma_hang text, part int, ten text, dvt text, vat numeric, sl_nhap numeric, dg_nhap numeric, hd text, hd_key text, ky_hieu text, ngay_vao date, ncc text,
  md text, username text, khach text, sale_id uuid, sale text, acc_line_id uuid, xe_id uuid, xe text,
  dau numeric, nhap numeric, xuat numeric, cuoi numeric, dang numeric, con numeric, tien_ban numeric, thue_ban numeric, duoi_gia boolean, phieu jsonb)
language sql stable security definer set search_path = public, app as $$
  with t as (
    select t.*, app.hd_of(t.so_hd_vao, t.ma_hang) hd, coalesce(c.company_name, c.contact_name) khach, s.full_name sale, k.id xe_id, coalesce(k.name, x.xe) xe,
           concat_ws(' ', c.code, c.sys_code, c.sys_username, c.company_name, c.contact_name) kh_tim
      from public.out_items t left join public.customers c on c.id = t.customer_id left join public.profiles s on s.id = t.sale_id
      left join public.acc_lines a on a.id = t.acc_line_id left join public.acc_trucks k on k.id = a.truck_id
      left join public.out_hd_xe x on x.so_hd = ltrim(t.so_hd_vao, '0')
     where (p_acc or t.sale_id = any(p_tree)) and (p_sale is null or coalesce(t.sale_id::text, '—') = p_sale)),
  l as (
    select l.item_id, l.sl, l.don_gia, i.id, i.code, i.so_hd, i.status, i.buyer_name, i.tax_code, i.created_at, app.hd_ngay_ky(i.ngay_hd, i.status_at) ngay,
           round(l.sl * l.don_gia) tien, round(round(l.sl * l.don_gia) * coalesce(l.vat, t.vat, 0)) thue, l.don_gia < t.dg_nhap duoi,
           i.status = 'da_ky' and app.hd_ngay_ky(i.ngay_hd, i.status_at) <= p_den ky
      from public.out_invoice_lines l join public.out_invoices i on i.id = l.invoice_id join t on t.id = l.item_id where i.status <> 'huy'),
  x as (
    select item_id, coalesce(sum(sl) filter (where ky and ngay < p_tu), 0) truoc, coalesce(sum(sl) filter (where ky and (p_tu is null or ngay >= p_tu)), 0) xuat,
           coalesce(sum(tien) filter (where ky and (p_tu is null or ngay >= p_tu)), 0) tien, coalesce(sum(thue) filter (where ky and (p_tu is null or ngay >= p_tu)), 0) thue,
           -- chưa ký tính đến ngày chốt: phiếu đã lập, chưa ký hoặc ký sau ngày chốt
           coalesce(sum(sl) filter (where not ky and (created_at at time zone 'Asia/Ho_Chi_Minh')::date <= p_den), 0) dang, bool_or(duoi) duoi,
           jsonb_agg(jsonb_build_object('id', id, 'code', code, 'so', so_hd, 'ngay', case when status = 'da_ky' then ngay end, 'sl', sl, 'dg', don_gia, 'st', status, 'kh', buyer_name) order by ngay, code)
             filter (where ky or (created_at at time zone 'Asia/Ho_Chi_Minh')::date <= p_den) phieu,
           string_agg(concat_ws(' ', code, so_hd), ' ') so_tim, string_agg(distinct concat_ws(' ', buyer_name, tax_code), ' ') mua_tim
      from l group by item_id),
  r as (
    select t.*, case when p_tu is not null and (t.ngay_vao is null or t.ngay_vao < p_tu) then t.sl_nhap else 0 end nhap_truoc,
           case when (p_tu is null and (t.ngay_vao is null or t.ngay_vao <= p_den)) or t.ngay_vao between p_tu and p_den then t.sl_nhap else 0 end nhap_ky,
           coalesce(x.truoc, 0) truoc, coalesce(x.xuat, 0) xuat, coalesce(x.dang, 0) dang, coalesce(x.tien, 0) tien, coalesce(x.thue, 0) thue, coalesce(x.duoi, false) duoi, x.phieu, x.so_tim, x.mua_tim
      from t left join x on x.item_id = t.id)
  select r.id, r.ma_hang, r.part, r.ten, r.dvt, r.vat, r.sl_nhap, r.dg_nhap, r.hd, concat_ws('|', r.hd, coalesce(r.ky_hieu, ''), coalesce(to_char(r.ngay_vao, 'YYYY'), '')), r.ky_hieu, r.ngay_vao, r.ncc,
         r.md, r.username, r.khach, r.sale_id, r.sale, r.acc_line_id, r.xe_id, r.xe,
         r.nhap_truoc - r.truoc, r.nhap_ky, r.xuat, r.nhap_truoc - r.truoc + r.nhap_ky - r.xuat, r.dang, r.nhap_truoc - r.truoc + r.nhap_ky - r.xuat - r.dang,
         r.tien, r.thue, r.duoi, coalesce(r.phieu, '[]')
    from r
   where p_loc is null or (
         (p_loc->>'q' is null or app.loc_khop(app.norm_text(concat_ws(' ', r.ten, r.ma_hang, r.ma_kb, r.md, r.username, r.kh_tim, r.sale, r.hd, r.ncc, r.xe, r.so_tim, r.mua_tim, to_char(r.ngay_vao, 'DD/MM/YYYY'))), app.loc_tu(p_loc->>'q')))
     and (p_loc->>'hang' is null or app.loc_khop(app.norm_text(concat_ws(' ', r.ten, r.ma_hang, r.ma_kb)), app.loc_tu(p_loc->>'hang')))
     and (p_loc->>'kh' is null or app.loc_khop(app.norm_text(concat_ws(' ', r.kh_tim, r.username, r.mua_tim)), app.loc_tu(p_loc->>'kh')))
     and (p_loc->>'md' is null or app.loc_khop(app.norm_text(r.md), app.loc_tu(p_loc->>'md')))
     and (p_loc->>'so' is null or app.loc_khop(app.norm_text(concat_ws(' ', r.hd, r.so_tim)), app.loc_tu(p_loc->>'so')))
     and (p_loc->>'xe' is null or app.loc_khop(app.norm_text(r.xe), app.loc_tu(p_loc->>'xe'))))
$$;
revoke all on function app.so_hd_dong(date, date, boolean, uuid[], text, jsonb) from public, anon, authenticated;

create or replace function public.so_hd(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_acc boolean := app.is_acc(); v_tree uuid[] := app.my_scope(); v_nay date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
        v_xem text := coalesce(p->>'xem', 'hang'); v_tu date := nullif(p->>'tu', '')::date; v_den date := coalesce(nullif(p->>'den', '')::date, v_nay);
        v_sale text := nullif(p->>'sale', ''); v_tt text := nullif(p->>'tt', ''); v_loc jsonb := app.loc_gon(p->'loc'); v_key text := nullif(p->>'hd_key', ''); v_xe uuid := nullif(p->>'xe_id', '')::uuid;
        v_off int := greatest(coalesce((p->>'offset')::int, 0), 0); v_lim int := least(greatest(coalesce((p->>'limit')::int, 20), 0), 20000); v_ids uuid[]; r jsonb;
begin
  if auth.uid() is null or cardinality(app.my_roles()) = 0 then raise exception 'Chưa đăng nhập'; end if;

  if v_xem = 'hang' then
    with d as materialized (select * from app.so_hd_dong(v_tu, v_den, v_acc, v_tree, v_sale, v_loc)),
    f as (select d.*, round(d.dau * d.dg_nhap) t_dau, round(d.nhap * d.dg_nhap) t_nhap, round(d.xuat * d.dg_nhap) t_xuat, round(d.dang * d.dg_nhap) t_dang, v_den - d.ngay_vao tuoi
            from d where (v_key is null or d.hd_key = v_key) and (v_xe is null or d.xe_id = v_xe) and (d.dau <> 0 or d.nhap <> 0 or d.xuat <> 0 or d.cuoi <> 0)),
    g as (select f.*, t_dau + t_nhap - t_xuat t_cuoi, t_dau + t_nhap - t_xuat - t_dang t_con from f
           where v_tt is null or (v_tt = 'ton' and f.con > 0.0001) or (v_tt = 'het' and f.con <= 0.0001) or (v_tt = 'dang' and f.dang > 0.0001)
              or (v_tt = 'qua30' and f.con > 0.0001 and v_den - f.ngay_vao > 30) or (v_tt = 'thieu_ngay' and f.ngay_vao is null) or (v_tt = 'duoi_gia' and f.duoi_gia) or (v_tt = 'am' and f.con < -0.0001)),
    o as (select g.*, row_number() over (order by g.ngay_vao desc nulls last, length(g.hd) desc, g.hd desc, g.ma_hang, g.part) rn from g)
    select jsonb_build_object('total', count(*), 'tong', jsonb_build_object('dau', coalesce(sum(t_dau), 0), 'nhap', coalesce(sum(t_nhap), 0), 'xuat', coalesce(sum(t_xuat), 0), 'cuoi', coalesce(sum(t_cuoi), 0),
             'dang', coalesce(sum(t_dang), 0), 'con', coalesce(sum(t_con), 0), 'n_nhap', count(*) filter (where nhap > 0), 'n_con', count(*) filter (where con > 0.0001),
             'thue_vao', coalesce(sum(round(t_nhap * coalesce(vat, 0))), 0), 'ban', coalesce(sum(tien_ban), 0), 'thue_ra', coalesce(sum(thue_ban), 0),
             'n_hd_ra', (select count(distinct e->>'id') from g, jsonb_array_elements(g.phieu) e where e->>'st' = 'da_ky' and (e->>'ngay')::date <= v_den and (v_tu is null or (e->>'ngay')::date >= v_tu))),
           'rows', coalesce(jsonb_agg(to_jsonb(o) - 'rn' order by rn) filter (where rn > v_off and rn <= v_off + v_lim), '[]')) into r from o;

  elsif v_xem = 'vao' then
    with d as materialized (select * from app.so_hd_dong(null, v_nay, v_acc, v_tree, v_sale, v_loc)),
    g as (select hd_key, max(hd) hd, max(ky_hieu) ky_hieu, max(ngay_vao) ngay, max(ncc) ncc, count(*) n, round(sum(sl_nhap * dg_nhap)) tien, sum(round(round(sl_nhap * dg_nhap) * coalesce(vat, 0))) thue,
                 count(*) filter (where con <= 0.0001) het, count(*) filter (where con > 0.0001) con, coalesce(round(sum(con * dg_nhap) filter (where con > 0.0001)), 0) t_con, round(sum(dang * dg_nhap)) t_dang,
                 string_agg(distinct xe, ', ') xe, count(distinct md) n_don
            from d where (v_tu is null or ngay_vao >= v_tu) and (ngay_vao <= v_den or ngay_vao is null and v_tu is null) group by hd_key),
    f as (select * from g where v_tt is null or (v_tt = 'ton' and g.con > 0) or (v_tt = 'het' and g.con = 0) or (v_tt = 'thieu_ngay' and g.ngay is null) or (v_tt = 'thieu_xe' and g.xe is null)),
    o as (select f.*, row_number() over (order by ngay desc nulls last, length(hd) desc, hd desc) rn from f)
    select jsonb_build_object('total', count(*), 'tong', jsonb_build_object('n', coalesce(sum(n), 0), 'tien', coalesce(sum(tien), 0), 'thue', coalesce(sum(thue), 0), 'con', coalesce(sum(con), 0), 't_con', coalesce(sum(t_con), 0), 't_dang', coalesce(sum(t_dang), 0)),
           'rows', coalesce(jsonb_agg(to_jsonb(o) - 'rn' order by rn) filter (where rn > v_off and rn <= v_off + v_lim), '[]')) into r from o;

  elsif v_xem = 'xe' then
    -- dòng nháp APT của xe + dòng HĐ nhập đã ghép; bộ lọc áp trên dòng nháp hoặc dòng HĐ
    with d as materialized (select * from app.so_hd_dong(null, v_nay, v_acc, v_tree, null, null)),
    l as (select a.*, k.name, k.truck_date, concat_ws(' ', c.code, c.sys_code, c.sys_username, c.company_name, c.contact_name) kh_tim,
                 (select jsonb_build_object('n', count(*), 'con', coalesce(sum(greatest(d.con, 0)), 0), 'tien', round(sum(d.sl_nhap * d.dg_nhap)), 't_con', round(sum(greatest(d.con, 0) * d.dg_nhap)), 'hd', string_agg(distinct d.hd, ' ')) from d where d.acc_line_id = a.id) x
            from public.acc_lines a join public.acc_trucks k on k.id = a.truck_id left join public.customers c on c.id = a.customer_id
           where a.apt_stt > 0 and not a.is_test and not k.is_test and (v_acc or a.sale_id = any(v_tree)) and (v_sale is null or coalesce(a.sale_id::text, '—') = v_sale)
             and (v_tu is null or k.truck_date >= v_tu) and (k.truck_date <= v_den or k.truck_date is null and v_tu is null)),
    m as (select * from l where v_loc is null or (
              (v_loc->>'q' is null or app.loc_khop(app.norm_text(concat_ws(' ', name, ten_apt, ten_ht, ma_dong, md, hh, kh_tim, sale_name, x->>'hd')), app.loc_tu(v_loc->>'q')))
          and (v_loc->>'hang' is null or app.loc_khop(app.norm_text(concat_ws(' ', ten_apt, ten_ht, ma_dong, hh)), app.loc_tu(v_loc->>'hang')))
          and (v_loc->>'kh' is null or app.loc_khop(app.norm_text(concat_ws(' ', kh_tim, ma_kh)), app.loc_tu(v_loc->>'kh')))
          and (v_loc->>'md' is null or app.loc_khop(app.norm_text(concat_ws(' ', ma_dong, md)), app.loc_tu(v_loc->>'md')))
          and (v_loc->>'so' is null or app.loc_khop(app.norm_text(x->>'hd'), app.loc_tu(v_loc->>'so')))
          and (v_loc->>'xe' is null or app.loc_khop(app.norm_text(name), app.loc_tu(v_loc->>'xe'))))),
    g as (select truck_id, max(name) xe, max(truck_date) ngay, count(*) n, count(*) filter (where (x->>'n')::int > 0) co_hd,
                 count(*) filter (where (x->>'n')::int = 0 and luong = 'C') thang, count(*) filter (where (x->>'n')::int = 0 and luong = 'B') hop_quy, count(*) filter (where (x->>'n')::int = 0 and luong not in ('B', 'C')) thieu,
                 count(*) filter (where (x->>'n')::int > 0 and (x->>'con')::numeric <= 0.0001) het, count(*) filter (where (x->>'con')::numeric > 0.0001) con,
                 coalesce(sum((x->>'tien')::numeric), 0) tien, coalesce(sum((x->>'t_con')::numeric), 0) t_con,
                 (select string_agg(distinct w, ', ') from unnest(string_to_array(string_agg(x->>'hd', ' '), ' ')) w) hds,
                 coalesce(jsonb_agg(jsonb_build_object('stt', apt_stt, 'ma', coalesce(ma_dong, md, ma_kb_apt), 'ten', coalesce(ten_apt, ten_ht), 'sl', sl_apt, 'dvt', dvt_apt, 'gia', gia_nhap, 'luong', luong, 'sale_id', sale_id) order by apt_stt) filter (where (x->>'n')::int = 0), '[]') chua_hd
            from m group by truck_id),
    f as (select * from g where v_tt is null or (v_tt = 'thieu' and g.thieu > 0) or (v_tt = 'ton' and g.con > 0) or (v_tt = 'xong' and g.thieu = 0 and g.hop_quy = 0 and g.con = 0)),
    o as (select f.*, row_number() over (order by ngay desc nulls last, xe) rn from f)
    select jsonb_build_object('total', count(*), 'tong', jsonb_build_object('n', coalesce(sum(n), 0), 'co_hd', coalesce(sum(co_hd), 0), 'thieu', coalesce(sum(thieu), 0), 'con', coalesce(sum(con), 0), 'tien', coalesce(sum(tien), 0), 't_con', coalesce(sum(t_con), 0)),
           'rows', coalesce(jsonb_agg(to_jsonb(o) - 'rn' order by rn) filter (where rn > v_off and rn <= v_off + v_lim), '[]')) into r from o;

  elsif v_xem = 'ra' then
    -- tt: null = đã ký trong kỳ · thieu_so = đã ký chưa có số HĐ · chua_ky = phiếu đang làm (không xét kỳ)
    if v_loc is not null then v_ids := app.out_inv_loc(v_loc - '{tu,den}'::text[], v_acc, v_tree, null); end if;
    with i as (
      select i.id, i.code, i.so_hd, i.status, i.buyer_name, i.tax_code, i.sale_id, i.ma_tra_cuu, app.hd_ngay_ky(i.ngay_hd, i.status_at) ngay from public.out_invoices i
       where (v_acc or i.sale_id = any(v_tree)) and (v_sale is null or coalesce(i.sale_id::text, '—') = v_sale) and (v_ids is null or i.id = any(v_ids))
         and case when v_tt = 'chua_ky' then i.status not in ('da_ky', 'huy')
                  else i.status = 'da_ky' and (v_tt is distinct from 'thieu_so' or i.so_hd is null) and (v_tu is null or app.hd_ngay_ky(i.ngay_hd, i.status_at) >= v_tu) and app.hd_ngay_ky(i.ngay_hd, i.status_at) <= v_den end),
    s as (select l.invoice_id, count(*) n, sum(round(l.sl * l.don_gia)) tien, sum(round(round(l.sl * l.don_gia) * coalesce(l.vat, t.vat, 0))) thue, round(sum(l.sl * t.dg_nhap)) von,
                 string_agg(distinct app.hd_of(t.so_hd_vao, t.ma_hang), ', ') hds, string_agg(distinct coalesce(k.name, x.xe), ', ') xe, string_agg(distinct t.md, ', ') mds,
                 jsonb_agg(jsonb_build_object('ma', t.ma_hang, 'ten', t.ten, 'dvt', t.dvt, 'sl', l.sl, 'dg', l.don_gia, 'vat', coalesce(l.vat, t.vat), 'tien', round(l.sl * l.don_gia), 'thue', round(round(l.sl * l.don_gia) * coalesce(l.vat, t.vat, 0)),
                   'hd', app.hd_of(t.so_hd_vao, t.ma_hang), 'ngay_vao', t.ngay_vao, 'dg_nhap', t.dg_nhap, 'xe', coalesce(k.name, x.xe), 'md', t.md) order by l.stt nulls last, t.ma_hang) dong
            from public.out_invoice_lines l join i on i.id = l.invoice_id join public.out_items t on t.id = l.item_id
            left join public.acc_lines a on a.id = t.acc_line_id left join public.acc_trucks k on k.id = a.truck_id left join public.out_hd_xe x on x.so_hd = ltrim(t.so_hd_vao, '0')
           group by l.invoice_id),
    o as (select i.*, coalesce(s.n, 0) n, coalesce(s.tien, 0) tien, coalesce(s.thue, 0) thue, coalesce(s.von, 0) von, s.hds, s.xe, s.mds, coalesce(s.dong, '[]') dong,
                 row_number() over (order by i.ngay desc, length(i.so_hd) desc nulls last, i.so_hd desc nulls last, i.code desc) rn from i left join s on s.invoice_id = i.id)
    select jsonb_build_object('total', count(*), 'tong', jsonb_build_object('n', coalesce(sum(n), 0), 'tien', coalesce(sum(tien), 0), 'thue', coalesce(sum(thue), 0), 'von', coalesce(sum(von), 0)),
           'rows', coalesce(jsonb_agg(to_jsonb(o) - 'rn' order by rn) filter (where rn > v_off and rn <= v_off + v_lim), '[]')) into r from o;
  else raise exception 'Cách xem không hợp lệ: %', v_xem; end if;
  return r;
end $$;

/* Đường đi của 1 mặt hàng: nhập, từng lần xuất đã ký theo ngày, rồi các phiếu chưa ký */
create or replace function public.so_hd_di(p_item uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_acc boolean := app.is_acc(); v_tree uuid[] := app.my_scope(); r jsonb;
begin
  if auth.uid() is null or cardinality(app.my_roles()) = 0 then raise exception 'Chưa đăng nhập'; end if;
  with t as (select t.*, app.hd_of(t.so_hd_vao, t.ma_hang) hd, k.name xe from public.out_items t left join public.acc_lines a on a.id = t.acc_line_id left join public.acc_trucks k on k.id = a.truck_id
              where t.id = p_item and (v_acc or t.sale_id = any(v_tree))),
  e as (
    select 0 thu, t.ngay_vao ngay, 'nhap' viec, null::uuid inv, concat_ws(' · ', 'HĐ nhập ' || coalesce(t.hd, '?'), t.xe) ct, t.ncc ai, t.sl_nhap sl, t.dg_nhap dg, '' code, null::text ma_tra_cuu from t
    union all
    select case when i.status = 'da_ky' then 1 else 2 end, case when i.status = 'da_ky' then app.hd_ngay_ky(i.ngay_hd, i.status_at) else (i.status_at at time zone 'Asia/Ho_Chi_Minh')::date end,
           i.status, i.id, case when i.so_hd is not null then 'HĐ xuất ' || i.so_hd || ' · ' || i.code else 'Phiếu ' || i.code end, i.buyer_name, -l.sl, l.don_gia, i.code, i.ma_tra_cuu
      from t join public.out_invoice_lines l on l.item_id = t.id join public.out_invoices i on i.id = l.invoice_id where i.status <> 'huy'),
  o as (select e.*, sum(sl) over (order by thu, ngay, code, inv rows unbounded preceding) ton, row_number() over (order by thu, ngay, code, inv) rn from e)
  select coalesce(jsonb_agg(to_jsonb(o) - 'thu' - 'code' order by rn), '[]') into r from o;
  return r;
end $$;

create or replace function public.so_hd_canh_bao(p_sale text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_acc boolean := app.is_acc(); v_tree uuid[] := app.my_scope(); v_nay date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; r jsonb;
begin
  if auth.uid() is null or cardinality(app.my_roles()) = 0 then raise exception 'Chưa đăng nhập'; end if;
  select jsonb_build_object('qua30', count(*) filter (where con > 0.0001 and v_nay - ngay_vao > 30), 't_qua30', coalesce(round(sum(con * dg_nhap) filter (where con > 0.0001 and v_nay - ngay_vao > 30)), 0),
      'thieu_ngay', count(*) filter (where ngay_vao is null), 't_thieu_ngay', coalesce(round(sum(sl_nhap * dg_nhap) filter (where ngay_vao is null)), 0),
      'duoi_gia', count(*) filter (where duoi_gia), 'am', count(*) filter (where con < -0.0001)) into r
    from app.so_hd_dong(null, v_nay, v_acc, v_tree, nullif(p_sale, ''), null);
  return r || jsonb_build_object('thieu_so', (select count(*) from public.out_invoices i where i.status = 'da_ky' and i.so_hd is null and (v_acc or i.sale_id = any(v_tree))
      and (nullif(p_sale, '') is null or coalesce(i.sale_id::text, '—') = p_sale)));
end $$;

revoke all on function public.so_hd(jsonb) from public, anon;
revoke all on function public.so_hd_di(uuid) from public, anon;
revoke all on function public.so_hd_canh_bao(text) from public, anon;
grant execute on function public.so_hd(jsonb) to authenticated;
grant execute on function public.so_hd_di(uuid) to authenticated;
grant execute on function public.so_hd_canh_bao(text) to authenticated;

reset search_path;
