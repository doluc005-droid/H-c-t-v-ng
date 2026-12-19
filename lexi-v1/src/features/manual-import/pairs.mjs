import {normalizeWord} from '../../domain/cards.mjs';

const MAX_TEXT = 48000;
const MAX_ROWS = 200;
const MAX_WORD = 120;
const MAX_MEANING = 500;
const DELIMITERS = ['auto', 'tab', 'comma', 'dash'];

function firstDash(value) {
  return /\s+[-–—]\s+/.exec(value);
}

function splitFields(value, fieldSeparator) {
  const tab = value.indexOf('\t');
  const comma = value.indexOf(',');
  const dash = firstDash(value);
  let index = -1;
  let length = 0;

  if (fieldSeparator === 'tab') {
    if (tab >= 0) { index = tab; length = 1; }
  } else if (fieldSeparator === 'comma') {
    if (comma >= 0) { index = comma; length = 1; }
  } else if (fieldSeparator === 'dash') {
    if (dash) { index = dash.index; length = dash[0].length; }
  } else if (tab >= 0) {
    index = tab;
    length = 1;
  } else {
    const candidates = [
      comma >= 0 ? {index: comma, length: 1} : null,
      dash ? {index: dash.index, length: dash[0].length} : null
    ].filter(Boolean).sort((a, b) => a.index - b.index);
    if (candidates.length) ({index, length} = candidates[0]);
  }

  return index < 0 ? null : [value.slice(0, index), value.slice(index + length)];
}

export function parsePairs(input, {
  lang,
  fieldSeparator = 'auto',
  recordSeparator = 'newline',
  knownWords = []
} = {}) {
  const text = String(input ?? '').replace(/\r\n?/g, '\n');
  if (!['en', 'zh'].includes(lang)) return {rows: [], error: 'Hãy chọn English hoặc 中文 trước khi dán.'};
  if (!DELIMITERS.includes(fieldSeparator)) return {rows: [], error: 'Dấu phân cách cột không hợp lệ.'};
  if (!['newline', 'newlineOrSemicolon'].includes(recordSeparator)) {
    return {rows: [], error: 'Cách tách dòng không hợp lệ.'};
  }
  if (text.length > MAX_TEXT) return {rows: [], error: 'Nội dung vượt giới hạn 48.000 ký tự.'};
  if (!text.trim()) return {rows: [], error: 'Hãy dán ít nhất một cặp từ và nghĩa.'};

  const records = [];
  for (const [lineIndex, rawLine] of text.split('\n').entries()) {
    const parts = recordSeparator === 'newlineOrSemicolon' ? rawLine.split(';') : [rawLine];
    let partNumber = 0;
    for (const rawPart of parts) {
      if (!rawPart.trim()) continue;
      records.push({line: lineIndex + 1, part: ++partNumber, raw: rawPart});
      if (records.length > MAX_ROWS) {
        return {rows: [], error: 'Danh sách vượt giới hạn 200 dòng khác rỗng.'};
      }
    }
  }

  if (!records.length) return {rows: [], error: 'Hãy dán ít nhất một cặp từ và nghĩa.'};

  const known = new Set(knownWords
    .filter(word => typeof word === 'string')
    .map(normalizeWord));
  const seen = new Set();
  const rows = records.map(({line, part, raw}) => {
    const fields = splitFields(raw, fieldSeparator);
    let word = '';
    let meaning = '';
    let reason = '';
    if (!fields) {
      reason = 'Thiếu dấu phân cách giữa từ và nghĩa.';
    } else {
      word = fields[0].trim();
      meaning = fields[1].trim();
      if (!word) reason = 'Thiếu từ ở đầu dòng.';
      else if (!meaning) reason = 'Thiếu nghĩa sau dấu phân cách.';
      else if (word.length > MAX_WORD) reason = 'Từ vượt giới hạn 120 ký tự.';
      else if (meaning.length > MAX_MEANING) reason = 'Nghĩa vượt giới hạn 500 ký tự.';
    }

    if (reason) return {line, part, word, meaning, status: 'invalid', reason};

    const normalized = normalizeWord(word);
    if (known.has(normalized)) {
      return {line, part, word, meaning, status: 'duplicateKnown', reason: 'Từ này đã có trong từ điển.'};
    }
    if (seen.has(normalized)) {
      return {line, part, word, meaning, status: 'duplicateInput', reason: 'Từ này đã xuất hiện ở dòng hợp lệ phía trên.'};
    }
    seen.add(normalized);
    return {line, part, word, meaning, status: 'ready', reason: ''};
  });

  return {rows, error: null};
}
