import assert from 'node:assert/strict';
import test from 'node:test';
import {parsePairs} from '../lexi-v1/src/features/manual-import/pairs.mjs';

test('parses the requested word-meaning formats and flags pasted duplicates', () => {
  const text = 'ubiquitous, có mặt ở khắp nơi\nUBIQUITOUS - nghĩa thứ hai\nwell-being - sức khỏe, sự an lành';
  const {rows, error} = parsePairs(text, {lang: 'en'});
  assert.equal(error, null);
  assert.deepEqual(rows.map(row => row.status), ['ready', 'duplicateInput', 'ready']);
  assert.equal(rows[0].meaning, 'có mặt ở khắp nơi');
  assert.equal(rows[2].word, 'well-being');
  assert.equal(rows[2].meaning, 'sức khỏe, sự an lành');
  assert.equal(rows[2].line, 3);
});

test('uses the first tab as separator for Chinese and preserves original line numbers', () => {
  const {rows} = parsePairs('\r\n你好\txin chào\r\n\r朋友\tngười bạn', {lang: 'zh'});
  assert.deepEqual(rows.map(row => [row.line, row.word, row.meaning, row.status]), [
    [2, '你好', 'xin chào', 'ready'],
    [4, '朋友', 'người bạn', 'ready']
  ]);
});

test('supports fixed delimiters and keeps semicolons inside meanings unless enabled', () => {
  const standard = parsePairs('look forward to, mong đợi; trông chờ', {lang: 'en'});
  assert.equal(standard.rows[0].meaning, 'mong đợi; trông chờ');
  const split = parsePairs('one, nghĩa một;two - nghĩa hai', {
    lang: 'en', recordSeparator: 'newlineOrSemicolon'
  });
  assert.deepEqual(split.rows.map(row => [row.word, row.meaning]), [
    ['one', 'nghĩa một'], ['two', 'nghĩa hai']
  ]);
  const commaWord = parsePairs('salt, pepper - gia vị', {lang: 'en', fieldSeparator: 'dash'});
  assert.equal(commaWord.rows[0].word, 'salt, pepper');
  assert.equal(commaWord.rows[0].meaning, 'gia vị');
});

test('marks missing fields, delimiters, and overlong values without consuming duplicate words', () => {
  const {rows} = parsePairs('\tmeaning\nvalid\nvalid - enough\n' +
    `${'x'.repeat(121)}, nghĩa\nok, ${'m'.repeat(501)}`, {lang: 'en'});
  assert.deepEqual(rows.map(row => row.status), ['invalid', 'invalid', 'ready', 'invalid', 'invalid']);
  assert.match(rows[0].reason, /từ/i);
  assert.match(rows[1].reason, /phân cách|nghĩa/i);
  assert.equal(rows[2].word, 'valid');
});

test('normalizes Unicode and case for known and within-paste duplicates', () => {
  const {rows} = parsePairs('Café, cà phê\ncafe\u0301, cà phê\nNovel, mới\nNOVEL, mới', {
    lang: 'en', knownWords: ['CAFE\u0301']
  });
  assert.deepEqual(rows.map(row => row.status), [
    'duplicateKnown', 'duplicateKnown', 'ready', 'duplicateInput'
  ]);
});

test('rejects whole blocks above character or record limits', () => {
  const tooLong = parsePairs('x'.repeat(48001), {lang: 'en'});
  assert.deepEqual(tooLong.rows, []);
  assert.match(tooLong.error, /48\.000/);
  const tooMany = parsePairs(Array.from({length: 201}, (_, i) => `w${i}, nghĩa`).join('\n'), {lang: 'en'});
  assert.deepEqual(tooMany.rows, []);
  assert.match(tooMany.error, /200/);
});

test('rejects invalid language and empty input', () => {
  assert.match(parsePairs('', {lang: 'en'}).error, /dán|nhập/i);
  assert.match(parsePairs('word, meaning', {lang: 'fr'}).error, /chọn English/i);
});
