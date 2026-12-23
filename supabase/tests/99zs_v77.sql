-- Kiểm thử bản 77: mã hàng tự sinh {mã khai báo}-{số HĐ}-{STT}; dòng có trước bản 77 giữ mã cũ; không tạo trùng với HĐ tồn
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.mas(p_so text) returns text language sql security definer as $$
  select string_agg(ma_hang || case when part > 1 then '(' || part || ')' else '' end, ',' order by stt_hd, part) from public.out_items where so_hd_vao = p_so $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.check(app.out_ma_stt('MD3354-1-153', '00153', 2) = 'MD3354-1-153-2' and app.out_ma_stt('MD3354-1-153-2', '153', 2) = 'MD3354-1-153-2'
  and app.out_ma_stt('CHUAKB-153-2', '153', 2) = 'CHUAKB-153-2' and app.out_ma_cu('MD3354-1-153-2', '153', 2) = 'MD3354-1-153' and app.out_ma_cu('MD3354-1-153', '153', 2) = 'MD3354-1-153', 'đổi qua lại 2 dạng mã');

insert into public.acc_trucks(id, name) values ('00000000-0000-0000-0077-000000000001', 'XV77');
insert into public.acc_lines(id, truck_id, line_key, ma_dong, ma_kb_apt, md, sale_id, apt_stt, ten_apt, sl_apt, gia_nhap, gia_khach, vat, luong, status) select
  ('00000000-0000-0000-0077-0000000000a' || n)::uuid, '00000000-0000-0000-0077-000000000001', 'V77-' || n, kb, kb, 'MD7701', (select id from public.profiles where email='a@nt.vn'), n, 'Hàng V77 số ' || n, 10 * n, 1000, 1030, 0.08, 'A', 'ok'
from (values (1, 'MD7701-1'), (2, 'MD7701-1'), (3, 'MD7701-3'), (4, 'MD7701-4'), (5, 'MD7701-5')) v(n, kb);

-- 1. HĐ mới 7701: 2 dòng cùng mã khai báo → 2 mã riêng; dòng 3 trình duyệt bản cũ gửi mã không STT + phần 2 → server vẫn sinh mã mới; dòng 4 chưa ghép
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_items_import('[
 {"src":"xml","ma_hang":"MD7701-1-7701-1","ten":"Hàng V77 số 1","dvt":"Cái","vat":0.08,"sl_nhap":10,"dg_nhap":1000,"so_hd_vao":"7701","ky_hieu":"1C26TAT","stt_hd":1,"acc_line_id":"00000000-0000-0000-0077-0000000000a1"},
 {"src":"xml","ma_hang":"MD7701-1-7701-2","ten":"Hàng V77 số 2","dvt":"Cái","vat":0.08,"sl_nhap":20,"dg_nhap":1000,"so_hd_vao":"7701","ky_hieu":"1C26TAT","stt_hd":2,"acc_line_id":"00000000-0000-0000-0077-0000000000a2"},
 {"src":"xml","ma_hang":"MD7701-3-7701","part":2,"ten":"Hàng V77 số 3","dvt":"Cái","vat":0.08,"sl_nhap":30,"dg_nhap":1000,"so_hd_vao":"7701","ky_hieu":"1C26TAT","stt_hd":3,"acc_line_id":"00000000-0000-0000-0077-0000000000a3"},
 {"src":"xml","ma_hang":"CHUAKB-7701-4","ten":"APT đổi tên hẳn","dvt":"Cái","vat":0.08,"sl_nhap":40,"dg_nhap":1000,"so_hd_vao":"7701","ky_hieu":"1C26TAT","stt_hd":4}]');
select pg_temp.check(pg_temp.mas('7701') = 'MD7701-1-7701-1,MD7701-1-7701-2,MD7701-3-7701-3,CHUAKB-7701-4', 'mã mới có STT: ' || pg_temp.mas('7701'));
select public.out_item_relink((select id from public.out_items where ma_hang = 'CHUAKB-7701-4'), '00000000-0000-0000-0077-0000000000a4');
select pg_temp.check(pg_temp.mas('7701') like '%,MD7701-4-7701-4', 'ghép tay xong → mã có STT');
-- nạp lại (trình duyệt bản cũ, mã không STT) → không tạo trùng, không đổi mã
select pg_temp.check((select (r->>'new')::int = 0 and (r->>'upd')::int = 1 from (select public.out_items_import('[
 {"src":"xml","ma_hang":"MD7701-1-7701","part":2,"ten":"Hàng V77 số 2","dvt":"Cái","vat":0.08,"sl_nhap":20,"dg_nhap":1000,"so_hd_vao":"7701","ky_hieu":"1C26TAT","stt_hd":2,"acc_line_id":"00000000-0000-0000-0077-0000000000a2"}]') r) z), 'nạp lại không thêm dòng');
select pg_temp.check(pg_temp.mas('7701') = 'MD7701-1-7701-1,MD7701-1-7701-2,MD7701-3-7701-3,MD7701-4-7701-4', 'nạp lại giữ mã');
reset role;

-- 2. Dòng có trước bản 77 (ma_stt = false): nạp lại, đổi mã khai báo đều giữ dạng cũ
insert into public.out_items(ma_hang, part, ten, dvt, vat, sl_nhap, dg_nhap, so_hd_vao, ky_hieu, stt_hd, ma_auto, ma_kb, acc_line_id, match_src) values
 ('MD7701-5-7702', 1, 'Hàng V77 số 5', 'Cái', 0.08, 50, 1000, '7702', '1C26TAT', 5, true, 'MD7701-5', '00000000-0000-0000-0077-0000000000a5', 'ten'),
 ('MD7701-6-7702', 1, 'Trùng KB dòng 6', 'Cái', 0.08, 6, 1000, '7702', '1C26TAT', 6, true, 'MD7701-6', null, null),
 ('MD7701-6-7702', 2, 'Trùng KB dòng 7', 'Cái', 0.08, 7, 1000, '7702', '1C26TAT', 7, true, 'MD7701-6', null, null);
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((select (r->>'new')::int = 0 and (r->>'upd')::int = 3 from (select public.out_items_import('[
 {"src":"xml","ma_hang":"MD7701-5-7702-5","ten":"Hàng V77 số 5","dvt":"Cái","vat":0.08,"sl_nhap":50,"dg_nhap":1000,"so_hd_vao":"7702","ky_hieu":"1C26TAT","stt_hd":5,"acc_line_id":"00000000-0000-0000-0077-0000000000a5"},
 {"src":"xml","ma_hang":"MD7701-6-7702-6","ten":"Trùng KB dòng 6","dvt":"Cái","vat":0.08,"sl_nhap":6,"dg_nhap":1000,"so_hd_vao":"7702","ky_hieu":"1C26TAT","stt_hd":6},
 {"src":"xml","ma_hang":"MD7701-6-7702-7","ten":"Trùng KB dòng 7","dvt":"Cái","vat":0.08,"sl_nhap":7,"dg_nhap":1000,"so_hd_vao":"7702","ky_hieu":"1C26TAT","stt_hd":7}]') r) z), 'nạp lại HĐ cũ không thêm dòng');
select pg_temp.check(pg_temp.mas('7702') = 'MD7701-5-7702,MD7701-6-7702,MD7701-6-7702(2)', 'nạp lại HĐ cũ giữ mã cũ: ' || pg_temp.mas('7702'));
reset role;
update public.out_items set ma_kb = 'MD7701-9' where ma_hang = 'MD7701-5-7702';
select app.out_item_automa(id) from public.out_items where so_hd_vao = '7702' and stt_hd = 5;
select pg_temp.check(pg_temp.mas('7702') like 'MD7701-9-7702,%', 'đổi mã khai báo dòng cũ → vẫn dạng cũ');

-- 3. HĐ tồn nạp tay mang mã dạng cũ (không STT) → nạp XML nhận lại đúng dòng; dòng XML mã mới → nạp HĐ tồn không tạo trùng
insert into public.out_items(ma_hang, part, ten, sl_nhap, dg_nhap, so_hd_vao, ky_hieu, ma_auto, match_src) values ('MD7703-1-7703', 1, 'Hàng tồn V77', 5, 1000, '7703', 'C26TDT', false, 'ton');
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((select (r->>'new')::int = 0 and (r->>'upd')::int = 1 from (select public.out_items_import('[
 {"src":"xml","ma_hang":"MD7703-1-7703-4","ten":"Hàng tồn V77","dvt":"Cái","vat":0.08,"sl_nhap":5,"dg_nhap":1000,"so_hd_vao":"7703","ky_hieu":"1C26TDT","stt_hd":4}]') r) z), 'nạp XML nhận lại dòng HĐ tồn');
select pg_temp.check((select r->'rows'->0->>'st' = 'da_co' and (r->>'moi')::int = 0 from (select public.out_items_import_ton('[
 {"ma_hang":"MD7701-3-7701","ten":"Hàng V77 số 3","sl_nhap":30,"dg_nhap":1000,"so_hd_vao":"7701","nvkd":"Sale A"}]', false) r) z), 'HĐ tồn không tạo trùng dòng XML');

-- 4. Khôi phục dòng loại trước bản 77 (bản ghi lưu chưa có ma_stt)
select public.out_items_import('[{"src":"xml","ma_hang":"CHUAKB-7704-1","ten":"Hàng ngoài V77","dvt":"Cái","vat":0.08,"sl_nhap":1,"dg_nhap":100,"so_hd_vao":"7704","ky_hieu":"1C26TAT","stt_hd":1}]');
create temp table i77 as select id from public.out_items where so_hd_vao = '7704';
select public.out_items_loai_bo(array(select id from i77), 'Không phải hàng Nam Trung');
reset role;
select pg_temp.check((select count(*) = 1 and pg_temp.mas('7703') = 'MD7703-1-7703' from public.out_items where so_hd_vao = '7703'), 'dòng tồn giữ mã cũ, không nhân đôi');
update public.out_items_loai set data = data - 'ma_stt' where id in (select id from i77);
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((public.out_items_khoi_phuc(array(select id from i77))->>'n')::int = 1, 'khôi phục bản ghi lưu cũ');
reset role;
select pg_temp.check((select not ma_stt from public.out_items where id in (select id from i77)), 'dòng loại trước bản 77 → dạng mã cũ');
select 'V77 TESTS PASSED' as result;
