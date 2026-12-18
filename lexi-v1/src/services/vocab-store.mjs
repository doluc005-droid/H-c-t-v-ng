import {normalizeWord} from '../domain/cards.mjs';

const STORAGE_KEY = 'lexi-v1-cards';

export function createVocabStore({storage, db, getUser, seed = [], createCard}) {
  const cloud = Boolean(db);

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
      const {data, error} = await db.from('vocab')
        .select('id,data')
        .eq('user_id', user.id)
        .order('id')
        .range(offset, offset + 499);
      if (error) throw error;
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
      const {error} = await db.from('vocab').upsert(rows, {onConflict: 'user_id,id'});
      if (error) throw error;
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
      const {data, error} = await db.from('vocab')
        .upsert(rows, {onConflict: 'user_id,lang,word', ignoreDuplicates: true})
        .select('id');
      if (error) throw error;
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
    const {data, error} = await db.from('vocab')
      .select('id,data')
      .eq('user_id', user.id)
      .eq('lang', lang)
      .eq('word', normalized)
      .maybeSingle();
    if (error) throw error;
    return data ? {...data.data, id: data.id} : null;
  }

  async function remove(id) {
    if (cloud) {
      const user = getUser();
      if (!user) throw new Error('Cần đăng nhập để xóa từ vựng.');
      const {error} = await db.from('vocab').delete().eq('user_id', user.id).eq('id', id);
      if (error) throw error;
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
