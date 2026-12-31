// v91: phiếu kẹt "chờ export" dù MISA đã phát hành → migration tự gỡ phiếu không đổi nội dung; phiếu có đổi thì kế toán bấm "Nhận HĐ đã phát hành".
// Cần: build với SUPABASE_URL=http://localhost:54321 rồi restart.sh
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v91-shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fail = 0; const ok = (c, m) => { if (!c) fail++; console.log(`  ${c ? '✓' : '✗'} ${m}`); };
const psql = (...x) => execFileSync('psql', ['-h', '/var/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', 'nt_e2e', '-Atqv', 'ON_ERROR_STOP=1', ...x]).toString().trim();
const st = c => psql('-c', `select status||'|'||coalesce(so_hd,'')||'|'||coalesce(ma_tra_cuu,'')||'|'||sua_sau_nhap from out_invoices where code='${c}'`);
const id = k => `00000000-0000-0000-0091-0000000000${k}`;
(async () => {
  psql('-c', `insert into out_items(id, ma_hang, ten, dvt, vat, sl_nhap, dg_nhap, md, sale_id) values ('${id('a1')}','HH91-1','Thảm điều hòa','Bộ',0.08,1000,76602,'MD9101',(select id from profiles where email='a@nt.vn'));
    insert into out_invoices(id, code, sale_id, buyer_name, tax_code, address, status, version, sua_sau_nhap) select ('${id('b')}'||k)::uuid, 'XHD9100'||k, (select id from profiles where email='a@nt.vn'), 'KHÁCH THỬ '||k, '0101234567', 'Hà Nội', 'cho_nhap', 2, true from generate_series(1,2) k;
    insert into out_invoice_lines(invoice_id, item_id, stt, sl, don_gia, vat) select ('${id('b')}'||k)::uuid, '${id('a1')}', 1, 10, 78900, 0.08 from generate_series(1,2) k;
    insert into out_misa(invoice_id, invoice_version, lan, ref_id, trang_thai, payload, tien_hang, tien_thue, tong_tt, so_hd, ma_tra_cuu, phat_hanh_at) select i.id, 1, 1, gen_random_uuid(), 'da_phat_hanh', app.out_misa_payload(i.id, null), 789000, 63120, 852120, '0000'||right(i.code,4), 'MA_'||i.code, now() from out_invoices i where code like 'XHD9100_';
    update out_invoices set address = 'Hải Phòng' where code = 'XHD91002';`.replace(/'00000000-0000-0000-0091-0000000000b'/g, `'${id('b')}'`));
  psql('-f', 'supabase/migrations/0089_v91.sql');
  ok(st('XHD91001') === 'da_ky|00001001|MA_XHD91001|false', 'migration gỡ phiếu không đổi nội dung: ' + st('XHD91001')); ok(st('XHD91002').startsWith('cho_nhap|'), 'phiếu có đổi nội dung giữ nguyên');
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 950 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => ok(false, 'lỗi JS: ' + e.message));
  await p.goto(BASE); await p.fill('input[type=email]', 'kt@nt.vn'); await p.fill('input[type=password]', 'Test1234!'); await p.click('button[type=submit]'); await p.waitForSelector('h2.display');
  await p.goto(BASE + '#/hd/kt'); await p.waitForSelector('text=XHD91002'); ok(await p.locator('text=mở phiếu, bấm “Nhận HĐ đã phát hành”').count() > 0, 'danh sách chỉ đúng việc tiếp theo');
  await p.goto(BASE + '#/out?inv=' + id('b2')); await p.waitForSelector('button:has-text("Nhận HĐ đã phát hành")'); await p.waitForTimeout(400); await p.screenshot({ path: SHOTS + '/1.png' });
  await p.click('button:has-text("Nhận HĐ đã phát hành")'); await p.click('button:text-is("Nhận HĐ")'); await p.waitForSelector('text=ghi lý do nhận HĐ này'); ok(true, 'khác nội dung mà không ghi lý do → báo rõ');
  await p.click('button:has-text("Nhận HĐ đã phát hành")'); await p.getByLabel('Lý do / ghi chú').or(p.locator('input:focus, textarea:focus')).first().fill('Đã sửa địa chỉ trên MISA'); await p.click('button:text-is("Nhận HĐ")');
  await p.waitForSelector('text=Đã ký HĐ số'); await p.waitForTimeout(400); await p.screenshot({ path: SHOTS + '/2.png' }); ok(st('XHD91002') === 'da_ky|00001002|MA_XHD91002|false', 'kế toán nhận HĐ: ' + st('XHD91002'));
  await b.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
