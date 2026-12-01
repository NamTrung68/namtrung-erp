-- Kiểm thử bản 65: Admin / BGĐ sửa sale gắn sai theo mã đơn — quyền, xem trước, đổi ở dòng đối soát + sổ HĐ + phiếu đã xuất nháp, nạp lại file giữ sửa
-- Tái hiện XHD00287: khách của Sale B, file xe ghi đơn MD6501 cho Sale A → phiếu lấy sale dòng đầu = Sale A
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', (select id::text from public.profiles where 'admin' = any(roles) order by created_at limit 1), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from public.profiles where email = p_email $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.customers(id, code, company_name, contact_name, customer_type, source, phone, owner_id, sys_username)
  select '00000000-0000-0000-0065-0000000000c1', 'KHV65', 'HKD V65', 'Anh V65', 'nha_buon', 'tu_tim_zalo', '+84 912 650 065', id, 'khv65' from public.profiles where email = 'b@nt.vn';
insert into public.acc_trucks(id, name) values ('00000000-0000-0000-0065-000000000001', 'Xe V65');
insert into public.acc_lines(id, truck_id, line_key, ma_dong, md, sale_id, sale_name, ma_kh, apt_stt, hh, ten_apt, sl_apt, gia_nhap, gia_ap_dung, gia_khach, bien_nt, tt_apt, tt_khach, vat, luong, status, phan_hoi) values
  ('00000000-0000-0000-0065-0000000000a1', '00000000-0000-0000-0065-000000000001', 'A1', 'MD6501-1', 'MD6501', pg_temp.uid('a@nt.vn'), 'saleA', 'khv65', 1, 'HH1', 'Bộ sạc V65', 14, 1000, 1000, 1030, 0.03, 14000, 14420, 0.08, 'A', 'ok', 'CHỐT'),
  ('00000000-0000-0000-0065-0000000000a2', '00000000-0000-0000-0065-000000000001', 'A2', 'MD6502-1', 'MD6502', pg_temp.uid('b@nt.vn'), 'Sale B', 'khv65', 2, 'HH2', 'Tấm lọc V65', 1, 2000, 2000, 2060, 0.03, 2000, 2060, 0.08, 'A', 'ok', 'CHỐT');
insert into public.out_items(id, ma_hang, ten, sl_nhap, dg_nhap, md, username, sale_id, customer_id, acc_line_id, match_src) values
  ('00000000-0000-0000-0065-0000000000b1', 'MD6501-1-14', 'Bộ sạc V65', 14, 1000, 'MD6501', 'khv65', pg_temp.uid('a@nt.vn'), '00000000-0000-0000-0065-0000000000c1', '00000000-0000-0000-0065-0000000000a1', 'ten'),
  ('00000000-0000-0000-0065-0000000000b2', 'MD6502-1-1', 'Tấm lọc V65', 1, 2000, 'MD6502', 'khv65', pg_temp.uid('b@nt.vn'), '00000000-0000-0000-0065-0000000000c1', '00000000-0000-0000-0065-0000000000a2', 'ten'),
  ('00000000-0000-0000-0065-0000000000b3', 'MD6501-9-1', 'Hàng ghép tay V65', 1, 500, 'MD6501', 'khv65', pg_temp.uid('a@nt.vn'), '00000000-0000-0000-0065-0000000000c1', null, 'tay');
insert into public.out_invoices(id, code, sale_id, customer_id, buyer_name, status) values
  ('00000000-0000-0000-0065-0000000000d1', 'XHD65001', pg_temp.uid('a@nt.vn'), '00000000-0000-0000-0065-0000000000c1', 'HKD V65', 'da_nhap');
insert into public.out_invoice_lines(invoice_id, item_id, stt, sl, don_gia, vat) values
  ('00000000-0000-0000-0065-0000000000d1', '00000000-0000-0000-0065-0000000000b1', 1, 14, 1030, 0.08),
  ('00000000-0000-0000-0065-0000000000d1', '00000000-0000-0000-0065-0000000000b2', 2, 1, 2060, 0.08);

-- 1) quyền + kiểm đầu vào
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.err($$select public.sale_fix_preview('{MD6501}')$$, 'Chỉ Admin');
select pg_temp.err($$select public.sale_fix('{MD6501}', pg_temp.uid('b@nt.vn'), 'khách của B')$$, 'Chỉ Admin');
reset role; select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.sale_fix('{MD6501}', pg_temp.uid('a@nt.vn'), 'x')$$, 'Chỉ Admin');
reset role; select pg_temp.as_admin(); set role authenticated;
select pg_temp.err($$select public.sale_fix('{}', pg_temp.uid('b@nt.vn'), 'x')$$, 'Nhập mã đơn');
select pg_temp.err($$select public.sale_fix('{abc}', pg_temp.uid('b@nt.vn'), 'x')$$, 'Nhập mã đơn');
select pg_temp.err($$select public.sale_fix('{MD6501}', null, 'x')$$, 'Chọn sale');
select pg_temp.err($$select public.sale_fix('{MD6501}', pg_temp.uid('b@nt.vn'), '  ')$$, 'lý do');

-- 2) xem trước: thấy sale lệch giữa đơn và khách, thấy phiếu
select pg_temp.check((select (p->'mds') = '["MD6501"]' from public.sale_fix_preview('{md6501, MD6501, 6501}') p), 'chuẩn hóa + bỏ trùng mã đơn');
select pg_temp.check((select jsonb_array_length(p->'don'->0->'doi_soat') = 1 and jsonb_array_length(p->'don'->0->'so_hd') = 2
                        and (p->'don'->0->'khach'->0->>'owner_id')::uuid = pg_temp.uid('b@nt.vn')
                        and (p->'don'->0->'doi_soat'->0->>'sale_id')::uuid = pg_temp.uid('a@nt.vn')
                        and p->'phieu'->0->>'code' = 'XHD65001' from public.sale_fix_preview('{MD6501}') p), 'xem trước đủ dòng đối soát / sổ HĐ / khách / phiếu');

-- 3) đổi sale MD6501 → Sale B: phiếu đã xuất nháp vẫn đổi được (không bị chặn như Bản 60)
select pg_temp.check((select (r->>'doi_soat')::int = 1 and (r->>'so_hd')::int = 2 and (r->>'phieu')::int = 1 and r->'phieu_codes' = '["XHD65001"]'
                      from public.sale_fix('{MD6501}', pg_temp.uid('b@nt.vn'), 'Khách nguyenvu93 của Huệ') r), 'kết quả đếm đúng');
reset role;
select pg_temp.check((select sale_id = pg_temp.uid('b@nt.vn') and sale_acc = 'Sale B' and manual ? 'sale_id'
                        and (manual->'sale_id'->>'goc')::uuid = pg_temp.uid('a@nt.vn') from public.acc_lines where id = '00000000-0000-0000-0065-0000000000a1'), 'dòng đối soát đổi sale + ghi sửa tay (giữ gốc)');
select pg_temp.check((select count(*) = 2 from public.out_items where md = 'MD6501' and sale_id = pg_temp.uid('b@nt.vn')), 'sổ HĐ đổi sale, kể cả dòng ghép tay');
select pg_temp.check((select sale_id = pg_temp.uid('b@nt.vn') and status = 'da_nhap' from public.out_invoices where id = '00000000-0000-0000-0065-0000000000d1'), 'phiếu đổi sale, giữ trạng thái');
select pg_temp.check((select count(*) = 2 from public.out_events where action = 'doi_sale' and item_id in (select id from public.out_items where md = 'MD6501')
                        and (data->>'cu')::uuid = pg_temp.uid('a@nt.vn')), 'nhật ký sổ HĐ ghi đúng sale cũ');
select pg_temp.check(exists(select 1 from public.out_events where action = 'doi_sale' and invoice_id = '00000000-0000-0000-0065-0000000000d1' and note = 'Khách nguyenvu93 của Huệ'), 'nhật ký phiếu');
select pg_temp.check(exists(select 1 from public.acc_events where line_id = '00000000-0000-0000-0065-0000000000a1' and action = 'admin_edit' and data ? 'sale_fix'), 'nhật ký dòng đối soát');
select pg_temp.check((select sale_id = pg_temp.uid('b@nt.vn') and manual = '{}' from public.acc_lines where id = '00000000-0000-0000-0065-0000000000a2'), 'đơn khác không bị đụng');

-- 4) gọi lại cùng sale → không đổi gì
select pg_temp.as_admin(); set role authenticated;
select pg_temp.check((select (r->>'doi_soat')::int + (r->>'so_hd')::int + (r->>'phieu')::int = 0 from public.sale_fix('{MD6501}', pg_temp.uid('b@nt.vn'), 'lại') r), 'gọi lại không đổi gì');
reset role;

-- 5) nạp lại file xe (file vẫn ghi sale A) → giữ sale đã sửa
do $$ declare o public.acc_lines; begin
  select * into o from public.acc_lines where id = '00000000-0000-0000-0065-0000000000a1';
  update public.acc_lines set sale_id = pg_temp.uid('a@nt.vn'), sale_acc = 'Sale A', manual = '{}' where id = o.id;
  perform app.acc_apply_manual(o, o.id);
end $$;
select pg_temp.check((select sale_id = pg_temp.uid('b@nt.vn') and manual ? 'sale_id' from public.acc_lines where id = '00000000-0000-0000-0065-0000000000a1'), 'nạp lại file giữ sale đã sửa');
select 'v65 OK';
