// Calendar and study selection. Uses local calendar days, not fixed 24h offsets.
import {DAY, retention, plan} from './scheduler.mjs';
export function dayStart(now, offset=0){const d=new Date(now);d.setHours(0,0,0,0);d.setDate(d.getDate()+offset);return +d}
export function scheduled(cards){return cards.filter(c=>c.last_review&&Number.isFinite(Date.parse(c.due_at))).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at))}
export function forDay(cards,now,offset=0){const start=dayStart(now,offset),end=dayStart(now,offset+1);return scheduled(cards).filter(c=>Date.parse(c.due_at)<end&&(offset===0||Date.parse(c.due_at)>=start))}
export function dailyPlan(cards,now=Date.now(),dailyNew=10,dailyReview=50){const today=forDay(cards,now),ready=today.filter(c=>Date.parse(c.due_at)<=now),later=today.filter(c=>Date.parse(c.due_at)>now),fresh=cards.filter(c=>!c.last_review),base=plan(cards,now,dailyNew,dailyReview),recommended=base.fresh,reviewed=cards.filter(c=>(c.history||[]).some((h,i)=>i>0&&Date.parse(h.at)>=dayStart(now)&&Date.parse(h.at)<=now)).length,introduced=cards.filter(c=>c.history?.length&&Date.parse(c.history[0].at)>=dayStart(now)&&Date.parse(c.history[0].at)<=now).length;return {today,ready,later,fresh,recommended,reviewed,introduced,extra:fresh.slice(0,5),batch:ready.slice(0,Math.max(1,dailyReview))}}
export function dailyRecallProgress(cards, now=Date.now()) {
  const start=dayStart(now);
  let remembered=0, answered=0;
  for (const card of cards) {
    const answers=(Array.isArray(card.history)?card.history:[]).filter(item => {
      const at=Date.parse(item?.at);
      return Number.isFinite(at) && at>=start && at<=now && typeof item.remembered==='boolean';
    });
    if (!answers.length) continue;
    answered++;
    if (answers.some(item => item.remembered)) remembered++;
  }
  return {remembered, answered};
}
export function recallPercent(c,now=Date.now()){const t=Date.parse(c.last_review),s=Number(c.stability);return Number.isFinite(t)&&s>0?Math.round(retention((now-t)/DAY,s)*100):null}
export function nextScheduled(cards,now=Date.now()){return scheduled(cards).filter(c=>Date.parse(c.due_at)>=dayStart(now,1))}
