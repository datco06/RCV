# Rung Chuông Vàng tiếng Anh · Cụm Đoàn số 4 mở rộng 2026

Cổng thi RCV độc lập với web LLCT, dùng project Supabase, Worker và Pages riêng.

## Nộp bài theo lô

Cập nhật theo thứ tự sau trên đúng project của cuộc thi.

1. Chạy các migration còn thiếu theo số thứ tự, gồm `supabase/migrations/004_submit_exam_batch.sql`. Không chạy lại seed trên hệ thống đang có dữ liệu.
2. Triển khai Worker trước. Các tab cũ vẫn dùng được API lưu từng câu. Giao diện mới tạo phiên qua `/api/sessions-batch`.
3. Triển khai Pages với lệnh build `npm run build` và thư mục đầu ra `dist`. Chỉ phát hành các tệp giao diện và tài nguyên công khai. Thư mục `supabase` chứa cả đáp án đúng.

Trình duyệt lưu lựa chọn trong localStorage. Tải lại trên cùng trình duyệt sẽ lấy lại đề từ máy chủ và ghép bản nháp. Xóa dữ liệu trang web, đổi thiết bị hoặc chặn lưu trữ có thể làm mất lựa chọn chưa nộp. Khi nộp, trình duyệt gửi danh sách `{questionId, answerId}` một lần, dùng `null` cho câu bỏ trống. Khi mất phản hồi, gửi lại cùng gói để lấy kết quả đã ghi. Sự kiện rời tab cũng kết thúc bài bằng đường nộp này.

Worker lưu ngân hàng theo ID trong bộ nhớ từng tiến trình tối đa 15 giây. Hàm `submit_exam_batch` khóa phiên, kiểm tra mã câu và chấm theo bản đề riêng của phiên. Thời gian xếp hạng tính đến lúc Worker nhận đủ bài, tối đa bằng hạn thi. Hệ thống nhận thêm tối đa 5 giây để truyền gói cuối. Nếu bài chưa đến máy chủ sau mốc đó, cần đối soát thủ công.

## Luật thi và chức năng

- Mỗi lượt bốc ngẫu nhiên 30 câu từ ngân hàng RCV; ngân hàng có 100 câu trong bộ đề; 96 câu sử dụng được và 4 câu có dữ kiện/đáp án lựa chọn bị thiếu hoặc sai trong tài liệu gốc nên được giữ INACTIVE để tránh chấm nhầm.
- Mỗi câu có 40 giây. Trình duyệt tự chuyển câu khi chọn hoặc hết giờ. Máy chủ chỉ nhận bài cuối nên không thể xác minh thời điểm chọn từng câu hoặc việc quay lại bằng phần mềm đã chỉnh sửa. Không có nút quay lại hoặc nút chuyển câu.
- Tối đa một lượt thi cho mỗi mã sinh viên. Hạn phiên trên máy chủ là 25 phút. Tổng thời gian cho 30 câu là 20 phút.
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
2. Với database mới, chạy các migration theo thứ tự, rồi `supabase/seed.sql` trong SQL Editor.
3. Với project đã có dữ liệu, chỉ chạy các migration còn thiếu, đến hết 004.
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
6. Triển khai website bằng `npx wrangler pages deploy dist --project-name <rcv-pages-project>`.

## Dữ liệu và quyền riêng tư

RCV và LLCT có cơ sở dữ liệu riêng, không dùng chung thông tin thí sinh hay kết quả. Bảng xếp hạng không trả email hoặc mã sinh viên. Secret key và mật khẩu chỉ tồn tại ở phía Worker.
