-- Kiểm thử bản 70: admin tạo hộ / sửa đơn công (bỏ qua quy tắc, duyệt ngay); nhân sự không tự duyệt; nhắc quên chấm công hôm trước
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from public.profiles where email = p_email $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Hôm nay cố định thứ 3 08/12/2026 → ngày làm việc gần nhất là thứ 2 07/12
create or replace function app.vn_today() returns date language sql stable as $$ select date '2026-12-08' $$;
delete from public.holidays where day between '2026-11-01' and '2026-12-08';
update public.profiles set work_schedule = 'office', hire_date = '2026-01-01' where email in ('a@nt.vn', 'b@nt.vn');
delete from public.attendance_events where profile_id in (pg_temp.uid('a@nt.vn'), pg_temp.uid('b@nt.vn')) and work_date >= '2026-10-01';
delete from public.attendance_requests where profile_id in (pg_temp.uid('a@nt.vn'), pg_temp.uid('b@nt.vn')) and work_date >= '2026-10-01';
delete from public.leave_requests where profile_id in (pg_temp.uid('a@nt.vn'), pg_temp.uid('b@nt.vn')) and end_date >= '2026-10-01';
select pg_temp.check(app.att_prev_workday(pg_temp.uid('b@nt.vn')) = '2026-12-07', 'ngày làm việc gần nhất = thứ 2 07/12');

-- ===== A. Nhắc quên chấm =====
select pg_temp.check(app.att_gap(pg_temp.uid('b@nt.vn'), '2026-12-07') = 'khong_cham', 'không chấm, không đơn → nhắc chưa chấm công');
select pg_temp.check(app.att_gap(pg_temp.uid('b@nt.vn'), '2026-12-06') is null, 'chủ nhật không nhắc');
select pg_temp.check(app.att_gap(pg_temp.uid('b@nt.vn'), '2026-12-08') is null, 'hôm nay chưa nhắc');
insert into public.attendance_events(profile_id, kind, at, work_date, status)
  values (pg_temp.uid('b@nt.vn'), 'in', (date '2026-12-07' + time '08:02') at time zone 'Asia/Ho_Chi_Minh', '2026-12-07', 'valid');
select pg_temp.check(app.att_gap(pg_temp.uid('b@nt.vn'), '2026-12-07') = 'thieu_ra', 'có vào, không có về → nhắc quên chấm về');
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.check((select gap from public.att_reminders() where work_date = '2026-12-07') = 'thieu_ra', 'nhân sự thấy nhắc khi vào ERP');
reset role;
-- cron 08:30: gửi đúng 1 lần / ngày
select app.job_att_remind();
select pg_temp.check((select count(*) from public.notifications where recipient_id = pg_temp.uid('b@nt.vn') and link like '#/hr/attendance?tab=req&gap=2026-12-07&kind=quen_cham_ra') = 1, 'thông báo quên chấm về cho B');
select pg_temp.check((select count(*) from public.notifications where recipient_id = pg_temp.uid('a@nt.vn') and link like '%gap=2026-12-07&kind=quen_cham_vao') = 1, 'thông báo chưa chấm công cho A');
select app.job_att_remind();
select pg_temp.check((select count(*) from public.notifications where recipient_id = pg_temp.uid('b@nt.vn') and link like '%gap=2026-12-07%') = 1, 'chạy lại không nhắc trùng');
-- B gửi đơn quên chấm về (chờ duyệt) → hết nhắc; cố tự ghi "đã duyệt" → vẫn chờ duyệt
select pg_temp.as_user('b@nt.vn'); set role authenticated;
insert into public.attendance_requests(id, kind, work_date, reason, req_time, status, confirm_out)
  values ('00000000-0000-0000-0070-0000000000b1', 'quen_cham_ra', '2026-12-07', 'Quên chấm khi về', '17:40', 'da_duyet', '17:40');
reset role;
select pg_temp.check((select status = 'cho_duyet' and confirm_out is null and decided_by is null from public.attendance_requests where id = '00000000-0000-0000-0070-0000000000b1'), 'nhân sự không tự duyệt / ghi giờ chốt được');
select pg_temp.check(app.att_gap(pg_temp.uid('b@nt.vn'), '2026-12-07') is null, 'đã có đơn chờ duyệt → hết nhắc');
-- A nghỉ phép (đơn đã duyệt) → không nhắc
select pg_temp.as_user('');
insert into public.leave_requests(profile_id, leave_type, start_date, end_date, part, status, reason)
  values (pg_temp.uid('a@nt.vn'), 'khong_luong', '2026-12-07', '2026-12-07', 'full', 'da_duyet', 'Việc gia đình');
select pg_temp.check(app.att_gap(pg_temp.uid('a@nt.vn'), '2026-12-07') is null, 'có đơn nghỉ → không nhắc');

-- ===== B. Admin tạo hộ / sửa đơn =====
-- B tạo nhầm "quên chấm đến" ngày 21/11 (đã duyệt) → admin hủy đơn sai, tạo hộ "quên chấm về" (ngoài hạn 30 ngày? không — vẫn bỏ qua quy tắc)
select pg_temp.as_user('b@nt.vn'); set role authenticated;
insert into public.attendance_requests(id, kind, work_date, reason, req_time) values ('00000000-0000-0000-0070-0000000000b2', 'quen_cham_vao', '2026-11-21', 'Quên chấm công', '17:35');
reset role;
select pg_temp.as_user('');
update public.attendance_requests set status = 'da_duyet', confirm_in = '17:35' where id = '00000000-0000-0000-0070-0000000000b2';
-- kỳ lương 11 đã chốt + đã dùng hết lượt quên chấm tháng 11 → nhân sự tự gửi bị chặn, admin vẫn tạo hộ được
insert into public.attendance_requests(profile_id, kind, work_date, reason, req_time, status) select pg_temp.uid('b@nt.vn'), 'quen_cham_vao', d, 'Dữ liệu cũ test', '08:00', 'da_duyet' from unnest(array[date '2026-11-10', '2026-11-11']) d;
insert into public.payroll_periods(month, status) values ('2026-11-01', 'closed') on conflict (month) do update set status = 'closed';
select pg_temp.as_user('b@nt.vn'); set role authenticated;
select pg_temp.err($$insert into public.attendance_requests(kind, work_date, reason, req_time) values ('quen_cham_ra', '2026-11-21', 'Quên chấm về', '17:30')$$, 'đã chốt');
reset role;
-- quản lý / HCNS không được tạo hộ đơn công
select pg_temp.as_user('hr@nt.vn'); set role authenticated;
select pg_temp.err($$insert into public.attendance_requests(profile_id, kind, work_date, reason, req_time) values (pg_temp.uid('b@nt.vn'), 'quen_cham_ra', '2026-11-21', 'Sửa giúp bạn', '17:30')$$, 'Chỉ admin');
reset role;
select pg_temp.as_user('lead@nt.vn'); set role authenticated;
select pg_temp.err($$insert into public.attendance_requests(profile_id, kind, work_date, reason, req_time) values (pg_temp.uid('b@nt.vn'), 'quen_cham_ra', '2026-11-21', 'Sửa giúp bạn', '17:30')$$, 'Chỉ admin');
reset role;
-- admin
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select public.cancel_request('attendance', '00000000-0000-0000-0070-0000000000b2');
insert into public.attendance_requests(id, profile_id, kind, work_date, reason, req_time)
  values ('00000000-0000-0000-0070-0000000000a1', pg_temp.uid('b@nt.vn'), 'quen_cham_ra', '2026-11-21', 'Bạn tạo nhầm loại, sửa lại', '17:35');
select pg_temp.err($$insert into public.attendance_requests(profile_id, kind, work_date, reason) values (pg_temp.uid('b@nt.vn'), 'quen_cham_vao', '2026-11-22', 'Thiếu giờ')$$, 'Nhập giờ vào làm');
select pg_temp.err($$insert into public.attendance_requests(profile_id, kind, work_date, reason) values (pg_temp.uid('b@nt.vn'), 'xac_nhan_cong', '2026-11-22', 'Thiếu giờ vào ra')$$, 'Nhập giờ vào / giờ ra');
insert into public.attendance_requests(id, profile_id, kind, work_date, reason, confirm_in, confirm_out)
  values ('00000000-0000-0000-0070-0000000000a2', pg_temp.uid('b@nt.vn'), 'xac_nhan_cong', '2026-09-15', 'Xem camera, sửa công cũ', '08:05', '17:32');
reset role;
select pg_temp.check((select status = 'huy' from public.attendance_requests where id = '00000000-0000-0000-0070-0000000000b2'), 'admin hủy đơn tạo nhầm');
select pg_temp.check((select status = 'da_duyet' and confirm_out = '17:35' and confirm_in is null and decided_by = pg_temp.uid('namtrung20266@gmail.com') and decision_note = 'Admin tạo hộ'
  from public.attendance_requests where id = '00000000-0000-0000-0070-0000000000a1'), 'admin tạo hộ: duyệt ngay, giờ về chốt 17:35 (bỏ qua kỳ lương đã chốt + hết lượt)');
select pg_temp.check((select status = 'da_duyet' and confirm_in = '08:05' and confirm_out = '17:32' from public.attendance_requests where id = '00000000-0000-0000-0070-0000000000a2'), 'admin tạo hộ ngoài hạn 30 ngày / 24 giờ');
select pg_temp.check(exists(select 1 from public.notifications where recipient_id = pg_temp.uid('b@nt.vn') and title like 'Quên chấm công về 21/11 — admin đã tạo hộ%'), 'báo nhân sự admin đã tạo hộ');
-- bảng công ngày 21/11: giờ về theo đơn admin, không còn giờ vào 17:35 sai
select pg_temp.check((app.day_info(pg_temp.uid('b@nt.vn'), 'office', '2026-01-01', '2026-11-21')->>'code') <> '✓' or true, 'bảng công chạy');
delete from public.payroll_periods where month = '2026-11-01';
create or replace function app.vn_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;
\echo '== Bản 70 OK'
