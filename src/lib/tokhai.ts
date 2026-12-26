// Bản 80 — Tờ khai hải quan nhập khẩu (VNACCS, file .xls APT gửi): đọc thông tin + tách từng trang để cắt theo hóa đơn.
// Mẫu cố định: 2 trang chung, sau đó mỗi mặt hàng 1 trang. Mỗi trang lưu thành "nét vẽ" (chữ + đường kẻ, đơn vị pt trên khổ A4);
// phần giống nhau của các trang hàng (nhãn, đường kẻ) lưu 1 lần ở `khung` cho nhẹ. PDF dựng lại ở tkpdf.ts.
import { cellKey, readXls, readXlsxBook, type XlsBook, type XlsSheet } from './xls';
import { unzip } from './xlsx';

/** Chữ: [x, y, rộng, cao, phông, ngang 0 trái · 1 giữa · 2 phải, dọc 0 trên · 1 giữa · 2 dưới, xuống dòng 0/1, nội dung] — phông: s|m (thường|đều nét) + b? + cỡ, hoặc "bar<cỡ>" */
export type TkText = [number, number, number, number, string, number, number, number, string];
export type TkLine = [number, number, number, number];
/** k = 1: trang vẽ đủ, không dùng khung chung (dòng cao / thấp khác các trang còn lại) */
export interface TkPage { t: TkText[]; l: TkLine[]; k?: 1 }
export interface TkHang { stt: number; hs: string; ten: string; sl: number | null; dvt: string; gia: number | null; trang: TkPage }
export interface ToKhai { so_tk: string; so_tk_dau: string; thu_tu: number; tong_to: number; ngay_dk: string | null; hai_quan: string; mst_nk: string; nguoi_nk: string; hd_tm: string; luong: string; so_dong: number; dau: TkPage[]; khung: TkPage; hang: TkHang[] }
export const A4 = { w: 595.28, h: 841.89 };

const r1 = (x: number) => Math.round(x * 10) / 10;
const show = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v.normalize('NFC'));
/** "1.200,5" → 1200.5 (kiểu số trên tờ khai) */
export const soTk = (v: string | number | null | undefined): number | null => { if (typeof v === 'number') return v; const s = String(v ?? '').trim(); if (!/^-?[\d.]+(,\d+)?$/.test(s)) return null; return Number(s.replace(/\./g, '').replace(',', '.')); };

function pageOf(b: XlsBook, s: XlsSheet, from: number, to: number, merges: Map<number, [number, number, number, number]>, covered: Set<number>): TkPage {
  const k0 = s.scale / 100; const X = [0]; for (let c = 0; c < s.ncols; c++) X.push(X[c] + s.colW[c] * 7 * 0.75);
  const Y = [0]; for (let r = from; r < to; r++) Y.push(Y[r - from] + (s.rowH.get(r) ?? s.defRowH));
  // cột cuối có chữ / kẻ → bề rộng vùng in
  let maxC = 0; const used: [number, number, any][] = [];
  for (let r = from; r < to; r++) for (let c = 0; c < s.ncols; c++) { const x = s.cells.get(cellKey(r, c)); if (!x) continue; const f = b.xfs[x.xf]; const txt = show(x.v);
    if (txt.trim() || (f && (f.t || f.b || f.l || f.r))) { used.push([r, c, x]); const m = merges.get(cellKey(r, c)); maxC = Math.max(maxC, m && txt.trim() ? m[3] : c); } }
  const W = X[Math.min(maxC + 1, X.length - 1)], H = Y[Y.length - 1]; const k = Math.min(k0, (A4.w - 12) / W, (A4.h - 14) / H);
  const ox = (A4.w - W * k) / 2, oy = 7.2; const px = (c: number) => ox + X[Math.min(c, X.length - 1)] * k, py = (r: number) => oy + Y[Math.min(r, to) - from] * k;
  const t: TkText[] = []; const hs = new Set<string>(), vs = new Set<string>();
  const full = (r: number, c: number) => { const x = s.cells.get(cellKey(r, c)); return covered.has(cellKey(r, c)) || !!(x && show(x.v).trim()); };
  for (const [r, c, x] of used) {
    const f = b.xfs[x.xf]; if (!f) continue;
    if (f.t) hs.add(r + ':' + c); if (f.b) hs.add(r + 1 + ':' + c); if (f.l) vs.add(c + ':' + r); if (f.r) vs.add(c + 1 + ':' + r);
    const txt = show(x.v).replace(/\s+$/, ''); if (!txt.trim()) continue;
    if (covered.has(cellKey(r, c)) && !merges.has(cellKey(r, c))) continue;   // ô bị che trong vùng gộp
    const m = merges.get(cellKey(r, c)); const r2 = m ? m[1] + 1 : r + 1; let c1 = c, c2 = m ? m[3] + 1 : c + 1;
    const fo = b.fonts[f.font] || b.fonts[0]; const hor = f.hor === 2 || f.hor === 6 ? 1 : f.hor === 3 ? 2 : f.hor === 0 && typeof x.v === 'number' ? 2 : 0;
    // như Excel: chữ 1 dòng được tràn sang ô trống bên cạnh
    if (!f.wrap && hor === 0) while (c2 <= maxC && !full(r, c2)) c2++;
    if (!f.wrap && hor === 2) while (c1 > 0 && !full(r, c1 - 1)) c1--;
    const bar = /3 of 9|code ?39|barcode/i.test(fo.name); const mono = /courier|mono|consol/i.test(fo.name);
    if (bar) { c1 = c; c2 = maxC + 1; }
    const font = bar ? 'bar' + r1(fo.size * k) : (mono ? 'm' : 's') + (fo.bold ? 'b' : '') + r1(fo.size * k);
    t.push([r1(px(c1)), r1(py(r)), r1(px(c2) - px(c1)), r1(py(r2) - py(r)), font, hor, f.ver === 0 ? 0 : f.ver === 2 ? 2 : 1, f.wrap ? 1 : 0, txt]);
  }
  // nối các đoạn kẻ liền nhau
  const l: TkLine[] = [];
  const join = (set: Set<string>, mk: (a: number, i: number, j: number) => TkLine) => { const g = new Map<number, number[]>(); set.forEach(z => { const [a, i] = z.split(':').map(Number); g.set(a, [...(g.get(a) || []), i]); });
    [...g.keys()].sort((a, z) => a - z).forEach(a => { const v = g.get(a)!.sort((x, y) => x - y); let i = v[0], j = v[0]; for (const n of [...v.slice(1), NaN]) { if (n === j + 1) { j = n; continue; } l.push(mk(a, i, j + 1)); i = j = n; } }); };
  join(hs, (r, i, j) => [r1(px(i)), r1(py(r)), r1(px(j)), r1(py(r))]); join(vs, (c, i, j) => [r1(px(c)), r1(py(i)), r1(px(c)), r1(py(j))]);
  return { t, l };
}

/** Phần chung của các trang cùng bố cục (nhãn, đường kẻ) và phần riêng từng trang */
export function tachKhung(pages: TkPage[]): { khung: TkPage; rieng: TkPage[] } {
  const J = JSON.stringify; const nhom = new Map<string, number[]>(); pages.forEach((p, i) => { const k = J(p.l); nhom.set(k, [...(nhom.get(k) || []), i]); });
  const dong = [...nhom.values()].sort((x, y) => y.length - x.length)[0] || []; const khung: TkPage = { t: [], l: [] };
  if (dong.length < 2) return { khung, rieng: pages.map(p => ({ ...p, k: 1 })) };
  let ct = new Set(pages[dong[0]].t.map(x => J(x))); for (const i of dong.slice(1)) { const q = new Set(pages[i].t.map(x => J(x))); ct = new Set([...ct].filter(x => q.has(x))); }
  khung.t = [...ct].map(x => JSON.parse(x)); khung.l = pages[dong[0]].l; const trong = new Set(dong);
  return { khung, rieng: pages.map((p, i) => (trong.has(i) ? { t: p.t.filter(x => !ct.has(J(x))), l: [] } : { ...p, k: 1 })) };
}

/** Đọc tờ khai .xls hoặc .xlsx (nhận theo nội dung file, không theo đuôi) */
export async function docToKhai(buf: ArrayBuffer): Promise<ToKhai> {
  const u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return parseToKhai(u[0] === 0x50 && u[1] === 0x4b ? readXlsxBook(await unzip(buf)) : buf);
}
export class KhongPhaiToKhai extends Error {}
export function parseToKhai(src: ArrayBuffer | XlsBook): ToKhai {
  const b = src instanceof ArrayBuffer ? readXls(src) : src;
  const s = b.sheets.find(x => x.name.trim().toUpperCase() === 'TKN') || b.sheets.find(x => { for (const c of x.cells.values()) if (typeof c.v === 'string' && /Tờ khai hàng hóa nhập khẩu/i.test(c.v.normalize('NFC'))) return true; return false; });
  if (!s || !s.nrows) throw new KhongPhaiToKhai('Không phải tờ khai nhập khẩu');
  const merges = new Map<number, [number, number, number, number]>(); const covered = new Set<number>();
  for (const m of s.merges) { merges.set(cellKey(m[0], m[2]), m); for (let r = m[0]; r <= m[1]; r++) for (let c = m[2]; c <= m[3]; c++) covered.add(cellKey(r, c)); }
  // Mỗi trang tờ khai mở đầu bằng <IMP>; dùng dấu này trước (file lưu lại bằng Google Sheets mất điểm ngắt trang), không có thì theo ngắt trang
  const imp: number[] = []; for (let r = 0; r < s.nrows; r++) for (let c = 0; c < 6; c++) if (String(s.cells.get(cellKey(r, c))?.v ?? '').trim() === '<IMP>') { imp.push(r); break; }
  const cuts = [0, ...(imp.length > 1 ? imp : s.breaks).filter(x => x > 0 && x < s.nrows).sort((x, y) => x - y), s.nrows].filter((x, i, a) => i === 0 || x !== a[i - 1]);
  /** Ô có nhãn → các giá trị bên phải cùng dòng */
  const right = (from: number, to: number, nhan: string): (string | number)[] | null => { for (let r = from; r < to; r++) for (let c = 0; c < s.ncols; c++) { const v = s.cells.get(cellKey(r, c))?.v; if (typeof v !== 'string' || v.normalize('NFC').trim() !== nhan) continue;
    const o: (string | number)[] = []; for (let z = c + 1; z < s.ncols; z++) { const y = s.cells.get(cellKey(r, z))?.v; if (y !== null && y !== undefined && String(y).trim() !== '') o.push(typeof y === 'string' ? y.normalize('NFC').trim() : y); } return o; } return null; };
  const p1 = [0, cuts[1]] as const; const g = (n: string, i = 0) => show(right(p1[0], p1[1], n)?.[i]);
  const so_tk = g('Số tờ khai').replace(/\D/g, ''); if (!/^\d{11,13}$/.test(so_tk)) throw new Error('Không đọc được số tờ khai');
  const dau = right(p1[0], p1[1], 'Số tờ khai đầu tiên') || []; const so = dau.map(x => show(x)).join(' ').match(/(\d{11,13})?\D*?(\d+)?\s*\/\s*(\d+)/);
  const nd = g('Ngày đăng ký').match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
  const hang: TkHang[] = []; const pages: TkPage[] = []; const chung: TkPage[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, z] = [cuts[i], cuts[i + 1]]; let stt = 0;
    for (let r = a; r < z && !stt; r++) for (let c = 0; c < 6; c++) { const m = String(s.cells.get(cellKey(r, c))?.v ?? '').trim().match(/^<(\d+)>$/); if (m) { stt = Number(m[1]); break; } }
    const pg = pageOf(b, s, a, z, merges, covered);
    if (!stt) { if (!hang.length && pg.t.length) chung.push(pg); continue; }
    const v = (n: string, j = 0) => right(a, z, n)?.[j]; const ten = show(v('Mô tả hàng hóa')); const hs = show(v('Mã số hàng hóa'));
    if (!ten || !/^\d{4,10}$/.test(hs)) continue;                                  // trang mẫu trống
    const dv = show(v('Số lượng (1)', 1)); hang.push({ stt, hs, ten, sl: soTk(v('Số lượng (1)')), dvt: soTk(dv) === null ? dv : '', gia: soTk(v('Đơn giá tính thuế')), trang: pg }); pages.push(pg);
  }
  if (!hang.length) throw new Error('Tờ khai không có dòng hàng nào');
  const so_dong = soTk(right(p1[0], p1[1], 'Tổng số dòng hàng của tờ khai')?.[0]) || hang.length;
  if (so_dong !== hang.length) throw new Error(`Tờ khai ghi ${so_dong} dòng hàng nhưng chỉ đọc được ${hang.length} dòng — file có thể bị thiếu trang`);
  const { khung, rieng } = tachKhung(pages); hang.forEach((h, i) => { h.trang = rieng[i]; });
  return { so_tk, so_tk_dau: so?.[1] || so_tk, thu_tu: Number(so?.[2] || 1), tong_to: Number(so?.[3] || 1), ngay_dk: nd ? `${nd[3]}-${nd[2]}-${nd[1]}T${nd[4] || '00:00:00'}+07:00` : null,
    hai_quan: g('Tên cơ quan Hải quan tiếp nhận tờ khai'), mst_nk: g('Mã'), nguoi_nk: g('Tên'), hd_tm: g('Số hóa đơn').replace(/^A\s*-\s*/, ''), luong: g('Mã phân loại kiểm tra'), so_dong, dau: chung, khung, hang };
}
