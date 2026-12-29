// Bản 87 — Sổ hóa đơn → ⚖️ Đối chiếu MISA: nạp Excel "Tổng hợp tồn kho" của MISA, so từng mã hàng với ERP
import React, { useContext, useMemo, useState } from 'react';
import { SuaGia } from './SuaGiaNhap';
import { Badge, Button, cx, Empty, Input, Loading, StatusChips, Td, useAction, useLoad } from '../../components/ui';
import { Pager, usePager } from '../../components/Pager';
import { db } from '../../lib/sb';
import { fmtDate, money, num } from '../../lib/format';
import { norm } from '../../lib/sohd-norm';
import { CAN_XU_LY, cong, docFile, docTonMisa, doiChieu, gopErp, LOAI, xuatDoiChieu, type FileTon, type KetQua, type Loai } from '../../lib/tonmisa';

// Giữ file đã nạp khi chuyển tab (chỉ trong bộ nhớ trang; tải lại trang thì nạp lại)
let nho: { ten: string; f: FileTon; tu: string; den: string } | null = null;
const H = ({ children, r, l }: { children?: React.ReactNode; r?: boolean; l?: boolean }) => <th className={cx('whitespace-nowrap px-3 py-2 font-medium', r && 'text-right', l && 'border-l-2 border-ink-200')}>{children}</th>;
const lechCls = (v: number) => Math.abs(v) > 0.5 ? 'font-bold text-red-600' : 'text-emerald-700';
const dau = (v: number) => (v > 0 ? '+' : '') + money(v);

export function DoiChieuMisa({ rev, onOpen }: { rev: number; onOpen: (id: string) => void }) {
  const [file, setFileS] = useState(nho); const [err, setErr] = useState(''); const { busy, run } = useAction(); const [loai, setLoai] = useState('can'); const [q, setQ] = useState('');
  const setFile = (x: typeof nho) => { nho = x; setFileS(x); };
  const nap = (fl?: File | null) => fl && run(async () => { setErr(''); try { const f = docTonMisa(await docFile(fl)); setFile({ ten: fl.name, f, tu: f.ky?.tu || '', den: f.ky?.den || '' }); setLoai('can'); } catch (e: any) { setErr(e?.message || String(e)); } });
  const saiKy = !!file && !!file.tu && !!file.den && file.tu > file.den;
  const erp = useLoad(() => file && !saiKy ? db.rpc<any>('so_hd', { p: { xem: 'hang', tu: file.tu, den: file.den, limit: 20000 } }).then(r => gopErp(r.rows)) : Promise.resolve(null), [file?.ten, file?.tu, file?.den, rev]);
  const kq = useMemo(() => file && erp.data ? doiChieu(file.f.rows, erp.data) : [], [file?.f, erp.data]);
  const dem = useMemo(() => kq.reduce((x, r) => { x[r.loai] = (x[r.loai] || 0) + 1; return x; }, {} as Record<string, number>), [kq]);
  const tu = norm(q).split(' ').filter(Boolean); const can = CAN_XU_LY.reduce((x, k) => x + (dem[k] || 0), 0);
  const thuoc = (r: KetQua) => !loai || (loai === 'can' ? CAN_XU_LY.includes(r.loai) : r.loai === loai);
  const view = kq.filter(r => thuoc(r) && (!tu.length || (s => tu.every(w => s.includes(w)))(norm([r.ma, r.ma2, r.ten, r.e?.hd, r.e?.xe, ...(r.e?.phieu || []).flatMap(p => [p.so, p.code, p.kh])].join(' ')))));
  const pg = usePager('so_misa', [loai, q, file?.ten]);
  const chon = <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"><input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { nap(e.target.files?.[0]); e.target.value = ''; }} />{busy ? '⏳ Đang đọc…' : file ? '⇪ Nạp file khác' : '⇪ Nạp file MISA'}</label>;
  // Bảng tổng chỉ cộng mã có ở cả 2 bên — cộng cả mã 1 bên thì hàng cũ trên MISA làm số chênh vô nghĩa
  const chung = kq.filter(r => r.m && r.e); const M = cong(chung.map(r => r.m)), E = cong(chung.map(r => r.e));
  const lechKy = !!file?.f.ky && (file.tu !== file.f.ky.tu || file.den !== file.f.ky.den); const hang = (nhan: string, x: number, y: number, dam?: boolean) => <tr key={nhan} className={cx(dam && 'bg-ink-50/60 font-bold')}><Td>{nhan}</Td><Td className="text-right tabular-nums">{money(x)}</Td><Td className="text-right tabular-nums">{money(y)}</Td><Td className={cx('text-right tabular-nums', lechCls(x - y))}>{dau(x - y)}</Td></tr>;
  return <div className="space-y-3">
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink-200 bg-white p-4 shadow-soft">{chon}
      <div className="min-w-0 flex-1 basis-72 text-sm text-ink-600">{file ? <><b className="text-ink-900">{file.ten}</b> · {num(file.f.rows.length, 0)} mã<div className="text-xs text-ink-500">{file.f.tieuDe}</div></> : <>Trên MISA: <b>Kho → Báo cáo → Tổng hợp tồn kho</b> → xuất Excel, rồi nạp vào đây. File chỉ dùng để so, không sửa dữ liệu ERP hay MISA.</>}</div>
      {file && <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">Kỳ so <Input type="date" className="w-36" value={file.tu} onChange={e => setFile({ ...file, tu: e.target.value })} />→<Input type="date" className="w-36" value={file.den} onChange={e => setFile({ ...file, den: e.target.value })} /></div>}
      {err && <div className="w-full rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
      {file && !file.f.ky && <div className="w-full rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Không đọc được kỳ báo cáo trong file — chọn đúng từ ngày, đến ngày như trên MISA.</div>}
      {saiKy && <div className="w-full text-sm font-semibold text-red-600">Ngày bắt đầu sau ngày kết thúc</div>}
      {file && lechKy && !saiKy && <div className="flex w-full flex-wrap items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">⚠ Kỳ so đang khác kỳ trong file ({fmtDate(file.f.ky!.tu)} → {fmtDate(file.f.ky!.den)}) nên kết quả sẽ lệch giả.
        <Button onClick={() => setFile({ ...file, tu: file.f.ky!.tu, den: file.f.ky!.den })}>Về đúng kỳ file</Button></div>}
      {file?.f.canhBao.map(c => <div key={c} className="w-full rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">⚠ {c}</div>)}</section>
    {!file || saiKy ? null : erp.error ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erp.error}</div> : !erp.data ? <Loading /> : <>
      <div className="grid gap-3 sm:grid-cols-3">
        <The on={loai === 'khop'} onClick={() => setLoai('khop')} cls="border-emerald-200 bg-emerald-50 text-emerald-900" nhan="✅ Khớp — yên tâm" so={dem.khop || 0} phu={chung.length ? `${num((dem.khop || 0) / chung.length * 100, 1)}% trong ${num(chung.length, 0)} mã có ở cả 2 bên` : 'Không mã nào trùng giữa 2 bên'} />
        <The on={loai === 'can'} onClick={() => setLoai('can')} cls={can ? 'border-red-200 bg-red-50 text-red-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'} nhan="⚠ Cần xử lý" so={can} phu={can ? 'Làm lần lượt từng nhóm bên dưới' : 'Không còn mã nào lệch'} />
        <The on={loai === 'misa_cu'} onClick={() => setLoai('misa_cu')} cls="border-ink-200 bg-ink-50 text-ink-700" nhan="🗄 Tồn cũ chỉ trên MISA" so={dem.misa_cu || 0} phu="Không phát sinh trong kỳ — không tính là lệch" />
      </div>
      {can > 0 && <section className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-soft"><div className="border-b border-ink-100 px-4 py-2 text-sm font-semibold text-ink-900">Việc cần làm (bấm vào từng dòng để xem mã)</div>
        <ul className="divide-y divide-ink-100">{CAN_XU_LY.filter(k => dem[k]).map(k => <li key={k}><button className={cx('flex w-full flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2 text-left text-sm hover:bg-ink-50', loai === k && 'bg-ink-50')} onClick={() => setLoai(k)}>
          <Badge color={LOAI[k][1]}>{LOAI[k][0]} · {num(dem[k], 0)}</Badge><span className="min-w-0 flex-1 basis-80"><span className="text-ink-900">{LOAI[k][3]}</span><span className="block text-xs text-ink-500">{LOAI[k][2]}</span></span></button></li>)}</ul></section>}
      <section className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-soft"><div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead className="border-b border-ink-200 bg-ink-50/60 text-left text-xs text-ink-500"><tr><H>Mã có ở cả 2 bên — tiền theo giá nhập (đ)</H><H r>MISA</H><H r>ERP</H><H r>Chênh (MISA − ERP)</H></tr></thead>
        <tbody className="divide-y divide-ink-100">{hang('Đầu kỳ', M.dau, E.dau)}{hang('Nhập', M.nhap, E.nhap)}{hang('Xuất (ERP: HĐ đã ký)', M.xuat, E.xuat)}{hang('Cuối kỳ', M.cuoi, E.cuoi, true)}</tbody></table></div></section>
      <StatusChips value={loai} onChange={setLoai} items={[['can', 'Cần xử lý', can, 'red'], ['', 'Tất cả', kq.length, 'dark'], ...(Object.keys(LOAI) as Loai[]).map(k => [k, LOAI[k][0], dem[k] || 0, LOAI[k][1]] as [string, string, number, string])]} />
      <div className="flex flex-wrap items-center gap-2"><Input className="min-w-0 max-w-md flex-1 basis-60" placeholder="🔎 Mã hàng, tên hàng, số HĐ, khách, xe…" value={q} onChange={e => setQ(e.target.value)} />
        <Button variant="primary" loading={busy} disabled={!view.length} onClick={() => run(() => xuatDoiChieu(view, 'Doi_chieu_ton_kho_MISA_' + new Date().toISOString().slice(0, 10)), 'Đã xuất Excel')}>⬇ Excel ({num(view.length, 0)} mã)</Button>
        <span className="text-xs text-ink-500">{LOAI[loai as Loai]?.[2] || 'Trong mỗi nhóm, mã chênh tiền tồn lớn nhất lên đầu.'}</span></div>
      <section className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-soft">{!view.length ? <Empty>Không có mã nào</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[1040px] text-sm"><thead className="border-b border-ink-200 bg-ink-50/60 text-left text-xs text-ink-500">
        <tr><H /><th colSpan={2} className="border-l-2 border-ink-200 px-3 pt-2 text-center font-semibold">VÀO (đầu kỳ + nhập)</th><th colSpan={2} className="border-l-2 border-ink-200 px-3 pt-2 text-center font-semibold">XUẤT</th><th colSpan={3} className="border-l-2 border-ink-200 px-3 pt-2 text-center font-semibold">TỒN CUỐI KỲ</th><H l /></tr>
        <tr className="border-t border-ink-100"><H>Mặt hàng · mã hàng</H><H l r>MISA</H><H r>ERP</H><H l r>MISA</H><H r>ERP</H><H l r>MISA</H><H r>ERP</H><H r>Chênh giá trị</H><H l>Kết quả · HĐ trên ERP</H></tr></thead>
        <tbody className="divide-y divide-ink-100">{pg.slice(view).map(r => <Dong key={r.ma + (r.ma2 || '') + r.loai} r={r} onOpen={onOpen} />)}</tbody></table></div>}<Pager p={pg} total={view.length} /></section></>}
  </div>;
}

const The = ({ on, onClick, cls, nhan, so, phu }: { on: boolean; onClick: () => void; cls: string; nhan: string; so: number; phu: string }) =>
  <button onClick={onClick} className={cx('rounded-2xl border p-4 text-left shadow-soft', cls, on && 'ring-2 ring-brand-500')}><div className="text-sm font-semibold">{nhan}</div><div className="text-2xl font-bold tabular-nums">{num(so, 0)} mã</div><div className="text-xs opacity-80">{phu}</div></button>;

function Dong({ r, onOpen }: { r: KetQua; onOpen: (id: string) => void }) {
  const { m, e } = r; const suaGia = useContext(SuaGia); const d1 = r.loai === 'lech_tien' && e?.dong?.length === 1 && !e.dong[0].coPhieu ? e.dong[0] : null; const slVao = m ? m.sl.dau + m.sl.nhap : 0; const s = (v: number | undefined) => v === undefined ? <span className="text-ink-300">—</span> : num(v, 2); const vao = (d: typeof m) => d ? d.sl.dau + d.sl.nhap : undefined; const khac = (x?: number, y?: number) => Math.abs((x || 0) - (y || 0)) > 0.001 && 'font-bold text-red-600';
  const cl = Math.round((m?.gt.cuoi || 0) - (e?.gt.cuoi || 0)); const ph = Array.from(new Map((e?.phieu || []).map(p => [p.id, p])).values());
  return <tr><Td className="min-w-[230px]"><div className="line-clamp-2 font-semibold text-ink-900" title={r.ten}>{r.ten}</div><div className="font-mono text-[11px] text-ink-500">{r.ma}{r.ma2 && <> · ERP: <b className="text-amber-700">{r.ma2}</b></>} <span className="font-sans">{r.dvt}</span></div>{e?.xe && <div className="text-[11px] text-ink-500">HĐ nhập {e.hd} · 🚚 {e.xe}</div>}</Td>
    <Td className="border-l-2 border-ink-100 text-right tabular-nums">{s(vao(m))}</Td><Td className={cx('text-right tabular-nums', khac(vao(m), vao(e)))}>{s(vao(e))}</Td><Td className="border-l-2 border-ink-100 text-right tabular-nums">{s(m?.sl.xuat)}</Td><Td className={cx('text-right tabular-nums', khac(m?.sl.xuat, e?.sl.xuat))}>{s(e?.sl.xuat)}</Td>
    <Td className="border-l-2 border-ink-100 text-right tabular-nums">{s(m?.sl.cuoi)}</Td><Td className={cx('text-right tabular-nums', khac(m?.sl.cuoi, e?.sl.cuoi))}>{s(e?.sl.cuoi)}</Td><Td className={cx('text-right tabular-nums', lechCls(cl))}>{cl ? dau(cl) : '0'}</Td>
    <Td className="border-l-2 border-ink-100"><Badge color={LOAI[r.loai][1]}>{LOAI[r.loai][0]}</Badge>{d1 && suaGia && <button className="ml-2 whitespace-nowrap text-xs font-semibold text-brand-700 underline" onClick={() => suaGia({ id: d1.id, ma: e!.ma, ten: r.ten, gia: d1.gia, goiY: slVao ? Math.round((m!.gt.dau + m!.gt.nhap) / slVao * 100) / 100 : undefined })}>✎ Sửa giá nhập</button>}<div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs">{ph.slice(0, 4).map(p => <button key={p.id} className="font-semibold text-brand-700 hover:underline" title={p.kh} onClick={() => onOpen(p.id)}>{p.so ? 'HĐ ' + p.so : p.code}{p.st !== 'da_ky' ? ' (chưa ký)' : p.ngay ? ' · ' + fmtDate(p.ngay) : ''}</button>)}{ph.length > 4 && <span className="text-ink-400">+{ph.length - 4}</span>}</div></Td></tr>;
}
