# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Tổng quan

ERP/CRM nội bộ của Công ty TNHH DV&TM Quốc tế Nam Trung (tiếng Việt toàn bộ: UI, comment, commit, README). Phạm vi: CRM kinh doanh (khách, báo giá, duyệt giá), chấm công/nghỉ phép/lương/hoa hồng/KPI, và **Kế toán – Hóa đơn** (đối soát APT ↔ file xe, yêu cầu xuất HĐ, tạo nháp MISA meInvoice, bộ chứng từ). Không quản lý đơn XNK/Logistics. `README.md` là nhật ký theo từng "Bản N" (đặc tả nghiệp vụ chi tiết) — đọc phần Bản liên quan trước khi sửa một tính năng.

## Lệnh

```bash
npm install
npm test                                   # unit test (tsx --test tests/*.test.ts)
npx tsx --test tests/quote-calc.test.ts    # chạy 1 file test
npx tsx --test --test-name-pattern="tên" tests/doisoat.test.ts   # lọc theo tên test
npm run db:test                            # migrations + RLS + nghiệp vụ trên PostgreSQL thật (scripts/test-db.sh)
npm run db:bundle                          # gộp supabase/00_extensions.sql + migrations → supabase/setup.sql
npm run build                              # esbuild + tailwind → dist/ (scripts/build.mjs)
```

- Không có linter / typecheck script; không có dev server. Muốn xem app: `npm run build` rồi serve `dist/` (hoặc dùng `tests/e2e/serve.mjs`).
- `db:test` cần PostgreSQL: dùng `PGHOST`/`PGPORT`/`PGUSER` (mặc định socket `/var/tmp/pg`, cổng 5433; CI dùng `localhost:5432`, `PGPASSWORD=postgres`). Nó tạo DB `nt_test`, nạp `supabase/tests/00_supabase_stub.sql` (giả lập `auth`, `storage`, `net`, `cron`, các role Supabase), chạy **toàn bộ** `supabase/migrations/*.sql` theo thứ tự, rồi `supabase/tests/[1-9]*.sql`. Test SQL fail = `ON_ERROR_STOP`.
- Test e2e giao diện (`tests/e2e/*.cjs`, Playwright + PostgREST giả lập) chạy tay, không nằm trong CI. `tests/fixtures/` bị gitignore (file mẫu thật để ngoài repo, truyền qua biến `FX`).
- CI (`.github/workflows/deploy.yml`): push `main` → `npm test` + `db:test` → build → deploy GitHub Pages. `SUPABASE_URL`/`SUPABASE_ANON_KEY` (repo vars) ghi đè `public/config.js` khi build.

## Kiến trúc

**Frontend** (`src/`): React 19 + TypeScript, build tĩnh bằng esbuild, Tailwind 3 (palette `ink`/`brand`/`nt` trong `tailwind.config.cjs`). Không dùng router/state library: `src/main.tsx` có bảng `routes` (hash route `#/hd/kt`…) và `canOpen()` trong `components/Layout.tsx` kiểm quyền vào trang; `src/state.tsx` giữ context người dùng + quyền (`a.isAdmin`, `a.has('ke_toan')`). Thêm trang = tạo component trong `src/pages/**`, đăng ký trong `routes`, thêm vào menu/`canOpen` ở Layout.

**Không có backend riêng.** `src/lib/sb.ts` là client Supabase tự viết bằng `fetch` (Auth + PostgREST + Storage, không dùng `@supabase/supabase-js`). Logic nghiệp vụ nằm ở **hàm PostgreSQL** gọi qua `sb.rpc('ten_ham', args)` và được bảo vệ bằng **RLS + `security definer`**; server luôn kiểm lại (khung giá, quyền, trạng thái), không tin số từ trình duyệt. Vì vậy thay đổi nghiệp vụ thường nằm ở migration SQL, không phải ở TS.

**Database** (`supabase/`):
- `migrations/NNNN_*.sql` đánh số tăng dần (hiện tới `0068_v63.sql`; tên theo "Bản"). Cập nhật schema = thêm migration mới, **không sửa migration cũ**; mỗi migration nâng cấp tự tạo bản sao lưu schema `bk_…` trước khi đổi. Hàm đổi chữ ký thì `drop function` rồi `create` lại + `revoke … from public, anon` + `grant execute … to authenticated`. Schema `app` chứa hàm nội bộ, `public` chứa RPC/bảng; đầu file đặt `set search_path = public, app, extensions;`.
- `setup.sql` là file **sinh ra** từ `npm run db:bundle` (dán vào SQL Editor lần đầu) — chạy lại bundle sau khi thêm migration, không sửa tay.
- `tests/*.sql`: mỗi bản có test SQL riêng (`99x_vNN.sql`), chạy sau migrations.
- `functions/{misa,mst,hdky,push}`: Supabase Edge Functions (Deno), triển khai tay (dán vào Dashboard, tắt Verify JWT, tự kiểm phiên). `tests/misa-guard.test.ts` quét repo để chặn mọi lời gọi MISA ngoài 7 đường `/invoiceweb/*` cho phép (không phát hành/ký số) và khóa bí mật trong code — đừng thêm endpoint MISA mới mà không cập nhật test này một cách có chủ đích.
- pg_cron + pg_net lo tác vụ định kỳ (Telegram, đối soát MISA 15 phút, quét tải PDF HĐ đã ký…).

**Logic thuần phía client (`src/lib/`)** được unit test bằng `tests/*.test.ts`: `quote-calc.ts` (công thức báo giá, ca vàng BG2610-0003), `doisoat.ts` (đối soát APT ↔ file xe, ghép theo mã khai báo + SL, không ghép theo tên), `hdxml.ts`/`hdapt.ts`/`hdfile.ts` (đọc XML/Excel/PDF hóa đơn), `misa.ts` (dựng payload MISA), `hdDocs.ts`/`hdPrint.ts` (bộ chứng từ ĐĐH/BBGN/HĐ từ mẫu `public/mau-hd/*.docx` với placeholder `{{...}}`), `xlsx.ts`/`zip.ts`/`pdf.ts` (tự cài đặt, pdf.js tự host ở `vendor/pdfjs`). Test dùng file mẫu thật trong `tests/fixtures/` nên một số test có thể bỏ qua/thất bại nếu thiếu fixture.

**Tích hợp ngoài:** Google Drive qua Apps Script (vé dùng 1 lần, mã file Drive không ra trình duyệt — `lib/drive.ts`), MISA meInvoice (edge function `misa`), tra MST (Xinvoice → VietQR dự phòng, cache `mst_cache`), Telegram (pg_net), Web Push (`public/sw.js`, edge function `push`). PWA: `__BUILD__` trong `index.html`/`sw.js` được build thay bằng `BUILD_ID`.

## Quy ước làm việc

- Mỗi thay đổi là một "Bản N": migration `00NN_vNN.sql` + test `supabase/tests/99x_vNN.sql` (+ test TS nếu có logic client) + thêm mục "## Bản N — …" vào `README.md`. Commit/PR đặt tên "Bản N: …".
- **Tên xuất HĐ cho khách = tên trên HĐ chính thức APT** (`out_items.ten`, lấy từ XML / sổ kế toán). `acc_lines.ten_apt` (tên nháp) chỉ dùng để *tìm* dòng nháp trong `src/lib/hdapt.ts` / `app.out_item_match`; không bao giờ ghi tên nháp vào `out_items.ten` hay dùng nó trong Excel MISA, API MISA, chứng từ (Bản 64).
- `public/config.js` chứa URL + publishable key của Supabase (công khai, an toàn nhờ RLS). Tuyệt đối không đưa `service_role` key hay bí mật MISA/Drive vào frontend hoặc repo.
- Ngôn ngữ: mọi chuỗi giao diện, thông báo lỗi và comment viết tiếng Việt; giữ thống nhất thuật ngữ nghiệp vụ hiện có (phiếu, pháp nhân, đối soát, nháp, đã ký…).
