// v67: nút "📤 Gửi khách (Zalo)" — gửi file PDF + lời nhắn qua bảng chia sẻ của máy, nhớ nhóm Zalo khách, xác nhận đã gửi
// Cần: restart.sh (gateway) + apps-script-mock.mjs (:8091, BACKUP_TOKEN=bk-v67). Không cần bot / hàm zalo.
// Trình duyệt thử không có bảng chia sẻ thật → giả lập navigator.share để bắt file + chữ thực tế được gửi.
const { chromium, devices } = require('playwright'); const { execSync } = require('child_process'); const crypto = require('crypto');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v67-shots';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const sql = q => execSync(`psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
require('fs').mkdirSync(SHOTS, { recursive: true });
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const upload = async name => { const t = sql("select app.drive_new_ticket('upload', null, 'HD nhap/test', interval '2 minutes')");
  return (await (await fetch('http://localhost:8091', { method: 'POST', body: JSON.stringify({ action: 'upload', ticket: t, name, mime: 'application/pdf', data: PDF.toString('base64') }) })).json()).id; };

(async () => {
  sql(`insert into app.secrets(key, value) values ('backup_token_hash', '${crypto.createHash('sha256').update('bk-v67').digest('hex')}') on conflict (key) do update set value = excluded.value`);
  sql(`insert into settings(key, value) values ('drive', '{"url":"http://localhost:8091"}') on conflict (key) do update set value = excluded.value`);
  const INV = '00000000-0000-0000-0067-00000000e001';
  sql(`insert into customers(id, contact_name, phone, customer_type, source, owner_id) select '00000000-0000-0000-0067-00000000c001', 'Khách E2E', '0912067067', 'nha_buon', 'khac', id from profiles where email = 'a@nt.vn'`);
  sql(`insert into out_invoices(id, code, sale_id, customer_id, buyer_name, tax_code, status) select '${INV}', 'XHD67101', id, '00000000-0000-0000-0067-00000000c001', 'CÔNG TY TNHH ĐIỆN MÁY HÀ NỘI', '0109067067', 'cho_nhap' from profiles where email = 'a@nt.vn'`);
  const drv = await upload('XHD67101_KH_0109067067_LeVanKhoi_noi-bo.pdf');
  sql(`select set_config('request.jwt.claim.sub', (select id::text from profiles where email='kt@nt.vn'), false); select public.out_file_attach('${INV}', 'nhap', '${drv}', 'XHD67101_KH_0109067067_LeVanKhoi_noi-bo.pdf', 1, 35700000, '0109067067')`);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(() => {   // bảng chia sẻ giả: ghi lại thứ được chia sẻ
    window.__shared = []; navigator.canShare = d => !!(d && d.files && d.files.length);
    navigator.share = async d => { const f = d.files[0]; window.__shared.push({ name: f.name, type: f.type, size: f.size, head: await f.slice(0, 5).text(), text: d.text || '' }); };
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await p.goto(BASE); await p.fill('input[type=email]', 'a@nt.vn'); await p.fill('input[type=password]', 'Test1234!');
  await p.click('button[type=submit]'); await p.waitForSelector('h2.display', { timeout: 10000 });
  await p.goto(BASE + '#/hd?tab=duyet'); await p.waitForTimeout(1500);
  const btn = p.locator('button', { hasText: 'Gửi khách' }).first();
  ok(await btn.count() === 1, 'dòng phiếu có nút 📤 Gửi khách (không cần mở HĐ)');
  await p.screenshot({ path: SHOTS + '/1-danh-sach.png' });
  await btn.click(); await p.waitForTimeout(2000);
  ok(await p.locator('text=Chưa lưu nhóm').count() === 1, 'chưa có nhóm → yêu cầu nhập');
  await p.fill('input[placeholder="VD: Nam Trung – Cty ABC"]', 'Nam Trung – Điện máy HN');
  await p.fill('input[placeholder="https://zalo.me/g/…"]', 'https://zalo.me/g/dmhn67');
  const msg = await p.locator('textarea').inputValue();
  ok(msg.startsWith('Kính gửi Quý khách CÔNG TY TNHH ĐIỆN MÁY HÀ NỘI') && msg.includes('35.700.000 đ') && msg.includes('📎 File PDF hóa đơn nháp gửi kèm'), 'lời nhắn soạn sẵn kèm file');
  await p.screenshot({ path: SHOTS + '/2-hop-gui.png' });
  await p.locator('button', { hasText: 'Chia sẻ vào Zalo' }).click(); await p.waitForTimeout(1200);
  const sh = await p.evaluate(() => window.__shared);
  console.log('  chia sẻ:', JSON.stringify(sh.map(x => ({ ...x, text: x.text.slice(0, 60) + '…' }))));
  ok(sh.length === 1 && sh[0].type === 'application/pdf' && sh[0].head === '%PDF-' && sh[0].size === PDF.length, 'chia sẻ đúng file PDF');
  ok(sh[0].name === 'HoaDonNhap_0109067067.pdf', 'tên file gửi khách không lộ mã phiếu / tên sale');
  ok(sh[0].text === msg, 'chia sẻ kèm lời nhắn');
  ok((await p.evaluate(() => navigator.clipboard.readText())) === msg, 'lời nhắn đã chép sẵn để dán');
  ok(await p.locator('text=Đã gửi vào nhóm').count() === 1, 'hỏi xác nhận đã gửi đúng nhóm');
  await p.screenshot({ path: SHOTS + '/3-xac-nhan.png' });
  await p.locator('button', { hasText: 'Đã gửi — ghi nhận' }).click(); await p.waitForTimeout(1200);
  ok(sql(`select (sent_at is not null)::text from out_invoice_files where invoice_id = '${INV}'`) === 'true', 'ERP ghi đã gửi khách');
  ok(sql("select zalo_group_name || '|' || zalo_group_link from customers where id = '00000000-0000-0000-0067-00000000c001'") === 'Nam Trung – Điện máy HN|https://zalo.me/g/dmhn67', 'lưu nhóm Zalo theo khách');
  // lần sau: nhớ nhóm, nút chuyển "Gửi lại khách"
  await p.reload(); await p.waitForTimeout(1500);
  await p.locator('button', { hasText: 'Gửi lại khách' }).first().click(); await p.waitForTimeout(1500);
  ok(await p.locator('text=💬 Nam Trung – Điện máy HN').count() === 1, 'lần sau tự nhắc đúng nhóm');
  ok(await p.locator('text=đã ghi "đã gửi khách" trước đó').count() === 1, 'báo bản này đã gửi rồi');
  await p.screenshot({ path: SHOTS + '/4-lan-sau.png' });

  // Bản 68 — máy tính Windows: có navigator.share nhưng bảng chia sẻ Windows không có Zalo → KHÔNG mở chia sẻ, dùng chép ảnh + chép lời nhắn
  const d = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'],
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
  await d.addInitScript(() => { window.__shared = []; navigator.canShare = () => true; navigator.share = async x => { window.__shared.push(x); }; });
  const q = await d.newPage(); q.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await q.goto(BASE); await q.fill('input[type=email]', 'a@nt.vn'); await q.fill('input[type=password]', 'Test1234!');
  await q.click('button[type=submit]'); await q.waitForSelector('h2.display', { timeout: 10000 });
  await q.goto(BASE + '#/hd?tab=duyet'); await q.waitForTimeout(1500);
  await q.locator('button', { hasText: 'Gửi lại khách' }).first().click(); await q.waitForTimeout(3000);
  ok(await q.locator('button', { hasText: 'Chia sẻ vào Zalo' }).count() === 0, 'máy tính: không mở bảng chia sẻ Windows (không có Zalo)');
  ok(await q.locator('text=Gửi từ máy tính (Zalo PC / Zalo Web)').count() === 1, 'máy tính: hiện 2 bước chép – dán');
  ok(await q.locator('button', { hasText: 'mở nhóm Nam Trung – Điện máy HN' }).count() === 1, 'máy tính: có nút mở nhóm Zalo (link đã lưu)');
  ok(await q.locator('img[alt="Ảnh hóa đơn"]').count() === 1, 'máy tính: vẽ sẵn ảnh hóa đơn');
  ok(await q.locator('button', { hasText: 'Đã gửi — ghi nhận' }).isDisabled(), 'chưa chép gì thì chưa cho ghi nhận');
  await q.locator('button', { hasText: 'Chép ảnh hóa đơn' }).click(); await q.waitForTimeout(800);
  const clipImg = await q.evaluate(async () => { const it = await navigator.clipboard.read(); const b = await it[0].getType('image/png'); const bmp = await createImageBitmap(b); return { type: b.type, w: bmp.width, h: bmp.height }; });
  console.log('  ảnh đã chép:', JSON.stringify(clipImg));
  ok(clipImg.type === 'image/png' && clipImg.w >= 1200 && clipImg.h > 300, 'bước 1: bộ nhớ tạm có ảnh PNG hóa đơn (dán vào Zalo)');
  await q.locator('button', { hasText: 'Chép lời nhắn' }).click(); await q.waitForTimeout(500);
  ok((await q.evaluate(() => navigator.clipboard.readText())).startsWith('Kính gửi Quý khách'), 'bước 2: đã chép lời nhắn');
  const [dl] = await Promise.all([q.waitForEvent('download'), q.locator('button', { hasText: 'Tải PDF' }).click()]);
  ok(dl.suggestedFilename() === 'HoaDonNhap_0109067067.pdf', 'máy tính: tải đúng file PDF');
  ok((await q.evaluate(() => window.__shared.length)) === 0, 'máy tính: không gọi bảng chia sẻ');
  await q.screenshot({ path: SHOTS + '/5-may-tinh.png' });
  ok(!(await q.locator('button', { hasText: 'Đã gửi — ghi nhận' }).isDisabled()), 'chép xong thì cho ghi nhận');

  // sale khác không gửi được phiếu của A
  const tokB = await (await fetch('http://localhost:54321/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: 'b@nt.vn', password: 'Test1234!' }) })).json();
  const rb = await fetch('http://localhost:54321/rest/v1/rpc/zalo_customer_pack', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'x', Authorization: 'Bearer ' + tokB.access_token }, body: JSON.stringify({ p_invoice: INV }) });
  ok(rb.status >= 400 && /Không có quyền/.test(await rb.text()), 'sale khác bị chặn');

  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); } console.log('V67 OK');
})().catch(e => { console.error(e); process.exit(1); });
