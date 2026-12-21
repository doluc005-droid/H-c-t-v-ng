import assert from 'node:assert/strict';
import test from 'node:test';
import {createEnglishWordImport} from '../lexi-v1/src/features/word-import/server-import.mjs';

function createOutbox() {
  const rows = new Map();
  return {
    rows,
    async put(row) { rows.set(row.key, {...row}); },
    async list(projectKey, userId) {
      return [...rows.values()].filter(row => row.projectKey === projectKey && row.userId === userId);
    },
    async remove(key) { rows.delete(key); }
  };
}

function createDb({rpc = async () => ({data: {request_id: 'server-1', status: 'queued'}, error: null}), requests = [], cards = []} = {}) {
  const calls = [];
  return {
    calls,
    async rpc(name, args) { calls.push({name, args}); return rpc(name, args); },
    from(table) {
      const query = {
        select() { return this; }, eq() { return this; }, order() { return this; },
        limit: async () => ({data: requests, error: null}),
        in: async () => ({data: cards, error: null})
      };
      return query;
    }
  };
}

test('persists a local request before network capture and uses one idempotency id', async () => {
  const outbox = createOutbox();
  const db = createDb({requests: [{id: 'server-1', word: 'reliable', word_key: 'reliable', data: {}, status: 'queued'}]});
  const service = createEnglishWordImport({db, outbox, getUser: () => ({id: 'owner'}), projectKey: 'project'});
  const result = await service.enqueue({word: 'reliable'});
  assert.equal(result.accepted, true);
  assert.equal(outbox.rows.size, 1);
  await service.flushOutbox();
  assert.equal(db.calls[0].name, 'capture_word_import');
  assert.equal(db.calls[0].args.p_client_id, result.id);
  assert.equal(outbox.rows.size, 0);
  assert.equal(service.snapshot().rows[0].id, 'server-1');
  service.dispose();
});

test('keeps the same request id locally after a network failure for an idempotent retry', async () => {
  let calls = 0;
  const outbox = createOutbox();
  const db = createDb({rpc: async () => {
    calls++;
    return calls === 1 ? {data: null, error: new Error('offline')} : {data: {request_id: 'server-2', status: 'queued'}, error: null};
  }});
  const service = createEnglishWordImport({db, outbox, getUser: () => ({id: 'owner'}), projectKey: 'project'});
  const result = await service.enqueue({word: 'disparity'});
  await service.flushOutbox();
  assert.equal(outbox.rows.size, 1);
  await service.retry(result.id);
  assert.equal(outbox.rows.size, 0);
  assert.deepEqual(db.calls.map(call => call.args.p_client_id), [result.id, result.id]);
  service.dispose();
});

test('a server receipt for another device becomes a local card exactly once', async () => {
  const card = {id: 'card-1', word: 'reliable', lang: 'en', meaning: 'đáng tin cậy'};
  const outbox = createOutbox();
  const db = createDb({requests: [{id: 'import-1', word: 'reliable', word_key: 'reliable', data: {}, status: 'completed', card_id: 'card-1'}], cards: [{id: card.id, data: card}]});
  const found = [];
  const service = createEnglishWordImport({db, outbox, getUser: () => ({id: 'owner'}), projectKey: 'project', onCard: value => found.push(value)});
  await service.refresh();
  await service.refresh();
  assert.deepEqual(found, [card]);
  service.dispose();
});

test('does not call the API or clear a word when local storage fails', async () => {
  const outbox = {...createOutbox(), async put() { throw new Error('IndexedDB unavailable'); }};
  const db = createDb();
  const service = createEnglishWordImport({db, outbox, getUser: () => ({id: 'owner'}), projectKey: 'project'});
  await assert.rejects(service.enqueue({word: 'reliable'}), /IndexedDB unavailable/);
  assert.equal(db.calls.length, 0);
  service.dispose();
});
