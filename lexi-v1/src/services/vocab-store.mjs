import {normalizeWord} from '../domain/cards.mjs';

const STORAGE_KEY = 'lexi-v1-cards';

export function createVocabStore({storage, db, getUser, seed = [], createCard, requestTimeoutMs = 20_000, timeoutSignal}) {
  const cloud = Boolean(db);

  function withTimeout(query) {
    if (!requestTimeoutMs || typeof query?.abortSignal !== 'function') return query;
    const signal = timeoutSignal
      ? timeoutSignal(requestTimeoutMs)
      : typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(requestTimeoutMs)
        : (() => {
          const controller = new AbortController();
          setTimeout(() => controller.abort(), requestTimeoutMs);
          return controller.signal;
          })();
    return query.abortSignal(signal);
  }

  async function execute(query, operation) {
    try {
      const result = await withTimeout(query);
      if (result?.error) throw result.error;
      return result;
    } catch (error) {
      throw requestError(error, operation);
    }
  }

  function requestError(error, operation) {
    const message = String(error?.message || error?.cause?.message || '');
    const name = error?.name || error?.cause?.name;
    if (name === 'AbortError' || name === 'TimeoutError' || /timed?\s*out|timeout|aborted/i.test(message)) {
      return Object.assign(
        new Error(`${operation} quá thời gian chờ. Kết quả có thể chưa được xác nhận; hãy tra từ trong kho trước khi thử lại.`, {cause: error}),
        {code: 'DB_TIMEOUT'}
      );
    }
    return error;
  }

  async function list() {
    if (!cloud) {
      const saved = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
      if (saved) return saved;
      const initial = seed.map(createCard);
      await writeLocal(initial);
      return initial;
    }

    const user = getUser();
    if (!user) throw new Error('Cần đăng nhập để tải từ vựng.');

    const cards = [];
    for (let offset = 0; ; offset += 500) {
      const {data} = await execute(db.from('vocab')
        .select('id,data')
        .eq('user_id', user.id)
        .order('id')
        .range(offset, offset + 499), 'Tải từ');
      cards.push(...data.map(row => ({...row.data, id: row.id})));
      if (data.length < 500) return cards;
    }
  }

  async function save(cards) {
    if (cloud) {
      if (!cards.length) return;
      const user = getUser();
      if (!user) throw new Error('Cần đăng nhập để lưu từ vựng.');
      const updatedAt = new Date().toISOString();
      const rows = cards.map(card => ({
        user_id: user.id,
        id: card.id,
        word: normalizeWord(card.word),
        lang: card.lang,
        data: card,
        updated_at: updatedAt
      }));
      await execute(db.from('vocab').upsert(rows, {onConflict: 'user_id,id'}), 'Lưu thay đổi');
      return;
    }

    const existing = JSON.parse(storage.getItem(STORAGE_KEY) || 'null') || seed.map(createCard);
    const byId = new Map(existing.map(card => [card.id, card]));
    for (const card of cards) byId.set(card.id, card);
    await writeLocal([...byId.values()]);
  }

  async function insertNew(cards) {
    if (!cards.length) return 0;
    if (cloud) {
      const user = getUser();
      if (!user) throw new Error('Cần đăng nhập để nhập từ vựng.');
      const updatedAt = new Date().toISOString();
      const rows = cards.map(card => ({
        user_id: user.id,
        id: card.id,
        word: normalizeWord(card.word),
        lang: card.lang,
        data: card,
        updated_at: updatedAt
      }));
      const {data} = await execute(db.from('vocab')
        .upsert(rows, {onConflict: 'user_id,lang,word', ignoreDuplicates: true})
        .select('id'), 'Lưu từ mới');
      return data?.length || 0;
    }

    const existing = await list();
    const seen = new Set(existing.map(card => `${card.lang}:${normalizeWord(card.word)}`));
    const fresh = cards.filter(card => {
      const key = `${card.lang}:${normalizeWord(card.word)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    await save(fresh);
    return fresh.length;
  }

  async function findByWord(lang, word) {
    const normalized = normalizeWord(word);
    if (!cloud) {
      const cards = await list();
      return cards.find(card => card.lang === lang && normalizeWord(card.word) === normalized) || null;
    }

    const user = getUser();
    if (!user) throw new Error('Cần đăng nhập để tìm từ vựng.');
    const {data} = await execute(db.from('vocab')
      .select('id,data')
      .eq('user_id', user.id)
      .eq('lang', lang)
      .eq('word', normalized)
      .maybeSingle(), 'Tìm từ');
    return data ? {...data.data, id: data.id} : null;
  }

  async function remove(id) {
    if (cloud) {
      const user = getUser();
      if (!user) throw new Error('Cần đăng nhập để xóa từ vựng.');
      await execute(db.from('vocab').delete().eq('user_id', user.id).eq('id', id), 'Xóa từ');
      return;
    }

    const existing = await list();
    await writeLocal(existing.filter(card => card.id !== id));
  }

  async function writeLocal(cards) {
    storage.setItem(STORAGE_KEY, JSON.stringify(cards));
  }

  return {list, save, insertNew, findByWord, remove};
}
