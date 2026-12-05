// v66: tin soạn sẵn để sale chuyển tiếp cho khách — đầu-cuối với Zalo giả + Apps Script giả (không nhắn Zalo thật)
// Cần (như v65): restart.sh với FN_PORT=8000 cho gateway; hàm zalo chạy bằng Deno (ZALO_API_BASE=http://localhost:9911);
//   apps-script-mock.mjs (:8091) chạy với SB=http://localhost:54321 ANON=$(cat /var/tmp/anon.jwt) BACKUP_TOKEN=bk-v66
const { chromium } = require('playwright'); const { execSync } = require('child_process'); const http = require('http'); const crypto = require('crypto');
const BASE = 'http://localhost:8080/'; const GW = 'http://localhost:54321'; const SHOTS = process.env.SHOTS || '/tmp/v66-shots';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const sql = q => execSync(`psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
require('fs').mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- Zalo giả
const sent = []; const TOKEN = '777:test-token';
const zalo = http.createServer((req, res) => {
  let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
    const m = req.url.match(/^\/bot([^/]+)\/(\w+)$/); const body = raw ? JSON.parse(raw) : {};
    const out = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (!m || m[1] !== TOKEN) return out({ ok: false, description: 'Unauthorized' });
    if (m[2] === 'sendMessage') { sent.push(body); return out({ ok: true, result: { message_id: 'zm' + sent.length } }); }
    out({ ok: true, result: {} });
  });
}).listen(9911);
const lastTo = (chat, back = 0) => sent.filter(x => x.chat_id === chat).reverse()[back]?.text || '';
const kick = async () => (await fetch(GW + '/functions/v1/zalo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-zalo-key': sql("select value from app.secrets where key = 'zalo_cron_key'") }, body: JSON.stringify({ due: true }) })).json();
const userSays = async (chat, text) => (await fetch(GW + '/functions/v1/zalo?s=' + sql("select value from app.secrets where key = 'zalo_webhook_secret'"), { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ok: true, result: { event_name: 'message.text.received', message: { from: { id: chat, display_name: 'NV' }, chat: { id: chat, chat_type: 'PRIVATE' }, text } } }) })).json();
// tải 1 PDF lên Apps Script giả bằng vé upload, trả mã file Drive
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const upload = async name => { const t = sql("select app.drive_new_ticket('upload', null, 'HD nhap/test', interval '2 minutes')");
  const r = await (await fetch('http://localhost:8091', { method: 'POST', body: JSON.stringify({ action: 'upload', ticket: t, name, mime: 'application/pdf', data: PDF.toString('base64') }) })).json(); return r.id; };
const attach = (inv, drive, tong) => sql(`select set_config('request.jwt.claim.sub', (select id::text from profiles where email='kt@nt.vn'), false); select public.out_file_attach('${inv}', 'nhap', '${drive}', 'HD_nhap_test.pdf', 1, ${tong}, '0109066066')`);

(async () => {
  // chuẩn bị
  sql(`insert into app.secrets(key, value) values ('zalo_bot_token', '${TOKEN}'), ('backup_token_hash', '${crypto.createHash('sha256').update('bk-v66').digest('hex')}') on conflict (key) do update set value = excluded.value`);
  sql(`update settings set value = value || '{"url":"http://localhost:54321/functions/v1/push"}' where key = 'push'`);
  sql(`insert into settings(key, value) values ('drive', '{"url":"http://localhost:8091"}') on conflict (key) do update set value = excluded.value`);
  sql(`update settings set value = value || '{"mode":"live","quiet":{"on":false,"from":21,"to":7}}' where key = 'zalo'`);
  sql(`insert into zalo_links(profile_id, chat_id, zalo_name) select id, 'zc_a', 'Khơi Zalo' from profiles where email = 'a@nt.vn'`);
  const INV = '00000000-0000-0000-0066-00000000e001';
  sql(`insert into out_invoices(id, code, sale_id, buyer_name, tax_code, status) select '${INV}', 'XHD66101', id, 'CÔNG TY CP THIẾT BỊ MIỀN BẮC', '0109066066', 'cho_nhap' from profiles where email = 'a@nt.vn'`);

  // 1) Kế toán gắn HĐ nháp → sale nhận 2 tin đúng thứ tự
  attach(INV, await upload('nhap1.pdf'), 48250000); await kick();
  const note = lastTo('zc_a', 1), cust = lastTo('zc_a', 0);
  console.log('---- tin ①:\n' + note + '\n---- tin ② (chuyển tiếp cho khách):\n' + cust + '\n----');
  ok(note.startsWith('📤 HĐ nháp v1 · XHD66101') && note.includes('G XHD66101'), 'tin ① nội bộ đến trước');
  ok(cust.startsWith('Kính gửi Quý khách CÔNG TY CP THIẾT BỊ MIỀN BẮC') && cust.includes('48.250.000 đ') && !cust.includes('XHD66101'), 'tin ② gửi khách: đúng mẫu, không lộ mã nội bộ');
  ok(sent.filter(x => x.chat_id === 'zc_a').length === 2, 'không có tin "Đã có HĐ nháp" trùng');

  // 2) Khách bấm link (không đăng nhập) → PDF
  const link = cust.match(/https?:\/\/\S+\?f=[0-9a-f]{24}/)[0];
  const r1 = await fetch(link); const b1 = Buffer.from(await r1.arrayBuffer());
  ok(r1.status === 200 && r1.headers.get('content-type') === 'application/pdf' && b1.slice(0, 5).toString() === '%PDF-', 'link mở ra PDF');
  ok(/inline; filename="HD_nhap_test.pdf"/.test(r1.headers.get('content-disposition') || ''), 'tên file khi tải');
  ok(sql(`select count(*) from out_events where invoice_id = '${INV}' and action = 'zalo_open'`) === '1', 'lịch sử phiếu: link được mở lần đầu');
  const bad = await fetch(link.replace(/f=.*/, 'f=' + '0'.repeat(24))); ok(bad.status === 410 && (await bad.text()).startsWith('Link không đúng'), 'mã sai → chữ hướng dẫn');
  // khách mở bằng trình duyệt
  const browser = await chromium.launch();
  const cp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const resp = await cp.goto(link.replace(/f=.*/, 'f=' + '0'.repeat(24))); await cp.screenshot({ path: SHOTS + '/1-link-sai.png' });
  ok((await cp.textContent('body')).includes('liên hệ nhân viên'), 'trình duyệt hiện chữ tiếng Việt');

  // 3) Sale nhắn "G XHD66101" → ERP ghi đã gửi khách
  await userSays('zc_a', 'G XHD66101');
  ok(lastTo('zc_a').startsWith('✅ Đã ghi nhận gửi khách HĐ nháp v1 · XHD66101'), 'bot xác nhận đã gửi khách');
  ok(sql(`select (sent_at is not null)::text from out_invoice_files where invoice_id = '${INV}' and kind = 'nhap'`) === 'true', 'ERP: nháp đã gửi khách');

  // 4) Nháp v2 → link cũ không mở bản cũ
  sql(`update out_invoices set status = 'da_nhap' where id = '${INV}'`);
  attach(INV, await upload('nhap2.pdf'), 49000000); await kick();
  ok(lastTo('zc_a').includes('(Bản cập nhật lần 2 — thay cho bản đã gửi trước.)'), 'tin v2 ghi bản cập nhật');
  const r2 = await fetch(link); ok(r2.status === 410 && (await r2.text()).includes('đã được thay bằng bản mới hơn'), 'link v1 báo đã thay, không mở PDF cũ');

  // 5) Màn cấu hình mẫu tin
  const ad = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  ad.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await ad.goto(BASE); await ad.fill('input[type=email]', 'namtrung20266@gmail.com'); await ad.fill('input[type=password]', 'Test1234!');
  await ad.click('button[type=submit]'); await ad.waitForSelector('h2.display', { timeout: 10000 });
  await ad.goto(BASE + '#/admin/settings'); await ad.waitForTimeout(800); await ad.locator('button', { hasText: /^Zalo$/ }).first().click(); await ad.waitForTimeout(1500);
  const card = ad.locator('section', { hasText: 'Tin chuyển tiếp cho khách' }).first();
  await card.scrollIntoViewIfNeeded();
  ok((await card.textContent()).includes('Kính gửi Quý khách CÔNG TY TNHH THƯƠNG MẠI ABC'), 'xem trước mẫu mặc định');
  await card.locator('textarea').fill('Chào {ten_kh}, tổng {tong} đ. Xem HĐ: {link}'); await ad.waitForTimeout(800);
  ok((await card.textContent()).includes('Chào CÔNG TY TNHH THƯƠNG MẠI ABC, tổng 125.600.000 đ'), 'xem trước khi sửa mẫu');
  await card.screenshot({ path: SHOTS + '/2-mau-tin.png' });
  await card.locator('button', { hasText: 'Dùng mẫu mặc định' }).click(); await ad.waitForTimeout(600);
  await card.screenshot({ path: SHOTS + '/3-mau-mac-dinh.png' });

  await browser.close(); zalo.close();
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); } console.log('V66 OK');
})().catch(e => { console.error(e); process.exit(1); });
