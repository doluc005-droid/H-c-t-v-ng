# Lexi — học từ vựng

Ứng dụng web tĩnh nằm trong `lexi-v1/`. Khi publish GitHub Pages từ gốc nhánh, mở `/<tên-repo>/lexi-v1/`.

## Chạy local

1. Sao chép `lexi-v1/config.example.js` thành `lexi-v1/config.js`.
2. Để hai trường Supabase trống để dùng chế độ thử nghiệm trên trình duyệt, hoặc điền project URL và publishable key để bật đồng bộ.
3. Chạy `python -m http.server 8000` tại gốc repo rồi mở `http://localhost:8000/lexi-v1/`.

## Kiểm thử

Cài Node.js 24 trở lên, rồi chạy `npm test` hoặc `node --test` tại gốc repo.

## Supabase

Các tệp triển khai nằm trong `backend/`. Chạy `schema.sql` và `audio-storage.sql` trong SQL Editor, sau đó triển khai `gemini-edge.ts` dưới tên `gemini`. `config.js` chỉ nhận project URL và publishable key. Đặt `GEMINI_API_KEY` và `ALLOWED_USER_ID` trong Edge Function secrets.

Chi tiết sản phẩm và thao tác được ghi trong [lexi-v1/README.md](lexi-v1/README.md).
