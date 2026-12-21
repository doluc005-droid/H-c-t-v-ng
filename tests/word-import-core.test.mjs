import assert from 'node:assert/strict';
import test from 'node:test';
import {isStudyReady, mergeMissingFields, retryDelayMs} from '../backend/word-import-core.mjs';

test('a generated English card is ready only with meaning, IPA, and a complete sentence', () => {
  assert.equal(isStudyReady({meaning: 'rõ ràng', ipa: '/wɜːd/', example: 'This is a word.'}), true);
  assert.equal(isStudyReady({meaning: 'rõ ràng', ipa: '', example: 'This is a word.'}), false);
  assert.equal(isStudyReady({meaning: 'rõ ràng', ipa: '/wɜːd/', example: 'a word in context'}), false);
});

test('background enrichment fills missing fields without replacing user content', () => {
  const current = {meaning: 'nghĩa do tôi sửa', example: '', ipa: '/old/', level: ''};
  const generated = {meaning: 'AI meaning', example: 'A complete sentence.', ipa: '/new/', level: 'B1'};
  assert.deepEqual(mergeMissingFields(current, generated), {
    meaning: 'nghĩa do tôi sửa', example: 'A complete sentence.', ipa: '/old/', level: 'B1'
  });
});

test('retries transient service and quota failures with capped backoff', () => {
  assert.equal(retryDelayMs('PROVIDER_BUSY', 1), 15_000);
  assert.equal(retryDelayMs('PROVIDER_BUSY', 3), 300_000);
  assert.equal(retryDelayMs('RATE_SHORT', 2, 42_000), 42_000);
  assert.equal(retryDelayMs('QUOTA_DAILY', 1), 12 * 60 * 60_000);
  assert.equal(retryDelayMs('AI_KEY_INVALID', 1), null);
});
