// Bản 80 — Gom file người dùng chọn / kéo thả thành từng xe: mở .zip, đọc tờ khai .xls, nhóm theo thư mục hoặc theo bộ tờ khai
import { unzip } from './xlsx';
import { docToKhai, KhongPhaiToKhai, type ToKhai } from './tokhai';

export interface UpFile { name: string; dir: string; blob: Blob; tk?: ToKhai; loi?: string; ghi?: string }
export interface UpNhom { key: string; ten: string; files: UpFile[]; to: number; tong: number; trung: string[]; thieu: number[] }
const MIME: Record<string, string> = { pdf: 'application/pdf', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const rac = (p: string) => /(^|\/)(__MACOSX\/|\.|~\$|Thumbs\.db|desktop\.ini)/i.test(p) || p.endsWith('/');
const tach = (path: string) => { const a = path.split('/').filter(Boolean); return { name: a.pop() || '', dir: a.join('/') }; };

/** Mở .zip (kể cả zip trong zip 1 cấp); file thường giữ nguyên */
export async function moFile(list: { path: string; blob: Blob }[], sau = 0): Promise<UpFile[]> {
  const out: UpFile[] = [];
  for (const f of list) {
    if (rac(f.path)) continue; const { name, dir } = tach(f.path);
    if (!/\.zip$/i.test(name) || sau > 1) { out.push({ name, dir, blob: f.blob }); continue; }
    let m: Map<string, Uint8Array>; try { m = await unzip(await f.blob.arrayBuffer()); } catch { out.push({ name, dir, blob: f.blob, loi: 'Không mở được file .zip' }); continue; }
    const goc = [dir, name.replace(/\.zip$/i, '')].filter(Boolean).join('/');
    // .zip của Drive đã có thư mục bên trong → dùng thư mục đó; không có thì lấy tên file .zip làm tên thư mục
    out.push(...await moFile([...m].filter(([p]) => !rac(p)).map(([p, d]) => ({ path: p.includes('/') ? p : goc + '/' + p, blob: new Blob([d as any], { type: MIME[p.split('.').pop()!.toLowerCase()] || 'application/octet-stream' }) })), sau + 1));
  }
  return out;
}
export async function docTk(f: UpFile): Promise<void> {
  if (!/\.xlsx?$/i.test(f.name)) return;
  try { f.tk = await docToKhai(await f.blob.arrayBuffer()); }
  catch (e: any) { if (e instanceof KhongPhaiToKhai) f.ghi = 'không phải tờ khai (VD bảng kê danh sách hàng)'; else f.loi = e?.message || String(e); }
}
/** Mỗi thư mục = 1 xe; file lẻ (không thư mục) nhóm theo số tờ khai đầu tiên; cùng số tờ khai lặp lại → giữ 1 */
export function nhomXe(files: UpFile[]): UpNhom[] {
  const dirOf = new Map<string, string>(); files.forEach(f => { if (f.tk && f.dir) dirOf.set(f.tk.so_tk_dau, f.dir); });
  const g = new Map<string, UpNhom>(); const thay = new Set<string>();
  for (const f of files) {
    const dir = f.tk ? dirOf.get(f.tk.so_tk_dau) || '' : f.dir; const key = dir ? 'd:' + dir : f.tk ? 't:' + f.tk.so_tk_dau : 'x';
    const n = g.get(key) || { key, ten: dir ? dir.split('/').pop()! : f.tk ? f.tk.hd_tm || f.tk.so_tk_dau : 'File lẻ', files: [], to: 0, tong: 0, trung: [], thieu: [] }; g.set(key, n);
    if (f.tk) { if (thay.has(f.tk.so_tk)) { n.trung.push(f.name); continue; } thay.add(f.tk.so_tk); }
    n.files.push(f);
  }
  const ds = [...g.values()].filter(n => n.files.length);
  // CO / file lẻ không thư mục mà chỉ có 1 bộ tờ khai → vào chung bộ đó
  const le = ds.find(n => n.key === 'x'), bo = ds.filter(n => n.files.some(f => f.tk)); if (le && bo.length === 1) { bo[0].files.push(...le.files); ds.splice(ds.indexOf(le), 1); }
  for (const n of ds) { const t = new Map<string, number>(); n.files.forEach(f => { if (f.tk) { n.to++; t.set(f.tk.so_tk_dau, Math.max(t.get(f.tk.so_tk_dau) || 0, f.tk.tong_to)); } }); n.tong = [...t.values()].reduce((a, b) => a + b, 0); n.thieu = [...t].flatMap(([d, m]) => Array.from({ length: m }, (_, i) => i + 1).filter(k => !n.files.some(f => f.tk?.so_tk_dau === d && f.tk.thu_tu === k))); n.files.sort((a, b) => (a.tk?.thu_tu ?? 999) - (b.tk?.thu_tu ?? 999) || a.name.localeCompare(b.name)); }
  return ds.sort((a, b) => b.ten.localeCompare(a.ten));
}
/** Ngày xe trong tên: APTHJ090_1012 · APTHJ079_10.11 · xe_1012APT → "1012" */
export const ngayXe = (s: string) => (String(s).match(/(?:_|xe[_ ]?)(\d{1,2})[./]?(\d{2})(?!\d)/i) || []).slice(1, 3).map(x => x.padStart(2, '0')).join('');
export const TEN_CAM = /[\\/:*?"<>|]+/g;
/** Tên file PDF gửi khách */
export const tenTkPdf = (o: { so_hd?: string | null; code?: string; buyer_name?: string | null }, gop = false) => `To_khai_${gop ? 'gop_' : ''}HD${String(o.so_hd || o.code || '').replace(/^0+(?=\d)/, '')}${o.buyer_name ? '_' + o.buyer_name.replace(TEN_CAM, ' ').trim().slice(0, 50).trim() : ''}.pdf`.replace(/\s+/g, ' ');
