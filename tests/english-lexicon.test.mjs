import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {buildLexiconFromJsonl, extractLexiconEntry, isFullExampleSentence} from '../tools/build-en-vi-lexicon.mjs';

test('extracts Vietnamese meaning and American IPA from the requested English entry', () => {
  const entry = {
    word: 'reliable', lang_code: 'en', pos: 'adj', pos_title: 'Tính từ',
    senses: [{glosses: ['Đáng tin cậy.'], examples: [{text: 'We need a reliable supplier.', translation: 'Chúng tôi cần một nhà cung cấp đáng tin cậy.'}]}],
    sounds: [{ipa: 'rɪˈlaɪ.ə.bəl', tags: ['US']}, {ipa: 'rɪˈlaɪəbəl', tags: ['UK']}]
  };

  assert.deepEqual(extractLexiconEntry(entry), {
    word: 'reliable', word_key: 'reliable', ipa: 'rɪˈlaɪ.ə.bəl', pos: 'Tính từ',
    meaning: 'Đáng tin cậy.', definition: '', example: 'We need a reliable supplier.',
    translation: 'Chúng tôi cần một nhà cung cấp đáng tin cậy.', level: '',
    source_url: 'https://vi.wiktionary.org/wiki/reliable', source_name: 'Wiktionary tiếng Việt',
    source_license: 'CC BY-SA 4.0; GFDL', source_attribution: 'Wiktionary contributors'
  });
});

test('keeps a gloss but rejects a phrase as an example sentence', () => {
  const entry = {
    word: 'disparity', lang_code: 'en', pos_title: 'Danh từ',
    senses: [
      {glosses: ['Sự chênh lệch.'], examples: [{text: 'a disparity in years', translation: 'sự chênh lệch về tuổi tác'}]},
      {glosses: ['Một điều không tương ứng.']}
    ], sounds: []
  };

  const result = extractLexiconEntry(entry);
  assert.equal(result.meaning, 'Sự chênh lệch.');
  assert.equal(result.example, '');
  assert.equal(result.translation, '');
});

test('does not mix an example with the gloss of another sense', () => {
  const entry = {
    word: 'bank', lang_code: 'en', pos_title: 'Danh từ',
    senses: [
      {glosses: ['Bờ sông.']},
      {glosses: ['Nhà ngân hàng.'], examples: [{text: 'She deposited the money at the bank.', translation: 'Cô ấy gửi tiền tại ngân hàng.'}]}
    ], sounds: []
  };

  const result = extractLexiconEntry(entry);
  assert.equal(result.meaning, 'Nhà ngân hàng.');
  assert.equal(result.example, 'She deposited the money at the bank.');
});

test('rejects entries outside English and requires a complete sentence shape', () => {
  assert.equal(extractLexiconEntry({word: 'hola', lang_code: 'es', senses: []}), null);
  assert.equal(isFullExampleSentence('a reliable supplier'), false);
  assert.equal(isFullExampleSentence('This is a reliable supplier.'), true);
  assert.equal(isFullExampleSentence('I am ready.'), true);
});

test('uses the seed level only when the normalized word is in the existing seed set', () => {
  const entry = {word: ' reliable ', lang_code: 'en', pos_title: 'Tính từ', senses: [{glosses: ['Đáng tin cậy.']}], sounds: []};
  assert.equal(extractLexiconEntry(entry, new Map([['reliable', 'B1']])).level, 'B1');
  assert.equal(extractLexiconEntry(entry).level, '');
});

test('reuses complete self-authored seed cards before falling back to Wiktionary examples', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lexi-lexicon-test-'));
  const path = join(dir, 'fixture.jsonl');
  const seedCard = {
    word: 'reliable', ipa: '/rɪˈlaɪəbəl/', pos: 'adjective', meaning: 'đáng tin cậy',
    definition: 'able to be trusted', example: 'We need a reliable supplier.',
    translation: 'Chúng tôi cần một nhà cung cấp đáng tin cậy.', level: 'B1'
  };
  try {
    await writeFile(path, `${JSON.stringify({word: 'reliable', lang_code: 'en', pos_title: 'Tính từ', senses: [{glosses: ['Đáng tin cậy.']}], sounds: []})}\n`);
    const [row] = await buildLexiconFromJsonl(path, {seedCards: [seedCard]});
    assert.equal(row.meaning, seedCard.meaning);
    assert.equal(row.example, seedCard.example);
    assert.equal(row.source_name, 'Lexi · bộ từ mẫu tự biên soạn');
    assert.equal(row.source_url, '');
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});
