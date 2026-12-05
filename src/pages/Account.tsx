import React, { useEffect, useState } from 'react';
import { Layout } from '../components/Layout';
import { Badge, Button, Card, Chips, Field, Input, Select, useAction, useLoad, toast } from '../components/ui';
import { auth, db } from '../lib/sb';
import { useApp } from '../state';
import { BANKS } from '../lib/vietqr';
import { fmtDateTime, stripVN } from '../lib/format';
import { ROLES } from './admin/Users';
import { enablePush, isIOS, isStandalone, pushSupported, subscribePush } from '../lib/push';
import { ZALO_KINDS, zaloCfgOf } from '../lib/zalo';

export default function Account() {
  const a = useApp(); const { busy, run } = useAction();
  const recovery = sessionStorage.getItem('nt_recovery') === '1';
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const { data: priv } = useLoad(() => db.from('profile_private').select('bank_bin,bank_account,bank_holder').eq('profile_id', a.me.id).maybeSingle(), []);
  const [bank, setBank] = useState<any>({}); useEffect(() => { if (priv) setBank(priv); }, [priv]);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const [phone, setPhone] = useState(''); const { data: myDob, reload: rDob } = useLoad(() => db.rpc<string | null>('my_dob'), []); const [dob, setDob] = useState('');
  useEffect(() => { db.from('profiles').select('phone').eq('id', a.me.id).maybeSingle().then((p: any) => setPhone(p?.phone || '')); }, []);
  return (
    <Layout title="Tài khoản của tôi">
      <div className="grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
        {recovery && <Card title="Đặt mật khẩu mới" className="md:col-span-2"><p className="text-sm">Bạn vừa mở link đặt lại mật khẩu. Nhập mật khẩu mới bên dưới.</p></Card>}
        <Card title="Thông tin">
          <dl className="space-y-1.5 text-sm">
            <div><dt className="inline text-ink-500">Họ tên: </dt><dd className="inline font-medium">{a.me.full_name}</dd></div>
            <div><dt className="inline text-ink-500">Email: </dt><dd className="inline">{a.me.email}</dd></div>
            <div><dt className="inline text-ink-500">Mã NV: </dt><dd className="inline">{a.me.employee_code}</dd></div>
            <div><dt className="inline text-ink-500">Cấp bậc: </dt><dd className="inline">{a.me.job_level_name || '—'}</dd></div>
            <div><dt className="inline text-ink-500">Quản lý trực tiếp: </dt><dd className="inline">{a.me.manager_name || '—'}</dd></div>
            <div className="flex flex-wrap gap-1"><dt className="text-ink-500">Vai trò: </dt>{a.me.roles.map(r => <Badge key={r}>{ROLES.find(x => x[0] === r)?.[1] || r}</Badge>)}</div>
          </dl>
          <Field label="Số điện thoại" className="mt-3"><div className="flex gap-2"><Input value={phone} onChange={e => setPhone(e.target.value)} />
            <Button loading={busy} onClick={() => run(async () => { await db.from('profiles').update({ phone }).eq('id', a.me.id); }, 'Đã lưu')}>Lưu</Button></div></Field>
          <Field label="Ngày sinh 🎂" className="mt-3" hint={myDob ? 'Muốn sửa ngày sinh, liên hệ HCNS.' : 'Khai 1 lần để cả công ty chúc mừng sinh nhật bạn (chỉ hiện ngày/tháng).'}>
            {myDob ? <div className="text-sm font-semibold">{String(myDob).split('-').reverse().join('/')}</div>
              : <div className="flex gap-2"><Input type="date" value={dob} onChange={e => setDob(e.target.value)} />
                <Button loading={busy} onClick={() => run(async () => { await db.rpc('set_my_dob', { p_dob: dob }); rDob(); }, 'Đã lưu ngày sinh')}>Lưu</Button></div>}</Field>
        </Card>
        <Card title="Đổi mật khẩu">
          <div className="space-y-3"><Field label="Mật khẩu mới (≥ 8 ký tự)"><Input type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
            <Field label="Nhập lại"><Input type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
            <Button variant="dark" loading={busy} onClick={() => run(async () => { if (pw.length < 8) throw new Error('Tối thiểu 8 ký tự'); if (pw !== pw2) throw new Error('Hai mật khẩu không khớp'); await auth.updatePassword(pw); sessionStorage.removeItem('nt_recovery'); setPw(''); setPw2(''); }, 'Đã đổi mật khẩu')}>Đổi mật khẩu</Button></div>
        </Card>
        <Card title="Tài khoản nhận lương">
          <div className="space-y-3">
            <Field label="Ngân hàng"><Select options={BANKS} value={bank.bank_bin || ''} onChange={v => setBank({ ...bank, bank_bin: v })} placeholder="— Chọn —" /></Field>
            <Field label="Số tài khoản"><Input value={bank.bank_account || ''} onChange={e => setBank({ ...bank, bank_account: e.target.value.replace(/\s/g, '') })} /></Field>
            <Field label="Chủ tài khoản (viết hoa không dấu)"><Input value={bank.bank_holder || ''} onChange={e => setBank({ ...bank, bank_holder: stripVN(e.target.value).toUpperCase() })} /></Field>
            <Button variant="dark" loading={busy} onClick={() => run(async () => { await db.from('profile_private').update({ bank_bin: bank.bank_bin || null, bank_account: bank.bank_account || null, bank_holder: bank.bank_holder || null }).eq('profile_id', a.me.id); }, 'Đã lưu tài khoản')}>Lưu</Button>
          </div>
        </Card>
        <Card title="Thông báo & cài ứng dụng">
          <div className="space-y-3 text-sm">
            <div>Thông báo trên thiết bị: <Badge color={perm === 'granted' ? 'green' : 'amber'}>{perm === 'granted' ? 'Đã bật' : perm === 'denied' ? 'Đã chặn — mở cài đặt trình duyệt để bật' : perm === 'unsupported' ? 'Trình duyệt không hỗ trợ' : 'Chưa bật'}</Badge></div>
            {isIOS() && !isStandalone() && <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Bạn đang mở bằng trình duyệt. iPhone chỉ nhận thông báo khi mở ERP <b>từ biểu tượng trên màn hình chính</b> (Safari → Chia sẻ → Thêm vào MH chính).</div>}
            {pushSupported() && perm !== 'denied' && <div className="flex flex-wrap gap-2">
              <Button variant={perm === 'granted' ? undefined : 'primary'} loading={busy} onClick={() => run(async () => { const p = perm === 'granted' ? (await subscribePush(), 'granted' as NotificationPermission) : await enablePush(); setPerm(p); if (p !== 'granted') throw new Error('Chưa được cho phép thông báo'); }, 'Đã bật thông báo cho thiết bị này')}>{perm === 'granted' ? '↻ Bật lại thông báo đẩy cho máy này' : 'Bật thông báo'}</Button>
              {perm === 'granted' && <Button onClick={() => run(async () => { await db.rpc('push_test'); }, 'Đã gửi thử — khóa máy / thoát app để xem')}>Gửi thử</Button>}</div>}
            <p className="text-ink-600"><b>iPhone:</b> mở bằng Safari → nút Chia sẻ → “Thêm vào MH chính”, rồi mở app từ màn hình chính và bấm “Bật thông báo”.<br /><b>Android:</b> Chrome → menu ⋮ → “Cài đặt ứng dụng”.</p>
            <p className="text-xs text-ink-400">Đã bật thì thông báo hiện trên màn hình khóa cả khi app chưa mở. Chạm vào thông báo là mở đúng mục liên quan. Mỗi máy (điện thoại, máy tính) cần bật 1 lần.</p>
          </div>
        </Card>
        <ZaloMe />
      </div>
    </Layout>
  );
}

// Bản 65 — Nhận thông báo ERP qua Zalo: tự liên kết bằng mã 6 số, bật / tắt, chọn loại không nhận
function ZaloMe() {
  const a = useApp(); const { busy, run } = useAction(); const cfg = zaloCfgOf(a.settings);
  const { data: link, reload } = useLoad(() => db.from<any>('zalo_links').select('*').eq('profile_id', a.me.id).maybeSingle(), []);
  const { data: recent, reload: rRecent } = useLoad(() => db.from<any[]>('zalo_outbox').select('id,created_at,text,status,error').eq('recipient_id', a.me.id).order('id', { asc: false }).limit(5), []);
  const [code, setCode] = useState<{ code: string; expires_at: string; bot?: any } | null>(null);
  const [left, setLeft] = useState(0);
  // chờ bot xác nhận: hỏi lại 4 giây / lần đến khi liên kết xong hoặc mã hết hạn
  useEffect(() => {
    if (!code) return; const exp = new Date(code.expires_at).getTime();
    const t = setInterval(async () => {
      const s = Math.max(0, Math.round((exp - Date.now()) / 1000)); setLeft(s);
      if (s <= 0) { setCode(null); return; }
      let l: any = null; try { l = await db.from<any>('zalo_links').select('profile_id').eq('profile_id', a.me.id).maybeSingle(); } catch { /* mạng chập chờn: hỏi lại lần sau */ }
      if (l) { setCode(null); toast.ok('Đã liên kết Zalo — từ giờ thông báo ERP sẽ gửi vào Zalo của bạn'); reload(); rRecent(); }
    }, 4000);
    return () => clearInterval(t);
  }, [code]);
  const botName = code?.bot?.name || cfg.bot?.name || 'bot của công ty';
  const kinds = ZALO_KINDS.filter(k => (cfg.kinds || []).includes(k[0]));
  const l = link as any;
  return (
    <Card title="Nhận thông báo qua Zalo" className="min-w-0 md:col-span-2">
      <div className="space-y-3 text-sm">
        {cfg.mode !== 'live' && <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{cfg.mode === 'test' ? '🧪 Công ty đang thử nghiệm Zalo — bạn liên kết trước, khi chạy thật sẽ nhận tin.' : 'Zalo chưa bật cho toàn công ty — bạn vẫn liên kết trước và gửi thử được.'}</div>}
        {!l ? <>
          <p className="text-ink-600">Liên kết 1 lần: ERP sẽ nhắn Zalo cho bạn khi có việc (VD: có HĐ nháp để gửi khách, chờ duyệt…), bấm link trong tin là mở đúng phiếu.</p>
          {!code ? <Button variant="primary" loading={busy} onClick={() => run(async () => { const r = await db.rpc<any>('zalo_link_code'); setCode(r); setLeft(900); })}>Lấy mã liên kết</Button>
            : <div className="rounded-xl border-2 border-brand-300 bg-brand-50 p-4">
              <div className="text-ink-600">Mã của bạn (còn {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}):</div>
              <div className="my-1 select-all font-mono text-3xl font-bold tracking-[0.3em] text-brand-700">{code.code}</div>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-700">
                <li>Mở Zalo, tìm <b>{botName}</b> (ô tìm kiếm của Zalo).</li>
                <li>Nhắn mã <b>{code.code}</b> cho bot.</li>
                <li>Bot trả lời "Đã liên kết" là xong — trang này tự cập nhật.</li></ol>
              <div className="mt-2 text-xs text-ink-500">Không đưa mã cho người khác: ai nhắn mã này trước sẽ nhận thông báo của bạn.</div>
            </div>}
        </> : <>
          <div className="flex min-w-0 flex-wrap items-center gap-2 break-words">Đã liên kết với Zalo <b>{l.zalo_name || '—'}</b> <span className="text-xs text-ink-400">từ {fmtDateTime(l.linked_at)}</span>
            {l.blocked ? <Badge color="red">Admin đang tạm khóa</Badge> : l.on ? <Badge color="green">Đang nhận</Badge> : <Badge color="gray">Đã tắt</Badge>}</div>
          <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={!!l.on} onChange={e => run(async () => { await db.rpc('zalo_set_my', { p_on: e.target.checked }); reload(); })} /> Nhận thông báo ERP qua Zalo (hoặc nhắn TẮT / BẬT cho bot)</label>
          {kinds.length > 0 && <Field label="Tích những loại KHÔNG muốn nhận qua Zalo (vẫn xem được trên ERP)">
            <Chips options={kinds} value={l.mute || []} onChange={v => run(async () => { await db.rpc('zalo_set_my', { p_on: null, p_mute: v }); reload(); })} /></Field>}
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={() => run(async () => { await db.rpc('zalo_test_me'); setTimeout(rRecent, 3000); }, 'Đã gửi thử — xem Zalo sau vài giây')}>Gửi thử</Button>
            <Button loading={busy} onClick={() => confirm('Hủy liên kết Zalo? Bạn sẽ không nhận thông báo qua Zalo nữa.') && run(async () => { await db.rpc('zalo_unlink', {}); reload(); }, 'Đã hủy liên kết')}>Hủy liên kết</Button></div>
          {!!(recent as any[])?.length && <div><div className="mb-1 text-xs font-medium text-ink-500">Tin gần đây gửi cho bạn</div>
            <ul className="space-y-1">{(recent as any[]).map(m => <li key={m.id} className="flex min-w-0 items-center gap-2 text-xs"><span className="whitespace-nowrap text-ink-400">{fmtDateTime(m.created_at)}</span>
              <span className="min-w-0 flex-1 truncate">{String(m.text).split('\n')[0]}</span>
              <Badge color={m.status === 'da_gui' ? 'green' : m.status === 'loi' ? 'red' : m.status === 'bo_qua' ? 'gray' : 'amber'}>{({ cho: 'Chờ', dang_gui: 'Đang gửi', da_gui: 'Đã gửi', loi: 'Lỗi', bo_qua: 'Bỏ qua' } as any)[m.status]}</Badge></li>)}</ul></div>}
          <p className="text-xs text-ink-400"><b>Có HĐ nháp / HĐ đã ký:</b> bot gửi 2 tin — tin thứ 2 là tin gửi khách (có link xem PDF). <b>Bấm giữ tin đó → Chuyển tiếp → chọn nhóm khách</b>, rồi nhắn bot <b>G mã phiếu</b> (VD: G XHD00012) để ERP ghi "đã gửi khách". Link "Mở ERP" trong các tin khác: nếu mở trong trình duyệt của Zalo mà chưa đăng nhập, chọn "Mở bằng trình duyệt".</p>
        </>}
      </div>
    </Card>
  );
}
