-- Kiểm thử bản 82: tờ khai của phiếu chỉ có trang hàng; 1 hóa đơn gồm nhiều đơn nằm trên 4 xe
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.up(k int) returns jsonb language sql as $$
  select public.tk_luu(jsonb_build_object('truck_id', '00000000-0000-0000-0082-00000000000' || k, 'drive_id', 'd' || k, 'file_name', k || '.xls', 'tk', jsonb_build_object('so_tk', '10820000000' || k, 'so_tk_dau', '10820000000' || k, 'thu_tu', 1, 'tong_to', 1,
    'ngay_dk', ('2026-12-0' || k || 'T09:00:00+07:00'), 'dau', '["tổng trị giá cả lô"]'::jsonb, 'khung', '{"t":[],"l":[]}'::jsonb, 'hang', jsonb_build_array(
      jsonb_build_object('stt', 1, 'hs', '1', 'ten', 'Hàng khách khác', 'sl', 9, 'dvt', 'PCE', 'gia', 1, 'trang', '{"t":["khách khác"],"l":[]}'::jsonb),
      jsonb_build_object('stt', 2, 'hs', '2', 'ten', 'Ấm siêu tốc', 'sl', 100, 'dvt', 'PCE', 'gia', 1, 'trang', jsonb_build_object('t', jsonb_build_array('xe ' || k), 'l', '[]'::jsonb)))))) $$;
grant execute on all functions in schema pg_temp to authenticated;
-- 4 xe, mỗi xe 1 đơn khác nhau, CÙNG tên hàng + CÙNG số lượng (dễ lẫn xe nhất); tất cả xuất chung 1 hóa đơn
insert into public.acc_trucks(id, name, truck_date) select ('00000000-0000-0000-0082-00000000000' || k)::uuid, 'xe820' || k, date '2026-12-01' + k from generate_series(1, 4) k;
insert into public.acc_lines(id, truck_id, line_key, luong, status, sale_id, md, apt_stt, sl_apt, gia_nhap, ten_apt)
  select ('00000000-0000-0000-0082-0000000000c' || k)::uuid, ('00000000-0000-0000-0082-00000000000' || k)::uuid, 'L82' || k, 'A', 'ok', p.id, 'MD820' || k, 1, 100, 10, 'Ấm siêu tốc' from public.profiles p, generate_series(1, 4) k where p.email = 'a@nt.vn';
insert into public.out_items(id, ma_hang, part, ten, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, acc_line_id)
  select ('00000000-0000-0000-0082-0000000000a' || k)::uuid, 'MD820' || k || '-1', 1, 'Ấm siêu tốc', 0.08, 100, 100, 'MD820' || k, l.sale_id, 103, '82' || k, l.id from generate_series(1, 4) k join public.acc_lines l on l.id = ('00000000-0000-0000-0082-0000000000c' || k)::uuid;
insert into public.out_invoices(id, code, sale_id, buyer_name, status, so_hd) select '00000000-0000-0000-0082-0000000000b1', 'XHD82001', id, 'Cty 82', 'da_ky', '821' from public.profiles where email = 'a@nt.vn';
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia) select '00000000-0000-0000-0082-0000000000b1', ('00000000-0000-0000-0082-0000000000a' || k)::uuid, 100, 103 from generate_series(1, 4) k;

-- mới có tờ khai 3/4 xe → lấy được phần đã có, báo 1 dòng chờ xe
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.up(3); select pg_temp.up(1); select pg_temp.up(2);
reset role; select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.check((select j->>'n' = '4' and j->>'co' = '3' and j->>'cho_xe' = '1' and jsonb_array_length(j->'phan') = 3 from (select public.tk_phieu('00000000-0000-0000-0082-0000000000b1') j) z), '3/4 xe có tờ khai: báo thiếu 1 dòng');
reset role; select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.up(4);
reset role; select pg_temp.as_user('a@nt.vn'); set role authenticated;
create temp table p82 as select public.tk_phieu('00000000-0000-0000-0082-0000000000b1') j;
select pg_temp.check((select j->>'co' = '4' and jsonb_array_length(j->'phan') = 4 from p82), 'đủ 4 xe trong 1 file');
select pg_temp.check((select string_agg(x->'trang'->0->'t'->>0, ',' order by o) = 'xe 1,xe 2,xe 3,xe 4' and bool_and(jsonb_array_length(x->'trang') = 1) from p82, jsonb_array_elements(j->'phan') with ordinality e(x, o)), 'mỗi xe đúng 1 trang của xe đó, theo ngày tờ khai, không lẫn xe');
select pg_temp.check((select bool_and(x->'dau' = '[]'::jsonb) and position('cả lô' in j::text) = 0 and position('khách khác' in j::text) = 0 from p82, jsonb_array_elements(j->'phan') x group by j::text), 'không trả trang chung và hàng khách khác');
reset role; select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((select public.tk_ban_day_du((f->>'id')::uuid)::text like '%cả lô%' from jsonb_array_elements(public.tk_xe('00000000-0000-0000-0082-000000000001')->'files') f), 'bản đầy đủ trong kho vẫn có trang chung');
reset role;
select 'V82 TESTS PASSED' as result;
