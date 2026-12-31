-- Kiểm thử bản 91: MISA đã phát hành mà phiếu đã lên phiên bản mới — không còn kẹt "chờ export"
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.loi(p_sql text, p_chua text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi: %', p_sql;
exception when others then if position(p_chua in sqlerrm) = 0 then raise exception 'FAIL: lỗi khác mong đợi: %', sqlerrm; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.out_items(id, ma_hang, ten, dvt, vat, sl_nhap, dg_nhap, md, sale_id)
 values ('00000000-0000-0000-0091-0000000000a1', 'HH91-1', 'Thảm 91', 'Bộ', 0.08, 1000, 76602, 'MD9101', (select id from public.profiles where email = 'a@nt.vn'));
-- b1: chỉ gửi lại, không đổi · b2: đổi địa chỉ · b3: đổi số lượng (lệch tiền) · b4: đổi MST
insert into public.out_invoices(id, code, sale_id, buyer_name, tax_code, address, status, version)
 select ('00000000-0000-0000-0091-0000000000b' || k)::uuid, 'XHD9100' || k, (select id from public.profiles where email = 'a@nt.vn'), 'KHÁCH 91', '0101234567', 'Hà Nội', 'cho_nhap', 1 from generate_series(1, 4) k;
insert into public.out_invoice_lines(invoice_id, item_id, stt, sl, don_gia, vat)
 select ('00000000-0000-0000-0091-0000000000b' || k)::uuid, '00000000-0000-0000-0091-0000000000a1', 1, 10, 78900, 0.08 from generate_series(1, 4) k;
insert into public.out_misa(id, invoice_id, invoice_version, lan, ref_id, trang_thai, payload, tien_hang, tien_thue, tong_tt)
 select ('00000000-0000-0000-0091-0000000000c' || k)::uuid, i.id, 1, 1, gen_random_uuid(), 'da_tao', app.out_misa_payload(i.id, null), 789000, 63120, 852120
   from generate_series(1, 4) k join public.out_invoices i on i.id = ('00000000-0000-0000-0091-0000000000b' || k)::uuid;
update public.out_invoices set status = 'tra_sua' where code like 'XHD9100_';

select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_invoice_status(array(select id from public.out_invoices where code like 'XHD9100_'), 'cho_nhap', 'đã ký');
reset role;
select pg_temp.check((select bool_and(version = 2 and sua_sau_nhap) from public.out_invoices where code like 'XHD9100_'), 'gửi lại → v2');
update public.out_invoices set address = 'Hải Phòng' where code = 'XHD91002';
update public.out_invoice_lines set sl = 11 where invoice_id = '00000000-0000-0000-0091-0000000000b3';
update public.out_invoices set tax_code = '0109999999' where code = 'XHD91004';

set role authenticated;
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c2')$q$, 'chưa phát hành');
select public.out_misa_sync_result((select jsonb_agg(jsonb_build_object('hd_id', '00000000-0000-0000-0091-0000000000c' || k, 'found', true, 'inv_no', '0000910' || k,
  'ma_tra_cuu', case when k = 2 then '' else 'MA91_' || k || 'XYZ' end, 'misa_tong_tt', 852120)) from generate_series(1, 4) k));
select pg_temp.check((select status = 'da_ky' and so_hd = '00009101' and ma_tra_cuu = 'MA91_1XYZ' and not sua_sau_nhap from public.out_invoices where code = 'XHD91001'), 'không đổi nội dung → tự nhận Đã ký');
select pg_temp.check((select bool_and(status = 'cho_nhap') from public.out_invoices where code in ('XHD91002', 'XHD91003', 'XHD91004')), 'có đổi nội dung → chờ kế toán soát');

select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c2', 'x')$q$, 'mã tra cứu');
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c2', null, 'MA91_2XYZ')$q$, 'ghi lý do');
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c2', 'x', 'MA91_1XYZ')$q$, 'đã gắn cho phiếu XHD91001');
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c3', 'x')$q$, 'Tổng tiền');
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c4', 'x')$q$, 'MST');
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c1', 'x')$q$, 'đã ký');
select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c2', 'Đã sửa địa chỉ trên MISA', 'ma91_2xyz');
select pg_temp.check((select status = 'da_ky' and so_hd = '00009102' and ma_tra_cuu = 'MA91_2XYZ' and ngay_hd is not null and not sua_sau_nhap from public.out_invoices where code = 'XHD91002'), 'kế toán nhận HĐ');
reset role;
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.loi($q$select public.out_misa_nhan_ky('00000000-0000-0000-0091-0000000000c3', 'x')$q$, 'Chỉ Kế toán');
reset role;
select 'V91 TESTS PASSED' as result;
