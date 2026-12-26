-- =====================================================================
-- 0080 · Bản 80 (26/12/2026) — Kho tờ khai hải quan + tờ khai cắt theo hóa đơn
--  · Kế toán up nguyên file .xls tờ khai (và CO, chứng từ khác) của từng xe lên ERP. File gốc lưu Google Drive công ty (To khai/<năm-tháng>/<xe>).
--  · Trình duyệt đọc file, gửi lên: thông tin tờ khai, từng dòng hàng, nội dung in từng trang. Máy chủ ghép dòng tờ khai ↔ dòng đối soát của xe (acc_lines).
--      1. Tên trên HĐ chính thức APT (out_items.ten) trùng hẳn + đúng số lượng   2. Tên nháp APT trùng hẳn + đúng số lượng
--      3. Đúng số lượng + mã HS, tên giống ≥ 60% và hơn hẳn dòng kế tiếp ('gan')   4. Còn lại: kế toán chọn tay ('tay')
--  · Xe thêm dòng / HĐ APT nạp sau → tự ghép lại (trigger). Lỗi ghép không làm hỏng việc nạp xe / nạp HĐ.
--  · Sale: phiếu ĐÃ KÝ trong phạm vi → PDF tờ khai chỉ gồm trang chung + trang hàng của phiếu đó. Bản đầy đủ chỉ Kế toán / BGĐ / Admin.
--  · Không đổi dữ liệu có sẵn.
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 80');

create table if not exists public.tk_files(
  id uuid primary key default gen_random_uuid(),
  truck_id uuid not null references public.acc_trucks(id) on delete cascade,
  loai text not null default 'tk' check (loai in ('tk', 'khac')),
  so_tk text, so_tk_dau text, thu_tu int, tong_to int, ngay_dk timestamptz, luong text, hai_quan text, mst_nk text, nguoi_nk text, hd_tm text, so_dong int,
  drive_id text not null, url text, file_name text not null, size_kb int,
  uploaded_by uuid default auth.uid() references public.profiles(id), uploaded_at timestamptz not null default now(),
  check (loai <> 'tk' or so_tk is not null)
);
create unique index if not exists tk_files_so on public.tk_files(so_tk) where loai = 'tk';
create unique index if not exists tk_files_khac on public.tk_files(truck_id, file_name) where loai = 'khac';
create index if not exists tk_files_xe on public.tk_files(truck_id);
-- Nội dung in (trang chung, khung, trang hàng theo STT) — để riêng: không sao lưu hằng ngày, up lại file là có lại
create table if not exists public.tk_trang(
  tk_id uuid primary key references public.tk_files(id) on delete cascade, dau jsonb not null, khung jsonb not null, trang jsonb not null
);
create table if not exists public.tk_hang(
  id uuid primary key default gen_random_uuid(),
  tk_id uuid not null references public.tk_files(id) on delete cascade,
  stt int not null, hs text, ten text not null, ten_n text not null, sl numeric, dvt text, gia numeric, unique (tk_id, stt)
);
create table if not exists public.tk_ghep(
  hang_id uuid not null references public.tk_hang(id) on delete cascade,
  line_id uuid not null references public.acc_lines(id) on delete cascade,
  cach text not null check (cach in ('hd', 'nhap', 'gan', 'tay')), by_user uuid references public.profiles(id), at timestamptz not null default now(),
  primary key (hang_id, line_id)
);
create index if not exists tk_ghep_line on public.tk_ghep(line_id);
alter table public.tk_files enable row level security; alter table public.tk_trang enable row level security;
alter table public.tk_hang enable row level security; alter table public.tk_ghep enable row level security;
-- Không đọc thẳng bảng: tờ khai có hàng và giá nhập của khách khác
revoke all on public.tk_files, public.tk_trang, public.tk_hang, public.tk_ghep from anon, authenticated;

/** Tên hàng để so: bỏ dấu, chỉ giữ chữ và số */
create or replace function app.tk_norm(t text) returns text language sql stable set search_path = public, app, extensions as $$
  select regexp_replace(lower(unaccent(normalize(coalesce(t, ''), NFC))), '[^a-z0-9]+', '', 'g')
$$;
revoke all on function app.tk_norm(text) from public, anon;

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
    with l as (
      select distinct l.id, l.apt_stt, coalesce(l.gia_nhap, 0) gia,
             case when src = 'hd' then app.tk_norm(i.ten) else app.tk_norm(l.ten_apt) end ten_n,
             case when src = 'hd' then coalesce(l.sl_apt, (select sum(z.sl_nhap) from public.out_items z where z.acc_line_id = l.id)) else l.sl_apt end sl
        from public.acc_lines l left join public.out_items i on i.acc_line_id = l.id and src = 'hd'
       where l.truck_id = p_truck and (src = 'nhap' or i.id is not null) and not exists(select 1 from public.tk_ghep g where g.line_id = l.id)
    ), h as (
      select h.id, h.ten_n, h.sl, coalesce(h.gia, 0) gia, f.so_tk_dau, f.thu_tu, h.stt from public.tk_hang h join public.tk_files f on f.id = h.tk_id
       where f.truck_id = p_truck and not exists(select 1 from public.tk_ghep g where g.hang_id = h.id)
    ), l2 as (select *, row_number() over (partition by ten_n, sl order by gia, apt_stt, id) rn, count(*) over (partition by ten_n, sl) c from l where ten_n <> '' and sl is not null),
    h2 as (select *, row_number() over (partition by ten_n, sl order by gia, so_tk_dau, thu_tu, stt) rn, count(*) over (partition by ten_n, sl) c from h)
    -- trùng cả tên lẫn SL nhiều dòng: chỉ tự ghép khi 2 bên bằng số dòng (cặp theo giá, rồi thứ tự)
    insert into public.tk_ghep(hang_id, line_id, cach, by_user)
      select distinct on (l2.id) h2.id, l2.id, src, auth.uid() from l2 join h2 using (ten_n, sl, rn, c) order by l2.id
    on conflict do nothing;
  end loop;
  with l as (
    select l.id, l.hs, l.sl_apt sl, app.tk_norm(coalesce((select i.ten from public.out_items i where i.acc_line_id = l.id order by i.part limit 1), l.ten_apt)) ten_n
      from public.acc_lines l where l.truck_id = p_truck and l.sl_apt is not null and not exists(select 1 from public.tk_ghep g where g.line_id = l.id)
  ), h as (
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

-- Xe / HĐ APT nạp hoặc sửa sau khi đã có tờ khai → ghép tiếp
create or replace function app.tk_auto_line() returns trigger language plpgsql security definer set search_path = public, app, extensions as $$
declare t uuid;
begin
  begin
    for t in select distinct r.truck_id from moi r join public.tk_files f on f.truck_id = r.truck_id and f.loai = 'tk' loop perform app.tk_ghep_xe(t); end loop;
  exception when others then raise warning 'tk_auto_line: %', sqlerrm; end;
  return null;
end $$;
create or replace function app.tk_auto_item() returns trigger language plpgsql security definer set search_path = public, app, extensions as $$
declare t uuid;
begin
  begin
    for t in select distinct l.truck_id from moi r join public.acc_lines l on l.id = r.acc_line_id join public.tk_files f on f.truck_id = l.truck_id and f.loai = 'tk'
              where not exists(select 1 from public.tk_ghep g where g.line_id = l.id) loop perform app.tk_ghep_xe(t); end loop;
  exception when others then raise warning 'tk_auto_item: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists tk_auto_line_ins on public.acc_lines;
create trigger tk_auto_line_ins after insert on public.acc_lines referencing new table as moi for each statement execute function app.tk_auto_line();
drop trigger if exists tk_auto_item_ins on public.out_items;
create trigger tk_auto_item_ins after insert on public.out_items referencing new table as moi for each statement execute function app.tk_auto_item();
drop trigger if exists tk_auto_item_upd on public.out_items;
create trigger tk_auto_item_upd after update on public.out_items referencing new table as moi for each statement execute function app.tk_auto_item();

/** Đoán xe theo nội dung: p_hang = [{ten, sl}] của 1 bộ tờ khai → các xe có dòng trùng tên + SL, nhiều nhất trước */
create or replace function public.tk_do_xe(p_hang jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, extensions as $$
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ'; end if;
  return (with h as (select distinct app.tk_norm(x->>'ten') ten_n, nullif(x->>'sl', '')::numeric sl from jsonb_array_elements(p_hang) x),
    l as (select l.id, l.truck_id, app.tk_norm(l.ten_apt) ten_n, l.sl_apt sl from public.acc_lines l where l.sl_apt is not null
          union select l.id, l.truck_id, app.tk_norm(i.ten), l.sl_apt from public.out_items i join public.acc_lines l on l.id = i.acc_line_id where l.sl_apt is not null),
    m as (select l.truck_id, count(distinct l.id) n from l join h using (ten_n, sl) where l.ten_n <> '' group by 1)
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'ten', t.name, 'n', m.n) order by m.n desc), '[]') from (select * from m order by n desc limit 5) m join public.acc_trucks t on t.id = m.truck_id where not t.is_test);
end $$;
revoke all on function public.tk_do_xe(jsonb) from public, anon; grant execute on function public.tk_do_xe(jsonb) to authenticated;

/** Lưu 1 file vào kho của xe. p: {truck_id, loai, drive_id, url, file_name, size_kb, tk:{so_tk,…, dau, khung, hang:[{stt,hs,ten,sl,dvt,gia,trang}]}}
 *  Up lại cùng số tờ khai → thay nội dung, giữ dòng đã ghép nếu tên + SL không đổi */
create or replace function public.tk_luu(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, extensions as $$
declare v_truck uuid := nullif(p->>'truck_id', '')::uuid; v_loai text := coalesce(p->>'loai', 'tk'); k jsonb := p->'tk'; f public.tk_files; v_id uuid; v_n int; v_cu boolean := false;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ được up tờ khai'; end if;
  if not exists(select 1 from public.acc_trucks where id = v_truck) then raise exception 'Chọn xe cho file tờ khai'; end if;
  if coalesce(btrim(p->>'drive_id'), '') = '' or coalesce(btrim(p->>'file_name'), '') = '' then raise exception 'File chưa lưu được lên Drive'; end if;
  if coalesce(p->>'url', '') <> '' and p->>'url' !~ '^https://' then raise exception 'Link file phải là https://'; end if;
  if v_loai = 'khac' then
    insert into public.tk_files(truck_id, loai, drive_id, url, file_name, size_kb) values (v_truck, 'khac', btrim(p->>'drive_id'), nullif(p->>'url', ''), left(btrim(p->>'file_name'), 200), nullif(p->>'size_kb', '')::int)
    on conflict (truck_id, file_name) where loai = 'khac' do update set drive_id = excluded.drive_id, url = excluded.url, size_kb = excluded.size_kb, uploaded_by = auth.uid(), uploaded_at = now() returning id into v_id;
    return jsonb_build_object('id', v_id);
  end if;
  if coalesce(k->>'so_tk', '') !~ '^\d{11,13}$' then raise exception 'Số tờ khai không hợp lệ'; end if;
  if coalesce(jsonb_array_length(k->'hang'), 0) = 0 then raise exception 'Tờ khai không có dòng hàng'; end if;
  select * into f from public.tk_files where loai = 'tk' and so_tk = k->>'so_tk' for update;
  v_cu := f.id is not null;
  if v_cu then
    if f.truck_id <> v_truck then delete from public.tk_ghep where hang_id in (select id from public.tk_hang where tk_id = f.id); end if;
    update public.tk_files set truck_id = v_truck, drive_id = btrim(p->>'drive_id'), url = nullif(p->>'url', ''), file_name = left(btrim(p->>'file_name'), 200), size_kb = nullif(p->>'size_kb', '')::int, uploaded_by = auth.uid(), uploaded_at = now() where id = f.id;
    v_id := f.id;
  else
    insert into public.tk_files(truck_id, loai, so_tk, drive_id, url, file_name, size_kb) values (v_truck, 'tk', k->>'so_tk', btrim(p->>'drive_id'), nullif(p->>'url', ''), left(btrim(p->>'file_name'), 200), nullif(p->>'size_kb', '')::int) returning id into v_id;
  end if;
  update public.tk_files set so_tk_dau = coalesce(nullif(k->>'so_tk_dau', ''), k->>'so_tk'), thu_tu = nullif(k->>'thu_tu', '')::int, tong_to = nullif(k->>'tong_to', '')::int, ngay_dk = nullif(k->>'ngay_dk', '')::timestamptz,
    luong = left(k->>'luong', 10), hai_quan = left(k->>'hai_quan', 100), mst_nk = left(k->>'mst_nk', 20), nguoi_nk = left(k->>'nguoi_nk', 200), hd_tm = left(k->>'hd_tm', 100), so_dong = jsonb_array_length(k->'hang') where id = v_id;
  -- dòng đổi tên / SL → bỏ ghép cũ của dòng đó
  delete from public.tk_hang h where h.tk_id = v_id and not exists(select 1 from jsonb_array_elements(k->'hang') x where (x->>'stt')::int = h.stt and app.tk_norm(x->>'ten') = h.ten_n and nullif(x->>'sl', '')::numeric is not distinct from h.sl);
  insert into public.tk_hang(tk_id, stt, hs, ten, ten_n, sl, dvt, gia)
    select v_id, (x->>'stt')::int, left(x->>'hs', 12), x->>'ten', app.tk_norm(x->>'ten'), nullif(x->>'sl', '')::numeric, left(x->>'dvt', 10), nullif(x->>'gia', '')::numeric from jsonb_array_elements(k->'hang') x
  on conflict (tk_id, stt) do update set hs = excluded.hs, ten = excluded.ten, dvt = excluded.dvt, gia = excluded.gia;
  insert into public.tk_trang(tk_id, dau, khung, trang) select v_id, k->'dau', k->'khung', (select jsonb_object_agg(x->>'stt', x->'trang') from jsonb_array_elements(k->'hang') x)
  on conflict (tk_id) do update set dau = excluded.dau, khung = excluded.khung, trang = excluded.trang;
  v_n := app.tk_ghep_xe(v_truck);
  return jsonb_build_object('id', v_id, 'ghep', v_n, 'thay', v_cu);
end $$;
revoke all on function public.tk_luu(jsonb) from public, anon; grant execute on function public.tk_luu(jsonb) to authenticated;

/** Tình trạng tờ khai của các phiếu: {id: {n: số dòng, co: dòng có tờ khai, cho_xe: dòng thuộc xe chưa có tờ khai, khong_xe: dòng chưa gắn xe, tk: [số tờ khai]}} */
create or replace function app.tk_tt(p_ids uuid[]) returns table(id uuid, n int, co int, cho_xe int, khong_xe int, tk text[])
language sql stable security definer set search_path = public, app as $$
  with d as (
    select distinct i.id, s.id item, l.id line, l.truck_id from public.out_invoices i join public.out_invoice_lines il on il.invoice_id = i.id
      join public.out_items s on s.id = il.item_id left join public.acc_lines l on l.id = s.acc_line_id where i.id = any(p_ids)
  ), g as (select d.id, d.item, d.line, d.truck_id, (select array_agg(distinct f.so_tk) from public.tk_ghep x join public.tk_hang h on h.id = x.hang_id join public.tk_files f on f.id = h.tk_id where x.line_id = d.line) tk from d)
  select g.id, count(*)::int, count(g.tk)::int,
         (count(*) filter (where g.tk is null and g.line is not null and not exists(select 1 from public.tk_files f where f.truck_id = g.truck_id and f.loai = 'tk')))::int,
         (count(*) filter (where g.line is null))::int,
         (select array_agg(distinct z order by z) from g g2, unnest(g2.tk) z where g2.id = g.id)
    from g group by g.id
$$;
revoke all on function app.tk_tt(uuid[]) from public, anon, authenticated;
create or replace function public.tk_phieu_tt(p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_acc boolean := app.is_acc(); v_tree uuid[] := app.my_scope();
begin
  if auth.uid() is null then raise exception 'Chưa đăng nhập'; end if;
  return (select coalesce(jsonb_object_agg(t.id, to_jsonb(t) - 'id'), '{}') from app.tk_tt((select array_agg(i.id) from public.out_invoices i where i.id = any(p_ids) and i.status = 'da_ky' and (v_acc or i.sale_id = any(v_tree)))) t);
end $$;
revoke all on function public.tk_phieu_tt(uuid[]) from public, anon; grant execute on function public.tk_phieu_tt(uuid[]) to authenticated;

/** Nội dung tờ khai cắt theo 1 phiếu đã ký: chỉ trang chung + trang hàng của phiếu */
create or replace function public.tk_phieu(p_invoice uuid) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare i public.out_invoices; r jsonb;
begin
  select * into i from public.out_invoices where id = p_invoice;
  if auth.uid() is null or i.id is null or not (app.is_acc() or app.in_tree(i.sale_id)) then raise exception 'Không có quyền xem phiếu này'; end if;
  if i.status <> 'da_ky' then raise exception 'Tờ khai chỉ lấy được khi hóa đơn đã ký'; end if;
  with h as (
    select distinct h.tk_id, h.stt from public.out_invoice_lines il join public.out_items s on s.id = il.item_id join public.tk_ghep g on g.line_id = s.acc_line_id join public.tk_hang h on h.id = g.hang_id where il.invoice_id = i.id
  ), f as (
    select f.so_tk, f.ngay_dk, f.thu_tu, t.dau, t.khung, (select jsonb_agg(t.trang->(h.stt::text) order by h.stt) from h where h.tk_id = f.id) trang
      from public.tk_files f join public.tk_trang t on t.tk_id = f.id where f.id in (select tk_id from h)
  ) select jsonb_agg(jsonb_build_object('so_tk', so_tk, 'dau', dau, 'khung', khung, 'trang', trang) order by ngay_dk nulls last, thu_tu, so_tk) into r from f;
  if r is null then raise exception 'Phiếu này chưa có tờ khai'; end if;
  insert into public.audit_logs(actor_id, action, table_name, record_id) values (auth.uid(), 'VIEW_TO_KHAI', 'out_invoices', i.id::text);
  return jsonb_build_object('code', i.code, 'so_hd', i.so_hd, 'buyer_name', i.buyer_name, 'phan', r) || (select to_jsonb(t) - 'id' from app.tk_tt(array[i.id]) t);
end $$;
revoke all on function public.tk_phieu(uuid) from public, anon; grant execute on function public.tk_phieu(uuid) to authenticated;

/** Kho: danh sách xe + tình trạng tờ khai */
create or replace function public.tk_kho() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ'; end if;
  return (with p as (
      select distinct l.truck_id, i.id from public.out_invoices i join public.out_invoice_lines il on il.invoice_id = i.id join public.out_items s on s.id = il.item_id join public.acc_lines l on l.id = s.acc_line_id where i.status = 'da_ky'
    ), tt as (select t.id, t.n = t.co du from app.tk_tt((select array_agg(distinct id) from p)) t),
    ps as (select p.truck_id, count(*) n, count(*) filter (where tt.du) du from p join tt on tt.id = p.id group by 1),
    fs as (select truck_id, count(*) filter (where loai = 'tk') n_tk, count(*) filter (where loai = 'khac') n_khac, max(uploaded_at) at from public.tk_files group by 1),
    ks as (select truck_id, sum(tong)::int tong from (select truck_id, so_tk_dau, max(tong_to) tong from public.tk_files where loai = 'tk' group by 1, 2) z group by 1),
    ls as (select l.truck_id, count(*) n, count(*) filter (where exists(select 1 from public.tk_ghep g where g.line_id = l.id)) co from public.acc_lines l where l.sl_apt is not null group by 1)
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'ten', t.name, 'ngay', t.truck_date, 'n_tk', coalesce(fs.n_tk, 0), 'tong_to', coalesce(ks.tong, 0), 'n_khac', coalesce(fs.n_khac, 0), 'at', fs.at,
        'dong', coalesce(ls.n, 0), 'dong_co', coalesce(ls.co, 0), 'phieu', coalesce(ps.n, 0), 'phieu_du', coalesce(ps.du, 0)) order by t.truck_date desc nulls last, t.name), '[]')
      from public.acc_trucks t left join fs on fs.truck_id = t.id left join ks on ks.truck_id = t.id left join ls on ls.truck_id = t.id left join ps on ps.truck_id = t.id where not t.is_test);
end $$;
revoke all on function public.tk_kho() from public, anon; grant execute on function public.tk_kho() to authenticated;

/** Kho: chi tiết 1 xe — file, dòng đối soát chưa có tờ khai / ghép gần đúng / ghép tay, dòng tờ khai còn trống */
create or replace function public.tk_xe(p_truck uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, extensions as $$
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ'; end if;
  return jsonb_build_object(
    'files', (select coalesce(jsonb_agg(to_jsonb(f) - 'drive_id' || jsonb_build_object('ghep', (select count(distinct h.id) from public.tk_hang h join public.tk_ghep g on g.hang_id = h.id where h.tk_id = f.id)) order by f.loai desc, f.so_tk_dau, f.thu_tu, f.file_name), '[]') from public.tk_files f where f.truck_id = p_truck),
    'dong', (select coalesce(jsonb_agg(z order by z->>'cach' nulls first, (z->>'stt')::int), '[]') from (
        select jsonb_build_object('id', l.id, 'stt', l.apt_stt, 'ma', coalesce(l.ma_dong, l.md), 'ten', coalesce((select i.ten from public.out_items i where i.acc_line_id = l.id order by i.part limit 1), l.ten_apt), 'sl', l.sl_apt, 'dvt', l.dvt_apt, 'hs', l.hs,
          'cach', g.cach, 'hang_id', g.hang_id, 'phieu', (select string_agg(distinct v.code, ', ') from public.out_items i join public.out_invoice_lines il on il.item_id = i.id join public.out_invoices v on v.id = il.invoice_id where i.acc_line_id = l.id and v.status = 'da_ky')) z
          from public.acc_lines l left join lateral (select * from public.tk_ghep g where g.line_id = l.id order by g.at limit 1) g on true
         where l.truck_id = p_truck and l.sl_apt is not null and (g.cach is null or g.cach in ('gan', 'tay'))) q),
    'hang', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'so_tk', f.so_tk, 'stt', h.stt, 'ten', h.ten, 'sl', h.sl, 'dvt', h.dvt, 'hs', h.hs, 'dung', exists(select 1 from public.tk_ghep g where g.hang_id = h.id)) order by f.so_tk_dau, f.thu_tu, h.stt), '[]')
               from public.tk_hang h join public.tk_files f on f.id = h.tk_id where f.truck_id = p_truck));
end $$;
revoke all on function public.tk_xe(uuid) from public, anon; grant execute on function public.tk_xe(uuid) to authenticated;

/** Ghép tay 1 dòng đối soát với 1 dòng tờ khai cùng xe (p_hang trống = bỏ ghép) */
create or replace function public.tk_ghep_tay(p_line uuid, p_hang uuid default null) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ'; end if;
  if p_hang is not null and not exists(select 1 from public.acc_lines l join public.tk_files f on f.truck_id = l.truck_id join public.tk_hang h on h.tk_id = f.id where l.id = p_line and h.id = p_hang) then raise exception 'Dòng tờ khai không thuộc xe này'; end if;
  delete from public.tk_ghep where line_id = p_line;
  if p_hang is not null then insert into public.tk_ghep(hang_id, line_id, cach, by_user) values (p_hang, p_line, 'tay', auth.uid()); end if;
  insert into public.audit_logs(actor_id, action, table_name, record_id) values (auth.uid(), case when p_hang is null then 'TK_BO_GHEP' else 'TK_GHEP_TAY' end, 'acc_lines', p_line::text);
end $$;
revoke all on function public.tk_ghep_tay(uuid, uuid) from public, anon; grant execute on function public.tk_ghep_tay(uuid, uuid) to authenticated;

/** Gỡ file khỏi kho (file trên Drive giữ nguyên) */
create or replace function public.tk_xoa(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $$
declare f public.tk_files;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ'; end if;
  delete from public.tk_files where id = p_id returning * into f;
  if f.id is null then raise exception 'Không thấy file'; end if;
  insert into public.audit_logs(actor_id, action, table_name, record_id, diff) values (auth.uid(), 'TK_XOA', 'tk_files', p_id::text, to_jsonb(f));
end $$;
revoke all on function public.tk_xoa(uuid) from public, anon; grant execute on function public.tk_xoa(uuid) to authenticated;

/** Bản đầy đủ 1 tờ khai để dựng PDF */
create or replace function public.tk_ban_day_du(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ xem bản đầy đủ'; end if;
  return (select jsonb_build_object('so_tk', f.so_tk, 'phan', jsonb_build_array(jsonb_build_object('so_tk', f.so_tk, 'dau', t.dau, 'khung', t.khung, 'trang', (select jsonb_agg(e.value order by e.key::int) from jsonb_each(t.trang) e))))
            from public.tk_files f join public.tk_trang t on t.tk_id = f.id where f.id = p_id);
end $$;
revoke all on function public.tk_ban_day_du(uuid) from public, anon; grant execute on function public.tk_ban_day_du(uuid) to authenticated;

/** Vé tải file gốc (dùng 1 lần, 2 phút) */
create or replace function public.tk_file_ticket(p_id uuid) returns text
language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ tải file gốc'; end if;
  if not exists(select 1 from public.tk_files where id = p_id) then raise exception 'Không thấy file'; end if;
  return app.drive_new_ticket('view', p_id, null, interval '2 minutes');
end $$;
revoke all on function public.tk_file_ticket(uuid) from public, anon; grant execute on function public.tk_file_ticket(uuid) to authenticated;

/** Báo sale: phiếu đã ký của xe nay đã đủ tờ khai (mỗi sale 1 thông báo). Trả số sale được báo */
create or replace function public.tk_bao_sale(p_truck uuid) returns int
language plpgsql security definer set search_path = public, app as $$
declare r record; n int := 0; v_ten text;
begin
  if not app.is_acc() then raise exception 'Chỉ Kế toán / Admin / BGĐ'; end if;
  select name into v_ten from public.acc_trucks where id = p_truck;
  for r in with p as (select distinct i.id, i.sale_id from public.out_invoices i join public.out_invoice_lines il on il.invoice_id = i.id join public.out_items s on s.id = il.item_id join public.acc_lines l on l.id = s.acc_line_id where i.status = 'da_ky' and i.sale_id is not null and l.truck_id = p_truck)
    select p.sale_id, count(*) c from p join app.tk_tt((select array_agg(id) from p)) t on t.id = p.id where t.co = t.n group by 1 loop
    perform app.notify(r.sale_id, 'acc', 'Đã có tờ khai ' || v_ten, r.c || ' hóa đơn đã ký có tờ khai — vào Hóa đơn của tôi → Đã ký → 📑 Tờ khai để xem, tải, gửi khách', '/hd?tab=ky'); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.tk_bao_sale(uuid) from public, anon; grant execute on function public.tk_bao_sale(uuid) to authenticated;

-- Apps Script đổi vé xem: thêm kho tờ khai
create or replace function public.drive_redeem(p_token text, p_ticket text) returns jsonb
language plpgsql security definer set search_path = public, app, extensions as $$
declare t app.drive_tickets; v_drive text; v_tbl text := 'out_invoice_files';
begin
  perform app.backup_check(p_token);
  update app.drive_tickets set used_at = now()
   where token_hash = encode(digest(coalesce(p_ticket, ''), 'sha256'), 'hex') and used_at is null and expires_at > now()
  returning * into t;
  if t.token_hash is null then raise exception 'Vé không hợp lệ hoặc đã hết hạn'; end if;
  if t.kind = 'upload' then return jsonb_build_object('kind', 'upload', 'folder', t.folder); end if;
  select drive_id into v_drive from public.out_invoice_files where id = t.file_id;
  if v_drive is null then select drive_id, 'ho_so_scans' into v_drive, v_tbl from public.ho_so_scans where id = t.file_id and deleted_at is null; end if;
  if v_drive is null then select drive_id, 'tk_files' into v_drive, v_tbl from public.tk_files where id = t.file_id; end if;
  if v_drive is null then raise exception 'File không còn'; end if;
  insert into public.audit_logs(actor_id, action, table_name, record_id) values (t.user_id, case v_tbl when 'ho_so_scans' then 'VIEW_SCAN' when 'tk_files' then 'VIEW_TO_KHAI' else 'VIEW_HD_FILE' end, v_tbl, t.file_id::text);
  return jsonb_build_object('kind', 'view', 'drive_id', v_drive);
end $$;

-- Sao lưu hằng ngày bỏ qua nội dung in tờ khai (file gốc đã ở Drive)
do $$ declare s text; begin
  s := pg_get_functiondef('public.backup_tables(text)'::regprocedure);
  if position('''tk_trang''' in s) = 0 then
    if position('not in (''order_results'')' in s) = 0 then raise exception 'backup_tables: không thấy danh sách bỏ qua'; end if;
    execute replace(s, 'not in (''order_results'')', 'not in (''order_results'', ''tk_trang'')');
  end if;
end $$;

reset search_path;
