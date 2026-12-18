const FIELDS = ['word', 'ipa', 'pos', 'meaning', 'definition', 'example', 'translation', 'level'];
const ORDER = ['word', 'ipa', 'pos', 'meaning', 'definition', 'example', 'translation', 'level'];

const normalizeLabel = value => String(value ?? '')
  .replace(/\*\*/g, '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/Đ/g, 'D')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

const labels = new Map();
const aliases = {
  word: ['word', 'vocabulary', 'vocab', 'term', 'headword', 'english word', 'chinese word', 'từ', 'từ mới', 'từ vựng', 'từ tiếng anh', 'từ tiếng trung'],
  ipa: ['ipa', 'ipa pinyin', 'pinyin', 'pronunciation', 'phonetic', 'phonetics', 'phiên âm', 'phát âm'],
  pos: ['pos', 'part of speech', 'word class', 'grammar', 'từ loại', 'từ loại (part of speech)'],
  meaning: ['meaning', 'vietnamese meaning', 'meaning in vietnamese', 'vi meaning', 'nghĩa', 'ý nghĩa', 'nghĩa tiếng việt', 'nghĩa tiếng việt nam', 'nghĩa tiếng việt (vietnamese meaning)'],
  definition: ['definition', 'english definition', 'định nghĩa'],
  example: ['example', 'example sentence', 'sentence', 'câu ví dụ', 'câu ví dụ (example)', 'ví dụ', 'ví dụ tiếng anh'],
  translation: ['translation', 'example translation', 'vietnamese translation', 'translation of example', 'dịch', 'dịch ví dụ', 'dịch câu ví dụ', 'bản dịch'],
  level: ['level', 'cefr', 'cefr level', 'hsk', 'hsk level', 'difficulty', 'cấp độ', 'cấp độ cefr', 'trình độ', 'trình độ cefr']
};

for (const [field, names] of Object.entries(aliases)) {
  for (const name of names) labels.set(normalizeLabel(name), field);
}

function parseLabeledPart(value) {
  const match = String(value ?? '').trim().match(/^(?:[-*•]\s*)?(.*?)\s*(?::|：|=|\t|\s+[-–—]\s+)\s*(.*)$/);
  if (!match) return null;
  const field = labels.get(normalizeLabel(match[1]));
  return field ? {field, value: match[2].trim()} : null;
}

export function parseManualPaste(input) {
  const fields = {};
  let currentField = null;

  function readPart(part) {
    const line = part.trim();
    if (!line) {
      currentField = null;
      return;
    }

    const labeled = parseLabeledPart(line);
    if (labeled) {
      currentField = labeled.field;
      if (labeled.value) {
        fields[currentField] = fields[currentField]
          ? `${fields[currentField]}\n${labeled.value}`
          : labeled.value;
      }
      return;
    }

    if (/^[^:：=]{1,40}\s*[:：=]/.test(line)) {
      currentField = null;
      return;
    }

    if (currentField) {
      fields[currentField] = fields[currentField]
        ? `${fields[currentField]}\n${line}`
        : line;
    }
  }

  for (const rawLine of String(input ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      currentField = null;
      continue;
    }

    const tabColumns = line.split('\t').map(value => value.trim());
    if (tabColumns.length > 2 && tabColumns.length % 2 === 0) {
      const pairs = [];
      for (let index = 0; index < tabColumns.length; index += 2) {
        const field = labels.get(normalizeLabel(tabColumns[index]));
        if (!field || !tabColumns[index + 1]) break;
        pairs.push([field, tabColumns[index + 1]]);
      }
      if (pairs.length === tabColumns.length / 2) {
        for (const [field, value] of pairs) {
          fields[field] = fields[field] ? `${fields[field]}\n${value}` : value;
        }
        currentField = null;
        continue;
      }
    }

    if (!/[;|]/.test(line) && (!line.includes('\t') || tabColumns.length === 2) && parseLabeledPart(line)) {
      readPart(line);
      continue;
    }

    const parts = line.split(/[;|]/).map(part => part.trim()).filter(Boolean);
    const labeledParts = parts.map(parseLabeledPart);
    if (parts.length > 1 && labeledParts.some(Boolean)) {
      for (const part of parts) readPart(part);
      continue;
    }

    if (line.includes('\t')) {
      if (tabColumns.length > 1 && tabColumns.length <= ORDER.length) {
        tabColumns.forEach((value, index) => {
          if (value) fields[ORDER[index]] = fields[ORDER[index]]
            ? `${fields[ORDER[index]]}\n${value}`
            : value;
        });
        currentField = null;
        continue;
      }
    }

    readPart(line);
  }

  return Object.fromEntries(FIELDS.filter(field => fields[field]).map(field => [field, fields[field].trim()]));
}
