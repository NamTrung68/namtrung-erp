// Bản 67 — Nút "📤 Gửi khách (Zalo)": gửi thẳng file PDF HĐ + lời nhắn soạn sẵn vào nhóm Zalo của khách, ngay từ danh sách phiếu.
// Bước 1 (bấm nút): ERP tải sẵn file + lời nhắn + nhóm Zalo đã lưu của khách. Bước 2 (bấm "Chia sẻ"): mở bảng chia sẻ của máy → Zalo → chọn nhóm.
// Tách 2 bước vì điện thoại chỉ cho mở bảng chia sẻ ngay sau 1 lần chạm (không chờ tải file được).
// Lời nhắn luôn được chép sẵn vào bộ nhớ tạm: Zalo bỏ phần chữ khi nhận file thì sale chỉ cần dán.
import React, { useEffect, useState } from 'react';
import { Badge, Button, Field, Input, Modal, cx, toast, useAction } from './ui';
import { db } from '../lib/sb';
import { useApp } from '../state';
import { hdFile } from '../lib/drive';
import { customerFileName, shareMode } from '../lib/zalo';

const saveBlob = (b: Blob, name: string) => { const u = URL.createObjectURL(b); const x = document.createElement('a'); x.href = u; x.download = name; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };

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
  useEffect(() => { let alive = true;
    db.rpc<any>('zalo_customer_pack', { p_invoice: invoiceId, p_kind: kind || null }).then(p => {
      if (!alive) return; setPack(p); setText(p.text || ''); setGName(p.group_name || ''); setGLink(p.group_link || ''); setEditG(!p.group_name);
      return hdFile(a.settings.drive, p.file_id).then(b => alive && setBlob(b));
    }).catch(e => alive && setErr(e.message || String(e)));
    return () => { alive = false; }; }, [invoiceId, kind]);
  const fname = pack ? customerFileName(pack) : 'HoaDon.pdf';
  const file = blob ? new File([blob], fname, { type: 'application/pdf' }) : null;
  const mode = shareMode(typeof navigator !== 'undefined' ? navigator : null, file, text);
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
  const manual = async () => { if (!blob) return; saveBlob(blob, fname); setCopied(await copy(text)); run(saveGroup); setStep('confirm'); };
  const markSent = () => run(async () => { await db.rpc('out_file_sent', { p_file: pack.file_id }); onSent(); }, 'Đã ghi nhận gửi khách');

  const title = pack ? `Gửi khách · ${pack.code} · ${pack.kind === 'ky' ? 'HĐ đã ký' + (pack.so_hd ? ' số ' + pack.so_hd : '') : 'HĐ nháp v' + pack.version}` : 'Gửi khách qua Zalo';
  return <Modal open onClose={onClose} title={title} size="lg" footer={step === 'confirm'
    ? <div className="flex w-full flex-wrap items-center justify-end gap-2"><span className="mr-auto text-sm">Đã gửi vào nhóm <b>{gName || 'của khách'}</b>?</span>
        <Button onClick={() => setStep('prep')}>Chưa — gửi lại</Button><Button variant="primary" loading={busy} onClick={markSent}>✅ Đã gửi — ghi nhận</Button></div>
    : <div className="flex w-full flex-wrap items-center justify-end gap-2">
        {mode === 'manual' ? <>
          <Button onClick={async () => { setCopied(await copy(text)); }}>📋 Chép lời nhắn</Button>
          {gLink && <Button onClick={() => window.open(gLink, '_blank')}>💬 Mở nhóm Zalo</Button>}
          <Button variant="primary" disabled={!blob} onClick={manual}>⬇ Tải PDF + chép lời nhắn</Button></>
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
      <Field label="Lời nhắn gửi khách (sửa được trước khi gửi)">
        <textarea className="h-56 w-full rounded-xl border border-ink-200 bg-[#f4f8ff] p-3 text-[13.5px] leading-relaxed" value={text} onChange={e => setText(e.target.value)} /></Field>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-600">
        <span className="rounded-lg bg-ink-100 px-2 py-1">📎 {fname}{blob ? ` · ${Math.max(1, Math.round(blob.size / 1024))} KB` : ' · đang tải…'}</span>
        {copied && <Badge color="green">Đã chép lời nhắn</Badge>}</div>
      <div className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
        {mode === 'manual' ? <>Máy tính: bấm <b>Tải PDF + chép lời nhắn</b> → mở nhóm Zalo của khách → kéo file vào → dán lời nhắn (Ctrl+V) → gửi.</>
          : <>Bấm <b>Chia sẻ vào Zalo</b> → chọn <b>Zalo</b> → chọn nhóm <b>{gName || 'của khách'}</b> → Gửi. Lời nhắn đã chép sẵn: nếu Zalo chỉ gửi file, bấm giữ ô chat → <b>Dán</b>.</>}</div>
    </div>}
  </Modal>;
}
