// Chu kỳ 2 (bản 25): đối chiếu 3 nguồn ngay khi nạp HĐ chính thức APT
//   HĐ chính thức (mã hàng MISA, tên, SL, đơn giá) ──tên + SL──► dòng nháp APT (MÃ KHAI BÁO) ──đã ghép ở chu kỳ 1──► file xe (đơn, khách, sale, giá khách)
// Cùng quy tắc với SQL app.hd_ten / app.out_item_check để xem trước = kết quả lưu.
import { sim } from './doisoat';

/** Tên so khớp: thường hóa, gộp khoảng trắng, bỏ dấu câu cuối (sai số copy) */
export const hdTen = (t: any) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/[\s.,;:]+$/, '').trim();
const eq = (a: any, b: any) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.0001;

export type HdKind = 'khop' | 'gan' | 'tay' | 'chua';
export const HD_KIND: Record<HdKind, [string, string]> = { khop: ['Khớp tên + SL', 'green'], gan: ['Gần đúng — kiểm lại', 'amber'], tay: ['Kế toán chọn tay', 'blue'], chua: ['Chưa tìm thấy dòng nháp', 'red'] };
/** cach: lượt nào ghép được (hiện cho kế toán biết vì sao "gần đúng") */
export interface HdMatch { i: number; line: any | null; kind: HdKind; score: number; lech: string | null; cach?: string }

/** Đơn giá HĐ hợp lệ so với dòng nháp: giá nháp / NOTE (±0,5đ) hoặc giá đề xuất NT gửi APT (± mức làm tròn).
 *  Dùng CHUNG cho bước tìm dòng nháp và bước báo lệch (trùng SQL app.out_item_check) — bản 64. */
export const giaOk = (r: { dg_nhap: number | null }, l: any, lamTron = 100) => r.dg_nhap != null && (
  [l.gia_nhap, l.gia_note].some(g => g != null && Math.abs(Number(r.dg_nhap) - Number(g)) <= 0.5)
  || (l.gia_de_xuat != null && Math.abs(Number(r.dg_nhap) - Number(l.gia_de_xuat)) < lamTron));

/** Bản 64: tách từ (bỏ dấu, thường hóa) — "105*1.2cm" → 105 · 1 · 2cm; "E27" → e27 */
export const hdTu = (t: any) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Tên HĐ nằm trong tên nháp: tỷ lệ từ của tên HĐ có trong tên nháp (nháp dài hơn không bị trừ điểm)
 *  + đủ thông số: mọi từ có chữ số của tên HĐ (E27, 220v, 75w, 105, 2cm…) phải có trong nháp */
export function tenNamTrong(hd: any, nhap: any): { tyle: number; duTs: boolean; nTu: number } {
  const a = hdTu(hd), b = new Set(hdTu(nhap)); if (!a.length) return { tyle: 0, duTs: false, nTu: 0 };
  return { tyle: a.filter(w => b.has(w)).length / a.length, duTs: a.filter(w => /\d/.test(w)).every(w => b.has(w)), nTu: a.length };
}

/** Đối chiếu chi tiết 1 dòng HĐ ký với dòng nháp: SL, đơn giá (nháp / NOTE / đề xuất ± làm tròn), thuế suất */
export function hdCheck(r: { sl_nhap: number; dg_nhap: number | null; vat: number | null }, l: any, lamTron = 100): string | null {
  const v: string[] = [];
  if (l.sl_apt != null && !eq(r.sl_nhap, l.sl_apt)) v.push(`SL HĐ ${r.sl_nhap} ≠ nháp ${l.sl_apt}`);
  if (r.dg_nhap != null && !giaOk(r, l, lamTron)) v.push(`Đơn giá HĐ ${r.dg_nhap} ≠ nháp ${l.gia_note ?? l.gia_nhap}${l.gia_de_xuat ? ' / đề xuất ' + Math.round(l.gia_de_xuat) : ''}`);
  if (r.vat != null && l.vat != null && Math.abs(Number(r.vat) - Number(l.vat)) > 0.0001) v.push(`Thuế suất HĐ ${Math.round(r.vat * 100)}% ≠ nháp ${Math.round(Number(l.vat) * 100)}%`);
  return v.length ? v.join(' · ') : null;
}

/** Ghép từng dòng HĐ ký về dòng nháp (mỗi dòng nháp dùng 1 lần). lines = acc_lines có apt_stt; taken = id dòng nháp đã thuộc mã hàng khác;
 *  chon = kế toán chọn tay trên màn nạp (chỉ số dòng HĐ → id dòng nháp), ưu tiên trước mọi lượt tự động.
 *  Chỉ tìm DÒNG NHÁP (mã khai báo, đơn, khách, sale, giá khách) — tên xuất HĐ luôn là tên HĐ chính thức (r.ten), không lấy tên nháp. */
export function matchHd(rows: { ma_hang: string; ten: string; sl_nhap: number; dg_nhap: number | null; vat: number | null }[], lines: any[], taken = new Set<string>(), lamTron = 100,
  chon: Record<number, string> = {}): HdMatch[] {
  const used = new Set<string>(taken); const out: HdMatch[] = rows.map((_, i) => ({ i, line: null, kind: 'chua', score: 0, lech: null }));
  // lượt 0 (bản 64): kế toán chọn tay
  Object.entries(chon).forEach(([k, id]) => { const i = Number(k), l = lines.find(x => x.id === id); if (!rows[i] || !l || used.has(l.id)) return;
    used.add(l.id); out[i] = { i, line: l, kind: 'tay', score: tenNamTrong(rows[i].ten, l.ten_apt).tyle, lech: null, cach: 'kế toán chọn' }; });
  const byName = new Map<string, any[]>(); lines.forEach(l => { const k = hdTen(l.ten_apt); byName.set(k, [...(byName.get(k) || []), l]); });
  const pick = (cs: any[], r: any) => cs.filter(l => !used.has(l.id)).sort((a, b) => (eq(b.sl_apt, r.sl_nhap) ? 1 : 0) - (eq(a.sl_apt, r.sl_nhap) ? 1 : 0)
    || (Math.abs(Number(a.gia_nhap ?? 0) - Number(r.dg_nhap ?? -1)) <= 0.5 ? -1 : 1))[0];
  // lượt 1: tên trùng (sau chuẩn hóa) + cùng SL
  rows.forEach((r, i) => { const c = pick((byName.get(hdTen(r.ten)) || []).filter(l => eq(l.sl_apt, r.sl_nhap)), r); if (c) { used.add(c.id); out[i] = { i, line: c, kind: 'khop', score: 1, lech: null }; } });
  // lượt 2: tên trùng, SL lệch (vẫn ghép nhưng sẽ báo lệch)
  rows.forEach((r, i) => { if (out[i].line) return; const c = pick(byName.get(hdTen(r.ten)) || [], r); if (c) { used.add(c.id); out[i] = { i, line: c, kind: 'khop', score: 1, lech: null }; } });
  // lượt 3: tên gần đúng ≥ 92% + cùng SL (sai số copy nặng hơn)
  rows.forEach((r, i) => { if (out[i].line) return;
    let best: any = null, bs = 0; for (const l of lines) { if (used.has(l.id) || !eq(l.sl_apt, r.sl_nhap)) continue; const s = sim(r.ten, l.ten_apt); if (s > bs) { bs = s; best = l; } }
    if (best && bs >= 0.92) { used.add(best.id); out[i] = { i, line: best, kind: 'gan', score: bs, lech: null, cach: 'tên gần đúng + cùng SL' }; } });
  // lượt 4 (bản 62): APT hay viết tên HĐ chính thức gọn hơn nháp (bỏ "NSX: …", rút KT) → tên chỉ giống ~85%.
  //   Đơn giá HĐ hợp lệ (bản 64: kể cả giá đề xuất NT gửi APT — XE0511 HĐ 29: 11.650 = 12.000 ÷ 1,03) là dấu hiệu rất mạnh trong cùng 1 xe → ghép "gần đúng".
  //   a) giá hợp lệ + cùng SL + tên ≥ 60% · b) giá hợp lệ, SL lệch + tên ≥ 75% (vẫn ghép, báo lệch SL)
  ([[true, 0.6], [false, 0.75]] as const).forEach(([cungSl, nguong]) => rows.forEach((r, i) => { if (out[i].line) return;
    let best: any = null, bs = 0; for (const l of lines) { if (used.has(l.id) || !giaOk(r, l, lamTron) || (cungSl && !eq(l.sl_apt, r.sl_nhap))) continue; const s = sim(r.ten, l.ten_apt); if (s > bs) { bs = s; best = l; } }
    if (best && bs >= nguong) { used.add(best.id); out[i] = { i, line: best, kind: 'gan', score: bs, lech: null, cach: 'cùng đơn giá' + (cungSl ? ' + SL' : '') + ' · tên giống ' + Math.round(bs * 100) + '%' }; } }));
  // lượt 5 (bản 64): tên HĐ NẰM GỌN trong tên nháp (APT chỉ bớt chữ) — không bắt buộc trùng giá; giá lệch thì bước kiểm vẫn khóa.
  //   Điều kiện: tên HĐ ≥ 5 từ, ≥ 90% từ có trong nháp, đủ mọi thông số có chữ số; chỉ ghép khi DUY NHẤT 1 dòng nháp đạt
  //   (ưu tiên cùng SL; nhiều dòng cùng SL thì lọc tiếp theo giá; SL lệch thì phải đúng giá). Còn mơ hồ → để kế toán chọn.
  rows.forEach((r, i) => { if (out[i].line) return;
    const cs = lines.filter(l => !used.has(l.id)).map(l => ({ l, t: tenNamTrong(r.ten, l.ten_apt) })).filter(x => x.t.nTu >= 5 && x.t.tyle >= 0.9 && x.t.duTs);
    const sl = cs.filter(x => eq(x.l.sl_apt, r.sl_nhap)); const gia = (xs: typeof cs) => xs.filter(x => giaOk(r, x.l, lamTron));
    const one = sl.length === 1 ? sl : sl.length > 1 ? gia(sl) : gia(cs);
    if (one.length === 1) { const { l, t } = one[0]; used.add(l.id); out[i] = { i, line: l, kind: 'gan', score: t.tyle, lech: null, cach: `tên HĐ nằm trong tên nháp ${Math.round(t.tyle * 100)}%` }; } });
  out.forEach(m => { if (m.line) m.lech = hdCheck(rows[m.i], m.line, lamTron); });
  return out;
}

/** Bản 64: gợi ý tối đa n dòng nháp cho 1 dòng HĐ chưa ghép (chưa thuộc dòng khác) — điểm = max(tên nằm trong nháp, độ giống), cộng điểm cùng SL / giá */
export function goiYNhap(r: { ten: string; sl_nhap: number; dg_nhap: number | null }, lines: any[], used: Set<string>, lamTron = 100, n = 3) {
  return lines.filter(l => !used.has(l.id)).map(l => { const t = tenNamTrong(r.ten, l.ten_apt); const ten = Math.max(t.tyle, sim(r.ten, l.ten_apt));
    const cungSl = eq(l.sl_apt, r.sl_nhap), dungGia = giaOk(r, l, lamTron);
    return { line: l, ten, cungSl, dungGia, duTs: t.duTs, diem: ten + (cungSl ? 0.3 : 0) + (dungGia ? 0.2 : 0) }; })
    .filter(x => x.ten >= 0.4).sort((a, b) => b.diem - a.diem).slice(0, n);
}

/** Chọn xe khớp nhiều tên nhất với file HĐ */
export function bestTruck(rows: { ten: string }[], linesByTruck: Map<string, any[]>): string | null {
  const names = new Set(rows.map(r => hdTen(r.ten))); let best: string | null = null, bn = 0;
  linesByTruck.forEach((ls, id) => { const n = ls.filter(l => names.has(hdTen(l.ten_apt))).length; if (n > bn) { bn = n; best = id; } });
  return best;
}
