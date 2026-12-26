// v80: Kho tờ khai — kế toán up .zip của 1 xe + 7 file lẻ của xe khác, tự nhận xe, ghép dòng; sale xem / tải PDF cắt theo phiếu; phân quyền
// Cần: restart.sh + apps-script-mock.mjs (:8091). File thật để ngoài repo: FX/APTHJ078_0711.zip (4 tờ + CO), FX/le/*.xls (7 tờ), FX/seed.sql (2 xe, HĐ, phiếu của a@)
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const { execSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const FX = process.env.FX; const SHOTS = process.env.SHOTS || '/tmp/v80-shots'; const TOKEN = 'e2e-backup-token-0123456789abcdef0123456789';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const PSQL = 'psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e'; const sql = q => execSync(`${PSQL} -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  sql(`insert into app.secrets(key, value) values ('backup_token_hash', encode(digest('${TOKEN}'::text, 'sha256'::text), 'hex')) on conflict (key) do update set value = excluded.value`);
  sql(`insert into settings(key, value) values ('drive', '{"url":"http://localhost:8091"}') on conflict (key) do update set value = excluded.value`);
  execSync(`${PSQL} -q -v ON_ERROR_STOP=1 -f ${path.join(FX, 'seed.sql')}`);
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }); global.B = browser; const H = { timeout: 12000 };
  const login = async (email, vp = { width: 1440, height: 900 }) => { const p = await (await browser.newContext({ viewport: vp, acceptDownloads: true, isMobile: vp.width < 600, hasTouch: vp.width < 600 })).newPage();
    p.on('pageerror', e => errors.push(`[${email}] PAGEERROR ${e.message}`));
    await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!'); await p.click('button[type=submit]'); await p.waitForSelector('h2.display', { timeout: 10000 }); return p; };
  // --- Kế toán up
  const k = await login('kt@nt.vn'); await k.goto(BASE + '#/hd/to-khai'); await k.waitForSelector('text=xe_1012APT');
  await k.click('button:has-text("Up tờ khai")');
  await k.setInputFiles('input[data-up]', [path.join(FX, 'APTHJ078_0711.zip'), ...fs.readdirSync(path.join(FX, 'le')).map(f => path.join(FX, 'le', f))]);
  await k.waitForSelector('text=Khớp 137/141 dòng của xe', H);
  ok(await k.locator('text=Khớp 82/82 dòng của xe').count() === 1, 'tự nhận 2 xe: 82 + 137 dòng trùng'); ok(await k.locator('text=4/4 tờ khai').count() === 1 && await k.locator('text=7/7 tờ khai').count() === 1, 'đủ 4/4 và 7/7 tờ');
  await k.screenshot({ path: SHOTS + '/1-up.png' });
  await k.click('button:has-text("Lưu & ghép 2 xe")'); await k.waitForSelector('text=Đã lưu 7 file', { timeout: 20000 }); await k.waitForSelector('text=Đã lưu 5 file');
  ok(await k.locator('text=141/141 dòng hàng có tờ khai · 68/68 HĐ đã ký đủ').count() === 1, 'xe 1012 đủ 141 dòng, 68 phiếu'); await k.screenshot({ path: SHOTS + '/2-luu.png' });
  await k.locator('button:text-is("Đóng")').first().click(); await k.waitForTimeout(800); await k.screenshot({ path: SHOTS + '/3-kho.png' });
  await k.locator('tr', { hasText: 'xe0711' }).click(); await k.waitForSelector('text=108803900660'); ok(await k.locator('text=正本CO_78.pdf').count() > 0, 'CO nằm trong kho xe'); await k.screenshot({ path: SHOTS + '/4-xe.png' });
  await k.locator('tr', { hasText: '108803900660' }).first().locator('button:has-text("PDF")').click(); await k.waitForSelector('[data-hd-viewer] canvas', { timeout: 20000 }); await k.locator('[data-hd-viewer] button:has-text("Đóng")').first().click();
  const [zip] = await Promise.all([k.waitForEvent('download', { timeout: 30000 }), k.click('button:has-text("Tải cả xe")')]); ok(fs.statSync(await zip.path()).size > 4e6, 'tải cả xe .zip');
  // --- Sale
  const a = await login('a@nt.vn'); await a.goto(BASE + '#/hd?tab=ky'); await a.waitForSelector('button:has-text("📑 Tờ khai")', { timeout: 15000 });
  await a.screenshot({ path: SHOTS + '/5-da-ky.png' });
  const code = sql("select code from out_invoices where code = 'RXHD00119'"); await a.fill('input[placeholder*="Tìm số HĐ"]', code); await a.waitForTimeout(500);
  await a.locator('button:has-text("📑 Tờ khai")').first().click(); await a.waitForSelector('[data-hd-viewer] canvas', { timeout: 20000 }); await a.waitForTimeout(1500);
  ok(await a.locator('[data-hd-viewer] canvas').count() === 3, 'phiếu 3 dòng / 2 tờ khai → đúng 3 trang hàng'); await a.screenshot({ path: SHOTS + '/6-sale-xem.png' });
  const [dl] = await Promise.all([a.waitForEvent('download'), a.click('[data-hd-viewer] button:has-text("Tải về")')]); fs.copyFileSync(await dl.path(), SHOTS + '/to-khai.pdf'); ok(/^To_khai_HD1275/.test(dl.suggestedFilename()), 'tên file: ' + dl.suggestedFilename());
  const box = async t => (await a.locator(t).first().boundingBox()).width; await a.locator('[data-hd-viewer] button:has-text("Đóng")').first().click(); await a.waitForTimeout(200); const w1 = await box('button:has-text("📑 Tờ khai")'), w2 = await box('button:text-is("Gộp")'); ok(w1 / w2 > 2.7 && w1 / w2 < 3.4, `nút Tờ khai to gấp ${(w1 / w2).toFixed(1)} lần nút Gộp`);
  let goi = 0; a.on('request', r => { if (r.url().endsWith('/rpc/tk_phieu') && r.method() === 'POST') goi++; }); const t0 = Date.now(); await a.locator('button:text-is("Gộp")').first().click(); await a.waitForSelector('[data-hd-viewer] canvas'); console.log('  mở bản gộp', Date.now() - t0, 'ms'); await a.waitForTimeout(1200);
  ok(await a.locator('[data-hd-viewer] canvas').count() === 7 && goi === 0, 'bản gộp 7 trang, không tải lại dữ liệu'); await a.locator('[data-hd-viewer] button:has-text("Đóng")').first().click(); await a.screenshot({ path: SHOTS + '/8-2-nut.png' });
  await a.goto(BASE + '#/hd/to-khai'); await a.waitForTimeout(600); ok(await a.locator('text=Bạn không có quyền').count() === 1, 'sale không vào được kho');
  const m = await login('a@nt.vn', { width: 390, height: 844 }); await m.goto(BASE + '#/hd?tab=ky'); await m.waitForSelector('button:has-text("📑 Tờ khai")'); await m.locator('button:has-text("📑 Tờ khai")').first().click(); await m.waitForSelector('[data-hd-viewer] canvas'); await m.waitForTimeout(800);
  // kéo mạnh hết tờ khai: khung vẫn phủ kín màn hình, trang nền không cuộn, đóng xong về đúng chỗ cũ
  const cdp = await m.context().newCDPSession(m); for (let i = 0; i < 4; i++) await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 500, yDistance: -900, speed: 4000 });
  const g = await m.evaluate(() => { const r = document.querySelector('[data-hd-viewer]').getBoundingClientRect(); const h = document.querySelector('[data-hd-viewer] button').getBoundingClientRect(); return { t: r.top, h: r.height, w: r.width, vh: innerHeight, vw: innerWidth, y: scrollY, cha: document.querySelector('[data-hd-viewer]').parentElement.tagName, dong: h.top }; });
  ok(g.t === 0 && g.h === g.vh && g.w === g.vw && g.vw === 390 && g.y === 0 && g.cha === 'BODY' && g.dong >= 0, 'kéo hết trang: khung phủ kín, nút Đóng còn trên màn hình ' + JSON.stringify(g)); await m.screenshot({ path: SHOTS + '/9-keo.png' });
  ok(await m.locator('button:has-text("Chia sẻ")').count() === 1, 'điện thoại có nút Chia sẻ'); await m.screenshot({ path: SHOTS + '/7-mobile.png' });
  await m.locator('[data-hd-viewer] button:has-text("Đóng")').first().click(); await m.evaluate(() => scrollTo(0, 700)); await m.waitForTimeout(200); const y0 = await m.evaluate(() => scrollY); await m.screenshot({ path: SHOTS + '/10-ds.png' });
  await m.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.textContent === 'Gộp').find(b => { const r = b.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight; }).click()); await m.waitForSelector('[data-hd-viewer] canvas'); await m.locator('[data-hd-viewer] button:has-text("Đóng")').first().click(); await m.waitForTimeout(200);
  ok(y0 > 0 && await m.evaluate(() => scrollY) === y0 && await m.evaluate(() => document.documentElement.scrollWidth) === 390, 'đóng khung: danh sách đứng đúng chỗ cũ, không tràn ngang');
  await browser.close(); console.log(errors.length ? errors.join('\n') : 'V80 E2E OK'); process.exit(errors.length ? 1 : 0);
})().catch(async e => { try { for (const c of global.B.contexts()) for (const p of c.pages()) await p.screenshot({ path: SHOTS + '/loi.png' }); } catch {}  console.error(errors.join('\n'), e); process.exit(1); });
