import assert from 'node:assert/strict';
import test from 'node:test';
import {resolveGeminiKeysForUser} from '../backend/gemini-key-access.mjs';

const resolver = secrets => resolveGeminiKeysForUser(name => secrets[name], 'owner');

test('selects only the key and backup assigned to the requested account', () => {
  assert.deepEqual(resolver({
    LEXI_GEMINI_UID_1: 'owner', LEXI_GEMINI_KEY_1: 'owner-key', LEXI_GEMINI_KEY_1_BACKUP: 'owner-backup',
    LEXI_GEMINI_UID_2: 'other', LEXI_GEMINI_KEY_2: 'other-key'
  }), {kind: 'configured', keys: ['owner-key', 'owner-backup']});
});

test('rejects missing or cross-account key assignments', () => {
  assert.deepEqual(resolver({LEXI_GEMINI_UID_1: 'owner'}), {kind: 'misconfigured'});
  assert.deepEqual(resolver({LEXI_GEMINI_UID_2: 'other', LEXI_GEMINI_KEY_2: 'other-key'}), {kind: 'missing'});
  assert.deepEqual(resolver({
    LEXI_GEMINI_UID_1: 'owner', LEXI_GEMINI_KEY_1: 'shared',
    LEXI_GEMINI_UID_2: 'other', LEXI_GEMINI_KEY_2: 'shared'
  }), {kind: 'misconfigured'});
});

test('keeps the legacy key bound to the legacy account only', () => {
  assert.deepEqual(resolveGeminiKeysForUser(name => ({ALLOWED_USER_ID: 'owner', GEMINI_API_KEY: 'legacy'})[name], 'owner'),
    {kind: 'configured', keys: ['legacy']});
  assert.deepEqual(resolveGeminiKeysForUser(name => ({ALLOWED_USER_ID: 'other', GEMINI_API_KEY: 'legacy'})[name], 'owner'),
    {kind: 'missing'});
});
