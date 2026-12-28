// Sale: dòng HĐ APT của mình cần xử lý · Người được cấp quyền: duyệt mở chặn
import React, { useEffect, useMemo, useState } from 'react';
import { Layout } from '../../components/Layout';
import { Badge, Button, Card, cx, Empty, ErrorBox, Input, Loading, Select, StatusChips, Table, Tabs, Td, ask, toast, useAction, useLoad } from '../../components/ui';
import { Pager, usePager } from '../../components/Pager';
import { db, fetchAll } from '../../lib/sb';
import { useApp } from '../../state';
import { fmtDateTime, money, num, stripVN } from '../../lib/format';
import { bienTone, deXuat, dueTxt, GiaApt, lineName, LuongBadge, Money, pctTxt, REPLY, ST, StatusBadge, useAccCfg } from './common';
import { LineModal } from './Acc';
import { canFixPrice, ClaimForm, ReplyForm } from './forms';
import { aptPriceMsg, INV_RESULT, InvResult } from '../../lib/doisoat';
import { writeXlsx } from '../../lib/xlsx';

const SEL = 'id,reply_sub,gia_nhap_goc,released_from,customer_id,ma_kh,claim_md,claim_gia,claimed_by,claimed_at,inv_qty,tt_khach,sl_tk,gia_von,bien_apt,apt_stt,truck_id,line_key,ma_dong,md,sale_id,sale_name,hh,dh,ten_apt,ten_ht,ten_tk,sl_apt,sl_ht,dvt_apt,dvt_ht,gia_khach,gia_nhap,gia_note,gia_de_xuat,gia_ap_dung,bien_nt,nk_ht,nk_tk,luong,status,issues,notes,phan_hoi,due_at,reply,reply_price,reply_note,replied_by,replied_at,approved_by,approved_at,approve_note,inv_no,inv_result,ma_kb_apt,acc_trucks(name,truck_date)';

function LineCard({ l, children, onOpen }: { l: any; children?: React.ReactNode; onOpen: () => void }) {
  const a = useApp(); const cfg = useAccCfg(); const [dt, dc] = dueTxt(l.status === 'blocked' ? l.due_at : null);
  return <div className="rounded-2xl border border-ink-200 bg-white p-4 shadow-soft">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><div className="text-xs text-ink-500">{l.acc_trucks?.name} · {l.ma_dong || l.md || <span className="font-semibold text-red-600">chưa có đơn</span>}{!l.sale_id && l.sale_name ? ' · sale ghi: ' + l.sale_name : ''}{l.hh ? ' · ' + l.hh : ''}{l.sale_id && l.sale_id !== a.me.id ? ' · ' + a.personName(l.sale_id) : ''}</div>
        <button className="mt-0.5 text-left font-semibold text-ink-900 hover:text-brand-700" onClick={onOpen}>{lineName(l).slice(0, 140)}</button></div>
      <div className="flex shrink-0 flex-col items-end gap-1"><StatusBadge s={l.status} />{dt && <span className={cx('text-xs', dc)}>{dt}</span>}</div>
    </div>
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm"><span>SL <b>{num(l.sl_apt ?? l.sl_ht, 0)}</b> {l.dvt_apt || l.dvt_ht}</span><span>Giá khách <b><Money v={l.gia_khach} /></b></span>
      <span>Giá APT <b><Money v={l.gia_nhap} /></b>{l.gia_note && Math.abs(l.gia_note - (l.gia_nhap || 0)) > 0.5 ? <> · NOTE <Money v={l.gia_note} /></> : ''}</span>{l.bien_nt !== null && <span>Biên NT <b className={bienTone(l.bien_nt, cfg.bien_nt_min, cfg.bien_nt_max, cfg.bien_chan_max)}>{pctTxt(l.bien_nt)}</b></span>}<LuongBadge l={l.luong} /></div>
    {(l.issues || []).map((x: string, i: number) => <div key={i} className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">⚠ {x}</div>)}
    {l.reply && <div className="mt-2 text-sm text-ink-600">Đã trả lời: <b>{REPLY[l.reply]}</b>{l.claim_md ? ` — ${l.claim_md}` : ''}{l.claim_gia ? ` — giá khách ${money(l.claim_gia)}` : ''}{l.reply_price ? ` — ${Math.round(l.reply_price)}` : ''}{l.reply_note ? ` — “${l.reply_note}”` : ''} <span className="text-xs text-ink-400">({l.replied_by && l.replied_by !== l.sale_id ? a.personName(l.replied_by) + ' · ' : ''}{fmtDateTime(l.replied_at)})</span></div>}
    {l.approve_note && <div className="mt-1 text-sm text-ink-600">{l.status === 'approved' ? 'Đã duyệt' : 'Người duyệt'}: “{l.approve_note}” <span className="text-xs text-ink-400">— {a.personName(l.approved_by)}</span></div>}
    {children}
  </div>;
}

/** Bản 84: giữ dữ liệu lần xem trước (theo tài khoản, chỉ trong bộ nhớ trang) → mở lại là hiện ngay, đồng thời tải bản mới ở nền */
let nho: { uid: string; rows: any[] } | null = null;
const NONE: any[] = [];
const loadMine = () => fetchAll<any>(() => db.from('acc_lines').select(SEL).eq('is_test', false).order('updated_at', { asc: false }).order('id'), 20000, 1000, 2);

type MTab = 'todo' | 'all' | 'price' | 'free';
export function AccMine() {
  const a = useApp(); const cfg = useAccCfg(); const [tab, setTab] = useState<MTab>(() => { const t = sessionStorage.getItem('nt_accmine') as MTab; return ['todo', 'all', 'price', 'free'].includes(t) ? t : 'todo'; });
  const [st, setSt] = useState(''); const [sel, setSel] = useState<any>(null); const [hd, setHd] = useState(''); const [q, setQ] = useState('');
  const go2 = (t: MTab) => { setTab(t); sessionStorage.setItem('nt_accmine', t); };
  // Bản 52: lọc theo XE đang đối soát (tab Đề xuất giá gửi APT) — nhớ trong phiên
  const [xe0, setXeS] = useState(() => sessionStorage.getItem('nt_accmine_xe') || '');
  const setXe = (v: string) => { setXeS(v); sessionStorage.setItem('nt_accmine_xe', v); };
  const { data, loading: dangTai, error, reload } = useLoad(loadMine, []);
  useEffect(() => { if (data) nho = { uid: a.me.id, rows: data }; }, [data]);
  const all = data || (nho?.uid === a.me.id ? nho.rows : NONE);
  const loading = dangTai && !data && all === NONE; // đã có dữ liệu thì không xóa danh sách khi tải lại
  const mine = useMemo(() => all.filter(l => l.sale_id && (l.sale_id === a.me.id || a.seesTeam)), [all, a.me.id, a.seesTeam]);
  const free = useMemo(() => all.filter(l => !l.sale_id && ['A', 'B'].includes(l.luong) && ['blocked', 'replied'].includes(l.status)), [all]);
  const todo = useMemo(() => mine.filter(l => ['blocked', 'replied', 'pending_approval'].includes(l.status)), [mine]);
  // Bản 23: biên ngoài khung chỉ cảnh báo (không chặn) — vẫn liệt kê để sale copy giá đề xuất gửi APT
  const xeOpts = useMemo<[string, string][]>(() => [...new Map<string, any>(mine.filter(l => l.apt_stt && l.truck_id).map(l => [l.truck_id, l.acc_trucks] as [string, any])).entries()]
    .sort((x, y) => String(y[1]?.truck_date || '').localeCompare(String(x[1]?.truck_date || '')) || String(x[1]?.name || '').localeCompare(String(y[1]?.name || '')))
    .map(([id, t]) => [id, `${t?.name || 'Xe'}${t?.truck_date ? ' · ' + String(t.truck_date).split('-').reverse().join('/') : ''} (${mine.filter(l => l.truck_id === id && l.apt_stt).length} dòng)`]), [mine]);
  const xe = xeOpts.some(o => o[0] === xe0) ? xe0 : ''; // xe đã nhớ nhưng không còn dòng → về Tất cả xe
  const onXe = (l: any) => !xe || l.truck_id === xe;
  const xeName = xe ? (mine.find(l => l.truck_id === xe)?.acc_trucks?.name || '') : '';
  const price = mine.filter(l => onXe(l) && l.apt_stt && l.gia_de_xuat && !l.gia_note && ['A', 'B'].includes(l.luong) && !['approved'].includes(l.status));
  const { busy, run } = useAction();
  const sentAll = () => run(async () => { if (!(await ask({ title: `Xác nhận đã gửi APT ${price.length} dòng?`, message: 'Giá nháp APT các dòng đổi theo giá đề xuất, dòng chốt ngay. HĐ chính thức lệch giá sẽ báo đỏ.', ok: 'Đã gửi APT' }))) return;
    for (const l of price) await db.rpc('acc_line_reply', { p_id: l.id, p_reply: 'da_gui_gia', p_note: 'Gửi APT hàng loạt' }); reload(); }, 'Đã chốt các dòng theo giá đề xuất');
  const c = (k: string) => todo.filter(l => l.status === k).length;
  // Chuỗi tìm của từng dòng chỉ dựng 1 lần khi dữ liệu đổi (trước đây dựng lại cho mọi dòng ở mỗi phím gõ)
  const tim = useMemo(() => new Map(all.map(l => [l.id, stripVN([l.md, l.ma_dong, l.hh, l.ten_apt, l.ten_ht, l.inv_no, l.acc_trucks?.name].join(' ')).toLowerCase()])), [all]);
  const qq = stripVN(q).toLowerCase(); const match = (l: any) => !qq || tim.get(l.id)!.includes(qq);
  const view = (tab === 'todo' ? todo.filter(l => !st || l.status === st) : tab === 'price' ? price : tab === 'free' ? free
    : mine.filter(l => !hd || (hd === 'co' ? !!l.inv_no : hd === 'mot' ? l.inv_result === 'mot_phan' : !l.inv_no))).filter(match);
  const pg = usePager('acc_mine', [tab, st, hd, q, xe]);
  const copyAll = () => { const t = ['Nam Trung đề nghị APT xuất giá các dòng sau:', ...price.slice().sort((x, y) => (x.apt_stt || 0) - (y.apt_stt || 0)).map(l => `• ${l.acc_trucks?.name || ''} | STT ${l.apt_stt} | ${l.hh || ''} | ${String(lineName(l)).slice(0, 60)} | giá nháp ${Math.round(l.gia_nhap)} → Đề nghị APT xuất giá ${Math.round(l.gia_de_xuat)}`), `(${price.length} dòng)`].join('\n'); if (!price.length) return toast.info('Không có dòng'); navigator.clipboard.writeText(t).then(() => toast.ok('Đã sao chép — dán vào Zalo gửi APT')); };
  // Excel gửi APT (bản 27b): dòng đề xuất giá + dòng sale / kế toán xác nhận APT xuất thẳng.
  // Cột A = Mã HH (khóa VLOOKUP sang file APT), B = Phản hồi APT, C = Giá đề nghị (số liền, định dạng 0 — không dấu chấm / phẩy)
  const xtSet = (l: any) => l.luong === 'C' && l.apt_stt && !l.inv_no && (l.reply === 'xuat_thang' || (l.notes || []).some((x: string) => x.startsWith('Kế toán đánh dấu APT xuất thẳng')));
  const xt = mine.filter(l => onXe(l) && xtSet(l));
  const exportPrice = () => {
    const rows = [...price.map(l => ({ l, xt: false })), ...xt.map(l => ({ l, xt: true }))]
      .sort((x, y) => String(x.l.acc_trucks?.name || '').localeCompare(String(y.l.acc_trucks?.name || '')) || (x.l.apt_stt || 0) - (y.l.apt_stt || 0));
    if (!rows.length) return toast.info('Không có dòng');
    writeXlsx(`gui-APT_${new Date().toISOString().slice(0, 10)}`, [
      ['Mã HH', 'Phản hồi APT', 'Giá đề nghị APT xuất', 'Xe', 'STT APT', 'MD', 'Tên hàng', 'SL', 'ĐVT', 'Giá nháp APT', 'Giá khách', 'Biên NT hiện tại', 'Sale', 'Ai xác nhận'],
      ...rows.map(({ l, xt: isXt }) => [l.hh || '', isXt ? 'XUẤT THẲNG' : `XUẤT GIÁ ${Math.round(Number(l.gia_de_xuat))}`, isXt ? '' : Math.round(Number(l.gia_de_xuat)),
        l.acc_trucks?.name || '', l.apt_stt ?? '', l.ma_dong || l.md || '', String(lineName(l)), Number(l.sl_apt ?? l.sl_ht) || '', l.dvt_apt || l.dvt_ht || '',
        Math.round(Number(l.gia_nhap) || 0), Math.round(Number(l.gia_khach) || 0), l.bien_nt === null || l.bien_nt === undefined ? '' : Number(l.bien_nt), a.personName(l.sale_id),
        isXt ? (l.reply === 'xuat_thang' ? 'Sale xác nhận xuất thẳng' : 'Kế toán đánh dấu xuất thẳng') : l.reply === 'da_gui_gia' ? 'Sale đã gửi giá' : 'Hệ thống đề xuất']),
    ], 'Gui APT', true, { fmt: { 2: 'plain', 9: 'int', 10: 'int', 11: 'pct' } });
  };
  // Bản 52: xuất TOÀN BỘ dòng của xe theo giá biên mục tiêu (3%) — luồng A (qua Nam Trung) + B (chờ hợp quy), mọi trạng thái.
  // Giá đề xuất APT xuất = giá khách ÷ (1 + biên mục tiêu), làm tròn đồng, số liền. Dòng thiếu giá khách vẫn liệt kê, cột giá để trống.
  const tgt = Number(cfg.bien_muc_tieu) || 0.03; const tgtTxt = pctTxt(tgt).replace(',00', '');
  const all3 = mine.filter(l => onXe(l) && l.apt_stt && ['A', 'B'].includes(l.luong))
    .sort((x, y) => String(x.acc_trucks?.name || '').localeCompare(String(y.acc_trucks?.name || '')) || (x.apt_stt || 0) - (y.apt_stt || 0));
  const gia3 = (l: any) => { const gk = Number(l.gia_khach || l.claim_gia || 0); return gk > 0 ? Math.round(gk / (1 + tgt)) : null; };
  const fileTag = () => `${xeName ? stripVN(xeName).replace(/[^A-Za-z0-9_-]+/g, '-') + '_' : ''}${new Date().toISOString().slice(0, 10)}`;
  const export3 = () => {
    if (!all3.length) return toast.info('Không có dòng');
    const thieu = all3.filter(l => gia3(l) === null).length;
    writeXlsx(`gia-${tgtTxt.replace('%', 'pct')}_APT_${fileTag()}`, [
      ['Mã hàng APT', `Giá đề xuất APT xuất (biên ${tgtTxt})`, 'Xe', 'STT APT', 'MD', 'Tên hàng', 'SL', 'ĐVT', 'Giá khách', 'Giá nháp APT', 'Biên NT hiện tại', 'Biên NT theo giá đề xuất', 'Luồng', 'Trạng thái', 'Sale', 'Ghi chú'],
      ...all3.map(l => { const g = gia3(l); const gk = Number(l.gia_khach || l.claim_gia || 0);
        return [l.hh || '', g ?? '', l.acc_trucks?.name || '', l.apt_stt ?? '', l.ma_dong || l.md || '', String(lineName(l)), Number(l.sl_apt ?? l.sl_ht) || '', l.dvt_apt || l.dvt_ht || '',
          gk || '', Math.round(Number(l.gia_nhap) || 0) || '', l.bien_nt === null || l.bien_nt === undefined ? '' : Number(l.bien_nt), g ? gk / g - 1 : '',
          `${l.luong}. ${l.luong === 'B' ? 'Chờ hợp quy' : 'Qua Nam Trung'}`, ST[l.status]?.[0] || l.status || '', a.personName(l.sale_id) || l.sale_name || '',
          g === null ? 'Thiếu giá khách — sale nhập giá khách' : !l.hh ? 'Thiếu mã hàng APT' : ''];
      }),
    ], `Gia ${tgtTxt}`, true, { fmt: { 1: 'plain', 8: 'int', 9: 'int', 10: 'pct', 11: 'pct' } });
    if (thieu) toast.info(`${thieu} dòng thiếu giá khách — cột giá để trống`);
  };
  // File gọn gửi APT: A Mã hàng APT · B Giá đề xuất APT xuất · C Xe (52b) · D Mã đơn · E Mã khai báo (52c)
  // (cùng bộ dòng file trên, bỏ dòng thiếu giá khách / mã hàng). Mã khai báo = mã trên file xe, thiếu thì lấy mã APT ghi trên nháp
  const export2 = () => {
    const rows = all3.filter(l => l.hh && gia3(l) !== null);
    if (!rows.length) return toast.info('Không có dòng đủ mã hàng + giá khách');
    writeXlsx(`ma-hang-gia-APT_${fileTag()}`, [['Mã hàng APT', 'Giá đề xuất APT xuất', 'Xe', 'Mã đơn', 'Mã khai báo'],
      ...rows.map(l => [l.hh, gia3(l), l.acc_trucks?.name || '', l.md || l.claim_md || '', l.ma_dong || l.ma_kb_apt || ''])], 'Gui APT', true, { fmt: { 1: 'plain' } });
    if (rows.length < all3.length) toast.info(`Bỏ ${all3.length - rows.length} dòng thiếu mã hàng / giá khách`);
  };
  return <Layout title="Việc HĐ của tôi">
    <Tabs value={tab} onChange={v => go2(v as MTab)} tabs={[['todo', <>Cần xử lý {todo.length > 0 && <Badge color="red">{todo.length}</Badge>}</>], ['all', `Tất cả dòng của tôi (${mine.length})`],
      ['price', <>Đề xuất giá gửi APT {price.length > 0 && <Badge color="purple">{price.length}</Badge>}</>], ['free', <>Dòng chưa có chủ {free.length > 0 && <Badge color="amber">{free.length}</Badge>}</>]]} />
    <div className="mt-3">
    {<>
    {tab === 'todo' && <><p className="mb-3 text-sm text-ink-600">Dòng hàng trên HĐ APT <b>chưa đủ điều kiện tự chốt</b>. Chọn 1 cách xử lý trong {cfg.han_sale_gio}h. Sửa trên NamtrungLog trước rồi mới bấm “Đã sửa hệ thống”.</p>
      <StatusChips value={st} onChange={setSt} items={[['', 'Tất cả', todo.length, 'dark'], ['blocked', ST.blocked[0], c('blocked'), 'red'], ['replied', ST.replied[0], c('replied'), 'amber'], ['pending_approval', ST.pending_approval[0], c('pending_approval'), 'purple']]} /></>}
    {tab === 'free' && <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Hàng đã lên xe nhưng <b>không tìm thấy đơn / sale trên hệ thống</b>. Nếu là hàng khách của bạn: tạo đơn trên NamtrungLog → bấm “Nhận dòng này”, nhập MD + giá khách. Kế toán kiểm rồi chốt.</p>}
    {tab === 'price' && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm">
      <span className="font-semibold text-ink-700">🚚 Xe đang đối soát:</span>
      <Select className="w-72" placeholder={`Tất cả xe (${xeOpts.length})`} options={xeOpts} value={xe} onChange={setXe} />
      <Button size="sm" onClick={export3}>⬇ Excel toàn bộ dòng giá {tgtTxt} ({all3.length})</Button>
      <Button size="sm" onClick={export2}>⬇ Excel Mã hàng + Giá đề xuất</Button>
      <span className="text-xs text-ink-500">Giá {tgtTxt} = giá khách ÷ {String(1 + tgt).replace('.', ',')} · gồm cả dòng chờ hợp quy, mọi trạng thái</span></div>}
    {tab === 'price' && (price.length > 0 || xt.length > 0) && <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm">Biên NT ngoài khung — hệ thống tính giá để biên NT về {pctTxt(cfg.bien_muc_tieu)}. Copy gửi APT, gửi xong bấm xác nhận. <b>Giá khách sai</b> thì bấm “Sửa giá khách” ngay trên dòng.
      <Button size="sm" variant="primary" onClick={copyAll}>📋 Copy tất cả gửi APT</Button><Button size="sm" onClick={exportPrice}>⬇ Xuất Excel{xt.length ? ` (+${xt.length} xuất thẳng)` : ''}</Button><Button size="sm" variant="success" loading={busy} onClick={sentAll}>✓ Đã gửi APT tất cả</Button></div>}
    <div className="mb-3 flex flex-wrap items-center gap-2"><Input className="max-w-xs" placeholder="🔎 MD, mã HH, tên hàng, số HĐ, xe…" value={q} onChange={e => setQ(e.target.value)} />
      {tab === 'all' && <span className="text-xs text-ink-500">Bấm vào dòng để xem chi tiết / sửa giá khách (khi HĐ ký APT chưa về).</span>}
      {tab === 'all' && <Select className="w-48" placeholder="HĐ đầu vào: tất cả" options={[['co', 'Đã có HĐ'], ['chua', 'Chưa có HĐ'], ['mot', 'Mới xuất một phần']]} value={hd} onChange={setHd} />}
      {dangTai && !loading && <span className="text-xs text-ink-400">Đang cập nhật…</span>}</div>
    <ErrorBox error={error} />
    {loading ? <Loading /> : !view.length ? <Card><Empty>{error && all === NONE ? 'Chưa tải được dữ liệu' : tab === 'todo' ? '🎉 Không có dòng nào cần bạn xử lý' : 'Không có dòng'}</Empty></Card> :
      tab === 'all' ? <Card bodyClass="p-0"><Table head={['Xe', 'MD', 'Tên hàng', 'SL', 'Giá APT', 'Giá khách', 'Biên NT', 'Trạng thái', 'HĐ đầu vào']}>{pg.slice(view).map(l =>
        <tr key={l.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setSel(l)}><Td className="whitespace-nowrap text-xs">{l.acc_trucks?.name}<div className="text-ink-400">{l.hh}</div></Td>
          <Td className="whitespace-nowrap text-xs">{l.ma_dong || l.md}{a.isLead && l.sale_id !== a.me.id && <div className="text-ink-400">{a.personName(l.sale_id)}</div>}</Td>
          <Td className="min-w-[200px] text-xs">{lineName(l).slice(0, 90)}</Td><Td className="text-right">{num(l.sl_apt ?? l.sl_ht, 0)} <span className="text-[11px] text-ink-400">{l.dvt_apt || l.dvt_ht}</span></Td>
          <Td className="text-right"><GiaApt l={l} /></Td><Td className="text-right"><Money v={l.gia_khach} /></Td><Td className={cx('text-right', bienTone(l.bien_nt, cfg.bien_nt_min, cfg.bien_nt_max, cfg.bien_chan_max))}>{pctTxt(l.bien_nt)}</Td>
          <Td><StatusBadge s={l.status} /><div className="mt-0.5"><LuongBadge l={l.luong} /></div></Td>
          <Td className="whitespace-nowrap text-xs">{l.inv_no ? <>{l.inv_no}<div><Badge color={INV_RESULT[l.inv_result as InvResult]?.[1]}>{INV_RESULT[l.inv_result as InvResult]?.[0].slice(0, 18)}</Badge></div></> : <span className="text-ink-400">Chưa có</span>}</Td></tr>)}</Table></Card> :
      <div className="space-y-3">{pg.slice(view).map(l => <LineCard key={l.id} l={l} onOpen={() => setSel(l)}>
        
        {tab === 'todo' && ['blocked', 'replied'].includes(l.status) && <ReplyForm line={l} onDone={reload} />}
        {tab === 'price' && (['blocked', 'replied'].includes(l.status) || canFixPrice(l)) && <ReplyForm line={l} onDone={reload} />}
        {tab === 'free' && <ClaimForm line={l} onDone={reload} />}</LineCard>)}</div>}
    <Pager p={pg} total={view.length} /></>}
    </div>
    {sel && <LineModal line={sel} onClose={() => setSel(null)} onChanged={() => { setSel(null); reload(); }} />}
  </Layout>;
}

export function AccApprove() {
  const a = useApp(); const { busy, run } = useAction(); const [sel, setSel] = useState<any>(null);
  const ids: string[] = a.settings.accounting?.approver_ids || []; const can = a.isAdmin || ids.includes(a.me.id);
  const { data, loading, reload } = useLoad(() => can ? db.from<any[]>('acc_lines').select(SEL).eq('status', 'pending_approval').order('replied_at').limit(500) : Promise.resolve([]), [can]);
  const act = (l: any, ok: boolean) => run(async () => {
    const note = await ask({ title: ok ? 'Duyệt mở chặn' : 'Từ chối', message: ok ? 'Dòng sẽ được chốt TRUE gửi APT.' : 'Dòng trả về sale xử lý tiếp.', input: { label: ok ? 'Ghi chú (nếu có)' : 'Lý do từ chối', required: !ok } });
    if (note === null) return; await db.rpc('acc_line_approve', { p_id: l.id, p_ok: ok, p_note: note }); reload();
  }, ok ? 'Đã duyệt' : 'Đã từ chối');
  const pg = usePager('acc_approve', [(data || []).length]);
  if (!can) return <Layout title="Duyệt mở chặn HĐ"><Card>Bạn chưa được cấp quyền duyệt. Admin/BGĐ thêm người duyệt ở Cấu hình → Kế toán – Hóa đơn.</Card></Layout>;
  const rows = data || [];
  return <Layout title="Duyệt mở chặn HĐ">
    <p className="mb-3 text-sm text-ink-600">Dòng chưa có đơn, giá khách = 0 hoặc biên NT dưới khung — sale xin duyệt ngoại lệ. Duyệt → dòng được chốt; hệ thống ghi tên, lý do, thời điểm.</p>
    {loading ? <Loading /> : !rows.length ? <Card><Empty>Không có dòng chờ duyệt</Empty></Card> :
      <div className="space-y-3">{pg.slice(rows).map(l => <LineCard key={l.id} l={l} onOpen={() => setSel(l)}>
        <div className="mt-3 flex gap-2"><Button variant="success" loading={busy} onClick={() => act(l, true)}>✓ Duyệt</Button><Button variant="danger" loading={busy} onClick={() => act(l, false)}>Từ chối</Button>
          <span className="self-center text-xs text-ink-500">Sale: {a.personName(l.replied_by)}</span></div></LineCard>)}
        <Pager p={pg} total={rows.length} className="rounded-2xl border border-ink-200 bg-white" /></div>}
    {sel && <LineModal line={sel} onClose={() => setSel(null)} onChanged={() => { setSel(null); reload(); }} />}
  </Layout>;
}
