// v65: Zalo Bot — kiểm thử đầu-cuối với "Zalo giả" (không nhắn Zalo thật)
// Cần: tests/e2e/restart.sh (gateway chạy với FN_PORT=8000) + hàm máy chủ chạy bằng Deno:
//   SUPABASE_URL=http://localhost:54321 SUPABASE_SERVICE_ROLE_KEY=$(cat /var/tmp/service.jwt) ZALO_API_BASE=http://localhost:9911 \
//   deno run -A supabase/functions/zalo/index.ts
// Script tự dựng Zalo giả ở cổng 9911, ghi lại mọi tin bot gửi.
const { chromium } = require('playwright'); const { execSync } = require('child_process'); const http = require('http');
const BASE = 'http://localhost:8080/'; const GW = 'http://localhost:54321'; const SHOTS = process.env.SHOTS || '/tmp/v65-shots';
const errors = []; const ok = (c, m) => { if (!c) errors.push('FAIL ' + m); else console.log('  ✓ ' + m); };
const sql = q => execSync(`psql -h /var/tmp/pg -p 5433 -U postgres -d nt_e2e -Atqc "${q.replace(/"/g, '\\"')}"`).toString().trim();
require('fs').mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- Zalo giả
const sent = []; let hook = null; const TOKEN = '777:test-token';
const zalo = http.createServer((req, res) => {
  let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
    const m = req.url.match(/^\/bot([^/]+)\/(\w+)$/); const body = raw ? JSON.parse(raw) : {};
    const out = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (!m || m[1] !== TOKEN) return out({ ok: false, error_code: 401, description: 'Unauthorized' });
    if (m[2] === 'getMe') return out({ ok: true, result: { id: 'bot1', account_name: 'bot nam trung 1', account_type: 'BASIC', can_join_groups: true } });
    if (m[2] === 'setWebhook') { hook = body; return out({ ok: true, result: { url: body.url, updated_at: Date.now() } }); }
    if (m[2] === 'getWebhookInfo') return out({ ok: true, result: { url: hook?.url || '', updated_at: Date.now() } });
    if (m[2] === 'deleteWebhook') { hook = null; return out({ ok: true, result: {} }); }
    if (m[2] === 'sendMessage') {
      if (body.chat_id === 'zc_fail') return out({ ok: false, error_code: 422, description: 'Bot không gửi được cho chat này' });
      sent.push(body); return out({ ok: true, result: { message_id: 'zm' + sent.length, date: Date.now() } });
    }
    out({ ok: false, description: 'method?' });
  });
}).listen(9911);
// Người dùng nhắn bot: Zalo gọi webhook đã đăng ký
const userSays = async (chat, name, text, type = 'PRIVATE') => {
  const r = await fetch(hook.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bot-Api-Secret-Token': hook.secret_token },
    body: JSON.stringify({ ok: true, result: { event_name: 'message.text.received', message: { from: { id: chat, display_name: name, is_bot: false }, chat: { id: chat, chat_type: type }, text, message_id: 'u' + Date.now(), date: Date.now() } } }) });
  return r.json();
};
const lastTo = chat => [...sent].reverse().find(x => x.chat_id === chat)?.text || '';
const kick = async () => (await fetch(GW + '/functions/v1/zalo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-zalo-key': sql("select value from app.secrets where key = 'zalo_cron_key'") }, body: JSON.stringify({ due: true }) })).json();

(async () => {
  const browser = await chromium.launch();
  const login = async (email, viewport = { width: 1440, height: 900 }) => {
    const ctx = await browser.newContext({ viewport }); const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`[${email}] PAGEERROR ${e.message}`));
    p.on('dialog', d => d.accept());
    await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!');
    await p.click('button[type=submit]'); await p.waitForSelector('h2.display', { timeout: 10000 }); return p;
  };
  const ad = await login('namtrung20266@gmail.com');

  // 1) Admin: token + kết nối nhận tin
  await ad.goto(BASE + '#/admin/settings'); await ad.waitForTimeout(800);
  await ad.locator('button', { hasText: /^Zalo$/ }).first().click(); await ad.waitForTimeout(800);
  await ad.fill('input[placeholder="Token Zalo Bot Manager gửi"]', TOKEN); await ad.locator('button', { hasText: /^Lưu$/ }).first().click(); await ad.waitForTimeout(800);
  ok(sql("select value from app.secrets where key = 'zalo_bot_token'") === TOKEN, 'lưu token');
  await ad.locator('button', { hasText: 'Kết nối nhận tin' }).click(); await ad.waitForTimeout(2500);
  ok(hook && hook.url.includes('/functions/v1/zalo') && hook.secret_token.length === 48, 'đăng ký webhook về hàm zalo');
  ok(await ad.locator('text=🤖 bot nam trung 1').count() === 1 && await ad.locator('text=Đã kết nối nhận tin').count() >= 1, 'hiện tên bot + đã kết nối');
  await ad.screenshot({ path: SHOTS + '/1-ket-noi.png', fullPage: true });

  // webhook sai mã bí mật bị chặn
  const bad = await (await fetch(hook.url.split('?')[0], { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bot-Api-Secret-Token': 'sai' }, body: '{}' })).json();
  ok(bad.ok === false, 'webhook sai mã bí mật bị chặn');

  // 2) Sale A liên kết từ trang Tài khoản (điện thoại)
  const sa = await login('a@nt.vn', { width: 390, height: 844 });
  await sa.goto(BASE + '#/account'); await sa.waitForTimeout(800);
  await sa.locator('button', { hasText: 'Lấy mã liên kết' }).click(); await sa.waitForTimeout(800);
  const code = (await sa.locator('.font-mono').first().textContent()).trim();
  ok(/^\d{6}$/.test(code), 'hiện mã 6 số: ' + code);
  await sa.locator('text=Nhận thông báo qua Zalo').scrollIntoViewIfNeeded(); await sa.screenshot({ path: SHOTS + '/2-ma-lien-ket.png' });
  await userSays('zc_a', 'Khơi Zalo', 'xin chào');
  ok(lastTo('zc_a').includes('Liên kết Zalo'), 'bot hướng dẫn khi chưa liên kết');
  await userSays('zc_a', 'Khơi Zalo', code);
  ok(lastTo('zc_a').startsWith('✅ Đã liên kết Zalo với ERP: Lê Văn Khơi'), 'bot xác nhận liên kết');
  await sa.waitForTimeout(5000);
  ok(await sa.locator('text=Đang nhận').count() >= 1, 'trang Tài khoản tự cập nhật đã liên kết');
  await sa.locator('text=Nhận thông báo qua Zalo').scrollIntoViewIfNeeded(); await sa.screenshot({ path: SHOTS + '/3-da-lien-ket.png' });

  // 3) Admin liên kết + chế độ THỬ
  await ad.goto(BASE + '#/account'); await ad.waitForTimeout(800); await ad.locator('button', { hasText: 'Lấy mã liên kết' }).click(); await ad.waitForTimeout(800);
  const adminCode = (await ad.locator('.font-mono').first().textContent()).trim();
  await userSays('zc_admin', 'Giám đốc', 'mã ' + adminCode);
  ok(sql("select count(*) from zalo_links") === '2', 'Admin đã liên kết');
  await ad.goto(BASE + '#/admin/settings'); await ad.waitForTimeout(800); await ad.locator('button', { hasText: /^Zalo$/ }).first().click(); await ad.waitForTimeout(800);
  await ad.locator('button', { hasText: '🧪 Thử nghiệm' }).first().click(); await ad.waitForTimeout(300);
  await ad.locator('button', { hasText: 'Giám Đốc' }).first().click();   // chọn người thử
  await ad.locator('button', { hasText: 'Lưu cấu hình' }).first().click(); await ad.waitForTimeout(800);
  ok(sql("select value->>'mode' from settings where key='zalo'") === 'test', 'lưu chế độ thử');
  sql("update settings set value = value || '{\"quiet\":{\"on\":false,\"from\":21,\"to\":7}}' where key = 'zalo'");
  const A = sql("select id from profiles where email='a@nt.vn'");
  sql(`select app.notify('${A}', 'acc', 'Đã có HĐ nháp — xem, gửi khách: PX2612-0001', 'CÔNG TY TNHH ABC', '#/hd?inv=00000000-0000-0000-0000-000000000001')`);
  await kick();
  const t1 = lastTo('zc_admin');
  ok(t1.startsWith('🧪 THỬ NGHIỆM — chạy thật sẽ gửi cho: Lê Văn Khơi') && t1.includes('PX2612-0001') && t1.includes('#/hd?inv='), 'THỬ: tin chuyển cho Admin, ghi người nhận thật');
  ok(!sent.some(x => x.chat_id === 'zc_a' && x.text.includes('PX2612-0001')), 'THỬ: sale không nhận');
  console.log('---- tin thử Admin nhận:\n' + t1 + '\n----');

  // 4) CHẠY THẬT
  await ad.locator('button', { hasText: '🟢 Chạy thật' }).first().click(); await ad.locator('button', { hasText: 'Lưu cấu hình' }).first().click(); await ad.waitForTimeout(800);
  ok(sql("select value->>'mode' from settings where key='zalo'") === 'live', 'lưu chạy thật (qua hộp xác nhận)');
  sql(`select app.notify('${A}', 'acc', 'Đã có HĐ nháp — xem, gửi khách: PX2612-0002', 'CÔNG TY TNHH ABC', '#/hd?inv=00000000-0000-0000-0000-000000000002')`);
  await kick();
  ok(lastTo('zc_a').includes('PX2612-0002') && !lastTo('zc_admin').includes('PX2612-0002'), 'THẬT: đúng sale nhận, Admin không nhận');
  console.log('---- tin sale nhận:\n' + lastTo('zc_a') + '\n----');
  // sale nhắn TẮT → không nhận
  await userSays('zc_a', 'Khơi Zalo', 'TẮT');
  sql(`select app.notify('${A}', 'acc', 'Tin sau khi tắt PX2612-0003', null, null)`); await kick();
  ok(!sent.some(x => x.text.includes('PX2612-0003')), 'nhắn TẮT → không nhận');
  await userSays('zc_a', 'Khơi Zalo', 'bật');
  // lỗi gửi → ghi lỗi, hẹn thử lại
  sql("insert into zalo_links(profile_id, chat_id, zalo_name) select id, 'zc_fail', 'KT lỗi' from profiles where email = 'kt@nt.vn'");
  sql("select app.notify((select id from profiles where email='kt@nt.vn'), 'acc', 'Tin lỗi', null, null)"); await kick();
  ok(sql("select status || '|' || attempts || '|' || error from zalo_outbox where chat_id = 'zc_fail'").startsWith('cho|1|Zalo: Bot không gửi được'), 'lỗi Zalo → ghi lỗi, hẹn thử lại');

  // 5) Nhóm nội bộ
  await userSays('grp_bgd', 'Giám đốc', '@bot nam trung 1 đăng ký', 'GROUP');
  ok(lastTo('grp_bgd').includes('đã ghi nhận nhóm'), 'bot ghi nhận nhóm');
  await ad.reload(); await ad.waitForTimeout(800); await ad.locator('button', { hasText: /^Zalo$/ }).first().click(); await ad.waitForTimeout(1000);
  const grp = ad.locator('div.rounded-xl', { has: ad.locator('text=Nhóm') }).filter({ has: ad.locator('input[placeholder^="Đặt tên"]') }).first();
  await grp.locator('input[placeholder^="Đặt tên"]').fill('Ban giám đốc'); await grp.locator('input[type=checkbox]').check();
  await grp.locator('button', { hasText: 'Chốt đơn' }).click(); await grp.locator('button', { hasText: /^Lưu$/ }).click(); await ad.waitForTimeout(800);
  ok(sql("select title || '|' || \"on\" || '|' || array_to_string(events, ',') from zalo_chats where chat_id = 'grp_bgd'") === 'Ban giám đốc|true|quote_won', 'Admin đặt tên + bật nhóm + chọn sự kiện');
  sql("select app.telegram('quote_won', '🟢 <b>Chốt đơn</b> MD2612 · BG2612-0001')"); await kick();
  ok(lastTo('grp_bgd') === '🟢 Chốt đơn MD2612 · BG2612-0001', 'sự kiện Chốt đơn → nhóm BGĐ (bỏ HTML)');
  await ad.reload(); await ad.waitForTimeout(800); await ad.locator('button', { hasText: /^Zalo$/ }).first().click(); await ad.waitForTimeout(1200);
  await ad.screenshot({ path: SHOTS + '/4-cau-hinh.png', fullPage: true });
  ok(await ad.locator('text=Nhật ký gửi Zalo').count() === 1 && await ad.locator('td:has-text("Đã gửi")').count() >= 3, 'nhật ký hiện tin đã gửi');

  console.log('Tổng tin Zalo giả nhận:', sent.length);
  await browser.close(); zalo.close();
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); } console.log('V65 OK');
})().catch(e => { console.error(e); process.exit(1); });
