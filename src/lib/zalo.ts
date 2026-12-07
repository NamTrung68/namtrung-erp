// Bản 65 — Zalo Bot: nhận thông báo ERP qua Zalo. Mọi lời gọi Zalo đi qua hàm máy chủ "zalo"; trình duyệt không thấy token bot.
import { accessToken } from './sb';

export type ZaloMode = 'off' | 'test' | 'live';
export interface ZaloCfg {
  mode?: ZaloMode; testers?: string[]; kinds?: string[]; quiet?: { on?: boolean; from?: number; to?: number };
  cap?: number; skip_read?: boolean; app_url?: string;
  fwd?: { nhap?: boolean; ky?: boolean; days?: number; tpl_nhap?: string; tpl_ky?: string };
  bot?: { id?: string; name?: string; webhook?: boolean; can_join_groups?: boolean | null; checked_at?: string };
}
export const zaloCfgOf = (settings: any): ZaloCfg => settings?.zalo || {};

export const ZALO_MODES: [ZaloMode, string, string][] = [
  ['off', 'Tắt', 'Không gửi gì (vẫn cho nhân viên liên kết Zalo và gửi thử cho chính mình).'],
  ['test', 'Thử nghiệm', 'Mọi tin chuyển hết cho người thử, ghi rõ "chạy thật sẽ gửi cho ai". Sale / nhóm KHÔNG nhận gì.'],
  ['live', 'Chạy thật', 'Gửi đúng người nhận đã liên kết và nhóm đã bật.'],
];

/** Loại thông báo ERP có thể chuyển sang Zalo (theo cột kind của thông báo) */
export const ZALO_KINDS: [string, string][] = [
  ['acc', 'Hóa đơn – kế toán (có nháp, đã ký, nhắc xử lý)'], ['approval', 'Đơn từ: chờ duyệt / kết quả duyệt'], ['quote', 'Báo giá: duyệt giá, kết quả'],
  ['support', 'Gọi hỗ trợ'], ['ticket', 'Ticket'], ['customer', 'Khách hàng'], ['chuyen_phat', 'Chuyển phát'], ['attendance', 'Chấm công'],
  ['leave', 'Nghỉ phép'], ['hr', 'Nhân sự'], ['payroll', 'Lương'], ['report', 'Báo cáo'], ['birthday', 'Sinh nhật'], ['system', 'Hệ thống'],
];
export const zaloKindLabel = (k: string) => ZALO_KINDS.find(x => x[0] === k)?.[1] || ({ reply: 'Bot trả lời', test: 'Tin thử', fwd_nhap: 'Chuyển tiếp khách: HĐ nháp', fwd_ky: 'Chuyển tiếp khách: HĐ đã ký' } as any)[k] || k;

export const ZALO_STATUS: Record<string, [string, string]> = {
  cho: ['Chờ gửi', 'amber'], dang_gui: ['Đang gửi', 'blue'], da_gui: ['Đã gửi', 'green'], loi: ['Lỗi', 'red'], bo_qua: ['Bỏ qua', 'gray'],
};

/** Mức dùng hạn mức tin / tháng: màu cảnh báo khi ≥ 80% */
export function zaloQuota(sent: number, cap?: number): { pct: number; color: 'green' | 'amber' | 'red'; text: string } {
  const c = Math.max(1, Number(cap) || 2800); const pct = Math.min(100, Math.round(sent / c * 100));
  return { pct, color: pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'green', text: `${sent.toLocaleString('vi-VN')} / ${c.toLocaleString('vi-VN')} tin (${pct}%)` };
}

/** Giờ yên lặng có đang áp dụng ở giờ h (0–23) không — khớp app.zalo_send_after phía CSDL */
export function zaloQuietAt(q: ZaloCfg['quiet'], h: number): boolean {
  if (!q?.on) return false; const f = Number(q.from ?? 21), t = Number(q.to ?? 7);
  if (f === t) return false;
  return f > t ? h >= f || h < t : h >= f && h < t;
}

export async function zaloCall<T = any>(action: 'check' | 'setup' | 'unhook'): Promise<T> {
  const c = window.NT_CONFIG; if (!c?.supabaseUrl) throw new Error('Chưa cấu hình Supabase');
  let r: Response;
  try {
    r = await fetch(c.supabaseUrl + '/functions/v1/zalo', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: c.supabaseAnonKey, Authorization: 'Bearer ' + (await accessToken()) },
      body: JSON.stringify({ action }) });
  } catch { throw new Error('Không kết nối được máy chủ — kiểm tra mạng'); }
  if (r.status === 404) throw new Error('Hàm máy chủ "zalo" chưa được triển khai trên Supabase (xem hướng dẫn bước 1)');
  let j: any = null; try { j = await r.json(); } catch { /* */ }
  if (!j) throw new Error(`Máy chủ trả lỗi ${r.status}`);
  if (!j.ok) throw new Error(j.error || 'Lỗi Zalo');
  return j as T;
}

/** Ô thay thế dùng trong mẫu tin gửi khách (Bản 66) */
export const ZALO_FWD_VARS: [string, string][] = [
  ['{ten_kh}', 'Tên bên mua'], ['{mst}', 'MST'], ['{tong}', 'Tổng tiền thanh toán'], ['{link}', 'Link xem / tải PDF'], ['{so_ngay}', 'Số ngày link còn xem được'],
  ['{cong_ty}', 'Tên ngắn công ty'], ['{so_hd}', 'Số HĐ (đã ký)'], ['{ngay_hd}', 'Ngày HĐ (đã ký)'], ['{xem_hd}', 'Dòng file / link: gửi kèm PDF → "📎 File PDF … gửi kèm"; tin bot → link xem PDF'], ['{ban_cap_nhat}', 'Dòng "Bản cập nhật lần N" (nháp v2 trở đi)'], ['{ma_phieu}', 'Mã phiếu ERP (nội bộ — không nên đưa khách)'],
];

/** Bản 67: tên file PDF gửi khách — không lộ mã phiếu / tên sale như tên file lưu nội bộ. VD: HoaDonNhap_v2_0101234567.pdf · HoaDon_0000123_0101234567.pdf */
export function customerFileName(p: { kind: string; version?: number; mst?: string | null; so_hd?: string | null }): string {
  const mst = String(p.mst || '').replace(/[^0-9-]/g, '');
  const parts = p.kind === 'ky' ? ['HoaDon', String(p.so_hd || '').replace(/[^\w-]/g, ''), mst] : ['HoaDonNhap', (p.version || 1) > 1 ? 'v' + p.version : '', mst];
  return parts.filter(Boolean).join('_') + '.pdf';
}

/** Cách gửi khả dụng trên máy này: chia sẻ file + chữ / chỉ file (chữ dán từ bộ nhớ tạm) / máy tính: tải file + chép chữ */
/** Điện thoại / máy tính bảng? (Bản 68) — máy tính dùng luồng chép ảnh + lời nhắn, vì Zalo PC / Zalo Web không có trong bảng chia sẻ của Windows */
export function isMobileDevice(nav: any): boolean {
  if (!nav) return false;
  if (nav.userAgentData && typeof nav.userAgentData.mobile === 'boolean' && nav.userAgentData.mobile) return true;
  const ua = String(nav.userAgent || '');
  if (/Android|iPhone|iPad|iPod|Mobi/i.test(ua)) return true;
  return /Macintosh/.test(ua) && Number(nav.maxTouchPoints) > 1;   // iPad đời mới giả làm Mac
}

export function shareMode(nav: any, file: File | null, text: string): 'files_text' | 'files' | 'manual' {
  if (!file || !nav?.share || !nav?.canShare || !isMobileDevice(nav)) return 'manual';
  try { if (nav.canShare({ files: [file], text })) return 'files_text'; if (nav.canShare({ files: [file] })) return 'files'; } catch { /* */ }
  return 'manual';
}
