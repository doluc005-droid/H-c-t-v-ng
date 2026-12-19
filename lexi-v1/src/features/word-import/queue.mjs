import {createCard, normalizeWord} from '../../domain/cards.mjs';

const FIELDS = ['ipa', 'pos', 'meaning', 'definition', 'example', 'translation'];
const ENGLISH_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const CHINESE_LEVELS = ['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6'];

export function createWordImportQueue({hasWord, generate, insert, onChange}) {
  const rows = [];
  let active = false;
  let paused = false;
  let wait = null;
  let disposed = false;
  let controller = null;

  function snapshot() {
    return {
      paused,
      wait,
      rows: rows.map(({id, word, lang, status, slow, error, card}) =>
        ({id, word, lang, status, slow, error, cardReady: Boolean(card)}))
    };
  }

  function enqueue({word, lang}) {
    const cleanWord = String(word ?? '').trim();
    if (!cleanWord || cleanWord.length > 120 || !['en', 'zh'].includes(lang)) {
      return {accepted: false, reason: 'invalid'};
    }
    if (hasWord({word: cleanWord, lang})) return {accepted: false, reason: 'known'};
    const key = normalizeWord(cleanWord);
    if (rows.some(row => row.lang === lang && normalizeWord(row.word) === key &&
      !['saved', 'duplicate'].includes(row.status))) {
      return {accepted: false, reason: 'pending'};
    }

    const id = crypto.randomUUID();
    rows.push({id, word: cleanWord, lang, status: 'queued', slow: false, error: '', card: null});
    onChange();
    void process();
    return {accepted: true, id};
  }

  function retry(id) {
    const row = rows.find(item => item.id === id);
    if (disposed || row?.status !== 'error') return false;
    row.status = 'queued';
    row.error = '';
    row.slow = false;
    rows.splice(rows.indexOf(row), 1);
    rows.unshift(row);
    paused = false;
    wait = null;
    onChange();
    void process();
    return true;
  }

  async function process() {
    if (active || paused || disposed) return;
    active = true;
    try {
      while (!paused && !disposed) {
        const row = rows.find(item => item.status === 'queued');
        if (!row) break;
        let slowTimer;
        try {
          if (!row.card) {
            if (hasWord(row)) {
              row.status = 'duplicate';
              onChange();
              continue;
            }
            row.status = 'generating';
            onChange();
            controller = new AbortController();
            slowTimer = setTimeout(() => {
              if (!disposed && row.status === 'generating') {
                row.slow = true;
                onChange();
              }
            }, 10000);
            const fields = await generate({word: row.word, lang: row.lang},
              {signal: controller.signal, onWait: info => { wait = info; onChange(); }});
            if (disposed) return;
            wait = null;
            const levels = row.lang === 'en' ? ENGLISH_LEVELS : CHINESE_LEVELS;
            if (!fields || !FIELDS.every(field =>
              typeof fields[field] === 'string' && fields[field].trim()) ||
              !levels.includes(fields.level)) {
              throw new Error('Gemini trả về thẻ chưa đủ thông tin. Hãy thử lại.');
            }
            row.card = createCard({...fields, word: row.word, lang: row.lang}, () => row.id);
          }
          clearTimeout(slowTimer);
          controller = null;
          row.status = 'saving';
          onChange();
          const result = await insert(row.card);
          if (disposed) return;
          row.status = result;
          onChange();
        } catch (error) {
          if (disposed) return;
          row.status = 'error';
          row.error = error.message || String(error);
          wait = null;
          if ([401, 403, 429].includes(error.status) || [
            'AUTH_SESSION', 'AI_ACCESS', 'AI_KEY_INVALID', 'AI_BILLING', 'AI_CONFIG',
            'RATE_SHORT', 'RATE_UNKNOWN', 'QUOTA_DAILY', 'PROVIDER_BUSY',
            'UPSTREAM_TIMEOUT', 'EDGE_LIMIT', 'BOOT_ERROR'
          ].includes(error.code)) paused = true;
          onChange();
        } finally {
          clearTimeout(slowTimer);
          controller = null;
        }
      }
    } finally {
      active = false;
    }
  }

  function dispose() {
    disposed = true;
    controller?.abort();
    rows.length = 0;
  }

  return {enqueue, retry, snapshot, dispose};
}
