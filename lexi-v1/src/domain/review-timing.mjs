import {dayStart,reviewTiming} from './scheduler.mjs?v=1.5.0';

export function reviewDueLabel(card,now=Date.now()){
  const timing=reviewTiming(card);
  if(!timing)return 'Chưa học';
  const scheduledDay=dayStart(timing.dueAt),today=dayStart(now);
  if(scheduledDay<today)return 'Quá hạn';
  if(timing.kind==='day'){
    if(scheduledDay===today)return 'Ôn hôm nay';
    return new Date(timing.dueAt).toLocaleDateString('vi-VN',{day:'numeric',month:'numeric',year:'numeric'});
  }
  if(timing.dueAt<=now)return 'Đến hạn';
  const time=new Date(timing.dueAt).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'});
  return scheduledDay===today?`Ôn lúc ${time}`:`${new Date(timing.dueAt).toLocaleDateString('vi-VN',{day:'numeric',month:'numeric',year:'numeric'})} ${time}`;
}

export function nextReviewRefreshAt(cards,now=Date.now()){
  let next=dayStart(now,1);
  for(const card of cards){
    const timing=reviewTiming(card);
    if(timing?.kind==='time'&&timing.opensAt>now&&timing.opensAt<next)next=timing.opensAt;
  }
  return next;
}
