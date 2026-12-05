-- =====================================================================
-- 0069 · Bản 65 (05/12/2026) — Zalo Bot: nhận thông báo ERP qua Zalo (giai đoạn 1, nội bộ)
--  1. Nhân viên tự liên kết Zalo của mình với ERP bằng mã 6 số (lấy ở trang Tài khoản, nhắn mã cho bot).
--     Chỉ người đang đăng nhập ERP mới lấy được mã của chính mình → không thể gắn nhầm Zalo người khác.
--  2. Thông báo ERP (bảng notifications) thuộc các loại được bật → nhắn riêng qua Zalo cho người nhận
--     (VD: "Đã có HĐ nháp — gửi khách" cho sale, chờ duyệt giá, ticket…) kèm link mở đúng phiếu.
--  3. Sự kiện đang gửi Telegram (app.telegram) → gửi thêm vào nhóm / kênh Zalo được Admin bật.
--  4. An toàn: chế độ Tắt / Thử nghiệm (mọi tin chuyển hết cho người thử, ghi rõ "lẽ ra gửi cho ai") / Chạy thật;
--     bật tắt theo loại tin, theo người (người dùng tự tắt, Admin chặn), giờ yên lặng, trần tin/tháng
--     (gói miễn phí Zalo Bot ~3.000 tin/tháng), bỏ tin người nhận đã đọc trên ERP, nhật ký từng tin.
--  Gửi / nhận đi qua hàm máy chủ "zalo" (supabase/functions/zalo). Token bot lưu trong app.secrets.
--  Chỉ thêm bảng / hàm mới; app.telegram và set_secret được tạo lại giữ nguyên hành vi cũ.
-- =====================================================================
set search_path = public, app, extensions;

-- ---------- Cấu hình mặc định ----------
insert into public.settings(key, value, description) values ('zalo', jsonb_build_object(
  'mode', 'off',                                   -- off | test | live
  'testers', '[]'::jsonb,                          -- người nhận thay trong chế độ thử
  'kinds', jsonb_build_array('acc', 'approval', 'quote', 'support', 'ticket'),
  'quiet', jsonb_build_object('on', true, 'from', 21, 'to', 7),
  'cap', 2800,                                     -- trần tin gửi / tháng
  'skip_read', true,                               -- tin đến hạn mà người nhận đã đọc trên ERP thì bỏ
  'app_url', 'https://namtrung68.github.io/namtrung-erp/'
), 'Zalo Bot: nhận thông báo ERP qua Zalo') on conflict (key) do nothing;

create or replace function app.zalo_cfg() returns jsonb language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('mode', 'off', 'testers', '[]'::jsonb, 'kinds', '[]'::jsonb, 'quiet', jsonb_build_object('on', false, 'from', 21, 'to', 7),
           'cap', 2800, 'skip_read', true, 'app_url', '') || coalesce(app.setting('zalo'), '{}')
$$;

-- ---------- Bảng ----------
-- Zalo cá nhân của nhân viên (1 người ↔ 1 cuộc trò chuyện với bot)
create table if not exists public.zalo_links(
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  chat_id text not null unique,
  zalo_name text,
  "on" boolean not null default true,              -- người dùng tự bật / tắt
  blocked boolean not null default false,          -- Admin chặn
  mute text[] not null default '{}',               -- loại tin người dùng không muốn nhận
  linked_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fails int not null default 0
);
-- Mã liên kết 6 số (15 phút)
create table if not exists app.zalo_codes(
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null
);
-- Các cuộc trò chuyện bot đã thấy (nhóm, người chưa liên kết) — Admin đặt tên, chọn sự kiện cho nhóm
create table if not exists public.zalo_chats(
  chat_id text primary key,
  chat_type text not null default 'GROUP',
  title text,
  "on" boolean not null default false,
  events text[] not null default '{}',
  from_name text,
  last_text text,
  bad_tries int not null default 0,
  bad_at timestamptz,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
-- Hàng đợi + nhật ký tin gửi
create table if not exists public.zalo_outbox(
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  source text not null check (source in ('notif','event','test','reply')),
  kind text,
  recipient_id uuid references public.profiles(id) on delete set null,   -- người nhận thật (tin cá nhân)
  target text,                                     -- tên người / nhóm nhận thật (để đọc nhật ký)
  chat_id text not null,                           -- nơi gửi thực tế (chế độ thử: chat người thử)
  is_test boolean not null default false,
  notif_id bigint,
  text text not null,
  send_after timestamptz not null default now(),
  status text not null default 'cho' check (status in ('cho','dang_gui','da_gui','loi','bo_qua')),
  attempts int not null default 0,
  error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  zalo_msg_id text
);
create index if not exists zalo_outbox_due on public.zalo_outbox(send_after) where status = 'cho';
create index if not exists zalo_outbox_time on public.zalo_outbox(created_at desc);
create index if not exists zalo_outbox_rcpt on public.zalo_outbox(recipient_id, created_at desc);

alter table public.zalo_links enable row level security;
alter table public.zalo_chats enable row level security;
alter table public.zalo_outbox enable row level security;
revoke all on public.zalo_links, public.zalo_chats, public.zalo_outbox from anon;
revoke insert, update, delete on public.zalo_links, public.zalo_chats, public.zalo_outbox from authenticated;
grant select on public.zalo_links, public.zalo_chats, public.zalo_outbox to authenticated;
drop policy if exists zl_read on public.zalo_links;
create policy zl_read on public.zalo_links for select to authenticated using (profile_id = auth.uid() or app.is_admin());
drop policy if exists zc_read on public.zalo_chats;
create policy zc_read on public.zalo_chats for select to authenticated using (app.is_admin());
drop policy if exists zo_read on public.zalo_outbox;
create policy zo_read on public.zalo_outbox for select to authenticated using (app.is_admin() or (recipient_id = auth.uid() and not is_test));

-- Khóa nội bộ: CSDL gọi hàm máy chủ (x-zalo-key) + Zalo gọi webhook (X-Bot-Api-Secret-Token)
insert into app.secrets(key, value) values ('zalo_cron_key', encode(gen_random_bytes(24), 'hex')) on conflict (key) do nothing;
insert into app.secrets(key, value) values ('zalo_webhook_secret', encode(gen_random_bytes(24), 'hex')) on conflict (key) do nothing;

-- ---------- Tiện ích ----------
-- Bỏ thẻ HTML (tin Telegram) → chữ thường cho Zalo
create or replace function app.zalo_plain(t text) returns text language sql immutable as $$
  select replace(replace(replace(replace(regexp_replace(coalesce(t, ''), '<[^>]+>', '', 'g'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&amp;', '&')
$$;
-- Biểu tượng theo loại thông báo
create or replace function app.zalo_icon(k text) returns text language sql immutable as $$
  select case k when 'acc' then '🧾' when 'approval' then '✅' when 'quote' then '💰' when 'support' then '🆘' when 'ticket' then '🎫'
    when 'leave' then '🗓' when 'attendance' then '⏰' when 'customer' then '👤' when 'hr' then '👥' when 'payroll' then '💵'
    when 'birthday' then '🎂' when 'chuyen_phat' then '📦' when 'report' then '📝' else '🔔' end
$$;
-- Giờ được gửi sớm nhất (giờ yên lặng theo giờ VN)
create or replace function app.zalo_send_after(p_cfg jsonb) returns timestamptz language plpgsql stable as $$
declare q jsonb := coalesce(p_cfg->'quiet', '{}'); f int := coalesce((q->>'from')::int, 21); t int := coalesce((q->>'to')::int, 7);
        vn timestamp := now() at time zone 'Asia/Ho_Chi_Minh'; h int := extract(hour from vn); quiet boolean; nxt timestamp;
begin
  if not coalesce((q->>'on')::boolean, false) or f = t then return now(); end if;
  quiet := case when f > t then h >= f or h < t else h >= f and h < t end;
  if not quiet then return now(); end if;
  nxt := date_trunc('day', vn) + make_interval(hours => t);
  if nxt <= vn then nxt := nxt + interval '1 day'; end if;
  return nxt at time zone 'Asia/Ho_Chi_Minh';
end $$;

-- Gọi hàm máy chủ gửi ngay (không chờ lịch 1 phút)
create or replace function app.zalo_kick(p_id bigint default null) returns void language plpgsql security definer set search_path = public, app, extensions as $$
declare v_url text := replace(coalesce(app.setting('push')->>'url', ''), '/functions/v1/push', '/functions/v1/zalo');
begin
  if v_url not like '%/functions/v1/zalo' then return; end if;
  if not exists(select 1 from pg_extension where extname = 'pg_net') and not exists(select 1 from pg_namespace where nspname = 'net') then return; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using v_url, case when p_id is null then jsonb_build_object('due', true) else jsonb_build_object('id', p_id) end,
            jsonb_build_object('Content-Type', 'application/json', 'x-zalo-key', (select value from app.secrets where key = 'zalo_cron_key'));
  exception when others then null; end;
end $$;

-- Xếp 1 tin vào hàng đợi theo chế độ: off → bỏ; test → chuyển cho người thử (ghi rõ người nhận thật); live → gửi thật
create or replace function app.zalo_enqueue(p_source text, p_kind text, p_recipient uuid, p_chat text, p_target text, p_text text, p_notif bigint default null)
returns int language plpgsql security definer set search_path = public, app as $$
declare c jsonb := app.zalo_cfg(); v_mode text := c->>'mode'; v_after timestamptz; v_id bigint; n int := 0; t record;
begin
  if coalesce(p_chat, '') = '' or coalesce(btrim(p_text), '') = '' then return 0; end if;
  v_after := case when p_source in ('test','reply') then now() else app.zalo_send_after(c) end;
  if p_source in ('test','reply') or v_mode = 'live' then
    insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, notif_id, text, send_after)
    values (p_source, p_kind, p_recipient, p_target, p_chat, p_notif, left(p_text, 1990), v_after) returning id into v_id;
    if v_after <= now() then perform app.zalo_kick(v_id); end if;
    return 1;
  elsif v_mode = 'test' then
    for t in select l.chat_id, l.profile_id from public.zalo_links l
              where l.profile_id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(c->'testers', '[]')) x) and not l.blocked loop
      insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, is_test, notif_id, text, send_after)
      values (p_source, p_kind, p_recipient, p_target, t.chat_id, true, p_notif,
              left('🧪 THỬ NGHIỆM — chạy thật sẽ gửi cho: ' || coalesce(p_target, '?') || E'\n────────\n' || p_text, 1990), v_after) returning id into v_id;
      if v_after <= now() then perform app.zalo_kick(v_id); end if;
      n := n + 1;
    end loop;
    return n;
  end if;
  return 0;
end $$;

-- ---------- 1. Thông báo ERP → Zalo cá nhân ----------
create or replace function app.zalo_notif_text(n public.notifications, p_url text) returns text language sql stable as $$
  select app.zalo_icon(n.kind) || ' ' || n.title
      || case when coalesce(btrim(n.body), '') <> '' then E'\n' || n.body else '' end
      || case when coalesce(n.link, '') <> '' and coalesce(p_url, '') <> '' then E'\n👉 Mở ERP: ' || p_url || n.link else '' end
$$;

create or replace function app.trg_notif_zalo() returns trigger language plpgsql security definer set search_path = public, app as $$
declare c jsonb; l public.zalo_links;
begin
  c := app.zalo_cfg();
  if c->>'mode' not in ('test','live') then return null; end if;
  if not coalesce(c->'kinds', '[]') ? new.kind then return null; end if;
  select * into l from public.zalo_links where profile_id = new.recipient_id;
  -- chế độ thử vẫn mô phỏng cả người chưa liên kết, để thấy "lẽ ra gửi cho ai"
  if c->>'mode' = 'live' and (l.profile_id is null or not l."on" or l.blocked or new.kind = any(l.mute)) then return null; end if;
  if c->>'mode' = 'test' and l.profile_id is not null and (not l."on" or l.blocked or new.kind = any(l.mute)) then return null; end if;
  perform app.zalo_enqueue('notif', new.kind, new.recipient_id, coalesce(l.chat_id, '-'),
    coalesce(app.name_of(new.recipient_id), '?') || case when l.profile_id is null then ' (chưa liên kết Zalo)' else '' end,
    app.zalo_notif_text(new, c->>'app_url'), new.id);
  return null;
exception when others then
  return null;   -- Zalo lỗi không bao giờ chặn thông báo ERP
end $$;
drop trigger if exists notif_zalo on public.notifications;
create trigger notif_zalo after insert on public.notifications for each row execute function app.trg_notif_zalo();

-- ---------- 2. Sự kiện Telegram → nhóm / kênh Zalo ----------
create or replace function app.zalo_event(p_event text, p_text text) returns void language plpgsql security definer set search_path = public, app as $$
declare g record;
begin
  if app.zalo_cfg()->>'mode' not in ('test','live') then return; end if;
  for g in select chat_id, coalesce(nullif(title, ''), 'Nhóm ' || right(chat_id, 6)) title from public.zalo_chats where "on" and p_event = any(events) loop
    perform app.zalo_enqueue('event', p_event, null, g.chat_id, g.title, app.zalo_plain(p_text));
  end loop;
end $$;

-- Tạo lại app.telegram: giữ nguyên phần Telegram, thêm gửi Zalo (độc lập, Telegram tắt vẫn gửi Zalo)
create or replace function app.telegram(p_event text, p_text text)
returns void language plpgsql security definer set search_path = public, app as $$
declare
  v_cfg jsonb := coalesce(app.setting('telegram'), '{}');
  v_token text; v_chat text; v_req bigint;
begin
  begin perform app.zalo_event(p_event, p_text); exception when others then null; end;
  if coalesce((v_cfg->>'enabled')::boolean, false) is not true then return; end if;
  if v_cfg ? 'events' and not (v_cfg->'events') ? p_event then return; end if;
  select value into v_token from app.secrets where key = 'telegram_bot_token';
  v_chat := v_cfg->>'chat_id';
  if coalesce(v_token,'') = '' or coalesce(v_chat,'') = '' then return; end if;
  begin
    select net.http_post(
      url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
      body := jsonb_build_object('chat_id', v_chat, 'text', left(p_text, 3900), 'parse_mode', 'HTML', 'disable_web_page_preview', true),
      headers := '{"Content-Type":"application/json"}'::jsonb
    ) into v_req;
    insert into public.telegram_outbox(event, message, request_id) values (p_event, p_text, v_req);
  exception when others then
    insert into public.telegram_outbox(event, message, error) values (p_event, p_text, sqlerrm);
  end;
end $$;

-- ---------- 3. Tin bot nhận (webhook) ----------
-- p_update: nguyên gói Zalo gửi ({ok,result:{event_name,message}} hoặc {event_name,message})
-- Trả {reply_id} = tin trả lời đã xếp hàng (hàm máy chủ gửi ngay) hoặc null.
create or replace function public.zalo_inbound(p_update jsonb) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare u jsonb := coalesce(p_update->'result', p_update); m jsonb; v_chat text; v_type text; v_name text; v_text text; v_low text;
        v_code text; cd app.zalo_codes; l public.zalo_links; other uuid; ch public.zalo_chats; v_reply text; v_rid bigint;
begin
  if jsonb_typeof(u) = 'array' then u := u->0; end if;
  m := coalesce(u->'message', u);
  v_chat := m->'chat'->>'id'; v_type := upper(coalesce(m->'chat'->>'chat_type', 'PRIVATE'));
  v_name := coalesce(m->'from'->>'display_name', m->'from'->>'name'); v_text := btrim(coalesce(m->>'text', ''));
  if coalesce(v_chat, '') = '' or coalesce((m->'from'->>'is_bot')::boolean, false) then return jsonb_build_object('reply_id', null); end if;
  v_low := lower(v_text);

  insert into public.zalo_chats(chat_id, chat_type, from_name, last_text) values (v_chat, v_type, v_name, left(v_text, 300))
    on conflict (chat_id) do update set last_seen = now(), from_name = coalesce(excluded.from_name, zalo_chats.from_name), last_text = excluded.last_text, chat_type = excluded.chat_type
    returning * into ch;

  if v_type <> 'PRIVATE' then
    v_reply := '✅ ERP Nam Trung đã ghi nhận nhóm này. Admin vào ERP → Cấu hình → Zalo để đặt tên nhóm và chọn tin gửi vào đây.';
  else
    select * into l from public.zalo_links where chat_id = v_chat;
    v_code := substring(v_text from '(\d{6})');
    if v_code is not null then
      if ch.bad_tries >= 5 and ch.bad_at > now() - interval '1 hour' then
        v_reply := '⛔ Nhập sai mã quá nhiều lần. Thử lại sau 1 giờ.';
      else
        select * into cd from app.zalo_codes where code = v_code and expires_at > now();
        if cd.profile_id is null then
          update public.zalo_chats set bad_tries = case when bad_at > now() - interval '1 hour' then bad_tries + 1 else 1 end, bad_at = now() where chat_id = v_chat;
          v_reply := '❌ Mã không đúng hoặc đã hết hạn (mã dùng trong 15 phút). Vào ERP → Tài khoản → "Liên kết Zalo" để lấy mã mới.';
        elsif l.profile_id is not null and l.profile_id <> cd.profile_id then
          v_reply := '⚠️ Zalo này đang liên kết với ' || coalesce(app.name_of(l.profile_id), 'người khác') || '. Người đó hủy liên kết trên ERP trước, rồi gửi lại mã.';
        else
          delete from public.zalo_links where profile_id = cd.profile_id and chat_id <> v_chat;
          insert into public.zalo_links(profile_id, chat_id, zalo_name) values (cd.profile_id, v_chat, v_name)
            on conflict (profile_id) do update set chat_id = excluded.chat_id, zalo_name = excluded.zalo_name, linked_at = now(), fails = 0;
          delete from app.zalo_codes where profile_id = cd.profile_id;
          update public.zalo_chats set bad_tries = 0 where chat_id = v_chat;
          perform app.log('ZALO_LINK', 'zalo_links', cd.profile_id::text, jsonb_build_object('zalo_name', v_name));
          v_reply := '✅ Đã liên kết Zalo với ERP: ' || coalesce(app.name_of(cd.profile_id), '') || E'.\nTừ giờ thông báo ERP của bạn sẽ gửi vào đây.\nGõ TẮT để tạm dừng, BẬT để nhận lại.';
        end if;
      end if;
    elsif l.profile_id is null then
      v_reply := '👋 Đây là bot thông báo của ERP Nam Trung. Để nhận thông báo: vào ERP → Tài khoản → "Liên kết Zalo", lấy mã 6 số rồi gửi mã vào đây.';
    elsif v_low in ('tắt', 'tat', 'off', 'dừng', 'dung', 'stop') then
      update public.zalo_links set "on" = false where profile_id = l.profile_id;
      v_reply := '🔕 Đã tạm dừng nhận thông báo ERP qua Zalo. Gõ BẬT để nhận lại.';
    elsif v_low in ('bật', 'bat', 'on', 'start') then
      update public.zalo_links set "on" = true where profile_id = l.profile_id;
      v_reply := '🔔 Đã bật lại nhận thông báo ERP qua Zalo' || case when l.blocked then ' (Admin đang tạm khóa — liên hệ Admin)' else '' end || '.';
    else
      v_reply := 'Bot chỉ gửi thông báo từ ERP, chưa trả lời câu hỏi. Gõ TẮT để tạm dừng, BẬT để nhận lại. Mở ERP: ' || coalesce(app.zalo_cfg()->>'app_url', '');
    end if;
  end if;

  if v_reply is not null then
    insert into public.zalo_outbox(source, kind, recipient_id, target, chat_id, text)
    values ('reply', 'reply', (select profile_id from public.zalo_links where chat_id = v_chat), coalesce(v_name, v_chat), v_chat, v_reply) returning id into v_rid;
  end if;
  return jsonb_build_object('reply_id', v_rid);
end $$;

-- ---------- 4. Hàm cho máy chủ (service_role) ----------
create or replace function public.zalo_server_cfg() returns jsonb language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('token', (select value from app.secrets where key = 'zalo_bot_token'),
    'cron_key', (select value from app.secrets where key = 'zalo_cron_key'), 'webhook_secret', (select value from app.secrets where key = 'zalo_webhook_secret'))
$$;
-- Nhận 1 tin để gửi (khóa dòng, chỉ 1 lần). Kiểm lại chế độ, tin đã đọc, trần tháng ngay lúc gửi.
create or replace function public.zalo_claim(p_id bigint) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare o public.zalo_outbox; c jsonb := app.zalo_cfg(); v_why text; v_month int;
begin
  select * into o from public.zalo_outbox where id = p_id and status = 'cho' and send_after <= now() for update skip locked;
  if o.id is null then return null; end if;
  if o.source in ('notif','event') then
    if c->>'mode' not in ('test','live') then v_why := 'Zalo đã tắt trước giờ gửi';
    elsif o.is_test and c->>'mode' = 'live' then v_why := 'Tin thử — đã chuyển sang chạy thật';
    elsif not o.is_test and c->>'mode' = 'test' then v_why := 'Đang chế độ thử nghiệm';
    elsif o.source = 'notif' and coalesce((c->>'skip_read')::boolean, true)
          and exists(select 1 from public.notifications n where n.id = o.notif_id and n.read_at is not null) then v_why := 'Người nhận đã xem trên ERP';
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
create or replace function public.zalo_result(p_id bigint, p_ok boolean, p_error text default null, p_msg_id text default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare o public.zalo_outbox;
begin
  select * into o from public.zalo_outbox where id = p_id;
  if o.id is null then return; end if;
  if p_ok then
    update public.zalo_outbox set status = 'da_gui', sent_at = now(), error = null, zalo_msg_id = p_msg_id where id = p_id;
    update public.zalo_links set last_ok_at = now(), fails = 0 where chat_id = o.chat_id;
  else
    -- lỗi tạm: thử lại sau 2, 4 phút; quá 3 lần → lỗi hẳn
    update public.zalo_outbox set error = left(p_error, 500),
      status = case when attempts >= 3 then 'loi' else 'cho' end, send_after = now() + make_interval(mins => 2 * attempts) where id = p_id;
    update public.zalo_links set fails = fails + 1 where chat_id = o.chat_id;
  end if;
end $$;
-- Các tin đến hạn (lịch 1 phút / gọi "due")
create or replace function public.zalo_due(p_limit int default 30) returns bigint[] language sql stable security definer set search_path = public, app as $$
  select coalesce(array_agg(id order by id), '{}') from (select id from public.zalo_outbox where status = 'cho' and send_after <= now() order by id limit p_limit) x
$$;
-- Hàm máy chủ báo thông tin bot (getMe)
create or replace function public.zalo_bot_info(p_info jsonb) returns void language sql security definer set search_path = public, app as $$
  update public.settings set value = value || jsonb_build_object('bot', p_info), updated_at = now() where key = 'zalo'
$$;
revoke all on function public.zalo_inbound(jsonb), public.zalo_server_cfg(), public.zalo_claim(bigint), public.zalo_result(bigint, boolean, text, text),
  public.zalo_due(int), public.zalo_bot_info(jsonb) from public, anon, authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.zalo_inbound(jsonb), public.zalo_server_cfg(), public.zalo_claim(bigint), public.zalo_result(bigint, boolean, text, text),
      public.zalo_due(int), public.zalo_bot_info(jsonb) to service_role;
  end if;
end $$;

-- Lịch 1 phút: gửi tin đến hạn (sau giờ yên lặng / thử lại), dọn tin treo
create or replace function app.job_zalo() returns void language plpgsql security definer set search_path = public, app as $$
begin
  update public.zalo_outbox set status = 'loi', error = 'Không rõ kết quả (máy chủ không phản hồi) — không gửi lại để tránh trùng'
   where status = 'dang_gui' and claimed_at < now() - interval '10 minutes';
  if exists(select 1 from public.zalo_outbox where status = 'cho' and send_after <= now()) then perform app.zalo_kick(null); end if;
end $$;
select cron.schedule('nt_zalo', '* * * * *', 'select app.job_zalo()');

-- ---------- 5. RPC cho người dùng ----------
-- Lấy mã liên kết 6 số (15 phút) cho chính mình
create or replace function public.zalo_link_code() returns jsonb language plpgsql security definer set search_path = public, app, extensions as $$
declare v_code text; i int := 0;
begin
  if not app.is_active() then raise exception 'Chưa đăng nhập'; end if;
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0'); i := i + 1;
    exit when not exists(select 1 from app.zalo_codes where code = v_code and profile_id <> auth.uid()) or i > 20;
  end loop;
  delete from app.zalo_codes where expires_at < now();
  insert into app.zalo_codes(profile_id, code, expires_at) values (auth.uid(), v_code, now() + interval '15 minutes')
    on conflict (profile_id) do update set code = excluded.code, expires_at = excluded.expires_at;
  return jsonb_build_object('code', v_code, 'expires_at', now() + interval '15 minutes', 'bot', app.zalo_cfg()->'bot');
end $$;
-- Tự bật / tắt, chọn loại không nhận
create or replace function public.zalo_set_my(p_on boolean, p_mute text[] default null) returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not exists(select 1 from public.zalo_links where profile_id = auth.uid()) then raise exception 'Bạn chưa liên kết Zalo'; end if;
  update public.zalo_links set "on" = coalesce(p_on, "on"), mute = coalesce(p_mute, mute) where profile_id = auth.uid();
end $$;
-- Hủy liên kết (của mình, hoặc Admin hủy cho người khác)
create or replace function public.zalo_unlink(p_profile uuid default null) returns void language plpgsql security definer set search_path = public, app as $$
declare v uuid := coalesce(p_profile, auth.uid());
begin
  if not (v = auth.uid() or app.is_admin()) then raise exception 'Chỉ Admin hủy liên kết cho người khác'; end if;
  delete from public.zalo_links where profile_id = v;
  perform app.log('ZALO_UNLINK', 'zalo_links', v::text, '{}'::jsonb);
end $$;
-- Gửi thử cho chính mình (mọi chế độ)
create or replace function public.zalo_test_me() returns text language plpgsql security definer set search_path = public, app as $$
declare l public.zalo_links;
begin
  select * into l from public.zalo_links where profile_id = auth.uid();
  if l.profile_id is null then raise exception 'Bạn chưa liên kết Zalo'; end if;
  perform app.zalo_enqueue('test', 'test', auth.uid(), l.chat_id, app.name_of(auth.uid()),
    '✅ ERP Nam Trung: gửi thử thành công lúc ' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY') || '. Thông báo ERP của bạn sẽ đến đây.');
  return 'Đã xếp tin thử — xem Zalo sau vài giây';
end $$;
-- Admin: chặn / mở người nhận
create or replace function public.zalo_admin_block(p_profile uuid, p_blocked boolean) returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  update public.zalo_links set blocked = p_blocked where profile_id = p_profile;
end $$;
-- Admin: gửi thử cho 1 người đã liên kết hoặc 1 nhóm
create or replace function public.zalo_test_to(p_chat text) returns text language plpgsql security definer set search_path = public, app as $$
declare v_target text; v_rcpt uuid;
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  select profile_id, app.name_of(profile_id) into v_rcpt, v_target from public.zalo_links where chat_id = p_chat;
  if v_target is null then select coalesce(nullif(title, ''), 'Nhóm ' || right(chat_id, 6)) into v_target from public.zalo_chats where chat_id = p_chat; end if;
  if v_target is null then raise exception 'Bot chưa thấy cuộc trò chuyện này'; end if;
  perform app.zalo_enqueue('test', 'test', v_rcpt, p_chat, v_target, '✅ ERP Nam Trung: tin thử từ Admin ' || coalesce(app.name_of(auth.uid()), '') || ' lúc '
    || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY'));
  return 'Đã xếp tin thử cho ' || v_target;
end $$;
-- Admin: đặt tên nhóm, bật / tắt, chọn sự kiện
create or replace function public.zalo_chat_set(p_chat text, p_title text, p_on boolean, p_events text[]) returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  -- kênh riêng (PRIVATE) của người đã liên kết cũng nhận sự kiện được (VD: Giám đốc nhận tóm tắt sáng)
  update public.zalo_chats set title = nullif(btrim(p_title), ''), "on" = coalesce(p_on, false), events = coalesce(p_events, '{}') where chat_id = p_chat;
  if not found then raise exception 'Bot chưa thấy cuộc trò chuyện này'; end if;
end $$;
create or replace function public.zalo_chat_delete(p_chat text) returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  delete from public.zalo_chats where chat_id = p_chat;
end $$;
-- Admin: thống kê tháng này (đếm theo loại / trạng thái) + người chưa liên kết
create or replace function public.zalo_stats() returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare m0 timestamptz := date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh';
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ'; end if;
  return jsonb_build_object(
    'sent_month', (select count(*) from public.zalo_outbox where status = 'da_gui' and sent_at >= m0),
    'by_kind', (select coalesce(jsonb_object_agg(k, n), '{}') from (select coalesce(kind, '?') k, count(*) n from public.zalo_outbox where status = 'da_gui' and sent_at >= m0 group by 1) x),
    'pending', (select count(*) from public.zalo_outbox where status in ('cho','dang_gui')),
    'errors_7d', (select count(*) from public.zalo_outbox where status = 'loi' and created_at > now() - interval '7 days'),
    'unlinked', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]') from public.profiles p
                  where p.status = 'active' and not exists(select 1 from public.zalo_links l where l.profile_id = p.id)));
end $$;

-- Lưu token bot (thêm khóa zalo_bot_token vào danh sách secret được phép)
create or replace function public.set_secret(p_key text, p_value text)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_admin() then raise exception 'Chỉ Admin/BGĐ được đổi secret'; end if;
  if p_key not in ('telegram_bot_token', 'zalo_bot_token') then raise exception 'Secret không hợp lệ'; end if;
  insert into app.secrets(key, value, updated_by) values (p_key, p_value, auth.uid())
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform app.log('SECRET', 'secrets', p_key, jsonb_build_object('changed', true));
end $$;

revoke all on function public.zalo_link_code(), public.zalo_set_my(boolean, text[]), public.zalo_unlink(uuid), public.zalo_test_me(),
  public.zalo_admin_block(uuid, boolean), public.zalo_test_to(text), public.zalo_chat_set(text, text, boolean, text[]), public.zalo_chat_delete(text), public.zalo_stats() from public, anon;
grant execute on function public.zalo_link_code(), public.zalo_set_my(boolean, text[]), public.zalo_unlink(uuid), public.zalo_test_me(),
  public.zalo_admin_block(uuid, boolean), public.zalo_test_to(text), public.zalo_chat_set(text, text, boolean, text[]), public.zalo_chat_delete(text), public.zalo_stats() to authenticated;

reset search_path;
