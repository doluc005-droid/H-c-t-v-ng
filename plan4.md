# Kế hoạch 4 — Dán danh sách từ–nghĩa và giảm số lần phải thử lại với Gemini

**Chờ duyệt** · Đối chiếu ngày 19/12/2026 với Lexi 1.5.0, commit `840d37c`. Hai phần có thể phát hành độc lập. Kế hoạch kế thừa quyền theo tài khoản trong [plan2.md](plan2.md) và luồng hàng chờ, nhập bài đọc, âm thanh trong [plan3.md](plan3.md).

> AI thực hiện sau khi duyệt có thể dùng `superpowers:executing-plans`. Làm lần lượt các mục có ô kiểm, dùng Node 24+ cho các bài kiểm thử. Mã web là JavaScript ES modules, hàm `gemini` là TypeScript chạy trên Supabase Edge Functions.

## Người dùng sẽ làm gì

1. Trong **Từ điển**, bấm **Dán danh sách từ – nghĩa**, chọn English hoặc 中文 cho cả danh sách rồi dán. Lexi hiện ngay những dòng sẽ lưu, dòng trùng và dòng cần sửa. Chỉ cần bấm **Lưu N từ** một lần. Luồng này chạy trong trình duyệt và dùng được khi tài khoản chưa có Gemini key.
2. Khi chỉ có từ hoặc có bài đọc cần AI xử lý, dùng cách nhập Gemini hiện có. Lexi tự chuyển sang model chữ dự phòng khi model chính bận, hoặc dùng key dự phòng của cùng tài khoản khi Google báo key chính mất hiệu lực. Khi cần chờ, app hiển thị lúc tiếp tục và vẫn nhận thêm từ vào hàng chờ.
3. Với nhóm 1–3 người, chủ app cài thủ công tối đa **hai key cho mỗi tài khoản** trong Supabase. Một key là đủ để dùng cả hai model nếu Google project của người đó có quyền. Chủ app chỉ bật model dự phòng sau khi kiểm tra quyền dùng, hạn mức và chi phí của model trên project tương ứng. Google tính hạn mức theo project, và một số hạn mức phụ thuộc model. Hai key cùng project chia sẻ hạn mức. [Hạn mức Gemini](https://aistudio.google.com/docs/rate-limits)

## Những điểm trong repo quyết định cách sửa

| Hiện trạng | Quyết định triển khai |
| --- | --- |
| `lexi-v1/src/features/manual-import/parse.mjs` trả về các trường của **một** thẻ, kể cả khi dán một hàng có nhiều cột. | Tạo bộ đọc riêng trả về **nhiều** cặp. Người dùng chọn chế độ dán danh sách rõ ràng. |
| `vocab` đã có RLS theo chủ sở hữu và khóa duy nhất `(user_id, lang, word)`. `createVocabStore().insertNew(cards)` bỏ qua từ trùng và trả về **số** hàng vừa thêm. | Dùng lại store, quyền và bảng hiện tại. `saveBulk` dành cho bài đọc tiếng Anh, yêu cầu `surface`. Cặp nhập tay đi thẳng vào store qua hàm lưu riêng. |
| `backend/gemini-edge.ts` xác thực bằng `getUser(token)`, chọn một key theo UID, gửi một model chữ. Nó đọc JSON trước khi xử lý HTTP lỗi và đổi phần lớn lỗi Google thành 502. | Xử lý mã HTTP ngay cả khi Google trả HTML, đọc mã lỗi có cấu trúc và thời gian chờ khi có. Dùng lại prompt và schema hiện có cho từng model chữ. |
| Web đợi 45 giây cho một từ, 90 giây cho một đoạn. Lần kiểm tra log trước ghi nhận một lượt Google trả 503 và một lượt Supabase trả 546 sau gần 150 giây với lý do `WallClockTime`. | Đặt thời hạn ngay ở máy chủ, gồm cả lúc đọc nội dung phản hồi. Mã 546 thuộc runtime Supabase. Loại tài nguyên chạm giới hạn phải xem ở log của đúng lượt. [Mã lỗi Edge Functions](https://supabase.com/docs/guides/functions/status-codes) |
| `queue.mjs` đã xử lý từng từ tuần tự, giữ lại thẻ đã tạo nếu lỗi lưu. `bulk/view.mjs` giữ `index`, kết quả và lựa chọn khi tạm dừng. | Gắn bộ xử lý chờ vào lượt **tạo chữ**. Lỗi lưu chỉ thử lại thao tác ghi. TTS tiếp tục tạo và lưu từng đoạn khi bấm loa lần đầu. |

## 1. Nhập nhiều cặp từ–nghĩa

### Bộ đọc và quy tắc tách

Ví dụ người dùng có thể dán nguyên khối sau.

~~~text
ubiquitous, có mặt ở khắp nơi
well-being - sức khỏe, sự an lành
look forward to – mong đợi
~~~

`ubiquitous - có mặt ở khắp nơi` và `ubiquitous, có mặt ở khắp nơi` đều tạo cùng một cặp.

- [ ] Tạo `lexi-v1/src/features/manual-import/pairs.mjs`. Viết hàm thuần `parsePairs(text, { lang, fieldSeparator = 'auto', recordSeparator = 'newline', knownWords = [] })`. `lang` nhận `en` hoặc `zh`. `knownWords` là các từ của **ngôn ngữ đang chọn** trong kho đã tải. Trả `{ rows, error }`, với `error: null` nếu đọc được khối. Mỗi hàng có `line`, `part` (đếm từ 1 trên cùng dòng), `word`, `meaning`, `status` và `reason`. Các trạng thái là `ready`, `duplicateInput`, `duplicateKnown`, `invalid`. Lỗi toàn khối trả `rows: []` và lý do có thể hiển thị.
- [ ] Mặc định mỗi dòng là một thẻ. Chuẩn hóa CRLF/CR về LF, bỏ dòng trắng, giữ số dòng gốc. Cho chọn thêm **Xuống dòng hoặc dấu chấm phẩy** (`recordSeparator: 'newlineOrSemicolon'`) nếu muốn dán nhiều thẻ trên một dòng. Ở chế độ mặc định, dấu chấm phẩy trong nghĩa được giữ lại.
- [ ] `auto` xử lý **từng dòng**. Nếu có tab giữa hai cột, tách tại tab đầu tiên. Nếu không, lấy vị trí đầu tiên trong hai loại dấu là dấu phẩy hoặc dấu gạch `-`, `–`, `—` có khoảng trắng hai bên. Chỉ cắt một lần, giữ phần còn lại của nghĩa. Cho chọn cố định `tab`, `comma` hoặc `dash` khi dấu phẩy thuộc chính cụm từ. Dấu gạch trong `well-being` và khoảng trắng trong `look forward to` thuộc về từ. Kiểm tra ô trống trước khi bỏ khoảng trắng ở biên để tab đầu dòng vẫn báo thiếu từ.
- [ ] Cắt khoảng trắng hai đầu giá trị. Từ dài 1–120 ký tự, nghĩa dài 1–500 theo cách đếm `String.length` của form cũ. Chặn toàn khối vượt 48.000 ký tự hoặc 200 bản ghi khác rỗng, chỉ rõ giới hạn. Dòng thiếu nghĩa, thiếu từ, thiếu dấu phân cách hoặc quá dài chỉ làm lỗi dòng đó. Giữ chữ gốc để hiển thị. Dùng `normalizeWord` từ `src/domain/cards.mjs` để so trùng. So với kho trước, rồi giữ lần hợp lệ đầu tiên trong đoạn dán. Dòng sai không chiếm từ trong tập đã thấy.
- [ ] Thêm `tests/manual-pairs.test.mjs`. Khối ví dụ phải có 3 hàng hợp lệ. Thêm ca tab tiếng Trung, CRLF, ô trống, từ trùng Unicode NFC và chữ hoa/thường, dấu chấm phẩy ở cả hai chế độ, chạm/vượt giới hạn. Chạy `node --test tests/manual-pairs.test.mjs`. Ca sau khóa cách xử lý hai định dạng mà người dùng yêu cầu.

~~~js
const text = 'ubiquitous, có mặt ở khắp nơi\nUBIQUITOUS - có mặt ở khắp nơi\nwell-being - sức khỏe, sự an lành';
const {rows} = parsePairs(text, {lang: 'en'});
assert.deepEqual(rows.map(row => row.status), ['ready', 'duplicateInput', 'ready']);
assert.equal(rows[0].meaning, 'có mặt ở khắp nơi');
assert.equal(rows[2].word, 'well-being');
assert.equal(rows[2].meaning, 'sức khỏe, sự an lành');
~~~

### Màn hình xem trước và thao tác lưu

- [ ] Tạo `lexi-v1/src/features/manual-import/pairs-view.mjs` với `mountPairs(root, { getKnownWords, savePairs, close }) → { dispose }`. Thêm nút vào `dict()` trong `lexi-v1/app.js`. Dùng màn hình riêng tương tự `mountBulk` với nút quay lại. Khi dán, sửa chữ hoặc đổi ngôn ngữ/dấu phân cách, cập nhật preview ngay. Giữ con trỏ và vùng văn bản lúc cập nhật. Một hàng hợp lệ được chọn sẵn, có thể bỏ chọn. Hiện lý do và vị trí của dòng lỗi/trùng. **Lưu N từ** chỉ bật khi có hàng hợp lệ được chọn. Dùng `textContent` hoặc `esc` cho nội dung người dùng.
- [ ] View chuẩn bị danh sách các thẻ được chọn bằng `createCard({ word, meaning, lang, ipa: '', pos: '', definition: '', example: '', translation: '', level: '' })`. Giữ UUID của từng thẻ cho tới khi biết kết quả ghi. Callback `savePairs(batch) → Promise<{added, duplicates, refreshNeeded}>` do `app.js` cung cấp, bắt scope của tài khoản lúc mở màn hình. Các chuỗi rỗng giúp thẻ dùng được với sao lưu/khôi phục, thẻ học có nghĩa ngay và chưa có lịch sử ôn.
- [ ] Với ≤200 hàng, gửi **một** `getVocabStore(scope.owner).insertNew(batch)`. Chặn nhấn lưu hai lần trong lúc chờ. Gọi `verifyCurrentAccount(scope)` trước khi ghi, `isCurrentAccount(scope)` sau mỗi `await` trước khi dùng kết quả, tăng `vocabRevision` rồi `load()` sau khi ghi. Tách số đã thêm, trùng đầu vào/trong kho và trùng phát sinh lúc ghi. Khi máy khác thêm một từ cùng lúc, thẻ cũ và lịch ôn của nó được giữ theo khóa duy nhất. Đồng bộ thẻ sau khi làm mới bằng cùng tài khoản như hiện tại.
- [ ] Khi mất phản hồi ghi, giữ nội dung, lựa chọn và UUID của lô. Nút **Thử lưu lại** đối chiếu `(lang, normalizeWord(word), id)` với kho vừa tải, nhận diện UUID của lô đã ghi, chỉ gửi lại phần còn thiếu. Nếu đã nhận phản hồi ghi thành công nhưng tải lại lỗi, hiển thị “Đã lưu, hãy làm mới kho từ”. Khi có dòng sai, giữ phần chưa lưu trên màn hình để sửa. `dispose()` khi rời màn hình hoặc đổi tài khoản, bỏ qua phản hồi đến muộn.
- [ ] Tạo `tests/manual-pairs.browser.html` và bổ sung ca phù hợp vào `tests/vocab-store.test.mjs`. Dán 2 dòng tốt, 1 dòng sai và 1 dòng trùng, bỏ chọn một dòng tốt rồi lưu. Kỳ vọng đúng **1 thẻ**, **0 lần gọi Gemini/TTS**, còn sửa được dòng sai. Kiểm tra phản hồi ghi bị mất, hai thiết bị cùng thêm một từ, đổi tài khoản lúc đang lưu và khôi phục từ bản sao. Kiểm tra lại đường **Nhập từ thủ công** với một thẻ có nhãn và hàng 8 cột của bản 1.5.

## 2. Key và model dự phòng trên Supabase

### Cấu hình cho chủ ứng dụng

| Secret | Cách dùng |
| --- | --- |
| `LEXI_GEMINI_UID_n`, `LEXI_GEMINI_KEY_n` | Ba vị trí tài khoản hiện có, `n` từ 1 đến 3. Giữ key chính đã cài. |
| `LEXI_GEMINI_KEY_n_BACKUP` | Một key dự phòng tùy chọn cho chính UID ở vị trí `n`. Ví dụ tài khoản 1 dùng `LEXI_GEMINI_KEY_1_BACKUP`. |
| `GEMINI_TEXT_MODEL` | Model chữ ưu tiên đã cấu hình. Giá trị mặc định trong mã 1.5 là `gemini-3.8-flash`. |
| `GEMINI_TEXT_FALLBACK_MODEL` | Một model chữ dự phòng tùy chọn cho `card` và `extract`. Có thể thử `gemini-3.5-flash-lite` bằng project của mình. Hai ID giống nhau chỉ tạo một lựa chọn. |
| `GEMINI_TTS_MODEL` | Model tạo âm thanh hiện có cho `tts`. |

Chủ app tìm đúng UID ở **Authentication → Users**, đối chiếu vị trí tài khoản hiện có, rồi nhập key phụ vào **Edge Functions → Secrets**. Hai key của một UID lấy từ cùng Google project của người đó. Tên model áp dụng chung cho các slot, còn mỗi lượt gọi dùng credential của đúng UID. Có thể bật dự phòng model với đúng một key. Trước khi đặt `GEMINI_TEXT_FALLBACK_MODEL` trên production, dùng project của các tài khoản tham gia để thử đúng endpoint `/v1beta/interactions` và schema của **cả** `card` lẫn `extract`. Flash và Flash-Lite đều có tài liệu về structured outputs. [Supabase Secrets](https://supabase.com/docs/guides/functions/secrets) · [Gemini Flash](https://aistudio.google.com/docs/models/gemini-3.8-flash) · [Gemini Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite)

- [ ] Trong `backend/gemini-edge.ts`, đổi `resolveGeminiKey(userId)` thành `resolveGeminiKeys(userId)`. Trả `{kind:'configured', keys}`, `{kind:'missing'}` hoặc `{kind:'misconfigured'}`. `keys` là `[primary]` hoặc `[primary, backup]`. Chỉ chọn key theo UID do `db.auth.getUser(token)` xác minh. `verify_jwt` bật. UID, key, model hoặc chỉ số dự phòng trong body phía web không tham gia chọn credential. Cả key chính lẫn phụ chỉ lưu trong Secrets. [Xác thực Edge Functions](https://supabase.com/docs/guides/functions/auth)
- [ ] Giữ tương thích với `ALLOWED_USER_ID` + `GEMINI_API_KEY` cho đúng chủ cũ và các kiểm thử slot hiện có. Chỉ kích hoạt backup khi slot có UID khớp và có key chính hợp lệ **về cấu hình**, kể cả key chính legacy của đúng UID. Backup bằng chính primary cùng UID thì khử trùng. Nếu key đang chọn trùng với primary/backup/legacy gắn cho UID khác, chặn cấu hình của tài khoản liên quan trước mọi lệnh gọi Google. Slot lỗi không làm ngừng tài khoản độc lập. `key-status` tiếp tục trả đúng `{configured: boolean}` theo hợp đồng cũ, với 0 lượt gọi Google.
- [ ] Giữ helper máy chủ trong cùng `backend/gemini-edge.ts` để deploy qua Dashboard như hiện nay. Tách việc tạo payload khỏi chọn `model` lúc gửi. Mỗi lượt dự phòng phải dùng lại đúng `input`, schema, ngôn ngữ và mức CEFR/HSK. `tts` dùng đường audio riêng, một lần tạo khi nhấn loa. Khi thu hồi quyền một UID, gỡ UID và các key tương ứng, kể cả cặp legacy nếu UID đó còn được cấp quyền qua legacy.

### Chính sách cho một từ hoặc một đoạn bài đọc

- [ ] Viết `classifyGoogleError(status, headers, payload)` và `requestTextWithFallback({userId, action, payload, keys, models, signal, deadlineAt})`. Gọi Google **tuần tự**, tối đa **2 lượt cho một request Edge**. Bắt đầu với key và model ưu tiên. Nếu dự phòng thành công, ưu tiên cặp đó trong 60 giây cho cùng UID và action ở worker hiện tại. Mỗi request vẫn xác thực và đọc lại Secrets. Chỉ ghi nhớ vị trí key và tên model, bỏ lựa chọn đã bị gỡ. Khi worker khởi động mới hoặc hết 60 giây, quay về primary. Chọn lượt thứ hai theo đúng nguyên nhân trong bảng dưới và thời gian còn lại.
- [ ] Trả thêm thông tin có cấu trúc khi lỗi, đồng thời giữ trường `error` tiếng Việt dạng chuỗi cho frontend cũ. Hình dạng là `{error, code, retryable, retryAfterMs?}`. Phân biệt lỗi xác thực của Lexi, lỗi Google và lỗi runtime. Đọc `error.code` của Interactions và `error.status/details` nếu có. Khi body không phải JSON vẫn giữ HTTP status để phân loại. Dùng cả `Retry-After` (số giây hoặc HTTP date) và `RetryInfo.retryDelay` nếu được cung cấp, lấy thời điểm muộn hơn hợp lệ. Nếu trả header `Retry-After` cho web, thêm `Access-Control-Expose-Headers: Retry-After`. Chỉ xuất lỗi, mã và số thời gian đã chọn lọc. [Mã lỗi Gemini](https://aistudio.google.com/docs/api-errors)
- [ ] Đếm deadline từ lúc Edge nhận request. Ngân sách tổng đề xuất **35 giây cho card**, **75 giây cho extract**, so với 45/90 giây ở web. Áp dụng deadline cho cả xác thực, fetch Google và đọc body. Kết hợp `req.signal` với `AbortController`, dọn timer/listener khi xong. Khi có lựa chọn dự phòng, dành lần đầu tối đa 23/50 giây tương ứng, lượt sau chỉ dùng thời gian còn lại. Nếu còn dưới 3 giây thì trả kết quả lỗi ngay. Không giữ Edge mở để đợi cooldown dài.

| Tín hiệu | Máy chủ và web xử lý |
| --- | --- |
| Google xác nhận key mất hiệu lực (`401 authentication` hoặc lý do cấu trúc `API_KEY_INVALID`) | Thử **key phụ cùng UID, cùng model** một lần. Nếu cả hai hỏng, trả `AI_KEY_INVALID`, dừng hàng chờ và hướng dẫn chủ app cập nhật key. Token đăng nhập Lexi hết hạn dùng `AUTH_SESSION` và yêu cầu đăng nhập lại. |
| Google `503 service_unavailable`, lỗi dịch vụ 502/504 hoặc hết thời gian chờ Google | Nếu còn ngân sách và Google chưa yêu cầu đợi, thử **model phụ cùng key** một lần. Nếu Google đưa thời gian chờ, trả nó về web. Sau thất bại trả `PROVIDER_BUSY` (503) hoặc `UPSTREAM_TIMEOUT` (504). `404 model_not_found` có thể thử model phụ một lần, hết lựa chọn trả `MODEL_CONFIG` cần chủ app sửa. |
| `429 rate_limit_exceeded` / `too_many_requests` | Trả `RATE_SHORT` và thời gian chờ. Web tạm dừng cả hai luồng nhập AI cho UID ở tab này. Nếu 429 thiếu chi tiết, dùng `RATE_UNKNOWN` và chờ ít nhất 60 giây trước tối đa một lần thử tự động. Lượt sau dùng lại cùng cấu hình, tôn trọng hạn mức project. |
| `429 quota_exceeded` hoặc chi tiết xác nhận hết quota ngày | Trả `QUOTA_DAILY`. Nếu có thời điểm reset đáng tin, lên lịch sau thời điểm đó. Với quota **RPD** đã xác định, có thể dùng nửa đêm kế tiếp theo `America/Los_Angeles`, tính cả đổi giờ mùa hè. Nếu quota bằng 0 hoặc nguyên nhân cần chỉnh project, trả `QUOTA_CONFIG` và hướng người dùng xem hạn mức. [Hạn mức trong AI Studio](https://aistudio.google.com/rate-limit) |
| Dữ liệu gửi sai, nội dung bị chặn hoặc thẻ sinh ra không hợp lệ | Dòng sai được báo tại chỗ. Giữ 400/422 và đi tiếp mục khác khi lỗi chỉ thuộc mục này. Lỗi cấu trúc request chung của ứng dụng dừng luồng với `MODEL_CONFIG`. |
| Quyền Google bị từ chối, tài khoản/project bị chặn, vấn đề thanh toán hoặc slot sai | Trả `AI_ACCESS`, `AI_BILLING` hoặc `AI_CONFIG`, `retryable:false`. Hướng dẫn kiểm tra đúng cấu hình. Lỗi 503 do cấu hình Supabase hoặc `BOOT_ERROR` cũng dừng và có thông báo riêng. [Quy tắc dùng Google APIs](https://developers.google.com/terms) |
| Gateway Supabase trả 546 | Worker có thể đã kết thúc trước khi chạy được nhánh bắt lỗi. Web tự ánh xạ `status===546` thành `EDGE_LIMIT` kể cả khi body là HTML. Chờ 15 giây rồi thử lại trong giới hạn chung. Nếu lặp lại, giữ mục và dừng để kiểm tra lý do shutdown trong log. |
| Người dùng bấm Dừng, đóng màn hình tài liệu hoặc đổi UID | Hủy request/timer của luồng tương ứng. Bỏ qua kết quả về muộn. |

Thứ tự xử lý trong Edge dưới đây áp dụng sau bước xác thực và kiểm tra dữ liệu vào. `sendOnce` ghi đè `model` bằng model do máy chủ đã chọn, đọc body trong deadline và kiểm tra schema trước khi báo thành công.

~~~text
first  = cặp đang ưu tiên của UID và action
result = sendOnce(first, thời hạn lượt đầu)
nếu result thành công                       → trả payload
nếu hủy chủ động hoặc hết deadline tổng      → kết thúc
cause  = UPSTREAM_TIMEOUT nếu hết giờ lượt đầu, hoặc classifyGoogleError(...) khi có HTTP
nếu cause yêu cầu chờ                        → trả lỗi với retryAfterMs
nếu lỗi riêng của key                        → second = key còn lại, model cũ
nếu model bận, sai ID model hoặc timeout     → second = key cũ, model còn lại
các lỗi khác hoặc không còn cặp hợp lệ       → trả lỗi đã phân loại
nếu còn dưới 3 giây                          → trả lỗi với ngân sách đã hết
nếu đủ thời gian                             → sendOnce(second, deadlineAt) đúng một lần
sau lượt hai                                 → trả payload hợp lệ hoặc lỗi cuối
~~~

Web chỉ tự thử các mã `RATE_SHORT`, `RATE_UNKNOWN`, `PROVIDER_BUSY`, `UPSTREAM_TIMEOUT`, `EDGE_LIMIT` và `QUOTA_DAILY` có thời điểm tiếp tục. Các mã khác có `retryable:false`. Nếu nhận lỗi về quyền hoặc dữ liệu ở lượt hai, trả đúng nguyên nhân cuối. Không tiếp tục duyệt các tổ hợp key × model.

- [ ] Mở rộng `tests/gemini-edge.test.mjs`. Cho mock fetch trả được `status`, `headers`, JSON/HTML, phản hồi chậm và signal. VM hiện chỉ có một số global, bổ sung timer và `AbortController` hoặc inject đồng hồ. Kiểm tra thứ tự `(K1,M1) → (K2,M1)` khi key hỏng, `(K1,M1) → (K1,M2)` khi 503, chỉ `(K1,M1)` khi 429, 0 lần với JWT sai. Kiểm tra UID A/B cùng lúc, key phụ trùng UID khác, key cũ, TTS trả audio, cả hai model lỗi, deadline lúc đọc body và `key-status`. Đếm số lần gọi thực, không đưa secret thật vào fixture. Chạy `node --test tests/gemini-edge.test.mjs`.

## 3. Web tự đợi và tiếp tục đúng chỗ

- [ ] `lexi-v1/src/services/gemini.mjs` giữ `callGemini(context, body, options)` là **một** lần gọi Edge. Gắn `status`, `code`, `retryable`, `retryAfterMs` lên lỗi. Ưu tiên `code` từ Edge mới. Với backend cũ/gateway, ánh xạ 429 thiếu chi tiết thành `RATE_UNKNOWN`, 546 thành `EDGE_LIMIT`, 401/403 thành lỗi phiên/quyền và `BOOT_ERROR` thành lỗi khởi động. Lỗi 503 chưa rõ nguồn chỉ hiện “Dịch vụ tạm gián đoạn”. Với lỗi HTTP chưa phân loại, giữ mã và dừng tự gửi. Phân loại hủy chủ động là `AbortError` và hết thời gian là `TimeoutError`. Giữ kiểm tra session khớp UID trước mỗi lần gửi.
- [ ] Tạo `lexi-v1/src/features/word-import/text-runner.mjs` dùng chung cho `card` và `extract`. `createTextRunner({send, now, wait, random})` trả về `{run, resume, dispose}`. `run(body, {signal, timeoutMs, onWait})` trả payload như `callGemini`. Mỗi UID trong một tab có một runner. Chỉ một request chữ đang chạy, một timer chờ chung. Thời gian đợi đến lượt/cooldown ở ngoài timeout HTTP. `resume()` chỉ mở lại sau thời điểm được phép. `dispose()` hủy cả lượt chờ và lượt đang chạy.
- [ ] Với mỗi từ hoặc mỗi đoạn, runner được gửi tối đa **2 request Edge** trong một chu kỳ tự động, tức tối đa **4 lượt Google** nếu cả hai request đều đủ điều kiện dùng dự phòng. HTTP 429 không sinh lượt dự phòng ở Edge. Lỗi tạm thời có thời gian đợi bằng `max(gợi ý máy chủ, backoff) + jitter`, jitter 0–1 giây. Backoff bắt đầu 5 giây, tăng gấp đôi theo lỗi liên tiếp và dừng tăng ở 60 giây. Mức tối thiểu riêng của `RATE_UNKNOWN` / `EDGE_LIMIT` và thời điểm reset của `QUOTA_DAILY` vẫn có hiệu lực. Xóa chuỗi lỗi sau thành công. Lỗi vĩnh viễn, lỗi đăng nhập và hủy không tiêu thêm lượt. Khi hết lượt tự động, giữ hàng chờ và hiện **Tiếp tục hàng chờ** một lần cho cả nhóm. [Hướng dẫn thử lại của Gemini](https://aistudio.google.com/docs/troubleshooting#retry-strategy)
- [ ] Nối runner trong `lexi-v1/app.js` với scope khi tạo `getWordImport()` và `mountBulk()`. Từ `queue.mjs`, truyền `onWait({code, retryAt})` qua `generate` tới runner để `snapshot()` và `wordImportView()` hiện “Đang chờ, tự tiếp tục lúc …”. Thay điều kiện dừng hiện chỉ xét `[401,403,429]` bằng phân loại lỗi. Khi runner hết lượt cho lỗi hệ thống, dừng **trước** mục kế tiếp. Dòng sai nội dung vẫn có thể sửa riêng. Vẫn cho gõ từ mới lúc chờ. Khi UID đổi, dispose runner cũ cùng hàng chờ. Khi ghi Supabase lỗi sau khi đã có thẻ, dùng lại `row.card` và UUID cũ qua `insertWordCard`.
- [ ] Trong `lexi-v1/src/features/bulk/view.mjs`, mỗi `index` là một việc. Chỉ tăng `index` và gộp `cards` sau một kết quả hợp lệ. Giữ các đoạn đã xong và lựa chọn khi chờ. Nút **Dừng phân tích** hủy yêu cầu hoặc lượt chờ của đoạn qua signal và `runToken`, cho phép lưu kết quả đang có. Các việc khác vẫn phải đợi tới `retryAt` chung. Tiếp tục xử lý đúng đoạn dang dở. Màn hình nhập tay vẫn truy cập được khi AI tạm dừng. Thẻ đã ghi đồng bộ giữa các thiết bị theo UID. Hàng chờ tự tiếp tục trong tab đang mở. Đóng/tải lại tab sẽ mất các mục chưa lưu như ở bản 1.5.
- [ ] Kiểm tra bằng đồng hồ giả trong `tests/text-runner.test.mjs` và cập nhật `tests/gemini.test.mjs`, `tests/word-import-queue.test.mjs`, `tests/bulk-view.browser.html`. Ví dụ, Edge trả 429 với `retryAfterMs=12000` rồi thành công. Trước 12 giây có đúng một request. Sau thời điểm chờ có đúng hai request và một thẻ. Bao phủ 503→thành công, 546 lặp lại thì dừng, quota ngày, nút bấm nhiều lần trước giờ, logout khi chờ, lỗi lưu thử lại không gọi AI và Dừng tài liệu không tự chạy lại. Chạy `node --test tests/text-runner.test.mjs tests/gemini.test.mjs tests/word-import-queue.test.mjs`.

## 4. Nghiệm thu và phát hành khi triển khai

- [ ] Chạy `node --test` tại gốc repo. Mở fixture HTML qua máy chủ ở gốc, ví dụ `python -m http.server 8000` rồi mở `/tests/manual-pairs.browser.html` và `/tests/bulk-view.browser.html`. Với `run-demo.cmd`, mở app demo để thử dán/lưu bằng Chrome ở chiều rộng máy tính và điện thoại. Xem Network khi lưu cặp từ–nghĩa có **0** request đến `/functions/v1/gemini`.
- [ ] Thử bản Edge với cấu hình một key cũ trước. Sau đó dùng một UID thử đã được cấp quyền để xác nhận từng model cho thẻ chữ và một đoạn bài đọc. Dùng mock để tạo lỗi quota, mất key và 546. Log vận hành chỉ ghi action, số thứ tự lượt, mã model, loại lỗi, HTTP và thời lượng. Đo thời gian từ Enter tới lưu và số lần người dùng phải nhấn lại trước/sau trên cùng một bộ từ.
- [ ] Cập nhật `lexi-v1/README.md` với cách nhập danh sách, cách đặt/xóa secret dự phòng đúng UID và link kiểm tra quota. Khi phát hành, deploy Edge tương thích frontend 1.5 trước, rồi cập nhật JS/CSS trên GitHub Pages. Tăng phiên bản ở `index.html` và các import module thay đổi, kể cả đường re-export `src/features/bulk/index.mjs`. Mở URL công khai xác nhận hai cách nhập và một lượt nghe lại audio đã lưu. Nếu model phụ có vấn đề, bỏ `GEMINI_TEXT_FALLBACK_MODEL`. Nếu cần quay lui toàn bản, dùng lại source Edge và frontend tốt trước đó cùng cấu hình key chính.
