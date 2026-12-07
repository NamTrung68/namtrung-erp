// v69: tab "Phép còn lại" (Bảng công) — kế toán / giám đốc xem phép còn lại của mọi nhân sự; sale không thấy tab
// Cần: restart.sh (gateway + PostgREST + web tĩnh, build với SUPABASE_URL=http://localhost:54321)
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v69-shots';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const sql = q => execSync(`psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
require('fs').mkdirSync(SHOTS, { recursive: true });
const login = async (b, email) => { const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
  p.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!');
  await p.click('button[type=submit]'); await p.waitForSelector('h2.display', { timeout: 10000 }); return p; };

(async () => {
  const y = Number(sql('select extract(year from app.vn_today())'));
  sql(`insert into leave_entitlements(profile_id, year, entitled, carried, used_before) select id, ${y}, 12, 3, 2 from profiles where email = 'a@nt.vn' on conflict (profile_id, year) do update set entitled = 12, carried = 3, used_before = 2`);
  const browser = await chromium.launch();
  const p = await login(browser, 'kt@nt.vn');
  await p.goto(BASE + '#/hr/timesheet'); await p.waitForTimeout(1200);
  const tab = p.locator('button', { hasText: 'Phép còn lại' });
  ok(await tab.count() === 1, 'kế toán có tab Phép còn lại');
  ok(await p.locator('button', { hasText: 'Sổ phép năm' }).count() === 0, 'kế toán không có tab nhập sổ phép');
  await tab.click(); await p.waitForTimeout(1500);
  const txt = (await p.locator('tr', { hasText: 'Lê Văn Khơi' }).first().innerText()).replace(/\s+/g, ' ');
  console.log('  dòng sale A:', txt);
  const bal = Number(sql(`select (leave_balance(id, ${y})->>'balance') from profiles where email = 'a@nt.vn'`));
  ok(txt.split(' ').includes(bal.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })) || txt.split(' ').includes(bal.toLocaleString('vi-VN', { maximumFractionDigits: 1 })), 'số còn lại khớp server (' + bal + ')');
  ok(await p.locator('text=Tổng (').count() === 1, 'có dòng tổng');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('button', { hasText: 'Xuất Excel' }).click()]);
  ok(/^phep-con-lai-\d{4}\.csv$/.test(dl.suggestedFilename()), 'xuất Excel');
  await p.screenshot({ path: SHOTS + '/1-ke-toan.png', fullPage: true });
  const g = await login(browser, 'namtrung20266@gmail.com');
  await g.goto(BASE + '#/hr/timesheet'); await g.waitForTimeout(1200);
  ok(await g.locator('button', { hasText: 'Phép còn lại' }).count() === 1 && await g.locator('button', { hasText: 'Sổ phép năm' }).count() === 1, 'giám đốc có cả tab Phép còn lại và Sổ phép năm');
  const s = await login(browser, 'a@nt.vn');
  await s.goto(BASE + '#/hr/timesheet'); await s.waitForTimeout(1200);
  ok(await s.locator('button', { hasText: 'Phép còn lại' }).count() === 0, 'sale không thấy tab Phép còn lại');
  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); } console.log('V69 OK');
})().catch(e => { console.error(e); process.exit(1); });
