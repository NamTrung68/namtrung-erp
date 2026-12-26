import React, { useEffect, useRef, useState } from 'react';
import { ensurePush, pushActive } from '../lib/push';
import { useApp, go, useRoute } from '../state';
import { auth, db } from '../lib/sb';
import { Button, cx, toast } from './ui';
import { fmtDateTime } from '../lib/format';
import { DuplicateCheck, QuickCare } from './CrmModals';
import { ReplyPicker } from './Replies';

const P: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  quote: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5',
  report: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  daily: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
  folder: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  leave: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  check: 'M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3',
  money: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  trophy: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0z',
  news: 'M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2M18 14h-8M15 18h-5M10 6h8v4h-8z',
  ticket: 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2zM13 5v2M13 17v2M13 11v2',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  db: 'M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3zM21 12c0 1.66-4 3-9 3s-9-1.34-9-3M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0',
  menu: 'M3 12h18M3 6h18M3 18h18',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
};
export const Icon = ({ name, className = 'h-[18px] w-[18px]' }: { name: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}><path d={P[name] || P.home} /></svg>
);

interface NavItem { to: string; label: string; icon: string; show: boolean }
/** Quyền vào trang theo đường dẫn — dùng chung cho menu và chặn gõ thẳng URL (main.tsx) */
/** Bản 29: các mục CSKH (thuần) không được truy cập */
export const CSKH_BLOCK = ['/support', '/crm/daily', '/crm/reports', '/kpi'];
export function canOpen(a: ReturnType<typeof useApp>, path: string): boolean {
  if (path === '/admin/users' || path === '/admin/data') return a.isAdmin; // chỉ Admin + Ban giám đốc
  if (path === '/admin/settings') return a.isAdmin || a.has('hcns', 'ke_toan');
  if (path === '/hd/to-khai') return a.isAdmin || a.has('ke_toan', 'bgd'); // bản 80: tờ khai đầy đủ có hàng + giá nhập của khách khác
  if (path === '/hd/phap-nhan') return a.isAdmin || a.has('ke_toan') || a.isSales || a.isLead; // bản 36: sale / CSKH xem khách mình (máy chủ lọc theo phạm vi)
  if (a.cskhOnly && CSKH_BLOCK.includes(path)) return false; // bản 29
  return true;
}
export function useNav() {
  const a = useApp();
  const groups: [string, NavItem[]][] = [
    ['', [{ to: '/', label: 'Hôm nay', icon: '🌞', show: true }, { to: '/news', label: 'Bảng tin', icon: '📢', show: true }]],
    ['Bán hàng', [
      { to: '/dashboard', label: 'Bảng điều khiển', icon: '📊', show: true },
      { to: '/crm/customers', label: 'Khách hàng', icon: '👥', show: a.isSales },
      { to: '/crm/quotes', label: 'Báo giá', icon: '🧾', show: a.isSales },
      { to: '/crm/library', label: 'Kho báo giá', icon: '📚', show: true },
      { to: '/crm/replies', label: 'Câu trả lời mẫu', icon: '💬', show: true },
      { to: '/support', label: 'Hỗ trợ khách', icon: '🆘', show: !a.cskhOnly },
      { to: '/crm/daily', label: 'Báo cáo ngày', icon: '📝', show: a.isSales && !a.cskhOnly },
      { to: '/crm/reports', label: 'Báo cáo và KPI', icon: '📈', show: a.isSales && !a.cskhOnly },
      { to: '/kpi', label: 'Bảng Phong Thần', icon: '🏆', show: !a.cskhOnly },
    ]],
    ['Nhân sự', [
      { to: '/hr/attendance', label: 'Chấm công', icon: '📷', show: true },
      { to: '/hr/leave', label: 'Xin nghỉ', icon: '🏖️', show: true },
      { to: '/hr/timesheet', label: 'Bảng công · Chuyên cần', icon: '🗓️', show: true },
      { to: '/hr/approvals', label: 'Duyệt đơn', icon: '✅', show: true },
      { to: '/hr/payslips', label: 'Phiếu lương', icon: '💰', show: true },
      { to: '/hr/payroll', label: 'Bảng lương', icon: '💵', show: a.canHR },
      { to: '/hr/staff', label: a.isAdmin || a.has('hcns', 'bgd') ? 'Hồ sơ nhân sự' : 'Hồ sơ của tôi', icon: '🗂️', show: true },
    ]],
    ['Kế toán – Hóa đơn', [
      { to: '/hd/kt', label: 'Bàn làm việc kế toán', icon: '🧾', show: a.isAdmin || a.has('ke_toan') },
      { to: '/hd', label: 'Hóa đơn của tôi', icon: '📮', show: a.isSales },
      // Bản 45: ai thấy 'Hóa đơn của tôi' thì dùng tab Đã ký / Chuyển phát HĐ trong đó — không hiện 2 mục trùng. Kế toán / BGĐ không phải sale vẫn thấy.
      { to: '/hd/luu-tru', label: 'Lưu trữ HĐ đã ký', icon: '🗄️', show: !a.isSales && a.has('ke_toan', 'bgd') }, // bản 41: scan + bản cứng
      { to: '/hd/cp', label: 'Chuyển phát HĐ', icon: '📦', show: !a.isSales && (a.isLead || a.has('ke_toan', 'bgd')) }, // bản 40
      { to: '/hd/ql', label: 'Duyệt giá & tồn HĐ', icon: '✅', show: a.isLead || a.has('ke_toan', 'bgd') },
      { to: '/acc/mine', label: 'Đối soát xe của tôi', icon: '🚚', show: a.isSales },
      { to: '/acc', label: 'Danh sách xe đối soát', icon: '🚚', show: a.isAdmin || a.has('ke_toan') },
      { to: '/hd/to-khai', label: 'Kho tờ khai', icon: '📑', show: a.isAdmin || a.has('ke_toan', 'bgd') }, // bản 80
      { to: '/hd/phap-nhan', label: 'Pháp nhân nhận HĐ', icon: '🏢', show: a.isAdmin || a.has('ke_toan') || a.isSales || a.isLead },
      // Bản 27: ẩn khỏi menu 'Tra cứu yêu cầu · bảng gốc' (#/out) — trùng với Bàn làm việc kế toán / Hóa đơn của tôi; đường dẫn vẫn mở được từ các nút trong trang
      { to: '/acc/approve', label: 'Duyệt mở chặn HĐ', icon: '🔓', show: a.isAdmin || (a.settings.accounting?.approver_ids || []).includes(a.me.id) },
      { to: '/hd/guide', label: 'Hướng dẫn quy trình', icon: '📘', show: a.isSales || a.isLead || a.isAdmin || a.has('ke_toan', 'hcns') },
    ]],
    ['Vận hành', [
      { to: '/tickets', label: 'Claim & hỏi đáp', icon: '❓', show: true },
      { to: '/inventory', label: 'Tồn kho', icon: '📦', show: true },
      { to: '/docs', label: 'Chứng từ', icon: '📁', show: a.canDocs },
      { to: '/guide', label: 'Hướng dẫn tổng quan', icon: '🧭', show: true },
    ]],
    ['Quản trị', [
      { to: '/admin/users', label: 'Nhân sự & phân quyền', icon: '🛡️', show: a.isAdmin },
      { to: '/admin/settings', label: 'Cấu hình', icon: '⚙️', show: a.isAdmin || a.has('hcns', 'ke_toan') },
      { to: '/admin/data', label: 'Dữ liệu · Nhật ký', icon: '🗄️', show: a.isAdmin },
    ]],
  ];
  return groups.map(([g, items]) => [g, items.filter(i => i.show)] as [string, NavItem[]]).filter(([, i]) => i.length);
}

export function Layout({ children, title, actions }: { children: React.ReactNode; title?: React.ReactNode; actions?: React.ReactNode }) {
  const a = useApp(); const { path } = useRoute(); const nav = useNav();
  const [open, setOpen] = useState(false); const [check, setCheck] = useState(false); const [care, setCare] = useState(false); const [reply, setReply] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const side = <SideNav nav={nav} path={path} />;
  return (
    <div className="min-h-screen bg-ink-50 lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-ink-200/70 bg-ink-50 lg:block">{side}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}><div className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm" />
        <aside className="absolute inset-y-0 left-0 w-72 bg-ink-50" onClick={e => e.stopPropagation()}>{side}</aside></div>}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-ink-200/70 bg-white/80 px-3 backdrop-blur-xl sm:px-5">
        <button className="rounded-xl p-1.5 hover:bg-ink-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Menu"><Icon name="menu" /></button>
        <h1 className="min-w-0 flex-1 truncate text-base font-extrabold tracking-tight sm:text-lg">{title}</h1>
        <div className="hidden items-center gap-2 md:flex">{actions}</div>
        <Button size="sm" onClick={() => setReply(true)} title="Câu trả lời mẫu"><span>💬</span><span className="hidden sm:inline">Câu mẫu</span></Button>
        {a.isSales && <>
          <Button size="sm" className="hidden sm:inline-flex" onClick={() => setCheck(true)}>Kiểm tra SĐT / MST</Button>
          <Button size="sm" variant="primary" onClick={() => setCare(true)}><span className="sm:hidden">+ Chăm sóc</span><span className="hidden sm:inline">Ghi chăm sóc nhanh</span></Button>
        </>}
        <span className="hidden text-xs font-medium text-ink-400 xl:inline">{new Date().toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
        <Bell />
      </header>
      {actions && <div className="flex flex-wrap gap-2 border-b border-ink-200 bg-white px-3 py-2 md:hidden">{actions}</div>}
      <main className="mx-auto max-w-[1600px] p-3 sm:p-5">{children}</main>
      <DuplicateCheck open={check} onClose={() => setCheck(false)} />
      <QuickCare open={care} onClose={() => setCare(false)} />
      {reply && <ReplyPicker open onClose={() => setReply(false)} />}
    </div>
  );
}

// ---------- Sidebar dạng nhóm thu gọn (Collapsible) ----------
// Mỗi trang tự bọc <Layout>, nên sidebar được dựng lại mỗi lần chuyển trang. Để menu không "nhảy":
//  · nhóm đang mở + vị trí cuộn lưu ở biến module (và localStorage), dựng lại vẫn y nguyên;
//  · vào 1 trang thuộc nhóm khác → mở nhóm đó, đóng nhóm cũ (kiểu accordion); trang thuộc nhóm đầu (Hôm nay, Bảng tin) giữ nguyên nhóm đang mở;
//  · mục đang chọn chỉ được cuộn tới khi đang khuất.
const NAV_KEY = 'nt_nav_group';
let navGroup: string | null = (() => { try { return localStorage.getItem(NAV_KEY); } catch { return null; } })();
let navScroll = 0;
const hitPath = (path: string, to: string) => to === '/' ? path === '/' : path === to || path.startsWith(to + '/');
function activeTo(nav: [string, NavItem[]][], path: string) {
  let best = ''; for (const [, its] of nav) for (const i of its) if (hitPath(path, i.to) && i.to.length > best.length) best = i.to;
  return best;
}
function SideNav({ nav, path }: { nav: [string, NavItem[]][]; path: string }) {
  const a = useApp(); const ref = useRef<HTMLElement>(null);
  const cur = activeTo(nav, path); const curGroup = nav.find(([, its]) => its.some(i => i.to === cur))?.[0] ?? null;
  const [openG, setOpenG] = useState<string | null>(() => (curGroup ? curGroup : navGroup));
  const setG = (g: string | null) => { navGroup = g; setOpenG(g); try { g ? localStorage.setItem(NAV_KEY, g) : localStorage.removeItem(NAV_KEY); } catch { /* */ } };
  useEffect(() => { if (curGroup && curGroup !== openG) setG(curGroup); else if (curGroup) navGroup = curGroup; }, [curGroup]);
  React.useLayoutEffect(() => {
    const el = ref.current; if (!el) return; el.scrollTop = navScroll;
    const on = el.querySelector('[data-on="1"]') as HTMLElement | null;
    if (on) { const r = on.getBoundingClientRect(), b = el.getBoundingClientRect(); if (r.top < b.top + 60 || r.bottom > b.bottom - 90) on.scrollIntoView({ block: 'center' }); }
  }, []);
  return (
    <nav ref={ref} onScroll={e => { navScroll = (e.target as HTMLElement).scrollTop; }} className="flex h-full flex-col gap-1 overflow-y-auto overscroll-contain px-3 py-4">
      <a href="#/" className="mb-2 flex items-center gap-2.5 px-2">
        <img src="logo-mark.png" alt="" className="h-10 w-10 rounded-xl bg-white object-contain p-0.5 ring-1 ring-ink-100" />
        <span className="leading-tight"><b className="block text-[19px] font-extrabold tracking-tight">nt.team</b><span className="text-xs text-ink-400">Nam Trung Group</span></span>
      </a>
      {nav.map(([g, items]) => {
        const open = !g || openG === g; const hasOn = items.some(i => i.to === cur);
        return (
          <div key={g || '_top'} className={g ? 'rounded-2xl' : 'mb-1'}>
            {g && <button type="button" onClick={() => setG(open ? null : g)} aria-expanded={open}
              className={cx('flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[11.5px] font-bold uppercase tracking-wider transition hover:bg-white',
                open ? 'text-ink-800' : 'text-ink-400')}>
              <span className="flex-1">{g}</span>
              {!open && hasOn && <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />}
              {!open && <span className="rounded-full bg-ink-200/70 px-1.5 text-[10px] font-semibold normal-case tracking-normal text-ink-500">{items.length}</span>}
              <svg viewBox="0 0 24 24" className={cx('h-4 w-4 transition-transform', open ? 'rotate-90' : '')} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
            </button>}
            {open && <div className={g ? 'pb-1' : ''}>{items.map(i => {
              const on = i.to === cur;
              return <a key={i.to} href={'#' + i.to} data-on={on ? '1' : undefined} className={cx('mb-0.5 flex items-center gap-3 rounded-2xl px-3 py-2 text-[14.5px] transition', on ? 'bg-ink-900 font-bold text-white shadow-soft' : 'font-semibold text-ink-600 hover:bg-white hover:text-ink-900')}>
                <span className="w-6 text-center text-[17px] leading-none">{i.icon}</span>{i.label}</a>;
            })}</div>}
          </div>
        );
      })}
      <div className="mt-auto border-t border-ink-200 pt-3">
        <a href="#/account" className="flex items-center gap-2 rounded-2xl px-2 py-1.5 text-sm hover:bg-white">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-hot text-xs font-bold text-white">{(a.me.full_name || a.me.email)[0]?.toUpperCase()}</span>
          <span className="min-w-0 leading-tight"><span className="block truncate font-semibold">{a.me.full_name}</span><span className="block truncate text-[11px] text-ink-400">{a.me.job_level_name || a.me.roles.join(', ')}</span></span>
        </a>
        <button onClick={() => auth.signOut()} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-sm text-ink-500 hover:bg-white"><Icon name="logout" />Đăng xuất</button>
      </div>
    </nav>
  );
}

function Bell() {
  const a = useApp(); const [open, setOpen] = useState(false); const [items, setItems] = useState<any[]>([]);
  const lastId = useRef<number>(0); const loaded = useRef(false);
  // Tiết kiệm băng thông Supabase (egress): danh sách đầy đủ chỉ tải khi mở trang / mở chuông;
  // lượt kiểm tra định kỳ chỉ hỏi "có thông báo mới hơn id cuối không" (thường trả về [] rỗng),
  // và tạm dừng khi tab bị ẩn / máy khóa màn hình.
  const COLS = 'id,title,body,link,read_at,created_at';
  const load = async () => {
    try {
      const rows: any[] = await db.from('notifications').select(COLS).order('created_at', { asc: false }).limit(30);
      if (rows[0]) lastId.current = Math.max(lastId.current, rows[0].id);
      setItems(rows); loaded.current = true;
    } catch { /* ignore */ }
  };
  const poll = async () => {
    if (document.visibilityState === 'hidden') return;
    if (!loaded.current) return load(); // lần tải đầu lỗi → tải lại danh sách, không hiện toast hàng loạt
    try {
      const fresh: any[] = await db.from('notifications').select(COLS).gt('id', lastId.current).order('id', { asc: false }).limit(30);
      if (!fresh.length) return;
      fresh.filter(r => !r.read_at).reverse().forEach(r => {
        toast.info(r.body || '', r.title, () => r.link && (location.hash = r.link));
        if (!pushActive()) showSystemNotification(r.title, r.body || '', r.link); // có thông báo đẩy rồi thì không hiện trùng
      });
      lastId.current = Math.max(lastId.current, fresh[0].id);
      setItems(old => [...fresh, ...old.filter(o => !fresh.some(f => f.id === o.id))].slice(0, 30));
    } catch { /* ignore */ }
  };
  useEffect(() => {
    load(); ensurePush();
    const t = setInterval(poll, 60_000);
    const onVis = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  const unread = items.filter(i => !i.read_at).length;
  const markAll = async () => { await db.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null); load(); a.refreshMe(); };
  return (
    <div className="relative">
      <button onClick={() => { if (!open) load(); setOpen(o => !o); }} className="relative rounded-xl p-2 hover:bg-ink-100" aria-label="Thông báo">
        <Icon name="bell" />{unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && <div className="absolute right-0 top-11 z-50 w-[min(92vw,380px)] rounded-xl border border-ink-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-ink-100 px-4 py-2.5"><b className="text-sm">Thông báo</b>
          <button className="text-xs text-brand-700" onClick={markAll}>Đánh dấu đã đọc</button></div>
        <div className="max-h-[60vh] overflow-y-auto">
          {items.length === 0 && <div className="p-6 text-center text-sm text-ink-400">Chưa có thông báo</div>}
          {items.map(n => <button key={n.id} onClick={async () => { setOpen(false); if (!n.read_at) await db.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id); if (n.link) location.hash = n.link; load(); }}
            className={cx('block w-full border-b border-ink-50 px-4 py-2.5 text-left hover:bg-ink-50', !n.read_at && 'bg-brand-50/50')}>
            <div className="text-sm font-medium">{n.title}</div>{n.body && <div className="line-clamp-2 text-xs text-ink-500">{n.body}</div>}
            <div className="mt-0.5 text-[11px] text-ink-400">{fmtDateTime(n.created_at)}</div></button>)}
        </div>
      </div>}
    </div>
  );
}

export async function showSystemNotification(title: string, body: string, link?: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    const opts: any = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { link } };
    if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
  } catch { /* ignore */ }
}
