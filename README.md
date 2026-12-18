# Lexi — học từ vựng

Ứng dụng web tĩnh nằm trong `lexi-v1/`. Khi publish GitHub Pages từ gốc nhánh, mở `/<tên-repo>/lexi-v1/`.

## Chạy local

Trên Windows, nhấp đúp `run-demo.cmd` ở gốc repo. Giữ cửa sổ lệnh mở, rồi vào `http://localhost:8765/lexi-v1/` bằng Chrome hoặc Edge. Nhấn `Ctrl+C` trong cửa sổ lệnh để dừng. Bản demo dùng 20 từ mẫu, lưu dữ liệu trong trình duyệt và đọc bằng giọng hệ thống. Lệnh chạy thử phục vụ cấu hình demo mà không sửa `config.js` hiện có.

Nếu đã có Python, bạn cũng có thể chạy `python -m http.server 8000` tại gốc repo và mở `http://localhost:8000/lexi-v1/`. Cách này dùng `lexi-v1/config.js` hiện có và có thể yêu cầu đăng nhập Supabase. Để thử chế độ local qua Python, tạo bản sao `config.js` trước rồi dùng nội dung từ `config.example.js`.

## Kiểm thử

Cài Node.js 24 trở lên, rồi chạy `npm test` hoặc `node --test` tại gốc repo.

## Supabase

Các tệp triển khai nằm trong `backend/`. Chạy `schema.sql` và `audio-storage.sql` trong SQL Editor, sau đó triển khai `gemini-edge.ts` dưới tên `gemini` và giữ **Verify JWT bật**. `config.js` chỉ chứa project URL và publishable key Supabase. Cách tạo tài khoản riêng, gắn Gemini key cho từng UID, đổi key và chuyển từ cấu hình cũ được hướng dẫn tại [lexi-v1/README.md](lexi-v1/README.md).

Chi tiết sản phẩm và thao tác được ghi trong [lexi-v1/README.md](lexi-v1/README.md).
