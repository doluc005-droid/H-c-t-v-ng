import assert from 'node:assert/strict';
import {callGemini} from '../lexi-v1/src/services/gemini.mjs';

let request;
const db={auth:{getSession:async()=>({data:{session:{access_token:'token',user:{id:'u'}}},error:null})}};
const config={supabaseUrl:'https://project.example/',supabaseKey:'public-key'};
const result=await callGemini({db,config,user:{id:'u'},fetcher:async(url,options)=>{
  request={url,options};
  return {ok:true,status:200,json:async()=>({text:'ready'})};
}},{action:'card',word:'hello',lang:'en'});
assert.equal(result.text,'ready');
assert.equal(request.url,'https://project.example/functions/v1/gemini');
assert.equal(request.options.headers.Authorization,'Bearer token');
assert.equal(request.options.headers.apikey,'public-key');
assert.deepEqual(JSON.parse(request.options.body),{action:'card',word:'hello',lang:'en'});
assert.ok(request.options.signal);
await assert.rejects(callGemini({db:{auth:{getSession:async()=>({data:{session:null},error:null})}},config,user:{id:'u'}},{}),/Phiên đăng nhập/);
let mismatchedFetches=0;
await assert.rejects(callGemini({db,config,user:{id:'other'},fetcher:async()=>{mismatchedFetches++;return {ok:true,json:async()=>({})}}},{}),/Tài khoản đăng nhập đã thay đổi/);
assert.equal(mismatchedFetches,0,'a session for another UID must not call Gemini');
let rateError;
try{await callGemini({db,config,user:{id:'u'},fetcher:async()=>({
  ok:false,status:429,json:async()=>({error:'Hết hạn mức'})
})},{});}catch(error){rateError=error;}
assert.equal(rateError.status,429);
assert.equal(rateError.code,'RATE_UNKNOWN');
assert.equal(rateError.retryable,true);
assert.ok(rateError.retryAfterMs>=60000);
await assert.rejects(callGemini({db,config,user:{id:'u'},fetcher:async()=>({
  ok:false,status:502,json:async()=>{throw new Error('HTML response');}
})},{}),error=>error.status===502);
let gatewayError;
try{await callGemini({db,config,user:{id:'u'},fetcher:async()=>({
  ok:false,status:546,json:async()=>{throw new Error('Edge gateway HTML');}
})},{});}catch(error){gatewayError=error;}
assert.equal(gatewayError.code,'EDGE_LIMIT');
assert.equal(gatewayError.retryable,true);
assert.ok(gatewayError.retryAfterMs>=60000);
let serviceError;
try{await callGemini({db,config,user:{id:'u'},fetcher:async()=>({
  ok:false,status:503,json:async()=>{throw new Error('non JSON Supabase error');}
})},{});}catch(error){serviceError=error;}
assert.equal(serviceError.message,'Dịch vụ tạm gián đoạn.');
assert.equal(serviceError.retryable,false,'an unclassified 503 must not trigger blind retries');
const signal=new AbortController();
signal.abort();
await assert.rejects(callGemini({db,config,user:{id:'u'},fetcher:async()=>{
  throw new Error('Request should have been cancelled');
}}, {}, {signal:signal.signal}),error=>error.name==='AbortError');
await assert.rejects(callGemini({
  db:{auth:{getSession:()=>new Promise(()=>{})}},config,user:{id:'u'}
}, {}, {timeoutMs:10}),error=>error.name==='TimeoutError');
console.log('PASS: Gemini session, request and error handling');
