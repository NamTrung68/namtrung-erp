-- Kiểm thử bản 66: tin soạn sẵn để sale / CSKH chuyển tiếp cho khách khi có HĐ nháp / đã ký; link xem PDF cho khách; lệnh "G <mã phiếu>"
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
create or replace function pg_temp.cfg(p jsonb) returns void language sql as $$ update public.settings set value = value || p where key = 'zalo' $$;
-- token link khách trong tin mới nhất gửi cho chat
create or replace function pg_temp.tok(p_chat text) returns text language sql as $$
  select substring(text from '\?f=([0-9a-f]{24})') from public.zalo_outbox where chat_id = p_chat and text like '%?f=%' order by id desc limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
grant select on public.zalo_outbox to service_role;

-- chuẩn bị: sale A + CSKH của A + sale B + Admin đã liên kết; chạy thật, không giờ yên lặng; Drive đã cấu hình
create temp table cs as select app.cskh_for(pg_temp.uid('a@nt.vn')) id;
select pg_temp.check((select id from cs) is not null, 'sale A có CSKH hỗ trợ (dữ liệu test trước)');
insert into public.zalo_links(profile_id, chat_id, zalo_name) values (pg_temp.uid('a@nt.vn'), 'zc_a', 'A'), ((select id from cs), 'zc_cs', 'CSKH'),
  (pg_temp.uid('b@nt.vn'), 'zc_b', 'B'), (pg_temp.uid('namtrung20266@gmail.com'), 'zc_admin', 'GĐ');
select pg_temp.cfg(jsonb_build_object('mode', 'live', 'quiet', jsonb_build_object('on', false), 'testers', jsonb_build_array(pg_temp.uid('namtrung20266@gmail.com'))));
select pg_temp.check((select value->'fwd'->>'nhap' from public.settings where key = 'zalo') = 'true', 'mặc định bật tin chuyển tiếp nháp');
insert into public.settings(key, value) values ('drive', '{"url":"https://script.google.com/macros/s/x/exec"}') on conflict (key) do update set value = public.settings.value || '{"url":"https://script.google.com/macros/s/x/exec"}';
insert into public.out_invoices(id, code, sale_id, buyer_name, tax_code, status) values
  ('00000000-0000-0000-0066-0000000000a1', 'XHD66001', pg_temp.uid('a@nt.vn'), 'CÔNG TY TNHH V66', '0101066066', 'cho_nhap'),
  ('00000000-0000-0000-0066-0000000000a2', 'XHD66002', pg_temp.uid('a@nt.vn'), 'Cty Hai V66', '0102066066', 'cho_nhap');
delete from net.calls;

-- ===== 1. Có nháp → 2 tin cho sale + CSKH, không gửi tin thông báo trùng =====
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a1', 'nhap', 'drv66-1', 'nhap66.pdf', 50, 1234567, '0101066066');
reset role;
create temp table m1 as select * from public.zalo_outbox where file_id is not null order by id;
select pg_temp.check((select count(*) from m1 where chat_id = 'zc_a') = 2 and (select count(*) from m1 where chat_id = 'zc_cs') = 2, 'sale + CSKH mỗi người 2 tin');
select pg_temp.check((select text like '📤 HĐ nháp v1 · XHD66001 · CÔNG TY TNHH V66%Tổng 1.234.567 đ%bấm giữ → Chuyển tiếp%G XHD66001%' from m1 where chat_id = 'zc_a' order by id limit 1), 'tin ① hướng dẫn nội bộ');
select pg_temp.check((select text like 'Kính gửi Quý khách CÔNG TY TNHH V66,%Nam Trung gửi Quý khách hóa đơn GTGT bản NHÁP%• MST: 0101066066%• Tổng tiền thanh toán: 1.234.567 đ%📄 Xem / tải HĐ nháp: https://%/functions/v1/zalo?f=%trong 30 ngày%'
  from m1 where chat_id = 'zc_a' order by id desc limit 1), 'tin ② gửi khách đúng mẫu, có link');
select pg_temp.check((select text not like '%XHD66001%' and text not like '%G XHD%' and text not like '%ERP%' from m1 where chat_id = 'zc_a' order by id desc limit 1), 'tin gửi khách không lộ thông tin nội bộ');
select pg_temp.check(not exists(select 1 from public.zalo_outbox where source = 'notif' and text like '%Đã có HĐ nháp%XHD66001%'), 'không nhắn trùng thông báo "Đã có HĐ nháp" (sale + CSKH)');
select pg_temp.check((select count(*) from public.notifications where title like 'Đã có HĐ nháp%XHD66001') >= 1, 'thông báo trên ERP vẫn có');
select pg_temp.check(exists(select 1 from net.calls where url like '%/functions/v1/zalo' and body ? 'due'), 'gọi gửi theo thứ tự (due)');
select pg_temp.check(not exists(select 1 from net.calls c join m1 on (c.body->>'id')::bigint = m1.id), 'không gọi gửi riêng từng tin (tránh đảo thứ tự)');
select pg_temp.check((select count(*) from public.zalo_shares where invoice_id = '00000000-0000-0000-0066-0000000000a1') = 1, '1 link khách / file');

-- ===== 2. Khách mở link =====
create temp table t1 as select pg_temp.tok('zc_a') t; grant select on t1 to service_role;
select pg_temp.check((select length(t) = 24 from t1), 'mã link 24 ký tự');
select pg_temp.check(not exists(select 1 from public.zalo_shares where token_hash = (select t from t1)), 'chỉ lưu mã băm');
set role service_role;
create temp table o1 as select public.zalo_share_open((select t from t1)) r;
select pg_temp.check((select (r->>'ok')::boolean and length(r->>'ticket') = 48 and r->>'drive_url' like 'https://script.google.com%' and r->>'file_name' = 'nhap66.pdf' from o1), 'mở link → vé xem Drive');
select pg_temp.check(public.zalo_share_open((select t from t1))->>'ok' = 'true', 'mở lại được');
select pg_temp.check((public.zalo_share_open('sai')->>'msg') like 'Link không đúng%', 'mã sai');
reset role;
select pg_temp.check((select opens from public.zalo_shares where invoice_id = '00000000-0000-0000-0066-0000000000a1') = 2, 'đếm lượt mở');
select pg_temp.check((select count(*) from public.out_events where invoice_id = '00000000-0000-0000-0066-0000000000a1' and action = 'zalo_open') = 1, 'ghi lịch sử phiếu lần mở đầu (1 lần)');
select pg_temp.check(exists(select 1 from app.drive_tickets where file_id = (select id from public.out_invoice_files where drive_id = 'drv66-1') and kind = 'view'), 'vé Drive đúng file');
-- hết hạn
update public.zalo_shares set expires_at = now() - interval '1 second' where invoice_id = '00000000-0000-0000-0066-0000000000a1';
set role service_role; select pg_temp.check((public.zalo_share_open((select t from t1))->>'msg') like 'Link đã hết hạn%', 'link hết hạn'); reset role;
update public.zalo_shares set expires_at = now() + interval '1 day' where invoice_id = '00000000-0000-0000-0066-0000000000a1';

-- ===== 3. Nháp v2: link cũ báo "đã thay", tin mới ghi "bản cập nhật" =====
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a1', 'nhap', 'drv66-2', 'nhap66v2.pdf', 50, 1300000, '0101066066');
reset role;
set role service_role; select pg_temp.check((public.zalo_share_open((select t from t1))->>'msg') like '%đã được thay bằng bản mới hơn%', 'link bản cũ không mở PDF cũ'); reset role;
select pg_temp.check((select text like '%(Bản cập nhật lần 2 — thay cho bản đã gửi trước.)%1.300.000%' from public.zalo_outbox where chat_id = 'zc_a' order by id desc limit 1), 'tin v2 ghi bản cập nhật');
-- tin v1 còn chờ (chưa gửi) → bỏ vì đã có bản mới
create temp table w1 as select id from public.zalo_outbox where chat_id = 'zc_a' and text like '%1.234.567%' and status = 'cho' order by id desc limit 1; grant select on w1 to service_role;
set role service_role; select pg_temp.check(public.zalo_claim((select id from w1)) is null, 'tin bản cũ chưa gửi → bỏ'); reset role;
select pg_temp.check((select error from public.zalo_outbox where id = (select id from w1)) = 'Đã có bản mới hơn', 'lý do: đã có bản mới');

-- ===== 4. Lệnh "G <mã phiếu>" =====
set role service_role;
select pg_temp.check(pg_temp.dm('zc_b', 'G XHD66001') like '⛔ Bạn không phụ trách phiếu XHD66001%', 'sale khác không đánh dấu được');
select pg_temp.check(pg_temp.dm('zc_a', 'g xhd99999') like '❌ Không thấy phiếu%', 'mã sai');
select pg_temp.check(pg_temp.dm('zc_a', 'G XHD66001') like '✅ Đã ghi nhận gửi khách HĐ nháp v2 · XHD66001%', 'sale nhắn G → đã gửi khách');
select pg_temp.check(pg_temp.dm('zc_a', 'đã gửi XHD66001') like 'ℹ️%không còn bản nào chưa gửi%', 'nhắn lại → báo đã gửi rồi');
reset role;
select pg_temp.check((select sent_at is not null and sent_by = pg_temp.uid('a@nt.vn') from public.out_invoice_files where drive_id = 'drv66-2'), 'file v2 đã gửi, người gửi = sale A');
select pg_temp.check((select note from public.out_events where invoice_id = '00000000-0000-0000-0066-0000000000a1' and action = 'sent' order by id desc limit 1) = 'Đã gửi khách bản nháp v2 (qua Zalo)', 'lịch sử ghi "qua Zalo"');
-- tin chuyển tiếp còn chờ của file đã gửi khách → bỏ
create temp table w2 as select id from public.zalo_outbox where chat_id = 'zc_cs' and file_id = (select id from public.out_invoice_files where drive_id = 'drv66-2') order by id desc limit 1;
grant select on w2 to service_role;
set role service_role; select pg_temp.check(public.zalo_claim((select id from w2)) is null, 'đã gửi khách trên ERP → bỏ tin'); reset role;
-- CSKH đánh dấu bằng phần đuôi mã (duy nhất)
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a2', 'nhap', 'drv66-3', 'nhap66b.pdf', 50, 500000, '0102066066');
reset role;
set role service_role; select pg_temp.check(pg_temp.dm('zc_cs', 'G 66002') like '✅ Đã ghi nhận gửi khách HĐ nháp v1 · XHD66002%', 'CSKH nhắn G + đuôi mã'); reset role;
select pg_temp.check((select sent_by from public.out_invoice_files where drive_id = 'drv66-3') = (select id from cs), 'người gửi = CSKH');
-- lệnh G trong nhóm hoặc người chưa liên kết → xử lý như tin thường
set role service_role; select pg_temp.check(pg_temp.dm('zc_la', 'G XHD66001') like '👋%', 'người chưa liên kết nhắn G → hướng dẫn liên kết'); reset role;

-- ===== 5. HĐ đã ký =====
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a1', 'ky', 'drv66-k', 'hd123.pdf', 50, 1300000, '0101066066', '0000123', '1C26TNT', date '2026-12-05');
reset role;
select pg_temp.check((select text like 'Kính gửi Quý khách CÔNG TY TNHH V66,%hóa đơn GTGT số 0000123 ngày 05/12/2026%1.300.000%' from public.zalo_outbox where chat_id = 'zc_a' order by id desc limit 1), 'tin gửi khách HĐ đã ký');
select pg_temp.check((select text like '📤 HĐ đã ký số 0000123 · XHD66001%' from public.zalo_outbox where chat_id = 'zc_a' order by id desc offset 1 limit 1), 'tin ① HĐ đã ký');
select pg_temp.check(not exists(select 1 from public.zalo_outbox where source = 'notif' and text like '%HĐ đã ký số 0000123%'), 'không trùng thông báo HĐ đã ký');

-- ===== 6. Tắt / người tắt loại "Hóa đơn" / mẫu tự sửa / chế độ thử =====
update public.settings set value = jsonb_set(value, '{fwd,nhap}', 'false') where key = 'zalo';
update public.out_invoices set status = 'cho_nhap' where id = '00000000-0000-0000-0066-0000000000a2';
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a2', 'nhap', 'drv66-4', 'x.pdf', 50, 600000, '0102066066');
reset role;
select pg_temp.check(not exists(select 1 from public.zalo_outbox where file_id = (select id from public.out_invoice_files where drive_id = 'drv66-4')), 'tắt chuyển tiếp nháp → không có tin chuyển tiếp');
select pg_temp.check(exists(select 1 from public.zalo_outbox where source = 'notif' and chat_id = 'zc_a' and text like '%HĐ nháp mới v2%XHD66002%'), 'tắt chuyển tiếp → quay về thông báo thường');
update public.settings set value = jsonb_set(jsonb_set(value, '{fwd,nhap}', 'true'), '{fwd,tpl_nhap}', '"Chào {ten_kh} – {tong}đ – {link} – {la_lam}"') where key = 'zalo';
update public.zalo_links set mute = '{acc}' where chat_id = 'zc_cs';
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a2', 'nhap', 'drv66-5', 'y.pdf', 50, 700000, '0102066066');
reset role;
select pg_temp.check((select text like 'Chào Cty Hai V66 – 700.000đ – https://%?f=% – {la_lam}' from public.zalo_outbox where chat_id = 'zc_a' order by id desc limit 1), 'mẫu Admin tự sửa');
select pg_temp.check(not exists(select 1 from public.zalo_outbox where chat_id = 'zc_cs' and file_id = (select id from public.out_invoice_files where drive_id = 'drv66-5')), 'CSKH bỏ loại Hóa đơn → không nhận');
update public.settings set value = jsonb_set(value, '{fwd,tpl_nhap}', '""') where key = 'zalo';
update public.zalo_links set mute = '{}' where chat_id = 'zc_cs';
select pg_temp.cfg('{"mode":"test"}');
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_file_attach('00000000-0000-0000-0066-0000000000a2', 'nhap', 'drv66-6', 'z.pdf', 50, 800000, '0102066066');
reset role;
select pg_temp.check((select count(*) = 4 and bool_and(chat_id = 'zc_admin' and is_test) from public.zalo_outbox where file_id = (select id from public.out_invoice_files where drive_id = 'drv66-6')), 'THỬ: 2 tin × (sale + CSKH) → người thử');
select pg_temp.check(exists(select 1 from public.zalo_outbox where file_id = (select id from public.out_invoice_files where drive_id = 'drv66-6') and text like '🧪 THỬ NGHIỆM — chạy thật sẽ gửi cho: Sale A%Kính gửi Quý khách%'), 'THỬ: ghi rõ người nhận thật');
-- phiếu hủy → link báo hủy
create temp table t2 as select pg_temp.tok('zc_admin') t; grant select on t2 to service_role;
update public.out_invoices set status = 'huy' where id = '00000000-0000-0000-0066-0000000000a2';
set role service_role; select pg_temp.check((public.zalo_share_open((select t from t2))->>'msg') like 'Hóa đơn này đã hủy%', 'phiếu hủy → link báo hủy'); reset role;

-- ===== 7. Quyền =====
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.zalo_share_open('x')$$, 'permission denied');
select pg_temp.err($$select count(*) from public.zalo_shares$$, 'permission denied');
select pg_temp.err($$select public.zalo_fwd_preview('nhap', '')$$, 'Chỉ Admin');
reset role;
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select pg_temp.check(public.zalo_fwd_preview('nhap', '') like 'Kính gửi Quý khách CÔNG TY TNHH THƯƠNG MẠI ABC,%125.600.000%', 'xem trước mẫu');
select pg_temp.check(public.zalo_fwd_default_tpl('ky') like '%{so_hd}%', 'lấy mẫu mặc định');
reset role;

-- dọn
delete from public.zalo_outbox; delete from public.zalo_links; delete from public.zalo_chats; delete from public.zalo_shares;
update public.settings set value = value || '{"mode":"off","testers":[],"quiet":{"on":true,"from":21,"to":7}}' where key = 'zalo';
delete from net.calls;
