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
    const request = {body: JSON.parse(options.body), key: options.headers['x-goog-api-key'], signal: options.signal};
    upstream.push(request);
    const response = responses.shift();
    if (typeof response === 'function') return response(options, request);
    if (response?.httpResponse) {
      const {status, body, headers = {}} = response.httpResponse;
      return {ok: status >= 200 && status < 300, status, headers: new Headers(headers), text: async () => body};
    }
    return {ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(response)};
  },
  Headers,
  AbortController,
  setTimeout: (callback, delay, ...args) => setTimeout(callback, runtime.fastTimers ? Math.min(delay, 25) : delay, ...args),
  clearTimeout: timer => clearTimeout(timer),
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

function respondError(status, body = '', headers = {}) {
  responses.push({httpResponse: {status, body: typeof body === 'string' ? body : JSON.stringify(body), headers}});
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

secrets.LEXI_GEMINI_KEY_1_BACKUP = 'backup-test-key';
const beforeBackup = upstream.length;
respondError(401, {error: {code: 401, status: 'UNAUTHENTICATED', message: 'API key not valid'}});
respondText(card);
const backupSuccess = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(backupSuccess.status, 200);
assert.deepEqual(upstream.slice(beforeBackup).map(request => request.key), ['owner-test-key', 'backup-test-key']);
respondText(card);
await post({action: 'card', word: 'steady', lang: 'en'});
assert.equal(upstream.at(-1).key, 'backup-test-key', 'a working backup is preferred briefly for this user and action');
delete secrets.LEXI_GEMINI_KEY_1_BACKUP;
respondText(card);
await post({action: 'card', word: 'steady', lang: 'en'});
assert.equal(upstream.at(-1).key, 'owner-test-key', 'a removed backup must be dropped from the worker memo');

secrets.GEMINI_TEXT_MODEL = 'gemini-3.8-flash';
secrets.GEMINI_TEXT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const beforeModelFallback = upstream.length;
respondError(503, {error: {code: 503, status: 'UNAVAILABLE', message: 'Temporarily overloaded'}});
respondText(card);
const modelFallback = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(modelFallback.status, 200);
assert.deepEqual(upstream.slice(beforeModelFallback).map(request => request.body.model), ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
const beforeHtmlFallback = upstream.length;
respondError(503, '<html>temporarily unavailable</html>');
respondText(card);
const htmlFallback = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(htmlFallback.status, 200, 'a non-JSON provider error still falls back by its HTTP status');
assert.deepEqual(upstream.slice(beforeHtmlFallback).map(request => request.body.model), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
respondText(card);
await post({action: 'card', word: 'steady', lang: 'en'});
assert.equal(upstream.at(-1).body.model, 'gemini-3.8-flash', 'the successful recovered model is preferred briefly');
const beforeMissingModel = upstream.length;
respondError(404, {error: {code: 404, status: 'NOT_FOUND', message: 'model not found'}});
respondText(card);
const recoveredModel = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(recoveredModel.status, 200);
assert.deepEqual(upstream.slice(beforeMissingModel).map(request => request.body.model), ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
delete secrets.GEMINI_TEXT_FALLBACK_MODEL;
respondText(card);
await post({action: 'card', word: 'steady', lang: 'en'});
assert.equal(upstream.at(-1).body.model, 'gemini-3.8-flash', 'a removed fallback model must be dropped from the memo');

secrets.LEXI_GEMINI_KEY_1_BACKUP = 'backup-test-key';
secrets.GEMINI_TEXT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const beforeRateLimit = upstream.length;
respondError(429, {error: {code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Requests per minute quota', details: [
  {'@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '18s'}
]}}, {'Retry-After': '12'});
const limited = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(limited.status, 429);
const limitedBody = await limited.json();
assert.equal(limitedBody.code, 'RATE_SHORT');
assert.ok(limitedBody.retryAfterMs >= 18000, 'RetryInfo and Retry-After use the later valid delay');
assert.equal(limited.headers.get('retry-after'), '18');
assert.match(limited.headers.get('access-control-expose-headers'), /Retry-After/i);
assert.equal(upstream.length, beforeRateLimit + 1, '429 must not rotate a key or model');
respondError(429, {error: {code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Daily request limit exceeded'}});
const dailyLimit = await post({action: 'card', word: 'resilient', lang: 'en'});
const dailyBody = await dailyLimit.json();
assert.equal(dailyBody.code, 'QUOTA_DAILY');
assert.ok(dailyBody.retryAfterMs > 60000, 'daily quota waits for Pacific midnight');
const beforeBothModelsFail = upstream.length;
respondError(503, '<html>busy</html>', {'Retry-After': '2'});
respondError(503, '<html>still busy</html>', {'Retry-After': '9'});
const bothModelsBusy = await post({action: 'card', word: 'resilient', lang: 'en'});
assert.equal(bothModelsBusy.status, 503);
const busyBody = await bothModelsBusy.json();
assert.equal(busyBody.code, 'PROVIDER_BUSY');
assert.ok(busyBody.retryAfterMs >= 9000);
assert.equal(bothModelsBusy.headers.get('retry-after'), '9');
assert.equal(upstream.length, beforeBothModelsFail + 2, 'only the configured primary and fallback models are tried');

secrets.LEXI_GEMINI_KEY_1_BACKUP = 'second-test-key';
const beforeBackupConflict = upstream.length;
const backupConflict = await post({action: 'key-status'});
assert.equal(backupConflict.status, 503, 'a backup key assigned to another UID fails closed');
assert.equal(upstream.length, beforeBackupConflict, 'key status and configuration errors never call Google');
delete secrets.LEXI_GEMINI_KEY_1_BACKUP;
delete secrets.GEMINI_TEXT_FALLBACK_MODEL;

runtime.fastTimers = true;
secrets.GEMINI_TEXT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
responses.push((_options, request) => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  text: () => new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new Error('body aborted')), {once: true}))
}));
const beforeDeadline = upstream.length;
const timedOut = await post({action: 'card', word: 'resilient', lang: 'en'});
runtime.fastTimers = false;
assert.equal(timedOut.status, 504);
assert.equal((await timedOut.json()).code, 'UPSTREAM_TIMEOUT');
assert.equal(upstream.length, beforeDeadline + 1, 'a timeout while reading the body must not start a fallback request');
