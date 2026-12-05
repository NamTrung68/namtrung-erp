-- =====================================================================
-- 0070 · Bản 66 (05/12/2026) — Zalo: tin soạn sẵn cho sale / CSKH chuyển tiếp thẳng cho khách
--  Khi có HĐ nháp (hoặc HĐ đã ký), thay cho 1 tin thông báo, bot gửi sale (và CSKH đang hỗ trợ sale) 2 tin liền nhau:
--    ① tin ngắn cho nội bộ: phiếu nào, khách nào, cách chuyển tiếp, nhắn "G <mã phiếu>" khi đã gửi khách;
--    ② tin GỬI KHÁCH: lời chào, bên mua, MST, tổng tiền, link xem / tải PDF (không cần đăng nhập) — bấm giữ → Chuyển tiếp → nhóm khách.
--  Link khách: mã ngẫu nhiên (lưu dạng băm), hết hạn sau N ngày; bản nháp đã có bản mới hơn / phiếu hủy thì link báo "đã thay" chứ không mở bản cũ.
--  Lần mở link đầu tiên ghi vào lịch sử phiếu. Mẫu tin gửi khách Admin sửa được (Cấu hình → Zalo).
--  Sale nhắn bot "G XHD00012" → ERP ghi "đã gửi khách" (đúng quyền như bấm trên ERP).
--  Chỉ thêm bảng / hàm; tạo lại zalo_enqueue (thêm tham số), zalo_claim, trg_notif_zalo, bọc zalo_inbound.
-- =====================================================================
set search_path = public, app, extensions;

-- ---------- Cấu hình: thêm nhóm "fwd" ----------
update public.settings set value = value || jsonb_build_object('fwd', jsonb_build_object('nhap', true, 'ky', true, 'days', 30, 'tpl_nhap', '', 'tpl_ky', ''))
 where key = 'zalo' and not value ? 'fwd';

-- Mẫu mặc định (ô mẫu để trống = dùng mẫu này)
create or replace function app.zalo_fwd_default(p_kind text) returns text language sql immutable as $$
  select case when p_kind = 'ky' then
'Kính gửi Quý khách {ten_kh},
{cong_ty} gửi Quý khách hóa đơn GTGT số {so_hd} ngày {ngay_hd}:
• Bên mua: {ten_kh}
• MST: {mst}
• Tổng tiền thanh toán: {tong} đ
📄 Xem / tải hóa đơn: {link}
(Link xem được trong {so_ngay} ngày.)
Trân trọng cảm ơn Quý khách!'
  else
'Kính gửi Quý khách {ten_kh},
{cong_ty} gửi Quý khách hóa đơn GTGT bản NHÁP để kiểm tra trước khi phát hành:{ban_cap_nhat}
• Bên mua: {ten_kh}
• MST: {mst}
• Tổng tiền thanh toán: {tong} đ
📄 Xem / tải HĐ nháp: {link}
(Link xem được trong {so_ngay} ngày.)
Quý khách vui lòng kiểm tra thông tin bên mua, tên hàng, số lượng, đơn giá, thành tiền và phản hồi xác nhận giúp {cong_ty}. Sau khi Quý khách xác nhận, {cong_ty} sẽ phát hành hóa đơn chính thức.
Trân trọng cảm ơn!'
  end
$$;
-- Thay {khóa} bằng giá trị
create or replace function app.zalo_render(p_tpl text, p_vars jsonb) returns text language plpgsql immutable as $$
declare k text; r text := coalesce(p_tpl, '');
begin
  for k in select jsonb_object_keys(p_vars) loop r := replace(r, '{' || k || '}', coalesce(p_vars->>k, '')); end loop;
  return r;
end $$;
create or replace function app.zalo_money(n numeric) returns text language sql immutable as $$
  select replace(to_char(round(coalesce(n, 0)), 'FM999,999,999,999,990'), ',', '.')
$$;

-- ---------- Link xem PDF cho khách ----------
create table if not exists public.zalo_shares(
  token_hash text primary key,
  file_id uuid not null references public.out_invoice_files(id) on delete cascade,
  invoice_id uuid not null references public.out_invoices(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  opens int not null default 0,
  first_open_at timestamptz,
  last_open_at timestamptz
);
create index if not exists zalo_shares_file on public.zalo_shares(file_id);
alter table public.zalo_shares enable row level security;
revoke all on public.zalo_shares from anon, authenticated;

alter table public.zalo_outbox add column if not exists file_id uuid references public.out_invoice_files(id) on delete set null;
alter table public.zalo_outbox drop constraint if exists zalo_outbox_source_check;
alter table public.zalo_outbox add constraint zalo_outbox_source_check check (source in ('notif','event','test','reply','fwd'));

-- ---------- Xếp hàng: thêm file_id + tùy chọn không gọi gửi ngay (để 2 tin đi đúng thứ tự) ----------
drop function if exists app.zalo_enqueue(text, text, uuid, text, text, text, bigint);
create function app.zalo_enqueue(p_source text, p_kind text, p_recipient uuid, p_chat text, p_target text, p_text text,
  p_notif bigint default null, p_file uuid default null, p_kick boolean default true)
returns int language plpgsql security definer set search_path = public, app as $$
declare c jsonb := app.zalo_cfg(); v_mode text := c->>'mode'; v_after timestamptz; v_id bigint; n int := 0; t record;
begin
  if coalesce(p_chat, '') = '' or coalesce(btrim(p_text), '') = '' then return 0; end if;
  v_after := case when p_source in ('test','reply') then now() else app.zalo_send_after(c) end;
  if p_source in ('test','reply') or v_mode = 'live' then
    insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, notif_id, file_id, text, send_after)
    values (p_source, p_kind, p_recipient, p_target, p_chat, p_notif, p_file, left(p_text, 1990), v_after) returning id into v_id;
    if p_kick and v_after <= now() then perform app.zalo_kick(v_id); end if;
    return 1;
  elsif v_mode = 'test' then
    for t in select l.chat_id, l.profile_id from public.zalo_links l
              where l.profile_id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(c->'testers', '[]')) x) and not l.blocked order by l.profile_id loop
      insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, is_test, notif_id, file_id, text, send_after)
      values (p_source, p_kind, p_recipient, p_target, t.chat_id, true, p_notif, p_file,
              left('🧪 THỬ NGHIỆM — chạy thật sẽ gửi cho: ' || coalesce(p_target, '?') || E'\n────────\n' || p_text, 1990), v_after) returning id into v_id;
      if p_kick and v_after <= now() then perform app.zalo_kick(v_id); end if;
      n := n + 1;
    end loop;
    return n;
  end if;
  return 0;
end $$;

-- ---------- Có file HĐ (nháp / đã ký) → 2 tin cho sale + CSKH ----------
create or replace function app.trg_out_file_zalo() returns trigger language plpgsql security definer set search_path = public, app, extensions as $$
declare c jsonb; f jsonb; v public.out_invoices; v_base text; v_tok text; v_link text; v_days int; v_vars jsonb; v_cust text; v_note text;
        v_cty text; r uuid; l public.zalo_links; n int := 0; v_rcpts uuid[];
begin
  c := app.zalo_cfg(); f := coalesce(c->'fwd', '{}');
  if c->>'mode' not in ('test','live') or not coalesce((f->>new.kind)::boolean, false) then return null; end if;
  v_base := replace(coalesce(app.setting('push')->>'url', ''), '/functions/v1/push', '/functions/v1/zalo');
  if v_base not like '%/functions/v1/zalo' then return null; end if;   -- chưa có hàm máy chủ → giữ thông báo thường
  select * into v from public.out_invoices where id = new.invoice_id;
  if v.id is null or v.sale_id is null then return null; end if;

  v_days := greatest(1, least(90, coalesce((f->>'days')::int, 30)));
  v_tok := encode(gen_random_bytes(12), 'hex');
  insert into public.zalo_shares(token_hash, file_id, invoice_id, expires_at)
  values (encode(digest(v_tok, 'sha256'), 'hex'), new.id, v.id, now() + make_interval(days => v_days));
  v_link := v_base || '?f=' || v_tok;
  v_cty := coalesce(nullif(app.setting('company')->>'short', ''), 'Nam Trung');
  v_vars := jsonb_build_object('ten_kh', coalesce(nullif(btrim(v.buyer_name), ''), 'Quý khách'), 'mst', coalesce(nullif(btrim(coalesce(new.mst, v.tax_code)), ''), '—'),
    'tong', app.zalo_money(new.tong), 'link', v_link, 'so_ngay', v_days, 'cong_ty', v_cty, 'ma_phieu', v.code,
    'so_hd', coalesce(new.so_hd, v.so_hd, ''), 'ngay_hd', coalesce(to_char(coalesce(new.ngay, v.ngay_hd), 'DD/MM/YYYY'), ''),
    'ban_cap_nhat', case when new.kind = 'nhap' and new.version > 1 then E'\n(Bản cập nhật lần ' || new.version || ' — thay cho bản đã gửi trước.)' else '' end);
  v_cust := app.zalo_render(coalesce(nullif(btrim(f->>('tpl_' || new.kind)), ''), app.zalo_fwd_default(new.kind)), v_vars);
  v_note := '📤 ' || case when new.kind = 'ky' then 'HĐ đã ký số ' || coalesce(new.so_hd, '') else 'HĐ nháp v' || new.version end
    || ' · ' || v.code || ' · ' || coalesce(v.buyer_name, '') || E'\nTổng ' || app.zalo_money(new.tong) || ' đ'
    || E'\n⬇️ Tin ngay dưới là tin gửi khách: bấm giữ → Chuyển tiếp → chọn nhóm khách.'
    || E'\nGửi xong nhắn bot: G ' || v.code || ' (ERP ghi "đã gửi khách").';

  v_rcpts := array_remove(array[v.sale_id, app.cskh_for(v.sale_id)], null);
  foreach r in array (select array_agg(distinct x) from unnest(v_rcpts) x) loop
    select * into l from public.zalo_links where profile_id = r;
    if c->>'mode' = 'live' and (l.profile_id is null or not l."on" or l.blocked or 'acc' = any(l.mute)) then continue; end if;
    if c->>'mode' = 'test' and l.profile_id is not null and (not l."on" or l.blocked or 'acc' = any(l.mute)) then continue; end if;
    perform app.zalo_enqueue('fwd', 'fwd_' || new.kind, r, coalesce(l.chat_id, '-'),
      coalesce(app.name_of(r), '?') || case when l.profile_id is null then ' (chưa liên kết Zalo)' else '' end, v_note, null, new.id, false);
    perform app.zalo_enqueue('fwd', 'fwd_' || new.kind, r, coalesce(l.chat_id, '-'),
      coalesce(app.name_of(r), '?') || case when l.profile_id is null then ' (chưa liên kết Zalo)' else '' end, v_cust, null, new.id, false);
    n := n + 1;
  end loop;
  -- thông báo "Đã có HĐ nháp / HĐ đã ký" của phiếu này trong cùng giao dịch không nhắn Zalo nữa (đã có tin chuyển tiếp)
  perform set_config('nt.zalo_fwd', coalesce(nullif(current_setting('nt.zalo_fwd', true), ''), ',') || v.id::text || ',', true);
  if n > 0 and app.zalo_send_after(c) <= now() then perform app.zalo_kick(null); end if;   -- gửi theo thứ tự id
  return null;
exception when others then
  return null;   -- Zalo lỗi không bao giờ chặn việc gắn file HĐ
end $$;
drop trigger if exists out_file_zalo on public.out_invoice_files;
create trigger out_file_zalo after insert on public.out_invoice_files for each row execute function app.trg_out_file_zalo();

-- Thông báo ERP → Zalo: bỏ thông báo HĐ đã có tin chuyển tiếp (cùng giao dịch)
create or replace function app.trg_notif_zalo() returns trigger language plpgsql security definer set search_path = public, app as $$
declare c jsonb; l public.zalo_links; v_inv text;
begin
  c := app.zalo_cfg();
  if c->>'mode' not in ('test','live') then return null; end if;
  if not coalesce(c->'kinds', '[]') ? new.kind then return null; end if;
  v_inv := substring(coalesce(new.link, '') from 'inv=([0-9a-f-]{36})');
  if new.kind = 'acc' and v_inv is not null and position(',' || v_inv || ',' in coalesce(current_setting('nt.zalo_fwd', true), '')) > 0 then return null; end if;
  select * into l from public.zalo_links where profile_id = new.recipient_id;
  if c->>'mode' = 'live' and (l.profile_id is null or not l."on" or l.blocked or new.kind = any(l.mute)) then return null; end if;
  if c->>'mode' = 'test' and l.profile_id is not null and (not l."on" or l.blocked or new.kind = any(l.mute)) then return null; end if;
  perform app.zalo_enqueue('notif', new.kind, new.recipient_id, coalesce(l.chat_id, '-'),
    coalesce(app.name_of(new.recipient_id), '?') || case when l.profile_id is null then ' (chưa liên kết Zalo)' else '' end,
    app.zalo_notif_text(new, c->>'app_url'), new.id);
  return null;
exception when others then
  return null;
end $$;

-- Nhận tin để gửi: tin chuyển tiếp mà file đã được đánh dấu gửi khách trên ERP (khi hẹn gửi sau) thì bỏ
create or replace function public.zalo_claim(p_id bigint) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare o public.zalo_outbox; c jsonb := app.zalo_cfg(); v_why text; v_month int;
begin
  select * into o from public.zalo_outbox where id = p_id and status = 'cho' and send_after <= now() for update skip locked;
  if o.id is null then return null; end if;
  if o.source in ('notif','event','fwd') then
    if c->>'mode' not in ('test','live') then v_why := 'Zalo đã tắt trước giờ gửi';
    elsif o.is_test and c->>'mode' = 'live' then v_why := 'Tin thử — đã chuyển sang chạy thật';
    elsif not o.is_test and c->>'mode' = 'test' then v_why := 'Đang chế độ thử nghiệm';
    elsif o.source = 'notif' and coalesce((c->>'skip_read')::boolean, true)
          and exists(select 1 from public.notifications n where n.id = o.notif_id and n.read_at is not null) then v_why := 'Người nhận đã xem trên ERP';
    elsif o.source = 'fwd' and exists(select 1 from public.out_invoice_files x where x.id = o.file_id and x.sent_at is not null) then v_why := 'Đã gửi khách trên ERP';
    elsif o.source = 'fwd' and exists(select 1 from public.out_invoice_files x join public.out_invoice_files y on y.invoice_id = x.invoice_id and y.kind = x.kind and y.version > x.version
                                       where x.id = o.file_id) then v_why := 'Đã có bản mới hơn';
    end if;
  end if;
  if v_why is null and o.source <> 'reply' then
    select count(*) into v_month from public.zalo_outbox
     where status = 'da_gui' and sent_at >= (date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh');
    if v_month >= coalesce((c->>'cap')::int, 2800) then v_why := 'Đã chạm trần ' || (c->>'cap') || ' tin/tháng'; end if;
  end if;
  if v_why is not null then
    update public.zalo_outbox set status = 'bo_qua', error = v_why where id = o.id; return null;
  end if;
  update public.zalo_outbox set status = 'dang_gui', attempts = attempts + 1, claimed_at = now() where id = o.id;
  return jsonb_build_object('id', o.id, 'chat_id', o.chat_id, 'text', o.text);
end $$;

-- ---------- Khách mở link (hàm máy chủ gọi) ----------
-- Trả {ok, ticket, drive_url, file_name} hoặc {ok:false, msg} (chữ hiện cho khách)
create or replace function public.zalo_share_open(p_token text) returns jsonb language plpgsql security definer set search_path = public, app, extensions as $$
declare s public.zalo_shares; fl public.out_invoice_files; v public.out_invoices; v_url text := app.setting('drive')->>'url'; v_cty text;
begin
  v_cty := coalesce(nullif(app.setting('company')->>'short', ''), 'Nam Trung');
  select * into s from public.zalo_shares where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if s.token_hash is null then return jsonb_build_object('ok', false, 'msg', 'Link không đúng. Vui lòng liên hệ nhân viên ' || v_cty || ' để nhận lại hóa đơn.'); end if;
  if s.expires_at < now() then return jsonb_build_object('ok', false, 'msg', 'Link đã hết hạn. Vui lòng liên hệ nhân viên ' || v_cty || ' để nhận lại hóa đơn.'); end if;
  select * into fl from public.out_invoice_files where id = s.file_id;
  select * into v from public.out_invoices where id = s.invoice_id;
  if v.status = 'huy' then return jsonb_build_object('ok', false, 'msg', 'Hóa đơn này đã hủy. Vui lòng liên hệ nhân viên ' || v_cty || '.'); end if;
  if exists(select 1 from public.out_invoice_files y where y.invoice_id = fl.invoice_id and y.kind = fl.kind and y.version > fl.version) then
    return jsonb_build_object('ok', false, 'msg', 'Bản ' || case when fl.kind = 'ky' then 'hóa đơn' else 'nháp' end || ' này đã được thay bằng bản mới hơn. Vui lòng xem bản mới ' || v_cty || ' vừa gửi.'); end if;
  if coalesce(v_url, '') = '' then return jsonb_build_object('ok', false, 'msg', 'Hệ thống lưu trữ chưa sẵn sàng. Vui lòng liên hệ nhân viên ' || v_cty || '.'); end if;
  update public.zalo_shares set opens = opens + 1, first_open_at = coalesce(first_open_at, now()), last_open_at = now() where token_hash = s.token_hash;
  if s.first_open_at is null then
    insert into public.out_events(invoice_id, action, note, data) values (v.id, 'zalo_open',
      'Link ' || case when fl.kind = 'ky' then 'HĐ đã ký' else 'HĐ nháp v' || fl.version end || ' gửi qua Zalo được mở lần đầu', jsonb_build_object('kind', fl.kind, 'version', fl.version));
  end if;
  return jsonb_build_object('ok', true, 'ticket', app.drive_new_ticket('view', fl.id, null, interval '2 minutes'), 'drive_url', v_url,
    'file_name', coalesce(nullif(fl.file_name, ''), case when fl.kind = 'ky' then 'HoaDon_' || coalesce(fl.so_hd, v.code) else 'HoaDonNhap_' || v.code end || '.pdf'));
end $$;

-- ---------- Sale nhắn bot "G <mã phiếu>" → đã gửi khách ----------
create or replace function app.zalo_mark_sent(p_profile uuid, p_code text) returns text language plpgsql security definer set search_path = public, app as $$
declare v public.out_invoices; fl public.out_invoice_files; n int; q text := upper(btrim(coalesce(p_code, '')));
begin
  if q = '' then return 'Nhắn kèm mã phiếu, VD: G XHD00012'; end if;
  select * into v from public.out_invoices where upper(code) = q;
  if v.id is null then
    select count(*) into n from public.out_invoices where upper(code) like '%' || q and status in ('da_nhap','xac_nhan_ky','da_ky');
    if n = 1 then select * into v from public.out_invoices where upper(code) like '%' || q and status in ('da_nhap','xac_nhan_ky','da_ky'); end if;
  end if;
  if v.id is null then return '❌ Không thấy phiếu "' || p_code || '". Nhắn đúng mã phiếu, VD: G XHD00012'; end if;
  perform set_config('request.jwt.claim.sub', p_profile::text, true); perform set_config('nt.scope', '', true);
  if not (app.is_acc() or app.in_tree(v.sale_id) or app.cskh_for(v.sale_id) = p_profile) then
    perform set_config('request.jwt.claim.sub', '', true); return '⛔ Bạn không phụ trách phiếu ' || v.code || '.'; end if;
  -- bản mới nhất chưa gửi: ưu tiên HĐ đã ký, rồi nháp
  select * into fl from public.out_invoice_files f where f.invoice_id = v.id and f.sent_at is null
     and f.version = (select max(x.version) from public.out_invoice_files x where x.invoice_id = v.id and x.kind = f.kind)
   order by (f.kind = 'ky') desc limit 1;
  if fl.id is null then perform set_config('request.jwt.claim.sub', '', true); return 'ℹ️ Phiếu ' || v.code || ' không còn bản nào chưa gửi khách.'; end if;
  if app.cskh_for(v.sale_id) = p_profile and not (app.is_acc() or app.in_tree(v.sale_id)) then
    update public.out_invoice_files set sent_at = now(), sent_by = p_profile where id = fl.id;
    insert into public.out_events(invoice_id, action, note, data, actor) values (v.id, 'sent', 'Đã gửi khách ' || case fl.kind when 'ky' then 'HĐ đã ký' else 'bản nháp v' || fl.version end || ' (CSKH, qua Zalo)', jsonb_build_object('kind', fl.kind, 'version', fl.version), p_profile);
  else
    perform public.out_file_sent(fl.id);
    update public.out_events set note = note || ' (qua Zalo)' where id = (select max(id) from public.out_events where invoice_id = v.id and action = 'sent');
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  return '✅ Đã ghi nhận gửi khách ' || case fl.kind when 'ky' then 'HĐ đã ký' else 'HĐ nháp v' || fl.version end || ' · ' || v.code || ' · ' || coalesce(v.buyer_name, '');
end $$;

-- Bọc hàm nhận tin bản 65: thêm lệnh G <mã phiếu>
alter function public.zalo_inbound(jsonb) rename to zalo_inbound_v65;
alter function public.zalo_inbound_v65(jsonb) set schema app;
create function public.zalo_inbound(p_update jsonb) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare u jsonb := coalesce(p_update->'result', p_update); m jsonb; v_chat text; v_text text; l public.zalo_links; v_cmd text[]; v_reply text; v_rid bigint;
begin
  if jsonb_typeof(u) = 'array' then u := u->0; end if;
  m := coalesce(u->'message', u);
  v_chat := m->'chat'->>'id'; v_text := btrim(coalesce(m->>'text', ''));
  v_cmd := regexp_match(v_text, '^(?:g|gửi|gui|đã gửi|da gui|dg)\s+(\S+)\s*$', 'i');
  if v_cmd is null or upper(coalesce(m->'chat'->>'chat_type', 'PRIVATE')) <> 'PRIVATE' or coalesce((m->'from'->>'is_bot')::boolean, false) then
    return app.zalo_inbound_v65(p_update);
  end if;
  select * into l from public.zalo_links where chat_id = v_chat;
  if l.profile_id is null then return app.zalo_inbound_v65(p_update); end if;
  update public.zalo_chats set last_seen = now(), last_text = left(v_text, 300) where chat_id = v_chat;
  v_reply := app.zalo_mark_sent(l.profile_id, v_cmd[1]);
  insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, text)
  values ('reply', 'reply', l.profile_id, coalesce(l.zalo_name, v_chat), v_chat, v_reply) returning id into v_rid;
  return jsonb_build_object('reply_id', v_rid);
end $$;

revoke all on function public.zalo_inbound(jsonb), public.zalo_share_open(text), app.zalo_inbound_v65(jsonb), app.zalo_mark_sent(uuid, text) from public, anon, authenticated;
revoke all on function public.zalo_claim(bigint) from public, anon, authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.zalo_inbound(jsonb), public.zalo_share_open(text), public.zalo_claim(bigint) to service_role;
  end if;
end $$;

-- Xem trước mẫu tin gửi khách (Admin, dữ liệu mẫu)
create or replace function public.zalo_fwd_preview(p_kind text, p_tpl text) returns text language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  return app.zalo_render(coalesce(nullif(btrim(p_tpl), ''), app.zalo_fwd_default(p_kind)), jsonb_build_object(
    'ten_kh', 'CÔNG TY TNHH THƯƠNG MẠI ABC', 'mst', '0101234567', 'tong', app.zalo_money(125600000), 'link', 'https://…/functions/v1/zalo?f=…',
    'so_ngay', coalesce((app.zalo_cfg()->'fwd'->>'days')::int, 30), 'cong_ty', coalesce(nullif(app.setting('company')->>'short', ''), 'Nam Trung'),
    'ma_phieu', 'XHD00012', 'so_hd', '00000123', 'ngay_hd', to_char(app.vn_today(), 'DD/MM/YYYY'), 'ban_cap_nhat', ''));
end $$;
create or replace function public.zalo_fwd_default_tpl(p_kind text) returns text language sql immutable as $$ select app.zalo_fwd_default(p_kind) $$;
revoke all on function public.zalo_fwd_preview(text, text), public.zalo_fwd_default_tpl(text) from public, anon;
grant execute on function public.zalo_fwd_preview(text, text), public.zalo_fwd_default_tpl(text) to authenticated;

reset search_path;
