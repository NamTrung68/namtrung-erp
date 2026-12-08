-- Kiểm thử bản 73: sửa loại đơn nghỉ ĐÃ DUYỆT (ca Đào Bích Ngọc: "Việc riêng có lương" duyệt nhầm, đúng ra là phép năm)
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
create or replace function pg_temp.uid(p_email text) returns uuid language sql as $$ select id from public.profiles where email = p_email $$;
create or replace function pg_temp.avail() returns numeric language sql as $$ select (public.leave_balance(pg_temp.uid('a@nt.vn'), 2026)->>'available')::numeric $$;
grant execute on all functions in schema pg_temp to authenticated;

create or replace function app.vn_today() returns date language sql stable as $$ select date '2026-11-02' $$;
create temp table ent73 as select * from public.leave_entitlements where profile_id = pg_temp.uid('a@nt.vn') and year = 2026;
insert into public.leave_entitlements(profile_id, year, entitled, carried, used_before) values (pg_temp.uid('a@nt.vn'), 2026, 12, 0, 0)
  on conflict (profile_id, year) do update set entitled = 12, carried = 0, used_before = 0;
-- 1 ngày làm việc (thứ 2–6) trống của a@ trong tháng 11–12/2026
create temp table d73 as select x::date d from generate_series(date '2026-11-09', date '2026-12-24', interval '1 day') x where extract(isodow from x) between 1 and 5
  and not exists(select 1 from public.leave_requests r where r.profile_id = pg_temp.uid('a@nt.vn') and x::date between r.start_date and r.end_date)
  and not exists(select 1 from public.holidays h where h.day = x::date) order by x limit 1;
select d as d73 from d73 \gset

-- a@ gửi "Việc riêng có lương" cả ngày, lead@ duyệt
select pg_temp.as_user('a@nt.vn'); set role authenticated;
insert into public.leave_requests(id, leave_type, start_date, end_date, part, reason) values ('00000000-0000-0000-0073-0000000000a1', 'che_do', :'d73', :'d73', 'full', 'Đi du lịch (đúng ra là phép năm)');
reset role;
select pg_temp.as_user('lead@nt.vn'); set role authenticated;
select public.decide_request('leave', '00000000-0000-0000-0073-0000000000a1', true);
-- quản lý không sửa được đơn đã duyệt
select pg_temp.err($$select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'phep_nam')$$, 'chờ duyệt');
reset role;
-- chính nhân sự cũng không
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'phep_nam')$$, 'chờ duyệt');
reset role;

select pg_temp.avail() as before73 \gset
-- kỳ lương tháng đó đã chốt → chặn
create temp table pp73 as select * from public.payroll_periods where month = date_trunc('month', :'d73'::date)::date;
insert into public.payroll_periods(month, status) values (date_trunc('month', :'d73'::date)::date, 'closed') on conflict (month) do update set status = 'closed';
select pg_temp.as_user('hr@nt.vn'); set role authenticated;
select pg_temp.err($$select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'phep_nam')$$, 'đã chốt');
reset role;
delete from public.payroll_periods where month = date_trunc('month', :'d73'::date)::date and not exists(select 1 from pp73);
update public.payroll_periods p set status = o.status from pp73 o where p.month = o.month;

-- HCNS sửa sang phép năm → vẫn đã duyệt, sổ phép trừ 1 ngày, bảng công ra P, nhân sự được báo
select pg_temp.as_user('hr@nt.vn'); set role authenticated;
select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'phep_nam', 'duyệt nhầm loại');
reset role;
select pg_temp.check((select leave_type = 'phep_nam' and status = 'da_duyet' and decision_note like '%Sửa loại sau duyệt%duyệt nhầm loại%' from public.leave_requests where id = '00000000-0000-0000-0073-0000000000a1'), 'đơn đã duyệt đổi sang phép năm, giữ trạng thái');
select pg_temp.check(pg_temp.avail() = :before73 - 1, 'sổ phép trừ 1 ngày sau khi sửa loại');
select pg_temp.check((app.day_info(pg_temp.uid('a@nt.vn'), 'office', '2026-01-01', :'d73')->>'code') like '%P%', 'bảng công hiện P');
select pg_temp.check(exists(select 1 from public.notifications where recipient_id = pg_temp.uid('a@nt.vn') and title like '%(đã duyệt) được sửa loại%'), 'nhân sự được báo');

-- đổi ngược lại → sổ phép hoàn 1 ngày; không đủ phép thì chặn
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'che_do');
reset role;
select pg_temp.check(pg_temp.avail() = :before73, 'đổi ngược → hoàn phép');
update public.leave_entitlements set used_before = 12 where profile_id = pg_temp.uid('a@nt.vn') and year = 2026;
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select pg_temp.err($$select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'phep_nam')$$, 'không đủ');
reset role;

-- đơn đã hủy không sửa được
update public.leave_requests set status = 'huy' where id = '00000000-0000-0000-0073-0000000000a1';
select pg_temp.as_user('namtrung20266@gmail.com'); set role authenticated;
select pg_temp.err($$select public.leave_change_type('00000000-0000-0000-0073-0000000000a1', 'phep_nam')$$, 'đã hủy');
reset role; select pg_temp.as_user('');

delete from public.leave_requests where id = '00000000-0000-0000-0073-0000000000a1';
delete from public.leave_entitlements where profile_id = pg_temp.uid('a@nt.vn') and year = 2026;
insert into public.leave_entitlements select * from ent73;
create or replace function app.vn_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;
\echo '== Bản 73 OK'
