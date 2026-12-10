# Kế hoạch refactor Lexi v1.3

> **Đang triển khai** · Mốc đối chiếu là `main` tại `a9fe584` (v1.3). Những ô đã đánh dấu được thực hiện trong repo; các mục chưa đánh dấu còn dang dở.

Mục tiêu là để người mới có thể chạy ứng dụng, kiểm thử và dựng lại phần Supabase từ một bản clone. Việc chỉnh một màn hình học cũng cần thực hiện được mà không phải sửa chung mã lưu thẻ, gọi Gemini và phát âm thanh.

Đề xuất giữ Lexi là web tĩnh dùng ES modules. `lexi-v1/app.js` tiếp tục là điểm khởi động, chọn chế độ local hoặc cloud rồi kết nối màn hình với dịch vụ. Các hàm nghiệp vụ nhận dữ liệu đầu vào và có thể chạy độc lập với DOM, localStorage và mạng. Mỗi lần dời module, cập nhật nơi import, test và hướng dẫn liên quan ngay trong cùng thay đổi. Với URL mà v1.3 đã nạp, giữ tệp ở đường dẫn cũ để xuất lại các hàm, hằng số và dữ liệu mà bản cũ sử dụng.

## Căn cứ và phạm vi

- `app.js` hiện giữ trạng thái phiên học, dựng HTML, xử lý sự kiện, đọc/ghi thẻ và gọi Gemini. `bulk-import.mjs` chứa cả bộ đọc tài liệu, quy tắc lọc từ và màn hình nhập. `scheduler.mjs` và `study-plan.mjs` đã tách được logic lịch ôn để tái sử dụng. [Mã ứng dụng](lexi-v1/app.js) · [Mã nhập tài liệu](lexi-v1/bulk-import.mjs)
- Git có mã cache dùng bucket riêng `lexi-audio`. SQL trong repo hiện mới thiết lập bảng `vocab`. Gói ngoài repo `Lexi-v1.1-Audio-Cache` có `audio-storage.sql` và `test-audio.mjs`, đồng thời bản `audio-cache.mjs` trong gói trùng nội dung với bản v1.3. Hai tệp SQL và test là nguồn tham khảo cho kế hoạch. Bản `app.js` v1.3 trong Git là nguồn cho mọi thay đổi giao diện. [Cache âm thanh](lexi-v1/audio-cache.mjs) · [Schema hiện tại](lexi-v1/schema.sql)
- README đang hướng dẫn đưa `index.html` lên gốc repo và mô tả mỗi lần nghe đều gọi API. Thiết kế lấy thư mục `lexi-v1/` làm địa chỉ ứng dụng bên dưới đường dẫn dự án Pages. Trạng thái bucket và cấu hình Pages đang chạy cần được xác nhận trên môi trường triển khai. [Hướng dẫn hiện tại](lexi-v1/README.md)

## Bản đồ tệp đề xuất

Các đường dẫn `src/` trong bảng tính từ `lexi-v1/`. `backend/` và `tests/` nằm ở gốc repo.

| Nguồn hiện tại | Vị trí và trách nhiệm sau refactor |
| --- | --- |
| `index.html`, `app.js`, `config.js`, `style.css`, `manifest.json` và hai icon | Giữ tên và URL trong `lexi-v1/`. HTML nạp cấu hình trước điểm khởi động. Thêm `lexi-v1/config.example.js` để minh họa chế độ local và các trường cấu hình công khai. |
| `scheduler.mjs`, `study-plan.mjs`, `seed.js` | Hai module lịch ôn vào `src/domain/`. Từ mẫu vào `src/data/seed.mjs`. Các hàm tạo thẻ, chuẩn hóa từ dùng chung vào `src/domain/cards.mjs`. |
| Các hàm lưu thẻ, sao lưu, gọi AI và phát âm trong `app.js` | `src/services/vocab-store.mjs` phụ trách localStorage và Supabase. `src/features/backup.mjs` giữ định dạng JSON. `src/services/gemini.mjs` gọi Edge Function. `src/services/audio-cache.mjs` tra và tạo audio. `src/ui/audio-player.mjs` phát audio và hiện nút Play. |
| Các màn hình và sự kiện trong `app.js` | Gom theo luồng trong `src/features/study.mjs` (Hôm nay và phiên học), `dictionary.mjs`, `progress.mjs` và `settings.mjs` (gồm đăng nhập). Phần lịch dùng ở hai màn hình đặt tại `src/ui/calendar.mjs`. |
| `bulk-import.mjs` | Tách thành `src/features/bulk/candidates.mjs` để chia đoạn và lọc từ, `read-document.mjs` để đọc TXT/DOCX/PDF và `view.mjs` để điều khiển màn hình. |
| `schema.sql`, `gemini-edge.ts`, SQL audio từ gói tham khảo | `backend/schema.sql`, `backend/gemini-edge.ts` và `backend/audio-storage.sql` là bộ tệp cho quy trình Supabase Dashboard hiện tại. |
| `test.mjs`, `test-bulk.mjs` và các ca bổ sung | Đặt ở `tests/`, dùng tên `*.test.mjs` và chạy từ gốc repo bằng `node --test`. |

## Các bước triển khai sau khi duyệt

### 1. Ghi lại hành vi v1.3 trước khi di chuyển mã

- [ ] Dùng Node 24 như lần rà soát v1.3. Từ gốc repo, chạy `node lexi-v1/test.mjs` và `node lexi-v1/test-bulk.mjs` làm mốc. Di chuyển thành `tests/scheduler.test.mjs` và `tests/bulk-import.test.mjs`, cập nhật import. Dùng `index.html` và `app.js` tại commit `a9fe584` để mô phỏng trình duyệt còn lưu bản cũ ở bước 5.
- [x] Thêm `tests/study-plan.test.mjs` với đồng hồ cố định theo giờ địa phương. Kiểm tra thẻ quá hạn thuộc hôm nay, thẻ đến hạn sau giờ hiện tại thuộc nhóm chờ, và thẻ đúng 00 giờ ngày mai thuộc ngày mai. Kiểm tra số thẻ trong phiên với giới hạn ôn đã cấu hình.
- [ ] Đối chiếu `test-audio.mjs` từ gói tham khảo rồi đặt tại `tests/audio-cache.test.mjs`. Dùng Storage và Gemini giả lập để kiểm tra nghe lại dùng cache, hai yêu cầu đồng thời cho cùng một đoạn chỉ tạo một lần, prefetch khi thiếu file tạo 0 cuộc gọi TTS và cache tách theo người dùng/ngôn ngữ.

**Nghiệm thu bước 1** khi `node --test` tìm đủ bốn tệp test và tất cả đều đạt trên bản mã trước refactor.

### 2. Hoàn thiện bộ tệp triển khai và cấu hình mẫu

- [ ] Di chuyển schema và Edge Function vào `backend/`. Bổ sung SQL audio từ gói tham khảo sau khi rà soát. Giữ tên function `gemini`, ba action `card`, `extract`, `tts` và bước xác thực người dùng trong function.
- [ ] Kiểm tra SQL trên project thử với bucket mới và bucket đã tồn tại. Bản SQL tham khảo dùng `ON CONFLICT DO NOTHING`, nên cần đối chiếu cờ private, giới hạn 10 MiB, MIME WAV/MP3 và policy thực tế của bucket cũ. Nếu khác, ghi rõ chênh lệch và đề xuất cách chỉnh riêng. Kiểm tra quyền đọc và thêm tệp trong thư mục UID của chủ sở hữu, đồng thời giữ các bản ghi `vocab` và object đã có khi chạy lại.
- [x] Viết cấu hình mẫu với `window.LEXI_CONFIG`, URL/key trống, `dailyNew = 10` và `dailyReview = 50`. README ở gốc hướng dẫn dùng bản mẫu làm `config.js` trên bản clone để chạy local, chạy test và mở app ở `<đường-dẫn-repo>/lexi-v1/`. README ứng dụng mô tả hai tệp SQL, cách triển khai function, cấu hình publishable key phía client, secret Gemini phía server và thời điểm ứng dụng tạo hoặc đọc lại audio.

**Nghiệm thu bước 2** khi một bản clone đủ tệp để dựng project thử, người dùng thử đọc/ghi được audio của mình và quyền của tài khoản khác bị giới hạn theo policy. Ghi riêng kết quả đã thử trên Supabase với kết quả từ mock ở bước 1.

### 3. Tách lịch ôn, lưu trữ và sao lưu

- [x] Di chuyển các module lịch ôn và dữ liệu mẫu theo bảng. Tách `newCard`, `norm` và `canonical` với các quy tắc hiện có. Ví dụ, luồng nhập tài liệu gộp khoảng trắng liên tiếp trong `carry   out`, còn khóa so trùng của kho từ dùng `norm`. Cập nhật import của app và test trong cùng thay đổi.
- [x] Tách kho dữ liệu local và cloud với cùng bốn thao tác bất đồng bộ. `list()` trả danh sách thẻ, `insertNew(cards)` trả số thẻ thực sự thêm, `save(cards)` và `remove(id)` báo lỗi nếu ghi thất bại. Với cloud, đọc theo trang 500 dòng. Lưu tiến độ dùng khóa `(user_id, id)`. Nhập hàng loạt so trùng cả từ gốc lẫn dạng xuất hiện trong văn bản, dùng `(user_id, lang, word)` với `ignoreDuplicates` rồi tải lại kho.
- [ ] Tách xuất/nhập `lexi-backup.json`, giữ giới hạn 10.000 thẻ và ghi theo lô 100. Khi khôi phục, thẻ mới nhận UUID mới và giữ lịch sử cùng lịch ôn từ bản sao. Bản ghi trùng đang có trong kho giữ nguyên ID và tiến độ.
- [ ] Bổ sung `tests/vocab-store.test.mjs` và `tests/backup.test.mjs`. Kiểm tra lần mở đầu tạo 20 từ mẫu, kho đã lưu `[]` vẫn rỗng sau tải lại và 501 bản ghi cloud được đọc đủ. Cho lô thứ hai của bản sao 101 thẻ ghi thất bại, nhập lại và đối chiếu đủ 101 thẻ cùng lịch sử ban đầu. Thử riêng một mục nhập hàng loạt trùng với thẻ đã ôn.

**Nghiệm thu bước 3** khi `node --test` đạt và một phiên local đọc được dữ liệu v1.3 dưới khóa `lexi-v1-cards`, chấm một thẻ, tải lại rồi thấy đúng `due_at` và lịch sử vừa lưu.

### 4. Tách Gemini và phát âm thanh

- [x] Chuyển hàm `ai(body)` sang dịch vụ Gemini. Mỗi yêu cầu cloud lấy phiên đăng nhập hiện hành, gửi tới `/functions/v1/gemini` và chuyển lỗi về luồng đang gọi. Kiểm tra bằng phiên giả lập còn hạn và đã hết hạn.
- [ ] Di chuyển cache với giao diện `createAudioCache({db, uid, project, generate, compress})` và các phương thức `get`, `prepare`, `prefetch`. Giữ bucket `lexi-audio`, phiên bản giọng `kore-enGB-zhCN-v1`, cách băm văn bản, đường dẫn `<uid>/<lang>/<hash>.audio` và tên Cache Storage theo project/UID để dùng lại tệp cũ.
- [ ] Tách phần phát âm khỏi phần lưu âm thanh. Kiểm tra giọng hệ thống ở chế độ local, từ và câu ví dụ ở cloud, và nút Play trên trình duyệt chặn tự phát. Với thẻ thêm riêng, lưu thẻ trước khi chuẩn bị hai đoạn audio. Với nhập hàng loạt, tạo audio khi nghe lần đầu.

**Nghiệm thu bước 4** khi một đường dẫn audio tạo ở v1.3 vẫn đọc được, nghe lại tạo 0 yêu cầu TTS mới, lỗi tạo âm thanh vẫn để lại thẻ đã lưu, và đăng xuất rồi đổi tài khoản sử dụng cache của đúng tài khoản mới.

### 5. Tách màn hình và nhập tài liệu

- [ ] Tách từng nhóm màn hình theo bản đồ tệp. `app.js` điều phối trạng thái phiên và điều hướng. Chuyển từng nhánh xử lý sự kiện về màn hình sở hữu nó, trình bày lại hàm và mẫu HTML dài thành các khối dễ đọc. Giữ ID, class và thứ tự quy tắc CSS khi định dạng các phần giao diện liên quan. Sau mỗi nhóm, chấm thử một thẻ và kiểm tra lịch sử chỉ tăng một lượt.
- [x] Giữ giao diện `mountBulk(root, {ai, getKnown, saveCards, close})`. Chuyển bộ đọc tài liệu và bộ lọc sang các module tương ứng, cập nhật import của test. Giữ khóa mức CEFR `lexi-import-min-level`, giới hạn 48.000 ký tự mỗi lượt, 6.000 ký tự mỗi đoạn và 30 từ mỗi đoạn.
- [ ] Thử tải lại bằng HTML và `app.js?v=1.3.0` của commit mốc để kiểm tra các URL module cũ, gồm `bulk-import.mjs?v=1.3`. Sau đó mở mới trang và kiểm tra các import tương đối cùng `start_url` và `scope` bằng `./` trong manifest.

**Nghiệm thu bước 5** bằng luồng Hôm nay → học → hiện đáp án → chấm → xem lịch sử. Với nhập tài liệu, thử TXT, DOCX và PDF có chữ. Cho lần phân tích đoạn thứ hai thất bại rồi tiếp tục, kiểm tra kết quả đoạn đầu còn nguyên và mỗi từ được chọn chỉ lưu một lần.

## Nghiệm thu toàn bộ và hoàn tác

- [ ] Chạy `node --test` từ gốc repo. Khởi động `python -m http.server 8000` tại đó và mở `http://localhost:8000/lexi-v1/`. Kiểm tra HTML, CSS, icon, manifest và các module đều tải được. Thử URL dưới tiền tố repo của Pages và mở ứng dụng từ biểu tượng màn hình chính trên Safari.
- [ ] Với cấu hình local trên bản thử, thêm thẻ thủ công, lọc từ điển, ôn, xuất JSON và khôi phục vào một kho trống. Với project Supabase thử, đăng nhập, đồng bộ, nhập tài liệu và nghe lại audio đã cache. Đối chiếu ID của thẻ sẵn có, lịch sử, ngày ôn và số thẻ trước/sau.
- [ ] Nếu một bước làm hỏng luồng đã kiểm tra, hoàn tác riêng thay đổi mã của bước đó và chạy lại bộ test cùng luồng bị ảnh hưởng. Khi quay về giao diện trước, giữ dữ liệu `vocab`, bản sao JSON và bucket audio đã có.
