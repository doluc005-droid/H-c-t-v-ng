# Lexi v1 — Web app học từ vựng cá nhân

## 1. Chạy thử không cần tài khoản

Ứng dụng nằm trong thư mục `lexi-v1/` của repo. Khi `config.js` còn trống, Lexi khởi tạo 20 từ mẫu tiếng Anh, lưu bằng localStorage và đọc bằng giọng hệ thống. Chế độ này không có Gemini hoặc đồng bộ thiết bị. Không mở trực tiếp `index.html` bằng file://. Để chạy local, chạy `python -m http.server 8000` tại gốc repo rồi mở http://localhost:8000/lexi-v1/.

## 2. GitHub Pages

1. Đẩy cấu trúc repo lên GitHub. Không chuyển riêng nội dung `lexi-v1/` ra gốc.
2. Vào Settings → Pages → Build and deployment → Deploy from a branch, chọn `main` và thư mục `/ (root)`.
3. Mở `https://<user>.github.io/<repo>/lexi-v1/`. Trên Safari, Share → Add to Home Screen để cài web app. Cloud và Gemini cần Internet.

Tài liệu: https://docs.github.com/en/pages/quickstart

## 3. Supabase: đồng bộ dữ liệu

1. Tạo project tại https://supabase.com/dashboard. Chạy `schema.sql` trong thư mục `backend/` bằng SQL Editor. Bảng `vocab` bật RLS, chỉ cho người dùng đăng nhập đọc/ghi dữ liệu của chính họ.
2. Authentication → Users → Add user → Create new user. Nhập email, mật khẩu mạnh, bật Auto Confirm User nếu có. Sao chép UUID của user. Có thể tắt Allow new users to sign up trong Auth settings để chỉ dùng cá nhân.
3. Trong Connect hoặc Project Settings → API Keys, lấy Project URL và publishable key (hoặc legacy anon key). Mở `config.js` trong GitHub → Edit → điền hai giá trị (giữ dấu nháy) → Commit. Không dùng secret key/service_role key.
4. Khi mở web, đăng nhập bằng tài khoản vừa tạo. Thêm 20 từ mẫu hoặc nhập JSON từ chế độ thử nghiệm. Lưu ý export JSON trước khi chuyển cloud; không tự động gộp dữ liệu local.
5. Dùng cùng tài khoản trên cả hai thiết bị. Mở mục Hôm nay/Từ điển/Tiến độ hoặc Cài đặt → Làm mới dữ liệu để tải lại. Không nên học cùng một từ đồng thời trên hai thiết bị; v1 sử dụng lần ghi cuối cùng cho cùng một từ. Cần Internet để lưu khi ở cloud.

Tài liệu: https://supabase.com/docs/guides/database/postgres/row-level-security

## 4. Gemini: tạo thẻ và đọc

1. Tạo API key ở https://aistudio.google.com/apikey. Không đưa key vào GitHub, config.js hay gửi qua chat.
2. Supabase Dashboard → Edge Functions → Deploy a new function → Via Editor (tên mục có thể thay đổi). Đặt tên chính xác `gemini`, thay toàn bộ code index.ts bằng file `backend/gemini-edge.ts`, Deploy.
3. Edge Functions → Secrets: thêm `GEMINI_API_KEY` (key từ AI Studio), `ALLOWED_USER_ID` (UUID user ở bước 3). Có thể cấu hình `GEMINI_TEXT_MODEL` và `GEMINI_TTS_MODEL` nếu model mặc định không được cấp quyền. Mặc định `gemini-3.8-flash` và `gemini-3.8-flash-tts`, dùng Interactions API. Nếu gateway báo 401 dù đã đăng nhập, tắt Verify JWT ở function và thử lại: code function luôn xác thực access token bằng Supabase Auth và đối chiếu ALLOWED_USER_ID trước khi gọi Gemini. Không xóa bước kiểm tra trong code.
4. Chạy `backend/audio-storage.sql` để thiết lập bucket riêng và policy theo UID. Mở web, thêm thẻ rồi bấm nút nghe. Audio cloud được cache ở Supabase và trên thiết bị. Thẻ cũ tạo audio khi nghe lần đầu. Xem usage để kiểm soát quota/billing Gemini.

Tài liệu: https://supabase.com/docs/guides/functions/quickstart-dashboard ; https://ai.google.dev/gemini-api/docs/speech-generation ; https://ai.google.dev/gemini-api/docs/structured-output

## 5. Thuật toán ôn

`R(t)=exp(-t/S)`, mục tiêu R=0.9, S=interval/(-ln(0.9)). Đây là mô hình heuristic, không phải FSRS hoặc xác suất đo được. Nhớ lần đầu: 1 ngày; tiếp theo 2, 4, 9, 20, 44... (có hiệu chỉnh nếu ôn trễ, tối đa 365 ngày). Quên: 10 phút, reset chuỗi nhớ. Từ chỉ được đánh dấu củng cố nếu nhớ ≥3 lần liên tiếp và interval ≥5 ngày. Ưu tiên thẻ đến hạn; giảm từ mới khi tỷ lệ nhớ 7 ngày <65%, tạm dừng từ mới khi tồn đọng vượt giới hạn. 10 từ mới/ngày và 50 thẻ ôn/phiên theo mặc định. Mỗi lượt lưu lịch sử vào bản ghi của từ. Biểu đồ tiến độ tính trên kho từ thực tế, không phải bộ CEFR đầy đủ. AI tạo nhãn trình độ tham khảo, có thể sai.

## 6. File nào dùng để chỉnh?

- `index.html`, `style.css`: giao diện.
- `app.js`: điểm khởi động, điều phối màn hình, luồng học và dịch vụ.
- `src/domain/`: lịch ôn và quy tắc thẻ.
- `src/data/seed.mjs`: 20 từ mẫu (tự biên soạn, không phải bộ NGSL chính thức).
- `config.js`: thông tin public Supabase, số từ mỗi ngày. Tạo từ `config.example.js` khi dựng bản clone.
- `backend/`: SQL và Edge Function cần triển khai tại Supabase.
- `tests/`: chạy `npm test` từ gốc repo.

Giới hạn v1: chưa có bộ từ 8.648 từ, ảnh minh họa tự động, chấm phát âm microphone, thông báo push, FSRS hoặc đồng bộ xung đột nâng cao. Gemini và cloud cần project cùng key riêng. Không cam kết các dịch vụ luôn miễn phí.
