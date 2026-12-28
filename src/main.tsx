import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { auth, Session } from './lib/sb';
import { AppProvider, loadContext, useApp, useRoute } from './state';
import { Toaster, Loading, Button } from './components/ui';
import { Layout, canOpen } from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Today from './pages/Today';
import Timesheet from './pages/hr/Timesheet';
import Staff from './pages/hr/Staff';
import Library from './pages/crm/Library';
import Replies from './pages/crm/Replies';
import Inventory from './pages/Inventory';
import Customers from './pages/crm/Customers';
import Quotes from './pages/crm/Quotes';
import QuoteEditor from './pages/crm/QuoteEditor';
import Daily from './pages/crm/Daily';
import Reports from './pages/crm/Reports';
import Support from './pages/Support';
import Docs from './pages/Docs';
import Attendance from './pages/hr/Attendance';
import Leave from './pages/hr/Leave';
import Approvals from './pages/hr/Approvals';
import { Payroll, Payslips, PayslipView } from './pages/hr/Payroll';
import Kpi from './pages/Kpi';
import News from './pages/News';
import Tickets from './pages/Tickets';
import Users from './pages/admin/Users';
import Settings from './pages/admin/Settings';
import DataAdmin from './pages/admin/Data';
import Account from './pages/Account';
import Acc from './pages/acc/Acc';
import { AccApprove, AccMine } from './pages/acc/Mine';
import { KhoToKhai } from './pages/hd/ToKhai';
import { HdKeToan, HdLuuTru, HdSale } from './pages/hd/Hd';
import SoHd from './pages/hd/SoHd';
import ChuyenPhat from './pages/hd/ChuyenPhat';
import PhapNhan from './pages/hd/PhapNhan';
import { HdGuide, SystemGuide } from './pages/Guide';

const routes: Record<string, React.FC> = {
  '/': Today, '/dashboard': Dashboard, '/hr/timesheet': Timesheet, '/hr/staff': Staff, '/crm/library': Library, '/crm/replies': Replies, '/inventory': Inventory,
  '/crm/customers': Customers, '/crm/customer': Customers,
  '/crm/quotes': Quotes, '/crm/quote': QuoteEditor,
  '/crm/daily': Daily, '/crm/reports': Reports,
  '/support': Support, '/docs': Docs, '/news': News, '/tickets': Tickets, '/kpi': Kpi,
  '/hr/attendance': Attendance, '/hr/leave': Leave, '/hr/approvals': Approvals,
  '/hr/payroll': Payroll, '/hr/payslips': Payslips, '/hr/payslip': PayslipView,
  '/admin/users': Users, '/admin/settings': Settings, '/admin/data': DataAdmin,
  '/account': Account, '/acc': Acc, '/acc/mine': AccMine, '/acc/approve': AccApprove, '/out': OutRedirect, '/hd': HdSale, '/hd/kt': HdKeToan, '/hd/ql': SoHd, '/hd/guide': HdGuide, '/hd/phap-nhan': PhapNhan, '/hd/cp': ChuyenPhat, '/hd/luu-tru': HdLuuTru, '/hd/to-khai': KhoToKhai, '/guide': SystemGuide,
};

// Bản 28: trang cũ "Xuất HĐ đầu ra" (#/out) đã ẩn — mọi link cũ (thông báo, đánh dấu) chuyển về màn hình mới, giữ ?inv=
function OutRedirect() {
  const a = useApp(); const { query } = useRoute();
  useEffect(() => { const to = (a.isAdmin || a.has('ke_toan') ? '/hd/kt' : '/hd') + (query.inv ? '?inv=' + query.inv : '');
    location.replace(location.pathname + location.search + '#' + to); }, []); // replace: không để lại #/out trong lịch sử, hashchange tự phát
  return <div className="grid min-h-screen place-items-center"><Loading text="Đang chuyển sang màn hình Hóa đơn…" /></div>;
}

function Router() {
  const { path } = useRoute(); const a = useApp();
  const Page = routes[path];
  useEffect(() => { window.scrollTo(0, 0); }, [path]);
  if (!Page) return <Layout title="Không tìm thấy"><div className="p-8 text-center">Trang không tồn tại. <a className="text-brand-700" href="#/">Về trang chủ</a></div></Layout>;
  if (!canOpen(a, path)) return <Layout title="Không có quyền truy cập"><div className="mx-auto max-w-md rounded-2xl border border-ink-200 bg-white p-8 text-center text-sm">
    <div className="mb-2 text-3xl">🔒</div>Bạn không có quyền vào mục này. Cần quyền thì báo Admin / Ban giám đốc.<br /><a className="mt-3 inline-block font-semibold text-brand-700" href="#/">Về trang Hôm nay</a></div></Layout>;
  return <Page />;
}

function App() {
  const [session, setSession] = useState<Session | null>(auth.session);
  const [ctx, setCtx] = useState<Awaited<ReturnType<typeof loadContext>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => auth.onChange(s => setSession(s)) as any, []);
  useEffect(() => {
    setCtx(null); setErr(null);
    if (!session) return;
    loadContext().then(c => { if (!c.me) throw new Error('Tài khoản chưa được kích hoạt hoặc đã bị khóa. Liên hệ quản trị.'); setCtx(c); }).catch(e => setErr(e.message));
  }, [session?.access_token && session.user?.id, session === null]);
  if (!session || new URLSearchParams(location.search).get('preview') === 'login') return <Login />;
  if (err) return <div className="grid min-h-screen place-items-center p-6"><div className="max-w-md rounded-xl border bg-white p-6 text-center">
    <p className="mb-4 text-sm text-red-700">{err}</p><Button onClick={() => auth.signOut()}>Đăng xuất</Button></div></div>;
  if (!ctx) return <div className="grid min-h-screen place-items-center"><Loading text="Đang tải dữ liệu…" /></div>;
  return <AppProvider initial={ctx}><Router /></AppProvider>;
}

const recovery = auth.consumeUrlToken();
if (recovery === 'recovery' || recovery === 'invite' || recovery === 'signup') sessionStorage.setItem('nt_recovery', '1');
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // Bản 28: chạm thông báo khi app đang mở → service worker báo đường dẫn, mở đúng mục
  navigator.serviceWorker.addEventListener('message', e => { const l = e.data && e.data.link; if (typeof l === 'string' && l.startsWith('#')) location.hash = l; });
}
createRoot(document.getElementById('root')!).render(<><App /><Toaster /></>);
