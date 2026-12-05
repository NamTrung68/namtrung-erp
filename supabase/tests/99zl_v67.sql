-- Kiểm thử bản 67: nút "Gửi khách (Zalo)" — gói gửi khách (file + lời nhắn kèm file), nhớ nhóm Zalo khách, quyền; bảo mật bot (G không lộ phiếu người khác, chặn dò mã liên kết)
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
create or replace function pg_temp.dm(p_chat text, p_text text) returns text language plpgsql as $$
declare r jsonb;
begin
  r := public.zalo_inbound(jsonb_build_object('event_name', 'message.text.received', 'message', jsonb_build_object(
    'from', jsonb_build_object('id', p_chat, 'display_name', 'NV'), 'chat', jsonb_build_object('id', p_chat, 'chat_type', 'PRIVATE'), 'text', p_text)));
  return (select text from public.zalo_outbox where id = (r->>'reply_id')::bigint);
end $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from public.profiles where email = p_email $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
grant select on public.zalo_outbox to service_role;

-- chuẩn bị: khách có hồ sơ (customers) + phiếu chưa gắn khách (chỉ pháp nhân); Zalo đang TẮT (nút gửi khách không phụ thuộc bot)
insert into public.customers(id, contact_name, phone, customer_type, source, owner_id) values ('00000000-0000-0000-0067-0000000000c1', 'Khách V67', '0911067067', 'nha_buon', 'khac', pg_temp.uid('a@nt.vn'));
insert into public.out_buyers(id, name, tax_code) values ('00000000-0000-0000-0067-0000000000b1', 'Cty Pháp Nhân V67', '0103067067');
insert into public.out_invoices(id, code, sale_id, customer_id, buyer_name, tax_code, status) values
  ('00000000-0000-0000-0067-0000000000a1', 'XHD67001', pg_temp.uid('a@nt.vn'), '00000000-0000-0000-0067-0000000000c1', 'CÔNG TY TNHH V67', '0101067067', 'cho_nhap');
insert into public.out_invoices(id, code, sale_id, buyer_id, buyer_name, tax_code, status) values
  ('00000000-0000-0000-0067-0000000000a2', 'XHD67002', pg_temp.uid('a@nt.vn'), '00000000-0000-0000-0067-0000000000b1', 'Cty Pháp Nhân V67', '0103067067', 'cho_nhap'),
  ('00000000-0000-0000-0067-0000000000a3', 'XHD67003', pg_temp.uid('b@nt.vn'), null, 'Cty Của B', '0104067067', 'cho_nhap');
select pg_temp.check((select value->>'mode' from public.settings where key = 'zalo') = 'off', 'bot đang tắt');

-- ===== 1. Gói gửi khách =====
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1')$$, 'chưa có file HĐ');
reset role;
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0067-0000000000a1', 'nhap', 'drv67-1', 'nhap67.pdf', 50, 2500000, '0101067067');
select public.out_file_attach('00000000-0000-0000-0067-0000000000a2', 'nhap', 'drv67-2', 'nhap67b.pdf', 50, 900000, '0103067067');
select public.out_file_attach('00000000-0000-0000-0067-0000000000a3', 'nhap', 'drv67-3', 'nhap67c.pdf', 50, 100000, '0104067067');
reset role;
select pg_temp.check(not exists(select 1 from public.zalo_outbox where file_id is not null), 'bot tắt → không có tin bot');
select pg_temp.as_user('a@nt.vn'); set role authenticated;
create temp table p1 as select public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1') r;
reset role;
select pg_temp.check((select r->>'kind' = 'nhap' and (r->>'version')::int = 1 and r->>'file_name' = 'nhap67.pdf' and r->>'group_name' is null and r->>'group_target' = 'khach' from p1), 'gói: file nháp mới nhất, chưa có nhóm');
select pg_temp.check((select r->>'text' like 'Kính gửi Quý khách CÔNG TY TNHH V67,%• MST: 0101067067%• Tổng tiền thanh toán: 2.500.000 đ%📎 File PDF hóa đơn nháp gửi kèm tin này.%Trân trọng cảm ơn!' from p1), 'lời nhắn kèm file (không có link)');
select pg_temp.check((select r->>'text' not like '%?f=%' and r->>'text' not like '%XHD67001%' from p1), 'không lộ link / mã nội bộ');
select pg_temp.check((select (r->>'file_id')::uuid = (select id from public.out_invoice_files where drive_id = 'drv67-1') from p1), 'đúng file');
-- sale khác không lấy được gói của A, A không lấy được của B
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.err($$select public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1')$$, 'Không có quyền');
select pg_temp.err($$select public.zalo_group_set('00000000-0000-0000-0067-0000000000a1', 'Nhóm lạ')$$, 'Không có quyền');
reset role;
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a3')$$, 'Không có quyền');
reset role;
-- kế toán lấy được; HĐ đã ký ưu tiên khi có
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a3')->>'buyer_name') = 'Cty Của B', 'kế toán lấy được gói');
reset role;

-- ===== 2. Nhóm Zalo của khách =====
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.zalo_group_set('00000000-0000-0000-0067-0000000000a1', 'NT - V67', 'https://evil.example/g/x')$$, 'link Zalo');
select public.zalo_group_set('00000000-0000-0000-0067-0000000000a1', '  NT – Khách V67  ', 'https://zalo.me/g/abc123');
select public.zalo_group_set('00000000-0000-0000-0067-0000000000a2', 'NT – Pháp nhân V67');
select pg_temp.check((public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1')->>'group_name') = 'NT – Khách V67', 'nhớ nhóm theo khách');
select pg_temp.check((public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1')->>'group_link') = 'https://zalo.me/g/abc123', 'nhớ link nhóm');
select pg_temp.check((select r->>'group_name' = 'NT – Pháp nhân V67' and r->>'group_target' = 'phap_nhan' from (select public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a2') r) x), 'chưa gắn khách → nhớ theo pháp nhân');
reset role;
select pg_temp.check((select zalo_group_name from public.customers where id = '00000000-0000-0000-0067-0000000000c1') = 'NT – Khách V67', 'lưu vào hồ sơ khách');
select pg_temp.check(exists(select 1 from public.out_events where invoice_id = '00000000-0000-0000-0067-0000000000a1' and action = 'zalo_group'), 'ghi lịch sử lưu nhóm');
-- phiếu khác cùng khách dùng lại nhóm
insert into public.out_invoices(id, code, sale_id, customer_id, buyer_name, status) values ('00000000-0000-0000-0067-0000000000a4', 'XHD67004', pg_temp.uid('a@nt.vn'), '00000000-0000-0000-0067-0000000000c1', 'CÔNG TY TNHH V67', 'cho_nhap');
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0067-0000000000a4', 'nhap', 'drv67-4', 'n4.pdf', 50, 10, '0101067067');
reset role;
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.check((public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a4')->>'group_name') = 'NT – Khách V67', 'phiếu sau của cùng khách tự gợi ý nhóm');
-- xác nhận đã gửi (dùng hàm có sẵn)
select public.out_file_sent((public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1')->>'file_id')::uuid);
select pg_temp.check((public.zalo_customer_pack('00000000-0000-0000-0067-0000000000a1')->>'sent_at') is not null, 'đã gửi khách');
reset role;

-- ===== 3. Bảo mật bot =====
insert into public.zalo_links(profile_id, chat_id, zalo_name) values (pg_temp.uid('a@nt.vn'), 'zc_a7', 'A'), (pg_temp.uid('b@nt.vn'), 'zc_b7', 'B');
set role service_role;
-- B dò phiếu của A: cùng câu với phiếu không tồn tại, không lộ tên khách
create temp table g1 as select pg_temp.dm('zc_b7', 'G XHD67002') a, pg_temp.dm('zc_b7', 'G XHD99999') b; grant select on g1 to service_role;
select pg_temp.check((select replace(a, 'XHD67002', 'X') = replace(b, 'XHD99999', 'X') and a not like '%Pháp Nhân%' and a not like '%V67%' from g1), 'B dò phiếu A = như phiếu không có');
-- dò theo đuôi mã ngoài phạm vi: không thấy
select pg_temp.check(pg_temp.dm('zc_b7', 'G 67002') like '❌ Không thấy phiếu%', 'đuôi mã ngoài phạm vi → không thấy');
select pg_temp.check(pg_temp.dm('zc_b7', 'G 67003') like '✅ Đã ghi nhận gửi khách HĐ nháp v1 · XHD67003%', 'đuôi mã trong phạm vi → được');
select pg_temp.check(pg_temp.dm('zc_a7', 'G 7') like '❌%', 'đuôi quá ngắn (< 3 ký tự) không tìm');
-- người lạ hỏi gì cũng không ra dữ liệu
select pg_temp.check(pg_temp.dm('zc_la7', 'G XHD67001') like '👋%', 'người lạ nhắn G: chỉ hướng dẫn liên kết');
select pg_temp.check(pg_temp.dm('zc_la7', '0101067067') like '❌ Mã không đúng%', 'người lạ gửi dãy số (MST): coi như mã liên kết sai, không trả dữ liệu');
select pg_temp.check(pg_temp.dm('zc_la7', 'MST 0101067067 công ty nào') not like '%V67%', 'người lạ hỏi MST → không trả dữ liệu');
select pg_temp.check(pg_temp.dm('zc_a7', 'tra cứu công ty V67') like 'Bot chỉ gửi thông báo từ ERP%', 'nhân viên hỏi tra cứu → bot không tra cứu');
select pg_temp.check(pg_temp.dm('zc_a7', 'tra cứu 0101067067') not like '%V67%', 'nhân viên hỏi MST → không trả dữ liệu');
-- chặn dò mã liên kết toàn hệ thống
reset role;
update public.zalo_chats set bad_tries = 31, bad_at = now() where chat_id = 'zc_la7';
set role service_role;
select pg_temp.check(pg_temp.dm('zc_khac7', '123456') like '⛔ Hệ thống tạm khóa liên kết%', 'quá 30 lần sai / 10 phút → tạm khóa liên kết');
select pg_temp.check(pg_temp.dm('zc_a7', 'tắt') like '🔕%', 'người đã liên kết vẫn dùng bot bình thường');
reset role;

-- ===== 4. Mẫu: {xem_hd} trong tin bot là link =====
update public.zalo_chats set bad_tries = 0;
update public.settings set value = value || '{"mode":"live","quiet":{"on":false}}' where key = 'zalo';
update public.zalo_links set "on" = true;
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0067-0000000000a4', 'nhap', 'drv67-5', 'n5.pdf', 50, 20, '0101067067');
reset role;
select pg_temp.check((select count(*) = 1 and bool_and(text like '%📄 Xem / tải HĐ nháp: https://%?f=%(Link xem được trong 30 ngày.)%' and text like '%(Bản cập nhật lần 2%') from public.zalo_outbox where chat_id = 'zc_a7' and file_id is not null), 'bot: 1 tin, {xem_hd} = link');
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select pg_temp.check(public.zalo_fwd_preview('nhap', '') like '%📎 File PDF hóa đơn nháp gửi kèm%', 'xem trước mẫu có {xem_hd}');
reset role;

-- dọn
delete from public.zalo_outbox; delete from public.zalo_links; delete from public.zalo_chats; delete from public.zalo_shares;
update public.settings set value = value || '{"mode":"off","testers":[],"quiet":{"on":true,"from":21,"to":7}}' where key = 'zalo';
delete from net.calls;
