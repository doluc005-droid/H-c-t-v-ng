export const DAY = 86400000;
export const TARGET = 0.9;
export const MIN_INTERVAL = 10/1440;
export function dayStart(now, offset=0){const d=new Date(now);d.setHours(0,0,0,0);d.setDate(d.getDate()+offset);return +d}
export function reviewTiming(card){
  const dueAt=Date.parse(card?.due_at);
  if(!card?.last_review||!Number.isFinite(dueAt))return null;
  const interval=Number(card.interval_days);
  const lastHistory=Array.isArray(card.history)?card.history.at(-1):null;
  const kind=Number.isFinite(interval)&&interval>0?(interval>=1?'day':'time'):(lastHistory?.remembered===true?'day':'time');
  return {kind,dueAt,opensAt:kind==='day'?dayStart(dueAt):dueAt};
}
export function retention(days, stability) {
  return Math.exp(-Math.max(0, days)/Math.max(stability, 0.001));
}
export function nextReview(card, remembered, now = Date.now()) {
  const previous = Number(card.interval_days) || 0;
  const elapsed = card.last_review ? Math.max(0,(now-Date.parse(card.last_review))/DAY) : 0;
  // Heuristic exponential model; not FSRS and not clinically measured memory.
  const interval = !remembered ? MIN_INTERVAL : previous < 1 ? 1 : Math.min(365, Math.max(1, Math.round(previous*2.2 + Math.min(previous,Math.max(0,elapsed-previous))*0.3)));
  const stability = interval / -Math.log(TARGET);
  const due=new Date(now);
  if(remembered)due.setDate(due.getDate()+interval);
  else due.setTime(now+MIN_INTERVAL*DAY);
  return {...card, interval_days:interval, stability, due_at:due.toISOString(), last_review:new Date(now).toISOString(), successes:remembered?(card.successes||0)+1:0, lapses:(card.lapses||0)+(!remembered?1:0), history:[...(card.history||[]),{at:new Date(now).toISOString(), remembered, interval_days:interval}]};
}
export function plan(cards, now=Date.now(), dailyNew=10, dailyReview=50) {
  const today = new Date(now).toDateString();
  const due = cards.filter(c=>{const timing=reviewTiming(c);return timing&&timing.opensAt<=now}).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
  const introduced = cards.filter(c=>c.history?.length && new Date(c.history[0].at).toDateString()===today).length;
  const recent = cards.flatMap(c=>c.history||[]).filter(h=>Date.parse(h.at)>=now-7*DAY);
  const acc = recent.length ? recent.filter(h=>h.remembered).length/recent.length : 1;
  const allowance = due.length>dailyReview ? 0 : acc<0.65 ? Math.floor(dailyNew/2) : dailyNew;
  const fresh = cards.filter(c=>!c.last_review).slice(0, Math.max(0,allowance-introduced));
  return {due,fresh,queue:[...due.slice(0,dailyReview),...fresh]};
}
