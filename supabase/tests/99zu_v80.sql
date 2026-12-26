-- Kiểm thử bản 80: kho tờ khai, ghép dòng, tờ khai cắt theo phiếu, phân quyền
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.loi(p_sql text, p_like text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlerrm like p_like then return; end if; raise exception 'FAIL: lỗi khác mong đợi: %', sqlerrm; end; raise exception 'FAIL: phải bị chặn: %', p_sql; end $$;
create or replace function pg_temp.h(stt int, ten text, sl numeric, gia numeric, hs text default '64029990') returns jsonb language sql as $$
  select jsonb_build_object('stt', stt, 'hs', hs, 'ten', ten, 'sl', sl, 'dvt', 'PCE', 'gia', gia, 'trang', jsonb_build_object('t', jsonb_build_array('trang ' || stt), 'l', '[]'::jsonb)) $$;
create or replace function pg_temp.tk(xe int, so text, thu int, tong int, variadic hang jsonb[]) returns jsonb language sql as $$
  select jsonb_build_object('truck_id', '00000000-0000-0000-0080-00000000000' || xe, 'drive_id', 'drv' || so, 'url', 'https://drive/x', 'file_name', 'APT_' || so || '.xls', 'size_kb', 1000,
    'tk', jsonb_build_object('so_tk', so, 'so_tk_dau', '108900000010', 'thu_tu', thu, 'tong_to', tong, 'ngay_dk', '2026-12-15T09:00:00+07:00', 'dau', '["dau1","dau2"]'::jsonb, 'khung', '{"t":[],"l":[]}'::jsonb, 'hang', to_jsonb(hang))) $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.acc_trucks(id, name, truck_date) values ('00000000-0000-0000-0080-000000000001', 'xe8001', '2026-12-15'), ('00000000-0000-0000-0080-000000000002', 'xe8002', '2026-12-16');
insert into public.acc_lines(id, truck_id, line_key, luong, status, sale_id, md, ma_dong, apt_stt, sl_apt, gia_nhap, ten_apt, hs)
  select ('00000000-0000-0000-0080-0000000000c' || k)::uuid, '00000000-0000-0000-0080-000000000001', 'L80' || k, 'A', 'ok', p.id, 'MD8001', 'MD8001-' || k, k, sl, gia, ten, hs
    from public.profiles p, (values
      (1, 100, 10, 'Tên nháp khác hẳn', '64029990'),                               -- tên HĐ chính thức mới trùng tờ khai
      (2, 200, 20, 'Đèn bàn LED, mới 100%', '94052990'),                          -- trùng tên nháp (khác dấu câu / hoa thường)
      (3, 50, 30, 'Cốc sứ', '69111000'), (4, 50, 90, 'Cốc sứ', '69111000'),       -- trùng tên + SL: cặp theo giá
      (5, 70, 5, 'Bộ dụng cụ sửa chữa cầm tay 7 chi tiết bằng thép, NSX: ABC', '82060000'),  -- gần đúng
      (6, 33, 5, 'Hàng không có trên tờ khai', '39269099')) v(k, sl, gia, ten, hs) where p.email = 'a@nt.vn';
insert into public.out_items(id, ma_hang, part, ten, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, acc_line_id)
  select ('00000000-0000-0000-0080-0000000000a' || k)::uuid, 'MD8001-' || k || '-80-' || k, 1, case k when 1 then 'Giày trẻ em, đế cao su. Mới 100%' else l.ten_apt end, 0.08, l.sl_apt, 100, 'MD8001', l.sale_id, 103, '80', l.id
    from generate_series(1, 6) k join public.acc_lines l on l.id = ('00000000-0000-0000-0080-0000000000c' || k)::uuid;
insert into public.out_invoices(id, code, sale_id, buyer_name, status, so_hd)
  select ('00000000-0000-0000-0080-0000000000b' || k)::uuid, 'XHD8000' || k, id, 'Cty 80', case k when 3 then 'cho_nhap' else 'da_ky' end, '80' || k from public.profiles, generate_series(1, 3) k where email = 'a@nt.vn';
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia) select ('00000000-0000-0000-0080-0000000000b' || i)::uuid, ('00000000-0000-0000-0080-0000000000a' || k)::uuid, 1, 103 from (values (1, 1), (1, 3), (2, 2), (2, 6), (3, 4)) v(i, k);

-- sale không up được, không vào kho, không đọc thẳng bảng
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.loi($q$select public.tk_luu(pg_temp.tk(1, '108900000010', 1, 2, pg_temp.h(1, 'x', 1, 1)))$q$, 'Chỉ Kế toán%');
select pg_temp.loi('select public.tk_kho()', 'Chỉ Kế toán%');
select pg_temp.loi($q$select public.tk_xe('00000000-0000-0000-0080-000000000001')$q$, 'Chỉ Kế toán%');
select pg_temp.loi('select count(*) from public.tk_hang', '%permission denied%');
select pg_temp.check((select public.tk_phieu_tt(array['00000000-0000-0000-0080-0000000000b1']::uuid[])->'00000000-0000-0000-0080-0000000000b1'->>'cho_xe') = '2', 'chưa có tờ khai → chờ xe');
select pg_temp.loi($q$select public.tk_phieu('00000000-0000-0000-0080-0000000000b1')$q$, '%chưa có tờ khai%');
reset role;

-- kế toán up 2 tờ
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((select public.tk_do_xe('[{"ten":"cốc SỨ","sl":50},{"ten":"Đèn bàn led - mới 100%","sl":200}]')->0->>'ten') = 'xe8001', 'đoán đúng xe theo nội dung');
select pg_temp.check((select (public.tk_luu(pg_temp.tk(1, '108900000010', 1, 2, pg_temp.h(1, 'Hàng của khách khác', 999, 1), pg_temp.h(2, 'GIÀY TRẺ EM, đế cao su; mới 100%', 100, 9), pg_temp.h(3, 'Cốc sứ', 50, 88), pg_temp.h(4, 'Cốc sứ', 50, 29)))->>'ghep')::int) = 3, 'tờ 1 ghép 3 dòng');
select pg_temp.check((select (public.tk_luu(pg_temp.tk(1, '108900000021', 2, 2, pg_temp.h(1, 'đèn bàn led mới 100%', 200, 19), pg_temp.h(2, 'Bộ dụng cụ sửa chữa cầm tay 7 chi tiết bằng thép, KT 20cm, NSX: ABC', 70, 5, '82060000')))->>'ghep')::int) = 2, 'tờ 2 ghép 2 dòng');
reset role;
select pg_temp.check((select h.stt from public.tk_ghep g join public.tk_hang h on h.id = g.hang_id where g.line_id = '00000000-0000-0000-0080-0000000000c3') = 4, 'trùng tên + SL: giá thấp đi với giá thấp');
select pg_temp.check((select string_agg(cach, ',' order by line_id) from public.tk_ghep where line_id::text like '00000000-0000-0000-0080%') = 'hd,hd,hd,hd,gan', 'cách ghép');
set role authenticated;
select pg_temp.check((select x->>'tong_to' = '2' and x->>'n_tk' = '2' and x->>'dong' = '6' and x->>'dong_co' = '5' and x->>'phieu' = '2' and x->>'phieu_du' = '1' from jsonb_array_elements(public.tk_kho()) x where x->>'ten' = 'xe8001'), 'số liệu kho');
select pg_temp.check((select jsonb_array_length(j->'dong') = 2 and jsonb_array_length(j->'files') = 2 and not (j->'files'->0 ? 'drive_id') from (select public.tk_xe('00000000-0000-0000-0080-000000000001') j) z), 'chi tiết xe: 1 dòng thiếu + 1 gần đúng, không lộ mã Drive');
-- ghép tay: chặn dòng của xe khác, ghép / bỏ
select pg_temp.loi($q$select public.tk_ghep_tay('00000000-0000-0000-0080-0000000000c6', gen_random_uuid())$q$, '%không thuộc xe%');
reset role;
create temp table z80 as select id from public.tk_hang where ten = 'Hàng của khách khác'; grant select on z80 to authenticated;
set role authenticated;
select public.tk_ghep_tay('00000000-0000-0000-0080-0000000000c6', (select id from z80));
select pg_temp.check((select x->>'phieu_du' = '2' from jsonb_array_elements(public.tk_kho()) x where x->>'ten' = 'xe8001'), 'ghép tay → phiếu 2 đủ');
select public.tk_ghep_tay('00000000-0000-0000-0080-0000000000c6');
-- up lại cùng tờ khai: giữ ghép, không tăng số tờ
select pg_temp.check((select (r->>'thay')::boolean and (r->>'ghep')::int = 0 from (select public.tk_luu(pg_temp.tk(1, '108900000021', 2, 2, pg_temp.h(1, 'đèn bàn led mới 100%', 200, 19), pg_temp.h(2, 'Bộ dụng cụ sửa chữa cầm tay 7 chi tiết bằng thép, KT 20cm, NSX: ABC', 70, 5, '82060000'))) r) z), 'up lại không ghép trùng');
select pg_temp.check((select x->>'n_tk' = '2' and x->>'dong_co' = '5' from jsonb_array_elements(public.tk_kho()) x where x->>'ten' = 'xe8001'), 'up lại không tăng số tờ');
select pg_temp.check(public.tk_bao_sale('00000000-0000-0000-0080-000000000001') = 1, 'báo 1 sale');
select public.tk_luu('{"truck_id":"00000000-0000-0000-0080-000000000001","loai":"khac","drive_id":"co","file_name":"CO_80.pdf"}');
reset role;

-- sale chủ phiếu: chỉ nhận trang của mình
select pg_temp.as_user('a@nt.vn'); set role authenticated;
create temp table p80 as select public.tk_phieu('00000000-0000-0000-0080-0000000000b1') j;
select pg_temp.check((select jsonb_array_length(j->'phan') = 1 and j->'phan'->0->>'so_tk' = '108900000010' and j->>'n' = '2' and j->>'co' = '2' from p80), 'phiếu 1 đủ, 1 tờ khai');
select pg_temp.check((select (j->'phan'->0->'trang'->0->'t'->>0) = 'trang 2' and (j->'phan'->0->'trang'->1->'t'->>0) = 'trang 4' and jsonb_array_length(j->'phan'->0->'trang') = 2 from p80), 'chỉ trang hàng của phiếu, theo STT');
select pg_temp.check((select x->>'co' = '1' and x->>'n' = '2' and x->>'cho_xe' = '0' from (select public.tk_phieu_tt(array['00000000-0000-0000-0080-0000000000b2']::uuid[])->'00000000-0000-0000-0080-0000000000b2' x) z), 'phiếu 2 thiếu 1 dòng');
select pg_temp.loi($q$select public.tk_phieu('00000000-0000-0000-0080-0000000000b3')$q$, '%đã ký%');
select pg_temp.loi($q$select public.tk_file_ticket(gen_random_uuid())$q$, 'Chỉ Kế toán%');
select pg_temp.loi($q$select public.tk_ban_day_du(gen_random_uuid())$q$, 'Chỉ Kế toán%');
reset role;
-- sale khác không xem được
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.loi($q$select public.tk_phieu('00000000-0000-0000-0080-0000000000b1')$q$, 'Không có quyền%');
select pg_temp.check(public.tk_phieu_tt(array['00000000-0000-0000-0080-0000000000b1']::uuid[]) = '{}'::jsonb, 'sale khác không thấy trạng thái');
reset role;

-- tờ khai up trước, HĐ APT nạp sau → tự ghép theo tên HĐ
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.tk_luu(pg_temp.tk(2, '108900000034', 1, 1, pg_temp.h(1, 'Ghế nhựa trẻ em', 12, 7)));
reset role;
insert into public.acc_lines(id, truck_id, line_key, luong, status, md, apt_stt, sl_apt, ten_apt) values
  ('00000000-0000-0000-0080-0000000000d1', '00000000-0000-0000-0080-000000000002', 'L80d1', 'A', 'ok', 'MD8002', 1, 12, 'abc'), ('00000000-0000-0000-0080-0000000000d2', '00000000-0000-0000-0080-000000000002', 'L80d2', 'A', 'ok', 'MD8002', 2, 5, 'Xyz');
select pg_temp.check(not exists(select 1 from public.tk_ghep where line_id = '00000000-0000-0000-0080-0000000000d1'), 'tên nháp khác → chưa ghép');
insert into public.out_items(ma_hang, part, ten, vat, sl_nhap, dg_nhap, md, so_hd_vao, acc_line_id) values ('MD8002-1-81-1', 1, 'Ghế nhựa trẻ em', 0.08, 12, 7, 'MD8002', '81', '00000000-0000-0000-0080-0000000000d1');
select pg_temp.check((select cach from public.tk_ghep where line_id = '00000000-0000-0000-0080-0000000000d1') = 'hd', 'nạp HĐ APT sau → tự ghép');
-- gỡ file → mất ghép; sao lưu bỏ qua nội dung in
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.tk_xoa((select (f->>'id')::uuid from jsonb_array_elements(public.tk_xe('00000000-0000-0000-0080-000000000002')->'files') f));
reset role;
select pg_temp.check(not exists(select 1 from public.tk_ghep where line_id = '00000000-0000-0000-0080-0000000000d1'), 'gỡ tờ khai → bỏ ghép');
select pg_temp.check(position('tk_trang' in pg_get_functiondef('public.backup_tables(text)'::regprocedure)) > 0, 'sao lưu bỏ qua tk_trang');
select 'V80 TESTS PASSED' as result;
