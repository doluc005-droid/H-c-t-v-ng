import assert from 'node:assert/strict';
import test from 'node:test';
import {createLexiSupabaseClient} from '../lexi-v1/src/services/supabase-client.mjs';

test('the app disables transparent database retries so writes return to the safe save flow', () => {
  let args;
  const client = {name: 'supabase'};
  const result = createLexiSupabaseClient((...received) => {
    args = received;
    return client;
  }, 'https://project.supabase.co', 'public-key');

  assert.equal(result, client);
  assert.deepEqual(args, [
    'https://project.supabase.co',
    'public-key',
    {db: {retry: false}}
  ]);
});
