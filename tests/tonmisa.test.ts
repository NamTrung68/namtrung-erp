import test from 'node:test';
import assert from 'node:assert/strict';
import { bangMauMisa, cong, docTonMisa, doiChieu, gopErp, kyTu, phieuKy, soO } from '../src/lib/tonmisa';

// Đúng bố cục file "Tổng hợp tồn kho" MISA (tiêu đề dòng 4–5, dòng lọc trống, dòng Tổng cộng)
const K = 'Kho hàng hóa';
const dong = (ma: string, ten: string, dvt: string, ...v: any[]) => [K, ma, ten, dvt, ...v];
const FILE = (rows: any[][], tong: any[]) => [['TỔNG HỢP TỒN KHO'], ['Kho: Kho hàng hóa, Năm 2026'], [], ['Tên kho', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Đầu kỳ', null, 'Nhập kho', null, 'Xuất kho', null, 'Cuối kỳ'],
  [null, null, null, null, 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị'], [], ...rows, ['Tổng cộng', null, null, null, ...tong]];
const _ = null;
const ROWS = [dong('HH1-1-2026', 'Lọ đựng hoa acrylic', 'Cái', _, _, 250, 2910000, _, _, 250, 2910000), dong('MD2-1-276 ', 'Giày bốt trẻ em', 'Đôi', _, _, 120, 11184480, 120, 11184480, _, _),
  dong('MD3-1-276', 'Tai nghe không dây', 'Bộ', 50, 500000, _, _, _, _, 50, 500000), dong('HH9-2369-LC', 'Áo ngực nữ vải dệt kim', 'Chiếc', _, _, 2, 83030, _, _, 2, 83030), dong('HH8-1-LC', 'Quần lót nữ', 'Cái', _, _, 1900, 13828200, 1500, 10917000, 400, 2911200)];
const e = (ma: string, ten: string, nhap: number, dg: number, xuat: number, dau = 0) => ({ ma_hang: ma, ten, dvt: 'Cái', hd: '1', xe: 'X', dau, nhap, xuat, cuoi: dau + nhap - xuat, t_dau: dau * dg, t_nhap: nhap * dg, t_xuat: xuat * dg, t_cuoi: (dau + nhap - xuat) * dg, phieu: xuat ? [{ id: ma, so: '2430', ngay: '2026-12-27', sl: xuat, st: 'da_ky' }] : [] });

test('đọc file tồn kho MISA: kỳ, cột, dòng tổng, mã có khoảng trắng', () => {
  const f = docTonMisa(FILE(ROWS, [50, 500000, 2272, 28005710, 1620, 22101480, 702, 6404230]));
  assert.deepEqual(f.ky, { tu: '2026-01-01', den: '2026-12-31' }); assert.equal(f.rows.length, 5); assert.equal(f.rows[1].ma, 'MD2-1-276'); assert.deepEqual(f.rows[4].sl, { dau: 0, nhap: 1900, xuat: 1500, cuoi: 400 }); assert.equal(f.tong!.gt.nhap, 28005710); assert.deepEqual(f.canhBao, []);
});
test('cảnh báo: thiếu dòng so với Tổng cộng, giá trị MISA không cân', () => {
  assert.match(docTonMisa(FILE(ROWS.slice(1), [50, 500000, 2272, 28005710, 1620, 22101480, 702, 6404230])).canhBao[0], /Tổng cộng/);
  assert.match(docTonMisa(FILE([dong('A1', 'Hàng', 'Cái', _, _, 10, 1000, 5, 400, 5, 500)], [0, 0, 10, 1000, 5, 400, 5, 500])).canhBao[0], /1 mã.*chênh cộng lại 100 đ/);
});
test('file sai loại → báo rõ', () => { assert.throws(() => docTonMisa([['a', 'b']]), /Mã hàng/); assert.throws(() => docTonMisa([['Mã hàng', 'Tên hàng', 'Đầu kỳ']]), /nhóm cột|Số lượng/); });
test('kỳ báo cáo và số dạng chữ', () => {
  assert.deepEqual(kyTu('Kho: A, Tháng 2 năm 2026'), { tu: '2026-02-01', den: '2026-02-28' }); assert.deepEqual(kyTu('Từ ngày 01/12/2026 đến ngày 28/12/2026'), { tu: '2026-12-01', den: '2026-12-28' }); assert.deepEqual(kyTu('Quý IV năm 2026'), { tu: '2026-10-01', den: '2026-12-31' }); assert.equal(kyTu('TỔNG HỢP TỒN KHO'), null);
  assert.equal(soO('1.234.567,5'), 1234567.5); assert.equal(soO('(1.200)'), -1200); assert.equal(soO('12.5'), 12.5); assert.equal(soO(null), 0);
});
test('đối chiếu từng mã', () => {
  const erp = gopErp([e('HH1-1-2026', 'Lọ đựng hoa acrylic', 250, 11640, 250), e('MD2-1-276', 'Giày bốt trẻ em', 120, 93204, 120), e('MD3-1-276', 'Tai nghe', 50, 10000, 0), e('HH9-1-2369', 'Áo ngực nữ, vải dệt kim', 2, 41515, 2), e('MD7-1-1', 'Chỉ ERP có', 5, 10, 0)]);
  const kq = doiChieu(docTonMisa(FILE(ROWS, Array(8).fill(0))).rows, erp); const l = Object.fromEntries(kq.map(r => [r.ma, r.loai]));
  assert.deepEqual(l, { 'HH1-1-2026': 'chua_xuat', 'MD2-1-276': 'khop', 'MD3-1-276': 'khop', 'HH9-2369-LC': 'khac_ma', 'HH8-1-LC': 'chi_misa', 'MD7-1-1': 'chi_erp' }); // MD3: MISA để đầu kỳ, ERP ghi nhập → vẫn khớp
  assert.equal(kq.find(r => r.loai === 'khac_ma')!.ma2, 'HH9-1-2369'); assert.equal(kq[0].ma, 'HH1-1-2026'); assert.equal(phieuKy(kq[0].e), 'HĐ 2430 (27/12/2026, SL 250)'); assert.equal(cong(kq.map(r => r.m)).cuoi, 6404230);
});
test('lệch nhập, xuất thừa, lệch tiền; 1 mã nhiều phần thì cộng lại', () => {
  const m = docTonMisa(FILE([dong('A', 'a', 'c', _, _, 10, 100, _, _, 10, 100), dong('B', 'b', 'c', _, _, 10, 100, 5, 50, 5, 50), dong('C', 'c', 'c', _, _, 10, 150, _, _, 10, 150), dong('D', 'd', 'c', _, _, 10, 100, _, _, 10, 100)], Array(8).fill(0))).rows;
  const l = Object.fromEntries(doiChieu(m, gopErp([e('A', 'a', 9, 10, 0), e('B', 'b', 10, 10, 0), e('C', 'c', 10, 10, 0), e('D', 'd', 4, 10, 0), e('D', 'd', 6, 10, 0)])).map(r => [r.ma, r.loai])); assert.deepEqual(l, { A: 'lech_vao', B: 'xuat_thua', C: 'lech_tien', D: 'khop' });
});
test('xuất theo mẫu MISA rồi đọc lại: khớp 100%', () => {
  const erp = gopErp([e('HH1', 'Lọ', 250, 11640, 50, 3), e('MD2', 'Giày', 120, 93204, 120)]); const b = bangMauMisa(erp, 'Năm 2026'); assert.equal(b[3].length, 12); assert.equal(b[5][1], 'HH1');
  const f = docTonMisa(b); assert.deepEqual(f.canhBao, []); assert.ok(doiChieu(f.rows, erp).every(r => r.loai === 'khop'));
});

test('số lượng khớp nhưng tiền tồn còn (MISA chưa tính giá xuất) và tồn cũ không tính là lệch', () => {
  const m = docTonMisa(FILE([dong('A', 'a', 'c', _, _, 10, 100000, 10, _, _, 100000), dong('B', 'b', 'c', 5, 500, _, _, _, _, 5, 500), dong('C', 'c', 'c', _, _, 2, 20, _, _, 2, 20), dong('D', 'd', 'c', _, _, 10, 100000, 10, 99500, _, 500)], Array(8).fill(0))).rows;
  const l = Object.fromEntries(doiChieu(m, gopErp([e('A', 'a', 10, 10000, 10), e('D', 'd', 10, 10000, 10)])).map(r => [r.ma, r.loai]));
  assert.deepEqual(l, { A: 'chua_tinh_gia', B: 'misa_cu', C: 'chi_misa', D: 'khop' }); // D: lệch 500 đ do làm tròn → vẫn khớp
});

test('giữ từng dòng ERP để sửa giá nhập: id, giá, đã lên phiếu chưa', () => {
  const g = gopErp([{ ...e('A', 'a', 10, 100, 0), id: 'i1', dg_nhap: 100 }, { ...e('B', 'b', 10, 100, 5), id: 'i2', dg_nhap: 100 }]);
  assert.deepEqual(g.map(x => x.dong), [[{ id: 'i1', gia: 100, coPhieu: false }], [{ id: 'i2', gia: 100, coPhieu: true }]]);
});
