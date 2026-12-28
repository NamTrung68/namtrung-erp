// v85: Đối soát xe của tôi tải nhanh (1.600 dòng) + bộ lọc đủ thông tin 4 tab Hóa đơn của tôi. Dữ liệu giả, tự nạp.
// Cần: build với SUPABASE_URL=http://localhost:54321 rồi restart.sh
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v85-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const errors = []; const ok = (c, m) => { if (!c) { errors.push('FAIL ' + m); console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const sql = q => execFileSync('psql', ['-h', '/var/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', 'nt_e2e', '-Atqv', 'ON_ERROR_STOP=1', '-c', q]).toString().trim();
(async () => {
  sql(`update profiles set manager_id = (select id from profiles where email='lead@nt.vn') where email='b@nt.vn';
    insert into acc_trucks(id, name, truck_date) select ('00000000-0000-0000-0084-'||lpad(k::text,12,'0'))::uuid, 'XH2612'||lpad(k::text,2,'0')||'001', date '2026-12-01'+k from generate_series(1,20) k;
    insert into acc_lines(truck_id, line_key, luong, status, sale_id, md, ma_dong, hh, apt_stt, ten_apt, sl_apt, dvt_apt, gia_nhap, gia_khach, bien_nt, issues)
      select ('00000000-0000-0000-0084-'||lpad((1+k%20)::text,12,'0'))::uuid, 'L'||k, 'A', case when k%50=0 then 'blocked' else 'ok' end, (select id from profiles where email=case when k%2=0 then 'a@nt.vn' else 'b@nt.vn' end), 'MD'||(3000+k%300), 'MD'||(3000+k%300)||'-'||k, 'HH'||k, k, (array['Ghế massage toàn thân','Máy hút bụi cầm tay','Kệ thép để hàng','Đèn LED âm trần'])[1+k%4]||' mẫu '||k, 10+k%90, 'chiếc', 100000+k, 103000+k, 0.03, case when k%50=0 then array['Thiếu giá khách'] else '{}'::text[] end from generate_series(1,1600) k;
    insert into out_items(id, ma_hang, part, ten, dvt, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, ngay_vao, acc_line_id)
      select l.id, l.ma_dong||'-1', 1, l.ten_apt, 'chiếc', 0.08, l.sl_apt, l.gia_nhap, l.md, l.sale_id, l.gia_khach, (2000+l.apt_stt%60)::text, '2026-12-05', l.id from acc_lines l where l.apt_stt <= 1200;
    insert into out_invoices(id, code, sale_id, buyer_name, tax_code, status, so_hd, ngay_hd, ma_tra_cuu, status_at)
      select t.id, 'XHD'||lpad(l.apt_stt::text,5,'0'), t.sale_id, (array['CÔNG TY TNHH ĐẠI PHÁT','HỘ KINH DOANH HÒA BÌNH','CÔNG TY CP MINH ANH'])[1+l.apt_stt%3], '01084'||lpad((l.apt_stt%3)::text,5,'0'), s, case when s='da_ky' then l.apt_stt::text end, case when s='da_ky' then date '2026-12-06'+(l.apt_stt%20) end, case when s='da_ky' then 'TC'||l.apt_stt||'ABCD' end, now() - l.apt_stt * interval '1 minute'
        from out_items t join acc_lines l on l.id=t.acc_line_id cross join lateral (select case when l.apt_stt<=16 then 'da_nhap' when l.apt_stt<=24 then 'tra_sua' when l.apt_stt<=30 then 'soan' when l.apt_stt<=40 then 'cho_nhap' when l.apt_stt<=46 then 'xac_nhan_ky' else 'da_ky' end s) z;
    insert into out_invoice_lines(invoice_id, item_id, sl, don_gia) select id, id, sl_nhap, gia_khach from out_items; analyze;`);
  const browser = await chromium.launch(); const H = { timeout: 6000 };
  const login = async (email, vp = { width: 1440, height: 900 }) => { const p = await (await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: vp.width < 600, hasTouch: vp.width < 600 })).newPage(); p.on('pageerror', e => errors.push(`[${email}] PAGEERROR ${e.message}`));
    await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!'); await p.click('button[type=submit]'); await p.waitForSelector('h2.display', H); return p; };
  const a = await login('lead@nt.vn');
  // --- 1. Đối soát xe của tôi
  let t0 = Date.now(); await a.goto(BASE + '#/acc/mine'); await a.waitForSelector('text=Tất cả dòng của tôi (1600)', H); console.log('  mở lần đầu', Date.now() - t0, 'ms');
  await a.click('button:has-text("Tất cả dòng của tôi")'); await a.fill('input[placeholder*="mã HH"]', 'ghe massage'); await a.waitForSelector('text=/ 400 dòng'); ok(true, 'tìm không dấu trong 1.600 dòng'); await a.screenshot({ path: SHOTS + '/1-doisoat.png' });
  await a.goto(BASE + '#/hd'); await a.waitForSelector('text=Chờ tôi duyệt nháp');
  await a.route('**/rest/v1/acc_lines*', async r => { await new Promise(x => setTimeout(x, 1500)); await r.continue(); });
  t0 = Date.now(); await a.goto(BASE + '#/acc/mine'); await a.waitForSelector('text=Tất cả dòng của tôi (1600)', H); ok(Date.now() - t0 < 800, `mở lại hiện ngay (${Date.now() - t0} ms) dù mạng chậm 1,5 giây`); await a.waitForSelector('text=Đang cập nhật…'); await a.waitForSelector('text=Đang cập nhật…', { state: 'detached' }); await a.unroute('**/rest/v1/acc_lines*');
  // --- 2. Bộ lọc
  const tab = async t => { await a.click(`button:has-text("${t}")`); await a.waitForTimeout(700); }; const rows = p => p.locator('div.divide-y > div.cursor-pointer').count();
  await a.goto(BASE + '#/hd'); await tab('Chờ tôi duyệt nháp'); ok(await rows(a) === 16, 'chưa lọc: 16 nháp');
  const o = 'input[placeholder*="Tìm mọi thông tin"]'; await a.fill(o, 'ghe massage'); await a.waitForTimeout(900);
  ok(await rows(a) === 4, 'lọc tên hàng ở Chờ duyệt nháp'); ok(await a.locator('text=/🔎 Ghế massage toàn thân/').count() === 4, 'hiện tên hàng khớp'); await a.screenshot({ path: SHOTS + '/2-loc-nhap.png' });
  await tab('Bị trả'); ok(await rows(a) === 3 , 'giữ bộ lọc khi đổi tab: Bị trả còn ' + await rows(a)); await a.screenshot({ path: SHOTS + '/3-bi-tra.png' });
  await tab('Đang xử lý'); ok(await rows(a) === 4, 'Đang xử lý còn ' + await rows(a));
  t0 = Date.now(); await tab('Đã ký'); await a.waitForSelector('text=/Tất cả 289/', H); ok(true, 'Đã ký: 289 phiếu khớp'); ok(await a.locator('input[placeholder*="Tìm số HĐ"]').count() === 0, 'không còn 2 ô tìm');
  await a.click('button:has-text("Lọc chi tiết")'); await a.fill('input[placeholder="VD: Đại Phát"]', 'dai phat'); await a.fill('input[type=date] >> nth=0', '2026-12-10'); await a.fill('input[type=date] >> nth=1', '2026-12-10'); await a.waitForTimeout(1000);
  const n = Number(sql(`select count(*) from out_invoices i join out_items t on t.id=i.id where i.status='da_ky' and t.ten like 'Ghế massage%' and i.buyer_name like '%ĐẠI PHÁT' and i.ngay_hd='2026-12-10'`)); ok(n > 0 && await rows(a) === n, `ghép khách + ngày + hàng = ${n}`); await a.screenshot({ path: SHOTS + '/4-da-ky-chi-tiet.png' });
  await a.click('button:has-text("Xóa lọc")'); await a.waitForSelector('text=/Tất cả 500/', H); ok(true, 'xóa lọc về như cũ');
  await a.fill(o, 'HH-khong-co'); await a.waitForSelector('text=Không có HĐ đã ký nào khớp bộ lọc', H); ok(true, 'không khớp → báo rõ');
  const m = await login('a@nt.vn', { width: 390, height: 844 }); await m.goto(BASE + '#/hd?tab=tra'); await m.waitForSelector(o); await m.fill(o, 'ke thep'); await m.click('button:has-text("Lọc chi tiết")'); await m.waitForTimeout(900); ok(await m.evaluate(() => document.documentElement.scrollWidth) === 390, 'điện thoại không tràn ngang'); await m.screenshot({ path: SHOTS + '/5-mobile.png' });
  await browser.close(); console.log(errors.length ? errors.join('\n') : 'V85 E2E OK'); process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(errors.join('\n'), e); process.exit(1); });
