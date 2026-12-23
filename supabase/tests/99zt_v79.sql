-- Kiểm thử bản 79: xin phép năm sang năm sau — phép tồn tự chuyển, cộng phép đến tháng nghỉ, đơn vắt 2 năm. Giả lập ngày hệ thống, rollback cuối file
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm not ilike '%' || p_like || '%' then raise exception 'FAIL: lỗi khác mong đợi [%] <> [%]', sqlerrm, p_like; end if; return; end;
  raise exception 'FAIL: phải báo lỗi [%]', p_like;
end $$;

begin;
create or replace function app.vn_today() returns date language sql stable as $$ select coalesce(nullif(current_setting('test.today', true), ''), '2026-12-23')::date $$;
select set_config('test.today', '2026-12-23', true);
delete from public.leave_requests where profile_id = (select id from public.profiles where email = 'b@nt.vn');
delete from public.leave_entitlements where profile_id = (select id from public.profiles where email = 'b@nt.vn');
delete from public.holidays where day between '2026-12-01' and '2027-12-31';
update public.profiles set hire_date = '2026-01-01', work_schedule = 'office' where email = 'b@nt.vn';
create or replace function pg_temp.b(p_year int default null, p_s date default null, p_e date default null) returns jsonb language sql as $$ select public.leave_balance((select id from public.profiles where email = 'b@nt.vn'), p_year, p_s, p_e) $$;
create or replace function pg_temp.av(p_year int, p_s date default null, p_e date default null) returns numeric language sql as $$ select (pg_temp.b(p_year, p_s, p_e)->>'available')::numeric $$;
create or replace function pg_temp.don(p_s date, p_e date, p_part text default 'full') returns void language sql as $$
  insert into public.leave_requests(leave_type, start_date, end_date, part) values ('phep_nam', p_s, p_e, p_part) $$;
create or replace function pg_temp.duyet() returns void language sql security definer as $$ update public.leave_requests set status = 'da_duyet' where profile_id = (select id from public.profiles where email = 'b@nt.vn') and status = 'cho_duyet' $$;
grant execute on all functions in schema pg_temp to authenticated;

-- 0) Chưa có sổ 2026 → không tự chuyển (không biết đã nghỉ bao nhiêu)
select pg_temp.as_user('b@nt.vn');
select pg_temp.check((pg_temp.b(2027)->>'carried')::numeric = 0, 'chưa nhập sổ 2026 → không chuyển');

-- 1) Đúng ca báo lỗi: 2026 được 12, đã dùng 10,5 → còn 1,5; xin sáng 04/01/2027
insert into public.leave_entitlements(profile_id, year, entitled, carried, used_before) select id, 2026, 12, 0, 10.5 from public.profiles where email = 'b@nt.vn';
set role authenticated;
select pg_temp.check((pg_temp.b()->>'balance')::numeric = 1.5 and pg_temp.av(2026) = 1.5, '2026 còn 1,5');
select pg_temp.check((select (b->>'carried')::numeric = 1.5 and (b->>'accrued')::numeric = 1 and (b->>'available')::numeric = 2.5 and (b->>'carry_auto')::boolean from pg_temp.b(2027, '2027-01-04', '2027-01-04') b), 'xin 04/01/2027: tồn 1,5 + tháng 1 = 2,5');
select pg_temp.don('2027-01-04', '2027-01-04', 'am');
select pg_temp.check(pg_temp.av(2027, '2027-01-05', '2027-01-05') = 2, 'đơn chờ duyệt trừ vào phép xin được');
select pg_temp.err($$select pg_temp.don('2027-01-05', '2027-01-07')$$, 'Phép năm còn 2 ngày (tính cho năm 2027), không đủ cho 3 ngày');

-- 2) Đơn đầu 2027 dùng hết phép tồn → 2026 không dùng lại phần đó
select pg_temp.don('2027-01-05', '2027-01-06');
select pg_temp.check(pg_temp.av(2027, '2027-01-07', '2027-01-07') = 0, 'hết phép tháng 1/2027');
select pg_temp.check(pg_temp.av(2026) = 0 and (pg_temp.b(2026)->>'balance')::numeric = 1.5, 'phép tồn đã đặt cho 2027 → 2026 không xin thêm được');
select pg_temp.err($$select pg_temp.don('2026-12-28', '2026-12-28')$$, 'Phép năm còn 0 ngày');
reset role; delete from public.leave_requests where profile_id = (select id from public.profiles where email = 'b@nt.vn');

-- 3) Nghỉ thêm trong 2026 → phép tồn tự giảm
set role authenticated;
select pg_temp.don('2026-12-28', '2026-12-28'); select pg_temp.duyet();
select pg_temp.check((pg_temp.b(2027)->>'carried')::numeric = 0.5, 'nghỉ thêm 1 ngày năm cũ → tồn còn 0,5');

-- 4) Đặt trước cho tháng 6 → không làm âm các tháng trước, và tháng trước không xin lấn
reset role; delete from public.leave_requests where profile_id = (select id from public.profiles where email = 'b@nt.vn');
set role authenticated;
select pg_temp.check(pg_temp.av(2027, '2027-06-14', '2027-06-14') = 7.5, 'tháng 6: 6 + tồn 1,5');
select pg_temp.don('2027-06-14', '2027-06-18'); select pg_temp.duyet();
select set_config('test.today', '2027-01-10', true);
select pg_temp.check((select (b->>'balance')::numeric = 2.5 and (b->>'used')::numeric = 0 and (b->>'booked')::numeric = 5 from pg_temp.b() b), 'tháng 1/2027 hiện 2,5; đơn tháng 6 là đã đặt trước');
select pg_temp.check(pg_temp.av(2027, '2027-06-21', '2027-06-21') = 2.5 and pg_temp.av(2027, '2027-01-12', '2027-01-12') = 2.5, 'còn xin được đã trừ đơn tháng 6');
-- 5) Phép tồn hết hạn 30/06
select pg_temp.check(pg_temp.av(2027, '2027-07-05', '2027-07-05') = 3.5, 'tháng 7: 7 + tồn 1,5 (đã dùng trước 30/06) − 5');
reset role; delete from public.leave_requests where profile_id = (select id from public.profiles where email = 'b@nt.vn'); set role authenticated;
select pg_temp.check(pg_temp.av(2027, '2027-07-05', '2027-07-05') = 7, 'không dùng trước 30/06 → phép tồn hết hạn');

-- 6) Đơn vắt 2 năm: 30/12 (T4) – 05/01 (T3); 01/01 là lễ. 2026: 2 ngày; 2027: thứ 7 (0,5) + T2 + T3 = 2,5
select set_config('test.today', '2026-12-23', true);
reset role; insert into public.holidays(day, name, paid) values ('2027-01-01', 'Tết Dương lịch', true);
update public.leave_entitlements set used_before = 8 where profile_id = (select id from public.profiles where email = 'b@nt.vn');
set role authenticated;
select pg_temp.don('2026-12-30', '2027-01-05');
select pg_temp.check((select days = 4.5 from public.leave_requests where start_date = '2026-12-30' and leave_type = 'phep_nam' and profile_id = auth.uid()), 'tổng 4,5 ngày, trừ lễ');
select pg_temp.duyet();
select pg_temp.check((select (b->>'used')::numeric = 10 and (b->>'balance')::numeric = 2 from pg_temp.b(2026) b), '2026 chỉ trừ 2 ngày');
select pg_temp.check((select (b->>'used_year')::numeric = 2.5 and (b->>'carried')::numeric = 2 from pg_temp.b(2027) b), '2027 trừ 2,5 ngày, tồn 2');
reset role; delete from public.leave_requests where profile_id = (select id from public.profiles where email = 'b@nt.vn');
update public.leave_entitlements set used_before = 10.5 where profile_id = (select id from public.profiles where email = 'b@nt.vn');
set role authenticated;
select pg_temp.err($$select pg_temp.don('2026-12-31', '2027-01-05')$$, 'tính cho năm 2027');   -- 2026 dùng 1 trong 1,5 → sang 2027 còn 0,5 + 1 < 2,5

select pg_temp.err($$select pg_temp.don('2028-01-04', '2028-01-04')$$, 'đến hết năm 2027');

-- 7) HCNS nhập tay thắng tự chuyển; để trống = tự chuyển
reset role;
insert into public.leave_entitlements(profile_id, year, entitled, carried, used_before) select id, 2027, 14, null, 0 from public.profiles where email = 'b@nt.vn';
select pg_temp.check((select (b->>'carried')::numeric = 1.5 and (b->>'entitled')::numeric = 14 from pg_temp.b(2027) b), 'tồn để trống → tự chuyển');
update public.leave_entitlements set carried = 0 where year = 2027 and profile_id = (select id from public.profiles where email = 'b@nt.vn');
select pg_temp.check((select (b->>'carried')::numeric = 0 and not (b->>'carry_auto')::boolean from pg_temp.b(2027) b), 'HCNS nhập 0 → không chuyển');

-- 8) Sửa loại đơn sang phép năm cũng kiểm theo năm của ngày nghỉ; hàm nội bộ không gọi được từ ngoài
delete from public.leave_entitlements where year = 2027 and profile_id = (select id from public.profiles where email = 'b@nt.vn');
insert into public.leave_requests(id, leave_type, start_date, end_date) values ('00000000-0000-0000-0079-0000000000a1', 'khong_luong', '2027-01-04', '2027-01-05'), ('00000000-0000-0000-0079-0000000000a2', 'khong_luong', '2027-01-06', '2027-01-07');
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select public.leave_change_type('00000000-0000-0000-0079-0000000000a1', 'phep_nam');
select pg_temp.err($$select public.leave_change_type('00000000-0000-0000-0079-0000000000a2', 'phep_nam')$$, 'Phép năm còn 0,5 ngày');
select pg_temp.err($$select app.leave_carry(auth.uid(), 2027, false)$$, 'permission denied');
reset role;
rollback;
select 'V79 TESTS PASSED' as result;
