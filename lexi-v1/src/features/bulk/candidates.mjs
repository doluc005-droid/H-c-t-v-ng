export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const MAX_TEXT = 48000;
export const CHUNK_SIZE = 6000;
export const MAX_PER_CHUNK = 30;

const FIELDS = ['ipa', 'pos', 'meaning', 'definition', 'example', 'translation'];

export function canonical(value) {
  return String(value ?? '').normalize('NFC').toLowerCase()
    .replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ');
}

export function containsSurface(text, surface) {
  const normalized = canonical(surface);
  if (!normalized) return false;
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?:$|[^a-z0-9])', 'i')
    .test(canonical(text));
}

export function splitText(text, size = CHUNK_SIZE) {
  let remaining = text.trim();
  const chunks = [];
  while (remaining.length > size) {
    let cut = Math.max(remaining.lastIndexOf('\n', size), remaining.lastIndexOf('. ', size - 1) + 1);
    if (cut < size * 0.55) cut = remaining.lastIndexOf(' ', size);
    if (cut < 1) cut = size;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export function filterCandidates(rows, text, minimum, known) {
  const seen = new Set(known.map(canonical));
  const accepted = [];
  let duplicates = 0;
  let rejected = 0;

  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row.word !== 'string' || typeof row.surface !== 'string' ||
        !LEVELS.includes(row.level) || LEVELS.indexOf(row.level) < LEVELS.indexOf(minimum) ||
        !FIELDS.every(field => typeof row[field] === 'string' && row[field].trim() && row[field].length <= 500)) {
      rejected++;
      continue;
    }
    const word = canonical(row.word);
    const surface = canonical(row.surface);
    if (!word || word.length > 120 || !surface || surface.length > 120 || !containsSurface(text, surface)) {
      rejected++;
      continue;
    }
    if (seen.has(word) || seen.has(surface)) {
      duplicates++;
      continue;
    }
    seen.add(word);
    seen.add(surface);
    accepted.push({...Object.fromEntries(FIELDS.map(field => [field, row[field].trim()])), word, surface, level: row.level, lang: 'en'});
  }
  return {accepted, duplicates, rejected};
}
