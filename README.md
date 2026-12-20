# Rung Chuông Vàng tiếng Anh · Cụm Đoàn số 4 mở rộng 2026

Cổng thi RCV độc lập với web LLCT, dùng project Supabase, Worker và Pages riêng.

## Luật thi và chức năng

- Mỗi lượt bốc ngẫu nhiên 30 câu từ ngân hàng RCV; ngân hàng có 100 câu trong bộ đề; 96 câu sử dụng được và 4 câu có dữ kiện/đáp án lựa chọn bị thiếu hoặc sai trong tài liệu gốc nên được giữ INACTIVE để tránh chấm nhầm.
- Mỗi câu có 40 giây. Chọn đáp án sẽ lưu ở máy chủ rồi tự chuyển câu; hết giờ, máy chủ chuyển sang câu kế tiếp. Không có nút quay lại hoặc nút chuyển câu.
- Tối đa một lượt thi cho mỗi mã sinh viên. Thời gian thi tối đa là 15 phút.
- Tải lại trang trong một lượt đang thi sẽ khôi phục phiên và đáp án đã lưu.
- Ban Tổ chức đăng nhập tại `/tochuc.html`; bảng thống kê, lịch mở/đóng, ngân hàng câu hỏi và xuất Excel ở `/thong-ke.html`.
- Rời trang thi sẽ ghi nhận sự kiện và kết thúc lượt theo cơ chế chống gian lận.
- Bảng xếp hạng công khai chỉ hiện tên, điểm, trường và thời gian.

## Cấu trúc

- `index.html`, `dang-ky.html`, `tochuc.html`, `thong-ke.html`: các trang của cuộc thi.
- `app.js`, `app.css`: giao diện đăng ký, phòng thi, thống kê và quản trị đã cấu hình riêng cho RCV.
- `worker/src/index.js`: API RCV riêng; khóa Supabase và thông tin đăng nhập quản trị chỉ nằm phía Worker.
- `supabase/migrations/001_init.sql`: schema và các hàm giao dịch lưu đáp án, tự chuyển câu, nộp bài.
- `supabase/migrations/002_add_candidate_phone.sql`: nâng schema cho project đã cài migration cũ.
- `supabase/seed.sql`: ngân hàng câu hỏi RCV.

## Chuẩn bị Supabase riêng

1. Dùng project Supabase dành riêng cho RCV.
2. Với database mới, chạy `supabase/migrations/001_init.sql`, rồi `supabase/seed.sql` trong SQL Editor.
3. Nếu project đã chạy migration `001` cũ, chỉ chạy thêm `supabase/migrations/002_add_candidate_phone.sql`.
4. Lấy Project URL và Secret key. Chỉ cấu hình Secret key làm Worker secret, không đưa vào JavaScript hoặc Git.
5. Database khởi tạo ở trạng thái đóng. Đăng nhập trang Ban Tổ chức để đặt lịch và mở cuộc thi.

## Chạy local với Supabase thật

```bash
npm install
cp .dev.vars.example .dev.vars
```

Điền thông tin project RCV vào `.dev.vars`, sau đó chạy API và trang tĩnh ở hai Terminal:

```bash
npm run dev:api
```

```bash
npx wrangler pages dev . --port 8788
```

Trong lúc chạy local, đặt `apiBase` trong `app-config.js` thành `http://localhost:8787/api`, rồi mở `http://localhost:8788`.

`npm run dev:demo` chỉ là mô phỏng trong bộ nhớ, không dùng Supabase và không đại diện đầy đủ cho trang quản trị.

## Triển khai riêng lên Cloudflare

1. Tạo một Pages project riêng cho RCV; dùng đúng domain `*.pages.dev` làm `ALLOWED_ORIGIN` trong `wrangler.toml`.
2. Cập nhật `SUPABASE_URL` trong `wrangler.toml` thành URL project RCV.
3. Tạo các Worker secrets, nhập giá trị khi Wrangler hỏi:

   ```bash
   npx wrangler secret put SUPABASE_SECRET_KEY
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ADMIN_SESSION_SECRET
   ```

   Dùng mật khẩu riêng và khóa phiên ngẫu nhiên tối thiểu 32 ký tự; không commit chúng.
4. Triển khai API RCV bằng `npm run deploy:api`. Ghi lại Worker URL do Wrangler trả về.
5. Đặt `apiBase` trong `app-config.js` thành `https://<RCV-worker-domain>/api` (không dùng Worker của LLCT).
6. Triển khai website bằng `npx wrangler pages deploy . --project-name <rcv-pages-project>`.

## Dữ liệu và quyền riêng tư

RCV và LLCT có cơ sở dữ liệu riêng, không dùng chung thông tin thí sinh hay kết quả. Bảng xếp hạng không trả email hoặc mã sinh viên. Secret key và mật khẩu chỉ tồn tại ở phía Worker.
