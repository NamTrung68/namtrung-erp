-- Kiểm thử bản 84: up tờ khai không quá giờ khi sổ hàng (out_items) đã nhiều dòng
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Cách chạy do PostgreSQL tự chọn theo thống kê, máy thử không lặp lại được đúng lúc nó chọn sai → kiểm thẳng 2 thứ chặn việc quét lại cả sổ cho từng dòng
select pg_temp.check(exists(select 1 from pg_indexes where tablename = 'out_items' and indexdef like '%(acc_line_id)%'), 'có chỉ mục out_items(acc_line_id)');
select pg_temp.check((select count(*) from pg_proc p, regexp_matches(p.prosrc, 'as materialized', 'g') where p.oid = 'app.tk_ghep_xe(uuid)'::regprocedure) = 6, 'danh sách dòng chỉ tính 1 lần');

begin;
-- 20 xe cũ đã có tờ khai + 1 xe mới chưa có tờ nào; mỗi xe 75 dòng, tên hàng dài như thật
insert into public.acc_trucks(id, name, truck_date) select ('00000000-0000-0000-0084-0000000000' || lpad(x::text, 2, '0'))::uuid, 'xe84' || lpad(x::text, 2, '0'), '2026-12-01' from generate_series(1, 21) x;
insert into public.acc_lines(truck_id, line_key, luong, status, sale_id, md, ma_dong, apt_stt, sl_apt, gia_nhap, ten_apt, hs)
  select ('00000000-0000-0000-0084-0000000000' || lpad(x::text, 2, '0'))::uuid, 'L84-' || k, 'A', 'ok', p.id, 'MD84' || x, 'MD84' || x || '-' || k, k, 100 + k, 10, 'Tên nháp ' || x || '-' || k, '64029990'
    from public.profiles p, generate_series(1, 21) x, generate_series(1, 75) k where p.email = 'a@nt.vn';
insert into public.out_items(ma_hang, part, ten, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, acc_line_id)
  select l.ma_dong || '-84', 1, 'Mặt hàng số ' || l.ma_dong || ', ' || repeat('chất liệu nhựa kết hợp thép không gỉ, ', 6) || 'mới 100%', 0.08, l.sl_apt, 100, l.md, l.sale_id, 103, '84', l.id
    from public.acc_lines l where l.line_key like 'L84-%';
insert into public.tk_files(truck_id, loai, so_tk, so_tk_dau, thu_tu, tong_to, drive_id, file_name)
  select t.id, 'tk', '1084000000' || right(t.name, 2), '1084000000' || right(t.name, 2), 1, 1, 'd', t.name || '.xls' from public.acc_trucks t where t.name like 'xe84__' and t.name <> 'xe8421';
-- xe cũ đã ghép đủ, như dữ liệu thật
insert into public.tk_hang(tk_id, stt, hs, ten, ten_n, sl, gia)
  select f.id, l.apt_stt, l.hs, i.ten, app.tk_norm(i.ten), l.sl_apt, 1 from public.tk_files f join public.acc_lines l on l.truck_id = f.truck_id join public.out_items i on i.acc_line_id = l.id where f.so_tk like '1084000000__';
insert into public.tk_ghep(hang_id, line_id, cach) select h.id, l.id, 'hd' from public.tk_files f join public.tk_hang h on h.tk_id = f.id join public.acc_lines l on l.truck_id = f.truck_id and l.apt_stt = h.stt where f.so_tk like '1084000000__';
analyze public.acc_lines; analyze public.out_items; analyze public.tk_files; analyze public.tk_hang; analyze public.tk_ghep;

select pg_temp.as_user('kt@nt.vn'); set local role authenticated;
set local statement_timeout = '8s';   -- bằng giới hạn của máy chủ thật
select pg_temp.check((public.tk_luu(jsonb_build_object('truck_id', '00000000-0000-0000-0084-000000000021', 'drive_id', 'd', 'url', 'https://drive/x', 'file_name', 'APT_84.xls', 'size_kb', 1000,
  'tk', jsonb_build_object('so_tk', '108400000099', 'so_tk_dau', '108400000099', 'thu_tu', 1, 'tong_to', 1, 'dau', '[]'::jsonb, 'khung', '{}'::jsonb,
    'hang', (select jsonb_agg(jsonb_build_object('stt', k, 'hs', '64029990', 'ten', 'Mặt hàng số MD8421-' || k || ', ' || repeat('chất liệu nhựa kết hợp thép không gỉ, ', 6) || 'mới 100%', 'sl', 100 + k, 'gia', 1, 'trang', '{}'::jsonb)) from generate_series(1, 75) k))))->>'ghep')::int = 75, 'ghép đủ 75 dòng');
rollback;

select 'V84 TESTS PASSED' as result;
