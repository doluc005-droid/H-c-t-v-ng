import assert from 'node:assert/strict';
import {callGemini} from '../lexi-v1/src/services/gemini.mjs';

let request;
const db={auth:{getSession:async()=>({data:{session:{access_token:'token'}},error:null})}};
const config={supabaseUrl:'https://project.example/',supabaseKey:'public-key'};
const result=await callGemini({db,config,user:{id:'u'},fetcher:async(url,options)=>{
  request={url,options};
  return {ok:true,status:200,json:async()=>({text:'ready'})};
}},{action:'card',word:'hello',lang:'en'});
assert.equal(result.text,'ready');
assert.equal(request.url,'https://project.example/functions/v1/gemini');
assert.equal(request.options.headers.Authorization,'Bearer token');
assert.deepEqual(JSON.parse(request.options.body),{action:'card',word:'hello',lang:'en'});
await assert.rejects(callGemini({db:{auth:{getSession:async()=>({data:{session:null},error:null})}},config,user:{id:'u'}},{}),/Phiên đăng nhập/);
console.log('PASS: Gemini session, request and error handling');
