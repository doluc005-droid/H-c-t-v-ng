import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../backend/gemini-edge.ts', import.meta.url), 'utf8')
  .replace(/^import\s+\{\s*createClient\s*\}\s+from\s+['"]npm:[^'"]+['"];\s*/, '');
let handler;
const upstream = [];
const responses = [];
const secrets = {
  SUPABASE_URL: 'https://project.example',
  SUPABASE_ANON_KEY: 'public-test-key',
  ALLOWED_USER_ID: 'allowed-user',
  GEMINI_API_KEY: 'test-only-key'
};
const runtime = {
  Deno: {
    env: {get: name => secrets[name]},
    serve: callback => { handler = callback; }
  },
  createClient: () => ({auth: {getUser: async token => ({
    data: {user: token === 'valid-token' ? {id: 'allowed-user'} : null},
    error: token === 'valid-token' ? null : {message: 'Invalid token'}
  })}}),
  fetch: async (_url, options) => {
    upstream.push(JSON.parse(options.body));
    return {ok: true, status: 200, json: async () => ({
      steps: [{type: 'model_output', content: [{type: 'text', text: JSON.stringify(responses.shift())}]}]
    })};
  },
  Request,
  Response,
  console
};
runInNewContext(stripTypeScriptTypes(source, {mode: 'strip'}), runtime, {filename: 'gemini-edge.ts'});

const endpoint = 'https://project.example/functions/v1/gemini';
const options = await handler(new Request(endpoint, {method: 'OPTIONS'}));
assert.equal(options.status, 200);
assert.equal(options.headers.get('access-control-allow-origin'), '*');

function post(body, token = 'valid-token') {
  return handler(new Request(endpoint, {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  }));
}

const card = {
  ipa: '/rɪˈzɪliənt/', pos: 'tính từ', meaning: 'kiên cường',
  definition: 'able to recover', example: 'She is resilient.',
  translation: 'Cô ấy kiên cường.', level: 'B2'
};
responses.push(card);
const single = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(single.status, 200);
assert.deepEqual(await single.json(), card);
assert.equal(upstream.length, 1);
assert.match(upstream[0].input, /resilient/);
assert.equal(upstream[0].response_format.mime_type, 'application/json');

responses.push({cards: [{...card, word: 'resilient', surface: 'resilient'}], more: false});
const bulk = await post({action: 'extract', text: 'She is resilient.', lang: 'en', minLevel: 'B1', known: []});
assert.equal(bulk.status, 200);
assert.deepEqual((await bulk.json()).cards.map(row => row.word), ['resilient']);
assert.equal(upstream.length, 2);

const rejected = await post({action: 'card', word: 'resilient', lang: 'en'}, 'invalid-token');
assert.equal(rejected.status, 401);
assert.equal(upstream.length, 2);

responses.push({...card, level: 'B2/C1'});
const invalidLevel = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(invalidLevel.status, 422);
assert.deepEqual(upstream.at(-1).response_format.schema.properties.level.enum,
  ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

responses.push({...card, level: 'HSK3'});
const chinese = await post({action: 'card', word: '你好', lang: 'zh'});
assert.equal(chinese.status, 200);
assert.deepEqual(upstream.at(-1).response_format.schema.properties.level.enum,
  ['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6']);
