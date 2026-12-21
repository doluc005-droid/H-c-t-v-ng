const DB_NAME = 'lexi-v1-word-import-outbox';
const DB_VERSION = 1;
const STORE = 'requests';
const normalize = value => String(value ?? '').trim().normalize('NFC').toLowerCase();

export function createIndexedDbWordOutbox({indexedDB = globalThis.indexedDB, name = DB_NAME} = {}) {
  if (!indexedDB) throw new Error('Trình duyệt không hỗ trợ lưu hàng chờ cục bộ.');
  let opening;

  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, {keyPath: 'key'});
          store.createIndex('ownerKey', 'ownerKey', {unique: false});
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error('Không mở được kho hàng chờ cục bộ.'));
      request.onblocked = () => reject(new Error('Kho hàng chờ đang được mở ở cửa sổ khác. Hãy tải lại trang.'));
    });
    return opening;
  }

  async function transaction(mode, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result;
      try { result = run(tx.objectStore(STORE)); }
      catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error || new Error('Không ghi được hàng chờ cục bộ.'));
      tx.onabort = () => reject(tx.error || new Error('Giao dịch hàng chờ cục bộ đã bị hủy.'));
    });
  }

  return {
    async put(row) { await transaction('readwrite', store => store.put(row)); },
    async list(projectKey, userId) {
      const ownerKey = `${projectKey}|${userId}`;
      return await transaction('readonly', store => store.index('ownerKey').getAll(ownerKey)) || [];
    },
    async remove(key) { await transaction('readwrite', store => store.delete(key)); }
  };
}

export function createEnglishWordImport({
  db, getUser, projectKey, outbox = createIndexedDbWordOutbox(), hasWord = () => false,
  onChange = () => {}, onCard = () => {}, pollMs = 3000,
  setTimer = globalThis.setInterval?.bind(globalThis), clearTimer = globalThis.clearInterval?.bind(globalThis)
}) {
  const serverRows = new Map();
  const localRows = new Map();
  const deliveredCards = new Set();
  let disposed = false;
  let started = false;
  let timer = null;
  let flushing = null;
  let restoring = null;
  let consecutiveSyncErrors = 0;
  let onlineListener;

  const owner = getUser();
  const ownerId = owner?.id;
  const ownerKey = `${projectKey}|${ownerId}`;
  if (!ownerId) throw new Error('Cần đăng nhập để lưu từ mới.');

  function current() {
    return !disposed && getUser()?.id === ownerId;
  }

  function keyFor(clientId) {
    return `${ownerKey}|${clientId}`;
  }

  function snapshot() {
    const pendingWords = new Set([...serverRows.values()]
      .filter(row => row.status !== 'cancelled')
      .map(row => `${row.lang || 'en'}:${row.word_key || normalize(row.word)}`));
    const local = [...localRows.values()].filter(row => !pendingWords.has(`en:${row.wordKey}`));
    return {
      rows: [...serverRows.values(), ...local].sort((a, b) =>
        String(b.created_at || b.createdAt || '').localeCompare(String(a.created_at || a.createdAt || ''))),
      syncing: Boolean(flushing),
      localCount: localRows.size
    };
  }

  async function readOutbox() {
    if (restoring) return restoring;
    restoring = (async () => {
      const saved = await outbox.list(projectKey, ownerId);
      if (!current()) return;
      for (const row of saved) localRows.set(row.clientId, row);
      onChange();
    })().finally(() => { restoring = null; });
    return restoring;
  }

  async function refresh() {
    if (!current()) return;
    try {
      const {data, error} = await db.from('word_imports')
        .select('id,client_id,lang,word,word_key,data,status,attempts,next_attempt_at,card_id,last_error_code,last_error,created_at,updated_at')
        .eq('user_id', ownerId)
        .order('created_at', {ascending: false})
        .limit(100);
      if (error) throw error;
      if (!current()) return;
      serverRows.clear();
      for (const row of data || []) serverRows.set(row.id, row);
      const cardIds = [...new Set((data || []).filter(row => row.card_id).map(row => row.card_id))]
        .filter(id => !deliveredCards.has(id));
      if (cardIds.length) {
        const cards = await db.from('vocab').select('id,data').eq('user_id', ownerId).in('id', cardIds);
        if (!cards.error && current()) {
          for (const row of cards.data || []) {
            if (deliveredCards.has(row.id)) continue;
            deliveredCards.add(row.id);
            onCard({...row.data, id: row.id});
          }
        }
      }
      onChange();
    } catch (error) {
      if (current()) {
        lastError = error?.message || String(error);
        onChange();
      }
    }
  }

  let lastError = '';

  async function capture(row) {
    const {data, error} = await db.rpc('capture_word_import', {
      p_client_id: row.clientId,
      p_word: row.word,
      p_lang: 'en'
    });
    if (error) throw error;
    return data;
  }

  async function flushOutbox() {
    if (flushing) return flushing;
    flushing = (async () => {
      await readOutbox();
      if (!current() || globalThis.navigator?.onLine === false) return;
      for (const row of [...localRows.values()]) {
        if (!current()) return;
        try {
          const result = await capture(row);
          if (!current()) return;
          await outbox.remove(row.key);
          localRows.delete(row.clientId);
          consecutiveSyncErrors = 0;
          lastError = '';
          const request = result?.request || (result?.request_id ? {
            id: result.request_id, client_id: row.clientId, lang: 'en', word: row.word,
            word_key: row.wordKey, data: result.data || {}, status: result.status,
            card_id: result.card_id, created_at: row.createdAt
          } : null);
          if (request) serverRows.set(request.id, request);
          if (result?.card && result?.card_id && !deliveredCards.has(result.card_id)) {
            deliveredCards.add(result.card_id);
            onCard({...result.card, id: result.card_id});
          }
          onChange();
        } catch (error) {
          consecutiveSyncErrors++;
          const local = localRows.get(row.clientId);
          if (local) local.error = error?.message || String(error);
          lastError = local?.error || 'Chưa đồng bộ được yêu cầu.';
          onChange();
          break;
        }
      }
      await refresh();
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function enqueue({word}) {
    const cleanWord = String(word ?? '').trim();
    const wordKey = normalize(cleanWord);
    if (!/^[\p{L}][\p{L}'’-]*$/u.test(cleanWord) || cleanWord.length > 120) {
      return {accepted: false, reason: 'invalid'};
    }
    if (hasWord({word: cleanWord, lang: 'en'})) return {accepted: false, reason: 'known'};
    if ([...serverRows.values(), ...localRows.values()].some(row =>
      row.status !== 'cancelled' && (row.word_key || row.wordKey || normalize(row.word)) === wordKey)) {
      return {accepted: false, reason: 'pending'};
    }
    const clientId = crypto.randomUUID();
    const row = {
      key: keyFor(clientId), ownerKey, projectKey, userId: ownerId, clientId, id: clientId,
      word: cleanWord, wordKey, lang: 'en', status: 'local', createdAt: new Date().toISOString(), error: ''
    };
    localRows.set(clientId, row);
    try { await outbox.put(row); }
    catch (error) { localRows.delete(clientId); onChange(); throw error; }
    if (!current()) return {accepted: false, reason: 'account-changed'};
    onChange();
    void flushOutbox();
    return {accepted: true, id: clientId};
  }

  async function manage(id, action, p_word = null, p_fields = {}) {
    const {data, error} = await db.rpc('manage_word_import', {
      p_import_id: id, p_action: action, p_word, p_fields
    });
    if (error) throw error;
    if (!current()) return data;
    if (data?.card && data?.card_id && !deliveredCards.has(data.card_id)) {
      deliveredCards.add(data.card_id);
      onCard({...data.card, id: data.card_id});
    }
    await refresh();
    return data;
  }

  async function retry(id) {
    if (localRows.has(id)) return flushOutbox();
    return manage(id, 'resume');
  }

  async function correctWord(id, word) {
    const local = localRows.get(id);
    if (!local) return manage(id, 'correct-word', word);
    const cleanWord = String(word ?? '').trim();
    if (!/^[\p{L}][\p{L}'’-]*$/u.test(cleanWord) || cleanWord.length > 120) {
      throw new Error('Hãy nhập một từ tiếng Anh hợp lệ.');
    }
    const updated = {...local, word: cleanWord, wordKey: normalize(cleanWord), error: ''};
    await outbox.put(updated);
    localRows.set(id, updated);
    onChange();
    void flushOutbox();
  }

  async function remove(id) {
    const local = localRows.get(id);
    if (local) {
      await outbox.remove(local.key);
      localRows.delete(id);
      onChange();
      return {status: 'cancelled'};
    }
    return manage(id, 'remove');
  }

  async function start() {
    if (disposed) return;
    await readOutbox();
    await Promise.all([refresh(), flushOutbox()]);
    if (started || !setTimer) return;
    started = true;
    timer = setTimer(() => {
      if (disposed || globalThis.document?.visibilityState === 'hidden') return;
      void flushOutbox();
      void refresh();
    }, Math.max(pollMs, Math.min(60_000, 3000 * 2 ** Math.min(4, consecutiveSyncErrors))));
    onlineListener = () => { void flushOutbox(); };
    globalThis.addEventListener?.('online', onlineListener);
  }

  function dispose() {
    disposed = true;
    if (timer !== null) clearTimer?.(timer);
    if (onlineListener) globalThis.removeEventListener?.('online', onlineListener);
    serverRows.clear();
    localRows.clear();
  }

  return {
    enqueue, refresh, start, flushOutbox, retry,
    correctWord,
    completeManually: (id, fields) => manage(id, 'complete-manually', fields.word, fields),
    remove,
    snapshot, dispose,
    get lastError() { return lastError; }
  };
}
