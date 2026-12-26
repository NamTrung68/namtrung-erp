// Bản 80 — Kho tờ khai hải quan (#/hd/to-khai, Kế toán / BGĐ / Admin) + nút "📑 Tờ khai" trên hóa đơn đã ký (Sale)
//  · Up nguyên thư mục / nhiều file / .zip của từng xe → đọc ngay trên trình duyệt → tự nhận xe → lưu file gốc lên Drive → máy chủ ghép dòng
//  · Sale bấm nút: máy chủ chỉ trả trang chung + trang hàng của phiếu đó, trình duyệt dựng PDF (Bản 82: chỉ trang hàng, hoặc gộp 2 trang đầu)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layout } from '../../components/Layout';
import { ask, Badge, Button, Card, cx, Empty, Input, Loading, Modal, Select, Table, Td, toast, useAction, useLoad } from '../../components/ui';
import { db } from '../../lib/sb';
import { useApp } from '../../state';
import { driveReady, driveUploadMany, tkFile } from '../../lib/drive';
import { downloadBlob, fmtDate, fmtDateTime, num } from '../../lib/format';
import { makeZip } from '../../lib/zip';
import { tkPdf } from '../../lib/tkpdf';
import { docTk, moFile, ngayXe, nhomXe, TEN_CAM, tenTkPdf, type UpNhom } from '../../lib/tkup';
import { PdfViewer } from '../out/HdFiles';

// ---------------- Sale: nút trên phiếu đã ký ----------------
export interface TkSt { n: number; co: number; cho_xe: number; khong_xe: number; tk: string[] | null }
export function useTkSt(data?: any[] | null): Record<string, TkSt> | undefined {
  const ids = useMemo(() => (data || []).map(v => v.id), [data]);
  const { data: m } = useLoad(async () => { const o: Record<string, TkSt> = {}; for (let i = 0; i < ids.length; i += 200) Object.assign(o, await db.rpc('tk_phieu_tt', { p_ids: ids.slice(i, i + 200) }).catch(() => ({}))); return o; }, [ids.join()]);
  return m || undefined;
}
const thieu = (s: TkSt) => [s.n - s.co - s.cho_xe - s.khong_xe > 0 && `${s.n - s.co - s.cho_xe - s.khong_xe} dòng chờ kế toán ghép`, s.cho_xe > 0 && `${s.cho_xe} dòng thuộc xe chưa có tờ khai`, s.khong_xe > 0 && `${s.khong_xe} dòng chưa gắn xe đối soát`].filter(Boolean).join(' · ');
/** Bản 82: 2 nút — "Tờ khai" (chỉ trang có hàng của HĐ, to gấp 3) và "Gộp" (thêm 2 trang đầu của mỗi tờ khai). Sale chọn theo yêu cầu của khách */
type Loai = 'hang' | 'gop';
export function TkBtn({ v, st }: { v: { id: string; code?: string; so_hd?: string | null; buyer_name?: string | null }; st?: TkSt }) {
  const [open, setOpen] = useState<Loai | null>(null);
  const { data: own } = useLoad(() => (st ? Promise.resolve(null) : db.rpc<Record<string, TkSt>>('tk_phieu_tt', { p_ids: [v.id] }).then(m => m?.[v.id] || null).catch(() => null)), [v.id, !!st]);
  const s = st || own; if (!s) return null;
  const du = s.co === s.n;
  if (!s.co) return <span title={thieu(s)} className="inline-flex h-8 items-center justify-center rounded-xl border border-ink-200 bg-ink-50 px-3 text-xs font-semibold text-ink-400">📑 {s.cho_xe ? 'Chưa có tờ khai' : s.khong_xe === s.n ? 'Chưa gắn xe' : 'Tờ khai chờ ghép'}</span>;
  const so = `\nTờ khai số ${(s.tk || []).join(', ')}${du ? '' : '\n' + thieu(s)}`; const mau = du ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-amber-50 text-amber-800';
  return <div className="grid w-full grid-cols-[3fr_1fr] gap-1.5 sm:w-[214px]" onClick={e => e.stopPropagation()}>
    <button type="button" onClick={() => setOpen('hang')} title={'Chỉ các trang có mặt hàng của hóa đơn này' + so} className={cx('inline-flex h-11 min-w-0 items-center justify-center whitespace-nowrap sm:h-9 rounded-xl border px-1 text-[13px] font-bold hover:shadow-md', mau)}>📑 Tờ khai{du ? '' : ` (${s.co}/${s.n} dòng)`}</button>
    <button type="button" onClick={() => setOpen('gop')} title={'Gộp: 2 trang đầu của tờ khai + các trang có mặt hàng của hóa đơn này' + so} className={cx('inline-flex h-11 min-w-0 items-center justify-center rounded-xl border bg-white sm:h-9 px-0 text-[11px] font-semibold hover:shadow-md', du ? 'border-emerald-300 text-emerald-800' : 'border-amber-300 text-amber-800')}>Gộp</button>
    {open && <TkView v={v} s={s} loai={open} onClose={() => setOpen(null)} />}</div>;
}
// Nội dung tờ khai của phiếu vừa mở: bấm nút còn lại không phải tải lại (giữ 5 phút, tối đa 10 phiếu)
const nho = new Map<string, { at: number; p: Promise<any> }>();
const layTk = (id: string) => { const c = nho.get(id); if (c && Date.now() - c.at < 3e5) return c.p; const p = db.rpc<any>('tk_phieu', { p_invoice: id }); nho.set(id, { at: Date.now(), p }); p.catch(() => nho.delete(id)); if (nho.size > 10) nho.delete(nho.keys().next().value!); return p; };
function TkView({ v, s, loai, onClose }: { v: any; s: TkSt; loai: Loai; onClose: () => void }) {
  const du = s.co === s.n; const gop = loai === 'gop';
  return <PdfViewer id={'tk' + loai + v.id} print loading="Đang dựng tờ khai…" name={tenTkPdf(v, gop)} title={<>{gop ? 'Tờ khai (gộp 2 trang đầu)' : 'Tờ khai'} · {v.code} · {v.buyer_name}</>} sub={<>Số tờ khai {(s.tk || []).join(', ')}{du ? '' : <b className="text-amber-700"> · Còn thiếu: {thieu(s)}</b>}</>} onClose={onClose}
    load={async () => { const phan = (await layTk(v.id)).phan as any[]; return tkPdf(phan.map(x => (gop ? x : { ...x, dau: [] })), `Tờ khai hải quan ${phan.map(x => x.so_tk).join(', ')}`); }} />;
}

// ---------------- Kế toán: kho ----------------
type Xe = { id: string; ten: string; ngay: string | null; n_tk: number; tong_to: number; n_khac: number; at: string | null; dong: number; dong_co: number; phieu: number; phieu_du: number };
const ttXe = (x: Xe): [string, string, string] => (!x.n_tk ? ['chua', 'Chưa có tờ khai', 'red'] : x.n_tk < x.tong_to ? ['thieu', `Thiếu ${x.tong_to - x.n_tk} tờ`, 'amber'] : x.dong_co < x.dong ? ['ghep', `${x.dong - x.dong_co} dòng chưa có tờ khai`, 'amber'] : ['du', 'Đủ', 'green']);
export function KhoToKhai() {
  const [rev, setRev] = useState(0); const [q, setQ] = useState(''); const [f, setF] = useState(''); const [up, setUp] = useState(false); const [xe, setXe] = useState<Xe | null>(null);
  const { data, loading, error } = useLoad(() => db.rpc<Xe[]>('tk_kho'), [rev]); const reload = () => setRev(x => x + 1);
  const ds = data || []; const c = (k: string) => ds.filter(x => ttXe(x)[0] === k).length;
  const rows = ds.filter(x => (!f || ttXe(x)[0] === f) && (!q.trim() || x.ten.toLowerCase().includes(q.trim().toLowerCase())));
  return <Layout title="Kho tờ khai" actions={<Button variant="primary" onClick={() => setUp(true)}>⇪ Up tờ khai</Button>}>
    <p className="mb-3 text-sm text-ink-600">Up nguyên file tờ khai (.xls, .xlsx), CO và chứng từ của từng xe. Hệ thống tự ghép với mã hàng; sale vào <b>Hóa đơn của tôi → Đã ký → 📑 Tờ khai</b> lấy đúng phần của hóa đơn. File gốc lưu trên Google Drive công ty.</p>
    <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
      <Input className="mr-2 max-w-xs" placeholder="🔎 Tên xe…" value={q} onChange={e => setQ(e.target.value)} />
      {([['', 'Tất cả', ds.length], ['chua', 'Chưa có tờ khai', c('chua')], ['thieu', 'Thiếu tờ', c('thieu')], ['ghep', 'Còn dòng chưa ghép', c('ghep')], ['du', 'Đủ', c('du')]] as [string, string, number][]).map(([k, l, n]) =>
        <button key={k} onClick={() => setF(k)} className={cx('rounded-full border px-3 py-1 font-semibold', f === k ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white text-ink-700')}>{l} · {n}</button>)}</div>
    <Card bodyClass="p-0">{loading && !data ? <Loading /> : error ? <Empty>{String(error)}</Empty> : !rows.length ? <Empty>Không có xe</Empty> :
      <Table head={['Xe', 'Ngày', 'Tờ khai', 'Dòng hàng có tờ khai', 'HĐ đã ký đủ tờ khai', 'Chứng từ khác', 'Tình trạng', 'Up lần cuối']}>{rows.map(x => { const t = ttXe(x);
        return <tr key={x.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setXe(x)}>
          <Td className="font-bold">🚚 {x.ten}</Td><Td className="whitespace-nowrap text-xs">{x.ngay ? fmtDate(x.ngay) : '—'}</Td><Td>{x.n_tk ? `${x.n_tk}/${x.tong_to}` : '—'}</Td>
          <Td>{x.n_tk ? `${x.dong_co}/${x.dong}` : <span className="text-ink-400">0/{x.dong}</span>}</Td><Td>{x.phieu_du}/{x.phieu}</Td><Td>{x.n_khac || '—'}</Td><Td><Badge color={t[2]}>{t[1]}</Badge></Td><Td className="whitespace-nowrap text-xs text-ink-500">{x.at ? fmtDateTime(x.at) : ''}</Td></tr>; })}</Table>}</Card>
    {up && <UpToKhai xe={ds} onClose={() => { setUp(false); reload(); }} />}
    {xe && <XeModal xe={xe} onClose={() => { setXe(null); reload(); }} />}
  </Layout>;
}

/** Đọc thư mục kéo thả (Chrome / Edge / Safari) */
async function tuKeoTha(dt: DataTransfer): Promise<{ path: string; blob: Blob }[]> {
  const ents = Array.from(dt.items || []).map(i => (i as any).webkitGetAsEntry?.()).filter(Boolean); if (!ents.length) return Array.from(dt.files).map(f => ({ path: f.name, blob: f }));
  const out: { path: string; blob: Blob }[] = [];
  const di = async (e: any): Promise<void> => {
    if (e.isFile) { const f = await new Promise<File>((r, j) => e.file(r, j)); out.push({ path: String(e.fullPath).replace(/^\//, ''), blob: f }); return; }
    const rd = e.createReader(); for (;;) { const part = await new Promise<any[]>((r, j) => rd.readEntries(r, j)); if (!part.length) break; for (const x of part) await di(x); }
  };
  for (const e of ents) await di(e); return out;
}
type Nhom = UpNhom & { do: { id: string; n: number }[]; xe: string; khop: number; dong: number; on: boolean; kq?: { ok: number; loi: string[]; ghep: string } };
function UpToKhai({ xe, onClose }: { xe: Xe[]; onClose: () => void }) {
  const a = useApp(); const [ds, setDs] = useState<Nhom[]>([]); const [step, setStep] = useState(''); const [busy, setBusy] = useState(false); const [drag, setDrag] = useState(false); const [bao, setBao] = useState(true);
  const dir = useRef<HTMLInputElement>(null), many = useRef<HTMLInputElement>(null);
  const opts = xe.map(x => [x.id, `${x.ten}${x.ngay ? ' · ' + fmtDate(x.ngay) : ''}${x.n_tk ? ` · đã có ${x.n_tk} tờ` : ''}`] as [string, string]);
  const doc = async (raw: { path: string; blob: Blob }[]) => {
    if (!raw.length || busy) return; setBusy(true);
    try {
      setStep('Đang mở file…'); const files = await moFile(raw);
      for (let i = 0; i < files.length; i++) { if (i % 4 === 0) { setStep(`Đang đọc ${i + 1}/${files.length}: ${files[i].name}`); await new Promise(r => setTimeout(r)); } await docTk(files[i]); }
      const g = nhomXe(files); const out: Nhom[] = [];
      for (const n of g) {
        setStep(`Đang nhận xe: ${n.ten}`); const hang = n.files.flatMap(f => (f.tk?.hang || []).map(h => ({ ten: h.ten, sl: h.sl })));
        const m = hang.length ? await db.rpc<{ id: string; ten: string; n: number }[]>('tk_do_xe', { p_hang: hang }) : [];
        const nx = ngayXe(n.ten); const theoTen = nx ? xe.filter(x => ngayXe(x.ten) === nx) : []; const top = m?.[0];
        // chắc chắn khi trùng ≥ 3 dòng và hơn hẳn xe kế tiếp; không thì lấy theo ngày trong tên thư mục
        const chac = top && top.n >= 3 && top.n >= 2 * (m[1]?.n || 0); const id = chac ? top.id : theoTen.length === 1 ? theoTen[0].id : '';
        out.push({ ...n, do: m || [], xe: id, khop: m?.find(x => x.id === id)?.n || 0, dong: hang.length, on: !!id });
      }
      setDs(x => [...x.filter(o => !out.some(n => n.key === o.key)), ...out]); if (!out.length) toast.err('Không có file nào đọc được');
    } catch (e: any) { toast.err(e?.message || String(e)); } finally { setStep(''); setBusy(false); }
  };
  const set = (k: string, p: Partial<Nhom>) => setDs(x => x.map(n => (n.key === k ? { ...n, ...p } : n)));
  const chon = ds.filter(n => n.on && n.xe && !(n.kq && !n.kq.loi.length));
  const luu = async () => {
    if (!driveReady(a.settings.drive)) { toast.err('Chưa cấu hình Google Drive — Admin bật ở Cấu hình → Sao lưu Google Drive'); return; }
    setBusy(true); let tot = 0, hong = 0;
    for (const n of chon) {
      const x = xe.find(z => z.id === n.xe)!; const folder = `To khai/${(x.ngay || new Date().toISOString()).slice(0, 7)}/${x.ten.replace(TEN_CAM, '-')}`; const loi: string[] = []; let ok = 0;
      try {
        const big = n.files.filter(f => f.blob.size > 30 * 1024 * 1024); big.forEach(f => loi.push(`${f.name}: quá 30MB`)); const files = n.files.filter(f => !big.includes(f));
        const it = files.map(f => ({ blob: f.blob, name: f.name, folder })); const nhan = (d: number) => setStep(`${x.ten}: đang lưu lên Drive ${d}/${it.length}…`); nhan(0);
        // file đầu đi trước để Drive tạo thư mục xe 1 lần, các file sau gửi song song
        const res = [...await driveUploadMany(a.settings.drive, it.slice(0, 1), () => nhan(1)), ...await driveUploadMany(a.settings.drive, it.slice(1), d => nhan(d + 1))];
        for (let i = 0; i < files.length; i++) { const f = files[i], r = res[i]; if (!r.ok) { loi.push(`${f.name}: ${r.error}`); continue; }
          setStep(`${x.ten}: đang ghép ${i + 1}/${files.length}…`);
          try { await db.rpc('tk_luu', { p: { truck_id: n.xe, loai: f.tk ? 'tk' : 'khac', drive_id: r.id, url: r.url, file_name: f.name, size_kb: Math.round(f.blob.size / 1024), tk: f.tk || null } }); ok++; } catch (e: any) { loi.push(`${f.name}: ${e.message || e}`); } }
        // xe cũ (quá 14 ngày) không báo sale để khỏi dồn thông báo khi up bù
        if (bao && ok && n.to && x.ngay && Date.now() - new Date(x.ngay).getTime() < 14 * 864e5) await db.rpc('tk_bao_sale', { p_truck: n.xe }).catch(() => null);
      } catch (e: any) { loi.push(e?.message || String(e)); }
      const k = (await db.rpc<Xe[]>('tk_kho').catch(() => [] as Xe[])).find(z => z.id === n.xe); tot += ok; hong += loi.length;
      set(n.key, { kq: { ok, loi, ghep: k ? `${k.dong_co}/${k.dong} dòng hàng có tờ khai · ${k.phieu_du}/${k.phieu} HĐ đã ký đủ` : '' } });
    }
    setStep(''); setBusy(false); if (hong) toast.err(`Đã lưu ${tot} file, ${hong} file lỗi — xem chi tiết từng xe`); else toast.ok(`Đã lưu ${tot} file`);
  };
  return <Modal open size="xl" onClose={() => !busy && onClose()} title="⇪ Up tờ khai theo xe" footer={<>
    <label className="mr-auto flex items-center gap-2 text-xs text-ink-600"><input type="checkbox" checked={bao} onChange={e => setBao(e.target.checked)} />Báo sale khi HĐ đã ký có đủ tờ khai (chỉ xe trong 14 ngày gần đây)</label>
    <Button variant="primary" loading={busy} disabled={!chon.length} onClick={luu}>Lưu & ghép {chon.length || ''} xe</Button></>}>
    <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); tuKeoTha(e.dataTransfer).then(doc).catch(x => toast.err(x)); }}
      className={cx('rounded-2xl border-2 border-dashed px-4 py-6 text-center text-sm', drag ? 'border-brand-500 bg-brand-50' : 'border-ink-300')}>
      <b>Kéo thả thư mục xe, file .xls / .xlsx hoặc .zip vào đây</b><div className="mt-1 text-xs text-ink-500">Tải thư mục từ Google Drive về là file .zip — kéo thẳng vào, không cần giải nén. Up được nhiều xe một lần.</div>
      <div className="mt-3 flex flex-wrap justify-center gap-2"><Button disabled={busy} onClick={() => dir.current?.click()}>📁 Chọn thư mục</Button><Button disabled={busy} onClick={() => many.current?.click()}>📄 Chọn file / .zip</Button></div>
      <input ref={dir} type="file" className="hidden" multiple {...({ webkitdirectory: '' } as any)} onChange={e => { const l = Array.from(e.target.files || []); e.target.value = ''; doc(l.map(f => ({ path: (f as any).webkitRelativePath || f.name, blob: f }))); }} />
      <input ref={many} data-up type="file" className="hidden" multiple onChange={e => { const l = Array.from(e.target.files || []); e.target.value = ''; doc(l.map(f => ({ path: f.name, blob: f }))); }} /></div>
    {step && <div className="mt-3 rounded-lg bg-brand-50 p-3 text-sm font-semibold text-brand-800">{step}</div>}
    <div className="mt-3 space-y-2">{ds.map(n => { const hong = n.files.filter(f => f.loi), khac = n.files.filter(f => !f.tk), ghi = n.files.filter(f => f.ghi), x = xe.find(z => z.id === n.xe), conLai = x ? x.dong - n.khop : 0; const doi = (id: string) => set(n.key, { xe: id, on: !!id, khop: n.do.find(z => z.id === id)?.n || 0 });
      return <div key={n.key} className={cx('rounded-xl border p-3 text-sm', n.kq ? (n.kq.loi.length ? 'border-red-300 bg-red-50/40' : 'border-emerald-300 bg-emerald-50/50') : !n.xe ? 'border-amber-300 bg-amber-50/50' : 'border-ink-200')}>
        <div className="flex flex-wrap items-center gap-2">
          <input type="checkbox" className="h-4 w-4" disabled={busy || !n.xe} checked={n.on} onChange={e => set(n.key, { on: e.target.checked })} />
          <b className="min-w-[140px]">{n.ten}</b><span className="text-xs text-ink-600">{n.to ? `${n.to}/${n.tong} tờ khai · ${num(n.dong, 0)} dòng hàng` : 'Không có tờ khai'}{khac.length ? ` · ${khac.length} file khác` : ''}</span>
          {n.to > 0 && n.to < n.tong && <Badge color="amber">Thiếu tờ {n.thieu.join(', ')}/{n.tong}</Badge>}
          <span className="ml-auto text-xs text-ink-500">Xe:</span><Select className="w-64" placeholder="— Chọn xe —" options={opts} value={n.xe} onChange={doi} disabled={busy} />
          {n.khop > 0 ? <span title={`Xe này có ${x?.dong} dòng hàng của mình trên ERP; ${n.khop} dòng tìm thấy đúng tên + số lượng trong ${n.dong} dòng tờ khai. Dòng tờ khai còn lại là hàng của bên khác khai chung.`}><Badge color={conLai > 0 ? 'amber' : 'green'}>Khớp {n.khop}/{x?.dong} dòng của xe</Badge></span> : n.xe && n.to ? <Badge color="amber">Kiểm tra lại xe</Badge> : null}</div>
        {n.khop > 0 && conLai > 0 && !n.kq && <div className="mt-1 text-xs text-amber-800">{conLai} dòng của xe chưa khớp đúng tên + số lượng{n.thieu.length ? ' — có thể nằm ở tờ khai còn thiếu' : ''}. Cứ lưu: hệ thống thử ghép theo tên gần giống, còn sót thì chọn tay ở Kho tờ khai → bấm vào xe.</div>}
        {!n.xe && !n.kq && <div className="mt-1 text-xs text-amber-800">Chưa nhận ra xe — xe chưa có trong Danh sách xe đối soát, hoặc chọn tay.</div>}
        {hong.map(f => <div key={f.name} className="mt-1 text-xs text-amber-800">{f.name}: {f.loi} — sẽ lưu như chứng từ khác, không cắt được cho sale.</div>)}
        {ghi.map(f => <div key={f.name} className="mt-1 text-xs text-ink-500">{f.name}: {f.ghi} — vẫn lưu kèm xe, không ảnh hưởng tờ khai.</div>)}
        {n.trung.length > 0 && <div className="mt-1 text-xs text-ink-500">Bỏ qua {n.trung.length} file trùng số tờ khai.</div>}
        {n.kq && <div className="mt-1 text-xs font-semibold text-emerald-800">Đã lưu {n.kq.ok} file · {n.kq.ghep}</div>}
        {n.kq?.loi.map((l, i) => <div key={i} className="text-xs text-red-700">✗ {l}</div>)}
      </div>; })}</div>
  </Modal>;
}

function XeModal({ xe, onClose }: { xe: Xe; onClose: () => void }) {
  const a = useApp(); const { busy, run } = useAction(); const [rev, setRev] = useState(0); const [step, setStep] = useState(''); const [view, setView] = useState<any>(null); const [pick, setPick] = useState<any>(null);
  const { data, loading } = useLoad(() => db.rpc<any>('tk_xe', { p_truck: xe.id }), [xe.id, rev]); const reload = () => setRev(x => x + 1);
  const files: any[] = data?.files || [], dong: any[] = data?.dong || [], hang: any[] = data?.hang || []; const hm = useMemo(() => new Map(hang.map(h => [h.id, h])), [data]);
  const tai = (f: any) => run(async () => { downloadBlob(f.file_name, await tkFile(a.settings.drive, f.id)); });
  const taiHet = () => run(async () => { const out: { name: string; data: Blob }[] = []; try { for (let i = 0; i < files.length; i++) { setStep(`Đang tải ${i + 1}/${files.length}…`); out.push({ name: files[i].file_name, data: await tkFile(a.settings.drive, files[i].id) }); } setStep('Đang nén…'); downloadBlob(`To_khai_${xe.ten.replace(TEN_CAM, '-')}.zip`, await makeZip(out)); } finally { setStep(''); } });
  const xoa = (f: any) => run(async () => { if (!(await ask({ title: 'Gỡ file khỏi kho?', message: `${f.file_name}${f.loai === 'tk' ? ' — hóa đơn dùng tờ khai này sẽ hết xem được' : ''}. File trên Google Drive vẫn giữ.`, ok: 'Gỡ', danger: true } as any))) return; await db.rpc('tk_xoa', { p_id: f.id }); reload(); });
  const ghep = (l: string, h: string | null) => run(async () => { await db.rpc('tk_ghep_tay', { p_line: l, p_hang: h }); setPick(null); reload(); }, h ? 'Đã ghép' : 'Đã bỏ ghép');
  const thieuD = dong.filter(d => !d.cach), da = dong.filter(d => d.cach);
  const Dong = ({ d }: { d: any }) => { const h = hm.get(d.hang_id); return <div className="flex flex-wrap items-start gap-3 px-3 py-2 text-sm">
    <div className="min-w-0 flex-1 basis-80"><b>{d.ma || '—'}</b> <span className="text-xs text-ink-500">SL {num(d.sl)} {d.dvt || ''}{d.phieu ? ` · ${d.phieu}` : ''}</span><div className="text-xs text-ink-700">{d.ten}</div>
      {h && <div className="mt-1 text-xs text-brand-800">↳ <b>{h.so_tk} · dòng {h.stt}</b> (SL {num(h.sl)}): {h.ten}</div>}</div>
    <Button size="sm" disabled={busy || !hang.length} onClick={() => setPick(d)}>{d.cach ? 'Đổi' : 'Chọn dòng tờ khai'}</Button>{d.cach === 'tay' && <Button size="sm" disabled={busy} onClick={() => ghep(d.id, null)}>Bỏ</Button>}</div>; };
  return <Modal open size="xl" onClose={onClose} title={`📑 Tờ khai · ${xe.ten}`} footer={files.length ? <><span className="mr-auto text-xs font-semibold text-brand-700">{step}</span><Button loading={busy} onClick={taiHet}>⬇ Tải cả xe (.zip)</Button></> : undefined}>
    {loading && !data ? <Loading /> : <>
      {!files.length ? <Empty>Xe này chưa có file nào. Bấm “⇪ Up tờ khai” ở màn Kho tờ khai.</Empty> : <div className="mb-4 overflow-hidden rounded-xl border border-ink-200"><Table head={['File', 'Tờ', 'Ngày đăng ký', 'Luồng', 'Dòng ghép', 'Up bởi', '']}>{files.map(f => <tr key={f.id}>
        <Td><b className="break-all">{f.so_tk || f.file_name}</b>{f.so_tk && <div className="break-all text-[11px] text-ink-400">{f.file_name}</div>}</Td><Td>{f.loai === 'tk' ? `${f.thu_tu}/${f.tong_to}` : ''}</Td><Td className="whitespace-nowrap text-xs">{f.ngay_dk ? fmtDateTime(f.ngay_dk) : ''}</Td><Td>{f.luong || ''}</Td>
        <Td>{f.loai === 'tk' ? `${f.ghep}/${f.so_dong}` : <span className="text-xs text-ink-400">chứng từ khác</span>}</Td><Td className="text-xs text-ink-500">{a.personName(f.uploaded_by)}<br />{fmtDateTime(f.uploaded_at)}</Td>
        <Td><div className="flex justify-end gap-1">{f.loai === 'tk' && <Button size="sm" onClick={() => setView(f)}>👁 PDF</Button>}<Button size="sm" disabled={busy} onClick={() => tai(f)}>⬇ File gốc</Button><button className="px-1 text-xs text-red-600 hover:underline" disabled={busy} onClick={() => xoa(f)}>Gỡ</button></div></Td></tr>)}</Table></div>}
      {files.some(f => f.loai === 'tk') && <>
        <div className="mb-1 text-sm font-semibold">Dòng hàng chưa có tờ khai ({thieuD.length})</div>
        <div className="mb-4 divide-y divide-ink-100 rounded-xl border border-ink-200">{thieuD.length ? thieuD.map(d => <Dong key={d.id} d={d} />) : <div className="p-3 text-sm text-emerald-700">Mọi dòng hàng của xe đã có tờ khai.</div>}</div>
        {da.length > 0 && <details open={da.some(d => d.cach === 'gan')}><summary className="cursor-pointer text-sm font-semibold">Ghép theo tên gần giống / ghép tay ({da.length}) — nên xem lại</summary><div className="mt-1 divide-y divide-ink-100 rounded-xl border border-ink-200">{da.map(d => <Dong key={d.id} d={d} />)}</div></details>}</>}
    </>}
    {view && <PdfViewer id={view.id} print loading="Đang dựng tờ khai…" name={`To_khai_${view.so_tk}.pdf`} title={`Tờ khai ${view.so_tk}`} sub={`${xe.ten} · bản đầy đủ ${view.so_dong} dòng hàng — nội bộ, không gửi khách`} onClose={() => setView(null)}
      load={async () => { const r = await db.rpc<any>('tk_ban_day_du', { p_id: view.id }); return tkPdf(r.phan, 'Tờ khai hải quan ' + r.so_tk); }} />}
    {pick && <ChonDong d={pick} hang={hang} busy={busy} onPick={h => ghep(pick.id, h)} onClose={() => setPick(null)} />}
  </Modal>;
}
function ChonDong({ d, hang, busy, onPick, onClose }: { d: any; hang: any[]; busy: boolean; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(''); useEffect(() => setQ(''), [d.id]); const qq = q.trim().toLowerCase();
  const diem = (h: any) => (Number(h.sl) === Number(d.sl) ? 2 : 0) + (d.hs && h.hs === d.hs ? 1 : 0) - (h.dung ? 4 : 0);
  const rows = hang.filter(h => !qq || `${h.ten} ${h.so_tk} ${h.hs}`.toLowerCase().includes(qq)).sort((x, y) => diem(y) - diem(x)).slice(0, 60);
  return <Modal open size="lg" onClose={onClose} title={`Chọn dòng tờ khai cho ${d.ma || ''}`}>
    <div className="mb-2 rounded-lg bg-ink-50 p-2 text-sm"><b>SL {num(d.sl)} {d.dvt || ''}{d.hs ? ' · HS ' + d.hs : ''}</b> · {d.ten}</div>
    <Input className="mb-2" placeholder="🔎 Tên hàng, số tờ khai, mã HS…" value={q} onChange={e => setQ(e.target.value)} />
    <div className="divide-y divide-ink-100 rounded-xl border border-ink-200">{rows.map(h => <button key={h.id} disabled={busy} onClick={() => onPick(h.id)} className="block w-full px-3 py-2 text-left text-sm hover:bg-brand-50">
      <b>{h.so_tk} · dòng {h.stt}</b> <span className={cx('text-xs', Number(h.sl) === Number(d.sl) ? 'font-semibold text-emerald-700' : 'text-ink-500')}>SL {num(h.sl)} {h.dvt}</span> <span className="text-xs text-ink-400">HS {h.hs}{h.dung ? ' · đã ghép dòng khác' : ''}</span><div className="text-xs text-ink-700">{h.ten}</div></button>)}</div>
  </Modal>;
}
