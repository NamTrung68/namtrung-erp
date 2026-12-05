-- =====================================================================
-- 0071 · Bản 67 (05/12/2026) — Nút "Gửi khách (Zalo)" gửi thẳng file PDF + lời nhắn; nhớ nhóm Zalo của khách; bot chỉ gửi tin chuyển tiếp; siết bảo mật bot
--  1. Sale / CSKH bấm "📤 Gửi khách (Zalo)" ngay trên dòng phiếu (không cần mở HĐ): ERP chuẩn bị file PDF + lời nhắn soạn sẵn,
--     nhắc đúng nhóm Zalo của khách (đã lưu) → bấm Chia sẻ → chọn nhóm → xác nhận "đã gửi" → ERP ghi đã gửi khách.
--     Nhóm Zalo lưu theo khách (customers) hoặc pháp nhân (out_buyers) nếu phiếu chưa gắn khách — sau này dùng cho gửi tự động.
--  2. Mẫu tin có ô {xem_hd}: tin gửi kèm file → "📎 File PDF … gửi kèm"; tin bot → link xem / tải PDF.
--  3. Bot: có HĐ chỉ gửi 1 tin (tin gửi khách để chuyển tiếp), bỏ tin nội bộ.
--  4. Bảo mật bot: lệnh G trả cùng 1 câu cho "không có phiếu" và "không phụ trách" (không dò được mã phiếu / khách của người khác),
--     tìm theo đuôi mã chỉ trong phạm vi người nhắn; chặn dò mã liên kết toàn hệ thống (> 30 lần sai / 10 phút → tạm khóa liên kết).
-- =====================================================================
set search_path = public, app, extensions;

alter table public.customers add column if not exists zalo_group_name text;
alter table public.customers add column if not exists zalo_group_link text;
alter table public.out_buyers add column if not exists zalo_group_name text;
alter table public.out_buyers add column if not exists zalo_group_link text;

-- ---------- Mẫu mặc định mới (ô {xem_hd}) ----------
create or replace function app.zalo_fwd_default(p_kind text) returns text language sql immutable as $$
  select case when p_kind = 'ky' then
'Kính gửi Quý khách {ten_kh},
{cong_ty} gửi Quý khách hóa đơn GTGT số {so_hd} ngày {ngay_hd}:
• Bên mua: {ten_kh}
• MST: {mst}
• Tổng tiền thanh toán: {tong} đ
{xem_hd}
Trân trọng cảm ơn Quý khách!'
  else
'Kính gửi Quý khách {ten_kh},
{cong_ty} gửi Quý khách hóa đơn GTGT bản NHÁP để kiểm tra trước khi phát hành:{ban_cap_nhat}
• Bên mua: {ten_kh}
• MST: {mst}
• Tổng tiền thanh toán: {tong} đ
{xem_hd}
Quý khách vui lòng kiểm tra thông tin bên mua, tên hàng, số lượng, đơn giá, thành tiền và phản hồi xác nhận giúp {cong_ty}. Sau khi Quý khách xác nhận, {cong_ty} sẽ phát hành hóa đơn chính thức.
Trân trọng cảm ơn!'
  end
$$;

-- Dựng tin gửi khách cho 1 file HĐ. p_mode: 'file' (gửi kèm PDF) | 'link' (bot, chỉ có link). Tạo link xem mới (mã chỉ lưu băm).
create or replace function app.zalo_cust_text(p_file uuid, p_mode text) returns jsonb language plpgsql security definer set search_path = public, app, extensions as $$
declare fl public.out_invoice_files; v public.out_invoices; f jsonb := coalesce(app.zalo_cfg()->'fwd', '{}'); v_base text; v_tok text; v_link text := ''; v_days int; v_vars jsonb; v_xem text;
begin
  select * into fl from public.out_invoice_files where id = p_file;
  select * into v from public.out_invoices where id = fl.invoice_id;
  if fl.id is null or v.id is null then return null; end if;
  v_days := greatest(1, least(90, coalesce((f->>'days')::int, 30)));
  v_base := replace(coalesce(app.setting('push')->>'url', ''), '/functions/v1/push', '/functions/v1/zalo');
  if v_base like '%/functions/v1/zalo' then
    v_tok := encode(gen_random_bytes(12), 'hex');
    insert into public.zalo_shares(token_hash, file_id, invoice_id, expires_at)
    values (encode(digest(v_tok, 'sha256'), 'hex'), fl.id, v.id, now() + make_interval(days => v_days));
    v_link := v_base || '?f=' || v_tok;
  end if;
  v_xem := case when p_mode = 'file' then '📎 File PDF ' || case when fl.kind = 'ky' then 'hóa đơn' else 'hóa đơn nháp' end || ' gửi kèm tin này.'
                when v_link <> '' then '📄 Xem / tải ' || case when fl.kind = 'ky' then 'hóa đơn' else 'HĐ nháp' end || ': ' || v_link || E'\n(Link xem được trong ' || v_days || ' ngày.)'
                else '' end;
  v_vars := jsonb_build_object('ten_kh', coalesce(nullif(btrim(v.buyer_name), ''), 'Quý khách'), 'mst', coalesce(nullif(btrim(coalesce(fl.mst, v.tax_code)), ''), '—'),
    'tong', app.zalo_money(fl.tong), 'link', v_link, 'so_ngay', v_days, 'cong_ty', coalesce(nullif(app.setting('company')->>'short', ''), 'Nam Trung'), 'ma_phieu', v.code,
    'so_hd', coalesce(fl.so_hd, v.so_hd, ''), 'ngay_hd', coalesce(to_char(coalesce(fl.ngay, v.ngay_hd), 'DD/MM/YYYY'), ''), 'xem_hd', v_xem,
    'ban_cap_nhat', case when fl.kind = 'nhap' and fl.version > 1 then E'\n(Bản cập nhật lần ' || fl.version || ' — thay cho bản đã gửi trước.)' else '' end);
  return jsonb_build_object('text', app.zalo_render(coalesce(nullif(btrim(f->>('tpl_' || fl.kind)), ''), app.zalo_fwd_default(fl.kind)), v_vars), 'link', v_link);
end $$;

-- ---------- Bot: có HĐ → chỉ 1 tin (tin gửi khách) ----------
create or replace function app.trg_out_file_zalo() returns trigger language plpgsql security definer set search_path = public, app, extensions as $$
declare c jsonb; f jsonb; v public.out_invoices; r uuid; l public.zalo_links; n int := 0; m jsonb;
begin
  c := app.zalo_cfg(); f := coalesce(c->'fwd', '{}');
  if c->>'mode' not in ('test','live') or not coalesce((f->>new.kind)::boolean, false) then return null; end if;
  if replace(coalesce(app.setting('push')->>'url', ''), '/functions/v1/push', '/functions/v1/zalo') not like '%/functions/v1/zalo' then return null; end if;
  select * into v from public.out_invoices where id = new.invoice_id;
  if v.id is null or v.sale_id is null then return null; end if;
  m := app.zalo_cust_text(new.id, 'link');
  if coalesce(m->>'link', '') = '' then return null; end if;
  foreach r in array (select array_agg(distinct x) from unnest(array_remove(array[v.sale_id, app.cskh_for(v.sale_id)], null)) x) loop
    select * into l from public.zalo_links where profile_id = r;
    if c->>'mode' = 'live' and (l.profile_id is null or not l."on" or l.blocked or 'acc' = any(l.mute)) then continue; end if;
    if c->>'mode' = 'test' and l.profile_id is not null and (not l."on" or l.blocked or 'acc' = any(l.mute)) then continue; end if;
    perform app.zalo_enqueue('fwd', 'fwd_' || new.kind, r, coalesce(l.chat_id, '-'),
      coalesce(app.name_of(r), '?') || case when l.profile_id is null then ' (chưa liên kết Zalo)' else '' end, m->>'text', null, new.id, true);
    n := n + 1;
  end loop;
  perform set_config('nt.zalo_fwd', coalesce(nullif(current_setting('nt.zalo_fwd', true), ''), ',') || v.id::text || ',', true);
  return null;
exception when others then
  return null;
end $$;

-- ---------- Nút "Gửi khách (Zalo)" ----------
-- Gói gửi khách: file mới nhất (đã ký ưu tiên, hoặc theo p_kind) + lời nhắn kèm file + nhóm Zalo đã lưu
create or replace function public.zalo_customer_pack(p_invoice uuid, p_kind text default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v public.out_invoices; fl public.out_invoice_files; m jsonb; g_name text; g_link text; g_src text;
begin
  select * into v from public.out_invoices where id = p_invoice;
  if v.id is null or not (app.is_acc() or app.in_tree(v.sale_id)) then raise exception 'Không có quyền với phiếu này'; end if;
  select * into fl from public.out_invoice_files f where f.invoice_id = v.id and (p_kind is null or f.kind = p_kind)
     and f.version = (select max(x.version) from public.out_invoice_files x where x.invoice_id = v.id and x.kind = f.kind)
   order by (f.kind = 'ky') desc limit 1;
  if fl.id is null then raise exception 'Phiếu % chưa có file HĐ để gửi khách', v.code; end if;
  m := app.zalo_cust_text(fl.id, 'file');
  if v.customer_id is not null then select zalo_group_name, zalo_group_link, 'khach' into g_name, g_link, g_src from public.customers where id = v.customer_id; end if;
  if g_name is null and v.buyer_id is not null then select zalo_group_name, zalo_group_link, 'phap_nhan' into g_name, g_link, g_src from public.out_buyers where id = v.buyer_id; end if;
  return jsonb_build_object('file_id', fl.id, 'kind', fl.kind, 'version', fl.version, 'sent_at', fl.sent_at, 'file_name', fl.file_name, 'tong', fl.tong,
    'code', v.code, 'buyer_name', v.buyer_name, 'mst', coalesce(fl.mst, v.tax_code), 'so_hd', coalesce(fl.so_hd, v.so_hd), 'text', m->>'text', 'group_name', g_name, 'group_link', g_link,
    'group_target', case when v.customer_id is not null then 'khach' when v.buyer_id is not null then 'phap_nhan' end);
end $$;

-- Lưu nhóm Zalo của khách (theo khách, chưa gắn khách thì theo pháp nhân)
create or replace function public.zalo_group_set(p_invoice uuid, p_name text, p_link text default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare v public.out_invoices; n text := nullif(btrim(p_name), ''); k text := nullif(btrim(p_link), '');
begin
  select * into v from public.out_invoices where id = p_invoice;
  if v.id is null or not (app.is_acc() or app.in_tree(v.sale_id)) then raise exception 'Không có quyền với phiếu này'; end if;
  if k is not null and k !~* '^https?://(zalo\.me|chat\.zalo\.me)/' then raise exception 'Link nhóm phải là link Zalo (zalo.me/g/…)'; end if;
  if v.customer_id is not null then update public.customers set zalo_group_name = left(n, 200), zalo_group_link = left(k, 300) where id = v.customer_id;
  elsif v.buyer_id is not null then update public.out_buyers set zalo_group_name = left(n, 200), zalo_group_link = left(k, 300) where id = v.buyer_id;
  else raise exception 'Phiếu chưa gắn khách / pháp nhân — chưa lưu được nhóm'; end if;
  insert into public.out_events(invoice_id, action, note, data) values (v.id, 'zalo_group', 'Lưu nhóm Zalo khách: ' || coalesce(n, '(xóa)'), jsonb_build_object('name', n, 'link', k));
end $$;
revoke all on function public.zalo_customer_pack(uuid, text), public.zalo_group_set(uuid, text, text) from public, anon;
grant execute on function public.zalo_customer_pack(uuid, text), public.zalo_group_set(uuid, text, text) to authenticated;
revoke all on function app.zalo_cust_text(uuid, text) from public, anon, authenticated;

-- Xem trước mẫu: thêm {xem_hd}
create or replace function public.zalo_fwd_preview(p_kind text, p_tpl text) returns text language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  return app.zalo_render(coalesce(nullif(btrim(p_tpl), ''), app.zalo_fwd_default(p_kind)), jsonb_build_object(
    'ten_kh', 'CÔNG TY TNHH THƯƠNG MẠI ABC', 'mst', '0101234567', 'tong', app.zalo_money(125600000), 'link', 'https://…/functions/v1/zalo?f=…',
    'so_ngay', coalesce((app.zalo_cfg()->'fwd'->>'days')::int, 30), 'cong_ty', coalesce(nullif(app.setting('company')->>'short', ''), 'Nam Trung'),
    'ma_phieu', 'XHD00012', 'so_hd', '00000123', 'ngay_hd', to_char(app.vn_today(), 'DD/MM/YYYY'), 'ban_cap_nhat', '',
    'xem_hd', '📎 File PDF ' || case when p_kind = 'ky' then 'hóa đơn' else 'hóa đơn nháp' end || ' gửi kèm tin này.  (Tin bot: dòng này là link xem / tải PDF.)'));
end $$;

-- ---------- Bảo mật bot ----------
-- Lệnh G: chỉ tìm trong các phiếu người nhắn được xem; không có / không phụ trách → cùng 1 câu trả lời
create or replace function app.zalo_mark_sent(p_profile uuid, p_code text) returns text language plpgsql security definer set search_path = public, app as $$
declare v public.out_invoices; fl public.out_invoice_files; n int; q text := upper(btrim(coalesce(p_code, ''))); v_scope uuid[]; v_acc boolean;
        nf text := '❌ Không thấy phiếu "' || left(coalesce(p_code, ''), 30) || '" trong các phiếu bạn phụ trách. Nhắn đúng mã phiếu, VD: G XHD00012';
begin
  if q = '' then return 'Nhắn kèm mã phiếu, VD: G XHD00012'; end if;
  perform set_config('request.jwt.claim.sub', p_profile::text, true); perform set_config('nt.scope', '', true);
  v_acc := app.is_acc(); v_scope := app.my_scope();
  select * into v from public.out_invoices i where upper(i.code) = q and (v_acc or i.sale_id = any(v_scope));
  if v.id is null and length(q) >= 3 then
    select count(*) into n from public.out_invoices i where upper(i.code) like '%' || q and i.status in ('da_nhap','xac_nhan_ky','da_ky') and (v_acc or i.sale_id = any(v_scope));
    if n = 1 then select * into v from public.out_invoices i where upper(i.code) like '%' || q and i.status in ('da_nhap','xac_nhan_ky','da_ky') and (v_acc or i.sale_id = any(v_scope)); end if;
  end if;
  if v.id is null then perform set_config('request.jwt.claim.sub', '', true); return nf; end if;
  select * into fl from public.out_invoice_files f where f.invoice_id = v.id and f.sent_at is null
     and f.version = (select max(x.version) from public.out_invoice_files x where x.invoice_id = v.id and x.kind = f.kind)
   order by (f.kind = 'ky') desc limit 1;
  if fl.id is null then perform set_config('request.jwt.claim.sub', '', true); return 'ℹ️ Phiếu ' || v.code || ' không còn bản nào chưa gửi khách.'; end if;
  perform public.out_file_sent(fl.id);
  update public.out_events set note = note || ' (qua Zalo)' where id = (select max(id) from public.out_events where invoice_id = v.id and action = 'sent');
  perform set_config('request.jwt.claim.sub', '', true);
  return '✅ Đã ghi nhận gửi khách ' || case fl.kind when 'ky' then 'HĐ đã ký' else 'HĐ nháp v' || fl.version end || ' · ' || v.code || ' · ' || coalesce(v.buyer_name, '');
end $$;
revoke all on function app.zalo_mark_sent(uuid, text) from public, anon, authenticated;

-- Chặn dò mã liên kết toàn hệ thống: > 30 lần nhập sai mã trong 10 phút (mọi Zalo cộng lại) → tạm khóa liên kết
create or replace function public.zalo_inbound(p_update jsonb) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare u jsonb := coalesce(p_update->'result', p_update); m jsonb; v_chat text; v_text text; l public.zalo_links; v_cmd text[]; v_reply text; v_rid bigint; v_bad int;
begin
  if jsonb_typeof(u) = 'array' then u := u->0; end if;
  m := coalesce(u->'message', u);
  v_chat := m->'chat'->>'id'; v_text := btrim(coalesce(m->>'text', ''));
  if coalesce(v_chat, '') = '' or coalesce((m->'from'->>'is_bot')::boolean, false) then return jsonb_build_object('reply_id', null); end if;
  select * into l from public.zalo_links where chat_id = v_chat;
  if l.profile_id is null and v_text ~ '\d{6}' and upper(coalesce(m->'chat'->>'chat_type', 'PRIVATE')) = 'PRIVATE' then
    select coalesce(sum(bad_tries), 0) into v_bad from public.zalo_chats where bad_at > now() - interval '10 minutes';
    if v_bad > 30 then
      insert into public.zalo_outbox(source, kind, target, chat_id, text)
      values ('reply', 'reply', coalesce(m->'from'->>'display_name', v_chat), v_chat, '⛔ Hệ thống tạm khóa liên kết Zalo vài phút. Vui lòng thử lại sau.') returning id into v_rid;
      return jsonb_build_object('reply_id', v_rid);
    end if;
  end if;
  v_cmd := regexp_match(v_text, '^(?:g|gửi|gui|đã gửi|da gui|dg)\s+(\S+)\s*$', 'i');
  if v_cmd is null or l.profile_id is null or upper(coalesce(m->'chat'->>'chat_type', 'PRIVATE')) <> 'PRIVATE' then
    return app.zalo_inbound_v65(p_update);
  end if;
  update public.zalo_chats set last_seen = now(), last_text = left(v_text, 300) where chat_id = v_chat;
  v_reply := app.zalo_mark_sent(l.profile_id, v_cmd[1]);
  insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, text)
  values ('reply', 'reply', l.profile_id, coalesce(l.zalo_name, v_chat), v_chat, v_reply) returning id into v_rid;
  return jsonb_build_object('reply_id', v_rid);
end $$;
revoke all on function public.zalo_inbound(jsonb) from public, anon, authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.zalo_inbound(jsonb) to service_role; end if;
end $$;

reset search_path;
