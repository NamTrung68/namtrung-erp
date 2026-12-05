// Bản 65 — Cấu hình Zalo Bot (Admin): kết nối bot, chế độ Tắt / Thử nghiệm / Chạy thật, loại tin, người nhận, nhóm, nhật ký
import React, { useEffect, useState } from 'react';
import { Badge, Button, Card, Chips, cx, Empty, Field, Input, NumInput, Select, Table, Td, toast, useAction, useLoad } from '../../components/ui';
import { db } from '../../lib/sb';
import { useApp } from '../../state';
import { fmtDateTime } from '../../lib/format';
import { ZALO_FWD_VARS, ZALO_KINDS, ZALO_MODES, ZALO_STATUS, zaloCall, zaloCfgOf, zaloKindLabel, zaloQuota, type ZaloCfg } from '../../lib/zalo';

const HOURS: [string, string][] = Array.from({ length: 24 }, (_, h) => [String(h), `${h}h`]);

export function ZaloSettings({ events }: { events: [string, string][] }) {
  const a = useApp(); const { busy, run } = useAction();
  const kindLabel = (k: string) => events.find(x => x[0] === k)?.[1] || zaloKindLabel(k);   // sự kiện nhóm (quote_won…) → tên dễ đọc
  const [v, setV] = useState<ZaloCfg>(zaloCfgOf(a.settings));
  useEffect(() => setV(zaloCfgOf(a.settings)), [a.settings.zalo]);
  const set = <K extends keyof ZaloCfg>(k: K) => (x: ZaloCfg[K]) => setV(o => ({ ...o, [k]: x }));
  const [token, setToken] = useState('');
  const { data: st, reload: rSt } = useLoad(() => db.rpc<any[]>('secret_status'), []);
  const tk = (st || []).find(x => x.key === 'zalo_bot_token');
  const { data: links, reload: rLinks } = useLoad(() => db.from<any[]>('zalo_links').select('*').order('linked_at', { asc: false }), []);
  const { data: chats, reload: rChats } = useLoad(() => db.from<any[]>('zalo_chats').select('*').order('last_seen', { asc: false }), []);
  const { data: stats, reload: rStats } = useLoad(() => db.rpc<any>('zalo_stats'), []);
  const [logF, setLogF] = useState('all');
  const { data: log, reload: rLog } = useLoad(() => {
    let q = db.from<any[]>('zalo_outbox').select('*').order('id', { asc: false }).limit(60);
    if (logF === 'loi') q = q.in('status', ['loi', 'bo_qua']); else if (logF === 'test') q = q.eq('is_test', true); else if (logF === 'cho') q = q.in('status', ['cho', 'dang_gui']);
    return q;
  }, [logF]);
  const reloadAll = () => { rLinks(); rChats(); rStats(); rLog(); };
  const linked = (links || []) as any[];
  const saved = zaloCfgOf(a.settings); const bot = saved.bot;

  const save = () => run(async () => {
    const mode = v.mode || 'off';
    if (mode === 'test' && !(v.testers || []).some(id => linked.some(l => l.profile_id === id)))
      throw new Error('Chế độ thử cần ít nhất 1 người thử ĐÃ liên kết Zalo (chọn ở ô "Người thử")');
    if (mode === 'live' && saved.mode !== 'live') {
      const n = linked.filter(l => l.on && !l.blocked).length; const g = (chats || []).filter((c: any) => c.on).length;
      if (!confirm(`Chuyển sang CHẠY THẬT: tin sẽ gửi thật cho ${n} người đã liên kết${g ? ` và ${g} nhóm / kênh` : ''}.\n\nĐã thử nghiệm kỹ chưa? Bấm OK để chạy thật.`)) return;
    }
    await db.rpc('set_setting', { p_key: 'zalo', p_value: { ...v, bot: saved.bot } }); await a.reload();
  }, 'Đã lưu cấu hình Zalo');
  const call = (action: 'check' | 'setup' | 'unhook') => run(async () => {
    const r = await zaloCall<any>(action); await a.reload();
    toast.info(action === 'unhook' ? 'Đã ngắt nhận tin nhắn' : `Bot: ${r.bot?.name || r.bot?.id || '?'}${r.webhook ? ` · Nhận tin: ${r.webhook.ours ? 'đã kết nối' : r.webhook.url ? 'đang trỏ nơi khác' : 'chưa kết nối'}` : ''}`, 'Zalo');
  });
  const q = zaloQuota(Number(stats?.sent_month || 0), v.cap);
  const mode = v.mode || 'off';

  return (
    <div className="space-y-4">
      <Card title="Bước 1 — Kết nối bot Zalo">
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-ink-600">
          <li>Trên Zalo: <b>Zalo Bot Manager</b> → <b>Tạo bot</b> → nhận <b>token</b> (đã có: "bot nam trung 1"). Không gửi token qua chat cho ai.</li>
          <li>Supabase → Edge Functions → <b>Deploy new function</b> → tên <code>zalo</code> → dán file <code>supabase/functions/zalo/index.ts</code> → <b>tắt "Verify JWT"</b>.</li>
          <li>Dán token dưới đây → <b>Lưu</b> → bấm <b>Kết nối nhận tin</b> (để nhân viên nhắn mã liên kết cho bot).</li>
          <li>Ở chế độ <b>Thử nghiệm</b>, Admin liên kết Zalo của mình (trang Tài khoản), chọn mình là người thử, theo dõi 1–2 ngày rồi mới <b>Chạy thật</b>.</li></ol>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Token bot (lưu phía máy chủ, không hiển thị lại)" hint={tk?.is_set ? `Đã lưu: ${tk.masked} · ${fmtDateTime(tk.updated_at)}` : 'Chưa có token'}>
            <div className="flex gap-2"><Input type="password" autoComplete="off" placeholder="Token Zalo Bot Manager gửi" value={token} onChange={e => setToken(e.target.value)} />
              <Button loading={busy} onClick={() => run(async () => { if (!token.trim()) throw new Error('Dán token'); await db.rpc('set_secret', { p_key: 'zalo_bot_token', p_value: token.trim() }); setToken(''); rSt(); }, 'Đã lưu token')}>Lưu</Button></div></Field>
          <div className="text-sm">
            <div className="text-ink-500">Bot đang dùng</div>
            {bot?.name || bot?.id ? <div className="mt-1 space-y-1"><div className="font-semibold">🤖 {bot.name || bot.id}</div>
              <div className="flex flex-wrap gap-1"><Badge color={bot.webhook ? 'green' : 'amber'}>{bot.webhook ? 'Đã kết nối nhận tin' : 'Chưa kết nối nhận tin'}</Badge>
                {bot.can_join_groups === false && <Badge color="amber">Bot chưa bật "cho phép vào nhóm"</Badge>}</div>
              <div className="text-xs text-ink-400">Kiểm tra lúc {fmtDateTime(bot.checked_at)}</div></div> : <div className="mt-1 text-ink-400">Chưa kiểm tra</div>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => call('check')}>Kiểm tra bot</Button>
          <Button variant="primary" loading={busy} onClick={() => call('setup')}>Kết nối nhận tin</Button>
          {bot?.webhook && <Button loading={busy} onClick={() => confirm('Ngắt nhận tin: nhân viên không liên kết được, bot không trả lời. Tiếp tục?') && call('unhook')}>Ngắt nhận tin</Button>}
        </div>
      </Card>

      <Card title="Bước 2 — Chế độ gửi & loại tin">
        <div className="grid gap-2 sm:grid-cols-3">
          {ZALO_MODES.map(([k, l, d]) => (
            <button key={k} type="button" onClick={() => set('mode')(k)}
              className={cx('rounded-xl border p-3 text-left text-sm transition', mode === k ? (k === 'live' ? 'border-green-500 bg-green-50 ring-2 ring-green-200' : k === 'test' ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-200' : 'border-ink-500 bg-ink-50 ring-2 ring-ink-200') : 'border-ink-200 hover:bg-ink-50')}>
              <div className="font-semibold">{k === 'live' ? '🟢' : k === 'test' ? '🧪' : '⏸'} {l}</div><div className="mt-1 text-xs text-ink-500">{d}</div></button>))}
        </div>
        {saved.mode !== mode && <div className="mt-2 text-xs font-medium text-amber-700">Chưa lưu — đang chạy chế độ "{ZALO_MODES.find(x => x[0] === (saved.mode || 'off'))?.[1]}"</div>}
        {mode === 'test' && <Field label="Người thử (nhận thay mọi tin trong chế độ thử — phải đã liên kết Zalo)" className="mt-3">
          {linked.length ? <Chips options={linked.map(l => [l.profile_id, a.personName(l.profile_id)] as [string, string])} value={v.testers || []} onChange={set('testers')} />
            : <div className="text-sm text-amber-700">Chưa ai liên kết Zalo. Vào trang Tài khoản → "Nhận thông báo qua Zalo" để liên kết trước.</div>}</Field>}
        <Field label="Loại thông báo ERP gửi qua Zalo (nhắn riêng cho người nhận)" className="mt-3"><Chips options={ZALO_KINDS} value={v.kinds || []} onChange={set('kinds')} /></Field>
        <p className="mt-1 text-xs text-ink-500">Gợi ý bắt đầu: <b>Hóa đơn – kế toán</b> (sale biết ngay có HĐ nháp để gửi khách) + <b>Đơn từ</b> + <b>Báo giá</b>. Loại nào tin quá nhiều thì tắt bớt — xem cột "Tháng này" bên dưới.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          <Field label="Giờ yên lặng"><label className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" checked={!!v.quiet?.on} onChange={e => set('quiet')({ ...v.quiet, on: e.target.checked })} /> Không nhắn ban đêm</label></Field>
          <Field label="Từ"><Select options={HOURS} value={String(v.quiet?.from ?? 21)} onChange={x => set('quiet')({ ...v.quiet, from: Number(x) })} disabled={!v.quiet?.on} /></Field>
          <Field label="Đến"><Select options={HOURS} value={String(v.quiet?.to ?? 7)} onChange={x => set('quiet')({ ...v.quiet, to: Number(x) })} disabled={!v.quiet?.on} /></Field>
          <Field label="Trần tin / tháng" hint="Gói miễn phí ~3.000"><NumInput value={v.cap ?? 2800} onChange={x => set('cap')(x || 2800)} /></Field>
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={v.skip_read !== false} onChange={e => set('skip_read')(e.target.checked)} /> Tin hẹn gửi sau (giờ yên lặng, thử lại) mà người nhận đã xem trên ERP thì bỏ, không nhắn nữa</label>
        <Field label="Địa chỉ ERP (link trong tin nhắn)" className="mt-3"><Input value={v.app_url || ''} onChange={e => set('app_url')(e.target.value.trim())} placeholder="https://…/namtrung-erp/" /></Field>
        <div className="mt-4 flex flex-wrap items-center gap-3"><Button variant="primary" loading={busy} onClick={save}>Lưu cấu hình</Button>
          <div className="text-sm">Tháng này: <Badge color={q.color}>{q.text}</Badge></div>
          {!!stats?.pending && <Badge color="amber">{stats.pending} tin đang chờ</Badge>}{!!stats?.errors_7d && <Badge color="red">{stats.errors_7d} lỗi / 7 ngày</Badge>}</div>
        {stats?.by_kind && Object.keys(stats.by_kind).length > 0 && <div className="mt-2 flex flex-wrap gap-1 text-xs">{Object.entries(stats.by_kind as Record<string, number>).sort((x, y) => y[1] - x[1]).map(([k, n]) => <Badge key={k}>{kindLabel(k)}: {n}</Badge>)}</div>}
      </Card>

      <ZaloFwd v={v} setFwd={set('fwd')} save={save} busy={busy} />

      <Card title={`Nhân viên đã liên kết Zalo (${linked.length})`} bodyClass="p-0" actions={<Button size="sm" onClick={reloadAll}>↻</Button>}>
        {!linked.length ? <Empty>Chưa ai liên kết. Nhân viên vào <b>Tài khoản → Nhận thông báo qua Zalo</b> → lấy mã → nhắn mã cho bot.</Empty> :
          <Table head={['Nhân viên', 'Tên Zalo', 'Trạng thái', 'Gửi được gần nhất', '']}>{linked.map(l => (
            <tr key={l.profile_id}><Td className="font-medium">{a.personName(l.profile_id)}</Td><Td>{l.zalo_name || '—'}<div className="text-[11px] text-ink-400">từ {fmtDateTime(l.linked_at)}</div></Td>
              <Td><div className="flex flex-wrap gap-1">{l.blocked ? <Badge color="red">Admin chặn</Badge> : l.on ? <Badge color="green">Đang nhận</Badge> : <Badge color="gray">Tự tắt</Badge>}
                {l.fails > 0 && <Badge color="red">{l.fails} lần lỗi</Badge>}{(l.mute || []).length > 0 && <Badge>Bỏ {l.mute.length} loại</Badge>}</div></Td>
              <Td className="whitespace-nowrap text-xs">{l.last_ok_at ? fmtDateTime(l.last_ok_at) : '—'}</Td>
              <Td className="whitespace-nowrap"><div className="flex justify-end gap-1">
                <Button size="sm" loading={busy} onClick={() => run(async () => { toast.info(await db.rpc<string>('zalo_test_to', { p_chat: l.chat_id }), 'Zalo'); setTimeout(rLog, 2500); })}>Gửi thử</Button>
                <Button size="sm" loading={busy} onClick={() => run(async () => { await db.rpc('zalo_admin_block', { p_profile: l.profile_id, p_blocked: !l.blocked }); rLinks(); })}>{l.blocked ? 'Mở chặn' : 'Chặn'}</Button>
                <Button size="sm" loading={busy} onClick={() => confirm(`Hủy liên kết Zalo của ${a.personName(l.profile_id)}?`) && run(async () => { await db.rpc('zalo_unlink', { p_profile: l.profile_id }); reloadAll(); }, 'Đã hủy liên kết')}>Hủy</Button></div></Td></tr>))}</Table>}
        {!!stats?.unlinked?.length && <div className="border-t border-ink-100 px-4 py-3 text-sm"><span className="text-ink-500">Chưa liên kết ({stats.unlinked.length}): </span>{stats.unlinked.map((p: any) => p.name).join(', ')}</div>}
      </Card>

      <ZaloChats chats={(chats || []) as any[]} events={events} reload={() => { rChats(); rLog(); }} />

      <Card title="Nhật ký gửi Zalo" bodyClass="p-0" actions={<div className="flex gap-2"><Select className="!h-8 !w-36 !text-xs" options={[['all', 'Tất cả'], ['cho', 'Đang chờ'], ['loi', 'Lỗi / bỏ qua'], ['test', 'Tin thử nghiệm']]} value={logF} onChange={setLogF} /><Button size="sm" onClick={() => { rLog(); rStats(); }}>↻</Button></div>}>
        {!(log as any[])?.length ? <Empty /> : <Table head={['Thời gian', 'Gửi cho', 'Loại', 'Nội dung', 'Trạng thái']}>{(log as any[]).map(o => {
          const s = ZALO_STATUS[o.status] || [o.status, 'gray'];
          return <tr key={o.id}><Td className="whitespace-nowrap text-xs">{fmtDateTime(o.created_at)}{o.status === 'cho' && new Date(o.send_after) > new Date() && <div className="text-amber-700">hẹn {fmtDateTime(o.send_after)}</div>}</Td>
            <Td className="text-xs">{o.target || o.chat_id}{o.is_test && <div><Badge color="amber">🧪 thử → {linked.find(l => l.chat_id === o.chat_id) ? a.personName(linked.find(l => l.chat_id === o.chat_id).profile_id) : o.chat_id}</Badge></div>}</Td>
            <Td className="text-xs">{kindLabel(o.kind)}</Td>
            <Td className="max-w-md text-xs"><div className="line-clamp-3 whitespace-pre-line">{o.is_test ? o.text.split('────────\n').slice(1).join('') || o.text : o.text}</div></Td>
            <Td className="text-xs"><Badge color={s[1]}>{s[0]}</Badge>{o.error && <div className="mt-0.5 text-red-600">{o.error}</div>}</Td></tr>;
        })}</Table>}
      </Card>
    </div>
  );
}

function ZaloChats({ chats, events, reload }: { chats: any[]; events: [string, string][]; reload: () => void }) {
  const a = useApp(); const { busy, run } = useAction();
  const [edit, setEdit] = useState<Record<string, any>>({});
  const groups = chats.filter(c => c.chat_type !== 'PRIVATE');
  const privs = chats.filter(c => c.chat_type === 'PRIVATE' && c.on);
  const [addPriv, setAddPriv] = useState('');
  const privOpts = chats.filter(c => c.chat_type === 'PRIVATE' && !c.on).map(c => [c.chat_id, c.from_name || c.chat_id] as [string, string]);
  const rows = [...groups, ...privs];
  const save = (c: any) => run(async () => { const e = { ...c, ...edit[c.chat_id] }; await db.rpc('zalo_chat_set', { p_chat: c.chat_id, p_title: e.title || '', p_on: !!e.on, p_events: e.events || [] }); setEdit(x => { const y = { ...x }; delete y[c.chat_id]; return y; }); reload(); }, 'Đã lưu');
  return (
    <Card title="Nhóm / kênh nhận sự kiện (như nhóm Telegram BGĐ)">
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-ink-600">
        <li>Zalo Bot Creator → bot → Thiết lập: bật cho phép bot vào nhóm (gói miễn phí tối đa <b>3 nhóm</b>). Chỉ dùng cho <b>nhóm nội bộ</b>, không thêm bot vào nhóm khách.</li>
        <li>Thêm bot vào nhóm → trong nhóm nhắn <code>@tên bot đăng ký</code> → nhóm hiện ở bảng dưới → đặt tên, chọn sự kiện, bật.</li>
        <li>Muốn 1 người (VD Giám đốc) nhận sự kiện nhắn riêng: chọn ở ô "Thêm kênh riêng" (người đó phải đã nhắn bot).</li></ol>
      {privOpts.length > 0 && <div className="mb-3 flex gap-2"><Select className="max-w-xs" options={privOpts} value={addPriv} onChange={setAddPriv} placeholder="— Thêm kênh riêng —" />
        <Button disabled={!addPriv} loading={busy} onClick={() => run(async () => { await db.rpc('zalo_chat_set', { p_chat: addPriv, p_title: privOpts.find(x => x[0] === addPriv)?.[1] || '', p_on: true, p_events: ['daily_summary'] }); setAddPriv(''); reload(); }, 'Đã thêm')}>Thêm</Button></div>}
      {!rows.length ? <Empty>Bot chưa thấy nhóm nào</Empty> : <div className="space-y-3">{rows.map(c => {
        const e = { ...c, ...edit[c.chat_id] }; const dirty = !!edit[c.chat_id]; const up = (k: string, x: any) => setEdit(o => ({ ...o, [c.chat_id]: { ...o[c.chat_id], [k]: x } }));
        return <div key={c.chat_id} className={cx('rounded-xl border p-3', e.on ? 'border-green-300 bg-green-50/40' : 'border-ink-200')}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={c.chat_type === 'PRIVATE' ? 'blue' : 'gray'}>{c.chat_type === 'PRIVATE' ? 'Riêng' : 'Nhóm'}</Badge>
            <Input className="max-w-xs" value={e.title || ''} onChange={x => up('title', x.target.value)} placeholder={'Đặt tên (VD: Ban giám đốc) — mã ' + c.chat_id.slice(-6)} />
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={!!e.on} onChange={x => up('on', x.target.checked)} /> Bật</label>
            <span className="text-xs text-ink-400">thấy lần cuối {fmtDateTime(c.last_seen)}{c.from_name ? ` · ${c.from_name}` : ''}</span>
            <div className="ml-auto flex gap-1">
              {dirty && <Button size="sm" variant="primary" loading={busy} onClick={() => save(c)}>Lưu</Button>}
              <Button size="sm" loading={busy} onClick={() => run(async () => { toast.info(await db.rpc<string>('zalo_test_to', { p_chat: c.chat_id }), 'Zalo'); setTimeout(reload, 2500); })}>Gửi thử</Button>
              {c.chat_type !== 'PRIVATE' && <Button size="sm" loading={busy} onClick={() => confirm('Xóa nhóm khỏi danh sách?') && run(async () => { await db.rpc('zalo_chat_delete', { p_chat: c.chat_id }); reload(); })}>Xóa</Button>}</div>
          </div>
          <div className="mt-2"><Chips options={events.filter(x => x[0] !== 'test')} value={e.events || []} onChange={x => up('events', x)} /></div>
        </div>;
      })}</div>}
      <p className="mt-3 text-xs text-ink-500">Sự kiện giống danh sách Telegram (bật Telegram hay không đều được). {a.settings.telegram?.enabled ? 'Telegram đang bật — 2 kênh chạy song song.' : ''}</p>
    </Card>
  );
}

// Bản 66 — tin soạn sẵn cho sale / CSKH chuyển tiếp thẳng cho khách
function ZaloFwd({ v, setFwd, save, busy }: { v: ZaloCfg; setFwd: (x: ZaloCfg['fwd']) => void; save: () => void; busy: boolean }) {
  const f = v.fwd || {}; const up = (k: string, x: any) => setFwd({ ...f, [k]: x });
  const [kind, setKind] = useState<'nhap' | 'ky'>('nhap');
  const [prev, setPrev] = useState(''); const { run } = useAction();
  const key = kind === 'ky' ? 'tpl_ky' : 'tpl_nhap'; const tpl = (f as any)[key] || '';
  useEffect(() => { let alive = true; db.rpc<string>('zalo_fwd_preview', { p_kind: kind, p_tpl: tpl }).then(t => alive && setPrev(t)).catch(() => { /* */ }); return () => { alive = false; }; }, [kind, tpl]);
  return (
    <Card title="Mẫu tin gửi khách (HĐ nháp / HĐ đã ký)">
      <p className="mb-3 text-sm text-ink-600">Mẫu dùng cho 2 cách gửi khách: <b>① nút "📤 Gửi khách (Zalo)"</b> trên danh sách phiếu — sale gửi thẳng <b>file PDF + lời nhắn</b> vào nhóm Zalo của khách (không qua bot, luôn dùng được);
        <b> ② bot</b> (khi bật Zalo) — có HĐ thì bot nhắn sale / CSKH đúng 1 tin là tin gửi khách có link xem PDF, sale bấm giữ → Chuyển tiếp. Dòng <code>{'{xem_hd}'}</code> tự đổi theo cách gửi. Hai ô tích dưới chỉ áp dụng cho bot.</p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.nhap !== false} onChange={e => up('nhap', e.target.checked)} /> Bot gửi khi có HĐ nháp</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.ky !== false} onChange={e => up('ky', e.target.checked)} /> Bot gửi khi có HĐ đã ký</label>
        <label className="flex items-center gap-2">Link xem được <NumInput className="!w-20" value={f.days ?? 30} onChange={x => up('days', x || 30)} /> ngày</label>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2"><Select className="!w-44" options={[['nhap', 'Mẫu tin HĐ nháp'], ['ky', 'Mẫu tin HĐ đã ký']]} value={kind} onChange={x => setKind(x as any)} />
            <Button size="sm" onClick={() => run(async () => up(key, await db.rpc<string>('zalo_fwd_default_tpl', { p_kind: kind })))}>Chép mẫu mặc định để sửa</Button>
            {tpl && <Button size="sm" onClick={() => up(key, '')}>Dùng mẫu mặc định</Button>}</div>
          <textarea className="h-64 w-full rounded-xl border border-ink-200 p-3 font-mono text-xs" value={tpl} onChange={e => up(key, e.target.value)} placeholder="Để trống = dùng mẫu mặc định (xem bên phải)" />
          <div className="mt-1 flex flex-wrap gap-1 text-[11px]">{ZALO_FWD_VARS.map(([k, l]) => <span key={k} className="rounded bg-ink-100 px-1.5 py-0.5" title={l}><code>{k}</code> {l}</span>)}</div>
        </div>
        <div className="min-w-0"><div className="mb-2 text-xs font-medium text-ink-500">Khách sẽ thấy (dữ liệu mẫu)</div>
          <div className="whitespace-pre-line rounded-2xl bg-[#e5efff] p-3 text-sm leading-relaxed text-ink-900 shadow-inner">{prev}</div></div>
      </div>
      <Button className="mt-4" variant="primary" loading={busy} onClick={save}>Lưu cấu hình</Button>
    </Card>
  );
}
