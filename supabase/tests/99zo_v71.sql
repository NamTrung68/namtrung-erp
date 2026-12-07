-- Kiểm thử bản 71: đơn xác nhận công admin tạo hộ thay giờ chấm thật (ca Kiều Trang 21/11: chấm vào thật 11:25, admin chốt 08:00–12:05)
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from public.profiles where email = p_email $$;
grant execute on all functions in schema pg_temp to authenticated;

create or replace function app.vn_today() returns date language sql stable as $$ select date '2026-12-08' $$;
delete from public.holidays where day = '2026-11-21';
delete from public.payroll_periods where month = '2026-11-01';
update public.profiles set work_schedule = 'office', hire_date = '2026-01-01' where email in ('a@nt.vn', 'b@nt.vn');
delete from public.attendance_events where work_date = '2026-11-21' and profile_id in (pg_temp.uid('a@nt.vn'), pg_temp.uid('b@nt.vn'));
delete from public.attendance_requests where work_date = '2026-11-21' and profile_id in (pg_temp.uid('a@nt.vn'), pg_temp.uid('b@nt.vn'));
-- 21/11/2026 là thứ 7 (nửa ngày, kết thúc 12:00): cả A và B chấm vào thật 11:25
insert into public.attendance_events(profile_id, kind, at, work_date, status)
  select id, 'in', (date '2026-11-21' + time '11:25') at time zone 'Asia/Ho_Chi_Minh', '2026-11-21', 'valid' from public.profiles where email in ('a@nt.vn', 'b@nt.vn');
select pg_temp.check((app.day_info(pg_temp.uid('b@nt.vn'), 'office', '2026-01-01', '2026-11-21')->>'late')::int = 205, 'trước khi sửa: đi muộn 205 phút');

-- B: admin tạo hộ xác nhận công 08:00–12:05 → thay giờ chấm thật → không muộn
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
insert into public.attendance_requests(profile_id, kind, work_date, reason, confirm_in, confirm_out)
  values (pg_temp.uid('b@nt.vn'), 'xac_nhan_cong', '2026-11-21', 'Xác nhận chấm công ngày 21.11', '08:00', '12:05');
reset role; select pg_temp.as_user('');
select pg_temp.check((select override from public.attendance_requests where profile_id = pg_temp.uid('b@nt.vn') and work_date = '2026-11-21'), 'đơn admin tạo hộ được đánh dấu override');
select pg_temp.check((app.day_info(pg_temp.uid('b@nt.vn'), 'office', '2026-01-01', '2026-11-21')->>'late')::int = 0, 'admin chốt 08:00–12:05 → không còn đi muộn');
select pg_temp.check((app.day_info(pg_temp.uid('b@nt.vn'), 'office', '2026-01-01', '2026-11-21')->>'worked')::numeric = 0.5, 'đủ công nửa ngày thứ 7');

-- A: tự gửi xác nhận công, cố bật override → không được; quản lý duyệt → giữ cách tính cũ (lần chấm thật vẫn tính)
select pg_temp.as_user('a@nt.vn'); set role authenticated;
insert into public.attendance_requests(id, kind, work_date, reason, override) values ('00000000-0000-0000-0071-0000000000a1', 'xac_nhan_cong', app.vn_today() - 1, 'Tự gửi thử override', true);
reset role; select pg_temp.as_user('');
select pg_temp.check((select not override from public.attendance_requests where id = '00000000-0000-0000-0071-0000000000a1'), 'nhân sự không tự bật override');
update public.attendance_requests set work_date = '2026-11-21', status = 'da_duyet', confirm_in = '08:00', confirm_out = '12:05' where id = '00000000-0000-0000-0071-0000000000a1';
select pg_temp.check((app.day_info(pg_temp.uid('a@nt.vn'), 'office', '2026-01-01', '2026-11-21')->>'late')::int = 205, 'đơn thường: giữ cách tính cũ (lần chấm thật được ưu tiên)');
create or replace function app.vn_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;
\echo '== Bản 71 OK'
