import {createReadStream} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {seed} from '../lexi-v1/src/data/seed.mjs';

export function normalizeWord(value) {
  return String(value ?? '').trim().normalize('NFC').toLowerCase();
}

export function isFullExampleSentence(value) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 500 || !/^[A-Z0-9“"'(/]/u.test(text)) return false;
  if (!/[.!?]["')\]]?$/u.test(text)) return false;
  const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
  return words.length >= 3;
}

function clean(value, max = 500) {
  return String(value ?? '').replace(/\s+/gu, ' ').trim().slice(0, max);
}

function preferredIpa(sounds = []) {
  const candidates = sounds.filter(sound => typeof sound?.ipa === 'string' && sound.ipa.trim());
  const selected = candidates.find(sound => (sound.tags || []).some(tag => /^(us|general american)$/iu.test(tag))) ||
    candidates.find(sound => (sound.tags || []).some(tag => /^(uk|rp|received pronunciation)$/iu.test(tag))) ||
    candidates[0];
  return clean(selected?.ipa, 120);
}

function senseCandidate(sense) {
  const meaning = clean(sense?.glosses?.find(gloss => clean(gloss)), 300);
  if (!meaning) return null;
  const example = (sense?.examples || []).find(item => isFullExampleSentence(item?.text));
  return {meaning, example: example ? clean(example.text) : '', translation: example ? clean(example.translation, 300) : ''};
}

export function extractLexiconEntry(entry, levelByWord = new Map()) {
  if (entry?.lang_code !== 'en' || typeof entry.word !== 'string') return null;
  const word = clean(entry.word, 120);
  const word_key = normalizeWord(word);
  if (!word_key || word_key.length > 120 || /\s/u.test(word_key)) return null;
  const senses = (entry.senses || []).map(senseCandidate).filter(Boolean);
  if (!senses.length) return null;
  senses.sort((a, b) => Number(Boolean(b.example)) - Number(Boolean(a.example)));
  const chosen = senses[0];
  return {
    word,
    word_key,
    ipa: preferredIpa(entry.sounds),
    pos: clean(entry.pos_title || entry.pos, 80),
    meaning: chosen.meaning,
    definition: '',
    example: chosen.example,
    translation: chosen.translation,
    level: levelByWord.get(word_key) || '',
    source_url: `https://vi.wiktionary.org/wiki/${encodeURIComponent(word.replaceAll(' ', '_'))}`,
    source_name: 'Wiktionary tiếng Việt',
    source_license: 'CC BY-SA 4.0; GFDL',
    source_attribution: 'Wiktionary contributors'
  };
}

function completeness(fields) {
  return Number(Boolean(fields.meaning)) * 2 + Number(Boolean(fields.ipa)) +
    Number(Boolean(fields.pos)) + Number(Boolean(fields.example)) * 4 +
    Number(Boolean(fields.translation));
}

export async function buildLexiconFromJsonl(inputPath, {seedCards = seed} = {}) {
  const levelByWord = new Map(seedCards.map(card => [normalizeWord(card.word), card.level || '']));
  const lexicon = new Map();
  const input = createReadStream(inputPath);
  const stream = inputPath.toLowerCase().endsWith('.gz') ? input.pipe(createGunzip()) : input;
  const lines = createInterface({input: stream, crlfDelay: Infinity});
  for await (const line of lines) {
    if (!line.trim()) continue;
    const entry = extractLexiconEntry(JSON.parse(line), levelByWord);
    if (!entry) continue;
    const previous = lexicon.get(entry.word_key);
    if (!previous || completeness(entry) > completeness(previous)) lexicon.set(entry.word_key, entry);
  }
  for (const card of seedCards) {
    const word = clean(card.word, 120);
    const word_key = normalizeWord(word);
    if (!word_key) continue;
    lexicon.set(word_key, {
      word, word_key, ipa: clean(card.ipa, 120), pos: clean(card.pos, 80),
      meaning: clean(card.meaning, 300), definition: clean(card.definition, 300),
      example: isFullExampleSentence(card.example) ? clean(card.example) : '',
      translation: isFullExampleSentence(card.example) ? clean(card.translation, 300) : '',
      level: clean(card.level, 20), source_url: '',
      source_name: 'Lexi · bộ từ mẫu tự biên soạn', source_license: 'Tự biên soạn', source_attribution: 'Lexi'
    });
  }
  return [...lexicon.values()].sort((a, b) => a.word_key.localeCompare(b.word_key));
}

export function toSqlBatch(rows) {
  const values = rows.map(row => `(${sqlString(row.word_key)}, ${sqlString(row.word)}, ${sqlJson({
    word: row.word, ipa: row.ipa, pos: row.pos, meaning: row.meaning,
    definition: row.definition, example: row.example, translation: row.translation, level: row.level
  })}, ${sqlJson({
    name: row.source_name, url: row.source_url,
    license: row.source_license, attribution: row.source_attribution,
    dumpDownloadedAt: '2026-12-21'
  })})`).join(',\n');
  return `insert into private.lexicon_en_vi (word_key, word, fields, source) values\n${values}\non conflict (word_key) do update set word = excluded.word, fields = excluded.fields, source = excluded.source, updated_at = now();\n`;
}

function sqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function sqlJson(value) {
  return `${sqlString(JSON.stringify(value))}::jsonb`;
}

async function writeBuild(inputPath, outputPath) {
  const rows = await buildLexiconFromJsonl(inputPath);
  const payload = rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  const {writeFile} = await import('node:fs/promises');
  await writeFile(outputPath, payload, 'utf8');
  const withMeaning = rows.filter(row => row.meaning).length;
  const withReadyFields = rows.filter(row => row.meaning && row.ipa && row.example).length;
  process.stdout.write(`rows=${rows.length}\nwith_meaning=${withMeaning}\nready=${withReadyFields}\noutput_bytes=${Buffer.byteLength(payload)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    process.stderr.write('Usage: node tools/build-en-vi-lexicon.mjs <wiktextract.jsonl[.gz]> <output.jsonl>\n');
    process.exitCode = 2;
  } else {
    await writeBuild(inputPath, outputPath);
  }
}
