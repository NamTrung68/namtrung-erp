// v76: loại dòng HĐ đầu vào không thuộc hệ thống (từng dòng / cả HĐ) + khôi phục ở Bàn làm việc kế toán
// Cần: restart.sh (gateway + PostgREST + web tĩnh, build với SUPABASE_URL=http://localhost:54321)
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v76-shots';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const sql = q => execSync(`psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
require('fs').mkdirSync(SHOTS, { recursive: true });
const login = async (b, email, vp = { width: 1440, height: 900 }) => { const p = await (await b.newContext({ viewport: vp, deviceScaleFactor: 2 })).newPage();
  p.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!');
  await p.click('button[type=submit]'); await p.waitForSelector('h2.display', { timeout: 10000 }); return p; };
const nItems = so => Number(sql(`select count(*) from out_items where so_hd_vao = '${so}'`));
const nLoai = so => Number(sql(`select count(*) from out_items_loai where so_hd_vao = '${so}'`));

(async () => {
  // HĐ 203: 6 dòng chưa ghép (hàng bên khác APT xuất gộp); HĐ 1063: 1 dòng nạp nhầm
  const row = (so, kh, ncc, i) => `('CHUAKB-${so}-${i}', 1, 'Hàng ngoài ${so} dòng ${i}', 'Cái', 0.08, ${i * 10}, ${i * 1000}, '${so}', '${kh}', '2026-12-17', '${ncc}', ${i}, true)`;
  sql(`insert into out_items(ma_hang, part, ten, dvt, vat, sl_nhap, dg_nhap, so_hd_vao, ky_hieu, ngay_vao, ncc, stt_hd, ma_auto) values
    ${[1, 2, 3, 4, 5, 6].map(i => row('203', '1C26TAT', 'CÔNG TY TNHH ALPHATIC TRADING', i)).join(',')}, ${row('1063', 'C26TDT', 'PHÚC QUANG', 1)}`);
  const browser = await chromium.launch();
  const k = await login(browser, 'kt@nt.vn');
  await k.goto(BASE + '#/hd/kt'); await k.waitForTimeout(2000);
  ok(await k.locator('text=Dòng HĐ cần kế toán xử lý').count() === 1, 'khu dòng HĐ cần kế toán xử lý');
  ok(await k.locator('text=HĐ 203 · 1C26TAT').count() === 1 && await k.locator('text=HĐ 1063 · C26TDT').count() === 1, 'tóm tắt chưa ghép theo HĐ: 203 + 1063');
  await k.screenshot({ path: SHOTS + '/1-truoc-khi-loai.png', fullPage: false });

  // 1. Loại 1 dòng (HĐ 1063) — lý do mẫu "Nạp nhầm HĐ"
  await k.locator('div.flex-wrap', { hasText: 'CHUAKB-1063-1' }).locator('button', { hasText: /^Loại$/ }).click(); await k.waitForTimeout(400);
  ok(await k.locator('text=Loại 1 dòng HĐ khỏi hệ thống').count() === 1, 'hộp xác nhận loại 1 dòng');
  await k.locator('select').last().selectOption('Nạp nhầm HĐ');
  await k.screenshot({ path: SHOTS + '/2-hoi-ly-do.png' });
  await k.locator('button', { hasText: 'Loại khỏi hệ thống' }).click(); await k.waitForTimeout(1500);
  ok(nItems('1063') === 0 && nLoai('1063') === 1, 'HĐ 1063 rời ERP, vào bảng đã loại');
  ok(sql(`select ly_do from out_items_loai where so_hd_vao = '1063'`) === 'Nạp nhầm HĐ', 'lưu lý do mẫu');

  // 2. Tick 2 dòng HĐ 203 → loại, lý do tự ghi
  for (const i of [5, 6]) await k.locator('div.flex-wrap', { hasText: `CHUAKB-203-${i}` }).locator('input[type=checkbox]').check();
  await k.locator('button', { hasText: 'Loại 2 dòng đã chọn' }).click(); await k.waitForTimeout(400);
  await k.locator('select').last().selectOption('khac'); await k.locator('button', { hasText: 'Loại khỏi hệ thống' }).click(); await k.waitForTimeout(400);
  await k.locator('input').last().fill('Hàng của khách lẻ bên APT'); await k.locator('button', { hasText: 'Loại khỏi hệ thống' }).click(); await k.waitForTimeout(1500);
  ok(nItems('203') === 4 && nLoai('203') === 2, 'tick 2 dòng → loại 2 dòng');
  ok(sql(`select string_agg(distinct ly_do, ',') from out_items_loai where so_hd_vao = '203'`) === 'Hàng của khách lẻ bên APT', 'lưu lý do tự ghi');

  // 3. Loại cả HĐ 203 (4 dòng còn lại) — lý do mặc định
  await k.locator('span.inline-flex', { hasText: 'HĐ 203' }).locator('button', { hasText: 'Loại cả HĐ' }).click(); await k.waitForTimeout(400);
  ok(await k.locator('text=Loại 4 dòng HĐ khỏi hệ thống').count() === 1, 'loại cả HĐ lấy đủ 4 dòng chưa ghép');
  await k.locator('button', { hasText: 'Loại khỏi hệ thống' }).click(); await k.waitForTimeout(1800);
  ok(nItems('203') === 0 && nLoai('203') === 6, 'HĐ 203: toàn bộ 6 dòng đã loại');
  ok(await k.locator('text=Không có dòng lệch hay chưa ghép').count() === 1, 'khu cần xử lý sạch');
  ok(await k.locator('summary', { hasText: 'Đã loại khỏi hệ thống (7 dòng · 2 HĐ)' }).count() === 1, 'mục Đã loại: 7 dòng · 2 HĐ');

  // 4. Xem + khôi phục 1 dòng của HĐ 203
  await k.locator('summary', { hasText: 'Đã loại khỏi hệ thống' }).click(); await k.waitForTimeout(300);
  await k.locator('button', { hasText: /HĐ 203/ }).first().click(); await k.waitForTimeout(300);
  await k.screenshot({ path: SHOTS + '/3-da-loai.png', fullPage: true });
  await k.locator('div.flex-wrap', { hasText: 'CHUAKB-203-1' }).locator('button', { hasText: '↺ Khôi phục' }).click(); await k.waitForTimeout(300);
  await k.locator('button', { hasText: /^Khôi phục$/ }).click(); await k.waitForTimeout(1800);
  ok(nItems('203') === 1 && nLoai('203') === 5, 'khôi phục 1 dòng về ERP');
  ok(await k.locator('div.flex-wrap', { hasText: 'CHUAKB-203-1' }).locator('button', { hasText: 'Ghép tay' }).count() === 1, 'dòng khôi phục quay lại khu cần xử lý');
  await k.screenshot({ path: SHOTS + '/4-sau-khoi-phuc.png' });

  // Quyền sale / RLS bảng đã loại: kiểm ở supabase/tests/99zr_v76.sql
  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); } console.log('V76 E2E OK');
})().catch(e => { console.error(e); process.exit(1); });
