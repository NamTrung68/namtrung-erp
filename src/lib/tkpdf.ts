// Bản 80 — Dựng PDF tờ khai từ các trang đã tách (tokhai.ts): chữ thật (chép / tìm được), nhúng phông có dấu tiếng Việt, mã vạch Code 39 vẽ bằng nét.
import { A4, type TkPage, type TkText } from './tokhai';

export interface TkPhan { dau: TkPage[]; khung: TkPage; trang: TkPage[] }
type FontKey = 's' | 'sb' | 'm' | 'mb';
interface Font { key: FontKey; data: Uint8Array; upm: number; asc: number; desc: number; bbox: number[]; gid: (cp: number) => number; adv: (g: number) => number; used: Map<number, number> }
const FILES: Record<FontKey, string> = { s: 'tk-sans', sb: 'tk-sans-b', m: 'tk-mono', mb: 'tk-mono-b' };
const NAMES: Record<FontKey, string> = { s: 'LiberationSans', sb: 'LiberationSans-Bold', m: 'LiberationMono', mb: 'LiberationMono-Bold' };

function parseTtf(key: FontKey, data: Uint8Array): Font {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength); const tb: Record<string, number> = {};
  for (let i = 0; i < d.getUint16(4); i++) { const p = 12 + i * 16; tb[String.fromCharCode(...data.subarray(p, p + 4))] = d.getUint32(p + 8); }
  const upm = d.getUint16(tb.head + 18), nh = d.getUint16(tb.hhea + 34); const seg: number[][] = [];
  for (let i = 0; i < d.getUint16(tb.cmap + 2); i++) { const o = tb.cmap + d.getUint32(tb.cmap + 4 + i * 8 + 4); if (d.getUint16(o) !== 4) continue; const n = d.getUint16(o + 6) / 2;
    for (let j = 0; j < n; j++) { const ro = o + 16 + n * 6 + j * 2; seg.push([d.getUint16(o + 16 + n * 2 + j * 2), d.getUint16(o + 14 + j * 2), d.getUint16(o + 16 + n * 4 + j * 2), d.getUint16(ro), ro]); } break; }
  return { key, data, upm, asc: d.getInt16(tb.hhea + 4) / upm, desc: -d.getInt16(tb.hhea + 6) / upm, bbox: [36, 38, 40, 42].map(o => Math.round((d.getInt16(tb.head + o) * 1000) / upm)), used: new Map(),
    gid: cp => { for (const [a, z, dl, ro, at] of seg) if (cp >= a && cp <= z) { if (!ro) return (cp + dl) & 0xffff; const g = d.getUint16(at + ro + (cp - a) * 2); return g ? (g + dl) & 0xffff : 0; } return 0; },
    adv: g => d.getUint16(tb.hmtx + Math.min(g, nh - 1) * 4) / upm };
}
let fontP: Promise<Record<FontKey, Uint8Array>> | null = null;
const taiPhong = () => { if (!fontP) { fontP = Promise.all((Object.keys(FILES) as FontKey[]).map(async k => { const r = await fetch(new URL(`fonts/${FILES[k]}.ttf`, document.baseURI).href); if (!r.ok) throw new Error('Không tải được phông chữ để dựng PDF'); return [k, new Uint8Array(await r.arrayBuffer())] as const; })).then(a => Object.fromEntries(a) as any); fontP.catch(() => { fontP = null; }); } return fontP; };

const C39: Record<string, string> = { '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', '*': 'nwnnwnwnn' };
const f2 = (x: number) => String(Math.round(x * 100) / 100);
const hex4 = (n: number) => n.toString(16).padStart(4, '0');

function veTrang(pages: TkPage[], F: Record<FontKey, Font>): string {
  const o: string[] = ['0.6 w']; const y = (v: number) => A4.h - v;
  for (const p of pages) for (const [a, b, c, d] of p.l) o.push(`${f2(a)} ${f2(y(b))} m ${f2(c)} ${f2(y(d))} l S`);
  const chu = (f: Font, s: string) => { let w = 0; const g: number[] = []; for (const ch of s) { const cp = ch.codePointAt(0)!; const id = f.gid(cp); f.used.set(id, cp); g.push(id); w += f.adv(id); } return { g: g.map(hex4).join(''), w }; };
  const one = ([x, t, w, h, font, hor, ver, wrap, s]: TkText) => {
    const m = font.match(/^(bar|sb|mb|s|m)([\d.]+)$/); if (!m) return; let sz = Number(m[2]);
    if (m[1] === 'bar') {
      const code = s.replace(/[^\d*]/g, ''); const n = code.length * 16 - 1; const u = Math.min((w - 6) / n, 1); const bh = Math.max(sz * 0.72, 12); let cx = x + w - 3 - n * u;
      for (const ch of code) { [...(C39[ch] || '')].forEach((q, i) => { const bw = (q === 'w' ? 3 : 1) * u; if (i % 2 === 0) o.push(`${f2(cx)} ${f2(y(t + 1 + bh))} ${f2(bw)} ${f2(bh)} re f`); cx += bw; }); cx += u; }
      return;
    }
    const f = F[m[1] as FontKey]; const pad = 1.2, W = Math.max(w - pad * 2, 1); const wd = (z: string) => { let n = 0; for (const ch of z) n += f.adv(f.gid(ch.codePointAt(0)!)); return n; };
    let lines = [s];
    if (wrap) for (; ; sz -= 0.3) {   // xuống dòng theo từ (từ dài quá thì cắt giữa từ); quá chiều cao ô → giảm cỡ chữ cho đủ nội dung
      lines = []; for (const para of s.split(/\r?\n/)) { let cur = ''; for (let word of para.split(' ')) { const nx = cur ? cur + ' ' + word : word; if (wd(nx) * sz <= W) { cur = nx; continue; } if (cur) lines.push(cur); while (wd(word) * sz > W && word.length > 1) { let k = word.length - 1; while (k > 1 && wd(word.slice(0, k)) * sz > W) k--; lines.push(word.slice(0, k)); word = word.slice(k); } cur = word; } lines.push(cur); }
      if (lines.length * sz * 1.13 <= h + 1 || sz <= 4) break;
    }
    const lh = sz * 1.13, H = lines.length * lh; const top = ver === 0 ? t : ver === 2 ? t + h - H : t + (h - H) / 2;
    lines.forEach((ln, i) => { if (!ln.trim()) return; const c = chu(f, ln); const tw = c.w * sz; const tz = tw > W ? Math.max(W / tw, 0.5) : 1; const rw = tw * tz;
      const lx = hor === 1 ? x + (w - rw) / 2 : hor === 2 ? x + w - pad - rw : x + pad;
      o.push(`BT /${f.key} ${f2(sz)} Tf ${f2(tz * 100)} Tz ${f2(lx)} ${f2(y(top + i * lh + f.asc * sz))} Td <${c.g}> Tj ET`); });
  };
  for (const p of pages) p.t.forEach(one);
  return o.join('\n');
}
async function nen(u8: Uint8Array): Promise<{ d: Uint8Array; z: string }> {
  const CS = (globalThis as any).CompressionStream; if (!CS) return { d: u8, z: '' };
  return { d: new Uint8Array(await new Response(new Blob([u8 as any]).stream().pipeThrough(new CS('deflate'))).arrayBuffer()), z: '/Filter /FlateDecode ' };
}

/** 1 file PDF: lần lượt từng tờ khai = trang chung + các trang hàng được chọn */
export async function tkPdf(phan: TkPhan[], title = 'Tờ khai hải quan', fonts?: Record<FontKey, Uint8Array>): Promise<Blob> {
  const raw = fonts || await taiPhong(); const F = Object.fromEntries((Object.keys(FILES) as FontKey[]).map(k => [k, parseTtf(k, raw[k])])) as Record<FontKey, Font>;
  const pages = phan.flatMap(p => [...p.dau.map(d => [d]), ...p.trang.map(t => (t.k ? [t] : [p.khung, t]))]).map(p => veTrang(p, F)); if (!pages.length) throw new Error('Không có trang tờ khai nào');
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; let len = 0; const xref: number[] = []; const push = (x: string | Uint8Array) => { const u = typeof x === 'string' ? enc.encode(x) : x; parts.push(u); len += u.length; };
  const obj = (id: number, body: string, stream?: Uint8Array) => { xref[id] = len; push(`${id} 0 obj\n${body}\n`); if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); } push('endobj\n'); };
  const st = async (id: number, u: Uint8Array, extra = '') => { const { d, z } = await nen(u); obj(id, `<< ${extra}${z}/Length ${d.length} >>`, d); };
  push('%PDF-1.5\n%\u00e2\u00e3\u00cf\u00d3\n');
  const fk = (Object.keys(F) as FontKey[]).filter(k => F[k].used.size); const base = 4; const fid = (i: number) => base + i * 5; const p0 = base + fk.length * 5;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${p0 + i * 2} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title <feff${[...title].map(c => hex4(c.charCodeAt(0))).join('')}> /Producer (NT-ERP) >>`);
  for (let i = 0; i < fk.length; i++) { const f = F[fk[i]], a = fid(i), nm = 'NTERPA+' + NAMES[f.key]; const g = [...f.used.entries()].sort((x, y) => x[0] - y[0]);
    obj(a, `<< /Type /Font /Subtype /Type0 /BaseFont /${nm} /Encoding /Identity-H /DescendantFonts [${a + 1} 0 R] /ToUnicode ${a + 4} 0 R >>`);
    obj(a + 1, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${nm} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${a + 2} 0 R /CIDToGIDMap /Identity /DW 600 /W [${g.map(([id]) => `${id} [${Math.round(f.adv(id) * 1000)}]`).join(' ')}] >>`);
    obj(a + 2, `<< /Type /FontDescriptor /FontName /${nm} /Flags ${f.key[0] === 'm' ? 5 : 4} /FontBBox [${f.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${Math.round(f.asc * 1000)} /Descent ${-Math.round(f.desc * 1000)} /CapHeight 700 /StemV 80 /FontFile2 ${a + 3} 0 R >>`);
    await st(a + 3, f.data, `/Length1 ${f.data.length} `);
    const bf: string[] = []; const gg = g.filter(([id]) => id); for (let k = 0; k < gg.length; k += 100) { const q = gg.slice(k, k + 100); bf.push(`${q.length} beginbfchar\n${q.map(([id, cp]) => `<${hex4(id)}> <${hex4(cp)}>`).join('\n')}\nendbfchar`); }
    await st(a + 4, enc.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n${bf.join('\n')}\nendcmap end end`)); }
  const res = `<< /Font << ${fk.map((k, i) => `/${k} ${fid(i)} 0 R`).join(' ')} >> >>`;
  for (let i = 0; i < pages.length; i++) { obj(p0 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources ${res} /Contents ${p0 + i * 2 + 1} 0 R >>`); await st(p0 + i * 2 + 1, enc.encode(pages[i])); }
  const n = p0 + pages.length * 2, at = len; push(`xref\n0 ${n}\n0000000000 65535 f \n`); for (let i = 1; i < n; i++) push(String(xref[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${n} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${at}\n%%EOF`);
  return new Blob(parts as any, { type: 'application/pdf' });
}
