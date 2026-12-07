-- =====================================================================
-- 0072 · Bản 69 (07/12/2026) — Bảng "Phép còn lại" của toàn bộ nhân sự
--  Giám đốc / BGĐ / HCNS / Kế toán xem 1 bảng: được hưởng, tồn năm trước, tích lũy đến nay, đã dùng, chờ duyệt, còn lại
--  của mọi nhân sự đang làm (trước đây chỉ xem được từng người ở trang Xin nghỉ).
--  Số liệu tính đúng như leave_balance (cùng 1 công thức), không tính lại ở trình duyệt.
-- =====================================================================
set search_path = public, app, extensions;

drop function if exists public.leave_balances(int);
create or replace function public.leave_balances(p_year int default null)
returns table(profile_id uuid, full_name text, employee_code text, org_unit_id uuid, hire_date date,
              entitled numeric, carried numeric, used_before numeric, accrued numeric, used numeric, pending numeric,
              balance numeric, available numeric, configured boolean)
language plpgsql stable security definer set search_path = public, app as $$
declare p record; b jsonb;
begin
  if not app.has_role('admin', 'bgd', 'hcns', 'ke_toan') then raise exception 'Không có quyền xem phép của nhân sự'; end if;
  for p in select x.id, x.full_name, x.employee_code, x.org_unit_id, x.hire_date from public.profiles x where x.status = 'active' order by x.full_name loop
    b := public.leave_balance(p.id, p_year);
    profile_id := p.id; full_name := p.full_name; employee_code := p.employee_code; org_unit_id := p.org_unit_id; hire_date := p.hire_date;
    entitled := (b->>'entitled')::numeric; carried := (b->>'carried')::numeric; used_before := (b->>'used_before')::numeric;
    accrued := (b->>'accrued')::numeric; used := (b->>'used')::numeric; pending := (b->>'pending')::numeric;
    balance := (b->>'balance')::numeric; available := (b->>'available')::numeric; configured := (b->>'configured')::boolean;
    return next;
  end loop;
end $$;
revoke all on function public.leave_balances(int) from public, anon;
grant execute on function public.leave_balances(int) to authenticated;
