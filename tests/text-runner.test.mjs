import assert from 'node:assert/strict';
import test from 'node:test';
import {createTextRunner} from '../lexi-v1/src/features/word-import/text-runner.mjs';

const failure = (code, retryAfterMs) => Object.assign(new Error(code), {
  code, retryable: true, ...(retryAfterMs ? {retryAfterMs} : {})
});

async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

test('waits for Retry-After before retrying one text request', async () => {
  let now = 1000;
  let calls = 0;
  const waits = [];
  const statuses = [];
  const runner = createTextRunner({
    now: () => now,
    random: () => 0.5,
    wait: async milliseconds => { waits.push(milliseconds); now += milliseconds; },
    send: async () => { if (++calls === 1) throw failure('RATE_SHORT', 12000); return {cards: []}; }
  });
  assert.deepEqual(await runner.run({action: 'extract'}, {onWait: value => statuses.push(value)}), {cards: []});
  assert.equal(calls, 2);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 12000 && waits[0] < 13000);
  assert.equal(statuses[0].code, 'RATE_SHORT');
  assert.equal(statuses[0].retryAt, 1000 + waits[0]);
  runner.dispose();
});

test('backs off from 503, then clears the failure streak on success', async () => {
  let now = 0;
  let calls = 0;
  const waits = [];
  const runner = createTextRunner({
    now: () => now,
    random: () => 0,
    wait: async milliseconds => { waits.push(milliseconds); now += milliseconds; },
    send: async () => { if (++calls === 1) throw failure('PROVIDER_BUSY'); return 'ready'; }
  });
  assert.equal(await runner.run({action: 'card'}), 'ready');
  assert.deepEqual(waits, [5000]);
  assert.equal(await runner.run({action: 'card'}), 'ready');
  assert.equal(waits.length, 1);
  runner.dispose();
});

test('holds after repeated 546 and resumes only when requested', async () => {
  let now = 0;
  let calls = 0;
  let manualWait;
  const runner = createTextRunner({
    now: () => now,
    random: () => 0,
    wait: async milliseconds => { now += milliseconds; },
    send: async () => {
      calls++;
      if (calls < 3) throw failure('EDGE_LIMIT');
      return 'resumed';
    }
  });
  const pending = runner.run({action: 'card'}, {onWait: info => { if (info.manual) manualWait = info; }});
  await settle();
  assert.equal(calls, 2);
  assert.equal(manualWait.code, 'EDGE_LIMIT');
  assert.equal(manualWait.retryAt, null);
  assert.equal(runner.resume(), true);
  assert.equal(await pending, 'resumed');
  assert.equal(calls, 3);
  runner.dispose();
});

test('does not retry permanent errors and serializes concurrent text calls', async () => {
  let release;
  const calls = [];
  const runner = createTextRunner({
    send: async body => {
      calls.push(body.id);
      if (body.id === 1) await new Promise(resolve => { release = resolve; });
      if (body.id === 3) throw Object.assign(new Error('forbidden'), {code: 'AI_ACCESS', retryable: false});
      return body.id;
    }
  });
  const first = runner.run({id: 1});
  const second = runner.run({id: 2});
  await settle();
  assert.deepEqual(calls, [1]);
  release();
  assert.deepEqual(await Promise.all([first, second]), [1, 2]);
  await assert.rejects(runner.run({id: 3}), error => error.code === 'AI_ACCESS');
  assert.deepEqual(calls, [1, 2, 3]);
  runner.dispose();
});

test('waits until the server cooldown expires before a new queued request', async () => {
  let now = 0;
  let calls = 0;
  const waits = [];
  const runner = createTextRunner({
    now: () => now,
    random: () => 0,
    wait: async milliseconds => { waits.push(milliseconds); now += milliseconds; },
    send: async body => {
      calls++;
      if (body.id === 1 && calls === 1) throw failure('RATE_UNKNOWN');
      return body.id;
    }
  });
  const [first, second] = await Promise.all([runner.run({id: 1}), runner.run({id: 2})]);
  assert.deepEqual([first, second], [1, 2]);
  assert.ok(waits[0] >= 60000);
  assert.equal(calls, 3);
  runner.dispose();
});
