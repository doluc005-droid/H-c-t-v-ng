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

const writes=[];
const uniqueRows=new Map();
const insertDb={from:table=>{
  assert.equal(table,'vocab');
  return {upsert:(batch,options)=>{
    writes.push({batch,options});
    const inserted=[];
    for(const row of batch){
      const key=`${row.user_id}:${row.lang}:${row.word}`;
      if(uniqueRows.has(key))continue;
      uniqueRows.set(key,row);
      inserted.push({id:row.id});
    }
    return {select:async()=>({data:inserted,error:null})};
  }};
}};
const insertStore=createVocabStore({db:insertDb,getUser:()=>({id:'pair-owner'})});
const concurrent=await Promise.all([
  insertStore.insertNew([card('pair-first','New Word'),card('pair-second','other')]),
  insertStore.insertNew([card('pair-race','new word')])
]);
assert.deepEqual(concurrent,[2,0]);
assert.equal(writes.length,2,'each batch is one atomic insert request');
assert.equal(writes[0].batch.length,2);
assert.deepEqual(writes[0].options,{onConflict:'user_id,lang,word',ignoreDuplicates:true});
assert.equal(uniqueRows.get('pair-owner:en:new word').id,'pair-first','a concurrent duplicate must preserve the first card and its review history');
assert.equal(uniqueRows.get('pair-owner:en:other').data.id,'pair-second');

let timedSignal;
const hangingInsert = {
  select(){return this;},
  abortSignal(signal){timedSignal=signal;return this;},
  then(_resolve,reject){
    if(timedSignal.aborted)return reject(timedSignal.reason);
    timedSignal.addEventListener('abort',()=>reject(timedSignal.reason),{once:true});
  }
};
const timeoutStore=createVocabStore({
  db:{from:()=>({upsert:()=>hangingInsert})},
  getUser:()=>({id:'timeout-owner'}),
  requestTimeoutMs:5,
  timeoutSignal:milliseconds=>{
    const controller=new AbortController();
    setTimeout(()=>controller.abort(Object.assign(new Error('signal timed out'),{name:'TimeoutError'})),milliseconds);
    return controller.signal;
  }
});
await assert.rejects(timeoutStore.insertNew([card('timeout-card')]),/Lưu từ mới quá thời gian chờ/);
assert.ok(timedSignal instanceof AbortSignal,'cloud writes must receive a bounded AbortSignal');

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
