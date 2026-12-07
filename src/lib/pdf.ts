// pdf.js (bản legacy — chạy cả điện thoại đời cũ), tự host ở vendor/pdfjs/, chỉ tải khi cần
let lib: Promise<any> | null = null;
export function pdfjs(): Promise<any> {
  if (!lib) {
    const base = new URL('vendor/pdfjs/', document.baseURI).href;
    const src = base + 'pdf.min.mjs';
    lib = import(/* @vite-ignore */ src).then((m: any) => { m.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'; return m; });
    lib.catch(() => { lib = null; });
  }
  return lib;
}
const open = async (blob: Blob) => { const task = (await pdfjs()).getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }); const doc = await task.promise; return { doc, done: () => { try { task.destroy(); } catch { /* bỏ qua */ } } }; };

/** Lấy chữ trong PDF (để đọc MST, tổng tiền, số HĐ khi tên file không theo mẫu) */
export async function pdfText(blob: Blob, maxPages = 3): Promise<string> {
  const { doc, done } = await open(blob); let t = '';
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) { const c = await (await doc.getPage(i)).getTextContent(); t += c.items.map((x: any) => x.str + (x.hasEOL ? '\n' : ' ')).join('') + '\n'; }
  done(); return t;
}

/** Vẽ toàn bộ trang PDF vào khung (vừa chiều ngang) */
export async function renderPdf(blob: Blob, el: HTMLElement, isAlive: () => boolean = () => true): Promise<number> {
  const { doc, done } = await open(blob); el.innerHTML = '';
  const w = Math.max(280, Math.min(el.clientWidth || 800, 1000)); const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  for (let i = 1; i <= doc.numPages && isAlive(); i++) {
    const page = await doc.getPage(i); const v1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: (w / v1.width) * dpr });
    const cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    cv.style.width = w + 'px'; cv.style.maxWidth = '100%'; cv.style.height = 'auto'; cv.className = 'mx-auto mb-3 block rounded bg-white shadow';
    el.appendChild(cv);
    await page.render({ canvasContext: cv.getContext('2d')!, viewport: vp, canvas: cv }).promise;
  }
  const n = doc.numPages; done(); return n;
}

/** Ảnh PNG của hóa đơn (tối đa maxPages trang xếp dọc, rộng ~width px) — để chép dán vào Zalo PC / Zalo Web (Bản 68) */
export async function pdfImage(blob: Blob, maxPages = 3, width = 1240): Promise<Blob> {
  const { doc, done } = await open(blob);
  try {
    const cvs: HTMLCanvasElement[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i); const v1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: width / v1.width });
      const cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      const g = cv.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: g, viewport: vp, canvas: cv }).promise; cvs.push(cv);
    }
    const gap = 16; const out = document.createElement('canvas');
    out.width = Math.max(...cvs.map(c => c.width)); out.height = cvs.reduce((h, c) => h + c.height, 0) + gap * (cvs.length - 1);
    const o = out.getContext('2d')!; o.fillStyle = '#e5e7eb'; o.fillRect(0, 0, out.width, out.height);
    let y = 0; for (const c of cvs) { o.drawImage(c, 0, y); y += c.height + gap; }
    const b = await new Promise<Blob | null>(r => out.toBlob(r, 'image/png'));
    if (!b) throw new Error('Không tạo được ảnh hóa đơn');
    return b;
  } finally { done(); }
}
