// Bản 78: file mẫu HĐ tồn — cột O = Tên sale, cột P = Username khách; file mẫu cũ (đảo 2 cột) vẫn đọc đúng theo tiêu đề
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TPL_HD_TON } from '../src/lib/mau';
import { parseSoXuat } from '../src/lib/xuathd';

const COT = (chu: string) => chu.charCodeAt(0) - 65;

test('mẫu HĐ tồn: N = Mã đơn hàng, O = Tên sale, P = Username khách', () => {
  assert.equal(TPL_HD_TON[0][COT('N')], 'Mã đơn hàng'); assert.equal(TPL_HD_TON[0][COT('O')], 'Tên sale'); assert.equal(TPL_HD_TON[0][COT('P')], 'Username khách');
  const { rows } = parseSoXuat(TPL_HD_TON);
  assert.deepEqual(rows.map(r => [r.md, r.nvkd, r.username]), [['MD2638', 'Lê Thị Minh Khơi', 'manhhuynh'], ['MD2638', 'Lê Thị Minh Khơi', '']]);
});

test('file theo mẫu cũ (O = Username, P = Tên sale) vẫn nạp đúng', () => {
  const cu = TPL_HD_TON.map((r, i) => { const x = [...r]; [x[COT('O')], x[COT('P')]] = [i ? x[COT('P')] : 'Username', x[COT('O')]]; return x; });
  assert.deepEqual(parseSoXuat(cu).rows.map(r => [r.nvkd, r.username]), [['Lê Thị Minh Khơi', 'manhhuynh'], ['Lê Thị Minh Khơi', '']]);
});
