import React, { useState } from 'react';
import { Layout } from '../../components/Layout';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Select, Table, Td, Textarea, useAction, useLoad, ask } from '../../components/ui';
import { Pager, usePager } from '../../components/Pager';
import { db } from '../../lib/sb';
import { useApp, go } from '../../state';
import { fmtDate, fmtDateTime, num, today, addDays } from '../../lib/format';
import { LS, whenText } from './Leave';

const KIND: Record<string, string> = { cong_tac: 'Công tác', xac_nhan_cong: 'Xác nhận công', xin_muon_som: 'Xin muộn/sớm', quen_cham_vao: 'Quên chấm công đến', quen_cham_ra: 'Quên chấm công về' };
const TIMED = ['xac_nhan_cong', 'quen_cham_vao', 'quen_cham_ra'];

export default function Approvals() {
  const a = useApp(); const { run } = useAction(); const [hist, setHist] = useState(false); const [leaveFor, setLeaveFor] = useState(false); const [delOpen, setDelOpen] = useState(false);
  // Người có quyền duyệt: quản lý (có cấp dưới) / TN / TP / Admin / BGĐ / HCNS, hoặc đang được ủy quyền duyệt.
  // Nhân viên còn lại vào đây CHỈ XEM (đơn của mình) — không duyệt, không ủy quyền, không tạo đơn hộ. Máy chủ cũng tự chặn (decide_request, delegations).
  const { data: dels, reload: r3 } = useLoad(() => db.from('delegations').select('*').is('revoked_at', null).gte('to_at', new Date().toISOString()).order('from_at'), []);
  const nowIso = new Date().toISOString();
  const delegated = ((dels as any[]) || []).some(d => d.delegate_id === a.me.id && d.from_at <= nowIso);
  const lead = a.isLead || a.has('hcns'); const canDecide = lead || delegated;
  const mine = (q: any) => (lead || delegated ? q.neq('profile_id', a.me.id) : q.eq('profile_id', a.me.id));
  const { data: lv, loading, reload } = useLoad(() => mine(db.from('leave_requests').select('*')).eq('status', hist ? 'da_duyet' : 'cho_duyet').order('start_date', { asc: !hist }).limit(200), [hist, canDecide]);
  const { data: ar, reload: r2 } = useLoad(() => mine(db.from('attendance_requests').select('*')).eq('status', hist ? 'da_duyet' : 'cho_duyet').order('work_date', { asc: !hist }).limit(200), [hist, canDecide]);
  const pl = usePager('appr_leave', [hist]); const pa = usePager('appr_att', [hist]); const [confirm, setConfirm] = useState<any>(null);
  const decide = async (table: 'leave' | 'attendance', id: string, ok: boolean) => {
    // Bản 28: duyệt quên chấm → nhập giờ vào / ra thực tế (xem camera) để tính đi muộn, chuyên cần
    if (ok && table === 'attendance') { const r = ((ar as any[]) || []).find(x => x.id === id); if (TIMED.includes(r?.kind)) { setConfirm(r); return; } }
    const note = ok ? '' : await ask({ title: 'Từ chối đơn', input: { label: 'Lý do', required: true } });
    if (note === null) return;
    run(async () => { await db.rpc('decide_request', { p_table: table, p_id: id, p_approve: ok, p_note: note || null }); reload(); r2(); }, ok ? 'Đã duyệt' : 'Đã từ chối');
  };
  // Bản 45: nhân sự chọn nhầm loại đơn → người duyệt sửa loại rồi bấm Duyệt (chỉ khi đơn còn chờ duyệt)
  // Bản 73: admin / BGĐ / HCNS sửa loại cả đơn ĐÃ DUYỆT (duyệt nhầm loại) — sổ phép, bảng công tự tính lại
  const canFixApproved = a.isAdmin || a.has('hcns', 'bgd');
  const changeType = async (r: any) => {
    const hours = r.part === 'hours'; const done = r.status === 'da_duyet';
    const opts = a.opts('leave_type').filter(([k]) => k !== r.leave_type && k !== 'khong_phep' && (hours ? !!(a.lk('leave_type', k)?.extra?.hours || a.lk('leave_type', k)?.extra?.work) : !a.lk('leave_type', k)?.extra?.hours));
    const t = await ask({ title: `Sửa loại đơn · ${a.personName(r.profile_id)}`, message: <>Đang là: <b>{a.label('leave_type', r.leave_type)}</b> · {whenText(r)}. {done ? <>Đơn <b>đã duyệt</b> — sửa xong vẫn giữ trạng thái đã duyệt; sổ phép và bảng công tự tính lại, nhân sự được báo loại mới.</> : <>Sửa xong bấm <b>Duyệt</b> như bình thường; nhân sự được báo loại mới.</>}</>,
      input: { label: 'Loại đúng', required: true, options: opts }, ok: 'Sửa loại' });
    if (!t) return;
    run(async () => { await db.rpc('leave_change_type', { p_id: r.id, p_type: t, p_note: done ? 'duyệt nhầm loại' : null }); reload(); }, 'Đã sửa loại đơn');
  };
  return (
    <Layout title="Duyệt đơn" actions={lead ? <><Button onClick={() => go('/hr/leave')}>Tạo đơn hộ</Button><Button onClick={() => setDelOpen(true)}>Ủy quyền duyệt</Button></> : undefined}>
      {!canDecide && <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">👀 Chế độ <b>chỉ xem</b>: đây là các đơn của bạn và trạng thái duyệt. Muốn tạo / hủy đơn, vào mục <a className="font-semibold underline" href="#/hr/leave">Xin nghỉ</a> hoặc <a className="font-semibold underline" href="#/hr/attendance">Chấm công → Đơn công</a>.</div>}
      {!lead && delegated && <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">Bạn đang được <b>ủy quyền duyệt</b> đơn thay quản lý trong thời gian ghi ở bảng cuối trang.</div>}
      <div className="mb-3 flex items-center gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hist} onChange={e => setHist(e.target.checked)} /> Xem đơn đã duyệt</label>
        {(a.isAdmin || a.has('tp_kd')) && <Button size="sm" onClick={() => go('/crm/quotes?status=cho_duyet')}>Báo giá chờ duyệt giá →</Button>}</div>
      <Card title="Đơn nghỉ · công tác · vắng theo giờ" bodyClass="p-0" className="mb-4">
        {loading ? <Loading /> : !(lv as any[])?.length ? <Empty>Không có đơn</Empty> : <><Table head={['Nhân sự', 'Loại', 'Thời gian', 'Ngày', 'Lý do', 'Gửi lúc', '']}>{pl.slice(lv as any[]).map(r => (
          <tr key={r.id}><Td className="whitespace-nowrap font-medium">{a.personName(r.profile_id)}</Td><Td>{a.label('leave_type', r.leave_type)}{r.late_notice && <Badge color="amber" className="ml-1">báo gấp</Badge>}</Td>
            <Td className="whitespace-nowrap">{whenText(r)}</Td><Td>{num(r.days, 1)}</Td>
            <Td className="max-w-xs">{r.reason}{r.backup_id && <div className="text-xs text-ink-400">Hỗ trợ: {a.personName(r.backup_id)}</div>}{r.handover && <div className="text-xs text-ink-400">Bàn giao: {r.handover}</div>}</Td><Td className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at)}</Td>
            <Td className="whitespace-nowrap">{r.status === 'cho_duyet' && canDecide ? <><Button size="sm" variant="ghost" onClick={() => changeType(r)} title="Nhân sự chọn nhầm loại đơn → sửa rồi Duyệt">Sửa loại</Button> <Button size="sm" variant="success" onClick={() => decide('leave', r.id, true)}>Duyệt</Button> <Button size="sm" variant="danger" onClick={() => decide('leave', r.id, false)}>Từ chối</Button></> : <><Badge color={LS[r.status][1]}>{LS[r.status][0]}</Badge>{r.status === 'da_duyet' && canFixApproved && r.profile_id !== a.me.id && <Button size="sm" variant="ghost" className="ml-1" onClick={() => changeType(r)} title="Duyệt nhầm loại (VD Việc riêng ↔ Phép năm) → sửa lại, đơn vẫn đã duyệt">Sửa loại</Button>}</>}</Td></tr>))}</Table><Pager p={pl} total={(lv as any[]).length} /></>}
      </Card>
      <Card title="Đơn công (quên chấm đến · quên chấm về · xác nhận công)" bodyClass="p-0" className="mb-4">
        {!(ar as any[])?.length ? <Empty>Không có đơn</Empty> : <><Table head={['Nhân sự', 'Loại', 'Ngày', 'Lý do', 'Giờ khai', 'Giờ chốt', '']}>{pa.slice(ar as any[]).map(r => (
          <tr key={r.id}><Td className="font-medium">{a.personName(r.profile_id)}</Td><Td>{KIND[r.kind]}{r.minutes && ` · ${r.minutes} phút`}</Td><Td>{fmtDate(r.work_date)}{r.part !== 'full' && ` (${r.part === 'am' ? 'sáng' : 'chiều'})`}</Td><Td>{r.reason}</Td>
            <Td className="whitespace-nowrap font-semibold tabular-nums">{r.req_time ? `${r.kind === 'quen_cham_ra' ? 'Về' : 'Vào'} ${String(r.req_time).slice(0, 5)}` : ''}</Td>
            <Td className="whitespace-nowrap text-xs">{r.confirm_in ? `Vào ${String(r.confirm_in).slice(0, 5)}` : ''}{r.confirm_out ? ` · Ra ${String(r.confirm_out).slice(0, 5)}` : ''}</Td>
            <Td className="whitespace-nowrap">{r.status === 'cho_duyet' && canDecide ? <><Button size="sm" variant="success" onClick={() => decide('attendance', r.id, true)}>Duyệt</Button> <Button size="sm" variant="danger" onClick={() => decide('attendance', r.id, false)}>Từ chối</Button></> : <Badge color={LS[r.status][1]}>{LS[r.status][0]}</Badge>}</Td></tr>))}</Table><Pager p={pa} total={(ar as any[]).length} /></>}
      </Card>
      <Card title="Ủy quyền đang hiệu lực" bodyClass="p-0">
        {!(dels as any[])?.length ? <Empty>Không có</Empty> : <Table head={['Người ủy quyền', 'Người được ủy quyền', 'Từ', 'Đến', 'Lý do', '']}>{(dels as any[]).map(d => (
          <tr key={d.id}><Td>{a.personName(d.delegator_id)}</Td><Td>{a.personName(d.delegate_id)}</Td><Td>{fmtDateTime(d.from_at)}</Td><Td>{fmtDateTime(d.to_at)}</Td><Td>{d.reason}</Td>
            <Td>{(d.delegator_id === a.me.id || a.isAdmin) && <Button size="sm" variant="ghost" onClick={() => run(async () => { await db.from('delegations').update({ revoked_at: new Date().toISOString() }).eq('id', d.id); r3(); }, 'Đã thu hồi')}>Thu hồi</Button>}</Td></tr>))}</Table>}
      </Card>
      {confirm && <ConfirmTime r={confirm} onClose={() => setConfirm(null)} onDone={() => { setConfirm(null); r2(); }} />}
      {lead && <Delegate open={delOpen} onClose={() => setDelOpen(false)} onDone={() => { setDelOpen(false); r3(); }} />}
    </Layout>
  );
}

function Delegate({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const a = useApp(); const [f, setF] = useState({ delegate_id: '', from: today(), to: addDays(today(), 3), reason: '' }); const { busy, run } = useAction();
  return (
    <Modal open={open} onClose={onClose} title="Ủy quyền duyệt khi vắng" size="sm" footer={<Button variant="primary" loading={busy} onClick={() => run(async () => {
      await db.from('delegations').insert({ delegator_id: a.me.id, delegate_id: f.delegate_id, from_at: new Date(f.from + 'T00:00:00+07:00').toISOString(), to_at: new Date(f.to + 'T23:59:59+07:00').toISOString(), reason: f.reason || null }); onDone();
    }, 'Đã ủy quyền')}>Ủy quyền</Button>}>
      <div className="space-y-3">
        <Field label="Người được ủy quyền" required><Select options={a.people.filter(p => p.id !== a.me.id).map(p => [p.id, p.full_name])} value={f.delegate_id} onChange={v => setF({ ...f, delegate_id: v })} placeholder="— Chọn —" /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Từ ngày"><Input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field><Field label="Đến ngày (tối đa 30 ngày)"><Input type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field></div>
        <Field label="Lý do"><Textarea value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /></Field>
        <p className="text-xs text-ink-500">Người được ủy quyền duyệt được đơn của cấp dưới bạn trong thời gian này. Mọi lần duyệt đều ghi nhật ký.</p>
      </div>
    </Modal>
  );
}

/** Duyệt đơn quên chấm: người duyệt chốt giờ vào / ra thực tế (xem camera). Bản 37: đơn quên chấm đến / về điền sẵn giờ nhân viên khai, sửa nếu sai */
function ConfirmTime({ r, onClose, onDone }: { r: any; onClose: () => void; onDone: () => void }) {
  const a = useApp(); const { busy, run } = useAction(); const hm = (x: any) => (x ? String(x).slice(0, 5) : '');
  const isIn = r.kind === 'quen_cham_vao', isOut = r.kind === 'quen_cham_ra', legacy = !isIn && !isOut;
  const [tin, setIn] = useState(isIn ? hm(r.req_time) : ''); const [tout, setOut] = useState(isOut ? hm(r.req_time) : ''); const [note, setNote] = useState('');
  const { data: ev } = useLoad(() => db.from('attendance_events').select('kind,at').eq('profile_id', r.profile_id).eq('work_date', r.work_date).neq('status', 'rejected').order('at'), [r.id]);
  const evs = (ev as any[]) || []; const hasIn = evs.some(e => e.kind === 'in'); const t = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
  const ok = isIn ? !!tin : isOut ? !!tout : (hasIn || !!tin);
  return <Modal open onClose={onClose} title={`Duyệt ${(KIND[r.kind] || '').toLowerCase()} · ${a.personName(r.profile_id)} · ${fmtDate(r.work_date)}`} size="sm"
    footer={<Button variant="success" loading={busy} disabled={!ok} onClick={() => run(async () => {
      await db.rpc('decide_request', { p_table: 'attendance', p_id: r.id, p_approve: true, p_note: note || null, p_in: isOut ? null : tin || null, p_out: isIn ? null : tout || null }); onDone(); }, 'Đã duyệt')}>Duyệt</Button>}>
    <div className="space-y-3 text-sm">
      <div className="rounded-lg bg-ink-50 px-3 py-2">Lý do: {r.reason}
        {r.req_time && <div className="mt-1">Nhân viên khai giờ {isOut ? 'về' : 'vào'}: <b className="tabular-nums">{hm(r.req_time)}</b></div>}
        <div className="mt-1 text-xs text-ink-500">Đã chấm hôm đó: {evs.length ? evs.map(e => `${e.kind === 'in' ? 'vào' : 'ra'} ${t(e.at)}`).join(' · ') : 'không có lần chấm nào'}</div></div>
      <p className="text-xs text-ink-600">{isIn ? <>Giờ vào bạn chốt là <b>giờ đến chính thức</b> (thay cả lần chấm muộn nếu có) — dùng tính <b>đi muộn</b>, chuyên cần và lương. Sai thì sửa lại theo camera.</>
        : isOut ? <>Giờ về bạn chốt là <b>giờ ra chính thức</b> — dùng tính <b>về sớm</b> và lương. Sai thì sửa lại.</>
        : <>Xem camera văn phòng rồi ghi giờ thực tế. Giờ vào dùng để tính <b>đi muộn</b> và <b>chuyên cần</b> như một lần chấm công bình thường.</>}</p>
      <div className={legacy ? 'grid grid-cols-2 gap-3' : ''}>
        {!isOut && <Field label={isIn ? 'Giờ vào làm (chốt) *' : hasIn ? 'Giờ vào thực tế (đã có lần chấm vào)' : 'Giờ vào thực tế *'}><Input type="time" value={tin} onChange={e => setIn(e.target.value)} /></Field>}
        {!isIn && <Field label={isOut ? 'Giờ về (chốt) *' : 'Giờ ra thực tế (nếu quên chấm ra)'}><Input type="time" value={tout} onChange={e => setOut(e.target.value)} /></Field>}</div>
      <Field label="Ghi chú"><Input value={note} onChange={e => setNote(e.target.value)} placeholder="VD: camera 08:25 vào cổng" /></Field>
    </div>
  </Modal>;
}
