import assert from 'node:assert/strict';
import {parseBackup,serializeBackup} from '../lexi-v1/src/features/backup.mjs';

const original={id:'old',word:'hello',lang:'en',ipa:'həˈləʊ',example:'Hello.',history:[{at:'2026-12-10T00:00:00.000Z',remembered:true}],due_at:'2026-12-11T00:00:00.000Z'};
const payload=serializeBackup([original]);
const restored=parseBackup(payload,[],()=> 'new-id');
assert.equal(restored.length,1);
assert.equal(restored[0].id,'new-id');
assert.deepEqual(restored[0].history,original.history);
assert.equal(restored[0].due_at,original.due_at);
assert.deepEqual(parseBackup(payload,[original],()=> 'unused'),[]);
assert.throws(()=>parseBackup('{',[],()=> 'x'),/Bản sao/);
assert.throws(()=>parseBackup(JSON.stringify(Array.from({length:10001},(_,i)=>({...original,id:`${i}`}))),[],()=> 'x'),/Bản sao/);
console.log('PASS: backup validation, preservation and duplicate handling');
