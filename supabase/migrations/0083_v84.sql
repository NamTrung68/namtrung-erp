-- =====================================================================
-- 0083 · Bản 84 (28/12/2026) — Sửa lỗi up tờ khai "canceling statement due to statement timeout"
--  · Nguyên nhân: câu ghép dòng trong app.tk_ghep_xe để PostgreSQL tự chọn cách chạy. Với xe chưa có tờ khai nào, nó đoán
--    "chỉ có 1 dòng" nên với MỖI dòng hàng của xe lại quét + chuẩn hóa tên (tk_norm) TOÀN BỘ out_items → quá 8 giây, bị hủy.
--    out_items càng nhiều càng chậm.
--  · Sửa: 1. Thêm chỉ mục out_items(acc_line_id).
--         2. Tính danh sách dòng của xe đúng 1 lần (materialized) rồi mới ghép. Quy tắc ghép giữ nguyên như Bản 80.
--  · Không đổi dữ liệu, không đổi giao diện.
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 84');

create index if not exists out_items_acc_line on public.out_items(acc_line_id);

/** Ghép dòng tờ khai ↔ dòng đối soát của 1 xe (giữ nguyên dòng ghép tay). Trả số dòng ghép tăng thêm */
create or replace function app.tk_ghep_xe(p_truck uuid) returns int
language plpgsql security definer set search_path = public, app, extensions as $$
declare src text; v_cu int;
begin
  if not exists(select 1 from public.tk_files where truck_id = p_truck and loai = 'tk') then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('tk_ghep'), hashtext(p_truck::text));
  -- Ghép lại từ đầu (trừ dòng ghép tay): tờ khai up lần lượt từng tờ, tờ sau có thể khớp đúng hơn tờ trước
  select count(*) into v_cu from public.tk_ghep g join public.acc_lines l on l.id = g.line_id where l.truck_id = p_truck;
  delete from public.tk_ghep g using public.acc_lines l where l.id = g.line_id and l.truck_id = p_truck and g.cach <> 'tay';
  foreach src in array array['hd', 'nhap'] loop
    with l as materialized (
      select distinct l.id, l.apt_stt, coalesce(l.gia_nhap, 0) gia,
             case when src = 'hd' then app.tk_norm(i.ten) else app.tk_norm(l.ten_apt) end ten_n,
             case when src = 'hd' then coalesce(l.sl_apt, (select sum(z.sl_nhap) from public.out_items z where z.acc_line_id = l.id)) else l.sl_apt end sl
        from public.acc_lines l left join public.out_items i on i.acc_line_id = l.id and src = 'hd'
       where l.truck_id = p_truck and (src = 'nhap' or i.id is not null) and not exists(select 1 from public.tk_ghep g where g.line_id = l.id)
    ), h as materialized (
      select h.id, h.ten_n, h.sl, coalesce(h.gia, 0) gia, f.so_tk_dau, f.thu_tu, h.stt from public.tk_hang h join public.tk_files f on f.id = h.tk_id
       where f.truck_id = p_truck and not exists(select 1 from public.tk_ghep g where g.hang_id = h.id)
    ), l2 as materialized (select *, row_number() over (partition by ten_n, sl order by gia, apt_stt, id) rn, count(*) over (partition by ten_n, sl) c from l where ten_n <> '' and sl is not null),
    h2 as materialized (select *, row_number() over (partition by ten_n, sl order by gia, so_tk_dau, thu_tu, stt) rn, count(*) over (partition by ten_n, sl) c from h)
    -- trùng cả tên lẫn SL nhiều dòng: chỉ tự ghép khi 2 bên bằng số dòng (cặp theo giá, rồi thứ tự)
    insert into public.tk_ghep(hang_id, line_id, cach, by_user)
      select distinct on (l2.id) h2.id, l2.id, src, auth.uid() from l2 join h2 using (ten_n, sl, rn, c) order by l2.id
    on conflict do nothing;
  end loop;
  with l as materialized (
    select l.id, l.hs, l.sl_apt sl, app.tk_norm(coalesce((select i.ten from public.out_items i where i.acc_line_id = l.id order by i.part limit 1), l.ten_apt)) ten_n
      from public.acc_lines l where l.truck_id = p_truck and l.sl_apt is not null and not exists(select 1 from public.tk_ghep g where g.line_id = l.id)
  ), h as materialized (
    select h.* from public.tk_hang h join public.tk_files f on f.id = h.tk_id where f.truck_id = p_truck and not exists(select 1 from public.tk_ghep g where g.hang_id = h.id)
  ), c as (select l.id lid, h.id hid, similarity(l.ten_n, h.ten_n) s from l join h on h.sl = l.sl and (l.hs is null or h.hs is null or l.hs = h.hs) where l.ten_n <> ''),
  r as (select *, lead(s, 1, 0) over (partition by lid order by s desc) s2, row_number() over (partition by lid order by s desc) r1,
               row_number() over (partition by hid order by s desc) r2, lead(s, 1, 0) over (partition by hid order by s desc) s3 from c)
  insert into public.tk_ghep(hang_id, line_id, cach, by_user)
    select hid, lid, 'gan', auth.uid() from r where r1 = 1 and r2 = 1 and s >= 0.6 and s - s2 >= 0.1 and s - s3 >= 0.1
  on conflict do nothing;
  return (select count(*) from public.tk_ghep g join public.acc_lines l on l.id = g.line_id where l.truck_id = p_truck) - v_cu;
end $$;
revoke all on function app.tk_ghep_xe(uuid) from public, anon, authenticated;
