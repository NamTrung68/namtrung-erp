// Bản 80 — tờ khai hải quan: tách khung chung, nhóm file theo xe, dựng PDF; đọc .xls thật nếu có tests/fixtures/tokhai/*.xls
import test from 'node:test'; import assert from 'node:assert/strict'; import { existsSync, readdirSync, readFileSync } from 'node:fs'; import { join } from 'node:path';
import { docToKhai, parseToKhai, soTk, tachKhung, type TkPage, type ToKhai } from '../src/lib/tokhai'; import { tkPdf } from '../src/lib/tkpdf'; import { moFile, ngayXe, nhomXe, tenTkPdf, type UpFile } from '../src/lib/tkup'; import { makeZip } from '../src/lib/zip';
const u = (f: string) => new Uint8Array(readFileSync(join('public/fonts', f + '.ttf'))); const fonts = { s: u('tk-sans'), sb: u('tk-sans-b'), m: u('tk-mono'), mb: u('tk-mono-b') };
const T = (s: string, y = 10): any => [50, y, 200, 12, 's8', 0, 1, 0, s];
const tk = (so: string, dau: string, thu: number, tong: number) => ({ so_tk: so, so_tk_dau: dau, thu_tu: thu, tong_to: tong, hd_tm: 'APTLS/090', hang: [] }) as unknown as ToKhai;
const f = (name: string, dir = '', t?: ToKhai): UpFile => ({ name, dir, blob: new Blob(['x']), tk: t });

test('số kiểu tờ khai', () => { assert.equal(soTk('1.200'), 1200); assert.equal(soTk('11.101,74'), 11101.74); assert.equal(soTk('0,4303'), 0.4303); assert.equal(soTk('PCE'), null); assert.equal(soTk(''), null); });
test('tách khung: ghép lại đúng nội dung từng trang, trang khác bố cục vẽ đủ', () => {
  const L: any = [[0, 5, 100, 5]]; const pages: TkPage[] = [{ t: [T('Nhãn'), T('hàng 1', 20)], l: [[0, 4, 100, 4]] }, { t: [T('Nhãn'), T('hàng 2', 20)], l: L }, { t: [T('Nhãn'), T('hàng 3', 20)], l: L }];
  const { khung, rieng } = tachKhung(pages); assert.deepEqual(khung, { t: [T('Nhãn')], l: L }); assert.deepEqual(rieng[0], { ...pages[0], k: 1 }); assert.deepEqual(rieng[1], { t: [T('hàng 2', 20)], l: [] });
  assert.equal(tachKhung([pages[0]]).rieng[0].k, 1);
});
test('dựng PDF: đúng số trang, có phông nhúng', async () => {
  const p: TkPage = { t: [T('Tờ khai hàng hóa nhập khẩu'), [300, 10, 200, 20, 'bar22.3', 1, 1, 0, '*108917456910*'] as any, [50, 40, 60, 24, 'm7.4', 0, 0, 1, 'Một mô tả rất dài cần xuống dòng nhiều lần trong ô nhỏ'] as any], l: [[10, 30, 500, 30]] };
  const b = await tkPdf([{ dau: [p, p], khung: { t: [T('Khung')], l: [] }, trang: [{ t: [T('A', 30)], l: [] }, { t: [T('B', 30)], l: [], k: 1 }] }], 'Tờ khai', fonts); const s = Buffer.from(await b.arrayBuffer()).toString('latin1');
  assert.match(s, /^%PDF-1\.5/); assert.match(s, /\/Count 4 /); assert.match(s, /FontFile2/); assert.match(s, /%%EOF$/);
  await assert.rejects(tkPdf([], '', fonts), /Không có trang/);
});
test('nhóm file theo xe: thư mục / số tờ khai đầu / file trùng / CO lẻ', () => {
  const A = [f('a1.xls', 'T12/APTHJ090_1012', tk('1', '1', 1, 3)), f('a2.xls', 'T12/APTHJ090_1012', tk('2', '1', 2, 3)), f('CO.pdf', 'T12/APTHJ090_1012'), f('b1.xls', '', tk('9', '9', 1, 1)), f('b1 (1).xls', '', tk('9', '9', 1, 1))];
  const g = nhomXe(A); const x = g.find(n => n.ten === 'APTHJ090_1012')!, y = g.find(n => n !== x)!; assert.equal(g.length, 2); assert.deepEqual([x.to, x.tong, x.files.length], [2, 3, 3]); assert.deepEqual([y.to, y.tong, y.trung.length, y.ten], [1, 1, 1, 'APTLS/090']);
  assert.deepEqual(x.thieu, [3]); assert.deepEqual(y.thieu, []);
  const z = nhomXe([f('b.xls', '', tk('9', '9', 1, 1)), f('CO.pdf')]); assert.equal(z.length, 1); assert.equal(z[0].files.length, 2);
});
test('mở .zip: giữ thư mục bên trong, không có thư mục thì lấy tên .zip, bỏ file rác', async () => {
  const z1 = await makeZip([{ name: 'APTHJ078_0711/a.xls', data: new Blob(['1']) }, { name: '__MACOSX/x', data: new Blob(['2']) }, { name: 'APTHJ078_0711/~$a.xls', data: new Blob(['3']) }]); const z2 = await makeZip([{ name: 'b.xls', data: new Blob(['4']) }]);
  assert.deepEqual((await moFile([{ path: 'd.zip', blob: z1 }, { path: 'APTHJ080_1210.zip', blob: z2 }])).map(x => [x.dir, x.name]), [['APTHJ078_0711', 'a.xls'], ['APTHJ080_1210', 'b.xls']]);
  assert.match((await moFile([{ path: 'hong.zip', blob: new Blob(['không phải zip, chỉ là chữ thường']) }]))[0].loi!, /Không mở được/);
});
test('ngày xe trong tên, tên file gửi khách', () => {
  for (const [a, b] of [['APTHJ090_1012', '1012'], ['APTHJ079_10.11', '1011'], ['xe_1012APT', '1012'], ['Xe2012', '2012'], ['XE1711APT', '1711'], ['TK+CO APTHJ072_2310', '2310'], ['APTHJ081_1411 (1)', '1411'], ['CO + TỜ KHAI', '']]) assert.equal(ngayXe(a), b, a);
  assert.equal(tenTkPdf({ so_hd: '00001275', buyer_name: 'CÔNG TY A/B' }), 'To_khai_HD1275_CÔNG TY A B.pdf'); assert.equal(tenTkPdf({ so_hd: '00001275' }, true), 'To_khai_gop_HD1275.pdf');
});
test('file không phải tờ khai → báo lỗi rõ', () => { assert.throws(() => parseToKhai(new TextEncoder().encode('x'.repeat(600)).buffer as ArrayBuffer), /Không phải file Excel/); });
const DIR = 'tests/fixtures/tokhai'; const xls = existsSync(DIR) ? readdirSync(DIR).filter(x => /\.xlsx?$/i.test(x)) : [];
test('đọc tờ khai thật', { skip: !xls.length }, async () => {
  for (const x of xls) { const b = readFileSync(join(DIR, x)); const t = await docToKhai(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
    assert.match(t.so_tk, /^\d{12}$/); assert.equal(t.hang.length, t.so_dong); assert.equal(t.dau.length, 2); assert.ok(t.hang.every((h, i) => h.stt === i + 1 && h.sl! > 0 && h.gia! > 0 && h.ten.length > 5), x); assert.ok(t.khung.t.length > 50); assert.ok(JSON.stringify(t).length < 160000); }
});
// Bản 81: .xlsx tối thiểu kiểu Google Sheets lưu lại (không có ngắt trang) — 2 trang chung + 2 trang hàng
test('đọc tờ khai .xlsx mất ngắt trang; bảng kê hàng → không phải tờ khai', async () => {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); const enc = (s: string) => new Blob([s]);
  const book = (name: string, rows: [string, string | number][][]) => makeZip([
    { name: 'xl/workbook.xml', data: enc(`<workbook><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`) }, { name: 'xl/_rels/workbook.xml.rels', data: enc('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
    { name: 'xl/styles.xml', data: enc('<styleSheet><fonts count="1"><font><b/><sz val="8"/><name val="Courier New"/></font></fonts><borders><border><left/><right/><top style="thin"/><bottom/></border></borders><cellXfs><xf fontId="0" borderId="0"><alignment horizontal="right" wrapText="1"/></xf></cellXfs></styleSheet>') },
    { name: 'xl/worksheets/sheet1.xml', data: enc(`<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}" ht="10.5">${r.map(([c, v]) => (typeof v === 'number' ? `<c r="${c}${i + 1}" s="0"><v>${v}</v></c>` : `<c r="${c}${i + 1}" s="0" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)).join('')}</row>`).join('')}</sheetData><mergeCells><mergeCell ref="G1:J1"/></mergeCells></worksheet>`) }]);
  const hang = (n: number, ten: string): [string, string | number][][] => [[['C', '<IMP>']], [['C', `<0${n}>`]], [['C', 'Mã số hàng hóa'], ['G', '64029990']], [['C', 'Mô tả hàng hóa'], ['G', ten]], [['S', 'Số lượng (1)'], ['V', '1.200'], ['AE', 'PCE']], [['S', 'Đơn giá tính thuế'], ['V', '11,5']]];
  const b = await book('TKN', [[['C', '<IMP>']], [['C', 'Số tờ khai'], ['E', 108811694130]], [['C', 'Số tờ khai đầu tiên'], ['R', '108811680350 -'], ['V', '3'], ['W', '/'], ['X', '3']], [['C', 'Tổng số dòng hàng của tờ khai'], ['AF', '2']], [['C', '<IMP>']], [['C', 'Phần ghi chú']], ...hang(1, 'Giày A & B <mới>'), ...hang(2, 'Dép')]);
  const t = await docToKhai(await b.arrayBuffer()); assert.deepEqual([t.so_tk, t.so_tk_dau, t.thu_tu, t.tong_to, t.dau.length], ['108811694130', '108811680350', 3, 3, 2]);
  assert.deepEqual(t.hang.map(h => [h.stt, h.ten, h.sl, h.dvt, h.gia]), [[1, 'Giày A & B <mới>', 1200, 'PCE', 11.5], [2, 'Dép', 1200, 'PCE', 11.5]]);
  await assert.rejects(async () => docToKhai(await (await book('Sheet1', [[['A', 'STT'], ['B', 'Tên hàng']]])).arrayBuffer()), /Không phải tờ khai/);
});
