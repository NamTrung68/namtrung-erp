// Hàm máy chủ "zalo" (Supabase Edge Function) — bản 65: Zalo Bot gửi thông báo ERP qua Zalo
//
// Token bot KHÔNG nằm trong code: Admin nhập ở ERP → Cấu hình → Zalo (lưu app.secrets, chỉ máy chủ đọc được).
// Triển khai: Dashboard → Edge Functions → Deploy new function → tên "zalo", dán file này; TẮT "Verify JWT"
// (hàm tự kiểm: CSDL gọi kèm khóa x-zalo-key; Zalo gọi webhook kèm mã bí mật; Admin gọi kèm phiên đăng nhập ERP).
//
// Bản 66 — GET ?f=<mã>: khách mở link HĐ (nháp / đã ký) trong tin sale chuyển tiếp → trả PDF (không cần đăng nhập).
//   Mã ngẫu nhiên, CSDL chỉ lưu bản băm; hết hạn / bản cũ / phiếu hủy thì trả dòng chữ hướng dẫn liên hệ nhân viên.
// Ba nguồn gọi (POST):
//   1. CSDL (pg_net, header x-zalo-key):  {id}  gửi 1 tin trong hàng đợi · {due:true} gửi các tin đến hạn
//   2. Zalo (webhook, ?s=<mã bí mật> hoặc header X-Bot-Api-Secret-Token): tin người dùng nhắn bot → zalo_inbound → trả lời
//   3. Admin ERP (Authorization: Bearer <phiên>): {action:'check'|'setup'|'unhook'}
//      check  — getMe + getWebhookInfo (không đổi gì)
//      setup  — getMe → lưu tên bot → setWebhook về chính hàm này
//      unhook — deleteWebhook (bot ngừng nhận tin nhắn)
// Tùy chọn (Secrets): ZALO_API_BASE — mặc định https://bot-api.zaloplatforms.com
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const adminKey = (() => {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); if (legacy) return legacy;
  try { const j = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); return (j.default || Object.values(j)[0]) as string; } catch { return ''; }
})();
const admin = createClient(SUPA_URL, adminKey, { auth: { persistSession: false } });
const API = (Deno.env.get('ZALO_API_BASE') || 'https://bot-api.zaloplatforms.com').replace(/\/+$/, '');
const SELF = SUPA_URL.replace(/\/+$/, '') + '/functions/v1/zalo';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-zalo-key', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Cấu hình máy chủ (token, khóa) — giữ 60 giây
let cfg: { token?: string; cron_key?: string; webhook_secret?: string } | null = null; let cfgAt = 0;
async function serverCfg() {
  if (cfg && Date.now() - cfgAt < 60_000) return cfg;
  const { data, error } = await admin.rpc('zalo_server_cfg'); if (error) throw new Error(error.message);
  cfg = data || {}; cfgAt = Date.now(); return cfg!;
}

// Gọi Zalo Bot API: {ok:true,result} | {ok:false,error_code,description}
async function zalo(method: string, body: Record<string, unknown> = {}) {
  const c = await serverCfg(); if (!c.token) throw new Error('Chưa nhập token bot (ERP → Cấu hình → Zalo)');
  let r: Response;
  try {
    r = await fetch(`${API}/bot${c.token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  } catch (e) { throw new Error('Không kết nối được Zalo: ' + String((e as Error)?.message || e)); }
  let j: any = null; try { j = await r.json(); } catch { /* */ }
  if (!j) throw new Error(`Zalo trả lỗi HTTP ${r.status}`);
  if (j.ok === false) throw new Error(`Zalo: ${j.description || j.message || 'lỗi'}${j.error_code ? ` (mã ${j.error_code})` : ''}`);
  return j.result ?? j;
}

// Gửi 1 tin trong hàng đợi: nhận (khóa) → gửi → ghi kết quả
async function sendOne(id: number) {
  const { data: m, error } = await admin.rpc('zalo_claim', { p_id: id }); if (error) throw new Error(error.message);
  if (!m) return 'skip';
  try {
    const res = await zalo('sendMessage', { chat_id: m.chat_id, text: m.text });
    await admin.rpc('zalo_result', { p_id: id, p_ok: true, p_error: null, p_msg_id: String(res?.message_id ?? '') || null });
    return 'ok';
  } catch (e) {
    await admin.rpc('zalo_result', { p_id: id, p_ok: false, p_error: String((e as Error)?.message || e), p_msg_id: null });
    return 'err';
  }
}
async function sendDue() {
  const { data: ids, error } = await admin.rpc('zalo_due', { p_limit: 30 }); if (error) throw new Error(error.message);
  const out = { ok: 0, err: 0, skip: 0 } as Record<string, number>;
  for (const id of (ids || []) as number[]) { out[await sendOne(id)]++; await sleep(400); }   // giãn cách, tránh dồn dập
  return out;
}

// Admin ERP
async function adminAction(req: Request, action: string) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } } as any;
  if (!u?.user) return json({ ok: false, error: 'Phiên đăng nhập hết hạn — đăng nhập lại' }, 401);
  const { data: prof } = await admin.from('profiles').select('roles,status').eq('id', u.user.id).maybeSingle();
  if (prof?.status !== 'active' || !(prof.roles || []).some((r: string) => ['admin', 'bgd'].includes(r))) return json({ ok: false, error: 'Chỉ Admin / BGĐ' }, 403);
  cfg = null;   // vừa đổi token thì đọc lại
  const c = await serverCfg();
  const me = await zalo('getMe');
  const bot = { id: String(me?.id ?? ''), name: me?.account_name || me?.display_name || me?.name || '', can_join_groups: me?.can_join_groups ?? null, checked_at: new Date().toISOString() };
  if (action === 'check') {
    let hook: any = null; try { hook = await zalo('getWebhookInfo'); } catch (e) { hook = { error: String((e as Error)?.message || e) }; }
    await admin.rpc('zalo_bot_info', { p_info: { ...bot, webhook: !!hook?.url && String(hook.url).startsWith(SELF) } });
    return json({ ok: true, bot, webhook: hook ? { url: hook.url ? String(hook.url).split('?')[0] : '', ours: !!hook.url && String(hook.url).startsWith(SELF), updated_at: hook.updated_at, error: hook.error } : null });
  }
  if (action === 'setup') {
    await zalo('setWebhook', { url: `${SELF}?s=${c.webhook_secret}`, secret_token: c.webhook_secret });
    await admin.rpc('zalo_bot_info', { p_info: { ...bot, webhook: true } });
    return json({ ok: true, bot, webhook: { url: SELF, ours: true } });
  }
  if (action === 'unhook') {
    await zalo('deleteWebhook');
    await admin.rpc('zalo_bot_info', { p_info: { ...bot, webhook: false } });
    return json({ ok: true, bot });
  }
  return json({ ok: false, error: 'Việc không hợp lệ: ' + action }, 400);
}

// Khách mở link HĐ: CSDL kiểm mã → vé xem Drive dùng 1 lần → Apps Script trả file → PDF
const text = (t: string, status = 200) => new Response(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
async function sharePdf(token: string) {
  if (!/^[0-9a-f]{24}$/.test(token)) return text('Link không đúng. Vui lòng liên hệ nhân viên để nhận lại hóa đơn.', 404);
  const { data: s, error } = await admin.rpc('zalo_share_open', { p_token: token }); if (error) throw new Error(error.message);
  if (!s?.ok) return text(s?.msg || 'Link không dùng được.', 410);
  let j: any = null;
  try {
    const r = await fetch(s.drive_url, { method: 'POST', body: JSON.stringify({ action: 'get', ticket: s.ticket }), redirect: 'follow', signal: AbortSignal.timeout(25_000) });
    j = await r.json();
  } catch { /* */ }
  if (!j?.ok || !j.data) return text('Chưa tải được hóa đơn, vui lòng thử lại sau ít phút.', 502);
  const bin = Uint8Array.from(atob(j.data), c => c.charCodeAt(0));
  const name = String(s.file_name || 'hoa-don.pdf');
  const ascii = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.\-]+/g, '_');
  return new Response(bin, { status: 200, headers: { 'Content-Type': j.mime || 'application/pdf', 'Cache-Control': 'private, no-store',
    'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`, 'X-Robots-Tag': 'noindex' } });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method === 'GET') {
    const f = new URL(req.url).searchParams.get('f');
    if (!f) return text('ERP Nam Trung', 200);
    try { return await sharePdf(f); } catch { return text('Chưa tải được hóa đơn, vui lòng thử lại sau ít phút.', 500); }
  }
  if (req.method !== 'POST') return json({ ok: false }, 405);
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  try {
    // 1. CSDL
    const key = req.headers.get('x-zalo-key');
    if (key) {
      const c = await serverCfg();
      if (!c.cron_key || key !== c.cron_key) return json({ ok: false, error: 'Khóa không hợp lệ' }, 401);
      if (!c.token) return json({ ok: true, skip: 'chưa có token' });
      if (body.id) return json({ ok: true, result: await sendOne(Number(body.id)) });
      return json({ ok: true, ...(await sendDue()) });
    }
    // 3. Admin ERP
    if (body.action && req.headers.get('authorization')) return await adminAction(req, String(body.action));
    // 2. Zalo webhook — kiểm mã bí mật (trên đường dẫn hoặc header)
    const c = await serverCfg();
    const secret = new URL(req.url).searchParams.get('s') || req.headers.get('x-bot-api-secret-token') || '';
    if (!c.webhook_secret || secret !== c.webhook_secret) return json({ ok: false, error: 'Sai mã bí mật' }, 401);
    const { data: r, error } = await admin.rpc('zalo_inbound', { p_update: body }); if (error) throw new Error(error.message);
    if (r?.reply_id) await sendOne(Number(r.reply_id));
    return json({ ok: true });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 200);
  }
});
