-- =====================================================================
-- 0079 · Bản 79 (23/12/2026) — Phép năm khi xin nghỉ sang năm sau
--  Lỗi: đơn nghỉ 04/01/2027 tạo trong tháng 12/2026 báo "Phép năm còn 0" vì năm 2027 chưa cộng tháng nào và chưa ai nhập phép tồn.
--  1. Phép tồn năm trước TỰ CHUYỂN (từ năm 2027), dùng đến 30/06. leave_entitlements.carried để trống = tự chuyển; có số = lấy số HCNS nhập.
--     Phép tồn tính trực tiếp từ sổ năm trước, nên nghỉ thêm trong năm cũ thì phép tồn tự giảm.
--  2. Xin nghỉ trước: tính cả phép cộng đến tháng nghỉ. "Còn xin được" luôn trừ đơn đã đặt cho các tháng sau và phần phép tồn mà
--     đơn năm sau đã dùng → không xin quá số phép.
--  3. leave_balance nhận thêm ngày nghỉ (p_start, p_end) để màn Xin nghỉ hiện đúng năm.
--  4. Đơn vắt qua 2 năm: ngày nào tính vào phép của năm đó.
--  Không đổi số liệu có sẵn.
-- =====================================================================
set search_path = public, app, extensions;
select public.backup_create('Trước khi cập nhật bản 79');

alter table public.leave_entitlements alter column carried drop not null;
alter table public.leave_entitlements alter column carried drop default;
comment on column public.leave_entitlements.carried is 'Tồn năm trước (dùng đến 30/06). Trống = tự chuyển từ sổ năm trước (bản 79)';

-- Phép cộng dồn đến hết tháng p_month của năm p_year (0 = chưa tháng nào)
create or replace function app.leave_accrued(p_profile uuid, p_year int, p_month int) returns numeric
language plpgsql stable security definer set search_path = public, app as $$
declare v_ent numeric; hire date; n int;
begin
  select entitled into v_ent from public.leave_entitlements where profile_id = p_profile and year = p_year;
  v_ent := coalesce(v_ent, app.setting_num('leave','annual_days'), 12);
  if coalesce(app.setting('leave')->>'accrual', 'monthly') <> 'monthly' then return v_ent; end if;
  -- Bản 28: tháng vào làm được tính nếu vào làm từ ngày 15 trở về trước
  select hire_date into hire from public.profiles where id = p_profile;
  select count(*) into n from generate_series(1, p_month) k
   where hire is null or make_date(p_year, k, 1) >= date_trunc('month', hire)::date + case when extract(day from hire) > 15 then interval '1 month' else interval '0' end;
  return least(v_ent, round(v_ent * n / 12.0, 2));
end $$;

-- Phép năm đã dùng / đang chờ trong 1 năm, theo tháng kết thúc. h1 = bắt đầu đến 30/06 (được dùng phép tồn). Đơn vắt 2 năm chỉ lấy phần thuộc năm đó
create or replace function app.leave_uses(p_profile uuid, p_year int) returns table(thang int, h1 boolean, ngay numeric, cho boolean)
language sql stable security definer set search_path = public, app as $$
  select 0, true, e.used_before, false from public.leave_entitlements e where e.profile_id = p_profile and e.year = p_year and e.used_before <> 0
  union all
  select extract(month from least(l.end_date, make_date(p_year, 12, 31)))::int, greatest(l.start_date, make_date(p_year, 1, 1)) <= make_date(p_year, 6, 30),
    case when extract(year from l.start_date) = extract(year from l.end_date) then l.days
         else app.leave_days(l.profile_id, greatest(l.start_date, make_date(p_year, 1, 1)), least(l.end_date, make_date(p_year, 12, 31)), l.part) end,
    l.status = 'cho_duyet'
  from public.leave_requests l
  where l.profile_id = p_profile and l.leave_type = 'phep_nam' and l.status in ('da_duyet', 'cho_duyet')
    and l.start_date <= make_date(p_year, 12, 31) and l.end_date >= make_date(p_year, 1, 1)
$$;

-- Năm p_year có tự chuyển phép tồn không (HCNS đã nhập số → không)
create or replace function app.leave_carry_auto(p_profile uuid, p_year int) returns boolean
language sql stable security definer set search_path = public, app as $$
  select p_year >= 2027 and not exists(select 1 from public.leave_entitlements where profile_id = p_profile and year = p_year and carried is not null)
$$;

-- Phép tồn mang sang năm p_year. p_pending = trừ cả đơn đang chờ duyệt của năm trước
create or replace function app.leave_carry(p_profile uuid, p_year int, p_pending boolean) returns numeric
language plpgsql stable security definer set search_path = public, app as $$
declare v_carry numeric; v_h1 numeric; v_all numeric;
begin
  if not app.leave_carry_auto(p_profile, p_year) then
    return coalesce((select carried from public.leave_entitlements where profile_id = p_profile and year = p_year), 0);
  end if;
  -- năm 2026 là năm đầu dùng sổ phép: chưa nhập sổ thì không biết đã nghỉ bao nhiêu → không tự chuyển
  if p_year = 2027 and not exists(select 1 from public.leave_entitlements where profile_id = p_profile and year = 2026) then return 0; end if;
  v_carry := app.leave_carry(p_profile, p_year - 1, p_pending);
  select coalesce(sum(ngay) filter (where h1), 0), coalesce(sum(ngay), 0) into v_h1, v_all from app.leave_uses(p_profile, p_year - 1) where p_pending or not cho;
  return greatest(0, app.leave_accrued(p_profile, p_year - 1, 12) + least(v_carry, v_h1) - v_all);
end $$;

drop function if exists public.leave_balance(uuid, int);
create or replace function public.leave_balance(p_profile uuid default null, p_year int default null, p_start date default null, p_end date default null)
returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare v_id uuid := coalesce(p_profile, auth.uid()); v_today date := app.vn_today(); cy int := extract(year from v_today)::int;
        y int := coalesce(p_year, extract(year from p_start)::int, cy); v_from int; v_h1 boolean; v_auto boolean;
        v_carry numeric; v_carry_p numeric; v_acc numeric; u1 numeric; u1p numeric; v_used numeric; v_all numeric; v_pending numeric;
        v_balance numeric; v_avail numeric; v_next numeric; v_ent numeric; v_before numeric; v_conf boolean;
begin
  if not (v_id = auth.uid() or app.can_see_hr() or app.in_mgmt(v_id)) then raise exception 'Không có quyền'; end if;
  if y > cy + 1 then raise exception 'Phép năm chỉ xin trước được đến hết năm %', cy + 1; end if;
  select entitled, used_before into v_ent, v_before from public.leave_entitlements where profile_id = v_id and year = y;
  v_conf := found; v_ent := coalesce(v_ent, app.setting_num('leave','annual_days'), 12);
  -- cộng dồn đến tháng nào: hôm nay, hoặc tháng nghỉ nếu xin trước
  v_from := case when y < cy then 12 when y = cy then extract(month from v_today)::int else 0 end;
  if p_end is not null and p_end >= make_date(y, 1, 1) then v_from := greatest(v_from, extract(month from least(p_end, make_date(y, 12, 31)))::int); end if;
  -- phép tồn chỉ dùng cho ngày nghỉ đến 30/06; dùng phép tồn trước
  v_h1 := case when p_start is not null then p_start <= make_date(y, 6, 30) else v_today <= make_date(y, 6, 30) end;
  v_auto := app.leave_carry_auto(v_id, y);
  v_carry := app.leave_carry(v_id, y, false); v_carry_p := app.leave_carry(v_id, y, true);
  select coalesce(sum(ngay) filter (where h1 and not cho), 0), coalesce(sum(ngay) filter (where h1), 0), coalesce(sum(ngay) filter (where not cho and thang <= v_from), 0),
         coalesce(sum(ngay) filter (where not cho), 0), coalesce(sum(ngay) filter (where cho), 0)
    into u1, u1p, v_used, v_all, v_pending from app.leave_uses(v_id, y);
  v_acc := app.leave_accrued(v_id, y, v_from);
  v_balance := v_acc + case when v_h1 then v_carry else least(v_carry, u1) end - v_used;
  -- còn xin được: không tháng nào từ nay đến cuối năm bị âm, kể cả đơn chờ duyệt và đơn đã đặt trước
  select min(app.leave_accrued(v_id, y, t) - (select coalesce(sum(u.ngay), 0) from app.leave_uses(v_id, y) u where u.thang <= t))
         + case when v_h1 then v_carry_p else least(v_carry_p, u1p) end
    into v_avail from generate_series(v_from, 12) t;
  -- đơn năm sau đã dùng phép tồn của năm này → không dùng lại
  if app.leave_carry_auto(v_id, y + 1) and exists(select 1 from app.leave_uses(v_id, y + 1)) then
    select min(app.leave_accrued(v_id, y + 1, t) - (select coalesce(sum(u.ngay), 0) from app.leave_uses(v_id, y + 1) u where u.thang <= t))
           + app.leave_carry(v_id, y + 1, true) into v_next from generate_series(1, 12) t;
    v_avail := least(v_avail, v_next);
  end if;
  return jsonb_build_object('year', y, 'entitled', v_ent, 'carried', v_carry, 'carry_auto', v_auto, 'used_before', coalesce(v_before, 0),
    'used', v_used, 'used_year', v_all, 'booked', v_all - v_used, 'pending', v_pending, 'balance', v_balance, 'available', v_avail,
    'accrued', v_acc, 'months', (select count(*) from public.profiles p, generate_series(1, v_from) k where p.id = v_id
        and (p.hire_date is null or make_date(y, k, 1) >= date_trunc('month', p.hire_date)::date + case when extract(day from p.hire_date) > 15 then interval '1 month' else interval '0' end)),
    'to_month', v_from, 'per_month', round(v_ent / 12.0, 2), 'mode', coalesce(app.setting('leave')->>'accrual', 'monthly'), 'configured', v_conf);
end $$;
revoke all on function public.leave_balance(uuid, int, date, date) from public, anon;
grant execute on function public.leave_balance(uuid, int, date, date) to authenticated;

-- Kiểm đủ phép cho 1 đơn (chưa tính đơn đó), từng năm một
create or replace function app.leave_check(p_profile uuid, p_start date, p_end date, p_part text, p_days numeric) returns void
language plpgsql stable security definer set search_path = public, app as $$
declare y int; y1 int := extract(year from p_start)::int; y2 int := extract(year from p_end)::int; s date; e date; d numeric; v_avail numeric; v_truoc numeric := 0;
begin
  for y in y1..y2 loop
    s := greatest(p_start, make_date(y, 1, 1)); e := least(p_end, make_date(y, 12, 31));
    d := case when y1 = y2 then p_days else app.leave_days(p_profile, s, e, p_part) end;
    v_avail := (public.leave_balance(p_profile, y, s, e)->>'available')::numeric;
    -- phần nghỉ ở năm trước của chính đơn này làm giảm phép tồn mang sang
    if app.leave_carry_auto(p_profile, y) then v_avail := v_avail - v_truoc; end if;
    if d > 0 and v_avail < d then
      raise exception 'Phép năm còn % ngày (tính cho năm %), không đủ cho % ngày. Chọn "Nghỉ không lương" cho phần thiếu.',
        replace(trim_scale(greatest(v_avail, 0))::text, '.', ','), y, replace(trim_scale(d)::text, '.', ',');
    end if;
    v_truoc := v_truoc + d;
  end loop;
end $$;
revoke all on function app.leave_accrued(uuid, int, int), app.leave_uses(uuid, int), app.leave_carry_auto(uuid, int), app.leave_carry(uuid, int, boolean),
  app.leave_check(uuid, date, date, text, numeric) from public, anon, authenticated;

-- Như bản 43, chỉ thay phần kiểm phép năm
create or replace function app.leave_before() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare lt record; v_on_behalf boolean;
begin
  if tg_op = 'INSERT' then
    v_on_behalf := new.profile_id is not null and new.profile_id <> auth.uid();
    if v_on_behalf and not (app.has_role('admin','bgd','hcns') or app.can_approve(new.profile_id)) then
      raise exception 'Chỉ quản lý hoặc HCNS được tạo đơn hộ';
    end if;
    if new.profile_id is null then new.profile_id := auth.uid(); end if;
    select * into lt from public.lookups where category = 'leave_type' and code = new.leave_type;
    if lt.code is null then raise exception 'Loại đơn không hợp lệ'; end if;
    if coalesce((lt.extra->>'hours')::boolean, false) then
      new.part := 'hours'; new.end_date := new.start_date;
      if new.from_time is null or new.to_time is null or new.to_time <= new.from_time then raise exception 'Nhập giờ đi và giờ về'; end if;
    elsif new.part = 'hours' and coalesce((lt.extra->>'work')::boolean, false) then
      -- Bản 43: công tác / gặp khách theo giờ (đi gặp khách rồi về thẳng)
      new.end_date := new.start_date;
      if new.from_time is null or new.to_time is null or new.to_time <= new.from_time then raise exception 'Nhập giờ đi và giờ về'; end if;
    elsif new.part = 'hours' then new.part := 'full';
    end if;
    if new.start_date < app.vn_today() and not v_on_behalf and new.leave_type not in ('om_dau','khong_phep') then
      raise exception 'Đơn cho ngày đã qua phải do quản lý/HCNS tạo hộ';
    end if;
    new.days := app.leave_days(new.profile_id, new.start_date, new.end_date, new.part);
    if new.days <= 0 and new.part <> 'hours' then raise exception 'Khoảng ngày không có ngày làm việc'; end if;
    new.late_notice := (lt.extra ? 'notice_days') and new.start_date < app.vn_today() + (lt.extra->>'notice_days')::int;
    if new.leave_type = 'phep_nam' then
      perform app.leave_check(new.profile_id, new.start_date, new.end_date, new.part, new.days);
    end if;
    if new.part <> 'hours' and exists(select 1 from public.leave_requests l where l.profile_id = new.profile_id and l.status in ('cho_duyet','da_duyet') and l.part <> 'hours'
               and daterange(l.start_date, l.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
               and (l.part = 'full' or new.part = 'full' or l.part = new.part)) then
      raise exception 'Trùng với đơn khác';
    end if;
    if v_on_behalf then new.status := 'da_duyet'; new.decided_by := auth.uid(); new.decided_at := now(); end if;
  end if;
  return new;
end $$;

-- Như bản 73, chỉ thay phần kiểm phép năm
create or replace function public.leave_change_type(p_id uuid, p_type text, p_note text default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare r public.leave_requests; lt_old record; lt record; h_old boolean; h_new boolean; v_closed date;
begin
  select * into r from public.leave_requests where id = p_id for update;
  if r.id is null then raise exception 'Không tìm thấy đơn'; end if;
  if r.status = 'cho_duyet' then
    if not (app.can_approve(r.profile_id) or (app.has_role('hcns', 'admin', 'bgd') and r.profile_id <> auth.uid())) then raise exception 'Bạn không có quyền duyệt đơn này'; end if;
  elsif r.status = 'da_duyet' then
    -- Bản 73: đơn đã duyệt ảnh hưởng sổ phép / bảng công → chỉ admin (giám đốc), BGĐ, HCNS sửa
    if not (app.is_admin() or (app.has_role('hcns', 'bgd') and r.profile_id <> auth.uid())) then
      raise exception 'Đơn đã duyệt chỉ admin / BGĐ / HCNS sửa loại được — quản lý chỉ sửa khi đơn còn chờ duyệt';
    end if;
    select pp.month into v_closed from public.payroll_periods pp
     where pp.status = 'closed' and pp.month between date_trunc('month', r.start_date)::date and date_trunc('month', r.end_date)::date limit 1;
    if v_closed is not null then raise exception 'Kỳ lương tháng % đã chốt — không sửa loại đơn được', to_char(v_closed, 'MM/YYYY'); end if;
  else
    raise exception 'Đơn đã từ chối / đã hủy — không sửa loại được';
  end if;
  if r.leave_type = p_type then return; end if;
  select * into lt from public.lookups where category = 'leave_type' and code = p_type and active;
  if lt.code is null then raise exception 'Loại đơn không hợp lệ'; end if;
  select * into lt_old from public.lookups where category = 'leave_type' and code = r.leave_type;
  h_old := r.part = 'hours'; h_new := coalesce((lt.extra->>'hours')::boolean, false) or (h_old and coalesce((lt.extra->>'work')::boolean, false));
  if h_old <> h_new then raise exception 'Không đổi được giữa đơn theo giờ và đơn theo ngày / buổi — nhờ nhân sự tạo lại đơn'; end if;
  if p_type = 'phep_nam' then
    -- đơn hiện chưa là phép năm nên chưa bị tính trong "available"
    perform app.leave_check(r.profile_id, r.start_date, r.end_date, r.part, r.days);
  end if;
  update public.leave_requests set leave_type = p_type,
    late_notice = (lt.extra ? 'notice_days') and r.created_at::date + 0 > r.start_date - (lt.extra->>'notice_days')::int,
    decision_note = trim(both ' ·' from coalesce(r.decision_note, '') || case when r.status = 'da_duyet' then ' · Sửa loại sau duyệt: ' else ' · Sửa loại: ' end
      || coalesce(lt_old.label, r.leave_type) || ' → ' || lt.label || coalesce(' (' || nullif(btrim(p_note), '') || ')', ''))
  where id = p_id;
  perform app.log('LEAVE_TYPE', 'leave_requests', p_id::text, jsonb_build_object('from', r.leave_type, 'to', p_type, 'note', p_note, 'status', r.status));
  perform app.notify(r.profile_id, 'approval', 'Đơn nghỉ ' || to_char(r.start_date, 'DD/MM') || case when r.status = 'da_duyet' then ' (đã duyệt)' else '' end || ' được sửa loại: ' || lt.label,
    'Người duyệt đổi từ "' || coalesce(lt_old.label, r.leave_type) || '"' || coalesce(' — ' || nullif(btrim(p_note), ''), ''), '#/hr/leave');
end $$;
revoke all on function public.leave_change_type(uuid, text, text) from public, anon;
grant execute on function public.leave_change_type(uuid, text, text) to authenticated;
