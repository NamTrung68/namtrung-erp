-- Kiểm thử bản 65: Zalo Bot — liên kết bằng mã, chế độ tắt / thử / thật, lọc loại tin, người tắt / bị chặn, giờ yên lặng,
-- tin đã đọc, trần tháng, thử lại khi lỗi, sự kiện Telegram → nhóm Zalo, quyền
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
-- tin nhắn riêng gửi bot (gói giống webhook Zalo)
create or replace function pg_temp.dm(p_chat text, p_name text, p_text text) returns jsonb language sql as $$
  select public.zalo_inbound(jsonb_build_object('ok', true, 'result', jsonb_build_object('event_name', 'message.text.received',
    'message', jsonb_build_object('from', jsonb_build_object('id', p_chat, 'display_name', p_name, 'is_bot', false),
      'chat', jsonb_build_object('id', p_chat, 'chat_type', 'PRIVATE'), 'text', p_text, 'message_id', 'm1', 'date', 1))))
$$;
create or replace function pg_temp.reply(r jsonb) returns text language sql as $$ select text from public.zalo_outbox where id = (r->>'reply_id')::bigint $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from public.profiles where email = p_email $$;
create or replace function pg_temp.cfg(p jsonb) returns void language sql as $$ update public.settings set value = value || p where key = 'zalo' $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
grant select on public.zalo_outbox to service_role;   -- chỉ để test đọc tin trả lời (hàm máy chủ chỉ dùng RPC)

-- giờ yên lặng tắt cho phần lớn test (chạy giờ nào cũng như nhau)
select pg_temp.cfg('{"quiet":{"on":false,"from":21,"to":7}}');
select pg_temp.check((select value->>'mode' from public.settings where key = 'zalo') = 'off', 'mặc định TẮT');
select pg_temp.check((select command from cron.job where jobname = 'nt_zalo') = 'select app.job_zalo()', 'lịch 1 phút');

-- ===== 1. Liên kết bằng mã =====
select pg_temp.as_user('a@nt.vn'); set role authenticated;
create temp table c1 as select public.zalo_link_code() r; grant select on c1 to service_role;
reset role;
select pg_temp.check((select length(r->>'code') = 6 from c1), 'mã 6 số');
set role service_role;
-- người lạ nhắn bot → hướng dẫn, không liên kết
select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_la', 'Người lạ', 'xin chào')) like '%Tài khoản%Liên kết Zalo%', 'hướng dẫn người chưa liên kết');
-- sai mã
select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_la', 'Người lạ', '000000')) like '❌ Mã không đúng%', 'sai mã');
-- đúng mã (kèm chữ) → liên kết sale A
select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_a', 'Khơi Zalo', 'mã của em: ' || (select r->>'code' from c1))) like '✅ Đã liên kết Zalo với ERP: Sale A%', 'liên kết đúng mã');
reset role;
select pg_temp.check((select chat_id = 'zc_a' and zalo_name = 'Khơi Zalo' and "on" from public.zalo_links where profile_id = pg_temp.uid('a@nt.vn')), 'đã lưu liên kết');
select pg_temp.check(not exists(select 1 from app.zalo_codes where profile_id = pg_temp.uid('a@nt.vn')), 'mã dùng 1 lần');
-- mã hết hạn
select pg_temp.as_user('b@nt.vn'); set role authenticated; create temp table c2 as select public.zalo_link_code() r; grant select on c2 to service_role; reset role;
update app.zalo_codes set expires_at = now() - interval '1 minute' where profile_id = pg_temp.uid('b@nt.vn');
set role service_role;
select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_b', 'B', (select r->>'code' from c2))) like '❌%hết hạn%', 'mã hết hạn');
reset role;
-- Zalo đã gắn với A không gắn được cho B
select pg_temp.as_user('b@nt.vn'); set role authenticated; create temp table c3 as select public.zalo_link_code() r; grant select on c3 to service_role; reset role;
set role service_role;
select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_a', 'Khơi Zalo', (select r->>'code' from c3))) like '⚠️ Zalo này đang liên kết với Sale A%', 'không gắn 1 Zalo cho 2 người');
-- B liên kết Zalo riêng
select pg_temp.dm('zc_b', 'B Zalo', (select r->>'code' from c3));
reset role;
-- khóa sau 5 lần sai mã
set role service_role;
select pg_temp.dm('zc_x', 'X', '111111'); select pg_temp.dm('zc_x', 'X', '111112'); select pg_temp.dm('zc_x', 'X', '111113'); select pg_temp.dm('zc_x', 'X', '111114'); select pg_temp.dm('zc_x', 'X', '111115');
select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_x', 'X', '111116')) like '⛔%', 'khóa đoán mã');
reset role;
-- admin + kế toán liên kết
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated; create temp table c4 as select public.zalo_link_code() r; grant select on c4 to service_role; reset role;
select pg_temp.as_user('kt@nt.vn'); set role authenticated; create temp table c5 as select public.zalo_link_code() r; grant select on c5 to service_role; reset role;
set role service_role; select pg_temp.dm('zc_admin', 'Giám đốc', (select r->>'code' from c4)); select pg_temp.dm('zc_kt', 'KT', (select r->>'code' from c5)); reset role;
select pg_temp.check((select count(*) from public.zalo_links) = 4, '4 người đã liên kết');
-- tin trả lời luôn gửi (kể cả chế độ TẮT), không vào tin người nhận khác
select pg_temp.check((select count(*) from public.zalo_outbox where source <> 'reply') = 0, 'chưa có tin nào ngoài tin trả lời');

-- ===== 2. Chế độ TẮT: thông báo ERP không đi Zalo =====
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Đã có HĐ nháp — xem, gửi khách: PX-1', 'Cty ABC', '#/hd?inv=1');
select pg_temp.check((select count(*) from public.zalo_outbox where source = 'notif') = 0, 'TẮT → không xếp tin');

-- ===== 3. Chế độ THỬ: mọi tin chuyển cho người thử, ghi rõ người nhận thật =====
select pg_temp.cfg(jsonb_build_object('mode', 'test', 'testers', jsonb_build_array(pg_temp.uid('namtrung20266@gmail.com'))));
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Đã có HĐ nháp — xem, gửi khách: PX-2', 'Cty ABC', '#/hd?inv=2');
select pg_temp.check((select count(*) from public.zalo_outbox where source = 'notif' and chat_id = 'zc_a') = 0, 'THỬ → sale không nhận');
select pg_temp.check((select count(*) = 1 and bool_and(is_test) and bool_and(text like '🧪 THỬ NGHIỆM — chạy thật sẽ gửi cho: Sale A%🧾 Đã có HĐ nháp — xem, gửi khách: PX-2%Cty ABC%👉 Mở ERP: https://namtrung68.github.io/namtrung-erp/#/hd?inv=2')
  from public.zalo_outbox where source = 'notif' and chat_id = 'zc_admin' and target = 'Sale A'), 'THỬ → người thử nhận, ghi người nhận thật + link');
-- thông báo sao cho CSKH đang hỗ trợ sale cũng được mô phỏng; người chưa liên kết vẫn được mô phỏng
select pg_temp.check(exists(select 1 from public.zalo_outbox where source = 'notif' and target like '% (chưa liên kết Zalo)' and text like '%[Sale A] Đã có HĐ nháp%'), 'bản sao CSKH');
select app.notify(pg_temp.uid('lead@nt.vn'), 'approval', 'Chờ duyệt giá BG1', null, '#/crm/quotes');
select pg_temp.check((select text like '%Trưởng nhóm L (chưa liên kết Zalo)%' from public.zalo_outbox where source = 'notif' order by id desc limit 1), 'mô phỏng người chưa liên kết');
-- loại không bật → bỏ
select app.notify(pg_temp.uid('a@nt.vn'), 'birthday', 'Sinh nhật', null, null);
select pg_temp.check((select count(*) from public.zalo_outbox where kind = 'birthday') = 0, 'loại không bật');
-- gọi hàm máy chủ gửi ngay
select pg_temp.check(exists(select 1 from net.calls where url like '%/functions/v1/zalo' and body ? 'id'), 'gọi hàm máy chủ zalo');

-- ===== 4. Chạy THẬT =====
select pg_temp.cfg('{"mode":"live"}');
delete from public.zalo_outbox where source = 'notif';
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Đã có HĐ nháp — xem, gửi khách: PX-3', 'Cty ABC', '#/hd?inv=3');
select pg_temp.check((select count(*) = 1 and bool_and(not is_test) and bool_and(target = 'Sale A') from public.zalo_outbox where source = 'notif' and chat_id = 'zc_a'), 'THẬT → gửi đúng sale');
select pg_temp.check((select count(*) from public.zalo_outbox where source = 'notif' and chat_id <> 'zc_a') = 0, 'THẬT → không gửi ai khác');
-- người chưa liên kết → không gửi
select app.notify(pg_temp.uid('lead@nt.vn'), 'approval', 'Chờ duyệt giá BG2', null, null);
select pg_temp.check((select count(*) from public.zalo_outbox where source = 'notif' and recipient_id = pg_temp.uid('lead@nt.vn')) = 0, 'chưa liên kết → bỏ');
-- người tự tắt / chọn không nhận loại / Admin chặn
select pg_temp.as_user('a@nt.vn'); set role authenticated; select public.zalo_set_my(false); reset role;
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin khi tắt', null, null);
select pg_temp.as_user('a@nt.vn'); set role authenticated; select public.zalo_set_my(true, '{quote}'); reset role;
select app.notify(pg_temp.uid('a@nt.vn'), 'quote', 'Tin loại đã tắt', null, null);
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated; select public.zalo_admin_block(pg_temp.uid('a@nt.vn'), true); reset role;
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin khi bị chặn', null, null);
select pg_temp.check((select count(*) from public.zalo_outbox where text like '%Tin khi%' or text like '%Tin loại%') = 0, 'tắt / bỏ loại / bị chặn → không gửi');
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated; select public.zalo_admin_block(pg_temp.uid('a@nt.vn'), false); reset role;
-- người dùng nhắn TẮT / BẬT cho bot
set role service_role; select pg_temp.check(pg_temp.reply(pg_temp.dm('zc_a', 'Khơi Zalo', 'Tắt')) like '🔕%', 'nhắn TẮT'); reset role;
select pg_temp.check((select not "on" from public.zalo_links where chat_id = 'zc_a'), 'đã tắt qua Zalo');
set role service_role; select pg_temp.dm('zc_a', 'Khơi Zalo', 'bật'); reset role;
select pg_temp.check((select "on" from public.zalo_links where chat_id = 'zc_a'), 'đã bật qua Zalo');
-- lỗi Zalo không chặn thông báo ERP
select pg_temp.check((select count(*) from public.notifications where title = 'Tin khi bị chặn') = 1, 'thông báo ERP vẫn có');

-- ===== 5. Máy chủ nhận tin, gửi, thử lại =====
create temp table o1 as select id from public.zalo_outbox where source = 'notif' and chat_id = 'zc_a' order by id desc limit 1;
grant select on o1 to service_role;
set role service_role;
select pg_temp.check((public.zalo_claim((select id from o1))->>'chat_id') = 'zc_a', 'nhận tin để gửi');
select pg_temp.check(public.zalo_claim((select id from o1)) is null, 'không gửi 2 lần');
select public.zalo_result((select id from o1), false, 'mạng lỗi');
reset role;
select pg_temp.check((select status = 'cho' and attempts = 1 and send_after > now() from public.zalo_outbox where id = (select id from o1)), 'lỗi → hẹn thử lại');
update public.zalo_outbox set send_after = now() where id = (select id from o1);
set role service_role;
select public.zalo_claim((select id from o1)); select public.zalo_result((select id from o1), false, 'lỗi 2');
reset role; update public.zalo_outbox set send_after = now() where id = (select id from o1); set role service_role;
select public.zalo_claim((select id from o1)); select public.zalo_result((select id from o1), false, 'lỗi 3');
reset role;
select pg_temp.check((select status from public.zalo_outbox where id = (select id from o1)) = 'loi', '3 lần lỗi → lỗi hẳn');
-- gửi được
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin gửi được', null, null);
create temp table o2 as select id from public.zalo_outbox where text like '%Tin gửi được%'; grant select on o2 to service_role;
set role service_role; select public.zalo_claim((select id from o2)); select public.zalo_result((select id from o2), true, null, 'zm1'); reset role;
select pg_temp.check((select status = 'da_gui' and zalo_msg_id = 'zm1' from public.zalo_outbox where id = (select id from o2)), 'đã gửi');
select pg_temp.check((select last_ok_at is not null and fails = 0 from public.zalo_links where chat_id = 'zc_a'), 'cập nhật lần gửi được');
-- tin treo quá 10 phút → lỗi, không gửi lại
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin treo', null, null);
update public.zalo_outbox set status = 'dang_gui', claimed_at = now() - interval '11 minutes' where text like '%Tin treo%';
select app.job_zalo();
select pg_temp.check((select status from public.zalo_outbox where text like '%Tin treo%') = 'loi', 'tin treo → lỗi');

-- ===== 6. Giờ yên lặng + tin đã đọc =====
select pg_temp.cfg(jsonb_build_object('quiet', jsonb_build_object('on', true, 'from', extract(hour from now() at time zone 'Asia/Ho_Chi_Minh')::int,
  'to', (extract(hour from now() at time zone 'Asia/Ho_Chi_Minh')::int + 2) % 24)));
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin ban đêm', null, null);
select pg_temp.check((select send_after > now() + interval '30 minutes' from public.zalo_outbox where text like '%Tin ban đêm%'), 'giờ yên lặng → hẹn sáng');
select pg_temp.check(not exists(select 1 from net.calls c join public.zalo_outbox o on o.text like '%Tin ban đêm%' where (c.body->>'id')::bigint = o.id), 'không gửi ngay trong giờ yên lặng');
-- đến giờ, người nhận đã đọc trên ERP → bỏ
update public.notifications set read_at = now() where title = 'Tin ban đêm';
update public.zalo_outbox set send_after = now() where text like '%Tin ban đêm%';
create temp table o3 as select id from public.zalo_outbox where text like '%Tin ban đêm%'; grant select on o3 to service_role;
set role service_role; select pg_temp.check(public.zalo_claim((select id from o3)) is null, 'đã đọc → không gửi'); reset role;
select pg_temp.check((select status = 'bo_qua' and error like '%đã xem%' from public.zalo_outbox where id = (select id from o3)), 'ghi lý do bỏ');
select pg_temp.cfg('{"quiet":{"on":false,"from":21,"to":7}}');

-- ===== 7. Trần tin / tháng + đổi chế độ trước giờ gửi =====
select pg_temp.cfg('{"cap":1}');
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin vượt trần', null, null);
create temp table o4 as select id from public.zalo_outbox where text like '%Tin vượt trần%'; grant select on o4 to service_role;
set role service_role; select pg_temp.check(public.zalo_claim((select id from o4)) is null, 'chạm trần → không gửi'); reset role;
select pg_temp.check((select error like 'Đã chạm trần%' from public.zalo_outbox where id = (select id from o4)), 'lý do chạm trần');
select pg_temp.cfg('{"cap":2800}');
select app.notify(pg_temp.uid('a@nt.vn'), 'acc', 'Tin rồi tắt', null, null);
select pg_temp.cfg('{"mode":"off"}');
create temp table o5 as select id from public.zalo_outbox where text like '%Tin rồi tắt%'; grant select on o5 to service_role;
set role service_role; select pg_temp.check(public.zalo_claim((select id from o5)) is null, 'tắt trước giờ gửi → bỏ'); reset role;
-- tin thử của chính mình gửi được cả khi TẮT
select pg_temp.as_user('a@nt.vn'); set role authenticated; select public.zalo_test_me(); reset role;
create temp table o6 as select id from public.zalo_outbox where source = 'test' order by id desc limit 1; grant select on o6 to service_role;
set role service_role; select pg_temp.check((public.zalo_claim((select id from o6))->>'chat_id') = 'zc_a', 'gửi thử khi TẮT'); reset role;

-- ===== 8. Sự kiện Telegram → nhóm Zalo =====
set role service_role;
select pg_temp.check(pg_temp.reply(public.zalo_inbound(jsonb_build_object('event_name', 'message.text.received', 'message', jsonb_build_object(
  'from', jsonb_build_object('id', 'u9', 'display_name', 'Giám đốc'), 'chat', jsonb_build_object('id', 'grp_bgd', 'chat_type', 'GROUP'), 'text', '@bot dang ky')))) like '✅ ERP Nam Trung đã ghi nhận nhóm%', 'ghi nhận nhóm');
reset role;
select pg_temp.check((select not "on" and chat_type = 'GROUP' from public.zalo_chats where chat_id = 'grp_bgd'), 'nhóm mới mặc định tắt');
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select public.zalo_chat_set('grp_bgd', 'Ban giám đốc', true, '{quote_won,daily_summary}');
reset role;
select pg_temp.cfg('{"mode":"live"}');
select app.telegram('quote_won', '🟢 <b>Chốt đơn</b> MD1 · A &amp; B &lt;x&gt;');
select app.telegram('ticket', 'Ticket mới');
select pg_temp.check((select count(*) = 1 and bool_and(text = '🟢 Chốt đơn MD1 · A & B <x>') and bool_and(target = 'Ban giám đốc') from public.zalo_outbox where chat_id = 'grp_bgd' and source = 'event'), 'sự kiện → nhóm, bỏ HTML, chỉ sự kiện đã chọn');
-- chế độ THỬ: sự kiện nhóm cũng chuyển cho người thử
select pg_temp.cfg('{"mode":"test"}');
select app.telegram('daily_summary', 'Tóm tắt sáng');
select pg_temp.check((select chat_id = 'zc_admin' and text like '🧪%Ban giám đốc%Tóm tắt sáng' from public.zalo_outbox where kind = 'daily_summary'), 'THỬ: sự kiện nhóm → người thử');
select pg_temp.cfg('{"mode":"off"}');

-- ===== 9. Quyền =====
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.check((select count(*) from public.zalo_links) = 1, 'sale chỉ thấy liên kết của mình');
select pg_temp.check((select count(*) from public.zalo_chats) = 0, 'sale không thấy danh sách chat');
select pg_temp.check((select bool_and(recipient_id = auth.uid() and not is_test) from public.zalo_outbox), 'sale chỉ thấy tin của mình');
select pg_temp.err($$select public.zalo_claim(1)$$, 'permission denied');
select pg_temp.err($$select public.zalo_inbound('{}')$$, 'permission denied');
select pg_temp.err($$select public.zalo_server_cfg()$$, 'permission denied');
select pg_temp.err($$select public.zalo_unlink(pg_temp.uid('b@nt.vn'))$$, 'Chỉ Admin');
select pg_temp.err($$select public.zalo_chat_set('grp_bgd', 'x', true, '{}')$$, 'Chỉ Admin');
select pg_temp.err($$select public.zalo_stats()$$, 'Chỉ Admin');
select pg_temp.err($$select public.set_setting('zalo', '{"mode":"live"}')$$, 'Không có quyền');
select pg_temp.err($$select public.set_secret('zalo_bot_token', 'x')$$, 'Chỉ Admin');
select pg_temp.err($$insert into public.zalo_links(profile_id, chat_id) values (auth.uid(), 'fake')$$, 'permission denied');
reset role;
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select public.set_secret('zalo_bot_token', '123:abc');
select pg_temp.check((select (public.zalo_stats()->'unlinked') @> jsonb_build_array(jsonb_build_object('name', 'Trưởng nhóm L'))), 'thống kê người chưa liên kết');
select public.zalo_unlink(pg_temp.uid('b@nt.vn'));
reset role;
select pg_temp.check(not exists(select 1 from public.zalo_links where profile_id = pg_temp.uid('b@nt.vn')), 'Admin hủy liên kết');
set role service_role; select pg_temp.check((public.zalo_server_cfg()->>'token') = '123:abc' and length(public.zalo_server_cfg()->>'webhook_secret') = 48, 'máy chủ đọc được token'); reset role;

-- dọn
delete from public.zalo_outbox; delete from public.zalo_links; delete from public.zalo_chats; delete from app.zalo_codes;
select pg_temp.cfg('{"mode":"off","testers":[],"quiet":{"on":true,"from":21,"to":7}}');
delete from net.calls;
