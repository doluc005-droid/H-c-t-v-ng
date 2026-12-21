# Kế hoạch 5 · Gõ một từ tiếng Anh, nhấn Enter rồi tiếp tục học

> Bản đề xuất để duyệt. Khi triển khai, AI thực hiện lần lượt các bước đánh dấu bên dưới theo `superpowers:executing-plans`.

**Mục tiêu** — Bạn có thể nhập liên tiếp 10 từ, tìm thấy từng từ trong từ điển và đóng Chrome sau khi thấy **Đã lưu**. Cùng tài khoản mở trên thiết bị khác sẽ thấy cả từ đang được bổ sung. Thẻ tiếng Anh tạo theo cách này sẵn sàng học khi có **nghĩa tiếng Việt, IPA và ít nhất một câu ví dụ tiếng Anh**.

**Thiết kế** — Trình duyệt ghi nhận thao tác nhập trước. Supabase xác nhận và tra một bộ Anh–Việt đã lập chỉ mục. Một tiến trình trên máy chủ dùng key Gemini của chính tài khoản để điền các mục còn thiếu. Việc gõ từ tiếp theo độc lập với cả hai yêu cầu mạng.

**Công nghệ** — Web JavaScript hiện tại, IndexedDB, Supabase Postgres và Edge Functions. Quy mô dự kiến 1–3 người dùng.

## Kết quả triển khai

Phần code và backend đã được triển khai: tra cứu nhanh trong Postgres, hàng nhập bền vững theo tài khoản, worker Gemini chạy nền và giao diện không phải đợi Gemini trước khi nhập từ tiếp theo. Yêu cầu được gọi qua RPC có xác thực Supabase; Edge Function `word-import-worker` dùng token nội bộ riêng và chỉ lấy key của UID chủ sở hữu. Cách này giữ function `gemini` hiện tại yêu cầu JWT.

Đã nạp 110.845 mục tra cứu, trong đó 261 mục có sẵn nghĩa, IPA và câu ví dụ. `pg_cron` gọi worker mỗi phút. Toàn bộ 56 kiểm thử Node hiện có đều qua. Kiểm tra chấp nhận trên hai trình duyệt cùng tài khoản và đo p95 từ 30 lượt nhập vẫn cần thực hiện trực tiếp trên web sau khi Pages phát hành.

**Đặc tả** — Luồng đã thống nhất được mô tả ngay dưới đây. [Kế hoạch 3](plan3.md) mô tả thẻ học và audio. [Kế hoạch 4](plan4.md) mô tả nhập danh sách và cách dùng key, model dự phòng.

## Trải nghiệm cần giao

| Thời điểm | Bạn thấy và làm được gì |
|---|---|
| Nhấn Enter với `disparity` | Từ xuất hiện đầu từ điển với nhãn **Chờ đồng bộ**. Ô nhập giữ con trỏ cho từ tiếp theo. Nếu cùng từ đã có, mở thông tin thẻ cũ ngay dưới ô nhập. |
| Supabase xác nhận | Hiện **Đã lưu**. Nếu tra được nghĩa thì hiện ngay, chẳng hạn *danh từ · sự chênh lệch*. Dòng trạng thái nêu phần đang thiếu, như **Đang bổ sung ví dụ**. |
| Đủ nghĩa, IPA và câu ví dụ | Hiện **Sẵn sàng học**. Thẻ có thể vào buổi học theo lịch hiện tại. Bản dịch ví dụ, từ loại, định nghĩa và cấp độ còn thiếu được bổ sung trên cùng thẻ. |
| Gemini bận hoặc hết hạn mức | Từ vẫn tìm được. Hiện **Đã lưu · sẽ thử lại lúc …** theo giờ của người dùng. Người dùng tiếp tục nhập hoặc học các thẻ đã sẵn sàng. |
| Mất mạng trước khi được xác nhận | Yêu cầu còn trong Chrome trên thiết bị vừa nhập. Khi có mạng và đúng tài khoản đăng nhập, app gửi tiếp. Nhãn **Đã lưu** chỉ xuất hiện sau xác nhận máy chủ. |
| Từ sai hoặc key cần sửa | Hiện từ và lý do, cho **Sửa từ** hoặc **Điền thủ công**. Đã điền tay thì có thể lưu chỉ với từ và nghĩa như hiện nay. |

## Điểm xuất phát và phạm vi

- Trong `lexi-v1/app.js`, form `add-form` đã xóa ô và trả con trỏ sau khi nhận từ. Nút thắt nằm ở `src/features/word-import/queue.mjs` dưới `lexi-v1/`. Danh sách nằm trong bộ nhớ của tab, `generate()` phải trả đủ bảy mục trước khi `insertWordCard()` được gọi.
- `backend/schema.sql` đã có bảng `public.vocab` và khóa duy nhất `(user_id,lang,word)`. Màn hình học đang coi thẻ chưa ôn là từ mới. Lưu yêu cầu đang chờ ở bảng riêng và ghép vào **giao diện từ điển** cho phép chỉ chuyển thẻ đủ nội dung vào **danh sách học**.
- Bản này áp dụng cho nhập từng từ **tiếng Anh khi đăng nhập**. Tiếng Trung dùng hàng chờ hiện tại. Nhập tay, dán cặp từ–nghĩa, lọc tài liệu, tìm kiếm, sửa thẻ và audio khi bấm loa là các luồng cần kiểm tra hồi quy. Tiêu chí ba mục chỉ áp dụng cho thẻ tiếng Anh tạo tự động qua luồng mới.
- Tách dữ liệu tra cứu công khai khỏi từ, câu ví dụ người dùng tự sửa, key và lịch ôn của mỗi tài khoản. Khi tạo nội dung AI, chủ của yêu cầu đã lưu quyết định key nào được dùng.

## Điểm cần kiểm tra trong thiết kế

1. Enter liên tục, F5 hoặc mất mạng ngay sau Enter phải giữ đúng từng từ và đúng trạng thái đồng bộ (bước 2 và 4).
2. Hai máy nhập `Disparity` và ` disparity ` cùng lúc phải cùng nhận một thẻ. Hai tài khoản nhập cùng chữ phải có hai bản riêng (bước 2).
3. Thiếu ví dụ, từ có nhiều nghĩa hoặc API hết hạn mức phải cho kết quả đọc được và thời gian thử lại phù hợp (bước 1 và 3).
4. Đóng tab, tiến trình máy chủ dừng giữa chừng hoặc trả kết quả muộn phải cho phép xử lý tiếp và chỉ ghi kết quả còn hiệu lực (bước 3).
5. Người dùng sửa, ôn hoặc xóa từ trong khi AI chạy phải giữ được thao tác của người dùng. Thẻ thủ công cũ vẫn học được khi chưa có IPA hoặc ví dụ (bước 4 và 5).

## 1. Chuẩn bị dữ liệu tra nhanh

**Tệp** — Tạo `tools/build-en-vi-lexicon.mjs`, `backend/lexicon.sql` và `tests/english-lexicon.test.mjs`. Dùng lại `lexi-v1/src/data/seed.mjs` làm nguồn các thẻ mẫu đã đủ nội dung.

- [ ] Viết fixture cho ba loại kết quả. `reliable` từ bộ mẫu có cả câu và bản dịch. Một mục như `disparity` có nghĩa nhưng chỉ có một cụm minh họa phải để trống câu ví dụ. Từ ngoài bộ tra cứu trả về rỗng. Với từ nhiều nghĩa như `bank`, nghĩa, từ loại, câu và bản dịch phải cùng một nghĩa.
- [ ] Viết công cụ đọc JSONL theo dòng, lọc mục tiếng Anh từ bản Wiktionary tiếng Việt, chuẩn hóa khóa theo `normalizeWord()` của repo. Chọn nghĩa thông dụng có dữ liệu nhất quán, ưu tiên IPA Anh–Anh nếu nguồn có ghi. Bỏ qua ví dụ chỉ là cụm từ và để trống các trường thiếu. Dùng thẻ tự biên soạn khi khóa trùng. Ở giai đoạn phát hành, cố định bản dữ liệu, ghi ngày, nguồn từng mục và điều kiện ghi công/chia sẻ tương ứng. [Dữ liệu gốc Wiktextract](https://kaikki.org/viwiktionary/rawdata.html) · [Mục từ disparity](https://vi.wiktionary.org/wiki/disparity)
- [ ] Nạp bản rút gọn vào `private.lexicon_en_vi(word_key primary key, fields jsonb, source jsonb)`. Tạo bảng đệm rồi mới thay bộ đang dùng sau khi xác nhận số hàng, dung lượng và các mẫu. Một lần tra là một truy vấn theo khóa. Trình duyệt chỉ nhận mục của từ vừa nhập. Hiện liên kết nguồn trong **Chi tiết từ** cho phần lấy từ bộ tra.
- [ ] Chạy `node --test tests/english-lexicon.test.mjs`. Ghi riêng tỷ lệ từ có nghĩa và tỷ lệ đủ cả ba mục trên một danh sách từ thử đại diện. Hai số này quyết định bao nhiêu từ có thể học ngay khi Gemini bận.

## 2. Lưu từ và xác nhận với tài khoản trước khi gọi Gemini

**Tệp** — Tạo `backend/word-import.sql` và `tests/word-import-db.sql`. Sửa `backend/gemini-edge.ts` và `tests/gemini-edge.test.mjs`.

- [ ] Tạo `public.word_imports` với khóa chính `(user_id,id)`, khóa duy nhất `(user_id,word_key)` cho tiếng Anh, từ gốc, dữ liệu tra được, nguồn, `card_id` có thể trống, trạng thái công việc, số lần thử, mã lỗi, `next_attempt_at`, mã/giờ hết quyền xử lý và mốc tạo/cập nhật. Liên kết UID tới `auth.users` và khi có thẻ, liên kết `(user_id,card_id)` tới `vocab(user_id,id)`, cùng xóa liên đới. Lập chỉ mục cho việc đến hạn. Bật RLS và cấp quyền đọc các cột hiển thị cho đúng chủ sở hữu. Các thao tác ghi trạng thái, nhận việc và hoàn thành chỉ cấp cho máy chủ.
- [ ] Thêm action `capture-word` vào function `gemini`, ngay sau xác thực tài khoản và trước chỗ yêu cầu Gemini key. Hợp đồng đầu vào là `{action:'capture-word', clientId, word, lang:'en'}`. Lấy UID từ phiên đã xác thực. Gọi RPC giao dịch `capture_english_word(owner, client_id, word)` bằng client máy chủ. Thu hồi quyền gọi RPC này của `PUBLIC`, `anon` và `authenticated`. Áp dụng cùng nguyên tắc cho RPC nội bộ của worker.
- [ ] Trong giao dịch, kiểm tra từ/cụm từ 1–120 ký tự sau khi bỏ khoảng trắng ở hai đầu. Dùng cùng phép chuẩn hóa NFC và chữ thường ở web, công cụ từ điển và Postgres. Tra thẻ/yêu cầu hiện có, rồi tra bộ Anh–Việt theo khóa. Nếu từ mới, lưu yêu cầu với ID do máy khách tạo. Nếu dữ liệu tra đã đủ học, tạo luôn thẻ trong `vocab` cùng ID. Tạo đủ trường mặc định như `createCard()`, các trường chữ còn thiếu dùng chuỗi rỗng. Nếu thiếu nội dung cần bổ sung, ghi việc chờ trong chính giao dịch. Mọi tra cứu ở bước này dùng dữ liệu đã nạp trong Postgres.
- [ ] Trả về biên nhận sau commit, gồm ID chính thức, từ, nội dung hiện có, `cardId`, trạng thái, giờ thử lại và thời điểm tạo. Khi đã có thẻ thủ công thì trả thẻ đó. Khi hai yêu cầu đụng khóa thì đọc lại dòng thắng và trả về cùng ID. Khi client gửi lại sau khi mất phản hồi, kết quả phải như lần đầu. ID cũ bị dùng cho từ khác phải báo lỗi rõ.
- [ ] Trên Supabase local hoặc môi trường thử, chạy `tests/word-import-db.sql` với hai người dùng thử, hai giao dịch đồng thời và một lần mất phản hồi sau commit. Xác nhận đúng một thẻ cho mỗi tài khoản, đọc chéo trả về rỗng, người dùng thường không thể đổi trạng thái công việc. Kiểm tra từ tra được vẫn lưu và học được khi tài khoản chưa cài Gemini key.

## 3. Bổ sung nội dung cả khi Chrome đã đóng

**Tệp** — Tạo `backend/word-worker.ts`, `backend/gemini-shared.ts`, `backend/word-import-schedule.sql` và `tests/word-worker.test.mjs`. Mở rộng `backend/word-import.sql`. Tách các hàm dùng chung từ `backend/gemini-edge.ts`.

- [ ] Dùng cùng `resolveGeminiKeys`, bộ phân loại lỗi và `requestTextWithFallback` cho function hiện tại và worker. Worker lấy UID từ dòng đã nhận trong DB. Gửi từ, nghĩa đã chọn, câu hiện có và danh sách trường thiếu trong **một yêu cầu tạo thẻ**. Yêu cầu ví dụ đúng nghĩa và bản dịch của chính câu đó. Kiểm tra kiểu dữ liệu, chuỗi rỗng, cấp độ và đối chiếu chất lượng trên mẫu song ngữ khi nghiệm thu. Ghi rõ trường thiếu khi phản hồi chỉ dùng được một phần. Nếu đủ cả bảy mục từ nguồn tra, số lần gọi Gemini là **0**.
- [ ] Sau khi lưu một việc, dùng `pg_net` đánh thức function `word-worker` sau commit. Một lịch Supabase Cron mỗi phút kiểm tra việc đến hạn hoặc có lượt xử lý đã hết hạn và chỉ đánh thức worker khi có việc. Lỗi đánh thức tức thời vẫn để lại công việc trong DB cho lịch sau. Khi hoàn tất một từ, đánh thức lượt tiếp theo đang đến hạn để một loạt 10 từ có thể chạy liên tục. [Lập lịch Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions) · [Cách pg_net gửi yêu cầu sau commit](https://supabase.com/docs/guides/database/extensions/pg_net)
- [ ] Dùng một secret Supabase đặt tên riêng cho worker, lưu ở Vault cho lịch gọi, truyền bằng header `apikey`. Chỉ hàm đánh thức nội bộ được đọc secret này. Riêng endpoint `word-worker` dùng `verify_jwt=false` **kèm** kiểm tra bắt buộc `auth: 'secret:lexi_worker'` trước khi nhận việc. Thử gọi bằng publishable key và bằng phiên người dùng thường, cả hai phải bị từ chối. Function `gemini` phục vụ trình duyệt vẫn xác thực JWT. Gemini key chỉ đọc từ Edge Secrets ở lúc xử lý. [Xác thực giữa các dịch vụ Supabase](https://supabase.com/docs/guides/functions/auth)
- [ ] RPC nhận việc khóa và đổi trạng thái trong giao dịch ngắn. Chỉ một việc `working` cho mỗi UID. Trong những việc đến hạn, ưu tiên từ còn thiếu nội dung để học, sau đó đến thẻ chỉ thiếu mục phụ. Chọn từ vào trước trong mỗi nhóm. Dùng `FOR UPDATE SKIP LOCKED` và ràng buộc duy nhất cho lượt đang chạy. Cấp mã lượt và thời hạn 90 giây cho ngân sách gọi chữ tối đa 35 giây hiện tại. Thả khóa DB trước khi gọi Google. Khi ghi kết quả, kiểm tra lại UID, ID, trạng thái và mã lượt. Worker bị dừng hoặc lỗi 546 trước khi kịp ghi sẽ được Cron thu hồi sau khi hết hạn. Kết quả muộn của lượt cũ bị bỏ qua.
- [ ] Dùng các trạng thái `queued → working → done / retry_wait / needs_action`. Với 429, lưu thời điểm được thử lại theo `Retry-After` hoặc mốc reset hạn mức ngày của bộ phân loại hiện có. 429 chưa rõ nguyên nhân và giới hạn Edge dùng tối thiểu 60 giây. Với 503/timeout, chỉ thử model dự phòng đã cấu hình trong ngân sách hiện tại, sau đó hẹn các lượt sau ở mốc 15 giây, 1 phút, 5 phút và 15 phút, luôn tôn trọng thời gian dài hơn từ nhà cung cấp. Ghi mốc chờ dùng chung của UID vào `private.word_import_cooldowns(user_id, retry_at)`. Sau 5 lượt lỗi liên tiếp hoặc tiến trình liên tục bị dừng, chuyển sang `needs_action`. Chỉ tính lượt khi thực sự nhận việc. Với key sai/thiếu sau khi áp dụng cấu hình dự phòng, hoặc từ không hợp lệ, hiện ngay lý do cần xử lý. [Hạn mức Gemini theo dự án](https://ai.google.dev/gemini-api/docs/rate-limits)
- [ ] Khi đủ ba mục, ghi thẻ và liên kết `card_id` trong cùng giao dịch. Nếu một luồng nhập khác đã tạo cùng từ, liên kết tới thẻ thật và kết thúc yêu cầu, ưu tiên nội dung đã lưu của người dùng. Với thẻ do chính yêu cầu tạo ra, chỉ điền các trường chữ còn thiếu trên bản ghi mới nhất. Tách điều kiện **đủ học** (`card_id` đã có) và **xong việc** (đã bổ sung xong hoặc người dùng tự hoàn tất).
- [ ] Chạy `node --test tests/word-worker.test.mjs tests/gemini-edge.test.mjs` cùng các ca nhận/thu hồi việc trong SQL. Mô phỏng đồng hồ, Google và key theo UID. Kiểm tra hai worker cùng thức, một worker dừng, 429 có thời điểm reset, 503 rồi phục hồi, từ sai, kết quả đến sau xóa và tài khoản B vẫn chạy khi A phải chờ. Điều chỉnh bộ nạp module của test Edge hiện đang giả định một tệp nguồn.

## 4. Lưu thao tác Enter trên máy và hiển thị ngay trong từ điển

**Tệp** — Tạo `lexi-v1/src/features/word-import/outbox.mjs`, `lexi-v1/src/features/word-import/english-import.mjs`, `tests/english-import.test.mjs` và `tests/english-import.browser.html`. Nối vào `lexi-v1/app.js`, `src/services/vocab-store.mjs`, `src/features/dictionary/search.mjs` dưới `lexi-v1/` và `lexi-v1/style.css`.

- [ ] Với tiếng Anh đã đăng nhập, lưu `{clientId, word, wordKey, createdAt}` vào IndexedDB theo khóa `[project, userId, wordKey]`. Hoàn tất giao dịch cục bộ rồi xóa nội dung vừa nhận, giữ focus và bảo toàn chữ mới người dùng đã gõ. Nếu bộ nhớ không ghi được, giữ chữ trong ô và báo lỗi tại ô nhập. Chỉ thông báo **Đã lưu** khi nhận biên nhận máy chủ.
- [ ] Gửi các mục chưa xác nhận ngay khi online, độc lập với Gemini. Timeout hoặc mất phản hồi thì gửi lại cùng `clientId` với khoảng chờ tăng dần. Đối chiếu ID chính thức rồi mới bỏ mục cục bộ. Khôi phục đúng hàng chờ khi mở app, đăng nhập hoặc có mạng lại. Khi đổi tài khoản, hủy theo dõi cũ và bỏ phản hồi đến muộn bằng cơ chế `accountGeneration` hiện có.
- [ ] Ghép bản trên máy, biên nhận Supabase và `vocab` thành một dòng theo tài khoản, ngôn ngữ và từ chuẩn hóa. Đưa từ vừa nhập lên đầu, tìm được theo từ hoặc nghĩa đã có và cập nhật đúng số kết quả. Với từ trùng, hiện thẻ đã có bên cạnh ô nhập. Cập nhật dòng và số đếm mà vẫn giữ focus, con trỏ, từ khóa tìm kiếm và nội dung biểu mẫu đang sửa.
- [ ] Khi mở từ điển hoặc trở lại tab, tải thẻ và các yêu cầu còn hoạt động theo tài khoản, có phân trang. Theo dõi theo lô các ID còn chờ mỗi 3 giây khi màn hình hiển thị, giảm tần suất tới mốc hẹn khi chờ quota. Khi có `card_id`, lấy thẻ theo ID và nhập vào bộ nhớ đúng một lần. Đối chiếu cả các yêu cầu vừa xong khi tải lại để xử lý trường hợp thẻ được tạo giữa hai lần đọc. Dừng theo dõi lúc đăng xuất, ẩn tab hoặc hết việc.
- [ ] Chạy `node --test tests/english-import.test.mjs tests/app-auth-state.test.mjs tests/dictionary-search.test.mjs` và mở fixture trình duyệt bằng HTTP như các fixture hiện tại. Nhập 10 từ khi Gemini giả lập chậm 30 giây, ngắt mạng trước/sau xác nhận, F5, đổi tài khoản rồi đăng nhập lại. Kiểm tra cả trạng thái hiển thị, dữ liệu đọc lại và vị trí con trỏ.

## 5. Học, sửa và xóa trong lúc còn việc nền

**Tệp** — Sửa `lexi-v1/app.js`, `lexi-v1/src/features/dictionary/card-editor.mjs`, `lexi-v1/src/services/vocab-store.mjs`, `backend/word-import.sql` và các test tương ứng.

- [ ] Cấp dữ liệu từ `vocab` cho lịch ôn, thanh “Đã tích Nhớ hôm nay” và xuất bản sao như hiện tại. Đưa yêu cầu đang chờ vào giao diện từ điển. Thẻ thủ công cũ có từ và nghĩa vẫn được học theo lịch cũ. Nhập từ chỉ xử lý chữ. Lần bấm loa đầu tiên tạo và lưu audio còn thiếu, các lần sau dùng lại. Màn hình học vẫn có thể nạp trước bản ghi đã tồn tại.
- [ ] Editor lưu phần nội dung thực sự đổi, thao tác chấm thẻ lưu phần lịch ôn. Dùng RPC cập nhật các trường cho phép trên phiên bản DB mới nhất và trả thẻ đã xác nhận, thay cho ghi lại cả bản JSON cũ ở hai đường này. Nếu người dùng sửa nội dung của một thẻ đang bổ sung, hoàn tất theo bản họ sửa và thu hồi lượt AI trong cùng giao dịch. Đổi tên phải kiểm tra xung đột và gắn biên nhận với từ mới. Khi ôn, giữ nội dung AI vừa thêm. Khi AI cập nhật, giữ `history`, `last_review`, `due_at` và ID.
- [ ] Thêm action `manage-word-import` sau xác thực, nhận ID và một trong `correct-word`, `resume`, `complete-manually`, `remove`, kiểm tra chủ sở hữu ở mỗi thao tác. **Sửa từ** cho yêu cầu viết sai chỉ cần chữ đúng, thu hồi lượt cũ rồi tra lại, hoặc mở thẻ đích nếu từ đó đã có. **Tiếp tục** sau khi sửa key cho việc bị chặn quay về hàng chờ và giữ mốc quota còn hiệu lực. **Điền thủ công** dùng lại editor, chỉ đòi từ và nghĩa, chuyển yêu cầu thành thẻ và kết thúc việc nền trong cùng giao dịch. Xóa yêu cầu hoặc thẻ phải vô hiệu hóa lượt đang chạy. Lần nhập mới sau khi người dùng chủ động xóa nhận ID mới.
- [ ] Mở rộng fixture editor và SQL để dựng thứ tự **AI đang chạy → người dùng sửa/xóa/ôn → AI trả muộn** và thứ tự ngược lại. Chạy `node --test tests/study-plan.test.mjs tests/vocab-store.test.mjs tests/backup.test.mjs tests/audio-cache.test.mjs`, fixture editor và toàn bộ `npm test`. Kiểm tra thêm dán danh sách, tiếng Trung, lọc tài liệu và phát lại audio đã lưu.

## 6. Nghiệm thu và phát hành

- [ ] Trên môi trường thử, đo riêng từ **Enter đến nhận trên máy**, **Enter đến xác nhận Supabase** và **Enter đến đủ điều kiện học**. So với bản 1.7.0 trên cùng máy, cùng mạng. Đếm riêng lượt khớp đủ, khớp một phần, chưa có dữ liệu và số lần gọi Gemini. Mục tiêu ban đầu cho bách phân vị 95 trên ít nhất 30 lượt là **≤200 ms để nhập tiếp**, **≤2 giây để xác nhận/lấy thẻ có sẵn** với kết nối tốt và dịch vụ đã khởi động. Với từ cần AI, báo thời gian đo được và thời gian chờ hạn mức riêng. Đây là mục tiêu kiểm tra cho bản mới.
- [ ] Tình huống nghiệm thu chính dùng hai trình duyệt. A nhập 10 từ khác nhau trong khi Gemini tạm lỗi, chờ **Đã lưu** rồi đóng hẳn. B đăng nhập cùng tài khoản, tìm đủ 10 từ và thấy đúng nghĩa hiện có. Khôi phục Gemini mà không mở lại A. Các thẻ lần lượt đủ nội dung, học và nghe được. Đăng nhập một tài khoản khác để xác nhận kho riêng.
- [ ] Khi kế hoạch được duyệt, triển khai theo thứ tự **bảng và RPC → dữ liệu tra cứu → hai Edge Function kèm module dùng chung → lịch xử lý → giao diện**. Cập nhật hướng dẫn cấu hình ở `lexi-v1/README.md` và phiên bản tài nguyên trong `lexi-v1/index.html`/`app.js`. Thử trọn luồng với một tài khoản trước khi mở cho cả nhóm. Theo dõi mã lỗi, độ dài hàng chờ và thời gian từng bước qua số liệu tổng hợp.
- [ ] Chuẩn bị công tắc cho **lượt nhập mới**. Nếu cần lùi phiên bản, dừng nhận từ theo luồng mới, giữ biên nhận và chức năng xem từ đã ghi. Có thể tạm dừng lịch rồi tiếp tục từ việc đang chờ sau khi sửa. Giữ bảng, thẻ, lịch ôn và dữ liệu của người dùng trong quá trình quay lui.
