import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {resolveGeminiKeysForUser} from '../backend/gemini-key-access.mjs';
import {isStudyReady, normalizeWorkerError, WORD_IMPORT_FIELDS} from '../backend/word-import-core.mjs';

const source = readFileSync(new URL('../backend/word-import-worker.ts', import.meta.url), 'utf8')
  .replace(/^import\s+\{[^}]+\}\s+from\s+['"]npm:[^'"]+['"];\s*/m, '')
  .replace(/^import\s+\{[^}]+\}\s+from\s+['"]\.\/[^'"]+['"];\s*/gm, '');
const word = {
  ipa: '/ˈwɜːd/', pos: 'danh từ', meaning: 'từ', definition: 'a meaningful unit of language',
  example: 'This is a complete sentence.', translation: 'Đây là một câu hoàn chỉnh.', level: 'A1'
};

function createEndpoint({validToken = true} = {}) {
  let handler;
  const rpcCalls = [];
  const providerCalls = [];
  const env = {
    SUPABASE_URL: 'https://project.example', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
    LEXI_GEMINI_UID_1: 'owner', LEXI_GEMINI_KEY_1: 'owner-key',
    LEXI_GEMINI_UID_2: 'other', LEXI_GEMINI_KEY_2: 'other-key'
  };
  const runtime = {
    Deno: {env: {get: key => env[key]}, serve: callback => { handler = callback; }},
    createClient: () => ({rpc: async (name, args) => {
      rpcCalls.push({name, args});
      if (name === 'verify_word_import_worker_token') return {data: validToken && args.p_token === 'secret-token', error: null};
      if (name === 'claim_word_import_jobs') return {data: [{id: 'import-1', user_id: 'owner', word: 'word', lang: 'en', data: {}, lease_token: 'lease-1', attempts: 1}], error: null};
      return {data: {applied: true, status: 'completed', card_id: 'import-1'}, error: null};
    }}),
    fetch: async (_url, options) => {
      providerCalls.push({key: options.headers['x-goog-api-key'], body: JSON.parse(options.body)});
      return new Response(JSON.stringify({steps: [{type: 'model_output', content: [{type: 'text', text: JSON.stringify(word)}]}]}), {status: 200});
    },
    console: {error() {}}, Request, Response, AbortController, setTimeout, clearTimeout
  };
  runInNewContext(stripTypeScriptTypes(source, {mode: 'strip'}), {
    ...runtime, resolveGeminiKeysForUser, isStudyReady, normalizeWorkerError, WORD_IMPORT_FIELDS
  }, {filename: 'word-import-worker.ts'});
  return {handler, rpcCalls, providerCalls};
}

test('rejects public calls without a worker token before claiming any user job', async () => {
  const endpoint = createEndpoint();
  const response = await endpoint.handler(new Request('https://project.example/worker', {method: 'POST'}));
  assert.equal(response.status, 401);
  assert.equal(endpoint.rpcCalls.length, 0);
  assert.equal(endpoint.providerCalls.length, 0);
});

test('rejects a wrong worker token before claim and generation', async () => {
  const endpoint = createEndpoint({validToken: false});
  const response = await endpoint.handler(new Request('https://project.example/worker', {
    method: 'POST', headers: {'x-lexi-worker-token': 'wrong'}
  }));
  assert.equal(response.status, 401);
  assert.deepEqual(endpoint.rpcCalls.map(call => call.name), ['verify_word_import_worker_token']);
  assert.equal(endpoint.providerCalls.length, 0);
});

test('processes claimed work only with the API key assigned to the job owner', async () => {
  const endpoint = createEndpoint();
  const response = await endpoint.handler(new Request('https://project.example/worker', {
    method: 'POST', headers: {'x-lexi-worker-token': 'secret-token', 'Content-Type': 'application/json'}, body: '{}'
  }));
  assert.equal(response.status, 200);
  assert.equal(endpoint.providerCalls.length, 1);
  assert.equal(endpoint.providerCalls[0].key, 'owner-key');
  assert.deepEqual(endpoint.rpcCalls.map(call => call.name), [
    'verify_word_import_worker_token', 'claim_word_import_jobs', 'complete_word_import_job'
  ]);
  assert.equal(endpoint.rpcCalls.at(-1).args.p_lease_token, 'lease-1');
  assert.equal((await response.json()).completed, 1);
});
