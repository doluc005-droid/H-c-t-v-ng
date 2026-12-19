import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const app = readFileSync(fileURLToPath(new URL('../lexi-v1/app.js', import.meta.url)), 'utf8');
const start = app.indexOf('async function saveManualPairs(');
const end = app.indexOf('\nasync function add(', start);
const saveSource = app.slice(start, end);

test('a timed-out pair write reconciles once and leaves retry to the user', async () => {
  let writes = 0;
  let reads = 0;
  const scope = {owner: {id: 'owner'}, generation: 1};
  const state = {
    captureAccountScope: () => scope,
    isCurrentAccount: candidate => candidate === scope,
    getVocabStore: () => ({
      insertNew: async () => {
        writes++;
        throw Object.assign(new Error('timed out'), {code: 'DB_TIMEOUT'});
      },
      list: async () => { reads++; return []; }
    }),
    norm: word => String(word).trim().toLowerCase(),
    verifyCurrentAccount: async () => {},
    vocabRevision: 0,
    load: async () => true
  };
  const saveManualPairs = new Function('state', `with (state) { ${saveSource}; return saveManualPairs; }`)(state);

  await assert.rejects(
    saveManualPairs([{id: 'card-id', word: 'disparity', lang: 'en'}], scope),
    error => error.code === 'DB_TIMEOUT'
  );
  assert.equal(writes, 1);
  assert.equal(reads, 1);
});
