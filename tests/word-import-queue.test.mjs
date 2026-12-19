import assert from 'node:assert/strict';
import test from 'node:test';
import {webcrypto} from 'node:crypto';
import {createWordImportQueue} from '../lexi-v1/src/features/word-import/queue.mjs';

globalThis.crypto ??= webcrypto;

const fields = {
  ipa: '/wɜːd/', pos: 'danh từ', meaning: 'từ', definition: 'a word',
  example: 'This is a word.', translation: 'Đây là một từ.', level: 'A1'
};

async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

test('accepts the next word while Gemini is working and writes each one once', async () => {
  const pending = [];
  const saved = [];
  const queue = createWordImportQueue({
    hasWord: () => false,
    generate: input => new Promise(resolve => pending.push({input, resolve})),
    insert: async card => { saved.push(card); return 'saved'; },
    onChange() {}
  });

  for (let i = 0; i < 10; i++) {
    assert.equal(queue.enqueue({word: `word${i}`, lang: 'en'}).accepted, true);
  }
  assert.equal(queue.enqueue({word: ' WORD0 ', lang: 'en'}).reason, 'pending');
  assert.equal(pending.length, 1);
  assert.equal(queue.snapshot().rows.length, 10);

  for (let i = 0; i < 10; i++) {
    pending[i].resolve(fields);
    await settle();
  }
  assert.equal(saved.length, 10);
  assert.equal(new Set(saved.map(card => card.id)).size, 10);
  assert.ok(queue.snapshot().rows.every(row => row.status === 'saved'));
});

test('retries a failed save with the generated card and its original id', async () => {
  let generated = 0;
  let saved = 0;
  const ids = [];
  const queue = createWordImportQueue({
    hasWord: () => false,
    generate: async () => { generated++; return fields; },
    insert: async card => {
      saved++;
      ids.push(card.id);
      if (saved === 1) throw new Error('Lưu thất bại');
      return 'saved';
    },
    onChange() {}
  });

  const {id} = queue.enqueue({word: 'resilient', lang: 'en'});
  await settle();
  assert.equal(queue.snapshot().rows[0].status, 'error');
  assert.equal(queue.snapshot().rows[0].cardReady, true);
  assert.equal(queue.retry(id), true);
  await settle();
  assert.equal(queue.snapshot().rows[0].status, 'saved');
  assert.equal(generated, 1);
  assert.deepEqual(ids, [id, id]);
});

test('pauses after quota failure and ignores a result after account disposal', async () => {
  let attempts = 0;
  let inserted = 0;
  const queue = createWordImportQueue({
    hasWord: () => false,
    generate: async () => {
      attempts++;
      if (attempts === 1) throw Object.assign(new Error('Hết hạn mức'), {status: 429});
      return fields;
    },
    insert: async () => { inserted++; return 'saved'; },
    onChange() {}
  });
  const first = queue.enqueue({word: 'first', lang: 'en'});
  queue.enqueue({word: 'second', lang: 'en'});
  await settle();
  assert.equal(queue.snapshot().paused, true);
  assert.equal(attempts, 1);
  assert.equal(queue.retry(first.id), true);
  await settle();
  assert.equal(inserted, 2);

  let finish;
  const disposed = createWordImportQueue({
    hasWord: () => false,
    generate: () => new Promise(resolve => { finish = resolve; }),
    insert: async () => { inserted++; return 'saved'; },
    onChange() {}
  });
  disposed.enqueue({word: 'old-account', lang: 'en'});
  disposed.dispose();
  finish(fields);
  await settle();
  assert.equal(inserted, 2);
});

test('reports a shared AI cooldown to the queue and pauses before the next word', async () => {
  let attempts = 0;
  const queue = createWordImportQueue({
    hasWord: () => false,
    generate: async (_input, {onWait}) => {
      attempts++;
      onWait({code: 'EDGE_LIMIT', retryAt: null, manual: true});
      throw Object.assign(new Error('Edge Function đang bận.'), {
        code: 'EDGE_LIMIT', retryable: true
      });
    },
    insert: async () => 'saved',
    onChange() {}
  });
  queue.enqueue({word: 'first', lang: 'en'});
  queue.enqueue({word: 'second', lang: 'en'});
  await settle();
  assert.equal(attempts, 1);
  assert.equal(queue.snapshot().paused, true);
  assert.equal(queue.snapshot().rows[0].status, 'error');
  assert.equal(queue.snapshot().rows[1].status, 'queued');
  assert.equal(queue.snapshot().wait, null);
});
