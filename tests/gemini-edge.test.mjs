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
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({default: 'publishable-test-key'}),
  ALLOWED_USER_ID: 'allowed-user',
  GEMINI_API_KEY: 'legacy-test-key',
  LEXI_GEMINI_UID_1: 'allowed-user',
  LEXI_GEMINI_KEY_1: 'owner-test-key',
  LEXI_GEMINI_UID_2: 'second-user',
  LEXI_GEMINI_KEY_2: 'second-test-key'
};
const users = new Map([
  ['valid-token', {id: 'allowed-user'}],
  ['second-token', {id: 'second-user'}],
  ['third-token', {id: 'third-user'}],
  ['unconfigured-token', {id: 'unconfigured-user'}]
]);
const clientKeys = [];
const runtime = {
  Deno: {
    env: {get: name => secrets[name]},
    serve: callback => { handler = callback; }
  },
  createClient: (_url, key) => {
    clientKeys.push(key);
    return {auth: {getUser: async token => ({
      data: {user: users.get(token) || null},
      error: users.has(token) ? null : {message: 'Invalid token'}
    })}};
  },
  fetch: async (_url, options) => {
    upstream.push({body: JSON.parse(options.body), key: options.headers['x-goog-api-key']});
    return {ok: true, status: 200, json: async () => responses.shift()};
  },
  Request,
  Response,
  console: {error() {}, warn() {}}
};
runInNewContext(stripTypeScriptTypes(source, {mode: 'strip'}), runtime, {filename: 'gemini-edge.ts'});

const endpoint = 'https://project.example/functions/v1/gemini';
const options = await handler(new Request(endpoint, {method: 'OPTIONS'}));
assert.equal(options.status, 200);
assert.equal(options.headers.get('access-control-allow-origin'), '*');
const unauthenticated = await handler(new Request(endpoint, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'
}));
assert.equal(unauthenticated.status, 401, 'a request without a user token must be rejected');

function post(body, token = 'valid-token') {
  return handler(new Request(endpoint, {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  }));
}

function respondText(value) {
  responses.push({steps: [{type: 'model_output', content: [{type: 'text', text: JSON.stringify(value)}]}]});
}

const card = {
  ipa: '/rɪˈzɪliənt/', pos: 'tính từ', meaning: 'kiên cường',
  definition: 'able to recover', example: 'She is resilient.',
  translation: 'Cô ấy kiên cường.', level: 'B2'
};

const status = await post({action: 'key-status'});
assert.equal(status.status, 200);
assert.deepEqual(await status.json(), {configured: true});
assert.equal(upstream.length, 0, 'checking key status must not call Gemini');
assert.equal(clientKeys.at(-1), 'publishable-test-key');

respondText(card);
const single = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(single.status, 200);
assert.deepEqual(await single.json(), card);
assert.equal(upstream.length, 1);
assert.equal(upstream[0].key, 'owner-test-key');
assert.match(upstream[0].body.input, /resilient/);
assert.equal(upstream[0].body.response_format.mime_type, 'application/json');

respondText({cards: [{...card, word: 'resilient', surface: 'resilient'}], more: false});
const bulk = await post({action: 'extract', userId: 'allowed-user', text: 'She is resilient.', lang: 'en', minLevel: 'B1', known: []}, 'second-token');
assert.equal(bulk.status, 200);
assert.deepEqual((await bulk.json()).cards.map(row => row.word), ['resilient']);
assert.equal(upstream.length, 2);
assert.equal(upstream[1].key, 'second-test-key');

responses.push({steps: [{type: 'model_output', content: [{type: 'audio', data: 'YXVkaW8='}]}]});
const speech = await post({action: 'tts', text: 'resilient', lang: 'en'}, 'second-token');
assert.equal(speech.status, 200);
assert.equal((await speech.json()).audio, 'YXVkaW8=');
assert.equal(upstream.length, 3);
assert.equal(upstream[2].key, 'second-test-key');

const unconfiguredStatus = await post({action: 'key-status'}, 'unconfigured-token');
assert.equal(unconfiguredStatus.status, 200);
assert.deepEqual(await unconfiguredStatus.json(), {configured: false});
const beforeDenied = upstream.length;
const notAllowed = await post({action: 'card', word: 'test', lang: 'en'}, 'unconfigured-token');
assert.equal(notAllowed.status, 403);
assert.equal(upstream.length, beforeDenied, 'an unconfigured user must not call Gemini');

const rejected = await post({action: 'card', word: 'resilient', lang: 'en'}, 'invalid-token');
assert.equal(rejected.status, 401);
assert.equal(upstream.length, beforeDenied);

const beforeInvalidShape = upstream.length;
const arrayLanguage = await post({action: 'card', word: 'resilient', lang: ['en']});
assert.equal(arrayLanguage.status, 400, 'language must be a string, not a coercible array');
const arrayLevel = await post({action: 'extract', text: 'She is resilient.', lang: 'en', minLevel: ['B1']});
assert.equal(arrayLevel.status, 400, 'minimum level must be a string, not a coercible array');
assert.equal(upstream.length, beforeInvalidShape, 'invalid JSON field types must not call Gemini');

respondText({...card, level: 'B2/C1'});
const invalidLevel = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(invalidLevel.status, 422);
assert.deepEqual(upstream.at(-1).body.response_format.schema.properties.level.enum,
  ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

respondText({...card, level: 'HSK3'});
const chinese = await post({action: 'card', word: '你好', lang: 'zh'});
assert.equal(chinese.status, 200);
assert.equal(upstream.at(-1).key, 'owner-test-key');
assert.deepEqual(upstream.at(-1).body.response_format.schema.properties.level.enum,
  ['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6']);

const secondKey = secrets.LEXI_GEMINI_KEY_2;
delete secrets.LEXI_GEMINI_KEY_2;
const callsBeforeMissingKey = upstream.length;
const secondIncomplete = await post({action: 'key-status'}, 'second-token');
assert.equal(secondIncomplete.status, 503, 'only the account with an incomplete slot should fail');
const secondRequest = await post({action: 'card', word: 'test', lang: 'en'}, 'second-token');
assert.equal(secondRequest.status, 503);
assert.equal(upstream.length, callsBeforeMissingKey, 'a missing personal key must not call Gemini');
respondText(card);
const ownerStillWorks = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(ownerStillWorks.status, 200, 'a missing key for user 2 must not disable user 1');
assert.equal(upstream.at(-1).key, 'owner-test-key');
secrets.LEXI_GEMINI_KEY_2 = secondKey;

const originalThirdUid = secrets.LEXI_GEMINI_UID_3;
const originalThirdKey = secrets.LEXI_GEMINI_KEY_3;
secrets.LEXI_GEMINI_UID_3 = 'second-user';
secrets.LEXI_GEMINI_KEY_3 = 'third-test-key';
const beforeDuplicateUid = upstream.length;
const duplicateUid = await post({action: 'card', word: 'test', lang: 'en'}, 'second-token');
assert.equal(duplicateUid.status, 503, 'duplicate user slots must fail closed');
assert.equal(upstream.length, beforeDuplicateUid);
const ownerWithOtherUidConflict = await post({action: 'key-status'});
assert.equal(ownerWithOtherUidConflict.status, 200, 'a duplicate slot for user 2 must not block user 1');
secrets.LEXI_GEMINI_UID_3 = originalThirdUid;
secrets.LEXI_GEMINI_KEY_3 = originalThirdKey;

secrets.LEXI_GEMINI_UID_3 = 'third-user';
secrets.LEXI_GEMINI_KEY_3 = 'second-test-key';
const duplicateKey = await post({action: 'key-status'}, 'second-token');
assert.equal(duplicateKey.status, 503, 'one Gemini key cannot be assigned to multiple slots');
const ownerWithOtherKeyConflict = await post({action: 'key-status'});
assert.equal(ownerWithOtherKeyConflict.status, 200, 'a duplicate key assigned elsewhere must not block user 1');
delete secrets.LEXI_GEMINI_UID_3;
delete secrets.LEXI_GEMINI_KEY_3;

secrets.LEXI_GEMINI_UID_3 = 'third-user';
secrets.LEXI_GEMINI_KEY_3 = 'legacy-test-key';
const duplicateLegacyKey = await post({action: 'key-status'}, 'third-token');
assert.equal(duplicateLegacyKey.status, 503, 'the legacy key cannot be assigned to a different UID');
const ownerStatusAfterLegacyConflict = await post({action: 'key-status'});
assert.equal(ownerStatusAfterLegacyConflict.status, 200, 'a user with their own replacement key is unaffected by a stale legacy key conflict');
delete secrets.LEXI_GEMINI_UID_3;
delete secrets.LEXI_GEMINI_KEY_3;

secrets.LEXI_GEMINI_UID_3 = 'third-user';
const incompleteSlot = await post({action: 'key-status'}, 'third-token');
assert.equal(incompleteSlot.status, 503, 'the affected incomplete slot must fail closed');
const ownerWithOtherIncompleteSlot = await post({action: 'key-status'});
assert.equal(ownerWithOtherIncompleteSlot.status, 200, 'an unrelated incomplete slot must not block user 1');
delete secrets.LEXI_GEMINI_UID_3;

const slotUid = secrets.LEXI_GEMINI_UID_1;
const slotKey = secrets.LEXI_GEMINI_KEY_1;
delete secrets.LEXI_GEMINI_UID_1;
delete secrets.LEXI_GEMINI_KEY_1;
secrets.LEXI_GEMINI_UID_3 = 'third-user';
secrets.LEXI_GEMINI_KEY_3 = 'legacy-test-key';
const legacyCollisionOwner = await post({action: 'key-status'});
assert.equal(legacyCollisionOwner.status, 503, 'the legacy fallback owner must fail closed if the legacy key is assigned elsewhere');
const legacyCollisionTarget = await post({action: 'key-status'}, 'third-token');
assert.equal(legacyCollisionTarget.status, 503, 'the other account cannot reuse the legacy key');
delete secrets.LEXI_GEMINI_UID_3;
delete secrets.LEXI_GEMINI_KEY_3;
respondText(card);
const legacyOwner = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(legacyOwner.status, 200, 'the existing owner stays online during migration');
assert.equal(upstream.at(-1).key, 'legacy-test-key');
const legacyUnknown = await post({action: 'card', word: 'test', lang: 'en'}, 'unconfigured-token');
assert.equal(legacyUnknown.status, 403, 'the old key must not be used by another account');
secrets.LEXI_GEMINI_UID_1 = slotUid;
secrets.LEXI_GEMINI_KEY_1 = slotKey;
