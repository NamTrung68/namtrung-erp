-- Kiểm thử bản 69: bảng phép còn lại toàn công ty — đúng số như leave_balance, chỉ admin / BGĐ / HCNS / kế toán xem được
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- kế toán xem được, số khớp leave_balance từng người
reset role; select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((select count(*) from public.leave_balances()) = (select count(*) from public.profiles where status = 'active'), 'kế toán thấy đủ nhân sự đang làm');
select pg_temp.check(not exists(
  select 1 from public.leave_balances() r
   where r.balance <> (public.leave_balance(r.profile_id)->>'balance')::numeric
      or r.available <> (public.leave_balance(r.profile_id)->>'available')::numeric
      or r.accrued <> (public.leave_balance(r.profile_id)->>'accrued')::numeric), 'số phép khớp leave_balance');
reset role; select pg_temp.as_user('hr@nt.vn'); set role authenticated;
select pg_temp.check((select count(*) from public.leave_balances()) > 0, 'HCNS xem được');
-- sale / trưởng nhóm / trưởng phòng không xem được cả công ty
reset role; select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err('select * from public.leave_balances()', 'Không có quyền');
reset role; select pg_temp.as_user('lead@nt.vn'); set role authenticated;
select pg_temp.err('select * from public.leave_balances()', 'Không có quyền');
reset role; select pg_temp.as_user('tp@nt.vn'); set role authenticated;
select pg_temp.err('select * from public.leave_balances()', 'Không có quyền');
reset role;
set role anon;
select pg_temp.err('select * from public.leave_balances()', 'permission denied');
reset role;
\echo '== Bản 69 OK'
