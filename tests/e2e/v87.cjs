// v87: Sổ hóa đơn → Đối chiếu MISA. Dữ liệu giả, tự nạp; file MISA giả dựng bằng python3 + openpyxl (gộp ô, dòng lọc, dòng Tổng cộng như file thật).
// Cần: build với SUPABASE_URL=http://localhost:54321 rồi restart.sh
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
const BASE = 'http://localhost:8080/'; const SHOTS = process.env.SHOTS || '/tmp/v87-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const errors = []; const ok = (c, m) => { if (!c) { errors.push('FAIL ' + m); console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const sql = q => execFileSync('psql', ['-h', '/var/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', 'nt_e2e', '-Atqv', 'ON_ERROR_STOP=1', '-c', q]).toString().trim();
(async () => {
  sql(`update profiles set manager_id = (select id from profiles where email='lead@nt.vn') where email='b@nt.vn';
    insert into acc_trucks(id, name, truck_date) select ('00000000-0000-0000-0084-'||lpad(k::text,12,'0'))::uuid, 'XH2612'||lpad(k::text,2,'0')||'001', date '2026-12-01'+k from generate_series(1,20) k;
    insert into acc_lines(truck_id, line_key, luong, status, sale_id, md, ma_dong, hh, apt_stt, ten_apt, sl_apt, dvt_apt, gia_nhap, gia_khach, bien_nt, issues)
      select ('00000000-0000-0000-0084-'||lpad((1+k%20)::text,12,'0'))::uuid, 'L'||k, 'A', case when k%50=0 then 'blocked' else 'ok' end, (select id from profiles where email=case when k%2=0 then 'a@nt.vn' else 'b@nt.vn' end), 'MD'||(3000+k%300), 'MD'||(3000+k%300)||'-'||k, 'HH'||k, k, (array['Ghế massage toàn thân','Máy hút bụi cầm tay','Kệ thép để hàng','Đèn LED âm trần'])[1+k%4]||' mẫu '||k, 10+k%90, 'chiếc', 100000+k, 103000+k, 0.03, case when k%50=0 then array['Thiếu giá khách'] else '{}'::text[] end from generate_series(1,1600) k;
    insert into out_items(id, ma_hang, part, ten, dvt, vat, sl_nhap, dg_nhap, md, sale_id, gia_khach, so_hd_vao, ngay_vao, acc_line_id)
      select l.id, l.ma_dong||'-1', 1, l.ten_apt, 'chiếc', 0.08, l.sl_apt, l.gia_nhap, l.md, l.sale_id, l.gia_khach, (2000+l.apt_stt%60)::text, '2026-12-05', l.id from acc_lines l where l.apt_stt <= 1200;
    insert into out_invoices(id, code, sale_id, buyer_name, tax_code, status, so_hd, ngay_hd, ma_tra_cuu, status_at)
      select t.id, 'XHD'||lpad(l.apt_stt::text,5,'0'), t.sale_id, (array['CÔNG TY TNHH ĐẠI PHÁT','HỘ KINH DOANH HÒA BÌNH','CÔNG TY CP MINH ANH'])[1+l.apt_stt%3], '01084'||lpad((l.apt_stt%3)::text,5,'0'), s, case when s='da_ky' then l.apt_stt::text end, case when s='da_ky' then date '2026-12-06'+(l.apt_stt%20) end, case when s='da_ky' then 'TC'||l.apt_stt||'ABCD' end, now() - l.apt_stt * interval '1 minute'
        from out_items t join acc_lines l on l.id=t.acc_line_id cross join lateral (select case when l.apt_stt<=16 then 'da_nhap' when l.apt_stt<=24 then 'tra_sua' when l.apt_stt<=30 then 'soan' when l.apt_stt<=40 then 'cho_nhap' when l.apt_stt<=46 then 'xac_nhan_ky' else 'da_ky' end s) z;
    insert into out_invoice_lines(invoice_id, item_id, sl, don_gia) select id, id, sl_nhap, gia_khach from out_items; analyze;`);
  // 1 phần hàng chưa xuất, nhập từ tháng 11, thiếu ngày, thiếu số HĐ
  sql(`update out_invoice_lines l set sl = 1 from out_items t where t.id = l.item_id and (t.stt_so is null) and t.ma_hang like '%0-1';
    update out_items set ngay_vao = '2026-11-10' where so_hd_vao in ('2001','2002','2003'); update out_items set ngay_vao = null where so_hd_vao = '2004'; update out_invoices set so_hd = null where so_hd in ('100','101','102');
    update out_invoices set created_at = coalesce(ngay_hd::timestamptz, created_at); update out_invoices set status = 'cho_duyet_gia' where code = 'XHD00001'; delete from out_invoice_lines where invoice_id = (select id from out_invoices where code = 'XHD00020'); analyze;`);
  // MISA giả: 100 mã chưa ghi xuất, 1 mã chỉ MISA, 1 mã khác tên mã, 1 mã lệch nhập, 1 mã ERP không có trên MISA
  const rows = JSON.parse(sql(`select json_agg(json_build_array(ma_hang, ten, dvt, sl_nhap, round(sl_nhap*dg_nhap), case when coalesce(ky, 0) > 0 and rn > 100 then ky end, case when coalesce(ky, 0) > 0 and rn > 100 then round(ky*dg_nhap) end) order by rn)
    from (select t.*, row_number() over (order by coalesce(k.ky, 0) desc, t.ma_hang) rn, k.ky from out_items t left join lateral (select sum(l.sl) ky from out_invoice_lines l join out_invoices i on i.id = l.invoice_id where l.item_id = t.id and i.status = 'da_ky') k on true) z`));
  rows[200][0] = 'HH-KHAC-MA'; rows[201][3] += 5; rows.splice(202, 1); rows.push(['HH00010-2369-LC', 'Áo ngực nữ từ vải dệt kim', 'Chiếc', 2, 83030, null, null]);
  fs.writeFileSync(SHOTS + '/rows.json', JSON.stringify(rows));
  execFileSync('python3', ['-I', '-c', `
import json,sys
from openpyxl import Workbook
d=json.load(open(sys.argv[1])); wb=Workbook(); w=wb.active
w['A1']='TỔNG HỢP TỒN KHO'; w.merge_cells('A1:L1'); w['A2']='Kho: Kho hàng hóa, Năm 2026'; w.merge_cells('A2:L2')
for c,t in zip('ABCD',['Tên kho','Mã hàng','Tên hàng','ĐVT']): w[c+'4']=t; w.merge_cells(c+'4:'+c+'5')
for c,e,t in [('E','F','Đầu kỳ'),('G','H','Nhập kho'),('I','J','Xuất kho'),('K','L','Cuối kỳ')]: w[c+'4']=t; w.merge_cells(c+'4:'+e+'4'); w[c+'5']='Số lượng'; w[e+'5']='Giá trị'
w.auto_filter.ref='A6:L6'; r=7; T=[0]*6
for m,t,u,n,gn,x,gx in d:
  k=[n,gn,x,gx,n-(x or 0) or None,gn-(gx or 0) or None]; w.append(['Kho hàng hóa',m,t,u,None,None]+k) if r>7 else [w.cell(7,i+1,v) for i,v in enumerate(['Kho hàng hóa',m,t,u,None,None]+k)]; r+=1; T=[a+(b or 0) for a,b in zip(T,k)]
w.append(['Tổng cộng',None,None,None,None,None]+T); wb.save(sys.argv[2])`, SHOTS + '/rows.json', SHOTS + '/misa.xlsx']);
  const browser = await chromium.launch(); const H = { timeout: 8000 };
  const login = async (email, vp = { width: 1440, height: 1100 }) => { const p = await (await browser.newContext({ viewport: vp, deviceScaleFactor: 2, acceptDownloads: true, isMobile: vp.width < 600, hasTouch: vp.width < 600 })).newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errors.push(`[${email}] PAGEERROR ${e.message}`));
    await p.goto(BASE); await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'Test1234!'); await p.click('button[type=submit]'); await p.waitForSelector('h2.display', H); return p; };
  const chip = async (p, t) => Number((await p.locator(`button.rounded-full:has-text("${t}") span`).first().textContent()).replace(/\D/g, ''));
  const k = await login('kt@nt.vn'); await k.goto(BASE + '#/hd/ql?tab=misa'); await k.waitForSelector('text=Tổng hợp tồn kho'); let t0 = Date.now();
  await k.setInputFiles('input[type=file]', SHOTS + '/misa.xlsx'); await k.waitForSelector('text=tiền theo giá nhập', H); console.log('  đọc + so', Date.now() - t0, 'ms');
  ok(await k.inputValue('input[type=date] >> nth=0') === '2026-01-01' && await k.inputValue('input[type=date] >> nth=1') === '2026-12-31', 'tự nhận kỳ Năm 2026'); ok(await k.locator('text=Cộng các dòng không bằng').count() === 0, 'dòng Tổng cộng khớp, không cảnh báo');
  ok(await chip(k, 'MISA chưa xuất kho đủ') === 100, '100 mã MISA chưa xuất'); ok(await chip(k, 'Lệch SL nhập') === 1 && await chip(k, 'Nghi cùng hàng, khác mã') === 1 && await chip(k, 'MISA có phát sinh, ERP không có') === 1 && await chip(k, 'Chỉ có trên ERP') === 1, 'lệch nhập / khác mã / chỉ 1 bên: mỗi loại 1'); ok(await chip(k, 'Khớp') === 1097, 'khớp 1.097 mã');
  await k.waitForTimeout(300); await k.screenshot({ path: SHOTS + '/1-doi-chieu.png' });
  ok(await k.locator('text=Việc cần làm').count() === 1 && await k.locator('text=Khớp — yên tâm').count() === 1, 'có kết luận và việc cần làm');
  await k.fill('input[type=date] >> nth=0', '2026-10-01'); await k.waitForSelector('text=khác kỳ trong file'); await k.click('button:has-text("Về đúng kỳ file")'); ok(await k.inputValue('input[type=date] >> nth=0') === '2026-01-01' && await k.locator('text=khác kỳ trong file').count() === 0, 'đổi kỳ khác file → cảnh báo, bấm về đúng kỳ'); await k.waitForSelector('text=Việc cần làm');
  await k.click('button.rounded-full:has-text("Nghi cùng hàng")'); await k.waitForSelector('text=HH-KHAC-MA'); await k.screenshot({ path: SHOTS + '/2-khac-ma.png' }); await k.click('button.rounded-full:has-text("Tất cả")');
  await k.click('button.rounded-full:has-text("MISA chưa xuất kho đủ")'); const [dl] = await Promise.all([k.waitForEvent('download', H), k.click('button:has-text("⬇ Excel (100 mã)")')]); fs.copyFileSync(await dl.path(), SHOTS + '/lech.xlsx'); ok(true, 'Excel phần lệch');
  // Bản 90: kế toán sửa giá nhập 1 dòng chưa lên phiếu
  await k.click('button:has-text("Nhập – Xuất – Tồn")'); await k.click('button:has-text("Từ đầu đến nay")'); await k.fill('input[placeholder*="Tìm mọi thông tin"]', 'MD3020-20-1'); await k.locator('button[title="Sửa giá nhập"]').first().waitFor();
  const truoc = sql(`select count(*) from out_events where action='sua_gia_nhap'`); await k.locator('button[title="Sửa giá nhập"]').first().click(); await k.fill('input[inputmode=decimal]', '12.345'); await k.locator('input[inputmode=decimal]').locator('xpath=following::input[1]').fill('Theo HĐ thử'); await k.click('button:has-text("Lưu giá mới")'); await k.waitForSelector('text=Đã sửa giá nhập');
  ok(Number(sql(`select count(*) from out_events where action='sua_gia_nhap' and (data->>'gia_moi')::numeric = 12345`)) === Number(truoc) + 1, 'sửa giá nhập được lưu');
  await k.fill('input[placeholder*="Tìm mọi thông tin"]', ''); await k.waitForTimeout(800);
  // xuất mẫu MISA từ ERP rồi nạp lại → khớp 100%
  await k.click('button:has-text("Nhập – Xuất – Tồn")'); await k.waitForTimeout(500); const [d2] = await Promise.all([k.waitForEvent('download', H), k.click('button:has-text("Mẫu tồn kho MISA")')]); fs.copyFileSync(await d2.path(), SHOTS + '/mau.xlsx');
  await k.click('button:has-text("Đối chiếu MISA")'); ok(await k.locator('text=misa.xlsx').count() === 1, 'đổi tab vẫn giữ file'); await k.setInputFiles('input[type=file]', SHOTS + '/mau.xlsx'); await k.waitForSelector('text=mau.xlsx'); await k.waitForSelector('text=Không đọc được kỳ'); await k.waitForTimeout(700); ok(await chip(k, 'Khớp') === 1200, 'mẫu MISA từ ERP nạp lại: khớp 1.200/1.200 mã');
  fs.writeFileSync(SHOTS + '/sai.csv', 'a,b\n1,2'); await k.setInputFiles('input[type=file]', SHOTS + '/sai.csv'); await k.waitForSelector('text=Không thấy cột'); ok(true, 'file sai loại → báo rõ');
  const l = await login('lead@nt.vn', { width: 390, height: 844 }); await l.goto(BASE + '#/hd/ql'); await l.waitForSelector('text=Tồn cuối kỳ'); ok(await l.locator('button:has-text("Đối chiếu MISA")').count() === 0, 'trưởng nhóm không thấy tab'); await l.goto(BASE + '#/hd/ql?tab=misa'); await l.waitForSelector('text=cần xem đủ hàng'); ok(true, 'gõ thẳng đường dẫn cũng chặn');
  const m = await login('kt@nt.vn', { width: 390, height: 844 }); await m.goto(BASE + '#/hd/ql?tab=misa'); await m.waitForSelector('text=Nạp file MISA'); await m.setInputFiles('input[type=file]', SHOTS + '/misa.xlsx'); await m.waitForSelector('text=tiền theo giá nhập', H); await m.waitForTimeout(300); ok(await m.evaluate(() => document.documentElement.scrollWidth) === 390, 'điện thoại không tràn ngang'); await m.screenshot({ path: SHOTS + '/3-mobile.png' });
  await browser.close(); console.log(errors.length ? errors.join('\n') : 'V87 E2E OK'); process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(errors.join('\n'), e); process.exit(1); });
