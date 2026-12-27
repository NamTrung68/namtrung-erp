-- Kiểm thử bản 83: người chưa đăng nhập (anon) không gọi được hàm / bảng; người đăng nhập dùng như cũ
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.anon_err(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    set local role anon; execute p_sql;
    raise exception 'FAIL: anon chạy được: %', p_sql;
  exception when others then
    if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % → %', p_sql, sqlerrm; end if;
  end;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- 1) Chốt chặn cho mọi bản sau: ngoài 4 hàm được chừa, anon không chạy được hàm nào ở schema public
select pg_temp.check((select coalesce(string_agg(p.proname, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
    and not exists(select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and p.proname not in ('login_content', 'backup_tables', 'backup_page', 'drive_redeem')) = '',
  'có hàm public anon gọi được — thêm "revoke … from public, anon" vào migration');
select pg_temp.check((select count(*) from information_schema.role_table_grants where grantee in ('anon', 'PUBLIC') and table_schema = 'public') = 0,
  'anon / PUBLIC còn quyền trên bảng hoặc view public');

-- 2) 4 hàm được chừa vẫn mở cho anon (màn hình đăng nhập + Apps Script sao lưu)
select pg_temp.check(has_function_privilege('anon', 'public.login_content()', 'execute')
  and has_function_privilege('anon', 'public.backup_tables(text)', 'execute')
  and has_function_privilege('anon', 'public.backup_page(text,text,integer,integer)', 'execute')
  and has_function_privilege('anon', 'public.drive_redeem(text,text)', 'execute'), 'hàm được chừa cho anon');
select pg_temp.anon_err($$select public.backup_tables('sai-ma')$$, 'Sai mã sao lưu');

-- 3) Ba hàm từng lộ dữ liệu: anon bị chặn
select pg_temp.anon_err($$select public.out_md_lookup('MD3002')$$, 'permission denied');
select pg_temp.anon_err($$select * from public.out_buyer_lookup('0101234567')$$, 'permission denied');
select pg_temp.anon_err($$select public.out_buyers_for(null, array['pn_khach1'])$$, 'permission denied');
select pg_temp.anon_err($$select public.out_invoice_status(array[gen_random_uuid()], 'huy')$$, 'permission denied');
select pg_temp.anon_err($$select * from public.customers limit 1$$, 'permission denied');
select pg_temp.anon_err($$select * from public.out_items_v limit 1$$, 'permission denied');

-- 4) Vai trò đã cấp từ trước giữ nguyên: authenticated dùng như cũ, hàm riêng của service_role không lộ ra
select pg_temp.check(has_function_privilege('authenticated', 'public.out_md_lookup(text)', 'execute')
  and has_function_privilege('authenticated', 'public.out_invoice_status(uuid[],text,text,text,date)', 'execute')
  and has_function_privilege('authenticated', 'public.login_content()', 'execute'), 'người đăng nhập vẫn gọi được');
select pg_temp.check(not has_function_privilege('authenticated', 'public.push_claim(bigint)', 'execute')
  and has_function_privilege('service_role', 'public.push_claim(bigint)', 'execute'), 'push_claim vẫn chỉ dành cho service_role');
select pg_temp.check(has_function_privilege('service_role', 'public.out_misa_sync_result(jsonb)', 'execute'), 'Edge Functions (service_role) vẫn gọi được');

-- 5) Người đăng nhập dùng 3 hàm như cũ; tài khoản không hoạt động bị chặn ngay trong hàm
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check(public.out_md_lookup('MD3002')->>'md' = 'MD3002', 'kế toán tra mã đơn');
select pg_temp.check(jsonb_typeof(public.out_buyers_for(null, array['pn_khach1'])) = 'array', 'tra pháp nhân theo username');
reset role;
select pg_temp.as_user('khong-co@nt.vn'); set role authenticated;
do $$ begin perform public.out_md_lookup('MD3002'); raise exception 'FAIL: phiên lạ tra được mã đơn';
exception when others then if sqlerrm not like '%Chưa đăng nhập%' then raise; end if; end $$;
select pg_temp.check((select count(*) from public.out_buyer_lookup('0101234567')) = 0, 'phiên lạ không tra được MST');
reset role;

-- 6) Kho ảnh công khai: chỉ người đăng nhập liệt kê được
select pg_temp.check((select bool_and(roles = '{authenticated}') from pg_policies where schemaname = 'storage' and policyname in ('brand_read', 'qimg_read'))
  and (select count(*) from pg_policies where schemaname = 'storage' and policyname in ('brand_read', 'qimg_read')) = 2, 'chính sách đọc ảnh chỉ cho người đăng nhập');

select 'V83 TESTS PASSED' as result;
