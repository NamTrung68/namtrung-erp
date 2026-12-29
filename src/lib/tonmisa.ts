// Bản 87 — Đối chiếu "Tổng hợp tồn kho" xuất từ MISA với Sổ hóa đơn ERP, theo MÃ HÀNG (mã hàng hệ thống tự sinh = mã VTHH trên MISA).
// File chỉ đọc trên trình duyệt để so, không ghi vào ERP hay MISA.
import { norm } from './sohd-norm';
import { cellKey, readXls } from './xls';
import { readTable, writeXlsx } from './xlsx';

export interface So4 { dau: number; nhap: number; xuat: number; cuoi: number }
export interface DongTon { ma: string; ten: string; dvt: string; sl: So4; gt: So4 }
export interface FileTon { rows: DongTon[]; ky: { tu: string; den: string } | null; tieuDe: string; tong: { sl: So4; gt: So4 } | null; canhBao: string[] }
const K4 = ['dau', 'nhap', 'xuat', 'cuoi'] as const; type K = typeof K4[number];
const so0 = (): So4 => ({ dau: 0, nhap: 0, xuat: 0, cuoi: 0 });
export const maKey = (s: any) => String(s ?? '').toUpperCase().replace(/\s+/g, '');
/** Số trong ô: số thật, hoặc chữ kiểu "1.234.567,5" / "(1.234)" */
export function soO(v: any): number {
  if (typeof v === 'number') return v; let s = String(v ?? '').trim(); if (!s) return 0;
  const am = /^\(.*\)$/.test(s) || s.startsWith('-'); s = s.replace(/[()\s-]/g, '');
  s = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  const n = Number(s); return Number.isFinite(n) ? (am ? -n : n) : 0;
}
const p2 = (n: number) => String(n).padStart(2, '0'); const cuoiTh = (y: number, m: number) => `${y}-${p2(m)}-${p2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
/** "Kho: Kho hàng hóa, Năm 2026" · "Tháng 12 năm 2026" · "Quý 4 năm 2026" · "Từ ngày 01/12/2026 đến ngày 28/12/2026" */
export function kyTu(s: string): { tu: string; den: string } | null {
  const d = [...String(s).matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map(m => `${m[3]}-${p2(+m[2])}-${p2(+m[1])}`); if (d.length >= 2) return { tu: d[0], den: d[1] };
  const t = norm(s); let m = t.match(/thang (\d{1,2}) nam (\d{4})/); if (m && +m[1] >= 1 && +m[1] <= 12) return { tu: `${m[2]}-${p2(+m[1])}-01`, den: cuoiTh(+m[2], +m[1]) };
  m = t.match(/quy (\d|iv|i{1,3}) nam (\d{4})/); if (m) { const q = ({ i: 1, ii: 2, iii: 3, iv: 4 } as any)[m[1]] || +m[1]; if (q >= 1 && q <= 4) return { tu: `${m[2]}-${p2(q * 3 - 2)}-01`, den: cuoiTh(+m[2], q * 3) }; }
  m = t.match(/nam (\d{4})/); return m ? { tu: `${m[1]}-01-01`, den: `${m[1]}-12-31` } : null;
}

/** Đọc bảng "Tổng hợp tồn kho": tự tìm dòng tiêu đề và 4 nhóm cột Đầu kỳ / Nhập kho / Xuất kho / Cuối kỳ */
export function docTonMisa(bang: any[][]): FileTon {
  const h = bang.findIndex(r => { const c = (r || []).map(norm); return c.includes('ma hang') && c.some(x => x.startsWith('ten hang')); });
  if (h < 0) throw new Error('Không thấy cột "Mã hàng" và "Tên hàng" — anh chọn báo cáo Tổng hợp tồn kho xuất từ MISA');
  const hd = Array.from(bang[h], norm); const cMa = hd.indexOf('ma hang'), cTen = hd.findIndex(x => x.startsWith('ten hang')), cDvt = hd.findIndex(x => x === 'dvt' || x.startsWith('don vi'));
  const nhom = {} as Record<K, number>; hd.forEach((x, j) => { const k: K | null = x.startsWith('dau ky') ? 'dau' : /^nhap\b/.test(x) ? 'nhap' : /^xuat\b/.test(x) ? 'xuat' : x.startsWith('cuoi ky') ? 'cuoi' : null; if (k && nhom[k] === undefined) nhom[k] = j; });
  const con = Array.from(bang[h + 1] || [], norm); const cot = {} as Record<K, { sl: number; gt: number }>; const moc = Object.values(nhom).sort((a, b) => a - b);
  for (const k of K4) { if (nhom[k] === undefined) throw new Error('File thiếu nhóm cột ' + { dau: 'Đầu kỳ', nhap: 'Nhập kho', xuat: 'Xuất kho', cuoi: 'Cuối kỳ' }[k]);
    const het = moc.find(x => x > nhom[k]) ?? Math.max(con.length, nhom[k] + 2); const tim = (t: string) => { for (let j = nhom[k]; j < het; j++) if ((con[j] || '').startsWith(t)) return j; return -1; };
    cot[k] = { sl: tim('so luong'), gt: tim('gia tri') }; if (cot[k].sl < 0 || cot[k].gt < 0) throw new Error('File cần đủ cột Số lượng và Giá trị ở cả 4 nhóm Đầu kỳ, Nhập kho, Xuất kho, Cuối kỳ'); }
  const lay = (r: any[]) => { const sl = so0(), gt = so0(); for (const k of K4) { sl[k] = soO(r[cot[k].sl]); gt[k] = soO(r[cot[k].gt]); } return { sl, gt }; };
  const m = new Map<string, DongTon>(); let tong: FileTon['tong'] = null; const canhBao: string[] = [];
  for (const r of bang.slice(h + 2)) {
    if (!r?.length) continue; const ma = maKey(r[cMa]); if (!ma) { if (r.slice(0, cTen + 1).some(x => /^tong cong/.test(norm(x)))) tong = lay(r); continue; }
    const v = lay(r); const c = m.get(ma); if (!c) m.set(ma, { ma, ten: String(r[cTen] ?? '').trim(), dvt: cDvt < 0 ? '' : String(r[cDvt] ?? '').trim(), ...v }); else for (const k of K4) { c.sl[k] += v.sl[k]; c.gt[k] += v.gt[k]; } // nhiều kho → cộng lại
  }
  const rows = Array.from(m.values()); if (!rows.length) throw new Error('File không có dòng hàng nào');
  if (tong) { const lech = K4.filter(k => Math.abs(rows.reduce((x, r) => x + r.gt[k], 0) - tong!.gt[k]) > 1 || Math.abs(rows.reduce((x, r) => x + r.sl[k], 0) - tong!.sl[k]) > 0.01); if (lech.length) canhBao.push('Cộng các dòng không bằng dòng Tổng cộng của file — file có thể bị xóa bớt dòng'); }
  const cd = rows.reduce((x, r) => x + r.gt.dau + r.gt.nhap - r.gt.xuat - r.gt.cuoi, 0); const nCd = rows.filter(r => Math.abs(r.gt.dau + r.gt.nhap - r.gt.xuat - r.gt.cuoi) > 1).length;
  if (nCd) canhBao.push(`Trên chính MISA, ${nCd} mã có giá trị đầu kỳ + nhập − xuất khác cuối kỳ (chênh cộng lại ${Math.round(cd).toLocaleString('vi-VN')} đ) — thường do chưa chạy tính giá xuất kho`);
  const dau = bang.slice(0, h).flat().filter(x => typeof x === 'string' && x.trim()); return { rows, tong, canhBao, tieuDe: dau.join(' · '), ky: dau.map(kyTu).find(Boolean) || null };
}
/** Đọc file .xlsx / .xls / .csv thành bảng */
export async function docFile(f: File): Promise<any[][]> {
  const u = new Uint8Array(await f.slice(0, 4).arrayBuffer()); if (!(u[0] === 0xd0 && u[1] === 0xcf)) return readTable(f);
  const s = readXls(await f.arrayBuffer()).sheets[0]; const out: any[][] = []; if (!s) return out;
  for (let i = 0; i < s.nrows; i++) out.push(Array.from({ length: s.ncols }, (_, j) => s.cells.get(cellKey(i, j))?.v ?? null)); return out;
}

export type Loai = 'chua_xuat' | 'xuat_thua' | 'lech_vao' | 'lech_tien' | 'khac_ma' | 'chua_tinh_gia' | 'chi_erp' | 'chi_misa' | 'khop' | 'misa_cu';
/** [tên nhóm, màu, nghĩa là gì, việc cần làm] — thứ tự khai báo = thứ tự hiện và sắp xếp */
export const LOAI: Record<Loai, [string, string, string, string]> = {
  xuat_thua: ['MISA xuất nhiều hơn', 'red', 'MISA đã xuất kho nhiều hơn số HĐ đã ký trên ERP — ERP vẫn tưởng còn hàng', 'Làm ngay, tạm không xuất HĐ cho các mã này: mở sổ chi tiết trên MISA xem chứng từ xuất / số HĐ, rồi ghi nhận HĐ đó trên ERP'],
  chua_xuat: ['MISA chưa xuất kho đủ', 'red', 'ERP đã ký HĐ, MISA chưa ghi xuất hoặc ghi thiếu số lượng', 'Kế toán ghi phiếu xuất kho trên MISA cho các số HĐ ở cột cuối'],
  lech_vao: ['Lệch SL nhập', 'red', 'Đầu kỳ + nhập của MISA khác ERP', 'Đối chiếu số lượng trên HĐ đầu vào, sửa bên nhập sai'],
  lech_tien: ['Lệch giá trị nhập', 'amber', 'Số lượng bằng nhau nhưng tiền nhập khác', 'Mở HĐ đầu vào xem đơn giá đúng, sửa bên sai (MISA hoặc ERP)'],
  khac_ma: ['Nghi cùng hàng, khác mã', 'amber', 'Cùng tên hàng và số lượng nhập nhưng 2 bên dùng 2 mã', 'Thống nhất 1 mã hàng ở cả 2 bên'],
  chi_erp: ['Chỉ có trên ERP', 'purple', 'ERP có, file MISA không có mã này', 'Kế toán xem đã nhập kho trên MISA chưa (hàng mới về), hoặc MISA đang dùng mã khác'],
  chi_misa: ['MISA có phát sinh, ERP không có', 'purple', 'Trong kỳ MISA có nhập / xuất mã này nhưng ERP không có', 'Xem hàng này có cần theo dõi trên ERP không; nếu cần thì nạp HĐ đầu vào vào ERP'],
  chua_tinh_gia: ['MISA chưa đúng tiền tồn', 'amber', 'Số lượng khớp nhưng tiền tồn khác — thường do MISA chưa tính giá xuất kho', 'Kế toán chạy “Tính giá xuất kho” trên MISA, xuất lại file rồi nạp lại'],
  khop: ['Khớp', 'green', 'Số lượng nhập, xuất, tồn và tiền nhập, tiền tồn đều bằng nhau', 'Không phải làm gì'],
  misa_cu: ['Tồn cũ chỉ có trên MISA', 'gray', 'Không có trên ERP, trong kỳ không nhập, không xuất', 'Không phải làm gì nếu đúng là hàng cũ anh không đưa lên ERP'],
};
/** 3 kết luận: đã yên tâm · cần xử lý · ngoài phạm vi so */
export const CAN_XU_LY = (Object.keys(LOAI) as Loai[]).filter(k => k !== 'khop' && k !== 'misa_cu');
export interface KetQua { ma: string; ma2?: string; ten: string; dvt: string; m: DongTon | null; e: (DongTon & { phieu: any[]; hd: string; xe: string; dong?: { id: string; gia: number; coPhieu: boolean }[] }) | null; loai: Loai }
/** Gộp dòng so_hd (xem hàng) theo mã hàng */
export function gopErp(rows: any[]): NonNullable<KetQua['e']>[] {
  const m = new Map<string, NonNullable<KetQua['e']>>(); const n = (v: any) => Number(v) || 0;
  for (const r of rows) { const ma = maKey(r.ma_hang); const c = m.get(ma) || { ma, ten: r.ten || '', dvt: r.dvt || '', sl: so0(), gt: so0(), phieu: [], hd: r.hd || '', xe: r.xe || '', dong: [] };
    for (const k of K4) { c.sl[k] += n(r[k]); c.gt[k] += n(r['t_' + k]); } c.phieu.push(...(r.phieu || [])); if (r.id) c.dong!.push({ id: r.id, gia: n(r.dg_nhap), coPhieu: !!r.phieu?.length }); m.set(ma, c); }
  return Array.from(m.values());
}
/** So từng mã. "Vào" = đầu kỳ + nhập (hàng năm trước: MISA để ở đầu kỳ, ERP có thể ghi là nhập) nên so tổng vào, rồi so xuất. */
export function doiChieu(misa: DongTon[], erp: NonNullable<KetQua['e']>[]): KetQua[] {
  const E = new Map(erp.map(e => [e.ma, e])); const out: KetQua[] = []; const le: DongTon[] = [];
  for (const m of misa) { const e = E.get(m.ma); if (!e) { le.push(m); continue; } E.delete(m.ma); out.push({ ma: m.ma, ten: e.ten || m.ten, dvt: e.dvt || m.dvt, m, e, loai: xep(m, e) }); }
  // ghép nghi khác mã: cùng tên (bỏ dấu, ký tự lạ) + cùng tổng vào, mỗi bên đúng 1 mã
  const khoa = (d: DongTon) => norm(d.ten).replace(/ /g, '') + '|' + Math.round((d.sl.dau + d.sl.nhap) * 1000); const dem = (ds: DongTon[]) => { const c = new Map<string, DongTon[]>(); ds.forEach(d => { if (norm(d.ten).length < 8) return; const k = khoa(d); c.set(k, [...(c.get(k) || []), d]); }); return c; };
  const ce = dem(Array.from(E.values())), cm = dem(le);
  for (const m of le) { const k = khoa(m), x = cm.get(k), y = ce.get(k); if (x?.length === 1 && y?.length === 1) { const e = E.get(y[0].ma)!; E.delete(e.ma); out.push({ ma: m.ma, ma2: e.ma, ten: m.ten, dvt: m.dvt, m, e, loai: 'khac_ma' }); } else out.push({ ma: m.ma, ten: m.ten, dvt: m.dvt, m, e: null, loai: Math.abs(m.sl.nhap) + Math.abs(m.sl.xuat) + Math.abs(m.gt.nhap) + Math.abs(m.gt.xuat) > 0.001 ? 'chi_misa' : 'misa_cu' }); }
  E.forEach(e => out.push({ ma: e.ma, ten: e.ten, dvt: e.dvt, m: null, e, loai: 'chi_erp' }));
  const tt = Object.keys(LOAI); const lon = (r: KetQua) => Math.abs((r.m?.gt.cuoi || 0) - (r.e?.gt.cuoi || 0)); return out.sort((a, b) => tt.indexOf(a.loai) - tt.indexOf(b.loai) || lon(b) - lon(a) || a.ma.localeCompare(b.ma));
}
function xep(m: DongTon, e: DongTon): Loai {
  const E = 0.001; if (Math.abs(m.sl.dau + m.sl.nhap - e.sl.dau - e.sl.nhap) > E) return 'lech_vao';
  if (e.sl.xuat - m.sl.xuat > E) return 'chua_xuat'; if (m.sl.xuat - e.sl.xuat > E) return 'xuat_thua';
  if (Math.abs(m.gt.dau + m.gt.nhap - e.gt.dau - e.gt.nhap) > 10) return 'lech_tien';
  return Math.abs(m.gt.cuoi - e.gt.cuoi) > 1000 ? 'chua_tinh_gia' : 'khop'; // chừa 1.000 đ cho làm tròn giá xuất
}
export const cong = (ds: ({ gt: So4 } | null)[]): So4 => ds.reduce((x, d) => { if (d) for (const k of K4) x[k] += d.gt[k]; return x; }, so0());
export const phieuKy = (e: KetQua['e']) => (e?.phieu || []).filter(p => (p.tt ? p.tt === 'ky' : p.st === 'da_ky')).map(p => (p.so ? 'HĐ ' + p.so : p.code) + (p.ngay ? ` (${String(p.ngay).split('-').reverse().join('/')}, SL ${Number(p.sl)})` : '')).join('; ');

export const xuatDoiChieu = (rows: KetQua[], ten: string) => writeXlsx(ten, [['Kết quả', 'Việc cần làm', 'Mã hàng MISA', 'Mã hàng ERP', 'Tên hàng', 'ĐVT', 'SL vào MISA', 'SL vào ERP', 'SL xuất MISA', 'SL xuất ERP (đã ký)', 'SL tồn MISA', 'SL tồn ERP', 'Chênh SL tồn (MISA − ERP)', 'Giá trị vào MISA', 'Giá trị vào ERP', 'Giá trị tồn MISA', 'Giá trị tồn ERP', 'Chênh giá trị tồn', 'HĐ đã ký trên ERP', 'HĐ nhập', 'Xe hàng'],
  ...rows.map(r => { const m = r.m, e = r.e; const v = (x: DongTon | null, f: 'sl' | 'gt') => x ? x[f].dau + x[f].nhap : ''; return [LOAI[r.loai][0], LOAI[r.loai][3], m?.ma || '', e?.ma || '', r.ten, r.dvt, v(m, 'sl'), v(e, 'sl'), m?.sl.xuat ?? '', e?.sl.xuat ?? '', m?.sl.cuoi ?? '', e?.sl.cuoi ?? '', (m?.sl.cuoi || 0) - (e?.sl.cuoi || 0), v(m, 'gt'), v(e, 'gt'), m?.gt.cuoi ?? '', e?.gt.cuoi ?? '', (m?.gt.cuoi || 0) - (e?.gt.cuoi || 0), phieuKy(e), e?.hd || '', e?.xe || '']; })],
  'Doi chieu', true, { fmt: Object.fromEntries([13, 14, 15, 16, 17].map(j => [j, 'int'])) as any });

/** Tồn kho ERP theo đúng bố cục báo cáo "Tổng hợp tồn kho" của MISA (12 cột A–L) */
export function bangMauMisa(erp: DongTon[], ky: string): any[][] {
  const o = (v: number) => (Math.abs(v) < 0.00005 ? '' : v); const d = [...erp].sort((a, b) => a.ma.localeCompare(b.ma)); const s = (f: 'sl' | 'gt', k: K) => d.reduce((x, r) => x + r[f][k], 0);
  return [['TỔNG HỢP TỒN KHO'], [`Kho: Kho hàng hóa, ${ky}`], [], ['Tên kho', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Đầu kỳ', '', 'Nhập kho', '', 'Xuất kho', '', 'Cuối kỳ', ''], ['', '', '', '', ...K4.flatMap(() => ['Số lượng', 'Giá trị'])],
    ...d.map(r => ['Kho hàng hóa', r.ma, r.ten, r.dvt, ...K4.flatMap(k => [o(r.sl[k]), o(r.gt[k])])]), ['Tổng cộng', '', '', '', ...K4.flatMap(k => [s('sl', k), s('gt', k)])]];
}
export const xuatMauMisa = (rows: any[], ky: string, ten: string) => writeXlsx(ten, bangMauMisa(gopErp(rows), ky), 'Tong hop ton kho', true, { headerRow: 4 });
