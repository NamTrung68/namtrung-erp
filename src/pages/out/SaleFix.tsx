// Bản 65 — Admin / BGĐ sửa sale gắn sai theo mã đơn (MD).
//  Nhập mã đơn → Xem: sale đang gắn ở dòng đối soát xe, sổ HĐ đầu vào, phiếu xuất HĐ và sale phụ trách khách.
//  Chọn sale đúng + lý do → máy chủ (sale_fix) đổi ở mọi nơi, ghi nhật ký, báo sale cũ / mới; nạp lại file xe vẫn giữ.
import React, { useState } from 'react';
import { Badge, Button, Field, Modal, Select, Table, Td, Textarea, cx, useAction, useLoad } from '../../components/ui';
import { db } from '../../lib/sb';
import { useApp } from '../../state';
import { OST } from './Out';

const parseMds = (s: string) => Array.from(new Set((s.match(/\d+/g) || []).map(x => 'MD' + Number(x))));

export function SaleFixModal({ mds, onClose, onDone }: { mds?: string[]; onClose: () => void; onDone?: () => void }) {
  const a = useApp(); const { busy, run } = useAction();
  const [txt, setTxt] = useState((mds || []).join(', ')); const [sale, setSale] = useState(''); const [note, setNote] = useState('');
  const [pv, setPv] = useState<any>(null); const [kq, setKq] = useState<any>(null);
  const { data: dir } = useLoad(() => db.rpc<{ id: string; full_name: string }[]>('acc_sale_directory'), []);
  const list = parseMds(txt);
  const xem = () => run(async () => { setKq(null); const r = await db.rpc<any>('sale_fix_preview', { p_mds: list }); setPv(r);
    // gợi ý: mọi khách của các đơn cùng 1 sale phụ trách → chọn sẵn sale đó
    const owners = Array.from(new Set((r?.don || []).flatMap((d: any) => (d.khach || []).map((k: any) => k.owner_id)).filter(Boolean)));
    if (!sale && owners.length === 1) setSale(owners[0] as string); });
  React.useEffect(() => { if (mds?.length) xem(); }, []); // eslint-disable-line
  const luu = () => run(async () => {
    const r = await db.rpc<any>('sale_fix', { p_mds: pv.mds, p_sale: sale, p_note: note.trim() }); setKq(r);
    setPv(await db.rpc<any>('sale_fix_preview', { p_mds: pv.mds })); onDone?.();
  }, 'Đã đổi sale');
  const nm = (id?: string | null) => (id ? a.personName(id) : '—');
  const lech = (id?: string | null) => !!sale && id !== sale;
  const SaleTxt = ({ id }: { id?: string | null }) => <span className={cx('font-semibold', lech(id) ? 'text-red-600' : 'text-emerald-700')}>{nm(id)}</span>;

  return <Modal open onClose={onClose} size="xl" title="👤 Đổi sale theo mã đơn" footer={<>
    <Button onClick={onClose}>Đóng</Button>
    {pv && <Button variant="primary" loading={busy} disabled={!sale || !note.trim()} onClick={luu}>Đổi sale cho {pv.mds.length} đơn</Button>}
  </>}>
    <p className="mb-3 text-sm text-ink-600">Dùng khi file xe / hệ thống đơn gắn nhầm sale (VD khách của Huệ nhưng đơn ghi Thúy). Đổi ở <b>tất cả</b>: dòng đối soát mọi xe, sổ HĐ đầu vào, phiếu xuất HĐ (kể cả đã xuất nháp / đã ký — chỉ đổi người phụ trách, không đổi người mua, hàng, giá). Nạp lại file xe vẫn giữ sale đã sửa. Sale cũ và mới đều được báo.</p>
    <div className="flex flex-wrap items-end gap-2">
      <Field className="min-w-[260px] flex-1" label="Mã đơn (cách nhau bằng dấu phẩy / xuống dòng)"><Textarea rows={1} value={txt} onChange={e => setTxt(e.target.value)} placeholder="MD2945, MD3070" /></Field>
      <Button loading={busy} disabled={!list.length} onClick={xem}>Xem</Button>
    </div>
    {pv && <div className="mt-4 space-y-4">
      {(pv.don || []).map((d: any) => <div key={d.md} className="rounded-xl border border-ink-200 p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2"><span className="rounded-md bg-ink-900 px-2 py-0.5 text-sm font-bold text-white">{d.md}</span>
          {(d.khach || []).map((k: any) => <span key={k.id} className="text-sm">Khách <b>{k.username || k.ten}</b> · sale phụ trách khách <SaleTxt id={k.owner_id} /></span>)}
          {!d.doi_soat.length && !d.so_hd.length && <Badge color="gray">Không tìm thấy đơn</Badge>}</div>
        {d.doi_soat.length > 0 && <><div className="text-xs font-bold uppercase text-ink-400">Dòng đối soát xe</div>
          <Table head={['Xe', 'Mã khai báo', 'Username', 'Sale file ghi', 'Sale đang gắn']}>{d.doi_soat.map((l: any) => <tr key={l.id}>
            <Td className="text-xs">{l.xe}</Td><Td className="font-mono text-xs">{l.ma_dong}</Td><Td className="text-xs">{l.username}</Td><Td className="text-xs text-ink-500">{l.sale_file || '—'}</Td>
            <Td className="text-xs"><SaleTxt id={l.sale_id} />{l.sua_tay && <span className="ml-1 text-ink-400">✎ đã sửa tay</span>}</Td></tr>)}</Table></>}
        {d.so_hd.length > 0 && <><div className="mt-2 text-xs font-bold uppercase text-ink-400">Sổ HĐ đầu vào</div>
          <Table head={['Mã hàng', 'NVKD sổ kế toán', 'Sale đang gắn', 'Phiếu']}>{d.so_hd.map((o: any) => <tr key={o.id}>
            <Td className="font-mono text-xs">{o.ma_hang}</Td><Td className="text-xs text-ink-500">{o.nvkd || '—'}</Td><Td className="text-xs"><SaleTxt id={o.sale_id} /></Td>
            <Td className="text-xs">{o.phieu ? String(o.phieu).split(', ').map((p: string) => { const [c, s] = p.split(':'); return <span key={c} className="mr-1">{c} <span className="text-ink-400">({OST[s]?.[0] || s})</span></span>; }) : '—'}</Td></tr>)}</Table></>}
      </div>)}
      {(pv.phieu || []).length > 0 && <div><div className="text-xs font-bold uppercase text-ink-400">Phiếu xuất HĐ liên quan</div>
        <Table head={['Phiếu', 'Đơn vị mua', 'Các đơn', 'Trạng thái', 'Sale phiếu']}>{pv.phieu.map((v: any) => <tr key={v.id}>
          <Td className="font-semibold">{v.code}</Td><Td className="text-xs">{v.buyer_name}</Td><Td className="text-xs">{v.mds}</Td><Td className="text-xs">{OST[v.status]?.[0] || v.status}</Td><Td className="text-xs"><SaleTxt id={v.sale_id} /></Td></tr>)}</Table>
        <p className="mt-1 text-xs text-ink-500">Sale của phiếu = sale của dòng hàng đầu tiên trên phiếu (như lúc lập phiếu). Phiếu gộp nhiều đơn: sửa mọi đơn sai cùng lúc.</p></div>}
      <div className="grid gap-3 rounded-xl bg-ink-50 p-3 sm:grid-cols-2">
        <Field label="Sale đúng"><Select placeholder="— Chọn sale —" options={(dir || []).map(p => [p.id, p.full_name] as [string, string])} value={sale} onChange={setSale} /></Field>
        <Field label="Lý do (bắt buộc, ghi vào nhật ký)"><Textarea rows={1} value={note} onChange={e => setNote(e.target.value)} placeholder="VD: khách nguyenvu93 của Huệ, file xe ghi nhầm thuyltp" /></Field>
      </div>
      {kq && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Đã đổi: {kq.doi_soat} dòng đối soát · {kq.so_hd} dòng sổ HĐ · {kq.phieu} phiếu{kq.phieu_codes?.length ? ` (${kq.phieu_codes.join(', ')})` : ''}.{kq.doi_soat + kq.so_hd + kq.phieu === 0 ? ' Không có gì cần đổi — sale đã đúng.' : ''}</div>}
    </div>}
  </Modal>;
}
