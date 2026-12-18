import assert from 'node:assert/strict';
import {createVocabStore} from '../lexi-v1/src/services/vocab-store.mjs';
import {createCard,normalizeWord} from '../lexi-v1/src/domain/cards.mjs';

const card=(id,word='hello')=>({id,word,lang:'en',history:[],last_review:null});

assert.equal(normalizeWord('  Café  '),'café');
assert.equal(createCard({word:' hello ',ipa:'həˈləʊ'},()=> 'new-id').id,'new-id');

const localData=new Map();
const localStorage={getItem:key=>localData.get(key)??null,setItem:(key,value)=>localData.set(key,value)};
const local=createVocabStore({storage:localStorage,seed:[{word:'sample',lang:'en'}],createCard:(c)=>({...c,id:'seed-id'})});
assert.deepEqual(await local.list(),[{word:'sample',lang:'en',id:'seed-id'}]);
localStorage.setItem('lexi-v1-cards','[]');
assert.deepEqual(await local.list(),[]);
await local.save([card('one')]);
await local.insertNew([card('two','Hello'),card('three','world')]);
assert.deepEqual((await local.list()).map(c=>c.id),['one','three']);
await local.remove('three');
assert.deepEqual((await local.list()).map(c=>c.id),['one']);
assert.equal((await local.findByWord('en',' HELLO ')).id,'one');
assert.equal(await local.findByWord('zh','hello'),null);

const rows=Array.from({length:501},(_,i)=>({id:`id-${i}`,data:card(`id-${i}`,`word-${i}`)}));
const cloudDb={from:()=>({select:()=>({eq:()=>({order:()=>({range:async(start,end)=>({data:rows.slice(start,end+1),error:null})})})})})};
const cloud=createVocabStore({db:cloudDb,getUser:()=>({id:'uid'})});
assert.equal((await cloud.list()).length,501);

const filters=[];
const query={
  eq(column,value){filters.push([column,value]);return this;},
  async maybeSingle(){return {data:{id:'existing',data:card('existing','Resilient')},error:null};}
};
const searchable=createVocabStore({
  db:{from:()=>({select:()=>query})},
  getUser:()=>({id:'owner-id'})
});
assert.equal((await searchable.findByWord('en',' Resilient ')).id,'existing');
assert.deepEqual(filters,[['user_id','owner-id'],['lang','en'],['word','resilient']]);
console.log('PASS: card helpers and local/cloud vocab store');
