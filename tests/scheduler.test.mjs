import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nextReview,retention,plan,DAY,dayStart,reviewTiming} from '../lexi-v1/src/domain/scheduler.mjs';
const t=Date.parse('2026-12-10T00:00:00Z'),base={id:'x',history:[],interval_days:0};
const a=nextReview(base,true,t);assert.equal(a.interval_days,1);assert.equal(Date.parse(a.due_at),t+DAY);assert.ok(Math.abs(retention(1,a.stability)-.9)<1e-9);const b=nextReview(a,true,t+DAY);assert.equal(b.interval_days,2);const c=nextReview(b,false,t+3*DAY);assert.equal(c.successes,0);assert.equal(c.lapses,1);assert.equal(Date.parse(c.due_at),t+3*DAY+600000);assert.equal(c.history.length,3);assert.equal(plan([a],t+DAY).due.length,1);assert.equal(plan([a],t).due.length,0);assert.equal(plan([base],t).fresh.length,1);assert.equal(nextReview(c,true,t+3*DAY+600000).interval_days,1);console.log('Scheduler: all tests passed');

test('calendar spaced cards open at local midnight while short intervals keep their exact due time', () => {
  const dueAt = new Date(2026, 11, 9, 20, 0).getTime();
  const daily = {id: 'daily', last_review: new Date(2026, 11, 8, 20, 0).toISOString(), due_at: new Date(dueAt).toISOString(), interval_days: 1, history: [{remembered: true}]};
  assert.deepEqual(reviewTiming(daily), {kind: 'day', dueAt, opensAt: dayStart(dueAt)});

  const snoozedAt = new Date(2026, 11, 9, 0, 5).getTime();
  const snoozed = {id: 'snoozed', last_review: new Date(snoozedAt - 600000).toISOString(), due_at: new Date(snoozedAt).toISOString(), interval_days: 10 / 1440, history: [{remembered: false}]};
  assert.deepEqual(reviewTiming(snoozed), {kind: 'time', dueAt: snoozedAt, opensAt: snoozedAt});
  assert.equal(reviewTiming({id: 'fresh', last_review: null, due_at: daily.due_at, interval_days: 1}), null);
  assert.equal(reviewTiming({id: 'invalid', last_review: daily.last_review, due_at: 'invalid'}), null);
});

test('legacy cards infer calendar timing only from a remembered final history entry', () => {
  const dueAt = new Date(2026, 11, 9, 20, 0).getTime();
  const baseCard = {last_review: new Date(2026, 11, 8, 20, 0).toISOString(), due_at: new Date(dueAt).toISOString(), interval_days: 0};
  assert.equal(reviewTiming({...baseCard, history: [{remembered: true}]}).opensAt, dayStart(dueAt));
  assert.equal(reviewTiming({...baseCard, history: [{remembered: false}]}).opensAt, dueAt);
});

test('remembered cards preserve local wall-clock time across a calendar day and DST change', () => {
  const reviewedAt = new Date(2026, 2, 7, 23, 30).getTime();
  const expectedDue = new Date(reviewedAt);
  expectedDue.setDate(expectedDue.getDate() + 1);
  const card = nextReview({id: 'dst', history: [], interval_days: 0}, true, reviewedAt);
  assert.equal(Date.parse(card.due_at), expectedDue.getTime());
  assert.equal(new Date(card.due_at).getHours(), 23);
  assert.equal(new Date(card.due_at).getDate(), 8);
});

test('calendar interval cards are due from the start of their scheduled day', () => {
  const dueAt = new Date(2026, 11, 9, 20, 0).getTime();
  const card = {id: 'old', last_review: new Date(2026, 11, 8, 20, 0).toISOString(), due_at: new Date(dueAt).toISOString(), interval_days: 1, history: [{remembered: true}]};
  const atMorning = new Date(2026, 11, 9, 8, 0).getTime();
  assert.deepEqual(plan([card], atMorning).due.map(item => item.id), ['old']);
  assert.deepEqual(plan([{...card, id: 'tomorrow', due_at: new Date(2026, 11, 10, 20, 0).toISOString()}], atMorning).due, []);

  const snoozedAt = new Date(2026, 11, 9, 0, 5).getTime();
  const snoozed = {id: 'snoozed', last_review: new Date(snoozedAt - 600000).toISOString(), due_at: new Date(snoozedAt).toISOString(), interval_days: 10 / 1440, history: [{remembered: false}]};
  assert.deepEqual(plan([snoozed], snoozedAt - 1).due, []);
  assert.deepEqual(plan([snoozed], snoozedAt).due.map(item => item.id), ['snoozed']);
});
