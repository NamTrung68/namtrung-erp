// Bản 86 — Sổ hóa đơn: Nhập – Xuất – Tồn (#/hd/ql, thay "Duyệt giá & tồn HĐ")
//  1 nguồn số (hàm so_hd trên máy chủ), 4 cách xem: mặt hàng · HĐ nhập · HĐ xuất · xe hàng; bấm vào dòng để đi tiếp tới chứng từ. Thêm: tồn theo sale, duyệt giá.
//  Tồn đầu + nhập − xuất (đã ký, theo giá nhập) = tồn cuối. Tồn cuối gồm phần đã lên phiếu chưa ký + phần chưa xuất.
import React, { useContext, useEffect, useState } from 'react';
import { Layout } from '../../components/Layout';
import { Badge, Button, Card, cx, Empty, ErrorBox, Input, Loading, MonthPicker, Select, Tabs, Td, useAction, useLoad } from '../../components/ui';
import { Pager, usePager } from '../../components/Pager';
import { db } from '../../lib/sb';
import { fmtDate, money, num } from '../../lib/format';
import { useApp, useRoute } from '../../state';
import { InvoiceDetail, OST, TonReport, TraCuu } from '../out/Out';
import { DuyetGia, laNguoiDuyetGia } from './Hd';
import { LocHd, useLoc, type Loc } from './LocHd';
import { DoiChieuMisa } from './DoiChieuMisa';
import { SuaGia, SuaGiaNhap, type DongGia } from './SuaGiaNhap';
import { xuatMauMisa } from '../../lib/tonmisa';
import { xuatHang, xuatRa, xuatVao, xuatXe } from '../../lib/sohd';

type Tab = 'hang' | 'vao' | 'ra' | 'xe' | 'misa' | 'sale' | 'duyet';
type Ky = { kieu: 'thang' | 'all' | 'khoang'; thang: string; tu: string; den: string };
const homNay = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const cuoiThang = (m: string) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`; };
/** Kỳ → { tu, den } gửi máy chủ; bỏ trống = từ đầu / đến hôm nay */
const kyOf = (k: Ky) => k.kieu === 'all' ? { tu: '', den: '' } : k.kieu === 'thang' ? { tu: k.thang + '-01', den: cuoiThang(k.thang) > homNay() ? homNay() : cuoiThang(k.thang) } : { tu: k.tu, den: k.den };
/** 22.025.395.377 → "22,03 tỷ" */
const gon = (v: any) => { const n = Number(v) || 0, a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(2).replace('.', ',') + ' tỷ' : a >= 1e6 ? (n / 1e6).toFixed(a >= 1e8 ? 0 : 1).replace('.', ',') + ' triệu' : money(n); };
const sl = (v: any) => num(Number(v) || 0, 2);
const TT: Record<string, [string, string][]> = {
  hang: [['ton', 'Còn tồn (chưa xuất)'], ['het', 'Đã xuất hết'], ['dang', 'Đang làm phiếu, chưa ký'], ['qua30', 'Tồn quá 30 ngày'], ['thieu_ngay', 'Thiếu ngày HĐ nhập'], ['duoi_gia', 'Có dòng bán dưới giá nhập'], ['am', 'Xuất vượt số nhập']],
  vao: [['ton', 'Còn tồn'], ['het', 'Đã xuất hết'], ['thieu_ngay', 'Thiếu ngày HĐ'], ['thieu_xe', 'Chưa gắn xe']],
  ra: [['thieu_so', 'Đã ký, thiếu số HĐ'], ['chua_ky', 'Chưa ký (mọi kỳ)']],
  xe: [['thieu', 'Thiếu HĐ nhập'], ['ton', 'Còn tồn'], ['xong', 'Xong']],
};
const TT_ALL: Record<string, string> = { hang: 'Mọi tình trạng', vao: 'Mọi tình trạng', ra: 'Đã ký', xe: 'Mọi tình trạng' };
const H = ({ children, r, l }: { children?: React.ReactNode; r?: boolean; l?: boolean }) => <th className={cx('whitespace-nowrap px-3 py-2 font-medium', r && 'text-right', l && 'border-l-2 border-ink-200')}>{children}</th>;
const Bang = ({ children, min = 900 }: { children: React.ReactNode; min?: number }) => <div className="overflow-x-auto"><table className="w-full text-sm" style={{ minWidth: min }}>{children}</table></div>;
const Dau = ({ children }: { children: React.ReactNode }) => <thead className="border-b border-ink-200 bg-ink-50/60 text-left text-xs text-ink-500">{children}</thead>;
const Hop = ({ children }: { children: React.ReactNode }) => <section className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-soft">{children}</section>;
const HdSt = ({ s }: { s: string }) => <Badge color={OST[s]?.[1] || 'gray'}>{OST[s]?.[0] || s}</Badge>;

/** Bản 88: nhớ kết quả vừa xem (trong bộ nhớ trang) → đổi tab / đổi tháng qua lại hiện ngay, dưới 60 giây không gọi lại máy chủ */
const nhoSo = new Map<string, { at: number; data: any }>();
function useNho(khoa: string, tai: () => Promise<any>, bo = false) {
  const co = nhoSo.get(khoa); const q = useLoad(async () => { if (bo) return null; const c = nhoSo.get(khoa); if (c && Date.now() - c.at < 60000) return { khoa, d: c.data }; const d = await tai(); nhoSo.set(khoa, { at: Date.now(), data: d }); if (nhoSo.size > 60) nhoSo.delete(nhoSo.keys().next().value!); return { khoa, d }; }, [khoa, bo]);
  const dung = q.data?.khoa === khoa; return { data: dung ? q.data!.d : co?.data ?? q.data?.d ?? null, loading: q.loading && !co, error: q.error };
}
/** Tải 1 trang của sổ */
function useSo(p: any, pg: { from: number; size: number }, rev: number) {
  const uid = useApp().me.id; const g = { ...p, offset: pg.from, limit: pg.size }; return useNho(['so', uid, rev, JSON.stringify(g)].join('|'), () => db.rpc<any>('so_hd', { p: g }));
}
/** Phiếu tính đến cuối kỳ: ky = đã ký · dang = chưa ký · sau = lập sau kỳ */
const ttPh = (x: any): string => x.tt || (x.st === 'da_ky' ? 'ky' : 'dang');

export default function SoHd() {
  const a = useApp(); const { query } = useRoute(); const { busy, run } = useAction();
  const acc = a.isAdmin || a.has('ke_toan', 'bgd'); const duocXem = a.isLead || acc || laNguoiDuyetGia(a);
  const [tab, setTabS] = useState<Tab>(() => (query.tab as Tab) || (sessionStorage.getItem('nt_so_tab') as Tab) || 'hang');
  const [tt, setTt] = useState<Record<string, string>>({}); const [sale, setSale] = useState(''); const [open, setOpen] = useState<string | null>(null); const [suaGia, setSuaGia] = useState<DongGia | null>(null); const [rev, setRevS] = useState(0); const setRev = (_?: any) => { nhoSo.clear(); setRevS(x => x + 1); };
  const [ky, setKy] = useState<Ky>(() => ({ kieu: 'thang', thang: homNay().slice(0, 7), tu: homNay().slice(0, 8) + '01', den: homNay() }));
  const setTab = (t: Tab) => { setTabS(t); sessionStorage.setItem('nt_so_tab', t); };
  useEffect(() => { if (query.tab) setTabS(query.tab as Tab); }, [query.tab]);
  const lc = useLoc();
  const { data: saleOpts } = useLoad(() => duocXem ? db.rpc<any[]>('out_sale_opts').catch(() => []) : Promise.resolve([]), []);
  const { data: cb } = useNho(['cb', a.me.id, rev, sale].join('|'), () => db.rpc<any>('so_hd_canh_bao', { p_sale: sale || null }), !duocXem || tab !== 'hang');
  const { data: dem } = useLoad(() => duocXem ? db.from<any[]>('out_invoices').select('id').eq('status', 'cho_duyet_gia').limit(1000).then(r => r.length).catch(() => 0) as Promise<number> : Promise.resolve(0), [rev]);
  if (!duocXem) return <Layout title="Sổ hóa đơn"><Card>Dành cho Ban giám đốc, Kế toán, Trưởng phòng / Trưởng nhóm.</Card></Layout>;
  const choDuyet = Number(dem || 0);
  const so = ['hang', 'vao', 'ra', 'xe'].includes(tab); const { tu, den } = kyOf(ky); const saiKy = !!tu && !!den && tu > den;
  const p = { xem: tab, tu, den, sale, tt: tt[tab] || '', loc: lc.gui };
  /** Bấm ô cảnh báo → mở đúng danh sách, tính từ đầu đến nay cho khớp số */
  const xemCb = (t: Tab, k: string) => { setKy(x => ({ ...x, kieu: 'all' })); lc.xoa(); setTt(x => ({ ...x, [t]: k })); setTab(t); };
  const excel = () => run(async () => {
    const r = await db.rpc<any>('so_hd', { p: { ...p, offset: 0, limit: 20000 } }); const ten = ky.kieu === 'all' ? 'tu_dau_den_' + homNay() : `${tu || 'dau'}_den_${den || homNay()}`;
    if (!r.rows.length) throw new Error('Không có dòng nào để xuất');
    await ({ hang: xuatHang, vao: xuatVao, ra: xuatRa, xe: xuatXe } as any)[tab](r, ten, a.personName);
  }, 'Đã xuất Excel');
  /** Tồn kho ERP theo đúng mẫu báo cáo Tổng hợp tồn kho của MISA */
  const excelMau = () => run(async () => {
    const r = await db.rpc<any>('so_hd', { p: { ...p, offset: 0, limit: 20000 } }); if (!r.rows.length) throw new Error('Không có dòng nào để xuất');
    await xuatMauMisa(r.rows, tu || den ? `Từ ngày ${tu ? fmtDate(tu) : '...'} đến ngày ${fmtDate(den || homNay())}` : `Từ đầu đến ngày ${fmtDate(homNay())}`, `Tong_hop_ton_kho_ERP_${tu || 'tu_dau'}_den_${den || homNay()}`);
  }, 'Đã xuất Excel mẫu MISA');
  const cbx = (t: Tab, k: string, nhan: string, n: any, sub: string, tone: string) => <button key={k} onClick={() => xemCb(t, k)} className="rounded-2xl border border-ink-200 bg-white px-4 py-3 text-left shadow-soft transition hover:border-brand-200">
    <Badge color={Number(n) ? tone : 'green'}>{nhan}</Badge><div className="mt-1 font-bold tabular-nums text-ink-900">{n ?? '…'} <span className="font-medium">{sub}</span></div></button>;
  return <SuaGia.Provider value={a.isAdmin || a.has('ke_toan') ? setSuaGia : null}><Layout title="Sổ hóa đơn: Nhập – Xuất – Tồn">
    <Tabs value={tab} onChange={v => setTab(v as Tab)} tabs={[['hang', '📊 Nhập – Xuất – Tồn'], ['vao', '📥 HĐ nhập vào'], ['ra', '📤 HĐ xuất ra'], ['xe', '🚚 Theo xe hàng'], ...(acc ? [['misa', '⚖️ Đối chiếu MISA'] as [string, string]] : []), ['sale', '👤 Tồn theo sale'],
      ['duyet', <>✅ Duyệt giá {choDuyet > 0 && <Badge color="red">{choDuyet}</Badge>}</>]]} />
    {so && <div className="mt-3 flex flex-wrap items-center gap-2">
      <MonthPicker value={ky.thang} on={ky.kieu === 'thang'} onChange={m => setKy(x => ({ ...x, kieu: 'thang', thang: m }))} />
      {([['all', 'Từ đầu đến nay'], ['khoang', 'Chọn ngày']] as const).map(([k, l]) => <button key={k} onClick={() => setKy(x => ({ ...x, kieu: x.kieu === k ? 'thang' : k }))}
        className={cx('h-9 whitespace-nowrap rounded-full border px-3 text-xs font-semibold', ky.kieu === k ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-brand-400')}>{l}</button>)}
      {ky.kieu === 'khoang' && <><Input type="date" className="w-40" value={ky.tu} onChange={e => setKy(x => ({ ...x, tu: e.target.value }))} /><span className="text-ink-400">→</span><Input type="date" className="w-40" value={ky.den} onChange={e => setKy(x => ({ ...x, den: e.target.value }))} /></>}
      {saiKy && <span className="text-xs font-semibold text-red-600">Ngày bắt đầu sau ngày kết thúc</span>}</div>}
    <div className="mt-3">
      {tab === 'hang' && <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cbx('hang', 'qua30', 'Tồn quá 30 ngày', cb?.qua30, `dòng · ${gon(cb?.t_qua30)}`, 'red')}{cbx('ra', 'thieu_so', 'HĐ đã ký thiếu số HĐ', cb?.thieu_so, 'HĐ', 'amber')}
        {cbx('hang', 'thieu_ngay', 'Hàng nhập thiếu ngày HĐ', cb?.thieu_ngay, `dòng · ${gon(cb?.t_thieu_ngay)}`, 'amber')}{cbx('hang', 'duoi_gia', 'Bán dưới giá nhập', cb?.duoi_gia, 'dòng', 'red')}
        {Number(cb?.am) > 0 && cbx('hang', 'am', 'Xuất vượt số nhập', cb?.am, 'dòng', 'red')}</div>}
      {so && <LocHd lc={lc} an={['tu', 'den', 'tien_tu', 'tien_den']} ph="🔎 Tìm mọi thông tin: tên hàng, mã hàng, khách, MST, mã đơn, số HĐ, xe…" note="Gõ không dấu cũng được, nhiều từ thì phải có đủ. Số tổng tính trên các dòng khớp bộ lọc." extra={<>
        {(saleOpts || []).length > 1 && <Select className="w-40" placeholder="Tất cả sale" options={[...(saleOpts || []).map((x: any) => [x.id, x.full_name] as [string, string]), ...(acc ? [['—', 'Chưa có sale'] as [string, string]] : [])]} value={sale} onChange={setSale} />}
        <Select className="w-52" placeholder={TT_ALL[tab]} options={TT[tab]} value={tt[tab] || ''} onChange={v => setTt(x => ({ ...x, [tab]: v }))} />
        <Button variant="primary" loading={busy} disabled={saiKy} onClick={excel}>⬇ Excel</Button>
        {tab === 'hang' && <Button loading={busy} disabled={saiKy} title="Đúng bố cục báo cáo Tổng hợp tồn kho của MISA (12 cột)" onClick={excelMau}>⬇ Mẫu tồn kho MISA</Button>}</>} />}
      {tab === 'hang' && !saiKy && <Hang key="hang" p={p} rev={rev} onOpen={setOpen} tong />}
      {tab === 'vao' && !saiKy && <Vao p={p} rev={rev} onOpen={setOpen} />}
      {tab === 'ra' && !saiKy && <Ra p={p} rev={rev} onOpen={setOpen} />}
      {tab === 'xe' && !saiKy && <Xe p={p} rev={rev} onOpen={setOpen} />}
      {tab === 'misa' && (acc ? <DoiChieuMisa rev={rev} onOpen={setOpen} /> : <Card>Dành cho Ban giám đốc, Kế toán (cần xem đủ hàng của mọi sale mới so được với MISA).</Card>)}
      {tab === 'sale' && <TonReport />}
      {tab === 'duyet' && <DuyetGia rev={rev} onOpen={setOpen} onChanged={() => setRev(x => x + 1)} />}
    </div>
    {open && <InvoiceDetail id={open} acc={a.isAdmin || a.has('ke_toan')} onClose={() => setOpen(null)} onChanged={() => setRev(x => x + 1)} />}
    {suaGia && <SuaGiaNhap d={suaGia} onClose={() => setSuaGia(null)} onDone={() => { setSuaGia(null); setRev(); }} />}
  </Layout></SuaGia.Provider>;
}

type SoP = { p: { xem?: string; loc?: Loc | null; [k: string]: any }; rev: number; onOpen: (id: string) => void };
/** Khung chung: lỗi / đang tải / trống / phân trang */
function Khung({ q, pg, children, empty }: { q: { data: any; loading: boolean; error: string | null }; pg: any; children: React.ReactNode; empty: string }) {
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading />;
  return <div className={cx(q.loading && 'opacity-60 transition')}>{q.data.rows.length ? children : <Empty>{empty}</Empty>}<Pager p={pg} total={Number(q.data.total)} /></div>;
}
const useMo = () => { const [mo, setMo] = useState<Record<string, boolean>>({}); return [mo, (k: string) => setMo(x => ({ ...x, [k]: !x[k] }))] as const; };
const Tong = ({ o }: { o: [string, React.ReactNode, React.ReactNode?][] }) => <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-ink-100 px-4 py-2.5 text-sm text-ink-600">{o.map(([l, v, s]) => <span key={l}>{l} <b className="tabular-nums text-ink-900">{v}</b>{s && <span className="text-xs text-ink-400"> {s}</span>}</span>)}</div>;

/** Mặt hàng: nhập – xuất – tồn. tong = hiện 4 ô tổng (màn chính); không thì là bảng con của 1 HĐ / 1 xe */
function Hang({ p, rev, onOpen, tong }: SoP & { tong?: boolean }) {
  const cu = !!p.den && p.den < homNay(); const denN = fmtDate(p.den || homNay()); // cu = đang xem kỳ đã qua: số là tại ngày cuối kỳ, không phải hôm nay
  const pg = usePager(tong ? 'so_hang' : 'so_hang_con', [JSON.stringify(p)]); const q = useSo({ ...p, xem: 'hang' }, pg, rev); const [mo, bam] = useMo(); const t = q.data?.tong; const suaGia = useContext(SuaGia);
  const o = (nhan: string, v: any, sub: React.ReactNode, cls = '') => <div className={cx('min-w-0 rounded-2xl border bg-white px-4 py-3 shadow-soft', cls || 'border-ink-200')}><div className="text-xs text-ink-500">{nhan}</div>
    <div className="text-2xl font-bold tabular-nums">{t ? gon(v) : '…'}</div><div className="text-xs tabular-nums text-ink-500">{t ? money(Number(v)) + ' đ' : ''}</div><div className="mt-1 text-xs text-ink-500">{t && sub}</div></div>;
  const dau = <span className="hidden self-center text-center text-2xl font-bold text-ink-300 lg:block">x</span>;
  return <>
    {tong && <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]">
      {o('Tồn đầu kỳ', t?.dau, p.tu ? `hàng nhập trước ${fmtDate(p.tu)}, chưa ký HĐ xuất` : 'tính từ đầu nên bằng 0')}{React.cloneElement(dau, {}, '+')}
      {o('Nhập trong kỳ', t?.nhap, <>{num(t?.n_nhap, 0)} dòng hàng · thuế vào {gon(t?.thue_vao)}</>, 'border-emerald-300 text-emerald-800')}{React.cloneElement(dau, {}, '−')}
      {o('Xuất trong kỳ (giá nhập)', t?.xuat, <>{num(t?.n_hd_ra, 0)} HĐ đã ký · doanh số <b>{gon(t?.ban)}</b> · thuế ra {gon(t?.thue_ra)}</>, 'border-brand-500 text-brand-700')}{React.cloneElement(dau, {}, '=')}
      {o(cu ? `Tồn cuối kỳ — tại ngày ${denN}` : 'Tồn cuối kỳ — đến hôm nay', t?.cuoi, <>{gon(t?.dang)} đã lên phiếu, chưa ký · <b className="text-ink-900">{gon(t?.con)} chưa xuất</b> ({num(t?.n_con, 0)} dòng)</>, 'border-ink-900')}</div>}
    {tong && cu && t?.sau !== undefined && <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">📅 Đang xem số <b>tại ngày {denN}</b>. Trong {gon(t.cuoi)} tồn lúc đó, <b>{gon(t.sau)}</b> ({num(t.n_sau, 0)} dòng) đã ký HĐ sau ngày này; đến hôm nay các hàng này chỉ còn <b>{gon(t.nay)}</b> chưa lên phiếu ({num(t.n_nay, 0)} dòng).</div>}
    <Hop><Khung q={q} pg={pg} empty="Không có mặt hàng nào trong kỳ / khớp bộ lọc"><Bang min={1040}><Dau>
      <tr><H /><H /><th colSpan={3} className="border-l-2 border-ink-200 px-3 pt-2 text-center font-semibold">📥 NHẬP VÀO</th><th colSpan={3} className="border-l-2 border-ink-200 px-3 pt-2 text-center font-semibold">📤 XUẤT RA (đến {denN.slice(0, 5)})</th><th colSpan={2} className="border-l-2 border-ink-200 px-3 pt-2 text-center font-semibold">📦 CÒN LẠI {cu ? `(${denN.slice(0, 5)})` : ''}</th></tr>
      <tr className="border-t border-ink-100"><H>Mặt hàng · mã hàng</H><H>Đơn · khách · sale</H><H l>HĐ nhập · xe</H><H r>SL</H><H r>Đơn giá</H><H l>HĐ xuất</H><H r>SL</H><H r>Đơn giá</H><H l r>SL chưa xuất</H><H r>Tiền (giá nhập)</H></tr></Dau>
      <tbody className="divide-y divide-ink-100">{(q.data?.rows || []).map((r: any) => { const moi: any[] = r.phieu || []; const ph = moi.filter(x => ttPh(x) !== 'sau'); const sau = moi.filter(x => ttPh(x) === 'sau'); const dky = ph.filter(x => ttPh(x) === 'ky'); const kyN = dky.length; const daXuat = ph.reduce((x, y) => x + Number(y.sl), 0); const gia = Array.from(new Set(ph.map(x => Number(x.dg))));
        const tuoi = r.tuoi ?? null; const con = Number(r.con);
        return <React.Fragment key={r.id}><tr className="cursor-pointer hover:bg-ink-50" onClick={() => bam(r.id)}>
          <Td className="min-w-[220px]"><div className="flex gap-1.5"><span className="text-ink-400">{mo[r.id] ? '▾' : '▸'}</span><div><div className="line-clamp-2 font-semibold text-ink-900" title={r.ten}>{r.ten}</div><div className="font-mono text-[11px] text-ink-500">{r.ma_hang}{r.part > 1 ? ` (phần ${r.part})` : ''}</div></div></div></Td>
          <Td className="max-w-[200px] text-xs"><b>{r.md || <span className="text-amber-700">Chưa có mã đơn</span>}</b><div className="line-clamp-2 text-ink-500">{[r.khach || r.username, r.sale || 'chưa có sale'].filter(Boolean).join(' · ')}</div></Td>
          <Td className="whitespace-nowrap border-l-2 border-ink-100">HĐ {r.hd || '?'}<div className="text-xs text-ink-500">{r.ngay_vao ? fmtDate(r.ngay_vao) : <span className="text-amber-700">thiếu ngày</span>}{r.xe ? ' · 🚚 ' + r.xe : ''}</div></Td>
          <Td className="whitespace-nowrap text-right tabular-nums">{sl(r.sl_nhap)} <span className="text-[11px] text-ink-400">{r.dvt}</span></Td><Td className="whitespace-nowrap text-right tabular-nums">{money(Number(r.dg_nhap))}{suaGia && !moi.length && <button title="Sửa giá nhập" aria-label="Sửa giá nhập" className="ml-1 rounded px-1 text-brand-700 hover:bg-brand-50" onClick={ev => { ev.stopPropagation(); suaGia({ id: r.id, ma: r.ma_hang, ten: r.ten, gia: Number(r.dg_nhap) }); }}>✎</button>}</Td>
          <Td className="border-l-2 border-ink-100"><div className="flex flex-wrap gap-1">{!moi.length && <Badge>Chưa xuất</Badge>}{kyN > 0 && <Badge color="green">{kyN === 1 && dky[0].so ? 'HĐ ' + dky[0].so : kyN + ' HĐ đã ký'}</Badge>}{sau.length > 0 && <div><Badge color="sky">Xuất sau kỳ</Badge><div className="mt-0.5 whitespace-nowrap text-[11px] text-sky-700">{sau.length === 1 ? `${sau[0].so ? 'HĐ ' + sau[0].so : sau[0].code}${sau[0].ngay ? ' · ' + fmtDate(sau[0].ngay).slice(0, 5) : ''}` : `${sau.length} phiếu`}</div></div>}{ph.length > kyN && <Badge color="amber">{ph.length - kyN} chưa ký</Badge>}{r.duoi_gia && <Badge color="red">Dưới giá nhập</Badge>}</div></Td>
          <Td className="text-right tabular-nums">{sl(daXuat)}</Td><Td className="text-right tabular-nums">{gia.length === 1 ? money(gia[0]) : gia.length ? <span className="text-xs">{gia.length} giá</span> : '—'}</Td>
          <Td className="whitespace-nowrap border-l-2 border-ink-100 text-right tabular-nums"><b className={cx(con < -0.0001 && 'text-red-600')}>{sl(con)}</b>{con > 0.0001 && tuoi > 30 && <div><Badge color="red">{tuoi} ngày</Badge></div>}{cu && r.nay !== undefined && Math.abs(Number(r.nay) - con) > 0.0001 && <div className="text-[11px] font-medium text-sky-700">nay còn {sl(r.nay)}</div>}</Td><Td className="text-right tabular-nums">{money(Number(r.t_con))}</Td></tr>
          {mo[r.id] && <tr className="bg-ink-50/60"><td colSpan={10} className="px-4 py-3"><DuongDi id={r.id} rev={rev} onOpen={onOpen} /></td></tr>}</React.Fragment>; })}</tbody></Bang></Khung></Hop></>;
}

/** Đường đi của 1 mặt hàng */
function DuongDi({ id, rev, onOpen }: { id: string; rev: number; onOpen: (id: string) => void }) {
  const { data, error } = useLoad(() => db.rpc<any[]>('so_hd_di', { p_item: id }), [id, rev]);
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  return <div className="rounded-xl border border-ink-200 bg-white"><div className="px-3 pt-2 text-xs font-bold uppercase text-ink-400">Đường đi của mặt hàng (đến hôm nay)</div><Bang min={640}><Dau><tr><H>Ngày</H><H>Việc</H><H>Chứng từ</H><H r>SL</H><H r>Đơn giá</H><H r>Tồn sau đó</H></tr></Dau>
    <tbody className="divide-y divide-ink-100">{data.map((e, i) => <tr key={i}><Td className="whitespace-nowrap">{e.ngay ? fmtDate(e.ngay) : '—'}</Td><Td>{e.viec === 'nhap' ? <Badge color="green">Nhập</Badge> : e.viec === 'da_ky' ? <Badge color="purple">Xuất</Badge> : <HdSt s={e.viec} />}</Td>
      <Td><span className="flex flex-wrap items-center gap-1.5">{e.inv ? <button className="font-semibold text-brand-700 hover:underline" onClick={() => onOpen(e.inv)}>{e.ct}</button> : <b>{e.ct}</b>}{e.ma_tra_cuu && <TraCuu ma={e.ma_tra_cuu} />}</span><div className="text-xs text-ink-500">{e.ai}</div></Td>
      <Td className={cx('text-right tabular-nums', Number(e.sl) > 0 ? 'text-emerald-700' : '')}>{Number(e.sl) > 0 ? '+' : ''}{sl(e.sl)}</Td><Td className="text-right tabular-nums">{money(Number(e.dg))}</Td><Td className="text-right font-semibold tabular-nums">{sl(e.ton)}</Td></tr>)}</tbody></Bang></div>;
}

const pct = (het: any, n: any) => (Number(n) ? Math.floor(100 * Number(het) / Number(n)) + '%' : '—');
function Vao({ p, rev, onOpen }: SoP) {
  const pg = usePager('so_vao', [JSON.stringify(p)]); const q = useSo(p, pg, rev); const [mo, bam] = useMo(); const t = q.data?.tong;
  return <Hop>{t && <Tong o={[['Số HĐ', num(q.data.total, 0)], ['Tiền nhập', money(Number(t.tien))], ['Thuế vào', money(Number(t.thue))], ['Chưa xuất', money(Number(t.t_con)), `(${num(t.con, 0)} dòng, tính đến hôm nay)`]]} />}
    <Khung q={q} pg={pg} empty="Không có HĐ nhập nào trong kỳ / khớp bộ lọc"><Bang min={980}><Dau><tr><H>HĐ nhập</H><H>Nhà cung cấp</H><H>Xe hàng</H><H r>Số dòng</H><H r>Tiền hàng</H><H r>Thuế</H><H l r>Dòng xuất hết</H><H r>Dòng còn tồn</H><H r>% đã xuất</H><H r>Tiền chưa xuất</H></tr></Dau>
      <tbody className="divide-y divide-ink-100">{(q.data?.rows || []).map((r: any) => <React.Fragment key={r.hd_key}><tr className="cursor-pointer hover:bg-ink-50" onClick={() => bam(r.hd_key)}>
        <Td className="whitespace-nowrap"><span className="text-ink-400">{mo[r.hd_key] ? '▾' : '▸'}</span> <b>HĐ {r.hd || '?'}</b><div className="pl-4 text-xs text-ink-500">{[r.ky_hieu, r.ngay ? fmtDate(r.ngay) : 'thiếu ngày'].filter(Boolean).join(' · ')}</div></Td>
        <Td className="max-w-[240px] text-xs">{r.ncc}</Td><Td className="text-xs">{r.xe ? '🚚 ' + r.xe : <span className="text-ink-400">chưa gắn xe</span>}</Td><Td className="text-right tabular-nums">{r.n}</Td><Td className="text-right tabular-nums">{money(Number(r.tien))}</Td><Td className="text-right tabular-nums">{money(Number(r.thue))}</Td>
        <Td className="border-l-2 border-ink-100 text-right tabular-nums">{r.het}</Td><Td className={cx('text-right tabular-nums', r.con > 0 && 'font-bold text-amber-700')}>{r.con}</Td><Td className="text-right tabular-nums">{pct(r.het, r.n)}</Td><Td className="text-right tabular-nums">{money(Number(r.t_con))}</Td></tr>
        {mo[r.hd_key] && <tr className="bg-ink-50/60"><td colSpan={10} className="p-3"><Hang p={{ hd_key: r.hd_key, sale: p.sale, loc: p.loc }} rev={rev} onOpen={onOpen} /></td></tr>}</React.Fragment>)}</tbody></Bang></Khung></Hop>;
}

function Ra({ p, rev, onOpen }: SoP) {
  const a = useApp(); const pg = usePager('so_ra', [JSON.stringify(p)]); const q = useSo(p, pg, rev); const [mo, bam] = useMo(); const t = q.data?.tong;
  return <Hop>{t && <Tong o={[['Số HĐ', num(q.data.total, 0)], ['Doanh số (chưa thuế)', money(Number(t.tien))], ['Thuế ra', money(Number(t.thue))], ['Tổng cộng', money(Number(t.tien) + Number(t.thue))], ['Giá nhập', money(Number(t.von))]]} />}
    <Khung q={q} pg={pg} empty="Không có HĐ xuất nào trong kỳ / khớp bộ lọc"><Bang min={1040}><Dau><tr><H>HĐ xuất</H><H>Khách</H><H>Đơn · sale</H><H>Lấy từ HĐ nhập · xe</H><H r>Dòng</H><H r>Tiền hàng</H><H r>Thuế</H><H r>Tổng cộng</H><H r>Giá nhập</H></tr></Dau>
      <tbody className="divide-y divide-ink-100">{(q.data?.rows || []).map((r: any) => <React.Fragment key={r.id}><tr className="cursor-pointer hover:bg-ink-50" onClick={() => bam(r.id)}>
        <Td className="whitespace-nowrap"><span className="text-ink-400">{mo[r.id] ? '▾' : '▸'}</span> <b>{r.so_hd ? 'HĐ ' + r.so_hd : r.status === 'da_ky' ? <span className="text-amber-700">Thiếu số HĐ</span> : r.code}</b><div className="pl-4 text-xs text-ink-500">{r.code} · {fmtDate(r.ngay)}</div>{r.status !== 'da_ky' && <div className="pl-4"><HdSt s={r.status} /></div>}</Td>
        <Td className="max-w-[260px]"><div className="line-clamp-2 font-medium">{r.buyer_name}</div><div className="text-xs text-ink-500">{r.tax_code}</div></Td><Td className="text-xs"><b>{r.mds}</b><div className="text-ink-500">{a.personName(r.sale_id) || 'chưa có sale'}</div></Td>
        <Td className="max-w-[200px] text-xs">{r.hds ? 'HĐ ' + r.hds : '—'}<div className="text-ink-500">{r.xe ? '🚚 ' + r.xe : ''}</div></Td><Td className="text-right tabular-nums">{r.n}</Td><Td className="text-right tabular-nums">{money(Number(r.tien))}</Td><Td className="text-right tabular-nums">{money(Number(r.thue))}</Td><Td className="text-right font-semibold tabular-nums">{money(Number(r.tien) + Number(r.thue))}</Td><Td className="text-right tabular-nums text-ink-500">{money(Number(r.von))}</Td></tr>
        {mo[r.id] && <tr className="bg-ink-50/60"><td colSpan={9} className="p-3"><div className="rounded-xl border border-ink-200 bg-white"><div className="flex flex-wrap items-center gap-2 px-3 py-2"><Button size="sm" onClick={() => onOpen(r.id)}>Mở phiếu {r.code}</Button>{r.ma_tra_cuu && <TraCuu ma={r.ma_tra_cuu} />}</div>
          <Bang min={860}><Dau><tr><H>Mặt hàng</H><H>Lấy từ HĐ nhập · xe</H><H r>SL</H><H r>Đơn giá xuất</H><H r>Đơn giá nhập</H><H r>Tiền hàng</H><H r>Thuế</H></tr></Dau><tbody className="divide-y divide-ink-100">{r.dong.map((d: any, i: number) => <tr key={i}><Td className="min-w-[240px]"><div className="line-clamp-2 font-medium">{d.ten}</div><div className="font-mono text-[11px] text-ink-500">{d.ma}</div></Td>
            <Td className="whitespace-nowrap text-xs">HĐ {d.hd || '?'}{d.ngay_vao ? ' · ' + fmtDate(d.ngay_vao) : ''}<div className="text-ink-500">{d.xe ? '🚚 ' + d.xe : ''}</div></Td><Td className="whitespace-nowrap text-right tabular-nums">{sl(d.sl)} <span className="text-[11px] text-ink-400">{d.dvt}</span></Td><Td className={cx('text-right tabular-nums', Number(d.dg) < Number(d.dg_nhap) && 'font-bold text-red-600')}>{money(Number(d.dg))}</Td><Td className="text-right tabular-nums text-ink-500">{money(Number(d.dg_nhap))}</Td><Td className="text-right tabular-nums">{money(Number(d.tien))}</Td><Td className="text-right tabular-nums">{money(Number(d.thue))}</Td></tr>)}</tbody></Bang></div></td></tr>}</React.Fragment>)}</tbody></Bang></Khung></Hop>;
}

const LUONG_THIEU: Record<string, [string, string]> = { C: ['APT xuất thẳng', 'slate'], B: ['Chờ hợp quy', 'amber'] };
function Xe({ p, rev, onOpen }: SoP) {
  const a = useApp(); const pg = usePager('so_xe', [JSON.stringify(p)]); const q = useSo(p, pg, rev); const [mo, bam] = useMo(); const t = q.data?.tong;
  return <Hop>{t && <Tong o={[['Số xe', num(q.data.total, 0)], ['Dòng nháp APT', num(t.n, 0)], ['Đã có HĐ nhập', num(t.co_hd, 0)], ['Thiếu HĐ nhập', num(t.thieu, 0)], ['Tiền nhập', money(Number(t.tien))], ['Chưa xuất', money(Number(t.t_con)), `(${num(t.con, 0)} dòng, tính đến hôm nay)`]]} />}
    <Khung q={q} pg={pg} empty="Không có xe nào trong kỳ / khớp bộ lọc"><Bang min={1000}><Dau><tr><H>Xe hàng</H><H r>Dòng nháp APT</H><H l>HĐ nhập</H><H r>Dòng có HĐ</H><H r>Tiền nhập</H><H l r>Dòng xuất hết</H><H r>Dòng còn tồn</H><H r>% đã xuất</H><H>Tình trạng</H></tr></Dau>
      <tbody className="divide-y divide-ink-100">{(q.data?.rows || []).map((r: any) => <React.Fragment key={r.truck_id}><tr className="cursor-pointer hover:bg-ink-50" onClick={() => bam(r.truck_id)}>
        <Td className="whitespace-nowrap"><span className="text-ink-400">{mo[r.truck_id] ? '▾' : '▸'}</span> <b>🚚 {r.xe}</b><div className="pl-4 text-xs text-ink-500">{r.ngay ? fmtDate(r.ngay) : 'chưa có ngày xe'}</div></Td><Td className="text-right tabular-nums">{r.n}</Td>
        <Td className="max-w-[180px] border-l-2 border-ink-100 text-xs">{r.hds || '—'}</Td><Td className="text-right tabular-nums">{r.co_hd}</Td><Td className="text-right tabular-nums">{money(Number(r.tien))}</Td>
        <Td className="border-l-2 border-ink-100 text-right tabular-nums">{r.het}</Td><Td className={cx('text-right tabular-nums', r.con > 0 && 'font-bold text-amber-700')}>{r.con}</Td><Td className="text-right tabular-nums">{pct(r.het, r.co_hd)}</Td>
        <Td><div className="flex flex-wrap gap-1">{r.thieu > 0 ? <Badge color="red">Thiếu HĐ {r.thieu} dòng</Badge> : r.con === 0 && r.hop_quy === 0 ? <Badge color="green">Xong</Badge> : <Badge color="green">Đủ HĐ nhập</Badge>}{r.hop_quy > 0 && <Badge color="amber">{r.hop_quy} chờ hợp quy</Badge>}{r.thang > 0 && <Badge color="slate">{r.thang} APT xuất thẳng</Badge>}</div></Td></tr>
        {mo[r.truck_id] && <tr className="bg-ink-50/60"><td colSpan={9} className="space-y-3 p-3"><Hang p={{ xe_id: r.truck_id, sale: p.sale, loc: p.loc }} rev={rev} onOpen={onOpen} />
          {r.chua_hd.length > 0 && <div className="rounded-xl border border-ink-200 bg-white"><div className="px-3 pt-2 text-xs font-bold uppercase text-ink-400">Dòng chưa có HĐ nhập ({r.chua_hd.length})</div><Bang min={640}><Dau><tr><H>STT APT</H><H>Mặt hàng (tên nháp)</H><H>Sale</H><H r>SL</H><H r>Giá nháp</H><H>Lý do</H></tr></Dau>
            <tbody className="divide-y divide-ink-100">{r.chua_hd.map((d: any) => <tr key={d.stt}><Td>{d.stt}</Td><Td><div className="line-clamp-2">{d.ten}</div><div className="font-mono text-[11px] text-ink-500">{d.ma}</div></Td><Td className="text-xs">{a.personName(d.sale_id) || '—'}</Td><Td className="text-right tabular-nums">{sl(d.sl)} <span className="text-[11px] text-ink-400">{d.dvt}</span></Td><Td className="text-right tabular-nums">{d.gia ? money(Number(d.gia)) : ''}</Td><Td><Badge color={LUONG_THIEU[d.luong]?.[1] || 'red'}>{LUONG_THIEU[d.luong]?.[0] || 'Thiếu HĐ nhập'}</Badge></Td></tr>)}</tbody></Bang></div>}</td></tr>}</React.Fragment>)}</tbody></Bang></Khung></Hop>;
}
