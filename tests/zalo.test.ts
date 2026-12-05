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
