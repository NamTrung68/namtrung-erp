-- =====================================================================
-- 0074 · Bản 71 (07/12/2026) — Đơn công admin tạo hộ THAY giờ chấm thật
--  Lỗi: admin tạo hộ "Xác nhận công" (vào 08:00, ra 12:05) nhưng nhân sự đã có lần chấm vào thật (VD 11:25)
--  → bảng công vẫn lấy giờ chấm thật (xác nhận công chỉ điền lần chấm bị thiếu) → vẫn tính đi muộn.
--  Sửa: đơn admin tạo hộ đánh dấu override = true; giờ vào / ra trong đơn đó thay cả lần chấm thật.
--  Đơn quản lý duyệt bình thường giữ nguyên cách tính cũ. Đánh dấu lại các đơn admin đã tạo hộ trước bản này.
-- =====================================================================
set search_path = public, app, extensions;

alter table public.attendance_requests add column if not exists override boolean not null default false;

-- chạy sau att_req_before: chỉ đơn admin tạo hộ mới được override; nhân sự tự gửi không tự bật được
create or replace function app.att_req_override() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  new.override := auth.uid() is not null and new.profile_id <> auth.uid() and app.is_admin() and new.status = 'da_duyet';
  return new;
end $$;
drop trigger if exists att_req_override on public.attendance_requests;
create trigger att_req_override before insert on public.attendance_requests for each row execute function app.att_req_override();

create or replace function app.day_info(p_id uuid, p_schedule text, p_hire date, d date)
returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare cfg jsonb := coalesce(app.setting('attendance'),'{}'); dv numeric; off numeric := 0; paid_off numeric := 0; work_leave boolean := false;
        lpart text; codes text[] := '{}'; first_in timestamptz; last_out timestamptz; attended boolean; late int := 0; s_start time; s_end time;
        hrs record; l record; forgot boolean := false; holiday record; ci time; co time; ci_v time; co_r time; ci_o time; co_o time;
        wfull boolean := false; gio int4multirange := '{}'; phu int4multirange := '{}'; vang int4multirange := '{}'; sm int; em int; x int4range;
begin
  dv := app.day_value(p_schedule, d);
  if dv = 0 then return jsonb_build_object('dv', 0, 'code', 'CN'); end if;
  select * into holiday from public.holidays where day = d;
  if holiday.day is not null then return jsonb_build_object('dv', dv, 'code', 'Lễ', 'paid', case when holiday.paid then dv else 0 end, 'worked', 0); end if;
  if p_hire is not null and d < p_hire then return jsonb_build_object('dv', 0, 'code', ''); end if;
  for l in select r.*, lt.extra from public.leave_requests r left join public.lookups lt on lt.category = 'leave_type' and lt.code = r.leave_type
           where r.profile_id = p_id and r.status = 'da_duyet' and d between r.start_date and r.end_date loop
    -- Bản 43: đơn theo giờ ghi thành khoảng phút trong ngày. Gặp khách / công tác theo giờ = vẫn làm việc → che phút vắng;
    --         đi muộn / về sớm / ra ngoài theo giờ = vắng có báo → tính vào quỹ (gộp với giờ chấm thực tế, không cộng 2 lần)
    if l.part = 'hours' then
      if coalesce((l.extra->>'work')::boolean, false) then
        phu := phu + int4multirange(int4range(app.tmin(l.from_time), app.tmin(l.to_time))); work_leave := true; codes := codes || 'CT'::text;
      else
        gio := gio + int4multirange(int4range(app.tmin(l.from_time), app.tmin(l.to_time))); codes := codes || 'G'::text;
      end if;
    elsif coalesce((l.extra->>'work')::boolean, false) then
      work_leave := true; codes := codes || case l.leave_type when 'wfh' then 'WFH' else 'CT' end;
      if l.part = 'full' then wfull := true;
      elsif l.part = 'am' then phu := phu + int4multirange(int4range(0, app.tmin(coalesce((cfg->>'lunch_end')::time, '13:30'))));
      else phu := phu + int4multirange(int4range(app.tmin(coalesce((cfg->>'lunch_start')::time, '12:00')), 1440)); end if;
    else
      off := off + case when l.part = 'full' then dv else least(dv, 0.5) end; lpart := l.part;
      if coalesce((l.extra->>'paid')::boolean, false) then paid_off := paid_off + case when l.part = 'full' then dv else least(dv, 0.5) end; end if;
      codes := codes || case l.leave_type when 'phep_nam' then 'P' when 'khong_phep' then 'KP' when 'om_dau' then 'Ô' when 'khong_luong' then 'KL' when 'thai_san' then 'TS' else 'R' end;
    end if;
  end loop;
  off := least(off, dv); paid_off := least(paid_off, off);
  if p_schedule in ('warehouse','none') then
    attended := true;
  else
    select min(at) filter (where kind='in'), max(at) filter (where kind='out') into first_in, last_out
      from public.attendance_events where profile_id = p_id and work_date = d and status <> 'rejected';
    select bool_or(true), min(r.confirm_in) filter (where r.kind = 'xac_nhan_cong'), max(r.confirm_out) filter (where r.kind = 'xac_nhan_cong'),
           min(r.confirm_in) filter (where r.kind = 'quen_cham_vao'), max(r.confirm_out) filter (where r.kind = 'quen_cham_ra'),
           min(r.confirm_in) filter (where r.kind = 'xac_nhan_cong' and r.override), max(r.confirm_out) filter (where r.kind = 'xac_nhan_cong' and r.override)
      into forgot, ci, co, ci_v, co_r, ci_o, co_o from public.attendance_requests r
     where r.profile_id = p_id and r.work_date = d and r.status = 'da_duyet' and r.kind in ('xac_nhan_cong','quen_cham_vao','quen_cham_ra');
    forgot := coalesce(forgot, false);
    -- Bản 37: đơn quên chấm vào / về đã duyệt → giờ người duyệt chốt là giờ vào / ra chính thức (thay cả lần chấm muộn)
    if ci_v is not null then first_in := (d + ci_v) at time zone 'Asia/Ho_Chi_Minh'; end if;
    if co_r is not null then last_out := (d + co_r) at time zone 'Asia/Ho_Chi_Minh'; end if;
    -- Bản 71: đơn xác nhận công ADMIN TẠO HỘ → giờ vào / ra admin nhập thay cả lần chấm thật (sửa dữ liệu)
    if ci_o is not null then first_in := (d + ci_o) at time zone 'Asia/Ho_Chi_Minh'; end if;
    if co_o is not null then last_out := (d + co_o) at time zone 'Asia/Ho_Chi_Minh'; end if;
    -- Bản 28: giờ vào / ra người duyệt xác nhận (xem camera) thay cho lần chấm bị quên
    if first_in is null and ci is not null then first_in := (d + ci) at time zone 'Asia/Ho_Chi_Minh'; end if;
    if last_out is null and co is not null then last_out := (d + co) at time zone 'Asia/Ho_Chi_Minh'; end if;
    attended := first_in is not null or work_leave or forgot
      or exists(select 1 from public.attendance_requests r where r.profile_id = p_id and r.work_date = d and r.status = 'da_duyet' and r.kind = 'cong_tac');
    if off < dv and not wfull and (first_in is not null or not isempty(gio)) then
      s_start := case when lpart = 'am' then coalesce((cfg->>'lunch_end')::time, '13:30') else coalesce((cfg->>'start')::time, '08:00') end;
      s_end := case when extract(isodow from d) = 6 then coalesce((cfg->>'saturday_end')::time, '12:00') when lpart = 'pm' then coalesce((cfg->>'lunch_start')::time, '12:00') else coalesce((cfg->>'end')::time, '17:30') end;
      sm := app.tmin(s_start); em := app.tmin(s_end);
      -- khoảng vắng thực tế: từ giờ bắt đầu tới lúc vào, từ lúc ra tới giờ kết thúc (chỉ tính ngày đã qua)
      if first_in is not null then vang := vang + int4multirange(int4range(sm, greatest(sm, app.tmin((first_in at time zone 'Asia/Ho_Chi_Minh')::time)))); end if;
      if last_out is not null and d < app.vn_today() then vang := vang + int4multirange(int4range(least(em, app.tmin((last_out at time zone 'Asia/Ho_Chi_Minh')::time)), em)); end if;
      -- + giờ xin vắng (gộp, không cộng trùng) − giờ đi gặp khách / công tác; chỉ trong khung giờ làm
      vang := ((vang + gio) - phu) * int4multirange(int4range(sm, em));
      for x in select unnest(vang) loop late := late + (upper(x) - lower(x)); end loop;
    end if;
  end if;
  if d > app.vn_today() then
    return jsonb_build_object('dv', dv, 'code', array_to_string(codes, '+'), 'future', true, 'off', off, 'paid', paid_off, 'worked', 0, 'late', 0);
  end if;
  return jsonb_build_object('dv', dv, 'off', off, 'paid', paid_off, 'late', late, 'forgot', forgot,
    'worked', case when attended then dv - off else 0 end, 'absent', case when attended then 0 else dv - off end,
    'code', case when array_length(codes,1) > 0 and off >= dv then array_to_string(codes, '+')
                 when not attended and off < dv then array_to_string(codes || 'V'::text, '+')
                 when array_length(codes,1) > 0 then array_to_string(codes, '+') || case when dv - off = 0.5 then '½' else '' end
                 when dv = 0.5 then '½' else '✓' end);
end $$;

-- đơn admin đã tạo hộ trước bản này
update public.attendance_requests set override = true
 where decision_note = 'Admin tạo hộ' and status = 'da_duyet' and decided_by is not null and decided_by <> profile_id and not override;
