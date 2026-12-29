-- Kiểm thử bản 90: kế toán sửa đơn giá nhập
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.loi(p_sql text, p_chua text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi: %', p_sql;
exception when others then if position(p_chua in sqlerrm) = 0 then raise exception 'FAIL: lỗi khác mong đợi: %', sqlerrm; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.out_items(id, ma_hang, part, ten, sl_nhap, dg_nhap, gia_khach, gia_src)
  values ('00000000-0000-0000-0090-0000000000a1', 'T90-1', 1, 'Hàng tồn 90', 800, 18887, 19454, 'ton'),
         ('00000000-0000-0000-0090-0000000000a2', 'T90-2', 1, 'Hàng sale giá 90', 10, 1000, 1500, 'sale'),
         ('00000000-0000-0000-0090-0000000000a3', 'T90-3', 1, 'Hàng đã lên phiếu 90', 10, 1000, 1100, 'sale');
insert into public.out_invoices(id, code, buyer_name, status) values ('00000000-0000-0000-0090-0000000000b1', 'XHD90001', 'KH 90', 'da_nhap');
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia) values ('00000000-0000-0000-0090-0000000000b1', '00000000-0000-0000-0090-0000000000a3', 1, 1100);

select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.loi($q$select public.out_item_sua_gia_nhap('00000000-0000-0000-0090-0000000000a1', 17818, 'thử')$q$, 'Chỉ Kế toán');
reset role; select pg_temp.as_user((select email from public.profiles where 'ke_toan' = any(roles) and status = 'active' order by email limit 1)); set role authenticated;
select pg_temp.loi($q$select public.out_item_sua_gia_nhap('00000000-0000-0000-0090-0000000000a1', 17818, ' ')$q$, 'lý do');
select pg_temp.loi($q$select public.out_item_sua_gia_nhap('00000000-0000-0000-0090-0000000000a1', 0, 'x')$q$, '> 0');
select pg_temp.loi($q$select public.out_item_sua_gia_nhap('00000000-0000-0000-0090-0000000000a3', 900, 'x')$q$, 'XHD90001');
select pg_temp.check(public.out_item_sua_gia_nhap('00000000-0000-0000-0090-0000000000a1', 17818, 'Theo HĐ 8303') = '{"gia_nhap":17818,"gia_khach":18353}', 'HĐ tồn: tính lại giá xuất theo hệ số cũ');
select pg_temp.check(public.out_item_sua_gia_nhap('00000000-0000-0000-0090-0000000000a2', 1200, 'x') = '{"gia_nhap":1200,"gia_khach":1500}', 'giá sale giữ nguyên');
reset role;
select pg_temp.check((select dg_nhap = 17818 and gia_khach = 18353 from public.out_items where ma_hang = 'T90-1'), 'đã lưu');
select pg_temp.check((select (data->>'gia_cu')::numeric = 18887 and note = 'Theo HĐ 8303' and actor is not null from public.out_events where action = 'sua_gia_nhap' and item_id = '00000000-0000-0000-0090-0000000000a1'), 'lưu vết');
