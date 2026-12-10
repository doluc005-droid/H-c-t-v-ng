import assert from 'node:assert/strict';
import {dayStart,forDay,dailyPlan} from '../lexi-v1/src/domain/study-plan.mjs';

const now=new Date(2026,11,10,12,0,0,0).getTime();
const todayStart=dayStart(now);
const card=(id,due)=>({id,last_review:new Date(todayStart-86400000).toISOString(),due_at:new Date(due).toISOString(),stability:1,interval_days:1,history:[]});
const overdue=card('overdue',todayStart-60000);
const later=card('later',todayStart+3600000);
const midnight=card('midnight',dayStart(now,1));

assert.deepEqual(forDay([overdue,later,midnight],now).map(c=>c.id),['overdue','later']);
assert.deepEqual(forDay([overdue,later,midnight],now,1).map(c=>c.id),['midnight']);
const plan=dailyPlan([overdue,later,midnight],now,10,1);
assert.deepEqual(plan.today.map(c=>c.id),['overdue','later']);
assert.deepEqual(plan.batch.map(c=>c.id),['overdue']);
console.log('PASS: local day boundary and daily review limit');
