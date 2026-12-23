import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reviewDueLabel,nextReviewRefreshAt} from '../lexi-v1/src/domain/review-timing.mjs';

const card = (id, dueAt, intervalDays = 1) => ({
  id,
  last_review: new Date(dueAt - 86400000).toISOString(),
  due_at: new Date(dueAt).toISOString(),
  interval_days: intervalDays,
  history: [{remembered: intervalDays >= 1}],
});

test('review labels show calendar availability and keep snooze times exact', () => {
  const morning = new Date(2026, 11, 10, 8, 0).getTime();
  const tonight = card('tonight', new Date(2026, 11, 10, 20, 0).getTime());
  const tomorrow = card('tomorrow', new Date(2026, 11, 11, 20, 0).getTime());
  const snoozedAt = new Date(2026, 11, 10, 8, 5).getTime();
  const snoozed = card('snoozed', snoozedAt, 10 / 1440);

  assert.equal(reviewDueLabel(tonight, morning), 'Ôn hôm nay');
  assert.match(reviewDueLabel(tomorrow, morning), /11\/12\/2026/);
  assert.equal(reviewDueLabel(snoozed, morning), 'Ôn lúc 08:05');
  assert.equal(reviewDueLabel(snoozed, snoozedAt), 'Đến hạn');
  assert.equal(reviewDueLabel(card('overdue', new Date(2026, 11, 9, 20).getTime()), morning), 'Quá hạn');
});

test('one refresh timer targets the nearest midnight or pending short retry', () => {
  const now = new Date(2026, 11, 10, 8, 0).getTime();
  const midnight = new Date(2026, 11, 11, 0, 0).getTime();
  const shortAt = new Date(2026, 11, 10, 8, 5).getTime();
  assert.equal(nextReviewRefreshAt([card('day', new Date(2026, 11, 10, 20).getTime())], now), midnight);
  assert.equal(nextReviewRefreshAt([card('short', shortAt, 10 / 1440)], now), shortAt);
  assert.equal(nextReviewRefreshAt([card('short', shortAt, 10 / 1440)], shortAt), midnight);
});
