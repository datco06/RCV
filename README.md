# Rung Chuông Vàng tiếng Anh · Cụm Đoàn số 4 mở rộng 2026

Project độc lập cho cuộc thi **Rung Chuông Vàng tiếng Anh**. Mỗi thư mục dùng một project Supabase riêng, một cơ sở dữ liệu riêng và một cổng Cloudflare Pages riêng.

## Có sẵn

- `index.html`: trang chủ riêng cho cuộc thi này, dùng banner đơn vị và Times New Roman.
- `dang-ky.html`, `app.js`, `app.css`: đăng ký, đăng nhập Google, phòng thi, đồng hồ, nộp bài, xếp hạng và quản trị.
- `worker/src/index.js`: API Cloudflare Worker kết nối Supabase qua REST; khóa bí mật chỉ nằm phía máy chủ.
- `supabase/migrations/001_init.sql`: bảng thí sinh, cấu hình cuộc thi, ngân hàng câu hỏi, phiên thi, đáp án, kết quả, nhật ký và các hàm ghi đáp án/nộp bài có transaction.
- `supabase/seed.sql`: dữ liệu câu hỏi trích từ file Word đã gửi.

## Câu hỏi đã nhập

94 câu trong Word; 90 câu đủ dữ liệu đang ACTIVE, 4 câu thiếu lựa chọn/giá trị trong file gốc được giữ INACTIVE để không đưa câu lỗi vào đề.

## Kết nối project Supabase

1. Tạo một project Supabase riêng cho cổng thi này.
2. Mở **SQL Editor** của project, chạy toàn bộ `supabase/migrations/001_init.sql`, sau đó chạy `supabase/seed.sql`.
3. Trong Supabase Project Settings → API Keys, lấy **Project URL** và **Secret key**. Không đặt secret key trong JavaScript phía trình duyệt.
4. Tạo file `.dev.vars` cạnh `wrangler.toml` từ `.dev.vars.example`. Điền `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, OAuth Client ID của Google, email quản trị, `CONTEST_ID=RCV` và origin local. File `.dev.vars` đã được Git ignore.
5. Tạo Google OAuth Client ID loại Web và thêm `http://localhost:8788` cùng domain Pages sau này vào Authorized JavaScript origins.

## Chạy local

Trong Terminal tại thư mục project:

```bash
npm install
```

Mở hai Terminal:

```bash
npm run dev:api
```

```bash
npx wrangler pages dev . --port 8788
```

Trong lúc thử local, đặt `apiBase` trong `app-config.js` thành `http://localhost:8787/api`, rồi mở `http://localhost:8788`. Đây là backend thật: thao tác đăng ký và dự thi sẽ ghi vào Supabase.

## Triển khai riêng lên Cloudflare

1. Tạo Pages project riêng cho thư mục này bằng `npx wrangler pages project create`.
2. Đặt các Worker secrets bằng từng lệnh sau và nhập giá trị khi Wrangler hỏi:

   ```bash
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SECRET_KEY
   npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID
   npx wrangler secret put ADMIN_EMAILS
   ```

   Không gửi secret key lên chat hoặc commit vào Git.
3. Cập nhật `ALLOWED_ORIGIN` trong `wrangler.toml` bằng đúng domain Pages.
4. Chạy `npm run deploy:api`, lấy Worker URL rồi thay `apiBase` trong `app-config.js` bằng `https://<worker-domain>/api`.
5. Chạy `npx wrangler pages deploy . --project-name <ten-pages-project>`.

## Lưu ý

- Hai cuộc thi dùng hai project Supabase riêng theo yêu cầu. Danh sách thí sinh, lượt thi và kết quả không tự chia sẻ giữa hai project; mỗi cổng có dữ liệu đăng ký riêng.
- Database mới đang đặt cuộc thi ở trạng thái đóng (`is_open=false`). Ban Tổ chức đăng nhập bằng Google account có trong `ADMIN_EMAILS`, duyệt thí sinh rồi mở cuộc thi trong trang quản trị.
- `npm run dev:demo` chỉ mô phỏng giao diện trong bộ nhớ, không kết nối Supabase.
- Cần cấu hình OAuth, nhập migration/seed và thử với tài khoản thí sinh nội bộ trước khi dùng thật.
