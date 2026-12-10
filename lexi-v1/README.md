# Lexi v1 — Web app học từ vựng cá nhân

## 1. Chạy thử không cần tài khoản

Đưa các file trong thư mục này lên GitHub Pages (xem bước 2). Khi `config.js` còn trống, Lexi tự khởi tạo 20 từ mẫu tiếng Anh, lưu bằng localStorage và đọc bằng giọng hệ thống. Chế độ này không có Gemini, không đồng bộ thiết bị. Bạn có thể thêm từ thủ công, luyện tập và xuất JSON trước khi chuyển sang cloud. Không mở trực tiếp `index.html` bằng file://. Nếu có Python, chạy `python -m http.server 8000` tại thư mục và mở http://localhost:8000.

## 2. GitHub Pages

1. Giải nén ZIP. Vào repository bạn đã tạo. Nếu repo trống, chọn **uploading an existing file**; nếu đã có file, chọn **Add file → Upload files**.
2. Tải các file bên trong thư mục lên thư mục gốc repo (index.html phải ở gốc, không lồng thư mục). `README.md` có thể thay README cũ. `schema.sql`, `gemini-edge.ts` là mã cấu hình máy chủ, không chứa bí mật. Không tải ZIP nguyên khối lên thay cho file.
3. Chọn Commit changes vào `main`. Vào Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: main, /(root) → Save. Nếu không thấy Pages, kiểm tra quyền repo và gói GitHub. Với GitHub Free, Pages thông thường yêu cầu repository public.
4. Xem link ở Settings → Pages. Mở trên laptop và Safari iPhone. Trên Safari, Share → Add to Home Screen (Thêm vào MH chính) → Add. Đây là web app cần Internet cho cloud/Gemini, chưa hỗ trợ offline đầy đủ.

Tài liệu: https://docs.github.com/en/pages/quickstart

## 3. Supabase: đồng bộ dữ liệu

1. Tạo project tại https://supabase.com/dashboard. Chọn SQL Editor → New query, dán toàn bộ `schema.sql` rồi Run. Bảng `vocab` bật RLS, chỉ cho người dùng đăng nhập đọc/ghi dữ liệu của chính họ.
2. Authentication → Users → Add user → Create new user. Nhập email, mật khẩu mạnh, bật Auto Confirm User nếu có. Sao chép UUID của user. Có thể tắt Allow new users to sign up trong Auth settings để chỉ dùng cá nhân.
3. Trong Connect hoặc Project Settings → API Keys, lấy Project URL và publishable key (hoặc legacy anon key). Mở `config.js` trong GitHub → Edit → điền hai giá trị (giữ dấu nháy) → Commit. Không dùng secret key/service_role key.
4. Khi mở web, đăng nhập bằng tài khoản vừa tạo. Thêm 20 từ mẫu hoặc nhập JSON từ chế độ thử nghiệm. Lưu ý export JSON trước khi chuyển cloud; không tự động gộp dữ liệu local.
5. Dùng cùng tài khoản trên cả hai thiết bị. Mở mục Hôm nay/Từ điển/Tiến độ hoặc Cài đặt → Làm mới dữ liệu để tải lại. Không nên học cùng một từ đồng thời trên hai thiết bị; v1 sử dụng lần ghi cuối cùng cho cùng một từ. Cần Internet để lưu khi ở cloud.

Tài liệu: https://supabase.com/docs/guides/database/postgres/row-level-security

## 4. Gemini: tạo thẻ và đọc

1. Tạo API key ở https://aistudio.google.com/apikey. Không đưa key vào GitHub, config.js hay gửi qua chat.
2. Supabase Dashboard → Edge Functions → Deploy a new function → Via Editor (tên mục có thể thay đổi). Đặt tên chính xác `gemini`, thay toàn bộ code index.ts bằng file `gemini-edge.ts`, Deploy.
3. Edge Functions → Secrets: thêm `GEMINI_API_KEY` (key từ AI Studio), `ALLOWED_USER_ID` (UUID user ở bước 3). Có thể cấu hình `GEMINI_TEXT_MODEL` và `GEMINI_TTS_MODEL` nếu model mặc định không được cấp quyền. Mặc định `gemini-3.8-flash` và `gemini-3.8-flash-tts`, dùng Interactions API. Nếu gateway báo 401 dù đã đăng nhập, tắt Verify JWT ở function và thử lại: code function luôn xác thực access token bằng Supabase Auth và đối chiếu ALLOWED_USER_ID trước khi gọi Gemini. Không xóa bước kiểm tra trong code.
4. Mở web, Từ điển → nhập từ (ví dụ resilient) → Tạo thẻ và lưu. Bấm nút ♪ để nghe từ hoặc ví dụ. Trên iPhone nếu tự phát bị chặn, nút audio Play sẽ xuất hiện. Giọng Gemini cần quota/billing tùy model và dự án; mỗi lần nhấn đọc gọi API, chưa có cache âm thanh. Xem https://ai.google.dev/gemini-api/docs/pricing và usage để kiểm soát chi phí.

Tài liệu: https://supabase.com/docs/guides/functions/quickstart-dashboard ; https://ai.google.dev/gemini-api/docs/speech-generation ; https://ai.google.dev/gemini-api/docs/structured-output

## 5. Thuật toán ôn

`R(t)=exp(-t/S)`, mục tiêu R=0.9, S=interval/(-ln(0.9)). Đây là mô hình heuristic, không phải FSRS hoặc xác suất đo được. Nhớ lần đầu: 1 ngày; tiếp theo 2, 4, 9, 20, 44... (có hiệu chỉnh nếu ôn trễ, tối đa 365 ngày). Quên: 10 phút, reset chuỗi nhớ. Từ chỉ được đánh dấu củng cố nếu nhớ ≥3 lần liên tiếp và interval ≥5 ngày. Ưu tiên thẻ đến hạn; giảm từ mới khi tỷ lệ nhớ 7 ngày <65%, tạm dừng từ mới khi tồn đọng vượt giới hạn. 10 từ mới/ngày và 50 thẻ ôn/phiên theo mặc định. Mỗi lượt lưu lịch sử vào bản ghi của từ. Biểu đồ tiến độ tính trên kho từ thực tế, không phải bộ CEFR đầy đủ. AI tạo nhãn trình độ tham khảo, có thể sai.

## 6. File nào dùng để chỉnh?

- index.html, style.css: giao diện.
- app.js: logic, đồng bộ, học, tìm từ, nhập/xuất.
- scheduler.mjs: lịch ôn và công thức.
- seed.js: 20 từ mẫu (tự biên soạn, không phải bộ NGSL chính thức).
- config.js: thông tin public Supabase, số từ mỗi ngày.
- schema.sql, gemini-edge.ts: mã backend cần triển khai tại Supabase.
- test.mjs: chạy `node test.mjs` để kiểm tra lịch ôn.

Giới hạn v1: chưa có bộ từ 8.648 từ, ảnh minh họa tự động, chấm phát âm microphone, thông báo push, FSRS, cache audio hoặc đồng bộ xung đột nâng cao. Gemini và cloud cần kiểm thử trực tiếp sau khi bạn có project và key. Không cam kết các dịch vụ luôn miễn phí.
