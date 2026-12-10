-- Kiểm thử bản 74: thông tin xe hàng của phiếu HĐ (số xe + tên / mã xe) — out_invoice_xe
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- 2 xe, phiếu XHD74001 của sale a@ có hàng từ cả 2 xe (2 dòng cùng xe 1), phiếu XHD74002 có 1 dòng không ghép xe
insert into public.acc_trucks(id, name, truck_date) values ('00000000-0000-0000-0074-000000000001', 'XH261201001', '2026-12-01'),
  ('00000000-0000-0000-0074-000000000002', 'XH261203002', '2026-12-03');
insert into public.acc_lines(id, truck_id, line_key, luong, status, sale_id, md, apt_stt, sl_apt)
  select ('00000000-0000-0000-0074-0000000000c' || k)::uuid, ('00000000-0000-0000-0074-00000000000' || x)::uuid, 'L74' || k, 'A', 'ok', p.id, 'MD7401', k, 10
    from public.profiles p, (values (1, 1), (2, 1), (3, 2)) v(k, x) where p.email = 'a@nt.vn';
insert into public.out_items(id, ma_hang, part, ten, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, acc_line_id)
  select ('00000000-0000-0000-0074-0000000000a' || k)::uuid, 'HH0007' || k || '-7401-2026', 1, 'Hàng ' || k, 0.08, 10, 100, 'MD7401', p.id, 103, '7401',
         case when k <= 3 then ('00000000-0000-0000-0074-0000000000c' || k)::uuid end
    from public.profiles p, generate_series(1, 4) k where p.email = 'a@nt.vn';
insert into public.out_invoices(id, code, sale_id, buyer_name, status)
  select ('00000000-0000-0000-0074-0000000000b' || k)::uuid, 'XHD7400' || k, id, 'Cty 74', 'da_ky' from public.profiles, generate_series(1, 2) k where email = 'a@nt.vn';
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia) values
  ('00000000-0000-0000-0074-0000000000b1', '00000000-0000-0000-0074-0000000000a1', 1, 103),
  ('00000000-0000-0000-0074-0000000000b1', '00000000-0000-0000-0074-0000000000a2', 1, 103),
  ('00000000-0000-0000-0074-0000000000b1', '00000000-0000-0000-0074-0000000000a3', 1, 103),
  ('00000000-0000-0000-0074-0000000000b2', '00000000-0000-0000-0074-0000000000a4', 1, 103);

-- sale a@: thấy 2 xe của phiếu 1 (xe 1 không lặp), phiếu 2 không có xe
select pg_temp.as_user('a@nt.vn'); set role authenticated;
create temp table x74 as select public.out_invoice_xe(array['00000000-0000-0000-0074-0000000000b1', '00000000-0000-0000-0074-0000000000b2']::uuid[]) j;
select pg_temp.check((select (j->'00000000-0000-0000-0074-0000000000b1'->>'n')::int = 2 from x74), 'phiếu 1 có 2 xe');
select pg_temp.check((select j->'00000000-0000-0000-0074-0000000000b1'->'xe'->0->>'ten' = 'XH261201001' and j->'00000000-0000-0000-0074-0000000000b1'->'xe'->1->>'ten' = 'XH261203002' from x74), 'tên xe theo ngày xe');
select pg_temp.check((select jsonb_array_length(j->'00000000-0000-0000-0074-0000000000b1'->'xe') = 2 from x74), 'không lặp xe');
select pg_temp.check((select not (j ? '00000000-0000-0000-0074-0000000000b2') from x74), 'phiếu không ghép xe → không có mục');
reset role;
-- sale khác (b@) không thấy phiếu của a@; kế toán thấy
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.check(public.out_invoice_xe(array['00000000-0000-0000-0074-0000000000b1']::uuid[]) = '{}'::jsonb, 'sale khác không thấy xe của phiếu ngoài phạm vi');
reset role;
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((public.out_invoice_xe(array['00000000-0000-0000-0074-0000000000b1']::uuid[])->'00000000-0000-0000-0074-0000000000b1'->>'n')::int = 2, 'kế toán thấy xe');
reset role;
select 'V74 TESTS PASSED' as result;
