import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const app = readFileSync(fileURLToPath(new URL('../lexi-v1/app.js', import.meta.url)), 'utf8');

function appFunction(name) {
  const start = app.search(new RegExp(`(?:^|\\n)(?:async )?function ${name}\\(`));
  assert.notEqual(start, -1, `Expected ${name} to exist in app.js`);
  const opening = app.indexOf('{', app.indexOf(')', start));
  let depth = 0;
  for (let i = opening; i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`Unclosed function ${name}`);
}

function bindFunctions(names, state) {
  const source = names.map(appFunction).join('\n');
  return new Function('state', `with (state) { ${source}; return {${names.join(',')}}; }`)(state);
}

test('switching accounts clears old cards and ignores a stale account load', async () => {
  const pending = new Map();
  const state = {
    user: {id: 'account-a'}, cards: [{word: 'A'}], queue: ['a'], cursor: 1, revealed: true,
    geminiStatus: 'ready', geminiStatusOwner: 'account-a', geminiStatusMessage: '', geminiStatusRequest: 0,
    accountGeneration: 0, accountLoading: false, accountLoadError: '', accountLoadPromise: Promise.resolve(),
    vocabRevision: 0, wordImport: null, wordImportOwner: null, englishImport: null, englishImportOwner: null, textRunner: null, textRunnerOwner: null,
    bulkView: null, pairsView: null, editorView: null, swipe: null,
    audioCache: {}, audioCacheOwner: 'account-a', cloud: true, tab: 'settings', renderCount: 0,
    render: () => { state.renderCount++; },
    db: {auth: {getSession: async () => ({data: {session: {user: state.user}}, error: null})}},
    getVocabStore() {
      const owner = state.user.id;
      return {list: () => new Promise(resolve => pending.set(owner, resolve))};
    }
  };
  const {changeAccount} = bindFunctions(['load', 'changeAccount'], state);

  const loadB = changeAccount({id: 'account-b'});
  assert.equal(state.user.id, 'account-b');
  assert.deepEqual(state.cards, []);
  assert.equal(state.geminiStatus, 'idle');
  assert.equal(state.accountLoading, true);

  await Promise.resolve();
  const loadC = changeAccount({id: 'account-c'});
  await Promise.resolve();
  pending.get('account-b')([{word: 'B'}]);
  await loadB;
  assert.deepEqual(state.cards, []);

  pending.get('account-c')([{word: 'C'}]);
  await loadC;
  assert.equal(state.user.id, 'account-c');
  assert.deepEqual(state.cards, [{word: 'C'}]);
  assert.equal(state.accountLoading, false);
});

test('a session mismatch clears the old account even before its auth event is handled', async () => {
  const state = {
    user: {id: 'account-a'}, cards: [{word: 'A'}], queue: [], cursor: 0, revealed: false,
    geminiStatus: 'ready', geminiStatusOwner: 'account-a', geminiStatusMessage: '', geminiStatusRequest: 0,
    accountGeneration: 0, accountLoading: false, accountLoadError: '', accountLoadPromise: Promise.resolve(),
    vocabRevision: 0, wordImport: null, wordImportOwner: null, englishImport: null, englishImportOwner: null, textRunner: null, textRunnerOwner: null,
    bulkView: null, pairsView: null, editorView: null, swipe: null,
    audioCache: {}, audioCacheOwner: 'account-a', cloud: true, tab: 'today',
    render() {},
    db: {auth: {getSession: async () => ({data: {session: {user: {id: 'account-b'}}}, error: null})}},
    getVocabStore: () => ({list: async () => [{word: 'B'}]})
  };
  const {load} = bindFunctions(['load', 'changeAccount'], state);

  const loaded = await load();
  await state.accountLoadPromise;
  assert.equal(loaded, false);
  assert.equal(state.user.id, 'account-b');
  assert.deepEqual(state.cards, [{word: 'B'}]);
});

test('Gemini status refresh does not replace a password the user is typing', async () => {
  const status = {innerHTML: ''};
  const password = {value: 'password currently being typed'};
  let complete;
  const state = {
    cloud: true, user: {id: 'account-a'}, geminiStatus: 'idle', geminiStatusOwner: null,
    geminiStatusMessage: '', geminiStatusRequest: 0, tab: 'settings', esc: value => String(value),
    document: {getElementById: id => id === 'gemini-status' ? status : null},
    ai: () => new Promise(resolve => { complete = resolve; })
  };
  const {refreshGeminiStatus} = bindFunctions(
    ['geminiStatusView', 'updateGeminiStatusView', 'refreshGeminiStatus'], state
  );

  const refresh = refreshGeminiStatus();
  assert.equal(password.value, 'password currently being typed');
  complete({configured: true});
  await refresh;
  assert.equal(password.value, 'password currently being typed');
  assert.match(status.innerHTML, /AI cá nhân: Sẵn sàng/);
});

test('password change stops if the active session belongs to another account', async () => {
  let updates = 0;
  const state = {
    user: {id: 'account-a'},
    db: {auth: {
      getSession: async () => ({data: {session: {user: {id: 'account-b'}}}, error: null}),
      updateUser: async () => { updates++; return {data: {user: {id: 'account-b'}}, error: null}; }
    }},
    say() {}
  };
  const {updatePassword} = bindFunctions(['updatePassword'], state);
  const form = {dataset: {userId: 'account-a'}, reset() { throw new Error('Form should not reset'); }};

  await assert.rejects(
    updatePassword(form, {password: 'long-enough-password', confirmPassword: 'long-enough-password'}),
    /Tài khoản đăng nhập đã thay đổi/
  );
  assert.equal(updates, 0);
});

test('word import storage startup errors stay visible and do not break the dictionary', () => {
  const state = {
    cloud: true, user: {id: 'account-a'}, accountGeneration: 4, db: {}, cfg: {supabaseUrl: 'project'}, cards: [],
    englishImport: null, englishImportOwner: null, englishImportError: '', englishImportErrorOwner: null,
    wordImport: null, esc: value => String(value),
    captureAccountScope: () => ({owner: state.user, generation: state.accountGeneration}),
    createEnglishWordImport: () => { throw new Error('IndexedDB is unavailable'); },
    updateWordImportView() {},
  };
  const {getEnglishImport, wordImportView} = bindFunctions(['getEnglishImport', 'wordImportView'], state);

  assert.equal(getEnglishImport(), null);
  assert.match(wordImportView(), /IndexedDB is unavailable/);
  assert.equal(state.englishImportErrorOwner.generation, 4);
});

test('asynchronous word import startup errors are caught and shown', async () => {
  let disposed = false;
  let wordViewUpdates = 0;
  const importer = {start: () => Promise.reject(new Error('Could not open outbox')), dispose: () => { disposed = true; }};
  const state = {
    cloud: true, user: {id: 'account-a'}, accountGeneration: 5, db: {}, cfg: {supabaseUrl: 'project'}, cards: [],
    englishImport: null, englishImportOwner: null, englishImportError: '', englishImportErrorOwner: null,
    captureAccountScope: () => ({owner: state.user, generation: state.accountGeneration}),
    isCurrentAccount: scope => scope.generation === state.accountGeneration && scope.owner.id === state.user.id,
    createEnglishWordImport: () => importer,
    updateWordImportView: () => { wordViewUpdates++; }, updateDictionaryResults() {},
  };
  const {getEnglishImport} = bindFunctions(['getEnglishImport'], state);

  assert.equal(getEnglishImport(), importer);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(disposed, true);
  assert.equal(state.englishImport, null);
  assert.equal(state.englishImportError, 'Could not open outbox');
  assert.equal(wordViewUpdates, 1);
});
