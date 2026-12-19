import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const app = readFileSync(fileURLToPath(new URL('../lexi-v1/app.js', import.meta.url)), 'utf8');

test('the dictionary puts search first and offers editing from both the list and detail view', () => {
  const start = app.indexOf('function dict()');
  const end = app.indexOf('function wordList()', start);
  const dictionary = app.slice(start, end);
  const search = dictionary.indexOf('Tìm từ đã nhập');
  const firstImport = dictionary.indexOf('<section class="card bulk-entry"');
  assert.ok(search >= 0 && search < firstImport, 'search should be visible before the import forms');
  assert.match(app, /data-action="edit" data-id="\$\{c\.id\}"/);
  assert.match(app, /case 'edit':\{/);
  assert.match(app, /mountCardEditor\(root,card/);
  assert.match(app, /await save\(\[updated\],scope\)/);
});

test('the app disables hidden PostgREST retries before opening the Supabase session', () => {
  assert.match(app, /createLexiSupabaseClient\(createClient,cfg\.supabaseUrl,cfg\.supabaseKey\)/);
});
