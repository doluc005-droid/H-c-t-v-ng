# Kế hoạch cải thiện nhập từ, theo dõi số từ đã nhớ và vuốt thẻ trong Lexi

**Trạng thái** — Đã triển khai và phát hành bản 1.4.0 trên GitHub Pages. Bộ kiểm thử Node đạt 16/16; kiểm thử luồng nhập tài liệu và vuốt thẻ trên Chrome đều đạt. Chrome đã tải được giao diện đăng nhập của trang công khai. Các ô kiểm bên dưới là tiêu chí nghiệm thu chức năng. Còn cần người dùng thử luồng đăng nhập, Gemini và lưu dữ liệu bằng tài khoản Supabase thật.

| Thao tác | Kết quả cần đạt |
| --- | --- |
| Gõ từ và nhấn Enter | Ô nhập nhận ngay từ kế tiếp. Gemini lần lượt tạo thẻ đầy đủ cho các từ đã gửi. |
| Bấm loa | Lần đầu tạo và lưu đúng đoạn được bấm. Những lần sau phát bản đã lưu, kể cả trên máy khác đăng nhập cùng tài khoản. |
| Xem trang Hôm nay | Thấy số từ khác nhau đã chọn “Nhớ” trong ngày. |
| Học một thẻ | Mở nghĩa, vuốt trái để chọn “Không nhớ”, vuốt phải để chọn “Nhớ”. Cả hai nút vẫn chấm theo cùng cách. |

Tích hợp trên mã hiện tại trong `lexi-v1/`, theo cách tài khoản và key riêng đã thiết kế trong `plan2.md`. Lưu thẻ và lịch sử trong `vocab`, lưu audio trong kho riêng `lexi-audio`. Hàng chờ nhập thuộc phiên của một tài khoản trong tab đang mở và tiếp tục chạy khi đổi màn hình trong app. Thẻ đã lưu lên Supabase mới xuất hiện trên thiết bị khác. Khi tải lại hoặc đóng tab, những mục chưa lưu cần nhập lại.

## 1. Nhập một từ liên tiếp bằng Enter

Hiện `app.js` gọi `ai({action: 'card', ...})` trong `locked()`, rồi `add()` lưu thẻ và chờ `prepare(card)`. Với từ chưa có audio, một lượt nhập có thể gọi Gemini ba lần và tải lên hai đoạn. Tách thao tác nhận từ, tạo chữ và nghe audio để thời gian chờ Gemini chỉ ảnh hưởng lúc thẻ hoàn tất.

### 1.1. Truyền tín hiệu hủy và giữ nguyên phản hồi của API

- [ ] Sửa `lexi-v1/src/services/gemini.mjs` để nhận tham số tùy chọn thứ ba `callGemini(context, body, { signal, timeoutMs } = {})`. Giữ `db.auth.getSession()` và kiểm tra UID khớp với `context.user.id` trước khi gửi. Trong `app.js` đổi hàm bọc thành `ai(body, { owner = user, signal, timeoutMs } = {})`, truyền `owner` làm `context.user`. Các nơi gọi `ai(body)` dùng được như hiện tại.
- [ ] Khi truyền thời hạn hoặc tín hiệu hủy, dùng `AbortController` cho lượt gọi và truyền tín hiệu của nó vào `fetcher`. Bắt đầu tính giờ trước khi lấy session. Khi hết giờ, kết thúc chờ ở phía app bằng lỗi tên `TimeoutError` và abort fetch. Khi người gọi hủy, kết thúc bằng `AbortError`. Cho promise chờ kết thúc cả khi `getSession()` chưa trả lời, đồng thời kiểm tra tín hiệu sau khi lấy session để lượt đã hủy không gửi request muộn. Dọn timer và listener trong `finally`. Thời hạn do nơi gọi đặt riêng cho từng thao tác.
- [ ] Với lỗi HTTP, trả về `Error` có `status` và thông báo tiếng Việt từ trường `error` của Edge Function nếu có. Nếu phản hồi lỗi không phải JSON, vẫn giữ status và dùng thông báo chung. Nếu HTTP thành công nhưng JSON hỏng, báo “AI trả dữ liệu không hợp lệ”. Dùng cùng đường gọi `gemini` và các action hiện có.
- [ ] Mở rộng `tests/gemini.test.mjs` cho tín hiệu tới fetch, hủy trước khi session trả lời, hết giờ, HTTP 429 và phản hồi HTML khi máy chủ lỗi. Giữ ca kiểm tra session khác UID có 0 request.

### 1.2. Viết hàng chờ tại `lexi-v1/src/features/word-import/queue.mjs`

Module này xử lý dữ liệu và thứ tự công việc. `app.js` phụ trách giao diện, tài khoản và nối với Supabase. Dùng các giao diện sau.

```text
createWordImportQueue({ hasWord, generate, insert, onChange })
  hasWord({ word, lang }) -> boolean
  generate({ word, lang }, { signal }) -> Promise<CardFields>
  insert(card) -> Promise<'saved' | 'duplicate'>
  onChange() -> void

  enqueue({ word, lang }) -> { accepted, id?, reason? }
  retry(id) -> boolean
  snapshot() -> { rows, paused }
  dispose() -> void
```

- [ ] Mỗi mục giữ `id`, `word`, `lang`, `status`, `slow`, `error` và `card` đã tạo nếu có. Trạng thái gồm `queued`, `generating`, `saving`, `saved`, `duplicate`, `error`. `snapshot()` đưa các trường hiển thị ra ngoài để dựng danh sách. Giữ bản thẻ đã tạo bên trong hàng chờ cho lượt thử lưu.
- [ ] `enqueue()` chạy đồng bộ. Dùng từ đã `trim()`, tối đa 120 ký tự theo kiểm tra hiện có của Edge Function, với ngôn ngữ `en` hoặc `zh`. So trùng theo cặp `lang` và `normalizeWord(word)` với kho và các mục đang chờ, đang làm hoặc đang lỗi. Trả `reason` là `invalid`, `known` hoặc `pending` nếu từ không được nhận. Nếu hợp lệ, sinh UUID, đặt `queued`, thông báo thay đổi và khởi động xử lý. Hai lần Enter với cùng từ chỉ tạo một mục.
- [ ] Hàm xử lý đặt cờ đang chạy trước `await` đầu tiên. Lấy mục `queued` theo thứ tự nhập khi `paused === false`. Khi một mục xong hoặc gặp lỗi riêng, chuyển sang mục kế tiếp. `retry(id)` chỉ nhận mục `error`, đưa mục đó về `queued`, xóa lỗi và bỏ tạm dừng, giữ `card` nếu đã tạo. `dispose()` hủy yêu cầu Gemini đang chờ, xóa hàng chờ và đánh dấu đã đóng. Sau mỗi `await` kiểm tra cờ này trước khi tiếp tục hoặc báo kết quả.

```text
Nếu mục chưa có card
  Kiểm tra trùng lại khi tới lượt vì kho có thể vừa thay đổi.
  Chuyển sang generating và gọi generate(input, { signal }).
  Sau 10 giây vẫn ở generating thì bật slow cho mục đó.
  Kiểm tra các trường Gemini trả về rồi gọi createCard với UUID của mục.
  Giữ card này cho các lần lưu tiếp theo.

Chuyển sang saving và gọi insert(card).
Dựa vào kết quả để chuyển sang saved hoặc duplicate.
Khi lỗi, giữ thông báo trên chính mục đó và dọn timer chờ.
```

- [ ] `CardFields` gồm `ipa`, `pos`, `meaning`, `definition`, `example`, `translation`, `level`. Kiểm tra đủ chuỗi có nội dung. `level` là A1–C2 cho tiếng Anh hoặc HSK1–HSK6 cho tiếng Trung. Dùng từ và ngôn ngữ từ form khi tạo thẻ. Gọi `createCard({...fields, word, lang}, () => id)` để có lịch sử rỗng và dùng cùng ID khi thử lưu lại.
- [ ] Đặt `timeoutMs: 45_000` trong hàm `generate` mà `app.js` truyền vào. Hiện “Gemini đang phản hồi chậm…” khi `slow` bật. Chọn thông báo và cách tiếp tục như sau.

| Kết quả | Xử lý mục hiện tại | Xử lý các mục tiếp theo |
| --- | --- | --- |
| Hết 45 giây, lỗi mạng, từ không hợp lệ hoặc nội dung Gemini thiếu trường | Giữ từ và cho bấm “Thử tạo lại”. | Tiếp tục các từ đang chờ. |
| HTTP 401, 403 hoặc 429 | Hiện lý do hết phiên, chưa kích hoạt AI hoặc hết hạn mức. | Tạm dừng xử lý. Người dùng vẫn có thể nhập từ. Một lần “Thử tạo lại” sẽ tiếp tục sau khi họ xử lý nguyên nhân. |
| Lỗi khi lưu thẻ | Giữ thẻ và cho bấm “Thử lưu lại”. Lượt thử dùng đúng dữ liệu và UUID đó. | Tiếp tục các từ đang chờ. |
| Tài khoản thay đổi | Hủy chờ và bỏ kết quả trả về muộn của phiên cũ. | Dùng hàng chờ riêng cho phiên mới. |

### 1.3. Nối form, trạng thái và thao tác lưu

- [ ] Trong `app.js`, đi nhánh `#add-form` trước khi gọi `locked()` trong listener `submit`. Lấy `word` và `lang` từ `FormData`. Gọi `enqueue()` và xóa riêng nội dung ô `word`, rồi trả focus về ô đó nếu đã nhận từ. Nếu từ trùng hoặc không hợp lệ, giữ nội dung để người dùng sửa. Khởi tạo một hàng chờ khi dùng form lần đầu sau khi dữ liệu tài khoản đã tải. Ở bản demo, hiển thị yêu cầu kết nối để dùng Gemini và giữ đường “Nhập từ thủ công”.
- [ ] Trong `dict()`, đặt `#word-import-status` ngay dưới form và dùng `snapshot()` để dựng trạng thái từng từ. Nối nút `data-action="retry-word-import"` và ID của mục với `retry(id)`, xử lý action này trước khối `locked()`. Khi trạng thái đổi, cập nhật riêng `#word-import-status` và `#word-list` nếu đang hiện chúng. Giữ nguyên form, focus, bộ lọc và màn hình hiện tại. Dùng `textContent` hoặc `esc()` cho từ và thông báo. Cập nhật dòng mô tả thành “Giọng đọc được tạo và lưu lần đầu bạn bấm loa”.
- [ ] Trong `app.js`, `captureAccountScope()` trả `{ owner: user, generation: accountGeneration }` và `isCurrentAccount(scope)` so cả UID lẫn generation. Chụp scope khi tạo hàng chờ và dùng đúng scope đó trong các callback. Trong `changeAccount()`, gọi `dispose()` và bỏ tham chiếu hàng chờ cũ khi UID đổi. Nhánh đăng xuất dùng `changeAccount(null)` sau khi đăng xuất thành công. Trước khi ghi, kiểm tra scope và UID của `db.auth.getSession()` ở chế độ cloud. Kiểm tra scope sau mỗi lần chờ session và sau khi ghi trước khi cập nhật `cards` hoặc giao diện. Nếu đăng xuất rồi đăng nhập lại cùng UID, generation cũ vẫn hết hiệu lực.

```js
// Kết nối hàng chờ với app. scope được chụp khi tạo hàng chờ.
const wordImport = createWordImportQueue({
  hasWord: ({ word, lang }) => cards.some(card =>
    card.lang === lang && normalizeWord(card.word) === normalizeWord(word)),
  generate: ({ word, lang }, { signal }) =>
    ai({ action: 'card', word, lang }, { owner: scope.owner, signal, timeoutMs: 45_000 }),
  insert: card => insertWordCard(card, scope),
  onChange: updateWordImportView
})
```

- [ ] Tách thao tác lưu thẻ mới thành `insertWordCard(card, scope)` trong `app.js`. Cho `getVocabStore(owner = user)` giữ đối tượng chủ sở hữu đã nhận khi tạo store để `getUser()` trả đúng owner đó. Sau kiểm tra phiên, gọi `getVocabStore(scope.owner).insertNew([card])`. Khi kết quả là `1` và scope còn hợp lệ, thêm thẻ vào `cards` theo ID rồi trả `saved`. Ràng buộc `(user_id, lang, word)` và `ignoreDuplicates: true` của store bảo vệ thẻ đã có khi hai máy cùng nhập một từ.
- [ ] Nếu `insertNew` trả `0`, dùng `findByWord(lang, word)` bổ sung trong `lexi-v1/src/services/vocab-store.mjs`. Trên cloud, truy vấn theo `user_id`, `lang`, `normalizeWord(word)` và lấy một hàng `id,data` theo cách `list()` ánh xạ về thẻ. Ở demo, tìm trong `list()`. Nếu ID tìm thấy khớp ID của mục, lần lưu trước đã thành công và kết quả là `saved`. ID khác cho kết quả `duplicate`. Bổ sung thẻ trả về vào kho đang hiển thị khi còn thiếu ID đó. Nếu không lấy được thẻ để xác nhận, giữ mục ở lỗi lưu để thử lại. Giữ `insertNew()` trả số lượng như các nơi sử dụng hiện tại.
- [ ] Khi thêm từ chạy trong lúc `load()` đang đọc, dùng biến `vocabRevision` để tránh kết quả đọc cũ ghi đè thẻ vừa lưu. Tăng revision khi xác nhận ghi từ `insertWordCard()`, `saveBulk()`, `save()`, khi xóa thẻ và khi bổ sung thẻ còn thiếu từ `findByWord()`. `load()` ghi lại revision trước `list()`, giữ kiểm tra phiên hiện có và chỉ gán `cards = loaded` khi revision còn khớp. Nếu đã thay đổi, đọc lại với cùng scope còn hợp lệ. Mỗi lần thêm thành công chỉ cập nhật thẻ vừa ghi, nên đường nhập bình thường gồm một lượt Gemini tạo chữ và một lượt ghi Supabase.
- [ ] Đưa form `#manual-form` qua cùng `insertWordCard()` với `createCard(data)` sau khi kiểm tra các trường hiện có của form. Giữ form và giá trị khi lỗi. Đưa người dùng về từ điển khi ghi thành công và họ vẫn đang ở form đó. Bỏ bước `getAudioCache().prepare(card)` của luồng `add()` cũ. Dùng `save()` hiện có cho lịch ôn và lịch sử học.

### 1.4. Kiểm tra luồng nhập

- [ ] Thêm `tests/word-import-queue.test.mjs` với promise Gemini do bài kiểm tra điều khiển. Gửi 10 từ trước khi trả kết quả đầu tiên. Kiểm tra đã nhận cả 10, chỉ có một lượt tạo đang chạy, thứ tự ghi đúng và mục trùng theo ngôn ngữ không sinh lượt Gemini. Ghi lỗi thì `retry` dùng cùng ID, số lượt Gemini vẫn là một. Kiểm tra riêng lỗi từng mục, 429, hủy khi đổi tài khoản và phản hồi muộn.
- [ ] Mở rộng `tests/vocab-store.test.mjs` cho tìm thẻ theo ngôn ngữ, từ và UID. Kiểm tra đường ghi trùng giữ lịch sử cũ. Trong `tests/app-auth-state.test.mjs`, giữ các ca kiểm tra chuyển tài khoản và tải muộn. File này hiện trích hàm `app.js` theo dòng, nên cập nhật cách lấy hàm nếu các hàm được sửa thành nhiều dòng.
- [ ] Trên trình duyệt, giữ Gemini đang chờ rồi nhập các từ còn lại, đổi trang và quay lại. Kiểm tra các mục tiếp tục xử lý trong phiên đó và vị trí nhập không bị thay thế khi kết quả về. Trong Network, mỗi từ mới qua AI có một lượt `card` và 0 lượt `tts` hoặc Storage. Nhập tay có 0 lượt Gemini và Storage.

### 1.5. Tạo âm thanh khi bấm loa và dùng lại bản đã lưu

- [ ] Nối tiếp `listen(c, example)` trong `lexi-v1/app.js` và `createAudioCache()` trong `lexi-v1/audio-cache.mjs`. Chọn `c.word` hoặc `c.example` theo đúng nút vừa bấm. Gọi `get(lang, text, {create: false})` để đọc bộ nhớ thiết bị hoặc kho riêng. Nếu kết quả là `null`, hiện “Đang tạo và lưu giọng đọc…” và gọi `get(lang, text)` để tạo và upload đoạn đó. Giữ đường dẫn `audioPath(uid, lang, text)` hiện có để tiếp tục nghe được các file cũ.
- [ ] Giữ `prefetchStudy()` ở chế độ chỉ đọc. Gắn callback `generate` của bộ nhớ audio với owner đã tạo bộ nhớ đó và kiểm tra phiên trước khi gọi `ai()`. Kiểm tra scope và thẻ còn hiển thị trước khi phát kết quả. Nếu kho trả lỗi quyền hoặc lỗi tải lên, hiển thị lỗi ở lượt nghe để thử lại bằng nút loa. Chế độ demo tiếp tục dùng giọng hệ thống.
- [ ] Dùng cơ chế gộp lời gọi trên cùng trình duyệt và `upload(..., {upsert: false})` đang có. Trong `tests/audio-cache.test.mjs`, kiểm tra cache cũ, cùng một đoạn bấm lặp, và trình duyệt không có cache cục bộ đọc file sau khi thiết bị đầu tiên tải lên. Khi thử qua giao diện, bấm loa của từ hai lần rồi mở Chrome khác cùng tài khoản và nghe lại. Kỳ vọng một file và một lượt TTS cho từ. Câu ví dụ có nội dung khác chỉ tạo file sau khi bấm nút của câu đó.

### 1.6. Nhập từ bài đọc và tiếp tục từ đoạn đang dở

- [ ] Sửa `lexi-v1/src/features/bulk/view.mjs`. Giữ `phase` cho màn nhập và màn xem trước. Dùng `task` gồm `null`, `reading`, `extracting`, `saving` để bật đúng nút. Giữ `index` là đoạn kế tiếp cần xử lý. Trước mỗi request hiện “Đang phân tích đoạn X/Y…”. Khi chưa có kết quả và còn đang chạy, vùng kết quả hiện trạng thái chờ. Chỉ hiện “Chưa có từ mới phù hợp” khi đã phân tích xong toàn bộ và chưa tìm được từ nào.
- [ ] Mỗi lần `run()` tạo một mã lượt và `AbortController`. Gọi `ai({action: 'extract', lang: 'en', text, minLevel: level, known: relevant}, {signal, timeoutMs: 90_000})` cho từng đoạn. Giữ `splitText()`, `containsSurface()`, `filterCandidates()` và các giới hạn hiện tại. Khi nhận JSON hợp lệ, lọc, thêm các mục mới, cập nhật số từ và tăng `index`. Lưu cả `word` và `surface` đã chấp nhận cho toàn lượt để tránh lặp từ ở đoạn sau, kể cả khi đã lưu phần trước.
- [ ] Nút “Dừng phân tích” hủy request đang chờ và vô hiệu hóa mã lượt. Khi hủy, hết giờ hoặc lỗi, giữ nguyên `index`, ứng viên và các ô đã chọn. Các phản hồi và khối `finally` của mã lượt cũ chỉ được cập nhật khi mã đó còn hiệu lực. Hiện “Tiếp tục phân tích … đoạn còn lại” và cho lưu phần đã chọn. Sau khi lưu một phần, bỏ đúng các mục đã lưu hoặc xác nhận trùng, giữ trạng thái bỏ chọn của các mục còn lại. Lỗi lưu giữ nguyên danh sách để thử lại.
- [ ] Cho `mountBulk(...)` trả hàm `dispose()`, hủy lượt đang chạy và chặn vẽ lại sau khi đóng màn hình. `app.js` gọi hàm đó khi đóng và khi đổi tài khoản. Truyền callback `ai` và `saveCards` theo scope đã chụp lúc mở tính năng. `saveBulk(items, scope)` kiểm tra scope sau `load()` và trước `insertNew()`. Giữ lưu theo đợt. Sau khi đã xác nhận ghi thành công, lỗi tải lại danh sách chỉ cần báo làm mới để xem kết quả đã lưu.
- [ ] Mở rộng `tests/bulk-view.browser.html` theo mẫu `data-result=PASS`. Dùng hai đoạn, đoạn đầu trả thẻ, đoạn hai đang chờ rồi bị dừng. Kiểm tra lưu được đoạn đầu, lần tiếp tục gửi đúng đoạn hai và phản hồi muộn không thêm thẻ. Kiểm tra riêng lỗi AI và một lượt hoàn tất với 0 từ. Thử dán đoạn dài thực tế trên web sau khi phát hành.

## 2. Thanh “Đã tích Nhớ hôm nay”

- [ ] Thêm `dailyRecallProgress(cards, now = Date.now())` vào `lexi-v1/src/domain/study-plan.mjs`, trả `{ remembered, answered }`. Duyệt `history` của từng thẻ theo ID trong kho đang mở. Lấy lượt có `remembered` kiểu boolean và thời điểm hợp lệ từ `dayStart(now)` đến `now`. Có một lượt hợp lệ thì tăng `answered` một lần. Có ít nhất một lượt `remembered === true` thì tăng `remembered` một lần. Hai số dựa trên lịch sử, dùng chung cho lượt học mới và ôn.
- [ ] Thêm `dailyRecallView(now)` trong `app.js`. Gắn vùng `[data-daily-recall]` ở `today()` và `study()`, cả khi hoàn thành phiên học. Dùng `<progress>` với `value = remembered`, `max = Math.max(1, answered)` và nhãn đọc màn hình “Số từ đã chọn Nhớ hôm nay”. Cho thanh chạy hết chiều rộng của vùng bằng `style.css`. Ví dụ hiển thị “Đã tích Nhớ hôm nay · 4 từ” và “Trong 6 từ đã trả lời”. Khi `answered = 0` hiển thị 0 và thanh rỗng. Giữ thanh đếm thẻ của phiên học với nhãn riêng “Thẻ X/Y”.
- [ ] Dựng lại số liệu từ `cards` sau khi lưu chấm thẻ thành công. Đặt một timer theo `dayStart(Date.now(), 1)` và kiểm tra lại khi tab hiện trở lại qua `visibilitychange`. Khi sang ngày mới, cập nhật riêng vùng `[data-daily-recall]` để người dùng giữ nguyên thẻ đang học và thao tác đang thực hiện. Đặt lịch lại theo nửa đêm địa phương tiếp theo.
- [ ] Bổ sung `tests/study-plan.test.mjs`. Với một từ chọn sai rồi đúng hai lần, một từ chỉ chọn sai, một từ chưa học và một lượt thuộc hôm qua, kỳ vọng `{remembered: 1, answered: 2}`. Thêm ca đúng lúc nửa đêm, lịch sử thiếu, ngày lỗi và dấu thời gian tương lai. Trên hai máy cùng tài khoản và múi giờ, làm mới rồi so sánh số. Đổi tài khoản và kiểm tra chỉ lấy lịch sử của kho mới.

## 3. Vuốt thẻ để trả lời

- [ ] Trong `app.js`, thay phần xử lý `case 'grade'` bằng `gradeStudyCard(cardId, remembered)` dùng chung cho hai nút và thao tác vuốt. Đưa `cardId` hiện tại vào `data-card-id` trên nút, giữ `data-id="0"` và `data-id="1"` cho lựa chọn. Chuyển action vào hàm chung trước khối `locked()` để mỗi lượt chỉ đi qua khóa một lần.
- [ ] Dùng `canGradeStudyCard(cardId)` để kiểm tra `tab === 'study'`, mặt nghĩa đã mở, `queue[cursor] === cardId` và `busy === false`. Trong `gradeStudyCard()` chụp scope, tìm thẻ đó và dùng `locked()` để gọi `save([nextReview(card, remembered)], scope)`. Đổi chữ ký `save(list, scope = captureAccountScope())` để giữ các nơi gọi cũ. Dùng store của `scope.owner` và kiểm tra scope trước khi ghi và trước khi nhập kết quả vào `cards`. Chỉ tăng `cursor`, đóng nghĩa và `render()` nếu đã lưu và vẫn ở thẻ đó. Khi lưu lỗi, `locked()` báo lỗi và thẻ vẫn sẵn sàng cho lần thử lại.
- [ ] Tạo `lexi-v1/src/features/study-swipe.mjs` với `bindStudySwipe(root, {canGrade, onGrade})` trả `{ reset }` để hủy thao tác đang kéo. Gắn một lần vào `#app` và dùng `article.flash[data-study-card-id]` làm vùng kéo vì `render()` thay nội dung bên trong `#app`. Gọi `reset()` trước khi thay giao diện học hoặc tài khoản. Truyền hai callback `canGrade(cardId)` và `onGrade(cardId, remembered)` lần lượt từ `canGradeStudyCard` và `gradeStudyCard`.
- [ ] Với `pointerdown`, chỉ bắt ngón chính hoặc nút chuột trái trên thẻ đã mở nghĩa. Bỏ qua thao tác bắt đầu trên nút, liên kết, ô nhập hoặc điều khiển audio. Ghi `pointerId`, `startX`, `startY` và ID thẻ. Trên `pointermove`, kích hoạt kéo thẻ nếu `abs(dx) >= 8` và quãng ngang lớn hơn 1,5 lần quãng dọc. Dùng `setPointerCapture()`, dịch nhẹ thẻ và hiện “← Không nhớ” hoặc “Nhớ →”. Khi `pointerup`, chỉ chấm nếu `abs(dx) >= 64`, `abs(dx) > abs(dy) * 1.5` và thẻ còn đủ điều kiện. `dx < 0` gửi `false`, `dx > 0` gửi `true`. Gọi `reset()` để bỏ nhãn, dịch chuyển và capture trước khi chấm.
- [ ] Dọn thao tác khi kéo hụt, cuộn dọc, có ngón thứ hai, `pointercancel`, `lostpointercapture` hoặc đổi thẻ. Trong `style.css`, dùng `touch-action: pan-y pinch-zoom` ở vùng thẻ và bỏ chuyển động trả về khi `prefers-reduced-motion` bật. Giữ hai nút bấm cho chuột, chạm và bàn phím.
- [ ] Thêm `tests/study-swipe.browser.html` với thẻ mẫu và callback ghi nhận lượt chấm. Kiểm tra ±64 px theo chiều ngang, kéo ngắn, kéo dọc, nút loa, thẻ đóng nghĩa và thao tác bị hủy. Thử qua app trên demo, gồm chấm lỗi, vừa vuốt vừa bấm và đổi thẻ giữa chừng. Kỳ vọng mỗi lần chấm hợp lệ chỉ thêm một mục lịch sử. Vuốt trái đặt lịch ôn 10 phút theo scheduler hiện có, vuốt phải cập nhật số từ đã tích “Nhớ”.

## 4. Nghiệm thu và đưa lên web sau khi duyệt

- [ ] Đo bản hiện tại trước khi sửa nếu có tài khoản thử kết nối Gemini. Dùng hai bộ khoảng 10 từ Anh/Trung tương đương, trên cùng thiết bị và mạng. Ghi riêng thời gian từ Enter đến khi ô nhập sẵn sàng, thời gian từng lượt Gemini trả chữ và thời gian đến khi thẻ lưu xong. Ghi số request `card`, `tts` và upload. Sau khi sửa, lặp lại phép đo và báo trung vị, lượt chậm nhất. Nếu chưa đo được bản thực, dùng phản hồi giả lập để kiểm tra thao tác liên tiếp và ghi rõ phần thời gian thực còn cần đo. Chỉ đánh giá đổi model chữ ở bước riêng nếu số đo cho thấy bước đó vẫn chậm.
- [ ] Khi triển khai, chạy `npm test` ở gốc repo và mở các fixture `tests/*.browser.html` qua máy chủ local. Dùng `run-demo.cmd` để kiểm tra học, vuốt và nhập tay bằng dữ liệu demo. Dùng bản kết nối Supabase để kiểm tra tạo chữ, nhập bài đọc, nghe lần đầu và phát lại.
- [ ] Làm trọn luồng trên điện thoại và máy tính với cùng tài khoản, rồi thử đổi tài khoản khi Gemini đang chạy. Kiểm tra thẻ chữ, lịch sử, tiến độ ngày và audio trên đúng tài khoản sau khi làm mới. Đối chiếu số request trong Network với kết quả hiển thị và số file đã lưu.
- [ ] Cập nhật `lexi-v1/README.md` cho cách thêm liên tiếp và lưu âm thanh khi nghe. Tăng tham số phiên bản trong `lexi-v1/index.html` cho app và CSS, đồng thời cập nhật đường dẫn import trình duyệt của các module được sửa, gồm đường dẫn qua `bulk/index.mjs`. Khi web đã được phát hành, mở URL thực bằng Chrome và báo riêng kết quả thử trên web cùng các số đo có được.
