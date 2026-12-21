import {createReadStream} from 'node:fs';
import {mkdir, writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {toSqlBatch} from './build-en-vi-lexicon.mjs';

const prefix = 'insert into private.lexicon_en_vi (word_key, word, fields, source) values\n';
const suffix = '\non conflict (word_key) do update set word = excluded.word, fields = excluded.fields, source = excluded.source, updated_at = now();\n';

export async function exportLexiconSql(inputPath, outputDirectory, maxBytes = 650_000) {
  await mkdir(outputDirectory, {recursive: true});
  const lines = createInterface({input: createReadStream(inputPath), crlfDelay: Infinity});
  let batch = [];
  let size = Buffer.byteLength(prefix + suffix);
  let batchNumber = 0;
  let rowCount = 0;
  async function writeBatch() {
    if (!batch.length) return;
    const content = toSqlBatch(batch);
    await writeFile(`${outputDirectory}/batch-${String(batchNumber++).padStart(3, '0')}.sql`, content, 'utf8');
    batch = [];
    size = Buffer.byteLength(prefix + suffix);
  }
  for await (const line of lines) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const one = toSqlBatch([row]);
    const item = one.slice(prefix.length, one.length - suffix.length);
    const itemSize = Buffer.byteLength(item) + 2;
    if (batch.length && size + itemSize > maxBytes) await writeBatch();
    batch.push(row);
    size += itemSize;
    rowCount++;
  }
  await writeBatch();
  return {rowCount, batchCount: batchNumber, maxBytes};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inputPath, outputDirectory] = process.argv.slice(2);
  if (!inputPath || !outputDirectory) {
    process.stderr.write('Usage: node tools/export-en-vi-lexicon-sql.mjs <lexicon.jsonl> <output-directory>\n');
    process.exitCode = 2;
  } else {
    process.stdout.write(`${JSON.stringify(await exportLexiconSql(inputPath, outputDirectory))}\n`);
  }
}
