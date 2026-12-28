import test from 'node:test';
import assert from 'node:assert/strict';
import { COT_HANG, COT_RA, dongRa, dungBang } from '../src/lib/sohd';

test('sổ hóa đơn: bảng HĐ xuất tách từng dòng hàng, dòng tổng khớp', () => {
  const v = { id: 'x', so_hd: '2430', code: 'XHD1', ngay: '2026-12-27', status: 'da_ky', buyer_name: 'A', tax_code: '01', sale_id: 's', dong: [{ ma: 'M1', ten: 'Túi', sl: '10', dg: '1000', tien: '10000', thue: '800', vat: '0.08', dg_nhap: '970', hd: '327' }, { ma: 'M2', ten: 'Kệ', sl: '2', dg: '500', tien: '1000', thue: '80', vat: '0.08', dg_nhap: '480', hd: '276' }] };
  const b = dungBang(COT_RA, dongRa([v], () => 'Sale 1')); const j = (h: string) => b[0].indexOf(h);
  assert.equal(b.length, 4); assert.equal(b[1][j('Số HĐ')], '2430'); assert.equal(b[2][j('Tên hàng')], 'Kệ'); assert.equal(b[1][j('Sale')], 'Sale 1');
  assert.equal(b[3][0], 'TỔNG CỘNG'); assert.equal(b[3][j('Doanh số bán')], 11000); assert.equal(b[3][j('Tổng thanh toán')], 11880); assert.equal(b[3][j('Tiền giá nhập')], 10660); assert.equal(b[3][j('Số lượng')], '');
});
test('sổ hóa đơn: bảng nhập xuất tồn cộng tiền, không cộng số lượng khác đơn vị', () => {
  const b = dungBang(COT_HANG, [{ ma_hang: 'M1', part: 2, ten: 'Túi', dau: '5', t_dau: '50', nhap: '10', t_nhap: '100', xuat: '3', t_xuat: '30', cuoi: '12', t_cuoi: '120', phieu: [{ so: '9', st: 'da_ky', sl: '3' }, { code: 'XHD2', st: 'cho_nhap', sl: '1' }] }]);
  const t = b[2], j = (h: string) => b[0].indexOf(h);
  assert.equal(b[1][0], 'M1 (phần 2)'); assert.equal(t[j('Tiền tồn đầu')] + t[j('Tiền nhập')] - t[j('Tiền xuất (giá nhập)')], t[j('Tiền tồn cuối')]); assert.equal(t[j('SL nhập')], ''); assert.equal(b[1][j('HĐ xuất')], 'HĐ 9 (đã ký, SL 3); XHD2 (chờ nháp, SL 1)');
});
