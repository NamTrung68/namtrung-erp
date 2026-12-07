// Bản 65 — Zalo Bot: hạn mức tin / tháng, giờ yên lặng (khớp app.zalo_send_after phía CSDL), nhãn loại tin
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zaloKindLabel, zaloQuietAt, zaloQuota } from '../src/lib/zalo';

test('hạn mức tin / tháng: màu cảnh báo', () => {
  assert.equal(zaloQuota(100, 2800).color, 'green');
  assert.equal(zaloQuota(2300, 2800).color, 'amber');   // 82%
  assert.equal(zaloQuota(2700, 2800).color, 'red');     // 96%
  assert.equal(zaloQuota(5000, 2800).pct, 100);
  assert.equal(zaloQuota(10, undefined).text.includes('2.800'), true);   // mặc định 2.800
});

test('giờ yên lặng qua đêm 21h–7h', () => {
  const q = { on: true, from: 21, to: 7 };
  assert.equal(zaloQuietAt(q, 22), true); assert.equal(zaloQuietAt(q, 3), true);
  assert.equal(zaloQuietAt(q, 7), false); assert.equal(zaloQuietAt(q, 20), false);
  assert.equal(zaloQuietAt({ ...q, on: false }, 23), false);
});

test('giờ yên lặng trong ngày 12h–13h, và từ = đến thì không áp dụng', () => {
  assert.equal(zaloQuietAt({ on: true, from: 12, to: 13 }, 12), true);
  assert.equal(zaloQuietAt({ on: true, from: 12, to: 13 }, 13), false);
  assert.equal(zaloQuietAt({ on: true, from: 8, to: 8 }, 8), false);
});

test('nhãn loại tin', () => {
  assert.match(zaloKindLabel('acc'), /Hóa đơn/);
  assert.equal(zaloKindLabel('reply'), 'Bot trả lời');
  assert.equal(zaloKindLabel('la_lam'), 'la_lam');
});

import { customerFileName, isMobileDevice, shareMode } from '../src/lib/zalo';
test('tên file gửi khách không lộ mã phiếu / sale', () => {
  assert.equal(customerFileName({ kind: 'nhap', version: 1, mst: '0101234567' }), 'HoaDonNhap_0101234567.pdf');
  assert.equal(customerFileName({ kind: 'nhap', version: 3, mst: '0101234567-001' }), 'HoaDonNhap_v3_0101234567-001.pdf');
  assert.equal(customerFileName({ kind: 'ky', so_hd: '0000123', mst: '0101234567' }), 'HoaDon_0000123_0101234567.pdf');
  assert.equal(customerFileName({ kind: 'nhap', mst: null }), 'HoaDonNhap.pdf');
});
const PH = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
test('nhận diện điện thoại / máy tính (Bản 68)', () => {
  assert.equal(isMobileDevice({ userAgent: PH }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari' }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', maxTouchPoints: 5 }), true);   // iPad
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', maxTouchPoints: 0 }), false);
  assert.equal(isMobileDevice({ userAgent: WIN }), false);
  assert.equal(isMobileDevice({ userAgent: WIN, userAgentData: { mobile: false } }), false);
  assert.equal(isMobileDevice(null), false);
});
test('cách gửi theo khả năng máy', () => {
  const f = { name: 'x.pdf' } as any;
  // Máy tính Windows có navigator.share nhưng bảng chia sẻ không có Zalo → luôn dùng luồng chép dán
  assert.equal(shareMode({ userAgent: WIN, share: 1, canShare: () => true }, f, 'chào'), 'manual');
  assert.equal(shareMode({ userAgent: PH, share: 1, canShare: () => true }, f, 'chào'), 'files_text');
  assert.equal(shareMode({ userAgent: PH, share: 1, canShare: (d: any) => !d.text }, f, 'chào'), 'files');
  assert.equal(shareMode({ userAgent: PH, share: 1, canShare: () => false }, f, 'chào'), 'manual');
  assert.equal(shareMode({}, f, 'chào'), 'manual');
  assert.equal(shareMode({ userAgent: PH, share: 1, canShare: () => true }, null, 'chào'), 'manual');
});
