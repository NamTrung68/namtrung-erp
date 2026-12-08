-- =====================================================================
-- 0075 · Bản 73 (08/12/2026) — Sửa loại đơn nghỉ ĐÃ DUYỆT
--  Ca Đào Bích Ngọc 10–14/12: xin nghỉ phép năm nhưng chọn "Việc riêng có lương", giám đốc lỡ duyệt
--  → sổ phép cộng thừa 3,5 ngày, bảng công hiện R thay vì P. Trước bản này chỉ sửa loại khi đơn còn chờ duyệt.
--  Bản này: admin / BGĐ / HCNS sửa loại được cả đơn đã duyệt (quản lý vẫn chỉ sửa khi đơn chờ duyệt).
--  Sổ phép tính trực tiếp từ đơn đã duyệt nên đổi loại là sổ phép tự đúng; đổi sang phép năm vẫn kiểm đủ phép.
--  Chặn khi kỳ lương của tháng có ngày nghỉ đã chốt (closed) để không lệch phiếu lương đã chốt.
-- =====================================================================
set search_path = public, app, extensions;

create or replace function public.leave_change_type(p_id uuid, p_type text, p_note text default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare r public.leave_requests; lt_old record; lt record; v_avail numeric; h_old boolean; h_new boolean; v_closed date;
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
    v_avail := (public.leave_balance(r.profile_id, extract(year from r.start_date)::int)->>'available')::numeric;
    if v_avail < r.days then raise exception 'Phép năm còn % ngày, không đủ cho % ngày', v_avail, r.days; end if;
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

reset search_path;
