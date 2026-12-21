-- Kiểm thử bản 76: loại dòng HĐ đầu vào không thuộc hệ thống / khôi phục / nạp lại bỏ qua dòng đã loại
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email = p_email), ''), false); perform set_config('nt.scope', '', false); end $$;
create or replace function pg_temp.check(p boolean, p_msg text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAIL: %', p_msg; end if; end $$;
create or replace function pg_temp.err(p_sql text, p_like text) returns void language plpgsql as $$
begin execute p_sql; raise exception 'FAIL: phải báo lỗi "%"', p_like;
exception when others then if sqlerrm like 'FAIL:%' or sqlerrm not like '%' || p_like || '%' then raise exception 'FAIL: % (lỗi nhận được: %)', p_like, sqlerrm; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- HĐ 7601: 3 dòng chưa ghép nháp (a1..a3), 1 dòng đã ghép nháp (a4), 1 dòng chưa ghép nhưng đã vào phiếu (a5)
insert into public.acc_trucks(id, name, truck_date) values ('00000000-0000-0000-0076-000000000001', 'XE7601', '2026-12-17');
insert into public.acc_lines(id, truck_id, line_key, luong, status, apt_stt, sl_apt)
  values ('00000000-0000-0000-0076-0000000000c4', '00000000-0000-0000-0076-000000000001', 'L7604', 'A', 'ok', 4, 10);
reset role;
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select public.out_items_import('[
  {"src":"xml","ma_hang":"HH0001-7601-2026","ten":"Hàng ngoài 1","dvt":"Cái","vat":0.08,"sl_nhap":10,"dg_nhap":100,"so_hd_vao":"7601","ky_hieu":"1C26TAT","stt_hd":1},
  {"src":"xml","ma_hang":"HH0002-7601-2026","ten":"Hàng ngoài 2","dvt":"Cái","vat":0.08,"sl_nhap":5,"dg_nhap":200,"so_hd_vao":"7601","ky_hieu":"1C26TAT","stt_hd":2},
  {"src":"xml","ma_hang":"HH0003-7601-2026","ten":"Hàng ngoài 3","dvt":"Cái","vat":0.08,"sl_nhap":2,"dg_nhap":300,"so_hd_vao":"7601","ky_hieu":"1C26TAT","stt_hd":3},
  {"src":"xml","ma_hang":"HH0004-7601-2026","ten":"Hàng NT","dvt":"Cái","vat":0.08,"sl_nhap":10,"dg_nhap":100,"so_hd_vao":"7601","ky_hieu":"1C26TAT","stt_hd":4,"acc_line_id":"00000000-0000-0000-0076-0000000000c4"},
  {"src":"xml","ma_hang":"HH0005-7601-2026","ten":"Hàng đã xuất","dvt":"Cái","vat":0.08,"sl_nhap":1,"dg_nhap":100,"so_hd_vao":"7601","ky_hieu":"1C26TAT","stt_hd":5}]');
reset role;
insert into public.out_invoices(id, code, sale_id, buyer_name, status)
  select '00000000-0000-0000-0076-0000000000b1', 'XHD7601', id, 'Cty 76', 'cho_nhap' from public.profiles where email = 'a@nt.vn';
insert into public.out_invoice_lines(invoice_id, item_id, sl, don_gia)
  select '00000000-0000-0000-0076-0000000000b1', id, 1, 103 from public.out_items where so_hd_vao = '7601' and stt_hd = 5;
-- mã hàng dòng chưa ghép được hệ thống tự đổi thành CHUAKB-<số HĐ>-<STT> → tham chiếu theo STT dòng
create temp table ids76 as select stt_hd, ma_hang, id from public.out_items where so_hd_vao = '7601';
grant select on ids76 to authenticated;

insert into public.out_events(item_id, action) select id, 'thu_76' from ids76 where stt_hd = 1;

-- Quyền: sale không loại / khôi phục / xem được
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.err($$select public.out_items_loai_bo(array(select id from ids76 where stt_hd = 1), 'Không phải hàng NT')$$, 'Chỉ Kế toán');
select pg_temp.err($$select public.out_items_khoi_phuc(array(select id from ids76))$$, 'Chỉ Kế toán');
reset role;

select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.check((public.out_items_page('{"mode":"acc","f":"chua_ghep","hd":"7601","limit":100}')->>'total')::int = 3, 'trước khi loại: 3 dòng chưa ghép còn tồn (a1,a2,a3; a5 đã xuất hết)');
create temp table st76 as select (public.out_items_stats('acc')->>'chua_ghep')::int n;
-- Ràng buộc
select pg_temp.err($$select public.out_items_loai_bo(array(select id from ids76 where stt_hd = 1), '  ')$$, 'lý do');
select pg_temp.err($$select public.out_items_loai_bo('{}'::uuid[], 'Không phải hàng NT')$$, 'Chưa chọn');
select pg_temp.err($$select public.out_items_loai_bo(array(select id from ids76 where stt_hd = 4), 'Không phải hàng NT')$$, 'đã ghép nháp');
select pg_temp.err($$select public.out_items_loai_bo(array(select id from ids76 where stt_hd = 5), 'Không phải hàng NT')$$, 'phiếu xuất HĐ');
-- lỗi 1 dòng → không loại dòng nào (cả lô rollback)
select pg_temp.err($$select public.out_items_loai_bo(array(select id from ids76 where stt_hd in (1, 4)), 'Không phải hàng NT')$$, 'đã ghép nháp');
select pg_temp.check(exists(select 1 from public.out_items where id = (select id from ids76 where stt_hd = 1)), 'lô lỗi không loại dòng nào');

-- Loại a1 + a2
select pg_temp.check((public.out_items_loai_bo(array(select id from ids76 where stt_hd in (1, 2)), 'Không phải hàng Nam Trung – APT xuất gộp')->>'n')::int = 2, 'loại 2 dòng');
select pg_temp.check(not exists(select 1 from public.out_items where id in (select id from ids76 where stt_hd in (1, 2))), 'dòng đã rời out_items');
select pg_temp.check((select count(*) from public.out_items_loai where so_hd_vao = '7601') = 2, 'kế toán thấy 2 dòng đã loại');
select pg_temp.check((select ly_do from public.out_items_loai where id = (select id from ids76 where stt_hd = 1)) = 'Không phải hàng Nam Trung – APT xuất gộp', 'lưu lý do');
select pg_temp.check((select loai_by from public.out_items_loai where id = (select id from ids76 where stt_hd = 1)) = auth.uid(), 'lưu người loại');
select pg_temp.check((public.out_items_stats('acc')->>'chua_ghep')::int = (select n - 2 from st76), 'đếm chưa ghép giảm 2');
select pg_temp.check((public.out_items_page('{"mode":"acc","f":"chua_ghep","hd":"7601","limit":100}')->>'total')::int = 1, 'trang chưa ghép HĐ 7601 còn 1');
select pg_temp.check((public.out_items_page('{"mode":"acc","hd":"7601","limit":100}')->>'total')::int = 3, 'HĐ 7601 trong ERP còn 3 dòng');
reset role;
select pg_temp.check((select count(*) from public.out_events where action = 'thu_76' and item_id is null and data->>'item_loai' is not null) = 1, 'giữ lịch sử sự kiện của dòng đã loại');
select pg_temp.check(exists(select 1 from public.out_events where action = 'loai' and note like 'Không phải hàng%'), 'ghi sự kiện loại');

-- Sale không đọc được bảng dòng đã loại (RLS)
select pg_temp.as_user('a@nt.vn'); set role authenticated;
select pg_temp.check((select count(*) from public.out_items_loai) = 0, 'sale không thấy dòng đã loại');
select pg_temp.err($$insert into public.out_items_loai(id, ma_hang, data, ly_do) values (gen_random_uuid(), 'X', '{}', 'xx')$$, 'permission denied');
reset role;

-- Nạp lại HĐ 7601 (XML: khớp số HĐ + ký hiệu + STT dù mã hàng đổi; sổ Excel: khớp mã hàng) → không đưa dòng đã loại vào lại
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
create temp table r76 as select public.out_items_import('[
  {"src":"xml","ma_hang":"MD9001-7601","ten":"Hàng ngoài 1","dvt":"Cái","vat":0.08,"sl_nhap":10,"dg_nhap":100,"so_hd_vao":"07601","ky_hieu":"1C26TAT","stt_hd":1},
  {"ma_hang":"CHUAKB-7601-2","ten":"Hàng ngoài 2","dvt":"Cái","vat":0.08,"sl_nhap":5,"dg_nhap":200,"so_hd_vao":"7601"},
  {"src":"xml","ma_hang":"CHUAKB-7601-3","ten":"Hàng ngoài 3 sửa","dvt":"Cái","vat":0.08,"sl_nhap":2,"dg_nhap":300,"so_hd_vao":"7601","ky_hieu":"1C26TAT","stt_hd":3}]') j;
select pg_temp.check((select (j->>'loai')::int = 2 and (j->>'upd')::int = 1 and (j->>'new')::int = 0 from r76), 'nạp lại: bỏ qua 2 dòng đã loại, cập nhật 1');
select pg_temp.check(not exists(select 1 from public.out_items where ma_hang in ('MD9001-7601', 'CHUAKB-7601-2')), 'dòng đã loại không quay lại');
select pg_temp.check((select ten from public.out_items where id = (select id from ids76 where stt_hd = 3)) = 'Hàng ngoài 3 sửa', 'dòng chưa loại vẫn cập nhật');
-- Nạp HĐ tồn trùng dòng đã loại → bỏ qua
select pg_temp.check((select r->'rows'->0->>'st' = 'da_co' and r->'rows'->0->>'ly_do' like 'Dòng đã loại%' and (r->>'moi')::int = 0
  from (select public.out_items_import_ton('[{"ma_hang":"chuakb-7601-1","ten":"Hàng ngoài 1","sl_nhap":10,"dg_nhap":100,"so_hd_vao":"7601","nvkd":"Sale A"}]', false) r) z), 'HĐ tồn bỏ qua dòng đã loại');
select pg_temp.check(not exists(select 1 from public.out_items where upper(ma_hang) = 'CHUAKB-7601-1'), 'HĐ tồn không đưa dòng đã loại vào lại');

-- Khôi phục a1: về lại nguyên trạng, lịch sử gắn lại
select pg_temp.check((public.out_items_khoi_phuc(array(select id from ids76 where stt_hd = 1))->>'n')::int = 1, 'khôi phục 1 dòng');
select pg_temp.check(exists(select 1 from public.out_items o join ids76 i on i.id = o.id and i.stt_hd = 1 and i.ma_hang = o.ma_hang), 'giữ nguyên id + mã hàng');
select pg_temp.check((select ten = 'Hàng ngoài 1' and sl_nhap = 10 and dg_nhap = 100 and stt_hd = 1 and acc_line_id is null from public.out_items where id = (select id from ids76 where stt_hd = 1)), 'giữ nguyên dữ liệu');
select pg_temp.check(not exists(select 1 from public.out_items_loai where id = (select id from ids76 where stt_hd = 1)), 'rời bảng đã loại');
select pg_temp.check((public.out_items_page('{"mode":"acc","f":"chua_ghep","hd":"7601","limit":100}')->>'total')::int = 2, 'khôi phục → HĐ 7601 lại 2 dòng chưa ghép');
select pg_temp.err($$select public.out_items_khoi_phuc(array(select id from ids76 where stt_hd = 1))$$, 'Không tìm thấy');
reset role;
select pg_temp.check((select item_id from public.out_events where action = 'thu_76') = (select id from ids76 where stt_hd = 1), 'lịch sử gắn lại vào dòng');

-- Khôi phục bị chặn khi mã hàng đã có lại trong ERP
insert into public.out_items(ma_hang, part, ten, sl_nhap, so_hd_vao) values ('CHUAKB-7601-2', 1, 'Trùng mã', 1, '9999');
select pg_temp.as_user('kt@nt.vn'); set role authenticated;
select pg_temp.err($$select public.out_items_khoi_phuc(array(select id from ids76 where stt_hd = 2))$$, 'đã có lại trong ERP');
reset role;
select 'V76 TESTS PASSED' as result;
