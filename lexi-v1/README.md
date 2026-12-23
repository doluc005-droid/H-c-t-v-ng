# Lexi v1 — Web app học từ vựng cá nhân

## 1. Chạy thử không cần tài khoản

Ứng dụng nằm trong thư mục `lexi-v1/` của repo. Khi `config.js` còn trống, Lexi khởi tạo 20 từ mẫu tiếng Anh, lưu bằng localStorage và đọc bằng giọng hệ thống. Chế độ này không có Gemini hoặc đồng bộ thiết bị. Không mở trực tiếp `index.html` bằng file://. Để chạy local, chạy `python -m http.server 8000` tại gốc repo rồi mở http://localhost:8000/lexi-v1/.

## 2. GitHub Pages

1. Đẩy cấu trúc repo lên GitHub. Không chuyển riêng nội dung `lexi-v1/` ra gốc.
2. Vào Settings → Pages → Build and deployment → Deploy from a branch, chọn `main` và thư mục `/ (root)`.
3. Mở https://doluc005-droid.github.io/H-c-t-v-ng/lexi-v1/. Trên Safari, Share → Add to Home Screen để cài web app. Cloud và Gemini cần Internet.

Tài liệu: https://docs.github.com/en/pages/quickstart

## 3. Supabase: tài khoản và đồng bộ

1. Tạo project tại https://supabase.com/dashboard. Chạy `backend/schema.sql` bằng SQL Editor. Bảng `vocab` bật RLS, chỉ cho user đăng nhập đọc/ghi dữ liệu của chính mình.
2. Vào **Authentication → Sign In / Providers** và tắt **Allow new users to sign up** nếu chỉ dùng Lexi với 1–3 người. Sau đó vào **Authentication → Users → Add user**, tạo email và mật khẩu tạm riêng cho từng người, rồi sao chép UUID của họ. Chỉ cấp tài khoản Auth; không mời họ làm thành viên project Supabase.
3. Vào **Project Settings → API Keys**, lấy Project URL và **publishable key** (hoặc legacy anon key nếu project chưa có key mới). Điền vào `lexi-v1/config.js`. Không dùng Supabase secret key hoặc service_role key trong web.
4. Người mới đăng nhập Lexi bằng mật khẩu tạm rồi đổi sang mật khẩu riêng trong **Cài đặt → Đổi mật khẩu**. Cùng một tài khoản dùng trên điện thoại và máy tính sẽ thấy cùng kho từ, lịch ôn và audio trong Supabase sau khi tải lại hoặc bấm **Làm mới dữ liệu**. Mỗi tài khoản có kho từ và tiến độ riêng.
5. Dữ liệu đang ở chế độ local không tự nhập vào cloud. Hãy xuất JSON trước; sau khi đăng nhập cloud, nhập bản sao vào đúng tài khoản cần dùng.
6. Đồng bộ của v1 là tải lại dữ liệu theo yêu cầu, không cập nhật tức thì giữa hai trang đang mở. Tránh ôn cùng một thẻ đồng thời trên nhiều thiết bị vì lần lưu sau có thể ghi đè lịch ôn trước.

Tài liệu: https://supabase.com/docs/guides/database/postgres/row-level-security

## 4. Gemini: key riêng theo tài khoản

Gemini key được giữ trong Supabase Edge Function Secrets, không đặt trong `config.js`, HTML, localStorage hay Git. Mỗi tài khoản cần một Gemini key riêng. Người dùng tạo key trong [Google AI Studio](https://aistudio.google.com/apikey); chủ ứng dụng nhập key vào Supabase Dashboard một lần. Sau đó người dùng chỉ cần đăng nhập Lexi. Nên mỗi người dùng Google Cloud project riêng để theo dõi quota/chi phí riêng.

### Cài Gemini key cho một tài khoản

1. Chủ ứng dụng mở **Supabase Dashboard → Edge Functions → Secrets**. Lấy UUID đúng của người dùng từ **Authentication → Users**.
2. Thêm đúng cặp secret còn trống, ví dụ người đầu tiên:
   - `LEXI_GEMINI_UID_1` = UUID của tài khoản Lexi.
   - `LEXI_GEMINI_KEY_1` = Gemini API key của người này.
3. Thêm người thứ hai bằng cặp `_2`; người thứ ba dùng cặp `_3`. Tên UID và KEY phải cùng số. Không gán một key cho hai UID; function sẽ từ chối cấu hình trùng.
4. Người dùng làm mới trang rồi mở **Cài đặt → Gemini**. Màn hình hiện **AI đã được kích hoạt** khi key khớp UID. Tạo thẻ, lọc bài đọc và tạo audio đều chạy qua key đó.
5. Để đổi/thu hồi key, chủ ứng dụng sửa hoặc xóa secret `LEXI_GEMINI_KEY_n` trong Dashboard; cần cập nhật key mới vào Google AI Studio của chính người dùng. Để chặn AI riêng một tài khoản, xóa cặp secret UID/KEY của slot đó. Không xóa key của người khác.

### Chuyển tài khoản hiện tại sang slot 1

Bản hiện tại còn dùng hai secret `ALLOWED_USER_ID` và `GEMINI_API_KEY`. Function mới tạm giữ quyền AI cho đúng UID cũ để không ngắt dịch vụ. Sau khi đã thêm và kiểm tra `LEXI_GEMINI_UID_1` cùng `LEXI_GEMINI_KEY_1`, có thể xóa hai secret cũ trong Dashboard. Key cũ không thể xem lại từ Supabase; nếu không còn giữ nó, hãy tạo key mới trong AI Studio rồi cập nhật slot 1.

### Thêm key và model dự phòng

Trong **Supabase Dashboard → Edge Functions → Secrets**, chủ ứng dụng có thể đặt thêm:

- `LEXI_GEMINI_KEY_1_BACKUP` (hoặc `_2_BACKUP`, `_3_BACKUP`) để thêm tối đa một key dự phòng vào đúng slot UID đó. Key dự phòng chỉ được thử khi Google từ chối key chính vì key không hợp lệ. Nếu key chính và dự phòng cùng giá trị, dự phòng bị bỏ qua. Xóa secret dự phòng để thu hồi nó.
- `GEMINI_TEXT_FALLBACK_MODEL=gemini-3.5-flash-lite` để bật model chữ dự phòng cho thao tác tạo thẻ và lọc bài đọc. Model này chỉ được thử sau lỗi model không tồn tại, timeout hoặc dịch vụ Gemini bận. Xóa secret này để tắt dự phòng.

Hai cài đặt dự phòng là tùy chọn. Kiểm tra key và quyền truy cập model bằng tài khoản Google tương ứng trước khi đặt Secrets. Chúng không giúp vượt quota: Google áp dụng hạn mức theo **project**, không theo API key; hạn mức có thể khác giữa các model. Lỗi 429 sẽ giữ nguyên model/key và chờ thời gian server báo hoặc thời gian reset quota ngày. Xem hạn mức hiện tại tại [Google AI Studio → Rate limits](https://aistudio.google.com/rate-limit?timeRange=last-28-days), và hướng dẫn về [quota Gemini](https://aistudio.google.com/docs/rate-limits).

Không cần nhập hoặc gửi các secret này từ trình duyệt. Frontend không được chọn UID, key hay model dự phòng trong request. `GEMINI_TEXT_MODEL` vẫn là model chữ chính; `GEMINI_TTS_MODEL` không đổi và TTS tiếp tục tạo/lưu audio lần đầu như trước.

Không gửi Gemini key lên GitHub, vào ô nhập trong app hoặc trong chat nhóm. Vì chủ project có quyền quản lý Secrets, chỉ đưa key cho người chủ ứng dụng mà bạn tin tưởng, qua kênh riêng an toàn. Chủ ứng dụng không được ghi key vào tài liệu hoặc log. Key cá nhân vẫn có thể được dùng trực tiếp ở nơi khác nếu người khác biết giá trị key.

### Triển khai function

Triển khai `backend/gemini-edge.ts` dưới tên `gemini` tại **Supabase Dashboard → Edge Functions** và giữ **Verify JWT bật**. Function xác minh access token với Supabase Auth rồi chỉ chọn key có UID khớp user đã xác thực. Không tắt Verify JWT để xử lý lỗi đăng nhập; kiểm tra URL, publishable key và phiên đăng nhập thay vào đó.

Đặt `GEMINI_TEXT_MODEL` hoặc `GEMINI_TTS_MODEL` chỉ khi cần chọn model khác. Theo dõi quota/chi phí tại Google AI Studio của từng người. Gemini key chỉ được giới hạn theo tài khoản khi gọi qua Lexi; ai biết raw key vẫn có thể gọi trực tiếp API Gemini.

### Khôi phục function nếu bản mới gặp lỗi

Supabase Dashboard Editor hiện không có lịch sử phiên bản hoặc nút rollback. Trước lần deploy sau, lưu source đang chạy vào Git hoặc một bản sao riêng. Nếu bản mới lỗi, triển khai lại source tốt gần nhất dưới đúng tên `gemini`, giữ **Verify JWT bật**, rồi kiểm tra đăng nhập và trạng thái AI. Không xóa `ALLOWED_USER_ID` / `GEMINI_API_KEY` cũ cho đến khi slot 1 chạy ổn định.

Tài liệu: https://supabase.com/docs/guides/functions/quickstart-dashboard ; https://supabase.com/docs/guides/functions/secrets ; https://aistudio.google.com/docs/api-key ; https://ai.google.dev/gemini-api/docs/speech-generation ; https://ai.google.dev/gemini-api/docs/structured-output

### Hàng nhập từ nền và tra cứu nhanh

Phần này đã được cấu hình trong project Lexi. Khi dựng project mới, chạy lần lượt `backend/lexicon.sql`, `backend/word-import.sql` và `backend/word-import-cron.sql` trong SQL Editor. Bộ tra cứu lấy từ Wiktionary tiếng Việt qua [Wiktextract](https://kaikki.org/viwiktionary/rawdata.html). Để tạo lại các lô SQL, tải tệp JSONL hoặc JSONL.GZ của nguồn đó rồi chạy:

```sh
node tools/build-en-vi-lexicon.mjs <wiktextract.jsonl.gz> <lexicon.jsonl>
node tools/export-en-vi-lexicon-sql.mjs <lexicon.jsonl> <sql-batches>
```

Chạy lần lượt các tệp `batch-*.sql` được tạo trong SQL Editor. Nội dung lấy từ Wiktionary phải giữ liên kết nguồn theo từng mục và ghi công các cộng tác viên theo điều khoản CC BY-SA 4.0/GFDL; 20 thẻ bổ sung từ dữ liệu mẫu Lexi do dự án tự biên soạn.

Deploy `backend/word-import-worker.ts` dưới tên `word-import-worker`, kèm `backend/gemini-key-access.mjs` và `backend/word-import-core.mjs` dưới dạng dependency. Function này dùng token bí mật chỉ tồn tại trong bảng `private.word_import_worker_secret`, do đó **Verify JWT tắt riêng cho worker**; worker tự xác thực token qua RPC chỉ dành cho `service_role`. Giữ **Verify JWT bật** cho function `gemini`. Cron gọi worker mỗi phút; hàng chờ, khóa lease và thời điểm thử lại nằm trong Postgres. Worker chỉ lấy key gắn với UID của tài khoản sở hữu từ, theo các slot `LEXI_GEMINI_UID_n`/`LEXI_GEMINI_KEY_n` đã cấu hình ở trên.

Trong giao diện, **Chờ đồng bộ** nghĩa là yêu cầu còn được lưu trong IndexedDB trên thiết bị này. Chỉ **Đã lưu** xác nhận Supabase đã nhận; khi thấy trạng thái đó, bạn có thể đóng Chrome và mở cùng tài khoản ở thiết bị khác. Nếu trình duyệt không mở được kho IndexedDB, app giữ nguyên chữ trong ô nhập và hiện lý do để bạn thử lại. Gemini bổ sung thông tin ở máy chủ; lỗi quota hoặc mạng không xóa từ đã lưu.

### Thêm từ và học trên web

Trong **Từ điển**, gõ một từ và nhấn Enter. Ô nhập sẵn sàng ngay cho từ kế tiếp. Danh sách bên dưới cho biết từ nào đang chờ Gemini, đang lưu, đã lưu hoặc cần thử lại. Đợi trạng thái **Đã lưu** trước khi đóng tab. Từ đã lưu đồng bộ trong cùng tài khoản sau khi thiết bị khác làm mới dữ liệu.

Thẻ chữ được lưu trước. Khi bấm loa của từ hoặc câu ví dụ lần đầu, Gemini tạo đoạn âm thanh đó và lưu vào kho riêng của tài khoản. Những lần nghe sau sử dụng bản đã lưu. Nếu Gemini hoặc mạng báo lỗi, dùng nút **Thử tạo lại** hoặc **Thử lưu lại** ngay trên dòng từ đó.

Khi học, mở nghĩa rồi vuốt thẻ sang trái để chọn **Không nhớ**, sang phải để chọn **Nhớ**. Hai nút bên dưới thẻ cũng dùng được. Thanh **Đã tích Nhớ hôm nay** tính mỗi từ đã chọn **Nhớ** một lần trong ngày địa phương, kể cả khi đã ôn từ đó nhiều lượt.

### Tìm từ đã nhập và sửa thẻ

Trong **Từ điển**, ô **Tìm từ đã nhập** nằm ngay dưới tiêu đề và tìm cả từ lẫn nghĩa tiếng Việt. Sau khi lưu danh sách, nút **Tìm “…” trong từ điển** mở thẳng kết quả của một từ vừa lưu. Nếu bản xem trước đổi thành **Đã trùng** nhưng thông báo bên dưới ghi **Đã lưu N từ**, từ đã được lưu và tải lại vào kho; đây không phải lỗi lưu.

Mỗi dòng từ có nút **Sửa**; màn hình **Chi tiết từ** cũng có nút **Chỉnh sửa từ**. Có thể bổ sung câu ví dụ, bản dịch, IPA, từ loại, định nghĩa và cấp độ. Khi lưu, Lexi giữ nguyên ID và lịch sử ôn. Nếu mạng không phản hồi, yêu cầu dữ liệu dừng sau 20 giây và hiện thông báo; kết quả được kiểm tra trong kho trước khi cho thử lại để tránh tạo bản trùng.

## 5. Thuật toán ôn

`R(t)=exp(-t/S)`, mục tiêu R=0.9, S=interval/(-ln(0.9)). Đây là mô hình heuristic, không phải FSRS hoặc xác suất đo được. Nhớ lần đầu: 1 ngày; tiếp theo 2, 4, 9, 20, 44... (có hiệu chỉnh nếu ôn trễ, tối đa 365 ngày). Lịch theo ngày mở từ 0 giờ địa phương của ngày đã hẹn, nên thẻ hẹn 20h có thể ôn từ sáng cùng ngày; thời gian ghi lượt vẫn là giờ bấm thực tế. Quên: 10 phút chính xác, reset chuỗi nhớ. Từ chỉ được đánh dấu củng cố nếu nhớ ≥3 lần liên tiếp và interval ≥5 ngày. Ưu tiên thẻ đến hạn; giảm từ mới khi tỷ lệ nhớ 7 ngày <65%, tạm dừng từ mới khi tồn đọng vượt giới hạn. 10 từ mới/ngày và 50 thẻ ôn/phiên theo mặc định. Mỗi lượt lưu lịch sử vào bản ghi của từ. Biểu đồ tiến độ tính trên kho từ thực tế, không phải bộ CEFR đầy đủ. AI tạo nhãn trình độ tham khảo, có thể sai.

## 6. File nào dùng để chỉnh?

- `index.html`, `style.css`: giao diện.
- `app.js`: điểm khởi động, điều phối màn hình, luồng học và dịch vụ.
- `src/domain/`: lịch ôn và quy tắc thẻ.
- `src/data/seed.mjs`: 20 từ mẫu (tự biên soạn, không phải bộ NGSL chính thức).
- `config.js`: thông tin public Supabase, số từ mỗi ngày. Tạo từ `config.example.js` khi dựng bản clone.
- `backend/`: SQL và Edge Function cần triển khai tại Supabase.
- `tests/`: chạy `npm test` từ gốc repo.

Giới hạn v1: chưa có bộ từ 8.648 từ, ảnh minh họa tự động, chấm phát âm microphone, thông báo push, FSRS hoặc đồng bộ xung đột nâng cao. Gemini và cloud cần project cùng key riêng. Không cam kết các dịch vụ luôn miễn phí.
