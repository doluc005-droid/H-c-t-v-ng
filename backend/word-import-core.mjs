export const WORD_IMPORT_FIELDS = ['ipa', 'pos', 'meaning', 'definition', 'example', 'translation', 'level'];

export function normalizeEnglishWord(value) {
  return String(value ?? '').trim().normalize('NFC').toLowerCase();
}

export function isFullExampleSentence(value) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 500 || !/^[A-Z0-9“"'(/]/u.test(text)) return false;
  if (!/[.!?]["')\]]?$/u.test(text)) return false;
  const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
  return words.length >= 3;
}

export function isStudyReady(fields = {}) {
  return Boolean(String(fields.meaning ?? '').trim() && String(fields.ipa ?? '').trim() &&
    isFullExampleSentence(fields.example));
}

export function mergeMissingFields(current = {}, generated = {}) {
  const result = {...current};
  for (const key of WORD_IMPORT_FIELDS) {
    if (!String(result[key] ?? '').trim() && String(generated[key] ?? '').trim()) {
      result[key] = String(generated[key]).trim();
    }
  }
  return result;
}

export function retryDelayMs(code, attempts, retryAfterMs = 0) {
  const retryable = new Set([
    'RATE_SHORT', 'RATE_UNKNOWN', 'QUOTA_DAILY', 'PROVIDER_BUSY', 'UPSTREAM_TIMEOUT',
    'EDGE_LIMIT', 'BOOT_ERROR', 'AI_RUNTIME', 'NETWORK_ERROR'
  ]);
  if (!retryable.has(code)) return null;
  if (code === 'QUOTA_DAILY' && !(retryAfterMs > 0)) return 12 * 60 * 60_000;
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(24 * 60 * 60_000, Math.max(1_000, retryAfterMs));
  }
  return [15_000, 60_000, 300_000, 900_000, 3_600_000][Math.min(4, Math.max(0, attempts - 1))];
}

export function normalizeWorkerError(error) {
  const message = String(error?.message || error || 'Không thể bổ sung nội dung.').replace(/\s+/gu, ' ').trim();
  return {code: String(error?.code || 'AI_RUNTIME').slice(0, 80), message: message.slice(0, 500)};
}
