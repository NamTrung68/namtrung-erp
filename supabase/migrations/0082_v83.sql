-- =====================================================================
-- 0082 · Bản 83 (27/12/2026) — Bảo mật: người CHƯA ĐĂNG NHẬP không gọi được hàm / bảng dữ liệu
--  · Lỗ hổng: PostgreSQL mặc định cho mọi vai trò (PUBLIC) quyền chạy hàm mới tạo, Supabase còn cấp thêm cho anon.
--    Các bản trước chỉ "grant … to authenticated" mà không "revoke … from public, anon" → người ngoài chỉ cần địa chỉ máy chủ
--    + khóa publishable (công khai trong public/config.js) là gọi được hơn 100 hàm. Phần lớn hàm tự kiểm quyền, nhưng vài hàm
--    trả dữ liệu cho người lạ: out_md_lookup (mã đơn → username, tên khách, giá khách), out_buyer_lookup (MST → tên, địa chỉ,
--    email đơn vị nhận HĐ), out_buyers_for (username → pháp nhân).
--  · Sửa:
--      1. Mọi hàm ở schema public: thu quyền của PUBLIC + anon. Ai đang được gọi (authenticated, service_role) thì cấp lại
--         đích danh → người đăng nhập và Edge Functions dùng như cũ; hàm vốn chỉ dành cho service_role vẫn giữ nguyên.
--         Chừa cho anon đúng 4 hàm: login_content (màn hình đăng nhập), backup_tables / backup_page / drive_redeem
--         (Apps Script gọi bằng khóa publishable, tự kiểm mã sao lưu 48 ký tự).
--      2. Thu mọi quyền của anon trên bảng / view / sequence schema public (anon vốn không cần bảng nào).
--      3. Hàm / bảng tạo SAU bản này không tự cấp cho anon nữa (default privileges). Test 99zw_v83 chặn CI nếu bản sau quên.
--      4. 3 hàm lộ dữ liệu ở trên tự kiểm thêm "đang đăng nhập + tài khoản hoạt động" (phòng khi quyền bị cấp nhầm lại).
--      5. Kho ảnh báo giá (quote-images) và logo (branding): bỏ quyền LIỆT KÊ file của người lạ.
--         Ảnh vẫn hiện bình thường qua link công khai (link /object/public không đi qua chính sách này).
--  · Không đổi dữ liệu, không đổi giao diện.
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 83');

-- 1) Hàm: thu quyền PUBLIC + anon, cấp lại đích danh cho vai trò đang dùng
do $$
declare r record; v_sr boolean := exists(select 1 from pg_roles where rolname = 'service_role');
begin
  for r in
    select p.oid::regprocedure sig, p.proname,
           has_function_privilege('authenticated', p.oid, 'execute') au,
           v_sr and has_function_privilege('service_role', p.oid, 'execute') sr
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f', 'p')
       and not exists(select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')   -- bỏ qua hàm của extension
  loop
    if r.au then execute format('grant execute on function %s to authenticated', r.sig); end if;
    if r.sr then execute format('grant execute on function %s to service_role', r.sig); end if;
    execute format('revoke execute on function %s from public, anon', r.sig);
    if r.proname in ('login_content', 'backup_tables', 'backup_page', 'drive_redeem') then
      execute format('grant execute on function %s to anon', r.sig);
    end if;
  end loop;
end $$;

-- 2) Bảng / view / sequence: anon không cần gì
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- 3) Đối tượng tạo sau bản này: không tự cấp cho anon (Supabase mặc định cấp cho anon qua default privileges của postgres)
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- 4) Ba hàm từng lộ dữ liệu: tự kiểm đăng nhập (giữ nguyên chữ ký, logic cũ)
create or replace function public.out_md_lookup(p_md text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_md text := app.out_md_norm(p_md); v_user text; v_gk numeric; v_kh text;
begin
  if not app.is_active() then raise exception 'Chưa đăng nhập'; end if;
  if v_md is null then return null; end if;
  select coalesce((select username from public.out_items where md = v_md and username is not null limit 1), (select username from public.out_orders where md = v_md)) into v_user;
  select coalesce((select nullif(gia_khach, 0) from public.acc_lines where md = v_md and not is_test order by updated_at desc limit 1),
                  (select gia_khach from public.out_items where md = v_md and gia_khach is not null limit 1)) into v_gk;
  if v_user is not null then select coalesce(company_name, contact_name) into v_kh from public.customers where deleted_at is null and lower(btrim(sys_username)) = lower(btrim(v_user)) limit 1; end if;
  return jsonb_build_object('md', v_md, 'username', v_user, 'khach', v_kh, 'gia_khach', v_gk);
end $$;

create or replace function public.out_buyer_lookup(p_mst text) returns table(name text, address text, email text)
language sql stable security definer set search_path = public, app as $$
  select b.name, b.address, b.email from public.out_buyers b
   where app.is_active() and length(btrim(coalesce(p_mst, ''))) >= 10 and btrim(b.tax_code) = regexp_replace(p_mst, '\s', '', 'g')
   order by (b.customer_id is null), b.created_at desc limit 1
$$;

create or replace function public.out_buyers_for(p_customers uuid[], p_usernames text[]) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.is_active() then raise exception 'Chưa đăng nhập'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'customer_id', b.customer_id, 'username', b.username, 'name', b.name, 'tax_code', b.tax_code, 'address', b.address,
            'email', b.email, 'is_default', b.is_default, 'ma_hdnt', b.ma_hdnt) order by b.is_default desc, b.created_at desc), '[]')
    from public.out_buyers b
   where (b.customer_id = any(coalesce(p_customers, '{}')) and (app.is_acc() or exists(select 1 from public.customers c where c.id = b.customer_id and app.in_tree(c.owner_id))))
      or (b.customer_id is null and b.username is not null and lower(b.username) = any(select lower(app.norm_username(x)) from unnest(coalesce(p_usernames, '{}')) x)));
end $$;

-- 5) Kho ảnh công khai: chỉ người đăng nhập được liệt kê / đọc qua API; link /object/public vẫn mở được ảnh
drop policy if exists brand_read on storage.objects;
create policy brand_read on storage.objects for select to authenticated using (bucket_id = 'branding');
drop policy if exists qimg_read on storage.objects;
create policy qimg_read on storage.objects for select to authenticated using (bucket_id = 'quote-images');

reset search_path;
