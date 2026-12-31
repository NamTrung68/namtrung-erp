# ERP Nam Trung

Hệ thống quản trị nội bộ Công ty TNHH DV&TM Quốc tế Nam Trung: CRM kinh doanh (khách hàng, chăm sóc, chống trùng, báo giá, duyệt giá, bản in + VietQR), chứng từ, chấm công selfie + IP, nghỉ phép, tính lương + hoa hồng lũy tiến, KPI & Bảng Phong Thần, bảng tin, ticket, gọi hỗ trợ, thông báo trong ứng dụng + Telegram.

**Không** quản lý đơn hàng XNK/Logistics — chỉ nhận file Excel "BC Lợi nhuận" để tính hoa hồng.

## Kiến trúc

| Lớp | Công nghệ | Ghi chú |
| --- | --- | --- |
| Giao diện | React 19 + TypeScript, Tailwind, build bằng esbuild → web tĩnh | Chạy trên GitHub Pages, cài được như ứng dụng (PWA) |
| Dữ liệu, đăng nhập, file | Supabase (PostgreSQL, Auth, Storage) | Toàn bộ quyền kiểm tra bằng Row Level Security + hàm SQL |
| Nghiệp vụ | Hàm PostgreSQL (`supabase/migrations`) + công thức báo giá `src/lib/quote-calc.ts` | Server kiểm lại khung giá CẤM/DUYỆT, không tin số từ trình duyệt |
| Tác vụ định kỳ | pg_cron | 05:00 kho khách ngủ + hết hạn báo giá · 09:00 tóm tắt Telegram · 18:05 nhắc báo cáo · ngày 1 cộng phép · 01/07 hủy phép năm cũ |
| Telegram | pg_net gọi Bot API | Token lưu trong bảng bí mật, không ai đọc được qua API |

## Triển khai lần đầu

1. **Supabase** → project `erp-core` → *SQL Editor* → dán toàn bộ `supabase/setup.sql` → *Run*.
2. **Authentication → Sign In / Providers → Email**: tắt *Confirm email* (hệ thống chỉ cho email đã được mời đăng ký; gói free chỉ gửi được vài email/giờ).
   **Authentication → URL Configuration**: *Site URL* = địa chỉ GitHub Pages của app.
3. **Project Settings → API**: lấy *Project URL* và *anon public key*, ghi vào `public/config.js` (hoặc biến repo `SUPABASE_URL`, `SUPABASE_ANON_KEY`). Không bao giờ dùng `service_role` key ở frontend.
4. **GitHub** → *Settings → Pages → Source: GitHub Actions*. Mỗi lần push lên `main`, workflow chạy test rồi deploy.
5. Tài khoản Admin đầu tiên: Supabase → Authentication → Users → Invite user (email đã có trong lời mời sẵn) → mở email, đặt mật khẩu. Sau đó Admin tạo tài khoản nhân sự trong *Nhân sự & quyền* (kèm mật khẩu tạm). Không có tự đăng ký.
6. *Cấu hình → Chấm công*: bấm "Thêm IP hiện tại" khi đang ở văn phòng. *Cấu hình → Telegram*: dán token bot + chat id nhóm, bấm *Gửi tin thử*.

Cập nhật database sau này: tạo file migration mới `supabase/migrations/00NN_*.sql`, chạy trong SQL Editor, commit.

## Phát triển & kiểm thử

```bash
npm install
npm test                 # công thức báo giá (ca vàng BG2610-0003)
npm run db:test          # migrations + RLS + luồng nghiệp vụ trên PostgreSQL 16 (biến PGHOST/PGPORT)
npm run db:bundle        # gộp migrations → supabase/setup.sql
npm run build            # → dist/
```

`tests/e2e/` chứa môi trường giả lập Supabase cục bộ (PostgREST thật + Auth/Storage giả) và kịch bản Playwright cho giao diện.

## Sao lưu

- Gói Free không có backup tự động: định kỳ *Database → Backups* hoặc `pg_dump` bằng connection string (giữ ở nơi an toàn, mã hóa).
- Nâng gói Pro khi database > 300 MB hoặc khi đưa lương thật vào dùng (có backup hằng ngày).

## Phân quyền tóm tắt

- Sale thấy khách, báo giá, KPI, công, phiếu lương **của mình**; Trưởng nhóm/Trưởng phòng thấy toàn bộ cấp dưới (theo "Quản lý trực tiếp").
- Duyệt phá khung giá: Trưởng phòng KD trở lên. Duyệt nghỉ/đơn công: quản lý trực tiếp hoặc người được ủy quyền, HCNS.
- Lương: chính chủ, quản lý cấp trên, HCNS, Kế toán, BGĐ.
- Chứng từ: Chuyên viên trở lên và Kế toán. Nhân viên, Thử việc không xem.

## Sao lưu & khôi phục

- **Database**: *Dữ liệu · Nhật ký → Sao lưu & khôi phục*. Mỗi bản sao lưu là 1 schema `bk_YYYYMMDD_HHMMSS` (giữ 5 bản gần nhất). Mỗi migration nâng cấp tự tạo 1 bản trước khi thay đổi.
  Khôi phục 1 bảng: SQL Editor → `select public.backup_restore_table('bk_…', 'customers');`
- **Tải về máy**: nút "Tải file sao lưu (.zip)" — JSON từng bảng, nên cất lên Google Drive hằng tuần.
- **Phần mềm**: mỗi bản có nhánh `backup-ban-N` trên GitHub. Quay lại: chạy lại workflow *Test & Deploy* trên nhánh đó, hoặc `git revert` các commit sau nó.

## File PDF hóa đơn (bản 20)

- PDF hóa đơn nháp / đã ký từ MISA lưu **kín** trên Google Drive (`ERP_NAMTRUNG/HD nhap/<tháng>/<sale>`, `ERP_NAMTRUNG/HD da ky/<tháng>/<sale>`), không chia sẻ. Supabase chỉ giữ mã file, không trả mã này ra trình duyệt.
- Tên file chuẩn: `NHAP_<MST|CCCD>_<Tổng tiền>_<yyyymmdd>_<stt>.pdf`, `KY_<Ký hiệu>-<Số HĐ>_<MST|CCCD>_<Tổng tiền>.pdf`. Tên khác thì ERP đọc chữ trong PDF (pdf.js tự host ở `vendor/pdfjs`).
- Xem / tải lên đều qua **vé dùng 1 lần** (`out_file_ticket`, `drive_upload_tickets`, hết hạn 2 / 30 phút). Apps Script đổi vé bằng `drive_redeem` kèm `BACKUP_TOKEN`. Không còn `UPLOAD_KEY`.
- Quyền: sale của phiếu, cấp trên theo cây nhân sự, Kế toán / Admin / BGĐ. Tải PDF lên: Kế toán / Admin / BGĐ. Mỗi lần xem ghi `audit_logs` (`VIEW_HD_FILE`).
- Bản nháp mới (v2…) → phiếu quay về "Đã xuất nháp — chờ sale", xác nhận ký bản cũ tự hủy, sale được báo. Bản đã ký → phiếu "Đã ký", điền số HĐ.
- Kiểm thử giao diện: `tests/e2e/v20.cjs` + `tests/e2e/apps-script-mock.mjs` (PDF mẫu để ngoài repo, biến `FX`).

## Kế toán – Hóa đơn (bản 23)

Đặc tả đầy đủ: tài liệu “Đặc tả Kế toán – Hóa đơn (Bản 23)” trên claude.ai. Nâng cấp: chạy `supabase/migrations/0030_v23.sql` trong SQL Editor (tự sao lưu trước khi đổi).

- **Chu kỳ 1 – đối soát nháp APT ↔ file xe:** đọc 2 file theo tiêu đề cột. Ghép theo MÃ KHAI BÁO đầy đủ + SL → lệch thì theo mã đơn MD + SL (ghi “Ghép theo đơn – lệch mã”) → đúng mã mà lệch SL thì cảnh báo sai số. Không ghép theo tên. Biên ngoài 2,5–4% chỉ cảnh báo + giá đề xuất = giá khách ÷ 1,03 (số liền, nút “Copy STT + giá”). Tờ khai nháp không bắt buộc.
- **Chu kỳ 2 – HĐ chính thức APT:** mỗi dòng (mã hàng MISA `HH…-<số HĐ>-<năm>`) ghép về dòng nháp theo tên (bỏ khoảng trắng / dấu chấm cuối) + SL → nhận mã khai báo, đơn, khách, sale, giá khách. Đối chiếu SL / đơn giá / thuế suất từng dòng; lệch → khóa (`out_items.lech`), kế toán ghép lại hoặc chấp nhận kèm lý do.
- **Chu kỳ 3 – yêu cầu xuất HĐ:** biên so với giá APT: < 2% cấm, 2–4% tự do, > 4% “Chờ duyệt giá” (Kế toán / Trưởng phòng / Admin, 1 người). Sale không hủy sau khi kế toán export MISA; “Yêu cầu sửa” → sửa → phiên bản +1. Pháp nhân mặc định theo khách. Lập nhanh theo ID đơn có “Chỉ giữ đơn sạch” + màn xác nhận tổng. Tab “Báo cáo tồn” theo sale.
- Kiểm thử: `tests/doisoat.test.ts` (bản 23), `supabase/tests/99g_v23.sql`.

## Bản 26 (03/11/2026)

- Menu trái dạng nhóm thu gọn (accordion): nhóm của trang đang mở luôn mở, chuyển sang nhóm khác thì mở nhóm đó; trạng thái + vị trí cuộn giữ nguyên khi chuyển trang.
- Trang Hôm nay: nút **Chấm công vào / ra** (máy tính: trên thanh tiêu đề; điện thoại: nút lớn đầu trang).
- Mục mới: *Kế toán – Hóa đơn → Hướng dẫn quy trình* (`#/hd/guide`), *Vận hành → Hướng dẫn tổng quan* (`#/guide`). Nội dung sửa trong `src/pages/Guide.tsx`.
- Phân quyền: *Nhân sự & phân quyền*, *Dữ liệu · Nhật ký* chỉ Admin / BGĐ (chặn cả gõ thẳng URL); `invite_user` + bảng `invites` chỉ Admin / BGĐ. *Duyệt đơn* mở cho mọi người ở chế độ chỉ xem; chỉ người có quyền duyệt mới tạo được ủy quyền (`del_ins`).
- Nâng cấp DB: chạy `supabase/migrations/0033_v26.sql` trong SQL Editor (tự sao lưu trước khi đổi). Kiểm thử: `supabase/tests/99h_v26.sql`.

## Bản 26 (03/11/2026)

- Menu trái dạng nhóm thu gọn (accordion): nhóm của trang đang mở luôn mở, chuyển nhóm khác thì mở nhóm đó; trạng thái + vị trí cuộn giữ nguyên khi chuyển trang.
- Trang Hôm nay: nút **Chấm công vào / ra** (desktop trên thanh tiêu đề, điện thoại nút lớn đầu trang).
- Mục mới: *Kế toán – Hóa đơn → Hướng dẫn quy trình* (`#/hd/guide`), *Vận hành → Hướng dẫn tổng quan* (`#/guide`). Nội dung sửa trong `src/pages/Guide.tsx`.
- Phân quyền: *Nhân sự & phân quyền*, *Dữ liệu · Nhật ký* chỉ Admin / BGĐ (chặn cả gõ thẳng URL); `invite_user` + bảng `invites` chỉ Admin / BGĐ. *Duyệt đơn* mở cho mọi người ở chế độ chỉ xem; chỉ người có quyền duyệt mới tạo được ủy quyền (`del_ins`).
- Nâng cấp DB: chạy `supabase/migrations/0033_v26.sql` trong SQL Editor (tự sao lưu trước khi đổi). Kiểm thử: `supabase/tests/99h_v26.sql`.

## Bản 27 (03/11/2026)

- Bảng công: sửa lỗi tháng có đơn **vắng theo giờ** không hiện bảng công (`malformed array literal: "G"` trong `app.day_info`). Trang hiện rõ lỗi thay vì "Chưa có dữ liệu".
- Đối soát xe: biên NT **dưới tối thiểu (kể cả âm) hoặc trên mức chặn** (`accounting.bien_chan_max`, mặc định 7%) → chặn, vào "Cần xử lý" của sale; giữa tối đa và mức chặn chỉ cảnh báo. Migration chấm lại các dòng đang "Tự chốt" ngoài khung và báo sale.
- Sale có lựa chọn **Sửa giá khách (chốt luôn)**: biên mới trong khung → dòng chốt ngay, không cần duyệt.
- Tab "Đề xuất giá gửi APT": nút **Xuất Excel**, cột cuối chỉ có giá đề nghị (định dạng số `0`, không dấu phân cách).
- Ẩn menu "Tra cứu yêu cầu · bảng gốc" (trang `#/out` vẫn mở từ nút trong Bàn làm việc kế toán).
- Nâng cấp DB: chạy `supabase/migrations/0034_v27.sql` (tự sao lưu trước). Kiểm thử: `supabase/tests/99i_v27.sql`.

## Bản 31 — Tạo HĐ nháp MISA meInvoice bằng API (05/11/2026)

Chạy **song song** với cách làm tay: chưa bật API (chưa có ClientID) thì ERP chạy y như bản 30 — Excel → nhập MISA → tải PDF nháp → dán mã tra cứu.

- **Kế toán** (Bàn làm việc kế toán, khối ②): tick phiếu → **⚡ Tạo nháp MISA** → cửa sổ *Kiểm tra* (✓/✗ từng phiếu, khác gì so với nháp trước) → *Gửi* theo lô (mặc định 10, tối đa 30) → MISA xem thử từng HĐ → tạo → ERP đọc lại so tiền → lấy PDF về Drive → phiếu “Có nháp”, báo sale.
- **Chi tiết phiếu**: khung MISA — các lần tạo, nguyên văn lỗi MISA, dữ liệu đã gửi; nút Tạo lại / Xóa nháp / Lấy PDF / Kiểm tra MISA / Xem thử.
- **Tự đối soát**: pg_cron 15 phút/lần (7h–21h) gọi hàm `misa` → nháp đã phát hành → ghi số HĐ + mã tra cứu (`TransactionID`), chuyển “Đã ký”, báo sale. Không lấy được mã tra cứu → báo kế toán nhập tay như cũ.
- **Chống trùng**: mỗi phiếu tối đa 1 nháp sống (chỉ mục duy nhất `out_misa_one_active`); RefID = GUID mới mỗi lần, không dùng lại; phiếu đã xuất Excel không tạo API được (trừ khi “Bỏ mốc export” sau khi xóa nháp tay); phiếu có nháp API bị bỏ khỏi file Excel; không hủy phiếu khi còn nháp sống trên MISA.
- **An toàn**: chỉ 7 đường dẫn `/invoiceweb/*` (token, templates, insert, preview, viewrefid, getlist, delete) — `tests/misa-guard.test.ts` quét repo, chặn mọi lời gọi nhóm phát hành / ký số và khóa bí mật trong code.
- **Phân quyền**: bảng `out_misa` RLS giống phiếu xuất HĐ — sale thấy của mình, CSKH thấy sale mình hỗ trợ, trưởng nhóm/phòng thấy cấp dưới, Kế toán/Admin/BGĐ thấy tất cả; chỉ Kế toán/Admin/BGĐ thao tác.

**Cài khi có ClientID** (Admin, 1 lần):
1. Supabase → Edge Functions → *Deploy new function* tên `misa`, dán `supabase/functions/misa/index.ts`, **tắt Verify JWT** (hàm tự kiểm phiên đăng nhập + quyền).
2. Edge Functions → *Secrets*: `MISA_CLIENT_ID`, `MISA_CLIENT_SECRET`, `MISA_TAX_CODE`, `MISA_USERNAME`, `MISA_PASSWORD` (tài khoản tích hợp không có quyền ký/phát hành). Tùy chọn `MISA_BASE_URL`.
3. ERP → Cấu hình → Kế toán – Hóa đơn → khung MISA: *Kiểm tra kết nối* → chọn mẫu HĐ → tick *Bật* → Lưu.

MISA đã xác nhận (06/11/2026): `viewrefid` trả base64 của file PDF · mã tra cứu trong `getlist` là `TransactionID` · token sống 14 ngày, chưa có hàm làm mới (ERP tự lấy token mới sau 13 ngày hoặc khi MISA báo token lỗi) · lô insert có HĐ lỗi thì chỉ HĐ đó bị từ chối (ERP đối chiếu `getlist` để biết HĐ nào đã vào) · giới hạn 200 request/phút (gặp HTTP 429 ERP chờ 5s/15s rồi thử lại).
Mẫu HĐ: dùng mẫu HĐ **thường** (ký hiệu dạng 1C26T…); mẫu máy tính tiền (ký tự thứ 5 = M) bị chặn.

Kiểm thử: `tests/misa.test.ts`, `tests/misa-guard.test.ts`, `supabase/tests/99m_v31.sql`.

## Bản 33 — Menu Pháp nhân nhận HĐ (06/11/2026)

- Kế toán – Hóa đơn → **Pháp nhân nhận HĐ** (`#/hd/phap-nhan`, Kế toán / Admin / BGĐ): nhóm theo username khách; sửa thẳng tên, MST, địa chỉ, email, username trên dòng → Lưu (hoặc “Lưu N dòng đã sửa”); ★ đặt mặc định; xóa; thêm.
- Ô lọc chuẩn hóa: username chưa có khách ERP · MST sai dạng · thiếu địa chỉ · cùng MST khác tên · khách chưa có ★.
- **Xuất Excel** (đúng cột file mẫu) → sửa → **Nạp Excel**: xem trước Mới / Cập nhật / Không đổi / Lỗi trước khi lưu; cùng username + MST thì cập nhật, không xóa pháp nhân đang có.
- Đổi username = chuyển pháp nhân sang khách khác; khách cũ tự lấy pháp nhân còn lại làm ★.
- Phiếu **Lập nhanh theo ID đơn**: mỗi đơn có hàng nút pháp nhân của khách (theo khách ERP hoặc username chưa gắn) — ★ chọn sẵn, bấm để đổi, hoặc “Pháp nhân khác (nhập tay)”.
- Hàm mới: `out_buyers_page`, `out_buyer_save`, `out_buyer_delete`, `out_buyers_for`. Test: `supabase/tests/99n_v33.sql`.

## Bản 35 — XML HĐ đầu vào, tra cứu MST, bộ chứng từ kèm HĐ (08/11/2026)

**1. Nạp HĐ chính thức APT bằng file XML gốc** (Hóa đơn → Nạp HĐ chính thức, nút “📄 File XML gốc” — mặc định)
- Chọn 1 hoặc nhiều file `.xml` (mỗi file 1 HĐ) → điền **Số HĐ** từng file (ERP gợi ý theo XML, sửa được) → đối chiếu nháp APT + file xe y như Excel.
- Mã hàng ERP tự sinh = `{mã khai báo}-{số HĐ}`, VD `M3433-2-2080`. Mã này đi tiếp vào file Excel MISA / API MISA.
- Dòng chưa ghép được nháp → mã tạm `CHUAKB-{số HĐ}-{STT}`; kế toán **ghép tay** xong ERP tự đổi sang mã chuẩn.
- Nạp lại cùng file không tạo trùng (nhận theo số HĐ + ký hiệu + STT dòng). Dòng chiết khấu / ghi chú trong XML được bỏ qua và báo ra.
- Nút “📊 File Excel sổ kế toán” vẫn giữ cách cũ (mã hàng MISA có sẵn).

**2. Tra cứu MST khi lập yêu cầu xuất HĐ** (phiếu lập tay, lập nhanh khi “Pháp nhân khác”, thêm pháp nhân)
- Gõ MST → ERP tra → **tự điền tên + địa chỉ theo đăng ký thuế** (có nút “Giữ thông tin cũ”), cảnh báo: MST sai số kiểm tra, không tồn tại, ngừng hoạt động (khi nhà cung cấp có trạng thái), tên đang nhập khác đăng ký thuế.
- Gửi kế toán khi MST có cảnh báo đỏ → hỏi xác nhận. Kết quả tra lưu trên phiếu (`mst_check`), kế toán thấy nhãn “MST ✓ / ⛔” ở chi tiết phiếu.
- Nhà cung cấp chọn ở hàm máy chủ `supabase/functions/mst` (giao diện không đổi khi đổi nguồn): **VietQR** (miễn phí, chạy ngay, *báo ngừng 01/03/2027*, không có trạng thái hoạt động) · **Xinvoice** (`XINVOICE_CLIENT_ID`, `XINVOICE_API_KEY`) · **MISA** (`MISA_MST_APPID`, `MISA_MST_USERNAME`, `MISA_MST_PASSWORD`, tùy chọn `MISA_MST_TOKEN_URL`, `MISA_MST_LOOKUP_URL`). Có bí mật MISA thì tự dùng MISA trước, lỗi thì lùi về nguồn kế tiếp; ép thứ tự bằng `MST_PROVIDER` (VD `misa,vietqr`).
- Chưa triển khai hàm `mst` thì trình duyệt gọi thẳng VietQR. Triển khai: Edge Functions → Deploy new function tên `mst`, dán file, **tắt Verify JWT**. Kết quả nhớ 7 ngày (bảng `mst_cache`).

**3. Bộ chứng từ đi kèm HĐ đã ký** (Hóa đơn của tôi → tab Đã ký; chi tiết phiếu Đã ký)
- Mỗi HĐ: nút **ĐĐH** (đơn đặt hàng) · **BBGN** (biên bản giao nhận) · **HĐMB/HĐNT** · **⬇ Cả bộ** (.zip).
- Hàng loạt: tìm (gõ ID đơn = cả đơn) → “Chọn tất cả đang lọc” hoặc tick → chọn loại chứng từ → **⬇ Xuất N HĐ (.zip)** (mỗi HĐ 1 thư mục; HĐ nguyên tắc 1 bản / mã).
- Khách đã ký HĐ nguyên tắc (có **Mã HĐ nguyên tắc** trong Pháp nhân) → biên bản căn cứ HĐNT, không tạo HĐ mua bán. Chưa có → mỗi HĐ 1 HĐ mua bán số `dd/mm/yyyy/HĐMBHH/NT/{số HĐ}`.
- Ngày mọi chứng từ = **ngày HĐ đã ký**; số đơn hàng = số HĐ; HĐNT dùng ngày ký HĐNT (trống thì đọc từ đầu mã `28/08/2026/...`).
- Pháp nhân thêm: Người đại diện, Chức vụ, Địa chỉ giao hàng, Mã + ngày HĐ nguyên tắc (sửa trên dòng, Xuất / Nạp Excel có cột mới). Thiếu người đại diện khi xuất → ERP hỏi 1 lần, lưu vào pháp nhân (sale được điền đại diện/chức vụ, mã HĐNT chỉ kế toán).
- Mẫu Word: `public/mau-hd/{ddh,bbgn,hdmb,hdnt}.docx` (mẫu của anh, đã gắn chỗ điền `{{...}}`). Đổi điều khoản: sửa file mẫu, giữ nguyên các `{{...}}`.

Hàm mới: `out_docs_data`, `out_buyer_doc_info`, `out_invoice_mst`; sửa `out_items_import`, `out_item_relink`, `out_buyer_save`, `out_buyers_page`, `out_buyers_import_v2`. Kiểm thử: `tests/hd35.test.ts`, `supabase/tests/99o_v35.sql`.

## Bản 36 — Tra MST qua Xinvoice, MST nổi bật, biểu tượng + vết hồ sơ chứng từ, Pháp nhân cho Sale/CSKH (08/11/2026)

- **Tra MST: Xinvoice** (dữ liệu Tổng cục Thuế, bản miễn phí, không cần khóa) gọi thẳng từ trình duyệt; VietQR chỉ còn là dự phòng khi Xinvoice mất kết nối.
  Chỉ “NNT đang hoạt động” (kể cả “… đã được cấp GCN ĐKT”) là xanh; ngừng / tạm ngừng / chấm dứt / đóng MST / không hoạt động tại địa chỉ → **đỏ**, mọi tình trạng khác → **vàng**.
  Giới hạn **10 lần / 30 giây cho cả văn phòng**: ERP nhớ kết quả 7 ngày dùng chung (`mst_cache_get` / `mst_cache_put`), tự giãn nhịp, vượt giới hạn thì báo “đợi ~30 giây rồi Tra lại”.
- **MST nổi bật** ở mọi danh sách Kế toán – Hóa đơn (Hóa đơn của tôi, Bàn làm việc kế toán, chi tiết phiếu, Tạo nháp MISA): số to đậm, **⧉ copy**, **🔍 lấy thông tin** (tên, địa chỉ, tình trạng, chấm màu cảnh báo, copy tên / địa chỉ).
- **Chứng từ dạng biểu tượng**: 🧾 ĐĐH · 🚚 BBGN · 📜 HĐMB / 🤝 HĐNT · 🗂️ Cả bộ; ô đã tải có ✓ (rê chuột xem số lần, lúc nào).
- **Vết hồ sơ** (`out_doc_state`, `out_doc_mark`): ○ Chưa xử lý → ⬇ Đã tải (tự ghi) → ✉ Đã gửi khách → ✓ Đủ hồ sơ (tải bản ký / scan lên Google Drive `Ke toan/Chung tu da ky/yyyy-mm`, lưu link 📎). Tab Đã ký lọc theo trạng thái; chọn nhiều → “✉ Đã gửi khách”. Mỗi lần đổi trạng thái ghi nhật ký `out_events`.
- **Pháp nhân nhận HĐ** mở cho Sale / CSKH / TN / TP: máy chủ chỉ trả pháp nhân của **khách mình phụ trách** (chủ khách trong phạm vi; CSKH theo sale được hỗ trợ). Được sửa / thêm / ★ / xóa pháp nhân chưa dùng; **mã + ngày HĐNT và Nạp Excel chỉ kế toán / admin / BGĐ**. Nút 🔍 cạnh MST để tra và điền nhanh.

Kiểm thử: `tests/hd36.test.ts`, `supabase/tests/99p_v36.sql`.

## Bản 37 — Ảnh sản phẩm trong báo giá, đơn quên chấm đến / quên chấm về (11/11/2026)

Nâng cấp: chạy `supabase/migrations/0044_v37.sql` trong SQL Editor (tự sao lưu trước khi đổi).

- **Báo giá → ảnh từng dòng hàng** (không bắt buộc): cột “Ảnh” trước tên hàng — bấm chọn, dán (Ctrl+V) hoặc kéo thả; ảnh tự nén ~200 KB, lưu bucket công khai `quote-images/<người lập>/…` (cột `quotation_lines.image`).
  Bản in gửi khách có cột Ảnh 100×100 px (chỉ hiện khi có ít nhất 1 dòng có ảnh). Nhân bản / lấy mẫu từ Thư viện giữ ảnh. Ảnh **không** tính vào dấu giá → đổi ảnh không phải duyệt giá lại.
- **Đơn công**: thêm 2 loại
  - *Xác nhận chấm công muộn (quên chấm đến)* — nhân viên chọn ngày + giờ vào. Người duyệt thấy giờ khai, sửa theo camera nếu sai → giờ chốt là **giờ đến chính thức** (thay cả lần chấm muộn) để tính đi muộn, chuyên cần, lương.
  - *Xác nhận quên chấm công về* — chọn ngày + giờ về; người duyệt sửa nếu sai → giờ ra chính thức (tính về sớm).
  - Gửi được cho ngày đã qua trong 30 ngày (`attendance.forgot_back_days`), không gửi cho tháng đã chốt lương, không trùng loại/ngày. Vẫn tính chung giới hạn quên chấm / tháng và điểm chuyên cần như đơn xác nhận công cũ.
  - Lịch sử “Chấm công của tôi” hiện giờ theo đơn đã duyệt (ghi “theo đơn”).

Kiểm thử: `supabase/tests/99q_v37.sql`, `tests/e2e/v37.cjs`.

## Bản 38 — Tự tải PDF HĐ đã ký, nút “Tải HĐ”, Cả bộ = ĐĐH + BBGN + HĐ (11/11/2026)

Nâng cấp:
1. Chạy `supabase/migrations/0045_v38.sql` trong SQL Editor (tự sao lưu trước khi đổi).
2. Supabase → *Edge Functions* → *Deploy a new function* → tên **`hdky`** → dán toàn bộ `supabase/functions/hdky/index.ts` → *Deploy* → vào *Details* **tắt “Verify JWT”** (hàm tự kiểm phiên đăng nhập + quyền với phiếu). Không cần bí mật nào.

- Hàm `hdky` tải PDF từ link tra cứu công khai của meInvoice (`DownloadHandler.ashx?Type=pdf&ext=QXVLM59J&Code={mã tra cứu}`; đổi được bằng `settings.accounting.tra_cuu_dl_url`, chỉ chấp nhận https://…meinvoice.vn) → kiểm file đúng PDF → lưu Google Drive `ERP_NAMTRUNG/HD da ky/<tháng>/<sale>/KY_<số HĐ>_<MST>_<tổng tiền>_<khách>.pdf` → gắn phiếu (file “ky”). Không dùng tài khoản / API MISA.
- **Tự động**: kế toán điền mã tra cứu (hoặc MISA tự dò ra “Đã ký”) → CSDL gọi ngay `hdky` (pg_net); lịch `nt_hdky` 15 phút/lần (7h–22h) quét HĐ còn thiếu PDF. Mã tra cứu sai → ghi lỗi, thử lại sau 1 giờ, tối đa 5 lần (`app.ky_fetch_fail`).
- **Hóa đơn của tôi → Đã ký**: dưới mã tra cứu có **⬇ Tải HĐ (PDF)** (lấy từ Drive; chưa có thì tải ngay). Nút **🗂️ Cả bộ** = Đơn đặt hàng + Biên bản giao nhận + HĐ đã ký (PDF) trong 1 file .zip; không lấy được HĐ → nhắc bấm link mã tra cứu, cho tải trước ĐĐH + BBGN. Xuất hàng loạt có thêm lựa chọn “HĐ đã ký (PDF)”. HĐ mua bán / HĐ nguyên tắc vẫn tải riêng ở biểu tượng 📜 / 🤝.
- Quyền: sale của phiếu, cấp trên theo cây, Kế toán / Admin. Gắn file chỉ hàm máy chủ làm được (service_role); mã file Drive không ra trình duyệt.

Kiểm thử: `supabase/tests/99r_v38.sql`, `tests/e2e/v38.cjs` (chạy thật hàm `hdky` bằng Deno, meInvoice + Apps Script giả lập).

## Bản 39 — Ngày chứng từ = ngày in trên HĐ đã ký; ĐĐH "Ngày giao hàng dự kiến" (11/11/2026)

- Trước: ngày trên ĐĐH / BBGN / HĐ mua bán = ngày kế toán / hệ thống đánh dấu "Đã ký" (có thể chậm 1–2 ngày so với ngày HĐ).
- Nay: trước khi xuất chứng từ, ERP đọc "Ngày … tháng … năm …" (cả mẫu song ngữ "Ngày (Date) … tháng (month) …") trong PDF HĐ đã ký lưu trên Drive → dùng ngày đó và sửa luôn ngày HĐ trên phiếu (`out_ky_fix_ngay`, ghi nhật ký `out_events`). Không đọc được PDF thì giữ ngày cũ.
- Mẫu ĐĐH: bỏ dòng "Ngày đặt hàng"; "Ngày giao hàng" → "Ngày giao hàng dự kiến" (= ngày HĐ).
- Nâng cấp: `supabase/migrations/0046_v39.sql`. Kiểm thử: `supabase/tests/99s_v39.sql`, `tests/hdfile.test.ts`, `tests/e2e/v38.cjs` với `PDF_FILE` (PDF có dòng ngày).

## Bản 40 — Chuyển phát HĐ đã ký, theo dõi thu về bản ký (giai đoạn 1: nhập tay) (11/11/2026)

Nâng cấp: chạy `supabase/migrations/0048_v40.sql` trong SQL Editor (tự sao lưu trước khi đổi). Không cần hàm máy chủ mới.

- **Hóa đơn của tôi → tab Đã ký**: tick HĐ → **📦 Gửi chuyển phát** → ERP gom theo khách (1 khách = 1 phiếu `CPxxxxx`, cùng sale), gợi ý người nhận / SĐT / địa chỉ từ *Pháp nhân nhận HĐ* (rồi tới người liên hệ của khách), tick “Lưu vào pháp nhân” để lần sau tự điền.
- **Tab 📦 Chuyển phát HĐ** (sale) và màn **Chuyển phát HĐ** `#/hd/cp` (kế toán / quản lý / BGĐ, có nút *+ Tạo phiếu gửi*): Chờ gửi → **Đã gửi** (ngày gửi, mã vận đơn) → **Khách đã nhận** (ngày nhận; báo sale + CSKH hỗ trợ nhắc khách gửi lại 1 bản; hạn thu về = ngày nhận + 7 ngày) → **Đã thu về** (từng HĐ hoặc cả phiếu). Có Báo hoàn / thất lạc (HĐ mở lại để gửi phiếu mới), Hủy, Lùi 1 bước khi bấm nhầm.
- **Cảnh báo quá hạn**: lịch `nt_ship_remind` 8h15 sáng thứ 2 – thứ 7 báo sale + CSKH + quản lý trực tiếp, nhắc lại theo chu kỳ (mặc định 3 ngày).
- **Bộ lọc**: trạng thái (đang theo dõi, chờ gửi, đã gửi, khách đã nhận, sắp hạn, quá hạn, đã thu về, hoàn, hủy), tìm mã phiếu / mã vận đơn / số HĐ / khách / SĐT, sale, khoảng ngày gửi / nhận / thu về / tạo; xuất Excel.
- **Vết hồ sơ**: phiếu Đã gửi → HĐ “✉ đã gửi khách”; HĐ thu về → “✓ đã có bản ký” (bỏ xác nhận chỉ gỡ khi chưa lưu file scan). Mỗi thao tác ghi `out_ship_events` và lịch sử phiếu xuất HĐ (`out_events`, action `chuyen_phat`).
- **Pháp nhân nhận HĐ**: thêm *Người nhận chuyển phát* + *SĐT nhận* (cột `out_buyers.nguoi_nhan`, `sdt_nhan`), bộ lọc “Thiếu SĐT / địa chỉ nhận chuyển phát”, có trong Excel xuất.
- **Cấu hình → Kế toán – Hóa đơn → 📦 Chuyển phát HĐ** (`settings.chuyen_phat`): tên / SĐT / địa chỉ gửi, hãng mặc định, hạn thu về, chu kỳ nhắc, ngưỡng “sắp hạn”. Kế toán sửa được.
- Quyền: sale của HĐ + cấp trên theo cây + CSKH được giao, Kế toán / Admin / BGĐ. Ghi chỉ qua hàm (`out_ship_create`, `out_ship_act`, `out_ship_thu`).
- Giai đoạn 2 (chờ ViettelPost cấp quyền tích hợp): tạo vận đơn + tính cước qua API, nhận webhook trạng thái → tự ghi ngày gửi / ngày khách nhận (cột `out_ships.api` để sẵn).

Kiểm thử: `supabase/tests/99t_v40.sql`.

## Bản 41 — Lưu trữ hồ sơ HĐ: bản scan lên Google Drive + bản cứng (11/11/2026)

Nâng cấp: chạy `supabase/migrations/0049_v41.sql` trong SQL Editor (tự sao lưu trước khi đổi). Apps Script Drive **không phải cập nhật** (`drive_redeem` tự tra thêm bảng scan).

- **Bảng `ho_so_scans`**: mỗi file scan gắn 1 HĐ (bộ chứng từ) hoặc 1 pháp nhân (HĐ nguyên tắc / mua bán). 1 file có thể gồm nhiều loại giấy (`kinds`: hd, ddh, bbgn, hdmb, hdnt, khac). Mã file Drive không ra trình duyệt; xem qua vé dùng 1 lần (`ho_so_scan_ticket`, nhật ký `VIEW_SCAN`).
- **Đủ hồ sơ** (`ho_so_status`): HĐ đã ký + ĐĐH + BBGN + (HĐNT của pháp nhân nếu có mã HĐNT, ngược lại HĐMB của HĐ). Chip 🗂 dưới mỗi HĐ ở tab Đã ký: chưa scan / thiếu loại nào / đủ, 🗄 = đã cất bản cứng. Bộ lọc “Lưu trữ” theo các trạng thái này.
- **Tải scan** (Kế toán / Admin / BGĐ — như quyền lưu Drive hiện có): PDF, hoặc nhiều ảnh / chụp điện thoại → ERP tự gộp 1 PDF (A4, `src/lib/hoso.ts`, không thư viện). Lưu `ERP_NAMTRUNG/Ho so khach hang/<MST> - <Tên>/HD <năm>/` hoặc `…/Hop dong NT-MB/`.
- Tải scan của HĐ đang trong phiếu chuyển phát chưa thu về → **tự xác nhận “Đã thu về”**; HĐ thành “✓ đã có bản ký”. Nút **📎 scan** trên từng HĐ ở màn Chuyển phát.
- **Pháp nhân nhận HĐ**: nút 🗂 (số bản scan; vàng = đã ký HĐNT nhưng chưa có scan) → hồ sơ pháp nhân, tải scan HĐNT / HĐMB.
- **Bản cứng**: `out_doc_state.cung_at / cung_vi_tri`, đánh dấu hàng loạt “🗄 Cất bản cứng” + vị trí tủ / bìa (`out_doc_cung`).
- **Trang mới** `#/hd/luu-tru` “Lưu trữ HĐ đã ký” cho Kế toán / BGĐ (500 HĐ mới nhất theo bộ lọc sale / số HĐ đầu vào), cùng giao diện tab Đã ký.
- Sửa: mục “Tải bản đã ký lên” cũ hiện cho cả sale nhưng sale không có quyền lưu Drive (báo lỗi) → nay chỉ hiện với Kế toán / Admin / BGĐ.

Kiểm thử: `supabase/tests/99u_v41.sql`, `tests/hoso.test.ts`.

## Bản 43 — Sửa tính phút đi muộn / về sớm, gặp khách theo giờ (12/11/2026)

- Đơn "Đi muộn, về sớm, ra ngoài" đã duyệt bị cộng 2 lần (giờ xin + phút về sớm thực tế). Nay gộp khoảng: phút vắng = (vắng thực tế ∪ giờ xin) trong khung giờ làm.
- "Công tác, gặp khách" chọn được **Theo giờ** (đi gặp khách rồi về thẳng): khoảng đó tính là giờ làm, không trừ quỹ. Gặp khách buổi sáng / chiều chỉ che buổi đó.
- "Chấm công của tôi" lấy phút muộn / sớm từ máy chủ (`att_my_month`) — trước tự tính từ 08:00 nên người nghỉ buổi sáng bị báo muộn hơn 300 phút.
- Nâng cấp: `supabase/migrations/0051_v43.sql`. Kiểm thử: `supabase/tests/99v_v43.sql`.

## Bản 44 — Khung giá riêng theo khách (12/11/2026)

- Hồ sơ khách → ô **⭐ Khung giá riêng của khách** (chỉ Admin / BGĐ sửa): phí ủy thác tối thiểu %, phí dịch vụ tối thiểu %, cước tối thiểu đ/m³, ghi chú. Ô trống = theo mức sàn chung.
- Báo giá của khách đó kiểm CẤM / Cần duyệt theo khung riêng (trình duyệt + máy chủ `app.quote_check_kh`) → trong khung thì sale gửi luôn, không cần duyệt. Màn báo giá hiện dòng "Khách có khung giá riêng".
- Bảng `customer_price_floor`, đặt qua `customer_price_floor_set` (ghi nhật ký). Nâng cấp: `supabase/migrations/0052_v44.sql`. Kiểm thử: `supabase/tests/99w_v44.sql`, `tests/e2e/v44.cjs`.

## Bản 45 — Sửa loại đơn nghỉ trước khi duyệt (13/11/2026)

- Duyệt đơn → nút **Sửa loại** cạnh Duyệt / Từ chối: nhân sự chọn nhầm loại (VD "Việc riêng có lương" thay vì "Nghỉ phép năm") → người duyệt chọn loại đúng rồi bấm Duyệt. Nhân sự được báo, ghi chú đơn lưu "Sửa loại: … → …", có nhật ký.
- Chỉ khi đơn còn chờ duyệt; không đổi giữa đơn theo giờ ↔ theo ngày / buổi; đổi sang phép năm kiểm số phép còn lại.
- Nâng cấp: `supabase/migrations/0053_v45.sql`. Kiểm thử: `supabase/tests/99x_v45.sql`, `tests/e2e/v45.cjs`.

## Bản 46 — Pháp nhân: xóa nhanh nhiều dòng + đối chiếu với HĐ đã ký (13/11/2026)

- **Pháp nhân nhận HĐ**: tick ô đầu dòng (hoặc *Chọn cả trang*) → **🗑 Xóa N pháp nhân đã chọn**. Sale chỉ xóa được pháp nhân chưa dùng ở phiếu nào (như cũ).
- Nhãn **✓ Đã xuất N HĐ đúng thông tin** (cùng MST + tên + địa chỉ với HĐ đã ký) / **⚠ MST này đã xuất HĐ với tên / địa chỉ khác**; bộ lọc *Đã xuất HĐ — đúng thông tin*, *MST đã xuất HĐ với tên / địa chỉ khác*, *Chưa xuất HĐ lần nào*.
- **Bàn làm việc kế toán** (và các tab chưa ký của sale): mỗi yêu cầu có nhãn so với HĐ **đã ký** cùng MST — **✓ Pháp nhân đã xuất · khớp HĐ số…** (tên, địa chỉ, email y hệt → tạo nháp không cần kiểm lại người mua), **⚠ Khác tên / địa chỉ / email so với HĐ…**, **★ Pháp nhân lần đầu xuất**. So sánh bỏ qua hoa thường, khoảng trắng thừa, dấu chấm cuối; **không** bỏ dấu tiếng Việt.
- Hàm `app.pn_norm`, `app.mst_norm`, `out_pn_check`; `out_buyers_page` thêm `da_xuat` / `xuat_cuoi` / `ky_mst`. Nâng cấp: `supabase/migrations/0054_v46.sql`. Kiểm thử: `supabase/tests/99y_v46.sql`.

## Bản 47 — Pháp nhân chứng thực + chốt kiểm trước khi tạo nháp MISA (13/11/2026)

- **Nguồn chứng thực** của 1 MST: HĐ **đã ký** hoặc pháp nhân **đã ký HĐ nguyên tắc**. Yêu cầu HĐ so với nguồn này: ✓ Khớp / ⚠ Khác tên · địa chỉ / ★ MST lần đầu / ⛔ MST sai dạng.
- So địa chỉ bỏ qua cách viết: TP = Thành phố, TDP = Tổ dân phố, "Số nhà" = "Số", tiền tố Tỉnh / Thành phố, đuôi "Việt Nam", dấu câu. Không bỏ dấu tiếng Việt; Thôn ≠ Tổ dân phố, Thị trấn ≠ Xã.
- Chi tiết yêu cầu: bảng so từng trường (yêu cầu ↔ HĐ đã ký / HĐNT). **⚡ Tạo nháp MISA**: phiếu chưa khớp phải chọn "chỉ tạo phiếu khớp" hoặc xác nhận đã kiểm.
- Pháp nhân nhận HĐ: lọc chính **Đã ký HĐ nguyên tắc / Đã từng xuất HĐ / Chưa xuất HĐ**; lọc phụ "Cần sửa".
- Dọn dữ liệu 1 lần: thêm pháp nhân từ HĐ đã ký còn thiếu; xóa pháp nhân không đủ (username + HĐNT) mà MST chưa từng xuất HĐ — sao lưu ở `app.out_buyers_bak_v47`.
- Nâng cấp: `supabase/migrations/0055_v47.sql`. Kiểm thử: `supabase/tests/99z_v47.sql`.

## Bản 48 — Công tắc Mở / Khóa cập nhật Pháp nhân nhận HĐ (13/11/2026)

- Pháp nhân nhận HĐ → nút **🔓 Mở cho Sale / CSKH cập nhật** / **🔒 Khóa cập nhật** (chỉ Kế toán / Admin). Thanh trạng thái báo đang mở hay khóa.
- **Mở**: Sale / CSKH / TN / TP thêm, sửa pháp nhân của khách mình phụ trách (mã HĐ nguyên tắc vẫn chỉ kế toán). Mở thì ERP báo Sale / CSKH.
- **Khóa**: chỉ Kế toán / Admin thêm, sửa, xóa, đặt ★; Sale / CSKH chỉ xem, vẫn chọn được pháp nhân khi lập phiếu. Chặn ở máy chủ (`app.pn_guard` trong `out_buyer_save` / `out_buyer_delete` / `out_buyer_doc_info` / `out_buyer_set_default`), ghi nhật ký PN_MO / PN_KHOA.
- Nâng cấp: `supabase/migrations/0056_v48.sql` (đặt sẵn trạng thái mở). Kiểm thử: `supabase/tests/99za_v48.sql`.

## Bản 49 — Nạp Excel pháp nhân đủ 18 cột (13/11/2026)

- File mẫu = đúng 18 cột của file **Xuất Excel** (thêm Mặc định ★, Ghi chú, Người nhận chuyển phát, SĐT nhận) + sheet **Huong dan**. Xuất → sửa → nạp lại được ngay.
- **Ô trống = giữ nguyên** giá trị đang có (pháp nhân cũ) / dùng mặc định (pháp nhân mới: ghi chú "Nạp Excel", ngày HĐNT đọc từ mã, khách chưa có ★ thì tự thành ★). Gõ **"-"** để xóa trắng ô.
- Tên đơn vị để trống được nếu cùng Username + MST đã có (giữ tên cũ). Kiểm MST, email, SĐT nhận trước khi lưu; xem trước ghi rõ đổi gì / xóa gì.
- `writeXlsx` hỗ trợ thêm sheet phụ (`extra`). Nâng cấp: `supabase/migrations/0057_v49.sql`. Kiểm thử: `supabase/tests/99zb_v49.sql`.

## Bản 50 — Lọc "Chưa có HĐ nguyên tắc" (13/11/2026)

- Pháp nhân nhận HĐ: thêm ô lọc chính **Chưa có HĐ nguyên tắc** (cạnh Đã ký HĐ nguyên tắc). `out_buyers_page` thêm cờ / đếm `chua_hdnt`.
- Nâng cấp: `supabase/migrations/0058_v50.sql`. Kiểm thử: trong `supabase/tests/99zb_v49.sql`.

## Bản 51 — Nạp HĐ tồn (bàn làm việc kế toán) (13/11/2026)

- Bàn làm việc kế toán → khối ① → **⇪ Nạp HĐ tồn**. File = cột HĐ chính thức APT + **Mã đơn hàng, Username, Tên sale** (file mẫu "Mẫu HĐ tồn").
- Giá xuất khách = đơn giá nhập × **1,03** (chọn được 1,02–1,04), làm tròn đồng; `gia_src = 'ton'` — giá đơn / đối soát không đè.
- **Không có sale** hoặc tên sale không khớp ai trên ERP → không nạp. **Không có username** → vẫn nạp, sale điền sau (Sẵn sàng xuất → Điền đơn / khách). Mã hàng đã có → bỏ qua.
- Xem trước từng dòng trước khi nạp. Dòng HĐ tồn (`match_src = 'ton'`) không ghép vào nháp APT / file xe.
- Hàm `out_items_import_ton`; `app.out_item_match` / `app.out_item_price` bỏ qua dòng tồn. Nâng cấp: `supabase/migrations/0059_v51.sql`. Kiểm thử: `supabase/tests/99zc_v51.sql`.

### Bản 51b — Dòng HĐ tồn không còn hiện ở "Dòng HĐ cần kế toán xử lý"
- Lỗi: dòng HĐ tồn cố ý không ghép nháp APT nên bị bộ lọc "Chưa ghép nháp" bắt nhầm (hiện nút Ghép tay, đếm vào "Dòng HĐ chưa ghép nháp") dù đã đủ đơn / sale / khách.
- Sửa: bộ lọc và số đếm `chua_ghep` (`out_items_page`, `out_items_stats`) bỏ qua dòng `match_src = 'ton'`. Nâng cấp: `supabase/migrations/0060_v51b.sql`.

### Bản 53 — Nạp xe bằng 1 FILE TỔNG (nháp APT + file xe gộp sẵn)
- Nạp xe (Bàn làm việc kế toán → ① hoặc Kế toán – Hóa đơn → Nạp xe mới) có thêm lựa chọn **1 file tổng**; lối 2 file cũ vẫn giữ. ERP nhớ lựa chọn lần trước.
- Cột (đọc theo tiêu đề, thứ tự tùy ý): STT · Mã hàng APT (kiện) · Đơn hàng · **Sale** · Mã đơn (MD) · **Mã khai báo** · **Username khách** · Mã hàng HH · **Tên hàng** · **Lượng** · ĐVT · TS NK(%) · TS MT · **Đơn giá bán (APT)** · **Giá xuất khách** · Mã HS (TKN) · Số lượng hệ thống · Thuế NK Khaibao · Thuế VAT (%) · Thành tiền · Tiền VAT · Thành tiền thanh toán · NOTE (in đậm = bắt buộc). File mẫu "Mẫu File tổng xe".
- Mỗi dòng đã ghép sẵn APT ↔ hệ thống, nên ERP bỏ bước tự ghép; mọi kiểm tra sau giữ nguyên: biên 2–4% / chặn / giá đề xuất, sale và username, hàng dệt may chờ hợp quy (theo Mã HS), xuất thẳng (NOTE hoặc ô MD xuất thẳng), Lanchi, thuế NK file xe ≠ APT, tờ khai nháp (nếu nạp kèm).
- Kiểm riêng file tổng: **Số lượng hệ thống ≠ Lượng** → cảnh báo lệch SL · mã khai báo sai dạng / trùng · mã đơn khác tiền tố mã khai báo · Thành tiền ≠ Lượng × Đơn giá APT · tổng cột Thành tiền ≠ tổng các dòng · STT lặp.
- Ô trống Sale / Username / Đơn hàng / Mã hàng APT = như dòng trên, **chỉ khi cùng mã đơn**. Dòng để trống STT và Đơn giá APT = hàng có trên hệ thống nhưng không lên xe (luồng E).
- Mã nguồn: `parseTong`, `applyTongChecks` trong `src/lib/doisoat.ts`; `reconcile(..., pairs)` nhận cặp ghép sẵn. Kiểm thử: `tests/tong.test.ts`. Không đổi cơ sở dữ liệu.

## Bản 52 — Đề xuất giá gửi APT: lọc theo xe + 2 file Excel giá 3% (16/11/2026)

- Đối soát xe của tôi → tab **Đề xuất giá gửi APT**: ô **🚚 Xe đang đối soát** (xe mới nhất đứng đầu, nhớ trong phiên). Danh sách, Copy tất cả, Xuất Excel cũ, Đã gửi APT tất cả đều chỉ áp cho xe đang chọn.
- **⬇ Excel toàn bộ dòng giá 3%**: mọi dòng của xe thuộc luồng A (qua Nam Trung) + B (chờ hợp quy), mọi trạng thái. Giá đề xuất APT xuất = giá khách ÷ (1 + biên mục tiêu, mặc định 3%), làm tròn đồng, số liền. Dòng thiếu giá khách vẫn liệt kê, cột giá trống + ghi chú. Không gồm luồng C (APT xuất thẳng), D (Lanchi).
- **⬇ Excel Mã hàng + Giá đề xuất**: 5 cột *Mã hàng APT · Giá đề xuất APT xuất · Xe · Mã đơn · Mã khai báo* (C xe — bản 52b; D mã đơn, E mã khai báo theo file xe, thiếu thì lấy mã APT ghi trên nháp — bản 52c), cùng bộ dòng trên, bỏ dòng thiếu mã hàng / giá khách.
- Chỉ sửa giao diện (`src/pages/acc/Mine.tsx`), không đổi database. Kiểm thử: `tests/e2e/v52.cjs`.

## Bản 53 — Khách nhiều pháp nhân: lưu phiếu ghép đúng pháp nhân (17/11/2026)

- **Lưu phiếu xuất HĐ** (`out_invoice_save`): phiếu chưa chọn khách thì lấy khách theo dòng hàng (trước đây bỏ trống → tự sinh pháp nhân không khách / không username, VD XHD00118). Ghép pháp nhân theo **khách + MST** (tên khác hoa thường / dấu câu không sinh pháp nhân trùng). Pháp nhân tự thêm từ phiếu có username, ghi chú "Tự thêm từ phiếu xuất HĐ".
- Phiếu **không còn ghi đè địa chỉ / email** của pháp nhân (trước đây đè cả khi đang 🔒 khóa cập nhật) — chỉ bổ sung ô đang trống.
- **Chuyển phát** (`out_ship_prep`): HĐ chưa gắn pháp nhân không còn mượn người nhận / địa chỉ của pháp nhân ★ khác MST.
- Dọn dữ liệu: gắn pháp nhân mồ côi vào khách theo phiếu đã dùng; gắn pháp nhân cho phiếu thiếu theo khách + MST.
- Nâng cấp: `supabase/migrations/0061_v53.sql`. Kiểm thử: `supabase/tests/99zd_v53.sql`.

## Bản 59 — Bản in ĐĐH / BBGN gọn, chuyên nghiệp (17/11/2026)
- Cỡ chữ ngang hóa đơn điện tử: nội dung 11pt, bảng hàng 10pt, tiêu đề 15pt; lề A4 14–18mm.
- Thông tin bên mua / bên bán thẳng cột (nhãn | giá trị); bảng kẻ mảnh, tiêu đề cột nền xám nhạt, độ rộng cột cố định; dòng cộng tiền / thuế / tổng canh phải.
- Bảng dài sang trang: lặp lại tiêu đề cột, không cắt đôi 1 dòng, khối chữ ký không bị tách trang.

## Bản 58 — In cả bộ: lần lượt từng chứng từ (17/11/2026)
- **🖨 Cả bộ** mở 3 lệnh in riêng, lần lượt: **ĐĐH → BBGN → HĐ đã ký** (đóng hộp thoại in cái trước mới mở cái sau) — mỗi lệnh chọn số bản riêng (VD 2 bản).
- In hàng loạt N HĐ: in hết ĐĐH của các HĐ trong 1 lệnh, xong mới mở lệnh in BBGN.

## Bản 57 — "Đủ hồ sơ pháp nhân" bắt buộc có HĐ nguyên tắc (17/11/2026)
- Đủ hồ sơ = gắn khách ERP, tên, MST đúng dạng, địa chỉ, email, người đại diện, chức vụ, **mã HĐNT, ngày ký HĐNT, bản scan HĐNT**, người nhận, SĐT nhận. Địa chỉ giao hàng trống = dùng địa chỉ ĐKKD, không tính thiếu.
- Migration: `0065_v57.sql`.

## Bản 56 — Danh mục VTHH (AMIS) theo HĐ vào, mã hàng hệ thống tự sinh (17/11/2026)
- Bàn làm việc kế toán → khối ① có nút **⬇ Danh mục VTHH (AMIS)**: chọn HĐ vào đã nạp (1 hoặc nhiều HĐ) → file đúng mẫu Mau_danh_muc_vat_tu_hang_hoa.
- **Mã = mã hàng hệ thống tự sinh khi nạp XML** (VD `MD2767-2-2270`), tên / ĐVT / thuế suất theo HĐ vào; "% thuế suất KHAC", "Đơn giá bán" để trống; mỗi mã 1 dòng.
- Bỏ nút VTHH theo xe của bản 54 (dùng mã HH APT — không đúng mã nhập AMIS).

## Bản 55 — Pháp nhân nhận HĐ: mở cập nhật thì Sale / CSKH điền đủ hồ sơ; lọc đủ / thiếu hồ sơ (17/11/2026)
- Kế toán bấm **🔓 Mở cho Sale / CSKH cập nhật** → Sale / CSKH / TN / TP điền, sửa **toàn bộ** hồ sơ pháp nhân của khách mình: tên, MST, địa chỉ, email, đại diện, chức vụ, **mã + ngày HĐ nguyên tắc**, địa chỉ giao, người nhận + SĐT nhận, **tải bản scan HĐNT / HĐMB** (nút 🗂; chỉ gỡ được bản do mình tải). Khóa lại thì như cũ: chỉ Kế toán / Admin.
- Sale chỉ xin được vé tải lên thư mục `Ho so khach hang/…` trên Drive, không tải được chỗ khác.
- Thẻ lọc mới **✓ Đã nhập đủ hồ sơ** / **Chưa nhập đủ hồ sơ**; mỗi pháp nhân có nhãn "Hồ sơ thiếu: …". Đủ hồ sơ = tên, MST đúng dạng, địa chỉ, email, người đại diện, chức vụ, người nhận, SĐT nhận; có mã HĐNT thì phải có bản scan HĐNT.
- Migration: `0064_v55.sql`. Test: `supabase/tests/99zf_v55.sql`.

## Bản 54 — Chứng từ HĐ: mẫu HĐNT mới, bên mua đúng pháp nhân, in nhanh; danh mục VTHH (17/11/2026)

- **HĐ nguyên tắc mua bán**: thay mẫu `public/mau-hd/hdnt.docx` bằng mẫu mới của anh (Số HĐNT, ngày ký, tên / địa chỉ / MST / đại diện / chức vụ bên mua điền theo pháp nhân).
- **ĐĐH / BBGN / HĐNT**: bên mua lấy theo **pháp nhân cùng MST với HĐ** (tên đăng ký, địa chỉ, đại diện, đúng HĐNT của pháp nhân đó — 1 username nhiều pháp nhân, mỗi pháp nhân 1 HĐNT riêng). Bỏ nhãn dán nhầm "… Đại diện: Ông …" / "Địa chỉ: …".
- **In nhanh**: dưới mỗi HĐ đã ký có 🖨 *ĐĐH · BBGN · HĐ · Cả bộ* — bấm là mở hộp thoại in (ĐĐH / BBGN dựng đúng nội dung mẫu, HĐ in thẳng PDF đã ký). Thanh hàng loạt: **🖨 In N HĐ (ĐĐH/BBGN)**.
- **Lưu phiếu** làm sạch nhãn trong tên / địa chỉ; so pháp nhân với HĐ đã ký bỏ qua nhãn → hết báo "khác HĐ đã ký" oan. Còn lệch thật thì màn Pháp nhân ghi rõ **HĐ số…, tên / địa chỉ trên HĐ** để kế toán xử lý.
- Chọn pháp nhân khi lập phiếu (lẻ và hàng loạt) hiện **HĐNT dd/mm/yyyy / chưa HĐNT** của từng pháp nhân.
- **Đối soát xe → ⬇ Danh mục VTHH (AMIS)** (trong xe và ở danh sách xe): đúng mẫu *Mau_danh_muc_vat_tu_hang_hoa* — Mã = mã HH APT, Tên, Hàng hóa, ĐVT, HH, thuế suất; *% thuế suất KHAC* và *Đơn giá bán* để trống; mỗi mã 1 dòng, bỏ luồng C (APT xuất thẳng).
- Nâng cấp: `supabase/migrations/0062_v54.sql`, `0063_v54b.sql` (so tên bỏ qua dấu gạch). Kiểm thử: `supabase/tests/99ze_v54.sql`, `tests/hd54.test.ts`.

## Bản 60 — Admin sửa trực tiếp dòng đối soát xe APT (25/11/2026)

- **Danh sách xe đối soát → mở xe → bấm dòng → ✎ Sửa thông tin dòng** (chỉ Admin / BGĐ). Sửa được: Sale, Mã đơn MD, Khách (username), Mã khai báo, Tên hàng APT, SL APT / tờ khai, Giá APT (nháp), Giá NOTE, Giá xuất khách, Thuế VAT, Thuế NK. Bắt buộc ghi lý do; nhật ký dòng ghi cũ → mới, người sửa.
- Nhóm A (Tên APT, SL, Giá nháp, VAT) là khóa ghép HĐ chính thức: sửa đúng theo HĐ thật → HĐ về tự ghép, không khóa lệch. HĐ đã về đang khóa lệch → sửa khớp là tự mở khóa; dòng HĐ chưa ghép được mà nay trùng tên → tự ghép, nhận mã khai báo / sale / giá khách.
- Sửa giá → tính lại biên NT, tiền APT / khách, giá đề xuất, phản hồi APT. Dòng đang Chốt mà biên mới < khung / > mức chặn / giá khách 0 → **trả lại sale** (có báo). Sửa Sale / Khách / MD không đụng số tiền.
- **Sửa theo cả đơn**: Sale / Khách / MD áp cho mọi dòng cùng MD trong xe (các trường khác chỉ áp dòng đang mở).
- Đồng bộ dòng sổ HĐ đầu vào (MD, khách, sale, giá khách, mã khai báo → mã hàng ERP). Dòng nằm trong phiếu xuất HĐ **đã gửi kế toán / xuất nháp / xác nhận ký / đã ký → chặn sửa**; phiếu đang soạn → sửa được, có cảnh báo kiểm lại phiếu.
- **Nạp lại file** giữ phần Admin sửa tay (cột `acc_lines.manual` lưu giá trị gốc của file); màn phân tích liệt kê dòng đã sửa tay và trường nào file mới khác. Bảng xe có dấu "✎ đã sửa".
- Chỉ thêm cột + hàm, không đổi dữ liệu đang có; migration tự sao lưu trước. Nâng cấp: `supabase/migrations/0066_v60.sql`. Kiểm thử: `supabase/tests/99zg_v60.sql`.

## Bản 61 — Nạp bù dòng thiếu vào xe đã nạp (25/11/2026)

- **Mở xe → ➕ Nạp bù dòng thiếu**: chọn file (cùng mẫu lúc nạp xe) chỉ chứa mấy dòng thiếu → Phân tích → *Nạp bù N dòng*. **Chỉ thêm dòng mới**, dòng cũ (trả lời sale, chốt, Admin sửa, HĐ đã ghép) giữ nguyên từng byte. Khác *Nạp lại file*: nạp lại coi file là toàn bộ xe, dòng không có trong file bị xóa.
- Dòng đã có trong xe tự bỏ qua (cùng mã khai báo APT + SL, cùng mã HH, hoặc cùng tên APT + SL) và liệt kê trên màn phân tích; nạp bù 2 lần cùng file không sinh trùng.
- STT tự sinh (dòng không có STT) / mã dòng trùng dòng cũ → tự đánh số mới. Dòng "có trên hệ thống nhưng không lên xe" cùng mã khai báo với dòng bù → bỏ (đã lên xe).
- Dòng bù được chấm như lúc nạp xe (biên, sale, khách); dòng chặn báo sale. HĐ chính thức về sau ghép vào dòng bù như mọi dòng của xe; HĐ về trước được ghép lại ngay.
- Nâng cấp: `supabase/migrations/0067_v61.sql` (chỉ thêm hàm `acc_truck_append`). Kiểm thử: `supabase/tests/99zi_v61.sql`.

## Bản 62 — Nạp HĐ chính thức: ghép được dòng APT viết tên gọn hơn nháp (27/11/2026)

- Lỗi gặp ở XE1411APT: HĐ chính thức APT bỏ đoạn "NSX: …" và rút kích thước (VD `KT: 142.5*78.5mm` thay vì `142.5*103*78.5mm`) → tên chỉ giống nháp ~86%, dưới ngưỡng 92% → báo "Chưa tìm thấy dòng nháp" dù dòng đã có trên xe.
- Thêm lượt ghép theo **đơn giá trùng khít giá nháp / NOTE (±0,5đ)** trong cùng xe: cùng SL + tên giống ≥ 60%, hoặc SL lệch + tên giống ≥ 75% (vẫn ghép, báo lệch SL → khóa chờ kế toán). Kết quả hiện "Gần đúng — kiểm lại" kèm tên nháp để đối chiếu.
- Trùng giá + SL nhưng tên khác hẳn → không ghép bừa. Chỉ sửa phía màn hình, không đổi CSDL.

## Bản 63 — Lọc số HĐ kèm tên xe hàng (27/11/2026)

- **Hóa đơn của tôi** và **Bàn làm việc kế toán**: ô lọc số HĐ hiện thêm tên xe đối soát, VD `HĐ 2382 · xe0910 · 23/11/2026 · 25 mã` — nhớ xe là tìm được HĐ.
- Tên xe lấy từ dòng nháp đã ghép; HĐ chưa ghép xe nào thì không có tên xe.
- Nâng cấp: `supabase/migrations/0068_v63.sql` (chỉ đổi hàm `out_hd_opts`, thêm cột `xe`).

## Bản 64 — Nạp HĐ chính thức: ghép được dòng APT bỏ NSX + xuất theo giá đề xuất; tên HĐ chính thức là tên xuất cho khách (01/12/2026)

**Quy định:** tên hàng trên **HĐ chính thức APT** là tên cuối cùng dùng để xuất HĐ cho khách (file Excel MISA, API MISA, danh mục VTHH, ĐĐH / BBGN / HĐMB). Tên trên HĐ nháp APT **không** được dùng để xuất — chỉ dùng để tìm dòng nháp (mã khai báo, đơn, khách, sale, giá khách). Ghép tay / xử lý lệch không đổi tên.

- Lỗi gặp ở XE0511, HĐ 1C26TAT số 29: dòng *Thắt lưng* và *Đui đèn E27* — APT bỏ đoạn "NSX: …" **và** xuất theo giá đề xuất NT (11.650 = 12.000 ÷ 1,03), không trùng giá nháp → lượt ghép bản 62 (chỉ nhận giá nháp / NOTE) loại → "Chưa tìm thấy dòng nháp".
- Lượt ghép theo giá nhận đủ bộ giá như bước báo lệch: giá nháp, giá NOTE (±0,5đ) **và giá đề xuất (± mức làm tròn)** (`giaOk`, trùng SQL `app.out_item_check`).
- Lượt mới **"tên HĐ nằm trong tên nháp"**: tên HĐ ≥ 5 từ, ≥ 90% từ có trong tên nháp, **đủ mọi thông số có chữ số** (E27, 220V, 75W, 105*1.2cm…); chỉ ghép khi **duy nhất 1** dòng nháp đạt (ưu tiên cùng SL; SL lệch thì phải đúng giá). Không cần trùng giá — giá lệch vẫn bị khóa chờ kế toán như cũ.
- Màn nạp: dòng "Gần đúng" ghi rõ ghép theo cách nào + tên nháp *(chỉ đối chiếu)*; dòng chưa ghép có **gợi ý 3 dòng nháp gần nhất** (% tên, SL, giá, cảnh báo khác thông số) — bấm **Chọn** để ghép ngay ("Kế toán chọn tay", bỏ chọn được).
- Chỉ sửa phía màn hình (`src/lib/hdapt.ts`, `src/pages/hd/ImportHd.tsx`), không đổi CSDL. Kiểm thử: `tests/doisoat.test.ts` (bản 64, dữ liệu thật XE0511).

## Bản 65 — Zalo Bot: nhận thông báo ERP qua Zalo, giai đoạn 1 nội bộ (05/12/2026)

**Mục đích:** sale và kế toán nhận việc ngay trên Zalo, không phải mở ERP canh thông báo. Ví dụ: kế toán tạo HĐ nháp thì sale nhận tin *"🧾 Đã có HĐ nháp — gửi khách: PX… · tên khách · link"*. Sale bấm link, ERP mở đúng phiếu, xem PDF rồi bấm **↗ Chia sẻ (Zalo…)** để chọn nhóm khách. Sale vẫn là người xem nháp lần cuối trước khi gửi khách.

- **Liên kết:** nhân viên vào *Tài khoản → Nhận thông báo qua Zalo → Lấy mã liên kết*, nhắn mã 6 số cho bot. Mã có hiệu lực 15 phút, dùng 1 lần. Mỗi Zalo chỉ gắn được 1 người. Nhập sai mã 5 lần thì bị khóa 1 giờ. Chỉ người đang đăng nhập ERP mới lấy được mã của chính mình, nên không thể gắn nhầm Zalo người khác.
- **Gửi gì:** thông báo ERP (bảng `notifications`) thuộc các loại Admin bật. Mặc định: Hóa đơn – kế toán, Đơn từ, Báo giá, Gọi hỗ trợ, Ticket. Bản sao thông báo cho CSKH hỗ trợ sale cũng được gửi. Sự kiện Telegram (`app.telegram`: chốt đơn, tóm tắt 9h…) gửi thêm vào **nhóm / kênh Zalo nội bộ** mà Admin bật. Telegram bật hay tắt thì Zalo vẫn chạy độc lập.
- **Bật tắt linh hoạt, tránh nhắn nhầm:**
  - Chế độ **Tắt / 🧪 Thử nghiệm / 🟢 Chạy thật**. Ở chế độ thử, mọi tin chuyển hết cho người thử, kèm dòng *"chạy thật sẽ gửi cho: …"*, kể cả người chưa liên kết. Sale và nhóm không nhận gì. Chuyển sang chạy thật phải xác nhận.
  - Tắt được theo từng **loại tin**. Từng người tự tắt (trên ERP hoặc nhắn TẮT / BẬT cho bot) hoặc bỏ loại không muốn nhận. Admin chặn được từng người.
  - **Giờ yên lặng** (mặc định 21h–7h): tin trong giờ này dời tới sáng. Đến giờ gửi mà người nhận đã xem trên ERP thì bỏ, không nhắn nữa.
  - **Trần tin / tháng** (mặc định 2.800, gói miễn phí Zalo Bot khoảng 3.000), có thống kê theo loại tin.
  - Lỗi gửi được thử lại sau 2 và 4 phút, quá 3 lần thì ghi lỗi. Tin treo quá 10 phút ghi lỗi và **không gửi lại** để tránh trùng. Zalo lỗi không bao giờ chặn thông báo ERP.
  - Mọi tin có **nhật ký** (Admin xem tất cả, mỗi người xem tin của mình).
- **Cấu hình** (*Cấu hình → Zalo*, chỉ Admin):
  1. Triển khai hàm máy chủ `supabase/functions/zalo/index.ts` với tên `zalo`, **tắt Verify JWT**.
  2. Dán token bot → Lưu → **Kết nối nhận tin** (đăng ký webhook có mã bí mật).
  3. Chạy **Thử nghiệm** 1–2 ngày với Admin là người thử, sau đó **Chạy thật**.
  4. Nhóm nội bộ: thêm bot vào nhóm, nhắn `@bot đăng ký` trong nhóm, sau đó đặt tên nhóm và chọn sự kiện trên ERP. Gói miễn phí cho tối đa 3 nhóm. **Không thêm bot vào nhóm khách.**
- **Giới hạn của Zalo Bot (đến 12/2026):** bot chỉ vào được tối đa 3 nhóm, trong nhóm chỉ nhận tin có nhắc tên bot, chưa xác nhận gửi được file PDF. Vì vậy giai đoạn này **không** gửi tự động vào nhóm khách.
- **Kỹ thuật:**
  - Bảng: `zalo_links`, `zalo_chats`, `zalo_outbox`, `app.zalo_codes`. Cấu hình `settings.zalo`.
  - Token lưu ở `app.secrets.zalo_bot_token`. Khóa nội bộ `zalo_cron_key` và `zalo_webhook_secret` do CSDL tự sinh.
  - Trigger `notif_zalo` trên `notifications`. Lịch `nt_zalo` chạy mỗi phút để gửi tin đến hạn.
  - Hàm máy chủ gọi Zalo Bot API (`getMe`, `setWebhook`, `getWebhookInfo`, `deleteWebhook`, `sendMessage`).
  - `app.telegram` và `set_secret` được tạo lại, giữ nguyên hành vi cũ.
  - Nâng cấp: `supabase/migrations/0069_v65.sql`.
  - Kiểm thử: `supabase/tests/99zj_v65.sql`, `tests/zalo.test.ts`, e2e `tests/e2e/v65.cjs` (dùng Zalo giả, chạy hàm `zalo` bằng Deno).
- Sửa kèm: test `10_flows.sql` cố định "hôm nay" = 01/12/2026 cho phần nghỉ phép (ngày ghi cứng 02/12 đã qua nên test lỗi, chặn CI).

## Bản 66 — Zalo: tin soạn sẵn để sale / CSKH chuyển tiếp thẳng cho khách (05/12/2026)

**Mục đích:** sale không phải vào ERP tải PDF nháp rồi tự soạn tin gửi khách. Bot gửi sẵn tin đúng dạng gửi khách; sale chỉ cần chuyển tiếp.

- **Khi kế toán gắn HĐ nháp** (API MISA hoặc tải tay) **hoặc HĐ đã ký**, bot gửi sale và CSKH đang hỗ trợ sale **2 tin liền nhau**, thay cho tin "Đã có HĐ nháp" thường:
  1. **Tin nội bộ:** `📤 HĐ nháp v1 · XHD00012 · tên khách · tổng tiền`, kèm hướng dẫn chuyển tiếp và cách báo bot "đã gửi khách".
  2. **Tin gửi khách:** "Kính gửi Quý khách …", bên mua, MST, tổng tiền thanh toán, **link xem / tải PDF không cần đăng nhập**, lời đề nghị kiểm tra và phản hồi. Tin này không có mã phiếu hay thông tin nội bộ. Sale **bấm giữ → Chuyển tiếp → chọn nhóm khách**.
- **Nháp v2 trở đi:** tin gửi khách tự ghi "(Bản cập nhật lần N — thay cho bản đã gửi trước.)". **Link của bản cũ không mở PDF cũ nữa**, chỉ báo "đã được thay bằng bản mới hơn", để khách không xác nhận nhầm bản cũ. Phiếu đã hủy hoặc link quá hạn (mặc định 30 ngày) cũng chỉ báo bằng chữ.
- **Báo "đã gửi khách" ngay trên Zalo:** sale nhắn bot `G XHD00012`; mã dài thì nhắn phần đuôi, VD `G 12`, nếu đuôi đó chỉ khớp 1 phiếu. ERP ghi "Đã gửi khách … (qua Zalo)", đúng quyền như khi bấm trên ERP. CSKH đang hỗ trợ sale cũng báo được. Tin chuyển tiếp nào còn chờ gửi mà phiếu đã được báo gửi khách, hoặc đã có bản mới hơn, thì tự bỏ.
- **Link khách:**
  - Mã ngẫu nhiên 96 bit; CSDL chỉ lưu bản băm.
  - Mỗi lần mở cấp vé xem Drive dùng 1 lần, qua Apps Script như cơ chế xem file hiện có. Mã file Drive không bao giờ ra ngoài.
  - Lần mở đầu tiên ghi vào lịch sử phiếu ("Link HĐ nháp v1 gửi qua Zalo được mở lần đầu"). Có thể chính sale bấm thử, hoặc Zalo tự tải xem trước, nên chỉ coi đây là dấu hiệu tham khảo.
- **Cấu hình** (*Cấu hình → Zalo → Tin chuyển tiếp cho khách*): bật / tắt riêng cho HĐ nháp và HĐ đã ký, số ngày link còn xem được, **sửa mẫu tin gửi khách**, xem trước bằng dữ liệu mẫu. Ô mẫu để trống thì dùng mẫu mặc định. Các ô thay thế: `{ten_kh} {mst} {tong} {link} {so_ngay} {cong_ty} {so_hd} {ngay_hd} {ban_cap_nhat} {ma_phieu}`.
- **Vẫn theo các khóa an toàn của Bản 65:** chế độ Tắt / Thử nghiệm / Chạy thật, người nhận tự tắt hoặc bỏ loại "Hóa đơn – kế toán", Admin chặn, giờ yên lặng, trần tin / tháng. Mỗi HĐ tốn 2 tin cho mỗi người nhận.
- **Kỹ thuật:**
  - Bảng `zalo_shares`; cột `zalo_outbox.file_id`; nguồn tin mới `fwd`.
  - Trigger `out_file_zalo` trên `out_invoice_files`.
  - Hàm `zalo_share_open` (máy chủ gọi khi khách mở link), `app.zalo_mark_sent`, `zalo_fwd_preview`.
  - `zalo_inbound` được bọc thêm lệnh G.
  - Hàm máy chủ `zalo` thêm `GET ?f=<mã>` để trả PDF.
  - Nâng cấp: `supabase/migrations/0070_v66.sql` (cần **triển khai lại hàm `zalo`**).
  - Kiểm thử: `supabase/tests/99zk_v66.sql`, e2e `tests/e2e/v66.cjs` (Zalo giả + Apps Script giả, mở link ra PDF thật).

## Bản 67 — Nút "📤 Gửi khách (Zalo)": gửi thẳng file PDF + lời nhắn vào nhóm khách; nhớ nhóm Zalo khách; bot chỉ gửi tin chuyển tiếp; siết bảo mật bot (05/12/2026)

**Vì sao:** khách muốn thấy ngay file PDF (hoặc ảnh), không chỉ một đường link. Zalo Bot không gửi được file: API chỉ có gửi chữ và gửi ảnh qua link, không có `sendDocument` (theo các SDK và dự án cộng đồng; tài liệu chính thức chưa đọc được). Vì vậy file PDF do **sale tự gửi bằng nút chia sẻ của máy**, không đi qua bot.

- **Nút `📤 Gửi khách (Zalo)` ngay trên dòng phiếu**, ở tab *Chờ tôi duyệt nháp* (bản nháp) và tab *Đã ký* (HĐ đã ký); không phải mở phiếu. Bấm nút thì hiện hộp gửi:
  - **Nhóm Zalo của khách:** lưu 1 lần (tên nhóm, link nhóm không bắt buộc) theo **khách**; phiếu chưa gắn khách thì lưu theo **pháp nhân**. Lần sau ERP tự nhắc "💬 Nam Trung – Cty ABC" để sale chọn đúng nhóm. Đây cũng là dữ liệu cho việc gửi tự động sau này, khi đưa Zalo chăm sóc khách vào nhóm.
  - **Lời nhắn soạn sẵn** theo mẫu (sửa được trước khi gửi). Dòng `{xem_hd}` hiện "📎 File PDF hóa đơn nháp gửi kèm tin này", không có link.
  - **File gửi khách đổi tên** thành `HoaDonNhap_v2_<MST>.pdf` / `HoaDon_<số HĐ>_<MST>.pdf`, để không lộ mã phiếu hay tên sale như tên file lưu nội bộ.
  - **Điện thoại:** bấm **Chia sẻ vào Zalo (kèm PDF)**, bảng chia sẻ của máy mở ra với file PDF và lời nhắn → chọn Zalo → chọn nhóm → Gửi. Lời nhắn được **chép sẵn vào bộ nhớ tạm**: nếu Zalo chỉ nhận file thì sale bấm giữ ô chat → Dán.
  - **Máy tính:** bấm **Tải PDF + chép lời nhắn** (và **Mở nhóm Zalo** nếu đã lưu link nhóm) → kéo file vào nhóm → Ctrl+V.
  - Gửi xong, ERP hỏi **"Đã gửi vào nhóm …?"** → **✅ Đã gửi — ghi nhận** = đánh dấu "đã gửi khách" như trước. Phiếu đã gửi thì nút đổi thành **Gửi lại khách**.
  - Hộp gửi tách 2 bước (chuẩn bị file rồi mới bấm Chia sẻ) vì điện thoại chỉ cho mở bảng chia sẻ ngay sau một lần chạm, không chờ tải file.
- **Bot:** có HĐ thì chỉ gửi sale / CSKH **1 tin** là tin gửi khách, có link xem PDF, để chuyển tiếp; bỏ tin nội bộ của Bản 66.
- **Bảo mật bot — chống dò ngược thông tin khách:**
  - Bot **không có lệnh tra cứu** nào. Người chưa liên kết hỏi gì (MST, mã phiếu…) cũng chỉ nhận hướng dẫn liên kết. Một dãy số được coi là mã liên kết sai.
  - Lệnh `G <mã phiếu>` chỉ tìm trong phiếu người nhắn được xem. "Không có phiếu" và "phiếu của người khác" trả **cùng một câu**, không kèm tên khách, nên không dò được phiếu hay khách của sale khác. Tìm theo đuôi mã cần tối thiểu 3 ký tự và chỉ trong phạm vi của người nhắn.
  - Chống dò mã liên kết: mỗi Zalo sai 5 lần thì khóa 1 giờ (Bản 65). Thêm: **toàn hệ thống sai quá 30 lần trong 10 phút thì tạm khóa liên kết**; người đã liên kết vẫn dùng bình thường.
  - Link xem PDF chỉ có mã ngẫu nhiên, không chứa thông tin khách. Gói gửi khách và lưu nhóm đều kiểm quyền như xem phiếu: sale chỉ thấy phiếu của mình và cấp dưới, CSKH thấy phiếu của sale mình hỗ trợ, kế toán thấy tất cả.
- **Kỹ thuật:**
  - Cột `zalo_group_name` / `zalo_group_link` trên `customers` và `out_buyers`.
  - Hàm `app.zalo_cust_text` (dựng tin; chế độ `file` / `link`), `zalo_customer_pack`, `zalo_group_set`.
  - Mẫu mặc định mới có `{xem_hd}`.
  - `zalo_inbound` thêm chặn dò mã liên kết toàn hệ thống; `app.zalo_mark_sent` siết phạm vi.
  - Giao diện: `src/components/ZaloSend.tsx`.
  - Nâng cấp: `supabase/migrations/0071_v67.sql`.
  - Kiểm thử: `supabase/tests/99zl_v67.sql`; `tests/zalo.test.ts` (tên file gửi khách, cách chia sẻ theo máy); e2e `tests/e2e/v67.cjs` (giả lập bảng chia sẻ, bắt đúng file PDF và lời nhắn). Test bản 66 cập nhật theo hành vi 1 tin.

## Bản 68 — Nút "📤 Gửi khách (Zalo)" trên máy tính: chép ảnh HĐ + lời nhắn dán thẳng vào nhóm (07/12/2026)

**Vấn đề:** trên máy tính Windows, trình duyệt vẫn có "bảng chia sẻ" nhưng đó là bảng của Windows (OneNote, WhatsApp, Mail…) — **Zalo PC và Zalo Web không đăng ký vào bảng này**, nên sale bấm "Chia sẻ vào Zalo" không thấy Zalo. Không trình duyệt nào đưa được file thẳng sang Zalo PC (Zalo không mở đường nào cho web làm việc đó).

**Cách mới (chỉ máy tính; điện thoại giữ nguyên bảng chia sẻ):**
- ERP tự nhận biết điện thoại / máy tính (`isMobileDevice` trong `src/lib/zalo.ts`; iPad tính là điện thoại). Máy tính **không** mở bảng chia sẻ nữa.
- Hộp "Gửi khách" hiện khung **Gửi từ máy tính (Zalo PC / Zalo Web)**:
  1. **🖼 Chép ảnh hóa đơn** — ERP vẽ sẵn ảnh PNG từ file PDF (tối đa 3 trang xếp dọc, rộng ~1240px, đọc rõ chữ) ngay khi mở hộp; bấm là chép vào bộ nhớ tạm → sang nhóm Zalo khách **Ctrl+V → Enter**: khách xem được hóa đơn ngay trong Zalo, không cần mở file.
  2. **📋 Chép lời nhắn** → **Ctrl+V → Enter**.
  - Tùy chọn: **File PDF gốc** — kéo thả ô 📎 vào khung chat Zalo (Chrome/Edge) hoặc **⬇ Tải PDF** rồi kéo file từ thanh tải xuống vào khung chat.
  - Có link nhóm đã lưu thì có nút **💬 mở nhóm …**. Có ảnh xem trước bên phải để sale kiểm tra đúng HĐ trước khi dán.
- Nút **✅ Đã gửi — ghi nhận** chỉ bật sau khi sale đã chép ít nhất 1 thứ; nhóm Zalo mới nhập được lưu khi sale chép/tải lần đầu.
- Không đổi CSDL (không có migration). Test: `tests/zalo.test.ts` (nhận biết máy), `tests/e2e/v67.cjs` (máy tính Windows có `navigator.share` vẫn đi luồng chép – dán; bộ nhớ tạm có ảnh PNG + lời nhắn; tải đúng file).

## Bản 69 — Bảng "Phép còn lại" của toàn bộ nhân sự (07/12/2026)

- **Bảng công · Chuyên cần → tab "Phép còn lại"**: 1 bảng cho mọi nhân sự đang làm, gồm các cột **Được hưởng năm**, **Tồn năm trước**, **Tích lũy đến nay**, **Đã dùng**, **Chờ duyệt**, **Còn lại** và **Còn xin được** (= còn lại − đơn chờ duyệt). Có dòng tổng, ô lọc theo phòng ban, ô tìm tên / mã NV, chọn năm và nút **Xuất Excel** (CSV).
- **Ai xem được:** Giám đốc (admin), BGĐ, HCNS và Kế toán. Sale, trưởng nhóm và trưởng phòng không thấy tab này; server cũng chặn, không chỉ ẩn nút.
- Tab nhập số đầu kỳ đổi tên thành **"Sổ phép năm (nhập)"** và vẫn chỉ admin / HCNS thấy.
- Số liệu do server tính bằng RPC `leave_balances(p_year)`, gọi đúng `leave_balance` của từng người: cùng công thức với trang Xin nghỉ, không tính lại ở trình duyệt. Sau 30/06, phần tồn năm trước chưa dùng bị bỏ, nên cột "Tồn năm trước" có thể lớn hơn phần thực được cộng vào "Còn lại".
- **Migration** `0072_v69.sql`. **Test:** `supabase/tests/99zm_v69.sql` (số khớp `leave_balance`; kế toán / HCNS xem được; sale / trưởng nhóm / trưởng phòng / ẩn danh bị chặn) và `tests/e2e/v69.cjs`.

## Bản 70 — Admin tạo hộ / sửa đơn công; nhắc quên chấm công hôm trước (07/12/2026)

**1. Admin tạo hộ / sửa đơn công** — Chấm công → tab Đơn công → nút **🛠 Tạo hộ / sửa đơn công** (chỉ role admin).
- Chọn nhân sự + ngày: hiện ngay **lượt chấm** và **các đơn công** của người đó trong ngày, mỗi đơn có nút **Hủy đơn này** (dùng cho đơn tạo nhầm loại).
- Tạo đơn mọi loại (quên chấm đến / quên chấm về / xác nhận công có giờ vào + ra / công tác / xin muộn sớm). Đơn tạo hộ **bỏ qua quy tắc** (hạn 30 ngày, 24 giờ, số lần/tháng, trùng đơn, kỳ lương đã chốt) và **được duyệt ngay**: giờ nhập là giờ chính thức trong bảng công; ghi chú "Admin tạo hộ".
- Nhân sự nhận thông báo "… — admin đã tạo hộ (đã duyệt)". Ví dụ: Huyền tạo nhầm "quên chấm đến" ngày 21/11 → admin hủy đơn đó, tạo hộ "quên chấm về" với giờ về thực tế.
- Quản lý / HCNS **không** tạo hộ đơn công được (server chặn). Đơn nghỉ tạo hộ vẫn như cũ (quản lý / HCNS).
- Siết: nhân sự tự tạo đơn luôn ở **chờ duyệt**. Server bỏ trạng thái / giờ chốt nếu trình duyệt gửi lên, nên không tự duyệt được.

**2. Nhắc quên chấm công**
- Ngày làm việc gần nhất bị coi là thiếu chấm khi: **chưa chấm đến** (vắng, không đơn nghỉ) hoặc **có chấm đến mà quên chấm về**, và chưa có đơn nào (kể cả đơn đang chờ duyệt).
- Không nhắc khi: chủ nhật / lễ / ngày không làm theo lịch, trước ngày vào làm, nhân sự lịch kho / không chấm công, nghỉ nửa ngày, công tác / WFH.
- **08:30 thứ 2–7** (job `nt_att_remind`): gửi thông báo (chuông + web push) cho người thiếu chấm ngày làm việc gần nhất. Mỗi ngày chỉ nhắc 1 lần. Tắt được bằng `settings.attendance.remind_forgot = false`.
- **Khi vào ERP** (trang Hôm nay + trang Chấm công): khung vàng liệt kê các ngày thiếu chấm trong 7 ngày qua, mỗi ngày có nút **Tạo đơn quên chấm về / đến** (mở sẵn form đúng ngày, đúng loại) hoặc **Tạo đơn nghỉ**. Tạo đơn xong ngày đó hết nhắc.
- **Migration** `0073_v70.sql`. **Test:** `supabase/tests/99zn_v70.sql`, `tests/e2e/v70.cjs`.

## Bản 71 — Đơn công admin tạo hộ thay giờ chấm thật (07/12/2026)

- **Lỗi:** admin tạo hộ "Xác nhận công" (vào 08:00, ra 12:05) cho người đã có lần chấm vào thật lúc 11:25 → bảng công vẫn lấy 11:25 và tính đi muộn 205 phút. Nguyên nhân: đơn xác nhận công chỉ điền lần chấm **bị thiếu**, không thay lần chấm đã có (ca Kiều Trang 21/11).
- **Sửa:**
  - Đơn admin tạo hộ có thêm dấu `override`, đặt bằng trigger `att_req_override` và chỉ admin tạo hộ mới bật được.
  - Giờ vào / ra trong đơn xác nhận công có dấu này **thay cả lần chấm thật** (`app.day_info`).
  - Đơn quản lý duyệt bình thường giữ cách tính cũ.
  - Migration đánh dấu lại các đơn admin đã tạo hộ trước bản này, nên ngày 21/11 của Kiều Trang tự đúng.
- **Migration** `0074_v71.sql`. **Test:** `supabase/tests/99zo_v71.sql`.

## Bản 72 — Chọn tháng nhanh (07/12/2026)

- Thêm component `MonthPicker` (`src/components/ui.tsx`): nút **‹ / ›** lùi / tiến 1 tháng, nút nhanh **"Tháng trước (T…)"** và **"Tháng này"**. Không phải cuộn bánh xe chọn tháng trên điện thoại.
- Dùng ở: Bảng công · Chuyên cần, Lịch sử chấm công (chỉ ‹ ›), Quản trị dữ liệu. Không đổi CSDL.

## Bản 73 — Sửa loại đơn nghỉ đã duyệt (08/12/2026)

- **Tình huống:** Đào Bích Ngọc xin nghỉ 10–14/12 bằng phép năm nhưng chọn nhầm "Việc riêng có lương (Hiếu, Hỷ)", giám đốc lỡ duyệt. Hậu quả: sổ phép cộng thừa 3,5 ngày, bảng công hiện **R** thay vì **P**. Trước bản này chỉ sửa loại được khi đơn còn chờ duyệt (Bản 45), nên muốn sửa thì nhân sự phải tự hủy đơn rồi gửi lại (dễ bị tính báo gấp).
- **Sửa:** `leave_change_type` cho sửa loại cả đơn **đã duyệt**:
  - Chỉ **admin (giám đốc) / BGĐ / HCNS** được sửa đơn đã duyệt; HCNS / BGĐ không tự sửa đơn của mình. Quản lý vẫn chỉ sửa khi đơn chờ duyệt.
  - Chặn khi **kỳ lương** của tháng có ngày nghỉ đã chốt (`payroll_periods.status = 'closed'`).
  - Đổi sang phép năm vẫn kiểm đủ phép. Đơn đã từ chối / đã hủy thì không sửa được.
  - Đơn giữ trạng thái đã duyệt, ghi chú "Sửa loại sau duyệt: … → …", lưu nhật ký `LEAVE_TYPE`, nhân sự được báo. Sổ phép và bảng công tính trực tiếp từ đơn nên tự đúng.
- **Giao diện:** Duyệt đơn → tick **"Xem đơn đã duyệt"** → nút **Sửa loại** cạnh nhãn "Đã duyệt".
- Đơn của Đào Bích Ngọc đã được sửa tay trên CSDL ngày 08/12/2026 (Việc riêng → Phép năm, còn 1,5 ngày phép).
- **Migration** `0075_v73.sql`. **Test:** `supabase/tests/99zp_v73.sql`.

## Bản 74 — Hóa đơn của tôi: địa chỉ theo thông tin khách + thông tin xe dưới mã HĐ đã ký (10/12/2026)

- **Địa chỉ HĐ mặc định = thông tin khách**, không còn tự lấy theo thông tin đăng ký thuế:
  - Lập / sửa phiếu xuất HĐ (`InvoiceEditor`): ô địa chỉ trống → tự điền **địa chỉ pháp nhân trong hồ sơ khách** (`customers.legal_address`, không có thì `address`). Pháp nhân mặc định ★ / thông tin sổ cũ vẫn ưu tiên như trước (đều là thông tin khách).
  - Ô kiểm tra MST (`MstCheck`): tự điền chỉ đổi **tên** theo đăng ký thuế, **không đè địa chỉ đang có**. Địa chỉ đăng ký thuế chỉ tự điền khi ô địa chỉ trống và khách không có địa chỉ trong hồ sơ. Muốn dùng địa chỉ thuế: bấm **"Điền theo đăng ký thuế"** (vẫn hiện khi hai địa chỉ khác nhau).
  - Trước bản này: chọn khách có pháp nhân mặc định → MST được điền → ô kiểm MST coi như vừa gõ và đè luôn địa chỉ bằng địa chỉ đăng ký thuế.
- **Tab Đã ký** (Hóa đơn của tôi, Lưu trữ HĐ đã ký): dưới mã phiếu (VD XHD00516) hiện **🚚 N xe** + tên / mã xe đối soát (tối đa 3, rê chuột xem đủ kèm ngày xe). Xe lấy theo đường dòng phiếu → dòng HĐ APT → dòng nháp đã ghép → xe (`acc_trucks.name`); phiếu có dòng chưa ghép nháp thì không tính xe đó.
- Hàm mới `out_invoice_xe(p_ids uuid[])` — phạm vi xem như `out_invoices_page` (kế toán / BGĐ thấy hết, sale / trưởng nhóm / CSKH trong phạm vi). Không đổi bảng / dữ liệu.
- **Migration** `0076_v74.sql`. **Test:** `supabase/tests/99zq_v74.sql`.

## Bản 75 — Tên xe dưới mã HĐ đã ký to, rõ hơn (10/12/2026)

- Tab **Đã ký**: tên xe dưới mã phiếu (VD XHD00516 → **🚚 Xe0412**) hiển thị dạng nhãn vàng, chữ 14px đậm thay cho chữ 11px xám.
- Hiện **đủ mọi xe** của phiếu (bỏ giới hạn 3 xe); phiếu nhiều xe có thêm dòng "N xe". Rê chuột vẫn xem kèm ngày xe.
- Chỉ đổi giao diện (`src/pages/hd/Hd.tsx` → `XeTag`), không có migration.

## Bản 76 — Loại dòng HĐ đầu vào không thuộc hệ thống (21/12/2026)

- **Vấn đề:** HĐ chính thức APT đôi khi **xuất gộp hàng của bên khác** vào HĐ của Nam Trung (VD HĐ 203 — 58 dòng, 14 dòng của xe `xe2311`, 44 dòng không phải hàng Nam Trung), hoặc kế toán nạp nhầm / trùng. Các dòng này không ghép được nháp xe nào nên nằm mãi ở khu **"Dòng HĐ cần kế toán xử lý"** và số đếm "Dòng HĐ chưa ghép nháp".
- **Bàn làm việc kế toán** (`#/hd/kt`), khu "Dòng HĐ cần kế toán xử lý":
  - Khung vàng tóm tắt dòng **chưa ghép nháp theo HĐ** (số HĐ · ký hiệu · NCC · số dòng · tiền) + nút **Loại cả HĐ** — chỉ loại dòng chưa ghép của HĐ đó, dòng đã ghép nháp giữ nguyên.
  - Mỗi dòng chưa ghép có ô tick + nút **Loại**; tick nhiều dòng → **Loại N dòng đã chọn**. Dòng lệch nháp (khóa) không loại được — vẫn xử lý lệch như cũ.
  - Bắt buộc **lý do**: chọn mẫu (*Không phải hàng Nam Trung – APT xuất gộp chung HĐ*, *Nạp nhầm HĐ*, *Dòng trùng*) hoặc tự ghi. Lưu người loại + thời điểm.
  - Mục **Đã loại khỏi hệ thống (N dòng · M HĐ)** (thu gọn, dưới danh sách): gom theo HĐ, xem lý do / người loại, **↺ Khôi phục** từng dòng hoặc **cả HĐ**.
  - Danh sách cần xử lý tải tối đa 200 dòng mỗi loại (trước: 30).
- **Dòng bị loại rời bảng gốc HĐ** (`out_items` → `out_items_loai`, giữ nguyên bản ghi đầy đủ trong `data`) nên tự biến khỏi **mọi** chỗ trong ERP: khu cần xử lý, số đếm, Sẵn sàng xuất của sale, báo cáo tồn HĐ đầu vào, Excel HĐ chính thức / VAT dự kiến, Danh mục VTHH (AMIS). Việc xử lý chứng từ với APT / sổ thuế trên MISA làm ngoài ERP.
- **Nạp lại HĐ** (HĐ chính thức APT, sổ Excel, HĐ tồn): dòng đã loại **không vào lại** — khớp theo mã hàng + phần, hoặc số HĐ + ký hiệu + STT dòng (mã hàng tự sinh có đổi vẫn nhận ra). Thông báo nạp báo "bỏ qua N dòng đã loại khỏi hệ thống". Nếu thật ra là hàng của mình (VD file xe nạp sau): **khôi phục** rồi nạp lại HĐ để ghép.
- **Server kiểm lại:** chỉ Kế toán / BGĐ / Admin (`app.is_acc`); chỉ loại dòng **chưa ghép nháp** (`acc_line_id` trống) và **chưa vào phiếu xuất HĐ nào**; lỗi 1 dòng → cả lô không loại. Khôi phục bị chặn nếu mã hàng đã có lại trong ERP. Lịch sử sự kiện của dòng (`out_events`) được giữ và gắn lại khi khôi phục; ghi sự kiện `loai` / `khoi_phuc`.
- Hàm mới `out_items_loai_bo(p_ids uuid[], p_ly_do text)`, `out_items_khoi_phuc(p_ids uuid[])`, `app.out_item_da_loai(jsonb)`; sửa `out_items_import` (trả thêm `loai`), `out_items_import_ton`. Bảng `out_items_loai` — RLS chỉ Kế toán / BGĐ / Admin đọc, ghi chỉ qua hàm.
- **Migration** `0077_v76.sql`. **Test:** `supabase/tests/99zr_v76.sql`; e2e tay `tests/e2e/v76.cjs`.

## Bản 77 — Mã hàng tự sinh có thêm STT dòng trên HĐ (23/12/2026)

- HĐ chính thức APT nạp bằng **file XML từ bản này**: mã hàng = `{mã khai báo}-{số HĐ}-{STT}`, VD `MD3354-1-153-2` = mã khai báo `MD3354-1`, HĐ `153`, dòng `2`. STT lấy từ thẻ `<STT>` trong XML = cột STT trên hóa đơn APT. Mã này đi tiếp vào Danh mục VTHH (AMIS), Excel MISA, API MISA.
- 1 mã khai báo nằm ở 2 dòng của cùng HĐ → 2 mã riêng (trước: trùng mã, phân biệt bằng "phần 2").
- **Dòng đã có trong ERP trước bản này giữ nguyên mã cũ** `{mã khai báo}-{số HĐ}` (đã dùng trên AMIS / MISA) — kể cả khi nạp lại file, ghép tay, sửa mã khai báo. Cột `out_items.ma_stt` đánh dấu dòng dùng mã mới; server quyết định dạng mã, không phụ thuộc bản web đang mở.
- Dòng chưa ghép được nháp vẫn là mã tạm `CHUAKB-{số HĐ}-{STT}`, ghép xong đổi thành `{mã khai báo}-{số HĐ}-{STT}`. Mã `HH…` nạp từ sổ Excel không đổi.
- **HĐ tồn nạp tay** (mã dạng cũ, không STT): nạp XML của HĐ đó nhận lại đúng dòng, giữ mã kế toán đã nhập (trước: dòng chưa ghép nháp bị đổi thành `CHUAKB-…`); nạp HĐ tồn gặp dòng XML đã có mã mới → báo "đã có", không tạo trùng.
- Sửa `app.out_item_automa`, `out_items_import`, `out_items_import_ton`, `out_items_khoi_phuc`; hàm mới `app.out_ma_stt`, `app.out_ma_cu`.
- **Migration** `0078_v77.sql` (tự sao lưu). **Test:** `supabase/tests/99zs_v77.sql`, `tests/hd35.test.ts`.

## Bản 78 — File mẫu HĐ tồn: cột O = Tên sale, cột P = Username khách (23/12/2026)

- **Mau_6_HD_ton**: đổi thứ tự 2 cột cuối cho khớp file kế toán đang dùng — trước: O = Username, P = Tên sale; nay: **O = Tên sale, P = Username khách**. Hướng dẫn trong cửa sổ Nạp HĐ tồn ghi rõ vị trí cột.
- ERP vẫn đọc theo **tên tiêu đề cột** nên file theo mẫu cũ (tiêu đề `Username` / `Tên sale`) nạp bình thường.
- Chỉ đổi giao diện + file mẫu, không có migration. **Test:** `tests/hdton.test.ts`.

## Bản 79 — Phép năm khi xin nghỉ sang năm sau (23/12/2026)

- **Lỗi:** tháng 12/2026 xin nghỉ 04/01/2027 bị báo "Phép năm còn 0.00 ngày" dù màn hình hiện còn 1,5. Đơn được kiểm theo sổ phép 2027, mà 2027 chưa cộng tháng nào và chưa ai nhập phép tồn; màn hình lại hiện số của 2026.
- **Phép tồn tự chuyển** (từ 2027): phép còn lại của năm trước tự sang năm sau, dùng cho ngày nghỉ đến **30/06**. Sổ phép năm → cột **Tồn năm trước** để trống = tự chuyển (hiện số mờ); HCNS nhập số (kể cả 0) thì lấy số nhập. Phép tồn tính trực tiếp từ sổ năm trước nên nghỉ thêm trong tháng 12 thì tự giảm. Nhân sự chưa có sổ phép 2026 thì không tự chuyển.
- **Xin trước được tính cả phép cộng đến tháng nghỉ.** VD còn 1,5 ngày của 2026, xin nghỉ 04/01/2027 → 1,5 + 1 = 2,5 ngày.
- **Không xin quá phép:** "Còn xin được" trừ cả đơn đã đặt cho các tháng sau; phép tồn đã đặt cho đơn đầu năm sau thì không dùng lại trong năm cũ. Đơn đã duyệt cho tháng sau không cộng vào "Đã dùng" mà ghi riêng "đã đặt trước". Xin trước tối đa đến hết năm sau.
- Trang Xin nghỉ hiện số phép theo **năm của ngày nghỉ** đang chọn. Tab Phép còn lại xem được năm sau.
- **Đơn vắt qua 2 năm** (VD 30/12 – 05/01): ngày nào trừ vào phép của năm đó; trước đây trừ hết vào năm cũ.
- Hàm `leave_balance(p_profile, p_year, p_start, p_end)`, `app.leave_check`, `app.leave_carry`, `app.leave_uses`, `app.leave_accrued`. Nâng cấp: `supabase/migrations/0079_v79.sql`. Kiểm thử: `supabase/tests/99zt_v79.sql`.

## Bản 80 — Kho tờ khai hải quan + tờ khai cắt theo hóa đơn (26/12/2026)

- **Vì sao:** khách bán TMĐT bắt buộc phải có tờ khai nhập khẩu. Mỗi xe có 4–7 tờ khai, mỗi tờ khoảng 50 mặt hàng của nhiều khách, trước đây phải dò và cắt tay.
- **Kho tờ khai** (`#/hd/to-khai`, Kế toán / BGĐ / Admin) → **⇪ Up tờ khai**: kéo thả thư mục xe, nhiều file `.xls` hoặc `.zip` tải từ Google Drive (không cần giải nén), nhiều xe một lần.
  - Trình duyệt đọc ngay file tờ khai VNACCS, **tự nhận xe theo hàng bên trong** (trùng tên + SL với dòng đối soát); không đủ chắc thì theo ngày trong tên thư mục (`APTHJ090_1012` → xe 1012), cuối cùng chọn tay. Báo thiếu tờ (VD 6/7).
  - File gốc lưu Google Drive công ty: `ERP_NAMTRUNG/To khai/<năm-tháng>/<xe>`. CO, chứng từ khác lưu cùng xe để tra / tải, không gửi sale.
  - Bấm vào xe: xem PDF đầy đủ, tải file gốc, tải cả xe `.zip`, gỡ file. Up lại cùng số tờ khai → thay bản cũ, giữ dòng đã ghép nếu tên + SL không đổi.
- **Ghép dòng tờ khai ↔ dòng đối soát của xe** (`app.tk_ghep_xe`, máy chủ): ① tên trên **HĐ chính thức APT** trùng (không kể dấu, dấu câu, hoa thường) + đúng SL → ② tên nháp trùng + đúng SL → ③ đúng SL + mã HS, tên giống ≥ 60% và hơn hẳn dòng kế tiếp (hiện ở "nên xem lại") → ④ kế toán chọn tay. Nhiều dòng trùng cả tên lẫn SL: chỉ tự ghép khi hai bên bằng số dòng, cặp theo giá.
  - Kiểm trên 2 xe thật (0711, 1012): 223/223 dòng, 117/117 phiếu đã ký.
  - Xe hoặc HĐ APT nạp sau tờ khai → tự ghép lại (trigger; lỗi ghép không chặn việc nạp).
- **Sale — Hóa đơn của tôi → Đã ký → 📑 Tờ khai:** xem, tải PDF, chia sẻ Zalo (điện thoại). PDF = 2 trang chung + đúng các trang hàng của phiếu, nguyên nội dung tờ khai; phiếu nhiều tờ khai / nhiều xe gộp 1 file. Nút xanh = đủ, vàng = thiếu dòng, xám = chưa có.
  - Máy chủ chỉ trả trang của phiếu **đã ký** trong phạm vi sale; bản đầy đủ và file gốc chỉ Kế toán / BGĐ / Admin (có hàng và giá nhập của khách khác). Mỗi lần xem ghi nhật ký.
  - Up xong, sale có phiếu đã ký đủ tờ khai được báo 1 thông báo / xe (chỉ xe trong 14 ngày gần đây, bỏ tick được).
- **Không cần máy chủ chuyển đổi, không cần cập nhật Apps Script.** PDF dựng trên trình duyệt từ nội dung in của file `.xls` (`src/lib/xls.ts`, `tokhai.ts`, `tkpdf.ts`; phông `public/fonts/tk-*.ttf`).
- Bảng mới `tk_files`, `tk_trang` (không vào sao lưu hằng ngày — file gốc đã ở Drive), `tk_hang`, `tk_ghep`. Sửa `drive_redeem`, `backup_tables`. Sửa kèm: tab Đã ký trên điện thoại hết tràn ngang.
- **Migration** `0080_v80.sql`. **Test:** `supabase/tests/99zu_v80.sql`, `tests/tokhai.test.ts`; e2e tay `tests/e2e/v80.cjs`.

## Bản 81 — Up tờ khai: đọc file .xlsx, hiện "khớp X/Y dòng của xe" (26/12/2026)

- **Đọc được tờ khai `.xlsx`.** Có tờ khai từng được mở và lưu lại bằng Google Sheets / Excel mới thành `.xlsx`, trước đây ERP coi là chứng từ khác nên báo "Thiếu 1 tờ" (VD xe 1011, tờ 3/3). File kiểu này mất điểm ngắt trang → tách trang theo dấu `<IMP>` đầu mỗi trang.
- Màn hình up hiện **Khớp X/Y dòng của xe**: Y = số dòng hàng của xe trên ERP, X = số dòng tìm thấy đúng tên + SL trong tờ khai. Chưa đủ thì ghi rõ còn mấy dòng và cách xử lý.
- Thiếu tờ thì ghi **số thứ tự tờ thiếu** (VD "Thiếu tờ 3/3"). File không phải tờ khai (bảng kê danh sách hàng) chỉ ghi chú xám, không còn là cảnh báo.
- Chỉ đổi giao diện + bộ đọc file, không có migration. **Test:** `tests/tokhai.test.ts`.

## Bản 82 — Tờ khai: 2 nút "Tờ khai" và "Gộp" (26/12/2026)

- Hóa đơn của tôi → Đã ký, mỗi dòng có 2 nút, sale chọn theo yêu cầu của khách:
  - **📑 Tờ khai** (nút to gấp 3): chỉ các trang có mặt hàng của hóa đơn, 1 mặt hàng = 1 trang. Đầu trang vẫn có số tờ khai, ngày đăng ký, cơ quan hải quan.
  - **Gộp**: thêm 2 trang đầu của mỗi tờ khai (đơn vị nhập khẩu, ngày thông quan, tổng trị giá cả lô).
- Dữ liệu chỉ tải khi bấm; bấm nút còn lại của cùng hóa đơn không tải lại. Không phải up lại tờ khai, không có migration.
- Hóa đơn gộp nhiều đơn nằm trên nhiều xe: 1 file PDF gồm trang hàng của mọi xe, xếp theo ngày tờ khai; xe nào chưa có tờ khai thì nút báo số dòng còn thiếu.
- **Test:** `supabase/tests/99zv_v82.sql` (hóa đơn 4 xe cùng tên hàng, cùng số lượng), `tests/tokhai.test.ts`, e2e tay `tests/e2e/v80.cjs`.
- **Điện thoại:** khung xem tờ khai / hóa đơn không còn trôi theo khi kéo trên iPhone (ghim trang nền `useKhoaCuon`, khung vẽ thẳng vào `body`), nút Đóng luôn ở đầu màn hình, đóng xong danh sách đứng đúng chỗ cũ. Dòng hóa đơn tab Đã ký xếp lại theo khổ dọc, nút tờ khai rộng hết hàng.

## Bản 83 — Bảo mật: chặn người chưa đăng nhập, thay dữ liệu thật trong file kiểm thử (27/12/2026)

- **Lỗ hổng:** repo công khai, `public/config.js` có địa chỉ máy chủ + khóa publishable (khóa này vốn công khai). Nhưng các bản trước chỉ `grant … to authenticated` mà không `revoke … from public, anon`, nên **người chưa đăng nhập gọi được hơn 100 hàm**. Phần lớn hàm tự kiểm quyền; 3 hàm trả dữ liệu cho người lạ:
  - `out_md_lookup`: nhập mã đơn (MD0001, MD0002…) → username, tên khách, giá khách.
  - `out_buyer_lookup`: nhập MST → tên, địa chỉ, email đơn vị nhận HĐ.
  - `out_buyers_for`: nhập username → pháp nhân của khách.
- **Sửa (migration `0082_v83.sql`):**
  - Mọi hàm schema `public`: thu quyền của PUBLIC + anon; vai trò nào đang dùng được (authenticated, service_role) thì cấp lại đích danh → người đăng nhập và Edge Functions dùng như cũ. Anon chỉ còn 4 hàm: `login_content` (màn hình đăng nhập), `backup_tables`, `backup_page`, `drive_redeem` (Apps Script, tự kiểm mã sao lưu 48 ký tự).
  - Thu mọi quyền của anon trên bảng / view / sequence `public`; hàm / bảng tạo sau không tự cấp cho anon nữa.
  - 3 hàm trên tự kiểm thêm "đang đăng nhập + tài khoản hoạt động".
  - Kho `quote-images`, `branding`: người lạ không liệt kê được file nữa; ảnh vẫn hiện qua link công khai như cũ.
- **Quy ước từ bản này:** hàm mới luôn `revoke all on function … from public, anon;` + `grant execute … to authenticated;`. Test `99zw_v83.sql` làm CI **báo lỗi** nếu có hàm `public` anon gọi được (ngoài 4 hàm trên) hoặc anon còn quyền trên bảng.
- **Dữ liệu thật trong file kiểm thử / mẫu:** thay bằng dữ liệu giả cùng định dạng: số CCCD / MST cá nhân, số điện thoại, username khách, tên hộ kinh doanh, tên và tài khoản sale. Test đối soát xe 25/10 (file mẫu ngoài repo) đọc bảng tên sale ↔ tài khoản từ `tests/fixtures/xe2510.json` (`sale_map`, `sale_accs`) thay vì ghi trong code.
  - **Chưa xử lý:** migration cũ (`0007_seed`, `0016_v10`, `0019_v12`) và `setup.sql` vẫn còn email Admin, tên / tài khoản sale; theo quy ước không sửa migration cũ. Dữ liệu cũ vẫn nằm trong **lịch sử git**: muốn xóa hẳn phải viết lại lịch sử repo (việc riêng, cần quyết định riêng).
- **Test:** `supabase/tests/99zw_v83.sql`; toàn bộ `npm test` + `db:test` chạy lại với dữ liệu giả.

## Bản 85 — Đối soát xe tải nhanh, bộ lọc đủ thông tin ở Hóa đơn của tôi (28/12/2026)

- **Đối soát xe của tôi tải chậm:** đo trên máy chủ thật, mỗi lần mở mất 0,8–0,9 giây chỉ để kiểm quyền, vì quy tắc xem (RLS) gọi lại hàm kiểm quyền cho **từng dòng** (1.600 dòng).
  - Migration `0084_v85.sql`: bọc hàm kiểm quyền trong `(select …)` để mỗi truy vấn chỉ kiểm 1 lần, áp cho `acc_lines`, `acc_trucks`, `acc_events`, `out_items`, `out_invoices`, `out_invoice_lines`. **Ai xem được gì giữ nguyên.** Quy ước: RLS mới viết theo kiểu `sale_id = any((select app.my_scope())::uuid[])`, không gọi `app.in_tree(cột)` trên bảng nhiều dòng.
  - Trang giữ danh sách lần xem trước (trong bộ nhớ, theo tài khoản): mở lại hiện ngay, tải bản mới ở nền; xử lý 1 dòng xong danh sách không biến mất. Gõ tìm không dựng lại chuỗi của mọi dòng ở mỗi phím. Lỗi tải thì báo, không hiện "Không có dòng nào cần xử lý".
- **Hóa đơn của tôi — bộ lọc chung cho 4 tab** Chờ tôi duyệt nháp / Bị trả / Đang xử lý / Đã ký (và màn Lưu trữ HĐ), `src/pages/hd/LocHd.tsx`:
  - 1 ô tìm mọi thông tin: tên hàng, mã hàng, khách, MST, username, mã đơn, số HĐ vào / ra, xe, sale, mã tra cứu, tổng tiền, ngày. Không cần gõ dấu; nhiều từ thì phải có đủ.
  - ⚙ Lọc chi tiết: tên hàng, khách, mã đơn, số HĐ, xe, khoảng ngày, khoảng tiền — ghép được với nhau.
  - Đổi tab vẫn giữ bộ lọc, số trên tab là số phiếu khớp; dòng hiện tên mặt hàng khớp (🔎). Tab gộp nhiều trạng thái có nút chọn riêng từng trạng thái.
  - Lọc ở máy chủ (`out_invoices_page`, tham số `loc`) nên tìm được cả HĐ đã ký cũ ngoài 500 dòng đang hiện.
- **Thứ tự cập nhật:** chạy migration `0084_v85.sql` trước, rồi mới đưa giao diện lên (giao diện mới chạy với máy chủ cũ thì bộ lọc không có tác dụng).
- **Test:** `supabase/tests/99zy_v85.sql` (so từng tài khoản thấy đúng tập dòng như quy tắc cũ; bộ lọc), e2e tay `tests/e2e/v85.cjs` (dữ liệu giả tự nạp).

## Bản 86 — Sổ hóa đơn: Nhập – Xuất – Tồn (28/12/2026)

- Menu Kế toán – Hóa đơn: **Sổ hóa đơn** (`#/hd/ql`) thay cho "Duyệt giá & tồn HĐ". Kế toán / BGĐ thấy hết; trưởng phòng / trưởng nhóm thấy nhóm mình; sale thường không vào.
- **📊 Nhập – Xuất – Tồn:** `tồn đầu + nhập − xuất = tồn cuối` theo tháng / từ đầu đến nay / khoảng ngày tự chọn; bảng từng mặt hàng (HĐ nhập, xe, HĐ xuất, còn lại). Bấm vào mặt hàng → đường đi: nhập, từng HĐ xuất, tồn sau mỗi lần.
  - Nhập = dòng HĐ chính thức APT, theo ngày HĐ vào (thiếu ngày → tính vào tồn đầu kỳ). Xuất = HĐ **đã ký**, theo ngày HĐ, tính theo **giá nhập** để cộng trừ được; doanh số và thuế ghi riêng.
  - Tồn cuối tách 2 phần: đã lên phiếu nhưng chưa ký, và chưa xuất (= tồn ở Bàn làm việc kế toán).
  - 4 ô cảnh báo tính đến hôm nay, bấm vào ra đúng danh sách: tồn quá 30 ngày, HĐ đã ký thiếu số HĐ, hàng nhập thiếu ngày HĐ, bán dưới giá nhập (thêm ô xuất vượt số nhập nếu có).
- **📥 HĐ nhập vào / 📤 HĐ xuất ra / 🚚 Theo xe hàng:** cùng nguồn số, bấm vào dòng để đi tiếp HĐ nhập ↔ mặt hàng ↔ HĐ xuất ↔ xe. Theo xe: dòng nháp chưa có HĐ nhập tách rõ thiếu HĐ / chờ hợp quy / APT xuất thẳng.
- Bộ lọc chung như Bản 85, lọc thêm theo sale và tình trạng; **⬇ Excel** từng tab theo bộ lọc. Excel HĐ xuất ra: mỗi mặt hàng 1 dòng, cột gần giống sổ chi tiết bán hàng để dò với MISA.
- **👤 Tồn theo sale** và **✅ Duyệt giá** giữ nguyên như cũ, thành 2 tab (`#/hd/ql?tab=duyet`).
- Tab Đối chiếu MISA: xem Bản 87.
- Migration `0085_v86.sql` chỉ thêm hàm đọc `so_hd`, `so_hd_di`, `so_hd_canh_bao`; chạy trước khi đưa giao diện lên.
- **Bản 86b** (`0086_v86b.sql`): tab Theo xe hàng tính gộp 1 lần thay vì quét lại sổ cho từng dòng (6,4 giây → dưới 1 giây), kết quả không đổi.
- **Test:** `supabase/tests/99zz_v86.sql`, `tests/sohd.test.ts`, e2e tay `tests/e2e/v86.cjs`.

## Bản 87 — Sổ hóa đơn: Đối chiếu tồn kho MISA (28/12/2026)

- Sổ hóa đơn → **⚖️ Đối chiếu MISA** (kế toán / BGĐ): nạp Excel báo cáo **Tổng hợp tồn kho** của MISA → so từng **mã hàng** với ERP. File chỉ đọc trên trình duyệt, không ghi vào ERP hay MISA; tải lại trang thì nạp lại.
- Tự nhận kỳ trên dòng tiêu đề (Năm / Quý / Tháng / Từ ngày … đến ngày …), sửa được. Tự tìm cột theo tên, nhiều kho thì cộng lại. Kiểm dòng Tổng cộng và báo mã mà chính MISA có đầu kỳ + nhập − xuất khác cuối kỳ.
- Kết quả: MISA chưa xuất kho đủ (ERP đã ký HĐ) · MISA xuất nhiều hơn · lệch SL nhập · lệch giá trị nhập · nghi cùng hàng khác mã (cùng tên + SL) · chỉ có trên MISA · chỉ có trên ERP · khớp. So tổng **đầu kỳ + nhập** vì hàng năm trước MISA để ở đầu kỳ còn ERP có thể ghi là nhập. Xuất của ERP = HĐ đã ký.
- Bấm số HĐ để mở phiếu; ⬇ Excel theo nhóm đang xem.
- Tab Nhập – Xuất – Tồn thêm **⬇ Mẫu tồn kho MISA**: tồn kho ERP đúng 12 cột của báo cáo MISA.
- Không có migration.
- **Test:** `tests/tonmisa.test.ts`, e2e tay `tests/e2e/v87.cjs`.

## Bản 88 — Sổ hóa đơn: xem kỳ cũ rõ ràng hơn, bớt gọi máy chủ (28/12/2026)

- **Dễ hiểu nhầm:** xem tháng 11 thì số tồn là **tại 30/11**, hàng ký HĐ ngày 02/12 hiện "Chưa xuất" dù nay đã xuất. Số đúng nhưng trông như sai.
  - Dòng đó nay hiện **Xuất sau kỳ** + số HĐ, ngày; cột còn lại thêm "nay còn …". Ô tồn cuối ghi rõ "tại ngày …" / "đến hôm nay"; có khung giải thích bao nhiêu trong số tồn lúc đó đã xuất về sau.
  - Phiếu lập trong kỳ nhưng ký sau kỳ được tính là chưa ký tại cuối kỳ (trước đây nhãn ghi "đã ký").
  - Bấm "Từ đầu đến nay" thì nút tháng không còn sáng cùng.
- **Bớt gọi máy chủ:** nhớ kết quả vừa xem 60 giây (đổi tab / đổi tháng qua lại hiện ngay); ô cảnh báo chỉ tính ở tab Nhập – Xuất – Tồn; số chờ duyệt giá đếm bằng câu nhẹ.
- Migration `0087_v88.sql`: `so_hd` trả thêm `phieu[].tt`, `sau`, `nay`. Số tồn đầu / nhập / xuất / tồn cuối không đổi. Đưa giao diện lên trước rồi chạy migration.
- **Test:** thêm vào `99zz_v86.sql`, `tests/e2e/v86.cjs`.

## Bản 89 — Đối chiếu MISA: kết luận rõ và việc cần làm (29/12/2026)

- Đầu màn có 3 ô: **✅ Khớp — yên tâm** · **⚠ Cần xử lý** (mở sẵn) · **🗄 Tồn cũ chỉ trên MISA** (không có trên ERP, trong kỳ không nhập, không xuất — không tính là lệch).
- Danh sách **Việc cần làm** cho từng nhóm lệch; file Excel thêm cột "Việc cần làm".
- "Khớp" nay đòi cả **tiền tồn** bằng nhau (chừa 1.000 đ làm tròn). Số lượng khớp mà tiền tồn khác → nhóm **MISA chưa đúng tiền tồn** (thường do chưa chạy "Tính giá xuất kho").
- Mã chỉ có trên MISA mà trong kỳ có nhập / xuất → nhóm riêng cần xem.
- Bảng tổng tiền chỉ cộng mã **có ở cả 2 bên**.
- Kỳ so khác kỳ ghi trong file → cảnh báo đỏ và nút **Về đúng kỳ file**.
- Không có migration.
- **Test:** `tests/tonmisa.test.ts`, e2e tay `tests/e2e/v87.cjs`.

## Bản 90 — Kế toán sửa đơn giá nhập (29/12/2026)

- Kế toán / Admin sửa được đơn giá nhập của dòng **chưa lên phiếu nào**: nút **✎** cạnh đơn giá ở Sổ hóa đơn → Nhập – Xuất – Tồn, và **✎ Sửa giá nhập** ở nhóm "Lệch giá trị nhập" của Đối chiếu MISA (có nút điền sẵn giá theo MISA).
- Bắt buộc ghi lý do; lưu giá cũ / mới / người sửa vào `out_events`. Dòng HĐ tồn tính lại giá xuất khách theo đúng hệ số cũ; giá do sale nhập giữ nguyên.
- Nạp lại XML của HĐ đầu vào sẽ lấy lại giá ghi trên HĐ.
- Migration `0088_v90.sql`: chạy trên Supabase trước (hoặc ngay sau) khi đưa giao diện lên; chưa chạy thì bấm Lưu sẽ báo lỗi.
- **Test:** `supabase/tests/99zzz_v90.sql`.


## Bản 91 — Gỡ phiếu kẹt "chờ export" khi MISA đã ký (31/12/2026)

- **Lỗi:** sale trả sửa → kế toán sửa và ký thẳng trên MISA → bấm "Gửi lại kế toán" → phiếu lên v2, ERP coi HĐ vừa ký là "nháp cũ" nên không nhận. Phiếu nằm mãi ở "Đã gửi — chờ export", không tạo / nạp nháp được, không có ô nhập mã tra cứu.
- Dò MISA: phiếu chỉ tăng phiên bản, nội dung vẫn y như nháp đã gửi MISA (đơn vị mua, MST, địa chỉ, thanh toán, dòng hàng, tiền) → tự chuyển **Đã ký** kèm số HĐ, mã tra cứu.
- Phiếu có sửa nội dung: kế toán mở phiếu, bấm **✓ Nhận HĐ đã phát hành** (hàm `out_misa_nhan_ky`). Bắt buộc đúng MST và tổng tiền; khác chỗ khác thì phải ghi lý do. Sai MST / tiền → xử lý điều chỉnh, thay thế trên MISA.
- "Việc tiếp theo" của phiếu kẹt chỉ đúng việc phải làm, không còn bảo xuất file MISA.
- Migration `0089_v91.sql`: chạy trên Supabase trước khi đưa giao diện lên; tự gỡ các phiếu đang kẹt có nội dung không đổi.
- **Test:** `supabase/tests/99zzzz_v91.sql`, e2e tay `tests/e2e/v91.cjs`. Sửa `60_v7.sql` cố định ngày (trượt khi chạy từ 31/12/2026, chặn deploy).
