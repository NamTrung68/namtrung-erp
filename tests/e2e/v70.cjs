// v70: admin tạo hộ / sửa đơn công (hủy đơn tạo nhầm + tạo lại đúng loại, duyệt ngay); khung nhắc quên chấm khi vào ERP
// Cần: restart.sh (gateway + PostgREST + web tĩnh, build với SUPABASE_URL=http://localhost:54321)
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v70-shots';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const sql = q => execSync(`psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
require('fs').mkdirSync(SHOTS, { recursive: true });
const login = async (b, email, vp = { width: 1440, height: 900 }) => { const p = await (await b.newContext({ viewport: vp })).newPage();
  p.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!');
  await p.click('button[type=submit]'); await p.waitForSelector('h2.display', { timeout: 10000 }); return p; };

(async () => {
  const prev = sql("select app.att_prev_workday(id) from profiles where email = 'b@nt.vn'");
  const d21 = sql("select (app.vn_today() - 5)::text");
  sql("update profiles set hire_date = '2026-01-01', work_schedule = 'office' where email in ('a@nt.vn','b@nt.vn')");
  // B chấm vào, quên chấm về ngày làm việc gần nhất; tạo nhầm "quên chấm đến" ngày d21 (đã duyệt)
  sql(`insert into attendance_events(profile_id, kind, at, work_date, status) select id, 'in', ('${prev}'::date + time '08:01') at time zone 'Asia/Ho_Chi_Minh', '${prev}', 'valid' from profiles where email = 'b@nt.vn'`);
  sql(`insert into attendance_requests(profile_id, kind, work_date, reason, req_time, status, confirm_in) select id, 'quen_cham_vao', '${d21}', 'Quên chấm công', '17:35', 'da_duyet', '17:35' from profiles where email = 'b@nt.vn'`);
  const browser = await chromium.launch();

  // 1. Nhân sự B vào ERP: thấy nhắc quên chấm về
  const b = await login(browser, 'b@nt.vn', { width: 390, height: 844 });
  await b.waitForTimeout(1200);
  ok(await b.locator('text=chưa chấm công đủ').count() === 1, 'trang Hôm nay có khung nhắc quên chấm');
  ok(await b.locator('text=Quên chấm công về').count() >= 1, 'nhắc đúng: quên chấm công về');
  await b.screenshot({ path: SHOTS + '/1-nhac-quen-cham.png' });
  await b.locator('button', { hasText: 'Tạo đơn quên chấm về' }).first().click(); await b.waitForTimeout(1500);
  ok(await b.locator('text=Tạo đơn công').count() >= 1, 'bấm nhắc → mở form tạo đơn');
  ok(await b.locator('input[type=date]').inputValue() === prev, 'form điền sẵn đúng ngày quên chấm');
  ok(await b.locator('select').first().inputValue() === 'quen_cham_ra', 'form chọn sẵn loại quên chấm về');
  await b.fill('input[type=time]', '17:40'); await b.fill('textarea', 'Quên chấm khi về');
  await b.screenshot({ path: SHOTS + '/2-form-dien-san.png' });
  await b.locator('button', { hasText: 'Gửi đơn' }).click(); await b.waitForTimeout(1500);
  ok(sql(`select status from attendance_requests where work_date = '${prev}' and kind = 'quen_cham_ra' and profile_id = (select id from profiles where email='b@nt.vn')`) === 'cho_duyet', 'đơn gửi đi chờ duyệt');
  await b.goto(BASE + '#/'); await b.waitForTimeout(1500);
  const vn = prev.split('-').reverse().join('/');
  ok(await b.locator('text=' + vn).count() === 0, 'gửi đơn xong → hết nhắc ngày ' + vn + ' (ngày khác chưa chấm vẫn nhắc)');

  // 2. Admin tạo hộ / sửa đơn
  const g = await login(browser, 'namtrung20266@gmail.com');
  await g.goto(BASE + '#/hr/attendance?tab=req'); await g.waitForTimeout(1200);
  await g.locator('button', { hasText: 'Tạo hộ / sửa đơn công' }).click(); await g.waitForTimeout(500);
  const dlg = g.locator('div[role=dialog], .fixed').filter({ hasText: 'Admin tạo hộ / sửa đơn công' }).last();
  const bid = sql("select id from profiles where email = 'b@nt.vn'");
  await dlg.locator('select').first().selectOption(bid);
  await dlg.locator('input[type=date]').fill(d21); await g.waitForTimeout(1200);
  ok(await dlg.locator('text=Xác nhận chấm công muộn (quên chấm đến)').count() >= 1, 'thấy đơn tạo nhầm của nhân sự ngày đó');
  await g.screenshot({ path: SHOTS + '/3-admin-tao-ho.png' });
  await dlg.locator('button', { hasText: 'Hủy đơn này' }).click(); await g.waitForTimeout(1000);
  ok(sql(`select status from attendance_requests where work_date = '${d21}' and kind = 'quen_cham_vao' and profile_id = '${bid}'`) === 'huy', 'admin hủy đơn tạo nhầm');
  await dlg.locator('select').nth(1).selectOption('quen_cham_ra');
  await dlg.locator('input[type=time]').fill('17:35'); await dlg.locator('textarea').fill('Bạn tạo nhầm loại, sửa lại quên chấm về');
  await dlg.locator('button', { hasText: 'Tạo hộ (duyệt ngay)' }).click(); await g.waitForTimeout(1500);
  ok(sql(`select status || '|' || confirm_out || '|' || decision_note from attendance_requests where work_date = '${d21}' and kind = 'quen_cham_ra' and profile_id = '${bid}'`) === 'da_duyet|17:35:00|Admin tạo hộ', 'admin tạo hộ: duyệt ngay, giờ về 17:35');
  await g.screenshot({ path: SHOTS + '/4-admin-da-sua.png' });

  // 3. Không phải admin: không có nút tạo hộ
  const h = await login(browser, 'hr@nt.vn');
  await h.goto(BASE + '#/hr/attendance?tab=req'); await h.waitForTimeout(1200);
  ok(await h.locator('button', { hasText: 'Tạo hộ / sửa đơn công' }).count() === 0, 'HCNS không có nút tạo hộ đơn công');
  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); } console.log('V70 OK');
})().catch(e => { console.error(e); process.exit(1); });
