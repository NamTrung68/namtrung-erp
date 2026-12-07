// Bản 67 — Nút "📤 Gửi khách (Zalo)": gửi thẳng file PDF HĐ + lời nhắn soạn sẵn vào nhóm Zalo của khách, ngay từ danh sách phiếu.
// Bước 1 (bấm nút): ERP tải sẵn file + lời nhắn + nhóm Zalo đã lưu của khách. Bước 2 (bấm "Chia sẻ"): mở bảng chia sẻ của máy → Zalo → chọn nhóm.
// Tách 2 bước vì điện thoại chỉ cho mở bảng chia sẻ ngay sau 1 lần chạm (không chờ tải file được).
// Lời nhắn luôn được chép sẵn vào bộ nhớ tạm: Zalo bỏ phần chữ khi nhận file thì sale chỉ cần dán.
// Bản 68 — Máy tính: Zalo PC / Zalo Web không có trong bảng chia sẻ của Windows → không mở bảng chia sẻ nữa.
// Thay bằng chép-dán: ① chép ẢNH hóa đơn → Ctrl+V vào nhóm; ② chép lời nhắn → Ctrl+V; (tùy chọn) kéo/tải file PDF.
import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Field, Input, Modal, cx, toast, useAction } from './ui';
import { db } from '../lib/sb';
import { useApp } from '../state';
import { hdFile } from '../lib/drive';
import { customerFileName, shareMode } from '../lib/zalo';
import { pdfImage } from '../lib/pdf';

const saveBlob = (b: Blob, name: string) => { const u = URL.createObjectURL(b); const x = document.createElement('a'); x.href = u; x.download = name; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
const copyImg = async (png: Blob) => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); return true; } catch { return false; } };
const mod = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';

/** Nút trên dòng phiếu. kind: 'nhap' | 'ky' | undefined (bản mới nhất, ưu tiên đã ký) */
export function ZaloSendBtn({ v, kind, onSent, size = 'sm' }: { v: any; kind?: 'nhap' | 'ky'; onSent?: () => void; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  const sent = kind === 'ky' ? false : v?.nhap_sent;
  return <>
    <Button size={size} variant={sent ? undefined : 'primary'} className={cx(!sent && '!bg-[#0068ff] hover:!bg-[#0055d4] !border-[#0068ff]')}
      onClick={e => { e.stopPropagation(); setOpen(true); }}>📤 {sent ? 'Gửi lại khách' : 'Gửi khách'} <span className="hidden sm:inline">(Zalo)</span></Button>
    {open && <ZaloSendDialog invoiceId={v.id} kind={kind} onClose={() => setOpen(false)} onSent={() => { setOpen(false); onSent?.(); }} />}
  </>;
}

export function ZaloSendDialog({ invoiceId, kind, onClose, onSent }: { invoiceId: string; kind?: 'nhap' | 'ky'; onClose: () => void; onSent: () => void }) {
  const a = useApp(); const { busy, run } = useAction();
  const [pack, setPack] = useState<any>(null); const [blob, setBlob] = useState<Blob | null>(null); const [err, setErr] = useState('');
  const [text, setText] = useState(''); const [gName, setGName] = useState(''); const [gLink, setGLink] = useState(''); const [editG, setEditG] = useState(false);
  const [step, setStep] = useState<'prep' | 'confirm'>('prep'); const [copied, setCopied] = useState(false);
  const [png, setPng] = useState<Blob | null>(null); const [pngErr, setPngErr] = useState(false); const [did, setDid] = useState<{ img?: boolean; txt?: boolean }>({});
  useEffect(() => { let alive = true;
    db.rpc<any>('zalo_customer_pack', { p_invoice: invoiceId, p_kind: kind || null }).then(p => {
      if (!alive) return; setPack(p); setText(p.text || ''); setGName(p.group_name || ''); setGLink(p.group_link || ''); setEditG(!p.group_name);
      return hdFile(a.settings.drive, p.file_id).then(b => alive && setBlob(b));
    }).catch(e => alive && setErr(e.message || String(e)));
    return () => { alive = false; }; }, [invoiceId, kind]);
  const fname = pack ? customerFileName(pack) : 'HoaDon.pdf';
  const file = blob ? new File([blob], fname, { type: 'application/pdf' }) : null;
  const mode = shareMode(typeof navigator !== 'undefined' ? navigator : null, file, text);
  const desk = mode === 'manual';
  // Máy tính: vẽ sẵn ảnh hóa đơn ngay khi có file (bấm "Chép ảnh" là chép luôn, không chờ)
  useEffect(() => { if (!blob || !desk) return; let alive = true; setPngErr(false);
    pdfImage(blob).then(b => alive && setPng(b)).catch(() => alive && setPngErr(true)); return () => { alive = false; }; }, [blob, desk]);
  const pngUrl = useMemo(() => png ? URL.createObjectURL(png) : '', [png]); useEffect(() => () => { if (pngUrl) URL.revokeObjectURL(pngUrl); }, [pngUrl]);
  const pdfUrl = useMemo(() => blob ? URL.createObjectURL(file!) : '', [blob, fname]); useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);
  const groupDirty = pack && (gName.trim() !== (pack.group_name || '') || gLink.trim() !== (pack.group_link || ''));
  const saveGroup = async () => { if (!groupDirty || !gName.trim()) return; await db.rpc('zalo_group_set', { p_invoice: invoiceId, p_name: gName.trim(), p_link: gLink.trim() || null }); setPack((p: any) => ({ ...p, group_name: gName.trim(), group_link: gLink.trim() })); setEditG(false); };

  // Bấm "Chia sẻ": chép lời nhắn → mở bảng chia sẻ ngay (giữ lượt chạm) → lưu nhóm sau
  const share = async () => {
    if (!file) return;
    const cp = copy(text);   // bắt đầu cùng lúc, không chờ — giữ lượt chạm cho navigator.share
    const sh = mode === 'files_text' ? navigator.share({ files: [file], text, title: fname }) : navigator.share({ files: [file], title: fname });
    cp.then(setCopied);
    try {
      await sh;
      setStep('confirm');
    } catch (e: any) { if (e?.name !== 'AbortError') toast.err('Máy không mở được chia sẻ: ' + (e?.message || e)); }
    run(saveGroup);
  };
  const doImg = async () => { if (!png) return; if (await copyImg(png)) { setDid(d => ({ ...d, img: true })); toast.ok(`Đã chép ảnh HĐ — sang nhóm Zalo bấm ${mod}+V rồi Enter`); } else toast.err('Trình duyệt không cho chép ảnh — dùng "Tải PDF" rồi kéo file vào Zalo'); run(saveGroup); };
  const doTxt = async () => { const okc = await copy(text); setCopied(okc); if (okc) { setDid(d => ({ ...d, txt: true })); toast.ok(`Đã chép lời nhắn — sang Zalo bấm ${mod}+V rồi Enter`); } else toast.err('Không chép được — bôi đen lời nhắn rồi ' + mod + '+C'); run(saveGroup); };
  const openGroup = () => { if (gLink) window.open(gLink, '_blank', 'noopener'); };
  const markSent = () => run(async () => { await db.rpc('out_file_sent', { p_file: pack.file_id }); onSent(); }, 'Đã ghi nhận gửi khách');

  const title = pack ? `Gửi khách · ${pack.code} · ${pack.kind === 'ky' ? 'HĐ đã ký' + (pack.so_hd ? ' số ' + pack.so_hd : '') : 'HĐ nháp v' + pack.version}` : 'Gửi khách qua Zalo';
  return <Modal open onClose={onClose} title={title} size="lg" footer={step === 'confirm'
    ? <div className="flex w-full flex-wrap items-center justify-end gap-2"><span className="mr-auto text-sm">Đã gửi vào nhóm <b>{gName || 'của khách'}</b>?</span>
        <Button onClick={() => setStep('prep')}>Chưa — gửi lại</Button><Button variant="primary" loading={busy} onClick={markSent}>✅ Đã gửi — ghi nhận</Button></div>
    : <div className="flex w-full flex-wrap items-center justify-end gap-2">
        {desk ? <><span className="mr-auto text-xs text-ink-500">Dán xong cả ảnh + lời nhắn vào nhóm khách?</span>
          <Button variant="primary" loading={busy} disabled={!did.img && !did.txt} onClick={markSent}>✅ Đã gửi — ghi nhận</Button></>
          : <Button variant="primary" className="!h-12 !px-6 !text-base !bg-[#0068ff] hover:!bg-[#0055d4] !border-[#0068ff]" disabled={!file || !text.trim()} onClick={share}>📤 Chia sẻ vào Zalo (kèm PDF)</Button>}
      </div>}>
    {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{err}</div> : !pack ? <div className="py-8 text-center text-sm text-ink-500">Đang chuẩn bị file và lời nhắn…</div> : <div className="space-y-3 text-sm">
      {pack.sent_at && <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Bản này đã ghi "đã gửi khách" trước đó — gửi lại nếu khách cần.</div>}
      <div className="rounded-xl border border-ink-200 p-3">
        <div className="flex flex-wrap items-center gap-2"><span className="text-ink-500">Nhóm Zalo của khách:</span>
          {!editG && gName ? <><b className="text-[15px]">💬 {gName}</b><button className="text-xs text-brand-700 underline" onClick={() => setEditG(true)}>đổi</button></> : <Badge color="amber">Chưa lưu nhóm</Badge>}</div>
        {editG && <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Field label="Tên nhóm Zalo (đúng tên trong Zalo)"><Input value={gName} onChange={e => setGName(e.target.value)} placeholder="VD: Nam Trung – Cty ABC" /></Field>
          <Field label="Link nhóm (không bắt buộc)" hint="Zalo → nhóm → ⚙ → Link nhóm"><Input value={gLink} onChange={e => setGLink(e.target.value)} placeholder="https://zalo.me/g/…" /></Field></div>}
        <div className="mt-1 text-xs text-ink-500">Lưu cho {pack.group_target === 'phap_nhan' ? 'pháp nhân' : 'khách'} này — lần sau ERP nhắc đúng nhóm. Khi chia sẻ, chọn đúng nhóm trên trong danh sách của Zalo.</div>
      </div>
      {desk && <DeskSteps {...{ png, pngUrl, pngErr, did, doImg, doTxt, openGroup, gLink, gName, fname, pdfUrl, blob, mod, onDownload: () => { if (blob) { saveBlob(blob, fname); run(saveGroup); } } }} />}
      <Field label="Lời nhắn gửi khách (sửa được trước khi gửi)">
        <textarea className="h-56 w-full rounded-xl border border-ink-200 bg-[#f4f8ff] p-3 text-[13.5px] leading-relaxed" value={text} onChange={e => setText(e.target.value)} /></Field>
      {!desk && <><div className="flex flex-wrap items-center gap-2 text-xs text-ink-600">
        <span className="rounded-lg bg-ink-100 px-2 py-1">📎 {fname}{blob ? ` · ${Math.max(1, Math.round(blob.size / 1024))} KB` : ' · đang tải…'}</span>
        {copied && <Badge color="green">Đã chép lời nhắn</Badge>}</div>
      <div className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
        {<>Bấm <b>Chia sẻ vào Zalo</b> → chọn <b>Zalo</b> → chọn nhóm <b>{gName || 'của khách'}</b> → Gửi. Lời nhắn đã chép sẵn: nếu Zalo chỉ gửi file, bấm giữ ô chat → <b>Dán</b>.</>}</div></>}
    </div>}
  </Modal>;
}

/** Máy tính (Zalo PC / Zalo Web): 2 lần chép – dán vào nhóm khách. Ảnh HĐ xem được ngay trong Zalo; file PDF kéo/tải nếu khách cần bản gốc. */
function DeskSteps(p: { png: Blob | null; pngUrl: string; pngErr: boolean; did: { img?: boolean; txt?: boolean }; doImg: () => void; doTxt: () => void; openGroup: () => void;
  gLink: string; gName: string; fname: string; pdfUrl: string; blob: Blob | null; mod: string; onDownload: () => void }) {
  const zb = '!bg-[#0068ff] hover:!bg-[#0055d4] !border-[#0068ff]';
  const drag = (e: React.DragEvent) => { if (!p.pdfUrl) return; e.dataTransfer.setData('DownloadURL', `application/pdf:${p.fname}:${p.pdfUrl}`); e.dataTransfer.setData('text/uri-list', p.pdfUrl); };
  return <div className="rounded-xl border-2 border-[#0068ff]/30 bg-[#f4f8ff] p-3">
    <div className="mb-2 flex flex-wrap items-center gap-2"><b className="text-[15px]">Gửi từ máy tính (Zalo PC / Zalo Web)</b>
      {p.gLink ? <button className="text-xs text-brand-700 underline" onClick={p.openGroup}>💬 mở nhóm {p.gName || 'khách'}</button>
        : <span className="text-xs text-ink-500">— mở sẵn nhóm <b>{p.gName || 'của khách'}</b> trong Zalo</span>}</div>
    <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
      <ol className="space-y-2">
        <li className="flex flex-wrap items-center gap-2"><span className="w-5 font-bold text-[#0068ff]">1</span>
          <Button variant="primary" className={zb} disabled={!p.png} onClick={p.doImg}>🖼 Chép ảnh hóa đơn</Button>
          <span className="text-xs text-ink-600">→ nhóm Zalo: <kbd className="rounded border bg-white px-1">{p.mod}+V</kbd> → Enter</span>{p.did.img && <Badge color="green">✓ đã chép</Badge>}</li>
        <li className="flex flex-wrap items-center gap-2"><span className="w-5 font-bold text-[#0068ff]">2</span>
          <Button variant="primary" className={zb} onClick={p.doTxt}>📋 Chép lời nhắn</Button>
          <span className="text-xs text-ink-600">→ <kbd className="rounded border bg-white px-1">{p.mod}+V</kbd> → Enter</span>{p.did.txt && <Badge color="green">✓ đã chép</Badge>}</li>
        <li className="flex flex-wrap items-center gap-2 text-xs text-ink-600"><span className="w-5 font-bold text-ink-400">+</span>File PDF gốc (nếu khách cần):
          <span draggable={!!p.pdfUrl} onDragStart={drag} title="Kéo thả vào khung chat Zalo" className="cursor-grab rounded-lg border border-ink-200 bg-white px-2 py-1 active:cursor-grabbing">📎 {p.fname}{p.blob ? ` · ${Math.max(1, Math.round(p.blob.size / 1024))} KB` : ' · đang tải…'}</span>
          <button className="text-brand-700 underline" disabled={!p.blob} onClick={p.onDownload}>⬇ Tải PDF</button>
          <span className="text-ink-400">(tải xong kéo file từ thanh tải xuống vào khung chat)</span></li>
      </ol>
      <div className="hidden sm:block">{p.pngUrl ? <img src={p.pngUrl} alt="Ảnh hóa đơn" className="max-h-44 w-full rounded border bg-white object-contain object-top shadow-sm" />
        : <div className="flex h-32 items-center justify-center rounded border bg-white text-center text-[11px] text-ink-400">{p.pngErr ? 'Không vẽ được ảnh — dùng Tải PDF' : 'Đang tạo ảnh HĐ…'}</div>}</div>
    </div>
  </div>;
}
