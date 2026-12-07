// Bản 70 — Khung nhắc quên chấm công: ngày làm việc gần đây chưa chấm đến / thiếu chấm về mà chưa có đơn → nút tạo đơn ngay.
import React from 'react';
import { Button, useLoad } from './ui';
import { db } from '../lib/sb';
import { go } from '../state';
import { fmtDate } from '../lib/format';

const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const wdOf = (d: string) => WD[new Date(d + 'T00:00:00Z').getUTCDay()];

export function AttReminder({ onPick }: { onPick?: (date: string, kind: string) => void }) {
  const { data } = useLoad(() => db.rpc<any[]>('att_reminders', {}), []);
  const rows = (data as any[]) || [];
  if (!rows.length) return null;
  const pick = (d: string, kind: string) => onPick ? onPick(d, kind) : go(`/hr/attendance?tab=req&gap=${d}&kind=${kind}`);
  return <div className="mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 sm:p-4">
    <div className="font-bold text-amber-900">⏰ Bạn còn {rows.length} ngày chưa chấm công đủ — tạo đơn để bảng công đúng</div>
    <div className="mt-2 space-y-2">{rows.map(r => <div key={r.work_date} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-[150px] font-semibold text-ink-800">{wdOf(r.work_date)}, {fmtDate(r.work_date)}</span>
      <span className="text-amber-900">{r.gap === 'thieu_ra' ? 'Quên chấm công về' : 'Chưa chấm công (vắng không đơn)'}</span>
      {r.gap === 'thieu_ra'
        ? <Button size="sm" variant="primary" onClick={() => pick(r.work_date, 'quen_cham_ra')}>Tạo đơn quên chấm về</Button>
        : <><Button size="sm" variant="primary" onClick={() => pick(r.work_date, 'quen_cham_vao')}>Có đi làm → đơn quên chấm đến</Button>
            <Button size="sm" onClick={() => go('/hr/leave')}>Nghỉ → tạo đơn nghỉ</Button></>}
    </div>)}</div>
    <div className="mt-2 text-xs text-amber-800">Không có đơn, ngày đó tính <b>vắng không phép</b> / thiếu giờ về. Nghỉ ngày đã qua: ốm đau tự tạo được, loại khác nhờ quản lý / HCNS tạo hộ.</div>
  </div>;
}
