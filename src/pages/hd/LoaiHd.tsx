// Bản 76 — Loại dòng HĐ đầu vào không thuộc hệ thống (APT xuất gộp hàng bên khác, nạp nhầm, trùng)
//  · Chỉ loại dòng CHƯA ghép nháp xe và chưa vào phiếu xuất HĐ (server kiểm lại — out_items_loai_bo)
//  · Dòng bị loại rời bảng gốc HĐ → không còn ở màn hình, báo cáo, Excel; nạp lại HĐ không đưa vào lại
//  · Khôi phục được ở khu "Đã loại khỏi hệ thống" (out_items_khoi_phuc)
import React, { useMemo, useState } from 'react';
import { Button, ask, toast, useAction, useLoad } from '../../components/ui';
import { db } from '../../lib/sb';
import { useApp } from '../../state';
import { fmtDate, fmtDateTime, money, num } from '../../lib/format';
import { Money } from '../acc/common';

const LY_DO: [string, string][] = [
  ['Không phải hàng Nam Trung – APT xuất gộp chung HĐ', 'Không phải hàng Nam Trung – APT xuất gộp chung HĐ'],
  ['Nạp nhầm HĐ', 'Nạp nhầm HĐ'],
  ['Dòng trùng', 'Dòng trùng'],
  ['khac', 'Lý do khác — tự ghi'],
];

/** Hỏi lý do loại — chọn lý do mẫu hoặc tự ghi. Trả null nếu hủy */
export async function askLyDo(n: number, moTa: React.ReactNode): Promise<string | null> {
  const v = await ask({ title: `Loại ${n} dòng HĐ khỏi hệ thống`, ok: 'Loại khỏi hệ thống', danger: true,
    message: <><div className="mb-2">{moTa}</div><div className="text-xs text-ink-500">Dòng bị loại biến khỏi ERP: khu cần xử lý, Sẵn sàng xuất của sale, báo cáo tồn, Excel HĐ chính thức / VTHH. Nạp lại HĐ không đưa vào lại. Khôi phục được ở mục <b>Đã loại khỏi hệ thống</b>.</div></>,
    input: { label: 'Lý do', options: LY_DO, value: LY_DO[0][0], required: true } });
  if (!v) return null;
  if (v !== 'khac') return v;
  const t = await ask({ title: 'Lý do loại', input: { label: 'Ghi lý do (ít nhất 3 ký tự)', required: true }, ok: 'Loại khỏi hệ thống', danger: true });
  if (t === null) return null;
  if (t.trim().length < 3) { toast.err('Lý do ít nhất 3 ký tự'); return null; }
  return t.trim();
}

/** Lấy toàn bộ dòng chưa ghép nháp của 1 HĐ (số HĐ + ký hiệu) — không giới hạn theo trang đang xem */
export async function idsChuaGhepHd(soHd: string, kyHieu: string | null): Promise<string[]> {
  const r = await db.rpc<any>('out_items_page', { p: { mode: 'acc', f: 'chua_ghep', hd: soHd, offset: 0, limit: 500 } });
  return (r?.rows || []).filter((t: any) => (t.ky_hieu || '') === (kyHieu || '')).map((t: any) => t.id);
}

/** Khu "Đã loại khỏi hệ thống" — gom theo HĐ, khôi phục từng dòng hoặc cả HĐ */
export function DaLoai({ rev, onChanged }: { rev: number; onChanged: () => void }) {
  const a = useApp(); const { busy, run } = useAction();
  const { data } = useLoad(() => db.from<any[]>('out_items_loai').select('id,ma_hang,part,so_hd_vao,ky_hieu,stt_hd,ngay_vao,ncc,ten,dvt,sl_nhap,dg_nhap,ly_do,loai_by,loai_at')
    .order('loai_at', { asc: false }).limit(2000), [rev]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => { const m = new Map<string, any[]>();
    for (const t of data || []) { const k = `${t.so_hd_vao || '—'}|${t.ky_hieu || ''}`; if (!m.has(k)) m.set(k, []); m.get(k)!.push(t); }
    return Array.from(m.entries()).map(([k, rs]) => ({ k, rs: rs.sort((x, y) => (x.stt_hd ?? 0) - (y.stt_hd ?? 0)) })); }, [data]);
  if (!(data || []).length) return null;
  const tien = (rs: any[]) => rs.reduce((s, t) => s + Number(t.sl_nhap || 0) * Number(t.dg_nhap || 0), 0);
  const khoiPhuc = (rs: any[], moTa: string) => run(async () => {
    const ok = await ask({ title: `Khôi phục ${rs.length} dòng`, message: <>{moTa} sẽ quay lại ERP như trước khi loại (vào lại khu <b>Dòng HĐ cần kế toán xử lý</b> nếu chưa ghép nháp).</>, ok: 'Khôi phục' });
    if (!ok) return;
    const r = await db.rpc<any>('out_items_khoi_phuc', { p_ids: rs.map(t => t.id) }); onChanged(); toast.ok(`Đã khôi phục ${r.n} dòng`);
  });
  return <details className="border-t border-ink-100">
    <summary className="cursor-pointer px-4 py-2 text-xs font-semibold text-ink-500 hover:text-ink-800">Đã loại khỏi hệ thống ({(data || []).length} dòng · {groups.length} HĐ)</summary>
    <div className="divide-y divide-ink-100 pb-2">{groups.map(({ k, rs }) => { const t0 = rs[0];
      return <div key={k} className="px-4 py-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(o => ({ ...o, [k]: !o[k] }))}>
            <b>HĐ {t0.so_hd_vao || '—'}</b>{t0.ky_hieu ? ` · ${t0.ky_hieu}` : ''}{t0.ncc ? ` · ${t0.ncc}` : ''} · {fmtDate(t0.ngay_vao)} · <b>{rs.length} dòng</b> · {money(tien(rs))} {open[k] ? '▴' : '▾'}
            <div className="text-xs text-ink-500">Lý do: {Array.from(new Set(rs.map(t => t.ly_do))).join(' · ')} — {a.personName(t0.loai_by) || '—'}, {fmtDateTime(t0.loai_at)}</div></button>
          <Button size="sm" loading={busy} onClick={() => khoiPhuc(rs, `${rs.length} dòng của HĐ ${t0.so_hd_vao}`)}>↺ Khôi phục cả HĐ</Button></div>
        {open[k] && <div className="mt-1 divide-y divide-ink-100 rounded-lg bg-ink-50/60">{rs.map(t => <div key={t.id} className="flex flex-wrap items-center gap-3 px-3 py-1.5 text-xs">
          <div className="w-40 font-semibold">{t.ma_hang}<div className="font-normal text-ink-500">dòng {t.stt_hd ?? '—'}</div></div>
          <div className="min-w-[200px] flex-1"><div className="line-clamp-1" title={t.ten}>{t.ten}</div><div className="text-ink-500">{t.ly_do} — {a.personName(t.loai_by) || '—'}, {fmtDateTime(t.loai_at)}</div></div>
          <div className="w-24 text-right">SL {num(t.sl_nhap, 2)} {t.dvt}<div><Money v={t.dg_nhap} /></div></div>
          <Button size="sm" disabled={busy} onClick={() => khoiPhuc([t], `Dòng ${t.ma_hang}`)}>↺ Khôi phục</Button></div>)}</div>}
      </div>; })}</div>
  </details>;
}
