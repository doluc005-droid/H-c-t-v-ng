# Kế hoạch 6 · Mở thẻ ôn từ đầu ngày đã hẹn

> Đã triển khai theo kế hoạch; các bước dưới đây được đánh dấu sau khi kiểm tra.

**Mục tiêu** — Nếu bạn bấm **Nhớ** lúc 20h thứ Hai và thẻ được hẹn sau một ngày, bạn có thể ôn từ 0h thứ Ba. Nếu bấm **Không nhớ**, thẻ mở lại sau đúng 10 phút tính từ lần bấm.

**Thiết kế** — Lexi sẽ tính thời điểm được ôn từ lịch đã lưu trên thẻ. Màn Hôm nay, lịch ôn và nút bắt đầu phiên cùng dùng kết quả đó. Cách đọc này áp dụng được ngay cho thẻ đang nằm trong Supabase, trên máy hoặc trong bản sao JSON.

**Công nghệ** — JavaScript của Lexi, ngày địa phương của thiết bị và bộ kiểm thử Node hiện có. Thay đổi nằm ở trình duyệt.

**Đặc tả** — [Quy tắc nghiệm thu](#quy-tắc-nghiệm-thu) dưới đây là các hành vi cần giao.

## Quy tắc nghiệm thu

| Tình huống | Kết quả người học thấy |
|---|---|
| Thẻ cũ có lịch 20h thứ Ba, khoảng ôn từ 1 ngày trở lên | Được ôn từ 0h thứ Ba. Lúc 8h, thẻ đã có trong nút **Ôn**. Thẻ hẹn thứ Tư bắt đầu mở từ 0h thứ Tư. |
| Bấm **Không nhớ** lúc 23h55 thứ Hai | Lúc 0h04 thứ Ba thẻ còn chờ. Đúng 0h05 thẻ vào danh sách ôn. Nếu bỏ lỡ, mở app buổi sáng vẫn ôn được. |
| Từ hôm trước còn quá hạn hoặc vừa được ôn sớm hôm nay | Từ quá hạn tiếp tục có trong danh sách. Nếu ôn một thẻ có khoảng ôn cũ là 1 ngày đúng lịch lúc 8h thứ Ba rồi chọn **Nhớ**, Lexi ghi lượt lúc 8h và mở lại thẻ từ 0h thứ Năm theo khoảng ôn mới là 2 ngày. |
| Có 52 thẻ đến lịch, giới hạn 50 thẻ mỗi phiên | Màn Hôm nay đếm đủ 52. Nếu chấm **Nhớ** hết phiên đầu, có thể mở ngay phiên thứ hai cho 2 thẻ còn lại. Thẻ chưa học thuộc nhóm từ mới. |
| Đang mở Hôm nay qua nửa đêm hoặc mở lại tab sau khi máy ngủ | Ngày, số thẻ và nút **Ôn** cập nhật theo đồng hồ hiện tại. Nếu đang lật thẻ trong một phiên thì giữ đúng thẻ và mặt đang xem. |

## 1. Thống nhất quy tắc tính thời điểm được ôn

**Tệp** — `lexi-v1/src/domain/scheduler.mjs`, `lexi-v1/src/domain/study-plan.mjs`, `tests/scheduler.test.mjs`, `tests/study-plan.test.mjs`.

**Điểm cần sửa** — `nextReview()` đang hẹn bằng `now + interval * DAY`. Cả `plan().due` và `dailyPlan().ready` so trực tiếp `due_at <= now`. Vì vậy một thẻ có thể đã được đếm trong lịch hôm nay nhưng đến tối nút ôn mới nhận thẻ đó.

- [x] Bổ sung các ca về lịch và số thẻ trong bảng vào hai bộ test, dùng giờ địa phương dựng bằng `new Date(năm, tháng, ngày, giờ, phút)`. Với thẻ cũ hẹn thứ Ba lúc 20h, tại 8h kiểm tra cả `plan().due`, `dailyPlan().ready` và `batch` đều chứa đúng ID của thẻ, còn `later` rỗng. Với thẻ 10 phút, kiểm tra cả một mili giây trước và đúng thời điểm mở.
- [x] Chạy `node --test tests/scheduler.test.mjs tests/study-plan.test.mjs`. Trên mã hiện tại, ca 8h phải báo thiếu thẻ trong danh sách ôn.
- [x] Trong `scheduler.mjs`, thêm `reviewTiming(card) → {kind, dueAt, opensAt} | null` với `dueAt = Date.parse(card.due_at)`. Thẻ đã ôn có `interval_days >= 1` dùng `kind = 'day'` và `opensAt = dayStart(dueAt)`. Khoảng dương dưới 1 ngày dùng `kind = 'time'` và `opensAt = dueAt`. Nếu khoảng ôn cũ bị thiếu hoặc sai, chỉ xếp theo ngày khi lượt cuối trong `history` có `remembered === true`, các trường hợp còn lại dùng giờ hẹn. Trả `null` cho thẻ chưa ôn hoặc có `due_at` không hợp lệ. Chuyển `dayStart(now, offset = 0)` vào `scheduler.mjs` và xuất lại từ `study-plan.mjs` để các chỗ gọi hiện có dùng chung.
- [x] Khi ghi lượt **Nhớ** mới trong `nextReview()`, lấy `due = new Date(now)`, cộng số **ngày lịch** bằng `due.setDate(due.getDate() + interval)` rồi lưu ISO. Giờ lưu là giờ tham chiếu, ngày địa phương của mốc đó quyết định lúc mở. Với **Không nhớ**, cộng đúng `600000` mili giây. `last_review` và `history[].at` ghi thời điểm chấm thực tế. Với thẻ đã lưu, lấy ngày của `due_at` đang có, chỉ tính `opensAt` trong bộ nhớ.
- [x] Cho `plan()` lấy tất cả thẻ có `opensAt <= now`, ưu tiên hạn cũ trước. Trong `dailyPlan()`, lấy `ready` từ `plan().due` và đưa vào `later` những thẻ thuộc hôm nay còn chờ tới giờ. Lấy `batch` sau khi đã tính toàn bộ `ready`. `forDay()` tiếp tục gộp thẻ quá hạn vào hôm nay và dùng đầu ngày kế tiếp làm cận trên.
- [x] Với ca `thẻ cũ hẹn 20h mở từ đầu ngày`, kiểm tra `assert.equal(reviewTiming(card).opensAt, dayStart(Date.parse(card.due_at)))`. Bổ sung ca chấm lúc 23h30 trước ngày đổi giờ mùa hè, hẹn một ngày phải ra đúng ngày lịch kế tiếp. Kiểm tra thêm thẻ JSON có `last_review: null`, thẻ có lịch nhiều ngày và trường hợp hơn 50 thẻ. Chạy lại hai bộ test dưới múi giờ `Asia/Ho_Chi_Minh` và `America/New_York` rồi ghi commit cho quy tắc khi các ca đều đạt.

## 2. Đồng bộ số đếm, nhãn và nút bắt đầu ôn

**Tệp** — `lexi-v1/app.js`, `lexi-v1/index.html`, `lexi-v1/README.md`. Bổ sung ca kiểm tra trình duyệt `tests/review-day.browser.html`.

**Điểm cần sửa** — `reviewRow()` đang so giờ riêng, còn danh sách từ và màn Chi tiết in nguyên giờ từ `due_at`. Bộ hẹn giờ qua nửa đêm hiện chỉ vẽ lại thanh **Đã tích Nhớ hôm nay**.

- [x] Tạo ca trình duyệt chạy app ở chế độ local với thẻ mẫu và đồng hồ điều khiển được. Kiểm tra nút **Ôn** thực sự mở được đúng thẻ hẹn 20h khi đồng hồ là 8h. Kiểm tra khi đồng hồ đi từ 23h59 qua 0h, từ 0h04 qua 0h05 và khi tab hiển thị lại. Ghi nhận các ca đỏ trên giao diện hiện tại.
- [x] Trong `today()` và nhánh `start`, dùng `dailyPlan()` cho số thẻ, trạng thái nút và danh sách ID thực sự vào phiên. `reviewRow()`, `wordList()` và `detail()` đọc `reviewTiming()`. Với thẻ theo ngày, hiện ngày ôn hoặc **Ôn hôm nay**. Với thẻ còn chờ 10 phút, hiện giờ cụ thể như **Ôn lúc 00:05**. Hiện **Quá hạn** cho những thẻ tồn từ ngày trước.
- [x] Mở rộng `scheduleDailyRecallRefresh()` để hẹn **một** lần cập nhật tại mốc gần nhất giữa nửa đêm địa phương tiếp theo và giờ mở của thẻ 10 phút đang chờ. Đặt lại hẹn sau khi nạp thẻ, chấm thẻ hoặc quay lại tab. Cập nhật phần lịch, nút và số đếm đang hiển thị theo cùng một giá trị `now`. Nhận diện vùng đang hiện trong DOM vì màn Chi tiết có thể mở từ Hôm nay mà vẫn giữ giá trị `tab` cũ. Phiên đang học giữ hàng đợi, con trỏ và mặt thẻ.
- [x] Chạy `npm test`, sau đó mở `tests/review-day.browser.html` qua HTTP. Kiểm tra nút, số đếm, nội dung thẻ được mở, trạng thái sau khi chấm và kết quả `PASS` của ca trình duyệt. Dùng bản sao của một thẻ có giờ hẹn cũ để nghiệm thu ngay lần mở đầu tiên.
- [x] Cập nhật mục thuật toán ôn trong README bằng ví dụ 20h → 8h. Khi đóng gói bản này, tăng phiên bản URL của `app.js` và các module lịch được nhập trực tiếp hoặc gián tiếp để Chrome nhận trọn bộ mã mới. Ghi commit giao diện sau khi các kiểm tra đạt.
