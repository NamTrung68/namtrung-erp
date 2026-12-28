// Bản 85 — Bộ lọc phiếu HĐ dùng chung (Chờ duyệt nháp / Bị trả / Đang xử lý / Đã ký, Lưu trữ HĐ).
// 1 ô tìm mọi thông tin + các ô lọc riêng. Lọc ở máy chủ (out_invoices_page, tham số loc) nên tìm được cả HĐ cũ ngoài 500 dòng đang hiện.
import React, { useEffect, useState } from 'react';
import { Button, cx, Field, Input } from '../../components/ui';
import { fmtDate, money } from '../../lib/format';

export type Loc = Partial<Record<'q' | 'kh' | 'hang' | 'md' | 'so' | 'xe' | 'tu' | 'den' | 'tien_tu' | 'tien_den', string>>;
type K = keyof Loc;
const NHAN: [K, string][] = [['kh', 'Khách'], ['hang', 'Hàng'], ['md', 'Đơn'], ['so', 'Số HĐ'], ['xe', 'Xe'], ['tu', 'Từ ngày'], ['den', 'Đến ngày'], ['tien_tu', 'Tiền từ'], ['tien_den', 'Tiền đến']];
/** Bỏ ô trống; không lọc gì → null */
export function locGon(l: Loc): Loc | null { const e = Object.entries(l).map(([k, v]) => [k, String(v || '').trim()]).filter(([, v]) => v); return e.length ? Object.fromEntries(e) : null; }

/** loc = đang gõ; gui = bản gửi máy chủ (chờ ngừng gõ 0,35 giây) */
export function useLoc() {
  const [loc, setLoc] = useState<Loc>({}); const [gui, setGui] = useState<Loc | null>(null);
  useEffect(() => { const t = setTimeout(() => setGui(locGon(loc)), 350); return () => clearTimeout(t); }, [loc]);
  return { loc, gui, set: (k: K, v: string) => setLoc(x => ({ ...x, [k]: v })), xoa: () => { setLoc({}); setGui(null); } };
}

/** an: ẩn các ô không dùng ở màn hình đó (VD Sổ hóa đơn đã có chọn kỳ riêng); extra: ô / nút thêm cùng hàng */
export function LocHd({ lc, an = [], extra, note, ph }: { lc: ReturnType<typeof useLoc>; an?: K[]; extra?: React.ReactNode; note?: string; ph?: string }) {
  const { loc, set, xoa } = lc; const [mo, setMo] = useState(false);
  const on = NHAN.filter(([k]) => String(loc[k] || '').trim());
  const hien = (k: K) => k === 'tu' || k === 'den' ? fmtDate(loc[k]!) : k === 'tien_tu' || k === 'tien_den' ? money(Number(loc[k])) : loc[k];
  const o = (k: K, label: string, ph: string) => an.includes(k) ? null : <Field label={label}><Input value={loc[k] || ''} placeholder={ph} onChange={e => set(k, e.target.value)} /></Field>;
  const tien = (k: K, label: string) => an.includes(k) ? null : <Field label={label}><Input inputMode="numeric" value={loc[k] ? money(Number(loc[k])) : ''} placeholder="đ, gồm thuế" onChange={e => set(k, e.target.value.replace(/\D/g, ''))} /></Field>;
  return <div className="mb-3 rounded-2xl border border-ink-200 bg-white p-3 shadow-soft">
    <div className="flex flex-wrap items-center gap-2">
      <Input className="min-w-0 flex-1 basis-60" placeholder={ph || "🔎 Tìm mọi thông tin: tên hàng, khách, MST, mã đơn, số HĐ, xe, số tiền…"} value={loc.q || ''} onChange={e => set('q', e.target.value)} />
      <Button onClick={() => setMo(!mo)}>⚙ Lọc chi tiết{on.length ? ` (${on.length})` : ''} {mo ? '▴' : '▾'}</Button>
      {(loc.q || on.length > 0) && <Button onClick={xoa}>✕ Xóa lọc</Button>}{extra}</div>
    {mo && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {o('hang', 'Tên hàng / mã hàng', 'VD: ghế massage')}{o('kh', 'Khách / MST / username', 'VD: Đại Phát')}{o('md', 'Mã đơn', 'VD: MD3354')}{o('so', 'Số HĐ / mã phiếu', 'HĐ vào hoặc ra')}{o('xe', 'Xe hàng', 'Tên / mã xe')}
      {!an.includes('tu') && <><Field label="Từ ngày"><Input type="date" value={loc.tu || ''} onChange={e => set('tu', e.target.value)} /></Field>
        <Field label="Đến ngày"><Input type="date" value={loc.den || ''} onChange={e => set('den', e.target.value)} /></Field></>}
      {tien('tien_tu', 'Tổng tiền từ')}{tien('tien_den', 'Tổng tiền đến')}
      <div className="col-span-full text-xs text-ink-500">{note || 'Gõ không dấu cũng được. Nhiều từ thì phiếu phải có đủ các từ. Ngày = ngày HĐ; phiếu chưa có số HĐ thì tính theo ngày cập nhật trạng thái. Số trên các tab là số phiếu khớp bộ lọc.'}</div></div>}
    {!mo && on.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{on.map(([k, l]) => <button key={k} onClick={() => set(k, '')} title="Bỏ điều kiện này"
      className={cx('rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800')}>{l}: {hien(k)} ✕</button>)}</div>}
  </div>;
}
