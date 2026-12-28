-- Kiểm thử bản 86: Sổ hóa đơn Nhập – Xuất – Tồn (so_hd, so_hd_di, so_hd_canh_bao)
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Xe 86 có 4 dòng nháp: 2 dòng có HĐ, 1 APT xuất thẳng, 1 thiếu HĐ. Hàng 1: nhập 100 ngày 20/03/2025, xuất 30 (tháng 3) + 20 (tháng 4), đang làm 10 → tồn 50, còn 40
insert into public.acc_trucks(id, name, truck_date) values ('00000000-0000-0000-0086-000000000001', 'XH86A', '2025-03-18');
insert into public.acc_lines(id, truck_id, line_key, luong, status, sale_id, md, ma_dong, apt_stt, sl_apt, ten_apt)
  select ('00000000-0000-0000-0086-0000000000c' || k)::uuid, '00000000-0000-0000-0086-000000000001', 'L86' || k, lu, 'ok', p.id, 'MD860' || k, 'MD860' || k || '-1', k, 100, 'Nháp 86 ' || k
    from public.profiles p, (values (1, 'A'), (2, 'A'), (3, 'C'), (4, 'A')) v(k, lu) where p.email = 'a@nt.vn';
insert into public.out_items(id, ma_hang, part, ten, dvt, vat, sl_nhap, dg_nhap, md, sale_id, so_hd_vao, ky_hieu, ngay_vao, acc_line_id)
  select ('00000000-0000-0000-0086-0000000000a' || k)::uuid, 'MD860' || k || '-1-8600-' || k, 1, ten, 'chiếc', 0.08, 100, 1000, 'MD860' || k, p.id, so, 'K86', ng::date, case when k < 3 then ('00000000-0000-0000-0086-0000000000c' || k)::uuid end
    from public.profiles p, (values (1, 'Bàn gấp 86', '08600', '2025-03-20'), (2, 'Ghế xếp 86', '08600', '2025-03-20'), (3, 'Tủ nhựa 86', '8601', null)) v(k, ten, so, ng) where p.email = 'a@nt.vn';
insert into public.out_invoices(id, code, sale_id, buyer_name, tax_code, so_hd, ngay_hd, status, created_at, status_at)
  select ('00000000-0000-0000-0086-0000000000b' || k)::uuid, 'XHD8600' || k, p.id, 'CÔNG TY TÁM SÁU', '0108600001', so, ng::date, st, t::timestamptz, t::timestamptz
    from public.profiles p, (values (1, '8611', '2025-03-25', 'da_ky', '2025-03-24'), (2, null, '2025-04-05', 'da_ky', '2025-04-04'), (3, null, null, 'da_nhap', '2025-04-06'), (4, null, null, 'huy', '2025-04-06')) v(k, so, ng, st, t) where p.email = 'a@nt.vn';
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia) values
  ('00000000-0000-0000-0086-0000000000b1', '00000000-0000-0000-0086-0000000000a1', 30, 1030), ('00000000-0000-0000-0086-0000000000b2', '00000000-0000-0000-0086-0000000000a1', 20, 1040),
  ('00000000-0000-0000-0086-0000000000b3', '00000000-0000-0000-0086-0000000000a1', 10, 900), ('00000000-0000-0000-0086-0000000000b4', '00000000-0000-0000-0086-0000000000a1', 5, 1000);

select pg_temp.as_user('a@nt.vn'); set role authenticated;
create temp table s86 as select public.so_hd('{"tu":"2025-04-01","den":"2025-04-30","loc":{"hang":"86"}}') t4, public.so_hd('{"tu":"2025-03-01","den":"2025-03-31","loc":{"hang":"86"}}') t3, public.so_hd('{"loc":{"hang":"ban gap 86"}}') tat;
select pg_temp.check((select t3->'tong' @> '{"dau":100000,"nhap":200000,"xuat":30000,"cuoi":270000,"dang":0,"con":270000,"n_nhap":2,"ban":30900,"thue_ra":2472,"thue_vao":16000,"n_hd_ra":1}' from s86), 'tháng 3: ' || (select t3->>'tong' from s86));
select pg_temp.check((select t4->'tong' @> '{"dau":270000,"nhap":0,"xuat":20000,"cuoi":250000,"dang":10000,"con":240000,"ban":20800}' from s86), 'tháng 4: ' || (select t4->>'tong' from s86));
-- Bản 88: xem kỳ cũ — phân biệt xuất đến cuối kỳ / sau kỳ
select pg_temp.check((select t3->'tong' @> '{"sau":20000,"n_sau":1,"nay":240000,"n_nay":3}' and (r->>'sau')::numeric = 20 and (r->>'nay')::numeric = 40 and (select string_agg(e->>'tt', ',' order by e->>'code') from jsonb_array_elements(r->'phieu') e) = 'ky,sau,sau'
  from s86, jsonb_array_elements(t3->'rows') r where r->>'ma_hang' = 'MD8601-1-8600-1'), 'tháng 3: phiếu sau kỳ, nay còn');
select pg_temp.check((select string_agg(e->>'tt', ',' order by e->>'code') = 'ky,ky,dang' from s86, jsonb_array_elements(t4->'rows') r, jsonb_array_elements(r->'phieu') e where r->>'ma_hang' = 'MD8601-1-8600-1'), 'tháng 4: ký / chưa ký');
select pg_temp.check((select t3->'tong'->'cuoi' = t4->'tong'->'dau' from s86), 'tồn cuối tháng trước = tồn đầu tháng sau');
select pg_temp.check((select (tat->>'total')::int = 1 and tat->'rows'->0 @> '{"nhap":100,"xuat":50,"dang":10,"con":40,"xe":"XH86A","hd":"8600"}' and jsonb_array_length(tat->'rows'->0->'phieu') = 3 from s86), 'từ đầu đến nay, bỏ phiếu hủy');
select pg_temp.check((public.so_hd('{"tt":"duoi_gia","loc":{"hang":"86"}}')->>'total')::int = 1 and (public.so_hd('{"tt":"thieu_ngay","loc":{"hang":"86"}}')->>'total')::int = 1 and (public.so_hd('{"tt":"qua30","loc":{"hang":"86"}}')->>'total')::int = 2, 'lọc tình trạng');
select pg_temp.check((public.so_hd('{"loc":{"kh":"tam sau"}}')->>'total')::int = 1 and (public.so_hd('{"loc":{"so":"8611"}}')->>'total')::int = 1 and (public.so_hd('{"loc":{"q":"xh86a ghe"}}')->>'total')::int = 1, 'lọc khách mua, số HĐ xuất, xe');
select pg_temp.check((public.so_hd('{"xem":"vao","tu":"2025-03-01","den":"2025-03-31"}')->'rows'->0) @> '{"hd":"8600","hd_key":"8600|K86|2025","n":2,"tien":200000,"thue":16000,"con":2,"het":0,"t_con":140000,"xe":"XH86A"}', 'HĐ nhập');
select pg_temp.check((public.so_hd('{"hd_key":"8600|K86|2025"}')->>'total')::int = 2, 'mở 1 HĐ nhập ra mặt hàng');
select pg_temp.check((public.so_hd('{"xem":"xe","tu":"2025-03-01","den":"2025-03-31"}')->'rows'->0) @> '{"xe":"XH86A","n":4,"co_hd":2,"thang":1,"hop_quy":0,"thieu":1,"con":2,"het":0,"tien":200000,"hds":"8600"}', 'theo xe');
select pg_temp.check((select r->'rows'->0 @> '{"code":"XHD86002","n":1,"tien":20800,"thue":1664,"von":20000,"hds":"8600","xe":"XH86A"}' and r->'rows'->0->'dong'->0->>'ten' = 'Bàn gấp 86' and (r->>'total')::int = 2 from (select public.so_hd('{"xem":"ra","tu":"2025-03-01","den":"2025-04-30"}') r) z), 'HĐ xuất');
select pg_temp.check((public.so_hd('{"xem":"ra","tt":"thieu_so","loc":{"kh":"0108600001"}}')->>'total')::int = 1 and (public.so_hd('{"xem":"ra","tt":"chua_ky","loc":{"kh":"0108600001"}}')->'rows'->0->>'code') = 'XHD86003', 'HĐ thiếu số, phiếu chưa ký');
select pg_temp.check((select string_agg((e->>'viec') || ':' || (e->>'ton')::numeric::int, ',' order by (e->>'rn')::int) from jsonb_array_elements(public.so_hd_di('00000000-0000-0000-0086-0000000000a1')) e) = 'nhap:100,da_ky:70,da_ky:50,da_nhap:40', 'đường đi mặt hàng');
create temp table cb86 as select public.so_hd_canh_bao() c; reset role;
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.check((public.so_hd('{"loc":{"hang":"86"}}')->>'total')::int = 0 and public.so_hd_di('00000000-0000-0000-0086-0000000000a1') = '[]' and (public.so_hd('{"xem":"ra","loc":{"kh":"0108600001"}}')->>'total')::int = 0
  and (public.so_hd('{"xem":"xe","loc":{"xe":"XH86A"}}')->>'total')::int = 0, 'ngoài phạm vi không thấy');
reset role;
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((public.so_hd('{"loc":{"hang":"86"}}')->>'total')::int = 3, 'kế toán thấy hết');
-- tổng số cân với bảng gốc: tồn chưa lên phiếu = out_items_v.ton
select pg_temp.check((select abs((public.so_hd('{"limit":0}')->'tong'->>'con')::numeric - (select sum(ton * coalesce(dg_nhap, 0)) from public.out_items_v)) < 100), 'tồn khớp out_items_v');
select pg_temp.check((select sum((e->>'con')::numeric) from jsonb_array_elements(public.so_hd('{"limit":20000}')->'rows') e) = (select sum(ton) from public.out_items_v), 'SL tồn khớp out_items_v');
select pg_temp.check(public.so_hd_canh_bao()->>'thieu_so' = (select count(*)::text from public.out_invoices where status = 'da_ky' and so_hd is null), 'cảnh báo thiếu số HĐ');
do $$ begin perform public.so_hd('{"xem":"la"}'); raise exception 'FAIL: cách xem lạ'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end $$;
reset role;
select pg_temp.as_user('khong-co@nt.vn'); set role authenticated;
do $$ begin perform public.so_hd('{}'); raise exception 'FAIL: phiên lạ xem được sổ'; exception when others then if sqlerrm not like '%Chưa đăng nhập%' then raise; end if; end $$;
reset role;

delete from public.out_invoice_lines where invoice_id::text like '00000000-0000-0000-0086-%';
delete from public.out_invoices where code like 'XHD8600%';
delete from public.out_items where id::text like '00000000-0000-0000-0086-%';
delete from public.acc_trucks where id = '00000000-0000-0000-0086-000000000001';
