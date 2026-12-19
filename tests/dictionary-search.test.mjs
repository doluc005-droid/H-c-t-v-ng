import assert from 'node:assert/strict';
import test from 'node:test';
import {searchCards} from '../lexi-v1/src/features/dictionary/search.mjs';

const cards = [
  {id: '1', word: 'Disparity', meaning: 'sự chênh lệch', lang: 'en'},
  {id: '2', word: '差异', meaning: 'sự khác biệt', lang: 'zh'},
  {id: '3', word: 'reliable', meaning: 'đáng tin cậy', lang: 'en'}
];

test('search matches saved words and Vietnamese meanings case-insensitively', () => {
  assert.deepEqual(searchCards(cards, 'disparity').map(card => card.id), ['1']);
  assert.deepEqual(searchCards(cards, 'ĐÁNG TIN CẬY').map(card => card.id), ['3']);
});

test('search respects the selected language and can show the complete dictionary', () => {
  assert.deepEqual(searchCards(cards, '', 'en').map(card => card.id), ['1', '3']);
  assert.deepEqual(searchCards(cards, 'sự', 'all').map(card => card.id), ['1', '2']);
  assert.deepEqual(searchCards(cards, '', 'zh').map(card => card.id), ['2']);
  assert.deepEqual(searchCards(cards).map(card => card.id), ['1', '2', '3']);
});
