-- =====================================================================
-- 0073 · Bản 70 (07/12/2026) — Admin tạo hộ / sửa đơn công; nhắc quên chấm công hôm trước
--  1. Admin tạo đơn công HỘ nhân sự (quên chấm đến / quên chấm về / xác nhận công / công tác / xin muộn sớm):
--     bỏ qua quy tắc (thời hạn gửi, số lần/tháng, trùng đơn, kỳ lương đã chốt), DUYỆT NGAY, giờ khai = giờ chốt chính thức.
--     Dùng để sửa dữ liệu bảng công (VD nhân sự tạo nhầm "quên chấm đến" → admin hủy đơn sai, tạo hộ "quên chấm về").
--     Nhân sự được báo "admin đã tạo hộ". Chỉ role admin (không mở cho quản lý / HCNS).
--  2. Siết: nhân sự tự tạo đơn luôn ở trạng thái "chờ duyệt" (không tự ghi trạng thái / giờ chốt được).
--  3. Nhắc quên chấm: ngày làm việc gần nhất trước hôm nay mà chưa chấm đến (vắng không đơn) hoặc thiếu chấm về,
--     chưa có đơn nghỉ / đơn công (kể cả đang chờ duyệt) → 08:30 gửi thông báo + vào ERP thấy khung nhắc với nút tạo đơn.
-- =====================================================================
set search_path = public, app, extensions;

-- ---------- 1–2. Tạo đơn công: admin tạo hộ (duyệt ngay) / nhân sự tự tạo (chờ duyệt) ----------
create or replace function app.att_req_before() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare n int; lim int := coalesce(app.setting_num('attendance','forgot_limit'), 3)::int;
        back int := coalesce(app.setting_num('attendance','forgot_back_days'), 30)::int;
        v_ob boolean := auth.uid() is not null and new.profile_id is not null and new.profile_id <> auth.uid();
begin
  if v_ob then
    if not app.is_admin() then raise exception 'Chỉ admin được tạo đơn công hộ'; end if;
    if not exists(select 1 from public.profiles where id = new.profile_id) then raise exception 'Không tìm thấy nhân sự'; end if;
    if new.work_date > app.vn_today() and new.kind not in ('cong_tac','xin_muon_som') then raise exception 'Không tạo đơn công cho ngày chưa tới'; end if;
    if new.kind in ('quen_cham_vao','quen_cham_ra') then
      new.part := 'full'; new.minutes := null;
      if new.req_time is null then raise exception '%', case when new.kind = 'quen_cham_vao' then 'Nhập giờ vào làm' else 'Nhập giờ về' end; end if;
      new.confirm_in := case when new.kind = 'quen_cham_vao' then new.req_time end;
      new.confirm_out := case when new.kind = 'quen_cham_ra' then new.req_time end;
    elsif new.kind = 'xac_nhan_cong' then
      if new.confirm_in is null and new.confirm_out is null then raise exception 'Nhập giờ vào / giờ ra thực tế'; end if;
      if new.confirm_in is not null and new.confirm_out is not null and new.confirm_out <= new.confirm_in then raise exception 'Giờ ra phải sau giờ vào'; end if;
      new.req_time := null;
    else
      new.confirm_in := null; new.confirm_out := null; new.req_time := null;
    end if;
    new.status := 'da_duyet'; new.decided_by := auth.uid(); new.decided_at := now();
    new.decision_note := coalesce(nullif(btrim(new.decision_note), ''), 'Admin tạo hộ');
    return new;
  end if;

  new.profile_id := coalesce(auth.uid(), new.profile_id);
  -- nhân sự tự tạo: luôn chờ duyệt, giờ chốt do người duyệt ghi
  if auth.uid() is not null then
    new.status := 'cho_duyet'; new.decided_by := null; new.decided_at := null; new.decision_note := null; new.confirm_in := null; new.confirm_out := null;
  end if;
  if new.kind in ('quen_cham_vao','quen_cham_ra') then
    new.part := 'full'; new.minutes := null;
    if new.req_time is null then raise exception '%', case when new.kind = 'quen_cham_vao' then 'Nhập giờ bạn vào làm' else 'Nhập giờ bạn về' end; end if;
    if new.work_date > app.vn_today() then raise exception 'Không gửi đơn cho ngày chưa tới'; end if;
    if new.work_date < app.vn_today() - back then raise exception 'Chỉ gửi được đơn trong vòng % ngày', back; end if;
    if exists(select 1 from public.payroll_periods pp where pp.month = date_trunc('month', new.work_date)::date and pp.status = 'closed') then
      raise exception 'Kỳ lương tháng % đã chốt — liên hệ HCNS', to_char(new.work_date, 'MM/YYYY'); end if;
    if exists(select 1 from public.attendance_requests r where r.profile_id = new.profile_id and r.kind = new.kind and r.work_date = new.work_date and r.status in ('cho_duyet','da_duyet')) then
      raise exception 'Đã có đơn loại này cho ngày %', to_char(new.work_date, 'DD/MM/YYYY'); end if;
  elsif new.kind = 'xac_nhan_cong' then
    if new.work_date < app.vn_today() - 1 then raise exception 'Đơn xác nhận công phải gửi trong 24 giờ'; end if;
  end if;
  if new.kind in ('xac_nhan_cong','quen_cham_vao','quen_cham_ra') then
    select count(*) into n from public.attendance_requests
     where profile_id = new.profile_id and kind in ('xac_nhan_cong','quen_cham_vao','quen_cham_ra') and status <> 'huy' and status <> 'tu_choi'
       and date_trunc('month', work_date) = date_trunc('month', new.work_date);
    if n >= lim then raise exception 'Đã dùng hết % lần xác nhận công (quên chấm) trong tháng', lim; end if;
  end if;
  return new;
end $$;

drop policy if exists attr_ins on public.attendance_requests;
create policy attr_ins on public.attendance_requests for insert to authenticated with check (profile_id = auth.uid() or app.is_admin());

create or replace function app.att_req_after() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare lbl text := case new.kind when 'cong_tac' then 'Đơn công tác' when 'xac_nhan_cong' then 'Xác nhận công'
                     when 'quen_cham_vao' then 'Quên chấm công đến' when 'quen_cham_ra' then 'Quên chấm công về' else 'Xin đi muộn/về sớm' end;
        tm text := case when new.req_time is not null then ' · ' || case when new.kind = 'quen_cham_vao' then 'vào ' else 'về ' end || to_char(new.req_time, 'HH24:MI') else '' end;
        dt text := case when new.status = 'da_duyet' and coalesce(new.confirm_in, new.confirm_out) is not null
                     then 'Giờ chốt: ' || concat_ws(' – ', to_char(new.confirm_in, 'HH24:MI'), to_char(new.confirm_out, 'HH24:MI')) || coalesce(' · ' || new.decision_note, '') else new.decision_note end;
begin
  if tg_op = 'INSERT' and new.status = 'da_duyet' then
    -- Bản 70: admin tạo hộ (đã duyệt) → báo nhân sự, không gửi đi duyệt
    perform app.notify(new.profile_id, 'approval', lbl || ' ' || to_char(new.work_date,'DD/MM') || ' — admin đã tạo hộ (đã duyệt)', dt || ' · ' || new.reason, '#/hr/attendance?tab=req');
  elsif tg_op = 'INSERT' then
    perform app.notify_approvers(new.profile_id, 'approval', lbl || ': ' || app.name_of(new.profile_id), to_char(new.work_date,'DD/MM') || tm || ' · ' || new.reason, '#/hr/approvals');
    perform app.telegram('leave_request', '📝 <b>' || lbl || '</b> · ' || app.esc(app.name_of(new.profile_id)) || ' · ' || to_char(new.work_date, 'DD/MM/YYYY') || tm);
  elsif new.status is distinct from old.status and new.status in ('da_duyet','tu_choi') then
    perform app.notify(new.profile_id, 'approval', lbl || ' ' || to_char(new.work_date,'DD/MM') || (case new.status when 'da_duyet' then ' đã được duyệt' else ' bị từ chối' end), dt, '#/hr/attendance?tab=req');
  end if;
  return new;
end $$;

-- ---------- 3. Nhắc quên chấm ----------
-- Ngày d của nhân sự có thiếu chấm không: 'khong_cham' (vắng, không chấm đến / không đơn) | 'thieu_ra' (có vào, không có giờ về) | null
create or replace function app.att_gap(p_id uuid, d date) returns text
language plpgsql stable security definer set search_path = public, app as $$
declare p record; info jsonb; code text;
begin
  select * into p from public.profiles where id = p_id and status = 'active';
  if p.id is null or coalesce(p.work_schedule, '') in ('warehouse','none') or d >= app.vn_today() then return null; end if;
  info := app.day_info(p.id, p.work_schedule, p.hire_date, d); code := coalesce(info->>'code', '');
  if coalesce((info->>'dv')::numeric, 0) = 0 or code in ('', 'CN', 'Lễ') then return null; end if;
  -- đã có đơn đang chờ duyệt cho ngày này → không nhắc
  if exists(select 1 from public.leave_requests l where l.profile_id = p_id and l.status = 'cho_duyet' and d between l.start_date and l.end_date)
     or exists(select 1 from public.attendance_requests r where r.profile_id = p_id and r.work_date = d and r.status = 'cho_duyet') then return null; end if;
  if coalesce((info->>'absent')::numeric, 0) > 0 then return 'khong_cham'; end if;
  if coalesce((info->>'off')::numeric, 0) > 0 or code ~ '(CT|WFH)' then return null; end if;   -- nghỉ nửa ngày / công tác: không bắt chấm về
  if exists(select 1 from public.attendance_events e where e.profile_id = p_id and e.work_date = d and e.kind = 'out' and e.status <> 'rejected')
     or exists(select 1 from public.attendance_requests r where r.profile_id = p_id and r.work_date = d and r.status = 'da_duyet' and r.kind in ('quen_cham_ra','xac_nhan_cong','cong_tac')) then return null; end if;
  if exists(select 1 from public.attendance_events e where e.profile_id = p_id and e.work_date = d and e.kind = 'in' and e.status <> 'rejected')
     or exists(select 1 from public.attendance_requests r where r.profile_id = p_id and r.work_date = d and r.status = 'da_duyet' and r.kind = 'quen_cham_vao') then return 'thieu_ra'; end if;
  return null;
end $$;

-- Ngày làm việc gần nhất trước hôm nay của nhân sự (bỏ CN / lễ / ngày nghỉ theo lịch), tìm lùi tối đa 7 ngày
create or replace function app.att_prev_workday(p_id uuid) returns date
language plpgsql stable security definer set search_path = public, app as $$
declare p record; d date;
begin
  select * into p from public.profiles where id = p_id;
  for d in select (app.vn_today() - k) from generate_series(1, 7) k loop
    if app.day_value(p.work_schedule, d) > 0 and not exists(select 1 from public.holidays h where h.day = d) then return d; end if;
  end loop;
  return null;
end $$;

-- Cho chính người đăng nhập: các ngày thiếu chấm trong 7 ngày qua (mới nhất trước) — hiện khung nhắc khi vào ERP
create or replace function public.att_reminders()
returns table(work_date date, gap text) language plpgsql stable security definer set search_path = public, app as $$
declare d date;
begin
  if not app.is_active() then return; end if;
  for d in select (app.vn_today() - k) from generate_series(1, 7) k loop
    gap := app.att_gap(auth.uid(), d);
    if gap is not null then work_date := d; return next; end if;
  end loop;
end $$;
revoke all on function public.att_reminders() from public, anon;
grant execute on function public.att_reminders() to authenticated;

-- 08:30 (giờ VN) thứ 2–7: thông báo cho ai thiếu chấm ngày làm việc gần nhất (mỗi ngày nhắc 1 lần)
create or replace function app.job_att_remind() returns int
language plpgsql security definer set search_path = public, app as $$
declare p record; d date; g text; n int := 0; lk text;
begin
  if coalesce((app.setting('attendance')->>'remind_forgot')::boolean, true) is false then return 0; end if;
  for p in select id from public.profiles where status = 'active' and coalesce(work_schedule, '') not in ('warehouse','none') loop
    d := app.att_prev_workday(p.id); if d is null then continue; end if;
    g := app.att_gap(p.id, d); if g is null then continue; end if;
    lk := '#/hr/attendance?tab=req&gap=' || d || '&kind=' || case g when 'thieu_ra' then 'quen_cham_ra' else 'quen_cham_vao' end;
    if exists(select 1 from public.notifications x where x.recipient_id = p.id and x.link = lk) then continue; end if;
    perform app.notify(p.id, 'attendance',
      case g when 'thieu_ra' then '⏰ Bạn quên chấm công VỀ ngày ' else '⏰ Bạn chưa chấm công ngày ' end || to_char(d, 'DD/MM'),
      case g when 'thieu_ra' then 'Tạo đơn "Quên chấm công về" (ghi giờ về) để bảng công đúng.'
             else 'Nếu có đi làm: tạo đơn "Quên chấm công đến". Nếu nghỉ: tạo đơn nghỉ. Không có đơn sẽ tính vắng không phép.' end, lk);
    n := n + 1;
  end loop;
  return n;
end $$;
do $$ begin perform cron.unschedule('nt_att_remind'); exception when others then null; end $$;
select cron.schedule('nt_att_remind', '30 1 * * 1-6', 'select app.job_att_remind()');
