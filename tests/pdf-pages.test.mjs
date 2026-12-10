import assert from 'node:assert/strict';
import * as documentReader from '../lexi-v1/src/features/bulk/read-document.mjs';

function page(text) {
  return {
    getTextContent: async () => ({items: text ? [{str: text, hasEOL: false}] : []}),
    cleanup() {}
  };
}

function pdf(...texts) {
  return {
    numPages: texts.length,
    getPage: async number => page(texts[number - 1])
  };
}

assert.equal(typeof documentReader.extractPdfPages, 'function');
const skipped = [];
const text = await documentReader.extractPdfPages(
  pdf('', 'A resilient learner.'),
  count => skipped.push(count)
);
assert.equal(text, 'A resilient learner. ');
assert.deepEqual(skipped, [1]);
await assert.rejects(
  documentReader.extractPdfPages(pdf('', '')),
  /PDF.*không đọc được chữ/i
);
