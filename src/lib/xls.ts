// Bản 80 — Đọc file Excel đời cũ (.xls, BIFF8) kèm định dạng in: phông, căn lề, viền, gộp ô, độ rộng cột, cao dòng, ngắt trang.
// Chỉ đủ dùng cho tờ khai hải quan VNACCS (không đọc công thức phức tạp, ảnh, biểu đồ).

export interface XlsFont { name: string; size: number; bold: boolean }
export interface XlsXf { font: number; hor: number; ver: number; wrap: boolean; l: boolean; r: boolean; t: boolean; b: boolean }
export interface XlsCell { v: string | number | null; xf: number }
export interface XlsSheet { name: string; nrows: number; ncols: number; cells: Map<number, XlsCell>; merges: [number, number, number, number][]; colW: number[]; rowH: Map<number, number>; defRowH: number; breaks: number[]; scale: number }
export interface XlsBook { sheets: XlsSheet[]; fonts: XlsFont[]; xfs: XlsXf[] }
export const cellKey = (r: number, c: number) => r * 256 + c;

/** Lấy luồng Workbook trong tệp OLE2 */
function oleStream(u8: Uint8Array, names: string[]): Uint8Array {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < 512 || dv.getUint32(0) !== 0xd0cf11e0) throw new Error('Không phải file Excel .xls');
  const ss = 1 << dv.getUint16(30, true), mss = 1 << dv.getUint16(32, true);
  const off = (s: number) => 512 + s * ss - (ss === 4096 ? 512 - 4096 : 0);
  const per = ss / 4, fatSecs: number[] = [];
  for (let i = 0; i < 109; i++) { const s = dv.getInt32(76 + i * 4, true); if (s >= 0) fatSecs.push(s); }
  let dif = dv.getInt32(68, true);
  for (let n = dv.getUint32(72, true); n > 0 && dif >= 0; n--) { for (let i = 0; i < per - 1; i++) { const s = dv.getInt32(off(dif) + i * 4, true); if (s >= 0) fatSecs.push(s); } dif = dv.getInt32(off(dif) + (per - 1) * 4, true); }
  const fat: number[] = []; for (const s of fatSecs) for (let i = 0; i < per; i++) { const p = off(s) + i * 4; fat.push(p + 4 <= u8.length ? dv.getInt32(p, true) : -1); }
  const chain = (s: number) => { const parts: Uint8Array[] = []; let g = 0; while (s >= 0 && g++ < fat.length + 1) { parts.push(u8.subarray(off(s), off(s) + ss)); s = fat[s]; } return concat(parts); };
  const dir = chain(dv.getInt32(48, true)); const dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  let root = { start: -1 }, hit: { start: number; size: number } | null = null;
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const nl = dd.getUint16(p + 64, true); let nm = ''; for (let i = 0; i < nl / 2 - 1; i++) nm += String.fromCharCode(dd.getUint16(p + i * 2, true));
    const e = { start: dd.getInt32(p + 116, true), size: dd.getUint32(p + 120, true) };
    if (dir[p + 66] === 5) root = e; else if (names.includes(nm)) hit = e;
  }
  if (!hit) throw new Error('File .xls không có bảng tính');
  if (hit.size >= dv.getUint32(56, true)) return chain(hit.start).subarray(0, hit.size);
  const mini = chain(root.start); const mf = chain(dv.getInt32(60, true)); const md = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
  const parts: Uint8Array[] = []; let s = hit.start, g = 0; while (s >= 0 && g++ < mf.length) { parts.push(mini.subarray(s * mss, s * mss + mss)); s = md.getInt32(s * 4, true); }
  return concat(parts).subarray(0, hit.size);
}
function concat(a: Uint8Array[]): Uint8Array { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }

/** Bảng chuỗi dùng chung: 1 chuỗi có thể bị cắt ngang giữa các bản ghi CONTINUE (mỗi đoạn mới có 1 byte báo kiểu ký tự) */
function readSst(segs: Uint8Array[]): string[] {
  let k = 0, p = 0;
  const fix = () => { while (k < segs.length && p >= segs[k].length) { p -= segs[k].length; k++; } };
  const u8 = () => { fix(); if (k >= segs.length) throw new Error('File .xls bị cắt cụt'); return segs[k][p++]; };
  const u16 = () => u8() | (u8() << 8); const u32 = () => (u16() | (u16() << 16)) >>> 0;
  u32(); const n = u32(); const out: string[] = [];
  for (let i = 0; i < n; i++) {
    let cch = u16(); const fl = u8(); let wide = !!(fl & 1); const rt = fl & 8 ? u16() : 0; const ext = fl & 4 ? u32() : 0;
    const cs: string[] = [];
    while (cch > 0) {
      if (p >= segs[k].length) { k++; p = 0; if (k >= segs.length) throw new Error('File .xls bị cắt cụt'); wide = !!(segs[k][p++] & 1); }
      const s = segs[k]; const m = Math.min(cch, wide ? (s.length - p) >> 1 : s.length - p);
      for (let j = 0; j < m; j++) { cs.push(String.fromCharCode(wide ? s[p] | (s[p + 1] << 8) : s[p])); p += wide ? 2 : 1; }
      cch -= m; if (!m) p = s.length;
    }
    p += rt * 4 + ext; fix(); out.push(cs.join(''));
  }
  return out;
}
const rk = (v: number) => { const d = new DataView(new ArrayBuffer(8)); let x: number; if (v & 2) x = v >> 2; else { d.setInt32(4, v & ~3, true); x = d.getFloat64(0, true); } return v & 1 ? x / 100 : x; };

export function readXls(buf: ArrayBuffer): XlsBook {
  const w = oleStream(new Uint8Array(buf), ['Workbook', 'Book']); const dv = new DataView(w.buffer, w.byteOffset, w.byteLength);
  const fonts: XlsFont[] = [], xfs: XlsXf[] = [], sheets: XlsSheet[] = [], pos: number[] = []; let sst: string[] = [];
  const str = (p: number, n: number, wide: boolean) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(wide ? dv.getUint16(p + i * 2, true) : w[p + i]); return s; };
  if (dv.getUint16(0, true) !== 0x809 || dv.getUint16(4, true) !== 0x600) throw new Error('Chỉ đọc được file .xls của Excel 97–2003 trở lên');
  // phần chung
  for (let p = 0; p + 4 <= w.length;) {
    const t = dv.getUint16(p, true), l = dv.getUint16(p + 2, true), q = p + 4; p = q + l;
    if (t === 0x0a) break;
    if (t === 0x2f) throw new Error('File .xls có đặt mật khẩu');
    if (t === 0x85) { pos.push(dv.getUint32(q, true)); sheets.push({ name: str(q + 8, w[q + 6], !!(w[q + 7] & 1)), nrows: 0, ncols: 0, cells: new Map(), merges: [], colW: [], rowH: new Map(), defRowH: 12.75, breaks: [], scale: 100 }); }
    else if (t === 0x31) { if (fonts.length === 4) fonts.push(fonts[3]); fonts.push({ size: dv.getUint16(q, true) / 20, bold: dv.getUint16(q + 6, true) >= 600, name: str(q + 16, w[q + 14], !!(w[q + 15] & 1)) }); }   // chỉ số phông 4 bị bỏ trống theo chuẩn BIFF
    else if (t === 0xe0) { const a = w[q + 6], b = dv.getUint16(q + 10, true); xfs.push({ font: dv.getUint16(q, true), hor: a & 7, ver: (a >> 4) & 7, wrap: !!(a & 8), l: !!(b & 15), r: !!((b >> 4) & 15), t: !!((b >> 8) & 15), b: !!((b >> 12) & 15) }); }
    else if (t === 0xfc) { const segs = [w.subarray(q, q + l)]; while (p + 4 <= w.length && dv.getUint16(p, true) === 0x3c) { const n = dv.getUint16(p + 2, true); segs.push(w.subarray(p + 4, p + 4 + n)); p += 4 + n; } sst = readSst(segs); }
  }
  sheets.forEach((s, i) => {
    let defW = 9 * 256; const cw: Record<number, number> = {}; let depth = 0;
    const put = (r: number, c: number, xf: number, v: string | number | null) => { s.cells.set(cellKey(r, c), { v, xf }); if (r >= s.nrows) s.nrows = r + 1; if (c >= s.ncols) s.ncols = c + 1; };
    for (let p = pos[i]; p + 4 <= w.length;) {
      const t = dv.getUint16(p, true), l = dv.getUint16(p + 2, true), q = p + 4; p = q + l;
      if (t === 0x809) { depth++; continue; } if (t === 0x0a) { if (--depth <= 0) break; continue; } if (depth > 1) continue;
      const r = l >= 6 ? dv.getUint16(q, true) : 0, c = l >= 6 ? dv.getUint16(q + 2, true) : 0, xf = l >= 6 ? dv.getUint16(q + 4, true) : 0;
      if (t === 0xfd) put(r, c, xf, sst[dv.getUint32(q + 6, true)] ?? '');
      else if (t === 0x201) put(r, c, xf, null);
      else if (t === 0x203) put(r, c, xf, dv.getFloat64(q + 6, true));
      else if (t === 0x27e) put(r, c, xf, rk(dv.getInt32(q + 6, true)));
      else if (t === 0xbe) for (let j = 0; j < (l - 6) / 2; j++) put(r, c + j, dv.getUint16(q + 4 + j * 2, true), null);
      else if (t === 0xbd) for (let j = 0; j < (l - 6) / 6; j++) put(r, c + j, dv.getUint16(q + 4 + j * 6, true), rk(dv.getInt32(q + 6 + j * 6, true)));
      else if (t === 0x204) put(r, c, xf, str(q + 9, dv.getUint16(q + 6, true), !!(w[q + 8] & 1)));
      else if (t === 0x06) put(r, c, xf, dv.getUint16(q + 12, true) === 0xffff ? '' : dv.getFloat64(q + 6, true));
      else if (t === 0x208) { const h = dv.getUint16(q + 6, true); if (!(h & 0x8000)) s.rowH.set(r, dv.getUint16(q + 12, true) & 0x20 ? 0 : h / 20); }
      else if (t === 0x7d) for (let j = r; j <= Math.min(c, 255); j++) cw[j] = dv.getUint16(q + 8, true) & 1 ? 0 : xf;
      else if (t === 0x99) defW = dv.getUint16(q, true);
      else if (t === 0x225) s.defRowH = dv.getUint16(q + 2, true) / 20;
      else if (t === 0xa1) s.scale = dv.getUint16(q + 2, true) || 100;
      else if (t === 0x1b) for (let j = 0; j < dv.getUint16(q, true); j++) s.breaks.push(dv.getUint16(q + 2 + j * 6, true));
      else if (t === 0xe5) for (let j = 0; j < dv.getUint16(q, true); j++) { const z = q + 2 + j * 8; s.merges.push([dv.getUint16(z, true), dv.getUint16(z + 2, true), dv.getUint16(z + 4, true), dv.getUint16(z + 6, true)]); }
    }
    s.colW = Array.from({ length: Math.max(s.ncols, 1) }, (_, j) => (cw[j] ?? defW) / 256);
  });
  return { sheets, fonts, xfs };
}
