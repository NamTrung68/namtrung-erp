-- Kiểm thử bản 85: đổi cách tính RLS không đổi ai xem được gì; bộ lọc đủ thông tin của out_invoices_page (p.loc)
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
/* mã phiếu bản 85 khớp bộ lọc, theo quyền người đang đăng nhập */
create or replace function pg_temp.loc(p_loc jsonb, p_status text default '') returns text language sql as $$
  select coalesce(string_agg(r->>'code', ',' order by r->>'code'), '') from jsonb_array_elements(public.out_invoices_page(jsonb_build_object('limit', 500, 'status', p_status, 'loc', p_loc))->'rows') r where r->>'code' like 'XHD84%' $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.acc_trucks(id, name, truck_date) values ('00000000-0000-0000-0084-000000000001', 'XH841226A', '2026-12-26');
insert into public.acc_lines(id, truck_id, line_key, luong, status, sale_id, md, apt_stt, sl_apt, is_test)
  select ('00000000-0000-0000-0084-0000000000c' || k)::uuid, '00000000-0000-0000-0084-000000000001', 'L84' || k, lu, st, (select id from public.profiles where email = em), 'MD8401', k, 10, te
    from (values (1, 'A', 'ok', 'a@nt.vn', false), (2, 'A', 'blocked', null, false), (3, 'C', 'info', null, false), (4, 'A', 'pending_approval', 'b@nt.vn', false), (5, 'A', 'ok', 'a@nt.vn', true)) v(k, lu, st, em, te);

-- 1) RLS: từng tài khoản thấy đúng tập dòng theo quy tắc cũ (tính lại bằng app.in_tree … như trước bản 85)
do $$
declare u record; cu text; moi text; n int := 0; q text;
  luat constant jsonb := jsonb_build_object(
   'acc_lines', $q$app.is_acc() or (not is_test and (app.in_tree(sale_id) or (app.is_acc_approver() and status = 'pending_approval') or (sale_id is null and luong in ('A','B') and app.has_role('sale','tn_kd','tp_kd'))))$q$,
   'acc_trucks', $q$app.is_acc() or app.is_acc_approver() or exists(select 1 from public.acc_lines l where l.truck_id = z.id and not l.is_test and (app.in_tree(l.sale_id) or (l.sale_id is null and l.luong in ('A','B') and app.has_role('sale','tn_kd','tp_kd'))))$q$,
   'acc_events', $q$app.is_acc() or exists(select 1 from public.acc_lines l where l.id = z.line_id and ((app.in_tree(l.sale_id) and not l.is_test) or (app.is_acc_approver() and (l.status = 'pending_approval' or app.in_tree(l.sale_id)))))$q$,
   'out_items', $q$app.is_acc() or app.in_tree(sale_id) or (sale_id is null and app.has_role('sale','tn_kd','tp_kd'))$q$,
   'out_invoices', $q$app.is_acc() or app.in_tree(sale_id)$q$,
   'out_invoice_lines', $q$exists(select 1 from public.out_invoices i where i.id = z.invoice_id and (app.is_acc() or app.in_tree(i.sale_id)))$q$);
  b text; w text;
begin
  for u in select email from public.profiles loop
    perform pg_temp.as_user(u.email);
    for b, w in select * from jsonb_each_text(luat) loop
      q := format('select md5(coalesce(string_agg(id::text, '','' order by id::text), '''')) from public.%I z', b);
      execute q || ' where ' || w into cu;
      set local role authenticated; execute q into moi; reset role;
      if cu is distinct from moi then raise exception 'FAIL: % thấy khác trước ở bảng %', u.email, b; end if; n := n + 1;
    end loop;
  end loop;
  if n < 30 then raise exception 'FAIL: chỉ so được % lượt', n; end if;
end $$;
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.check((select string_agg(line_key, ',' order by line_key) from public.acc_lines where truck_id = '00000000-0000-0000-0084-000000000001') = 'L841,L842', 'sale a@ thấy dòng của mình + dòng chưa có chủ luồng A');
do $$ begin update public.acc_lines set note_apt = 'x' where line_key = 'L841'; if found then raise exception 'FAIL: sale ghi thẳng được dòng đối soát'; end if; end $$;
reset role;

-- 2) Bộ lọc
insert into public.out_items(id, ma_hang, part, ten, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, acc_line_id)
  select ('00000000-0000-0000-0084-0000000000a' || k)::uuid, 'MD840' || k || '-1-8401-' || k, 1, ten, 0.08, 100, 100000, 'MD840' || k, p.id, 103000, '8401', case when k = 1 then '00000000-0000-0000-0084-0000000000c1'::uuid end
    from public.profiles p, (values (1, 'Ghế massage toàn thân, hiệu ABC'), (2, 'Máy hút bụi cầm tay'), (3, 'Ghế văn phòng')) v(k, ten) where p.email = 'a@nt.vn';
insert into public.out_invoices(id, code, sale_id, buyer_name, tax_code, so_hd, ngay_hd, status)
  select ('00000000-0000-0000-0084-0000000000b' || k)::uuid, 'XHD8400' || k, p.id, b, m, so, ng::date, st
    from public.profiles p, (values (1, 'CÔNG TY TNHH ĐẠI PHÁT', '0108400001', null, null, 'da_nhap'), (2, 'Hộ kinh doanh Hòa Bình', '0108400002', null, null, 'tra_sua'),
      (3, 'CÔNG TY TNHH ĐẠI PHÁT', '0108400001', '8409', '2026-12-20', 'da_ky')) v(k, b, m, so, ng, st) where p.email = 'a@nt.vn';
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia) values
  ('00000000-0000-0000-0084-0000000000b1', '00000000-0000-0000-0084-0000000000a1', 10, 103000),
  ('00000000-0000-0000-0084-0000000000b2', '00000000-0000-0000-0084-0000000000a2', 1, 103000),
  ('00000000-0000-0000-0084-0000000000b3', '00000000-0000-0000-0084-0000000000a2', 2, 103000),
  ('00000000-0000-0000-0084-0000000000b3', '00000000-0000-0000-0084-0000000000a3', 1, 103000);
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.check(pg_temp.loc('{"hang":"ghe massage"}') = 'XHD84001', 'lọc tên hàng không dấu');
select pg_temp.check(pg_temp.loc('{"hang":"GHẾ"}') = 'XHD84001,XHD84003', 'lọc tên hàng có dấu, chữ hoa');
select pg_temp.check(pg_temp.loc('{"hang":"hút phòng"}') = '', 'các từ phải nằm trên cùng 1 mặt hàng');
select pg_temp.check(pg_temp.loc('{"q":"dai phat hut bui"}') = 'XHD84003', 'ô tìm chung: ghép khách + tên hàng');
select pg_temp.check(pg_temp.loc('{"q":"xh841226a"}') = 'XHD84001' and pg_temp.loc('{"xe":"841226"}') = 'XHD84001', 'lọc theo xe');
select pg_temp.check(pg_temp.loc('{"q":"1.112.400"}') = 'XHD84001', 'tìm theo tổng tiền có thuế, có dấu chấm');
select pg_temp.check(pg_temp.loc('{"q":"MD8402-1"}') = 'XHD84002,XHD84003' and pg_temp.loc('{"md":"8401"}') = 'XHD84001', 'mã hàng, mã đơn');
select pg_temp.check(pg_temp.loc('{"kh":"0108400002"}') = 'XHD84002' and pg_temp.loc('{"so":"8409"}') = 'XHD84003', 'MST, số HĐ đã ký');
select pg_temp.check(pg_temp.loc('{"tu":"2026-12-20","den":"2026-12-20"}') = 'XHD84003', 'ngày HĐ');
select pg_temp.check(pg_temp.loc('{"tien_tu":"300000","tien_den":"400000"}') = 'XHD84003', 'khoảng tiền');
select pg_temp.check(pg_temp.loc('{"kh":"đại phát","hang":"ghế"}', 'da_ky') = 'XHD84003', 'ghép nhiều ô + trạng thái');
select pg_temp.check(pg_temp.loc('{"q":"100%"}') = '' and pg_temp.loc('{"q":"  "}') = 'XHD84001,XHD84002,XHD84003' and pg_temp.loc(null) = 'XHD84001,XHD84002,XHD84003', 'ký tự lạ, ô trống = không lọc');
select pg_temp.check((select r->'hang_khop' from jsonb_array_elements(public.out_invoices_page('{"limit":50,"loc":{"hang":"van phong"}}')->'rows') r where r->>'code' = 'XHD84003') = '["Ghế văn phòng"]', 'trả tên hàng khớp');
select pg_temp.check((public.out_invoices_page('{"limit":0,"loc":{"kh":"0108400001"}}')->'counts') = '{"da_nhap":1,"da_ky":1}', 'số đếm từng tab theo bộ lọc');
reset role;
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.check(pg_temp.loc('{"hang":"ghe"}') = '', 'sale khác không lọc ra phiếu ngoài phạm vi');
reset role;
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check(pg_temp.loc('{"hang":"ghe"}') = 'XHD84001,XHD84003', 'kế toán thấy hết');
do $$ begin perform app.out_inv_loc('{}', true, null, null); raise exception 'FAIL: gọi thẳng được hàm nội bộ'; exception when insufficient_privilege then null; end $$;
reset role;

delete from public.out_invoice_lines where invoice_id::text like '00000000-0000-0000-0084-%';
delete from public.out_invoices where code like 'XHD8400%';
delete from public.out_items where id::text like '00000000-0000-0000-0084-%';
delete from public.acc_trucks where id = '00000000-0000-0000-0084-000000000001';
