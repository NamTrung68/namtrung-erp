// Bản 90 — Kế toán sửa đơn giá nhập của dòng hàng chưa lên phiếu (hàm out_item_sua_gia_nhap trên máy chủ kiểm lại quyền + phiếu)
import React, { createContext, useState } from 'react';
import { Button, Field, Input, Modal, toast, useAction } from '../../components/ui';
import { db } from '../../lib/sb';
import { money } from '../../lib/format';
import { soO } from '../../lib/tonmisa';

export interface DongGia { id: string; ma: string; ten: string; gia: number; goiY?: number }
/** null = người xem không được sửa giá nhập (không hiện nút) */
export const SuaGia = createContext<((d: DongGia) => void) | null>(null);

export function SuaGiaNhap({ d, onClose, onDone }: { d: DongGia; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction(); const [gia, setGia] = useState(''); const [lyDo, setLyDo] = useState(''); const g = Math.round(soO(gia) * 100) / 100;
  const luu = () => run(async () => {
    const r = await db.rpc<any>('out_item_sua_gia_nhap', { p_id: d.id, p_gia: g, p_ly_do: lyDo });
    toast.ok(`Đã sửa giá nhập ${d.ma}: ${money(Number(r.gia_nhap))}${r.gia_khach ? ' · giá xuất khách ' + money(Number(r.gia_khach)) : ''}`); onDone();
  });
  return <Modal open onClose={() => !busy && onClose()} size="sm" title={`Sửa giá nhập · ${d.ma}`}
    footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" loading={busy} disabled={!(g > 0) || g === d.gia || !lyDo.trim()} onClick={luu}>Lưu giá mới</Button></>}>
    <div className="space-y-3">
      <div className="line-clamp-3 text-sm text-ink-600">{d.ten}</div>
      <div className="text-sm">Giá nhập đang có trên ERP: <b className="tabular-nums">{money(d.gia)}</b> đ</div>
      {!!d.goiY && Math.abs(d.goiY - d.gia) > 0.01 && <button className="text-sm font-semibold text-brand-700 underline" onClick={() => setGia(String(d.goiY).replace('.', ','))}>Điền giá theo MISA: {money(d.goiY)} đ</button>}
      <Field label="Đơn giá nhập mới (đ, chưa thuế)" required><Input inputMode="decimal" value={gia} onChange={e => setGia(e.target.value)} /></Field>
      <Field label="Lý do" required hint="Ví dụ: theo HĐ đầu vào số 8303"><Input value={lyDo} onChange={e => setLyDo(e.target.value)} /></Field>
      <div className="text-xs text-ink-500">Chỉ sửa được dòng chưa lên phiếu. Dòng HĐ tồn sẽ tính lại giá xuất khách theo đúng hệ số cũ. Nạp lại XML của HĐ đầu vào sẽ lấy lại giá ghi trên HĐ.</div>
    </div>
  </Modal>;
}
