# PLAN 2 — Gemini API key riêng cho từng tài khoản Lexi

> **Trạng thái: Edge Function đã triển khai; giao diện đang chờ xuất bản.** Supabase đang chạy `gemini` v11 với `Verify JWT` bật. Mã giao diện, tài liệu và kiểm thử đã cập nhật trong working tree nhưng chưa lên GitHub Pages vì quyền GitHub hiện là chỉ đọc (`push=false`). Các assertion trong ba tệp kiểm thử đã chạy qua V8 harness; chưa chạy được `npm test` vì máy này không có Node.js/npm. Chưa cài slot key mới: function còn giữ tạm quyền cho đúng UID cũ qua `ALLOWED_USER_ID` + `GEMINI_API_KEY`; người sở hữu cần thêm slot 1 rồi mới xóa hai secret cũ. Chưa có key/UID người dùng thứ hai để kiểm tra AI thật.

## Mục tiêu và phạm vi

- Lexi phục vụ chủ ứng dụng và thêm 1–2 người. Mỗi người có **tài khoản Supabase và Gemini API key riêng**. Đăng nhập đúng tài khoản thì các lệnh tạo thẻ, lọc từ bài đọc và tạo giọng đọc mới dùng được key gắn với tài khoản đó.
- **Cùng một tài khoản** đăng nhập trên điện thoại và máy tính sẽ thấy cùng kho từ, lịch ôn và âm thanh đã lưu trên Supabase sau khi tải lại dữ liệu. **Các tài khoản khác nhau** không thấy hoặc sửa dữ liệu của nhau.
- Người dùng chỉ cần đăng nhập để dùng AI sau khi thiết lập một lần. Chủ ứng dụng có thể nhập key thủ công trong Supabase Dashboard cho tối đa 3 người; chưa cần màn hình tự lưu key.
- Giữ nguyên hai cách thêm từ hiện có: nhập một từ và nhập tài liệu. Không đổi thuật toán học hoặc định dạng thẻ trong đợt này.

## Hiện trạng đã kiểm tra

| Thành phần | Hiện tại | Ý nghĩa cho kế hoạch |
| --- | --- | --- |
| [Edge Function](backend/gemini-edge.ts) | Xác thực access token qua `auth.getUser(token)`, chọn key theo UID từ tối đa ba slot và có `key-status`. Giữ fallback tạm cho đúng UID cũ. Bản `gemini` v11 đang chạy với `verify_jwt=true`. | Mỗi người dùng key riêng; slot lỗi không làm ngừng các tài khoản khác. |
| [Gọi AI từ web](lexi-v1/src/services/gemini.mjs) | Gửi access token của phiên đang đăng nhập; `config.js` chỉ chứa URL và publishable key của Supabase. | Không đưa Gemini key xuống trình duyệt. |
| [Kho từ](backend/schema.sql) | `public.vocab` có `user_id`; RLS đang giới hạn đọc/ghi đúng `auth.uid()`. | Giữ nguyên bảng và chính sách; không tạo kho chung. |
| [Âm thanh](backend/audio-storage.sql) | Bucket `lexi-audio` là private; đường dẫn bắt đầu bằng UID và policy chỉ cho chủ UID đọc/thêm. | Cùng tài khoản dùng chung âm thanh trên các thiết bị, tài khoản khác bị tách. |
| [Ứng dụng](lexi-v1/app.js) | Mã đã có trạng thái Gemini, đổi mật khẩu và theo dõi đổi tài khoản giữa các tab; chưa xuất bản lên web. | Cùng UID tải cùng dữ liệu khi làm mới; UID khác được tách riêng. |

## Phương án được đề xuất

**Dùng Edge Function Secrets theo từng người, do chủ ứng dụng cấu hình một lần.** Với mỗi tài khoản, tạo hai secret:

| Người | Secret chứa Supabase UID | Secret chứa Gemini key |
| --- | --- | --- |
| Chủ ứng dụng | `LEXI_GEMINI_UID_1` | `LEXI_GEMINI_KEY_1` |
| Người thứ hai | `LEXI_GEMINI_UID_2` | `LEXI_GEMINI_KEY_2` |
| Người thứ ba | `LEXI_GEMINI_UID_3` | `LEXI_GEMINI_KEY_3` |

Luồng xử lý: Chrome gửi **Supabase access token** → Edge Function hỏi Supabase Auth để xác thực → lấy `user.id` đã xác thực → tìm đúng slot UID → đọc key tương ứng trên máy chủ → gọi Gemini. Request từ Chrome không được chọn slot, gửi UID để quyết định quyền, hoặc gửi Gemini key. Mọi action `card`, `extract`, `tts` dùng cùng phép kiểm tra này; **không có key dùng chung để dự phòng**.

**Chuyển tiếp cho bản đang chạy:** Supabase không cho đọc lại giá trị `GEMINI_API_KEY` hiện lưu. Để chủ tài khoản không mất AI trong lúc cài slot 1, function mới tạm cho phép **chỉ đúng UID hiện ghi ở `ALLOWED_USER_ID`** tiếp tục dùng secret cũ `GEMINI_API_KEY`. Không user nào khác được dùng đường này. Sau khi chủ ứng dụng nhập key vào `LEXI_GEMINI_KEY_1` và xác nhận chạy được, xóa cả hai secret cũ và bỏ nhánh tương thích. Đây là ngoại lệ chuyển đổi có thời hạn, không phải thiết kế cuối.

Đây là cách ít thao tác và ít mã nhất cho 1–3 người. Chủ project Supabase là người quản lý secret, nên người dùng cần tin tưởng chủ project khi giao key. Key cá nhân nên được tạo trong **Google Cloud project riêng của từng người** để quota và chi phí không bị gộp theo cùng một project. Google ghi rõ Gemini key gắn với Google Cloud project và không được nhúng key vào ứng dụng web. [Tài liệu Gemini API key](https://aistudio.google.com/docs/api-key) · [Supabase Edge Function Secrets](https://supabase.com/docs/guides/functions/secrets).

**Phương án để cân nhắc sau:** người dùng tự dán key một lần trong Cài đặt; Edge Function mã hóa và lưu vào bảng private. Cách đó bớt việc cho chủ ứng dụng nhưng cần thêm giao diện, quản lý khóa mã hóa, quy trình thu hồi và kiểm thử bảo mật. Với tối đa 3 người, chưa chọn cho bản nâng cấp này. Lưu key trong `config.js`, localStorage hoặc gửi trực tiếp từ Chrome đến Gemini không đáp ứng mục tiêu bảo mật.

## Kế hoạch triển khai sau khi duyệt

### 1. Chốt mốc an toàn và chuẩn bị key

- [ ] Xuất bản sao JSON của tài khoản hiện tại; ghi nhận số thẻ, phiên bản Edge Function, chính sách RLS của `vocab` và `lexi-audio`. Không đưa giá trị secret vào repo, tài liệu hay log.
- [ ] Tạo một tài khoản thử thứ hai và một Gemini key thử riêng; có thể dùng tài khoản người thứ hai thật khi họ sẵn sàng. Xác nhận project Supabase có publishable key mặc định. Trước khi đổi function, tạo `LEXI_GEMINI_UID_1` và `LEXI_GEMINI_KEY_1` từ UID/key đang dùng, rồi tạo `LEXI_GEMINI_UID_2` và `LEXI_GEMINI_KEY_2`. Các secret cũ vẫn giữ tạm để có đường quay lại.
- [ ] Xác nhận mỗi key dùng được với model `card`, `extract`, `tts` đang cấu hình. Nếu key chưa có quyền với model hoặc quota, báo rõ lỗi cho đúng người; không âm thầm dùng key của người khác.

### 2. Ràng buộc key với tài khoản ở Edge Function

**Tệp:** sửa `backend/gemini-edge.ts`; bổ sung `tests/gemini-edge.test.mjs`.

- [x] Kiểm thử với hai user ID và hai key giả: user 1 chỉ gọi Gemini bằng key 1, user 2 chỉ bằng key 2; các action `card`, `extract`, `tts` đều dùng key theo UID.
- [x] Kiểm thử không có token/token sai trả `401`, UID chưa được cấu hình trả `403`, slot thiếu key và UID/key trùng trả `503`. Ca từ chối không gọi Gemini.
- [x] Chọn key từ `user.id` do `auth.getUser(token)` trả về; không dựa vào UID trong body. **Ngoại lệ chuyển tiếp:** chỉ UID cũ chính xác được dùng fallback `GEMINI_API_KEY` đến khi cài slot 1; sau đó cần xóa hai secret cũ và nhánh fallback.
- [x] Thêm `key-status`: yêu cầu token hợp lệ, không trả key; tài khoản chưa có slot nhận `configured: false` mà không gọi Gemini. Xử lý action này trước kiểm tra `lang`.
- [x] Giữ log ở mức action, mã lỗi và UID; không ghi key, token, nội dung tài liệu hoặc toàn bộ phản hồi từ Gemini.
- [x] Giữ `verify_jwt=true`; dùng publishable key mặc định từ `SUPABASE_PUBLISHABLE_KEYS` và gửi publishable key ở `apikey` từ web. Không đưa secret key/service role xuống trình duyệt. [Supabase function auth](https://supabase.com/docs/guides/functions/auth) · [Chuyển sang publishable key](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys).

### 3. Làm trải nghiệm dùng key cá nhân rõ ràng

**Tệp:** sửa `lexi-v1/app.js`, có thể mở rộng `lexi-v1/src/services/gemini.mjs` nếu cần hàm gọi trạng thái; cập nhật hướng dẫn trong `README.md` và `lexi-v1/README.md`.

- [x] Trong **Cài đặt**, hiển thị trạng thái AI cá nhân bằng `key-status`; không có ô nhập Gemini key. Khi chưa kích hoạt, có liên kết Google AI Studio và hướng dẫn liên hệ chủ ứng dụng.
- [x] Bổ sung đổi mật khẩu qua Supabase Auth, không lưu mật khẩu trong Lexi; chặn cập nhật nếu UID trên form không khớp phiên hiện tại.
- [x] Theo dõi thay đổi tài khoản giữa các tab, xóa dữ liệu/cache của phiên cũ và chỉ hiển thị dữ liệu mới sau khi tải xong; bỏ qua kết quả tải đến trễ của UID cũ.
- [x] Cập nhật hướng dẫn setup tài khoản, cặp slot, đổi/thu hồi key và phân biệt publishable key Supabase với Gemini API key cá nhân.

### 4. Kiểm tra đồng bộ, cách ly và đưa lên bản đang dùng

- [ ] Chạy `npm test` từ gốc repo; Node.js/npm không có trong môi trường hiện tại. Các assertion trong `gemini-edge.test.mjs`, `gemini.test.mjs` và `app-auth-state.test.mjs` đã được thực thi qua V8 harness; cần chạy lại bằng `npm test` trên máy có Node.js.
- [ ] Mở chế độ demo local không có Supabase: kho từ mẫu và nhập tay vẫn dùng được; app không gọi `key-status` khi chưa đăng nhập cloud.
- [ ] Dùng hai trình duyệt hoặc hai thiết bị đăng nhập **cùng tài khoản A**: thêm một từ, chấm một lượt học, lưu audio; ở thiết bị kia bấm **Làm mới dữ liệu** hoặc tải lại trang. Từ, tiến độ và audio phải khớp. Không hứa đồng bộ tức thời khi cả hai trang đang mở; tránh học cùng một thẻ đồng thời vì hiện tại lần ghi sau có thể ghi đè lần trước.
- [ ] Đăng nhập **tài khoản B** ở trình duyệt khác: không thấy từ, tiến độ hoặc audio của A; thêm từ của B không xuất hiện ở A. Kiểm tra trực tiếp RLS của bảng và Storage bằng hai phiên đăng nhập thật, không chỉ dựa vào giao diện.
- [ ] Kiểm tra bằng hai key Gemini thật rằng A/B đều tạo thẻ, lọc bài đọc và tạo audio bằng key của chính mình. Các mock đã kiểm tra `x-goog-api-key`; chưa có key/UID người thứ hai để chạy thật.
- [ ] Mock việc xóa `LEXI_GEMINI_KEY_2` đã xác nhận B bị chặn và A vẫn chạy; chưa kiểm tra đọc kho B bằng tài khoản thật. Không gỡ secret trên project đang chạy chỉ để tạo lỗi thử nghiệm.
- [x] Triển khai Edge Function `gemini` v11 lên Supabase; xác nhận `ACTIVE`, `verify_jwt=true` và kiểm tra lại mã đã triển khai.
- [ ] Xuất bản giao diện lên GitHub Pages và kiểm tra bằng tài khoản thật. Quyền GitHub hiện là chỉ đọc, nên giao diện đã sửa trong repo nhưng chưa xuất hiện trên web.
- [ ] Sau khi slot 1 được cài và thử thành công, xóa `GEMINI_API_KEY` và `ALLOWED_USER_ID` cũ khỏi Secrets rồi bỏ nhánh fallback. Không xóa trước vì Supabase không cho đọc lại giá trị secret cũ.

> **Yêu cầu để kết thúc chuyển tiếp:** chủ ứng dụng phải nhập `LEXI_GEMINI_UID_1` và `LEXI_GEMINI_KEY_1` bằng Dashboard sau khi có bản code mới. Không gửi giá trị Gemini key vào GitHub, `plan2.md` hoặc cuộc trò chuyện.

## Hướng dẫn dự kiến cho một người mới

1. **Chủ ứng dụng:** tạo tài khoản Lexi mới tại Supabase **Authentication → Users** bằng email và mật khẩu tạm riêng; ghi lại UID. Chỉ cấp tài khoản Supabase Auth, không mời người dùng làm thành viên quản trị project. Tắt đăng ký tự do nếu chỉ cho phép nhóm nhỏ. [Cấu hình Auth](https://supabase.com/docs/guides/auth/general-configuration).
2. **Người dùng:** đăng nhập Lexi và đổi mật khẩu. Vào [Google AI Studio](https://aistudio.google.com/apikey), tạo Gemini API key trong project Google của mình.
3. **Người dùng và chủ ứng dụng:** chuyển key riêng một lần qua cách trao đổi bí mật mà hai người tin cậy; không đăng key lên GitHub, email/chát nhóm hay ô nhập từ vựng. Chủ ứng dụng dán UID và key vào đúng cặp **Edge Function Secrets** trong Supabase Dashboard. Chủ project có thể xem/quản lý key, nên đây là điểm cần người dùng đồng ý và tin tưởng.
4. **Người dùng:** tải lại Lexi; Cài đặt báo **AI cá nhân: Sẵn sàng**. Từ đó chỉ cần đăng nhập, không phải dán key mỗi lần. Có thể dùng cùng tài khoản trên nhiều thiết bị.
5. **Khi đổi hoặc thu hồi key:** chủ ứng dụng cập nhật/xóa `LEXI_GEMINI_KEY_n` trong Dashboard; function dùng giá trị mới mà không cần sửa code. Nếu nghi lộ key, tạo key mới, kiểm tra hoạt động rồi hủy key cũ ở Google AI Studio. Có thể gỡ cả UID/KEY slot để chặn AI của tài khoản đó ngay cả khi phiên đăng nhập chưa hết hạn. [Quản lý Secrets](https://supabase.com/docs/guides/functions/secrets) · [Xử lý key bị lộ](https://aistudio.google.com/docs/api-key#security).

## Tiêu chí duyệt và giới hạn

- [x] Không có Gemini key thật trong repo, `config.js`, HTML hoặc localStorage; code chỉ gửi key từ Edge Function tới Gemini. Đã quét mẫu tiền tố key phổ biến và không tìm thấy file khớp.
- [x] Không thể dùng UID giả trong body hoặc token của tài khoản B để chạy bằng key của A; test gửi `userId` giả nhưng key được chọn theo token đã xác thực.
- [ ] A và B có dữ liệu riêng; A trên hai thiết bị thấy cùng dữ liệu sau khi làm mới. Không có thay đổi schema hay di chuyển dữ liệu trong bản đề xuất này.
- [ ] Người dùng mới hoàn thành quy trình bằng một lần tạo key và một lần chủ ứng dụng nhập secret; các lần sau chỉ đăng nhập.
- [x] Có hướng dẫn đổi key và chặn quyền gọi AI riêng cho một UID. Supabase Dashboard không có rollback phiên bản; lưu code trong Git trước khi deploy và khi cần khôi phục, triển khai lại source tốt gần nhất. Giữ hai secret cũ đến khi slot 1 hoạt động.

**Giới hạn bảo mật:** Quy tắc “đúng tài khoản mới dùng được key” áp dụng cho đường gọi **qua Lexi**. Lexi không tự chứng minh người đăng nhập Supabase cũng là chủ sở hữu Google key; chủ ứng dụng phải nhập đúng key vào đúng slot. Người đã biết raw Gemini key vẫn có thể dùng nó trực tiếp với Google; tài khoản bị chiếm phiên đăng nhập cũng có thể dùng quyền của chính tài khoản đó cho đến khi bị thu hồi. Vì vậy cần giữ key bí mật, dùng mật khẩu riêng mạnh, bảo vệ tài khoản Supabase của chủ ứng dụng và theo dõi quota/billing của từng Google project. [Bảo mật Gemini key](https://aistudio.google.com/docs/api-key#security) · [Phiên đăng nhập Supabase](https://supabase.com/docs/guides/auth/sessions).
