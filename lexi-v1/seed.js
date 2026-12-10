// Một bộ mẫu tự biên soạn, không phải danh sách CEFR/NGSL chính thức.
const rows = [
['purchase','/ˈpɜːtʃəs/','noun','món hàng đã mua','something that you buy','I paid for my purchases in cash.','Tôi trả tiền mặt cho những món hàng đã mua.','B2'],
['mate','/meɪt/','noun','bạn, bạn bè','an informal British word for a friend','I have got a mate who works there.','Tôi có một người bạn làm việc ở đó.','B2'],
['reliable','/rɪˈlaɪəbəl/','adjective','đáng tin cậy','able to be trusted','We need a reliable supplier.','Chúng tôi cần một nhà cung cấp đáng tin cậy.','B1'],
['maintain','/meɪnˈteɪn/','verb','duy trì, bảo trì','to keep something in good condition','We maintain the equipment every month.','Chúng tôi bảo trì thiết bị mỗi tháng.','B2'],
['efficient','/ɪˈfɪʃənt/','adjective','hiệu quả','working well without wasting resources','The new system is more efficient.','Hệ thống mới hiệu quả hơn.','B2'],
['estimate','/ˈestɪmeɪt/','verb','ước tính','to calculate an approximate amount','Can you estimate the installation cost?','Bạn có thể ước tính chi phí lắp đặt không?','B2'],
['adjust','/əˈdʒʌst/','verb','điều chỉnh','to change something slightly','Adjust the temperature to a comfortable level.','Điều chỉnh nhiệt độ đến mức dễ chịu.','B2'],
['require','/rɪˈkwaɪə/','verb','yêu cầu, cần','to need something','This task requires patience.','Nhiệm vụ này cần sự kiên nhẫn.','B1'],
['available','/əˈveɪləbəl/','adjective','có sẵn','ready to be used or obtained','Is the room available tomorrow?','Ngày mai phòng có trống không?','A2'],
['achieve','/əˈtʃiːv/','verb','đạt được','to succeed in doing something','She worked hard to achieve her goal.','Cô ấy làm việc chăm chỉ để đạt mục tiêu.','B1'],
['approach','/əˈprəʊtʃ/','noun','cách tiếp cận','a way of dealing with something','We need a different approach.','Chúng ta cần một cách tiếp cận khác.','B2'],
['assess','/əˈses/','verb','đánh giá','to judge the quality or value of something','We assess the risks before starting.','Chúng tôi đánh giá rủi ro trước khi bắt đầu.','B2'],
['consistent','/kənˈsɪstənt/','adjective','nhất quán','not changing in behaviour or quality','Consistent practice improves your skills.','Luyện tập đều đặn cải thiện kỹ năng của bạn.','B2'],
['constraint','/kənˈstreɪnt/','noun','ràng buộc, hạn chế','a limit on what you can do','Time is our main constraint.','Thời gian là hạn chế chính của chúng ta.','C1'],
['implement','/ˈɪmplɪment/','verb','triển khai','to put a plan into action','We will implement the new design next week.','Chúng tôi sẽ triển khai thiết kế mới vào tuần tới.','B2'],
['resolve','/rɪˈzɒlv/','verb','giải quyết','to find a solution to a problem','We resolved the technical issue.','Chúng tôi đã giải quyết vấn đề kỹ thuật.','B2'],
['enhance','/ɪnˈhɑːns/','verb','nâng cao','to improve the quality of something','Lighting can enhance the atmosphere.','Ánh sáng có thể cải thiện bầu không khí.','C1'],
['convey','/kənˈveɪ/','verb','truyền đạt','to communicate an idea or feeling','The message conveys a sense of urgency.','Thông điệp truyền đạt cảm giác cấp bách.','C1'],
['retain','/rɪˈteɪn/','verb','giữ lại, ghi nhớ','to keep something','Practice helps you retain new vocabulary.','Luyện tập giúp bạn ghi nhớ từ vựng mới.','C1'],
['adapt','/əˈdæpt/','verb','thích nghi','to change to suit a new situation','We adapt to new working conditions.','Chúng tôi thích nghi với điều kiện làm việc mới.','B2']
];
export const seed = rows.map(([word,ipa,pos,meaning,definition,example,translation,level])=>({word,ipa,pos,meaning,definition,example,translation,level,lang:'en',last_review:null,due_at:null,interval_days:0,stability:0,successes:0,lapses:0,history:[]}));
