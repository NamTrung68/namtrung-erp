// Bản 86 — Excel của Sổ hóa đơn (Nhập – Xuất – Tồn). Mỗi hàm nhận kết quả so_hd (đủ dòng theo bộ lọc) → bảng + dòng tổng.
import { writeXlsx } from './xlsx';

const n = (v: any) => (v === null || v === undefined || v === '' ? '' : Number(v));
type Cot = [string, (r: any) => any, ('int' | 'pct' | 'plain' | 'sum' | null)?];
/** Dựng bảng: cột 'sum' = số tiền có cộng tổng cuối bảng */
export function dungBang(cots: Cot[], rows: any[]): any[][] {
  const body = rows.map(r => cots.map(c => c[1](r) ?? ''));
  const tong = cots.map((c, j) => c[2] === 'sum' ? body.reduce((x, r) => x + (Number(r[j]) || 0), 0) : j === 0 ? 'TỔNG CỘNG' : '');
  return [cots.map(c => c[0]), ...body, tong];
}
const ghi = (ten: string, sheet: string, cots: Cot[], rows: any[]) => writeXlsx(ten, dungBang(cots, rows), sheet, true,
  { fmt: Object.fromEntries(cots.map((c, j) => [j, c[2] === 'sum' ? 'int' : c[2]]).filter(x => x[1])) as any });
const PST: Record<string, string> = { soan: 'đang soạn', cho_duyet_gia: 'chờ duyệt giá', cho_nhap: 'chờ nháp', da_nhap: 'có nháp', tra_sua: 'trả sửa', xac_nhan_ky: 'chờ ký', da_ky: 'đã ký' };

export const COT_HANG: Cot[] = [['Mã hàng', r => r.ma_hang + (r.part > 1 ? ` (phần ${r.part})` : '')], ['Tên hàng', r => r.ten], ['ĐVT', r => r.dvt], ['Mã đơn', r => r.md], ['Khách', r => r.khach || r.username], ['Sale', r => r.sale],
  ['Số HĐ nhập', r => r.hd], ['Ký hiệu', r => r.ky_hieu], ['Ngày HĐ nhập', r => r.ngay_vao], ['Nhà cung cấp', r => r.ncc], ['Xe hàng', r => r.xe], ['Thuế suất', r => n(r.vat), 'pct'], ['Đơn giá nhập', r => n(r.dg_nhap), 'int'],
  ['SL tồn đầu', r => n(r.dau)], ['Tiền tồn đầu', r => n(r.t_dau), 'sum'], ['SL nhập', r => n(r.nhap)], ['Tiền nhập', r => n(r.t_nhap), 'sum'], ['SL xuất', r => n(r.xuat)], ['Tiền xuất (giá nhập)', r => n(r.t_xuat), 'sum'],
  ['SL tồn cuối', r => n(r.cuoi)], ['Tiền tồn cuối', r => n(r.t_cuoi), 'sum'], ['SL đã lên phiếu, chưa ký', r => n(r.dang)], ['SL chưa xuất', r => n(r.con)], ['Tiền chưa xuất', r => n(r.t_con), 'sum'],
  ['Doanh số trong kỳ', r => n(r.tien_ban), 'sum'], ['Thuế ra trong kỳ', r => n(r.thue_ban), 'sum'], ['HĐ xuất', r => (r.phieu || []).map((x: any) => `${x.so ? 'HĐ ' + x.so : x.code} (${x.tt === 'sau' ? 'sau kỳ, ' : ''}${PST[x.st] || x.st}, SL ${Number(x.sl)})`).join('; ')]];
export const xuatHang = (r: any, ky: string) => ghi('So_nhap_xuat_ton_' + ky, 'Nhap Xuat Ton', COT_HANG, r.rows);

export const xuatVao = (r: any, ky: string) => ghi('HD_nhap_vao_' + ky, 'HD nhap', [['Số HĐ', x => x.hd], ['Ký hiệu', x => x.ky_hieu], ['Ngày HĐ', x => x.ngay], ['Nhà cung cấp', x => x.ncc], ['Xe hàng', x => x.xe], ['Số dòng', x => n(x.n), 'sum'],
  ['Tiền hàng', x => n(x.tien), 'sum'], ['Tiền thuế', x => n(x.thue), 'sum'], ['Dòng đã xuất hết', x => n(x.het), 'sum'], ['Dòng còn tồn', x => n(x.con), 'sum'], ['Tiền đã lên phiếu, chưa ký', x => n(x.t_dang), 'sum'], ['Tiền chưa xuất', x => n(x.t_con), 'sum']], r.rows);

/** Mỗi dòng hàng 1 dòng, thứ tự cột gần với sổ chi tiết bán hàng để dò với MISA */
export const COT_RA: Cot[] = [['Ngày HĐ', d => d.v.ngay], ['Số HĐ', d => d.v.so_hd || ''], ['Mã phiếu ERP', d => d.v.code], ['Trạng thái', d => PST[d.v.status] || d.v.status], ['Tên khách hàng', d => d.v.buyer_name], ['MST', d => d.v.tax_code], ['Mã hàng', d => d.ma], ['Tên hàng', d => d.ten], ['ĐVT', d => d.dvt],
  ['Số lượng', d => n(d.sl)], ['Đơn giá', d => n(d.dg), 'int'], ['Doanh số bán', d => n(d.tien), 'sum'], ['Thuế suất', d => n(d.vat), 'pct'], ['Thuế GTGT', d => n(d.thue), 'sum'], ['Tổng thanh toán', d => Number(d.tien) + Number(d.thue), 'sum'],
  ['Đơn giá nhập', d => n(d.dg_nhap), 'int'], ['Tiền giá nhập', d => Math.round(Number(d.sl) * Number(d.dg_nhap || 0)), 'sum'], ['Số HĐ nhập', d => d.hd], ['Ngày HĐ nhập', d => d.ngay_vao], ['Xe hàng', d => d.xe], ['Mã đơn', d => d.md], ['Sale', d => d.sale]];
export const dongRa = (rows: any[], ten: (id: string) => string) => rows.flatMap(v => (v.dong || []).map((d: any) => ({ ...d, v, sale: ten(v.sale_id) || '' })));
export const xuatRa = (r: any, ky: string, ten: (id: string) => string) => ghi('HD_xuat_ra_' + ky, 'HD xuat', COT_RA, dongRa(r.rows, ten));

export const xuatXe = (r: any, ky: string) => ghi('Theo_xe_hang_' + ky, 'Xe hang', [['Xe hàng', x => x.xe], ['Ngày xe', x => x.ngay], ['Dòng nháp APT', x => n(x.n), 'sum'], ['Số HĐ nhập', x => x.hds], ['Dòng có HĐ', x => n(x.co_hd), 'sum'], ['Tiền nhập', x => n(x.tien), 'sum'],
  ['Dòng xuất hết', x => n(x.het), 'sum'], ['Dòng còn tồn', x => n(x.con), 'sum'], ['Tiền chưa xuất', x => n(x.t_con), 'sum'], ['Dòng thiếu HĐ nhập', x => n(x.thieu), 'sum'], ['Dòng chờ hợp quy', x => n(x.hop_quy), 'sum'], ['Dòng APT xuất thẳng', x => n(x.thang), 'sum']], r.rows);
