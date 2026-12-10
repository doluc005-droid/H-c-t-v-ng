// Lexi 1.1. Private Supabase Storage + device cache. No Gemini key here.
export const BUCKET='lexi-audio';
const VERSION='kore-enGB-zhCN-v1';
export async function audioPath(uid,lang,text){
  const bytes=new TextEncoder().encode(JSON.stringify([VERSION,lang,text.trim().normalize('NFC')]));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  return `${uid}/${lang}/${hash}.audio`;
}
export function isMissing(error){
  const status=String(error?.statusCode??error?.status??error?.originalError?.status??'');
  const msg=String(error?.message??'');
  return !/bucket|permission|unauthorized|jwt/i.test(msg) && (status==='404'||/object not found|no such key|not_found/i.test(msg));
}
async function compact(wav){
  // Optional client-side MP3 encoding; use original WAV if unavailable.
  try{
    const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
    if(!Offline)return wav;
    const {Mp3Encoder}=await import('https://cdn.jsdelivr.net/npm/@breezystack/lamejs@1.2.7/dist/lamejs.js');
    const ctx=new Offline(1,1,24000);
    const audio=await ctx.decodeAudioData(await wav.arrayBuffer());
    const mono=new Int16Array(audio.length);
    const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
    for(let i=0;i<mono.length;i++){
      let sample=0;for(const ch of channels)sample+=ch[i];
      sample=Math.max(-1,Math.min(1,sample/channels.length));
      mono[i]=Math.round(sample*(sample<0?32768:32767));
    }
    const encoder=new Mp3Encoder(1,24000,48),parts=[];
    for(let i=0;i<mono.length;i+=1152){const p=encoder.encodeBuffer(mono.subarray(i,i+1152));if(p.length)parts.push(new Uint8Array(p));}
    const tail=encoder.flush();if(tail.length)parts.push(new Uint8Array(tail));
    const mp3=new Blob(parts,{type:'audio/mpeg'});
    return mp3.size>0&&mp3.size<wav.size?mp3:wav;
  }catch(e){console.warn('Lexi MP3 unavailable; storing original WAV',e);return wav;}
}
export function createAudioCache({db,uid,project,generate,compress=compact}){
  const bucket=db.storage.from(BUCKET), mem=new Map(), pending=new Map(), generating=new Map(), misses=new Map();
  const cacheName='lexi-audio-v1:'+project+':'+uid;
  const localKey=path=>new URL('./__lexi_audio_cache__/'+path,globalThis.location.href).href;
  function remember(path,blob){mem.delete(path);mem.set(path,blob);if(mem.size>32)mem.delete(mem.keys().next().value);return blob;}
  async function localRead(path){if(mem.has(path))return remember(path,mem.get(path));try{const c=await caches.open(cacheName);const r=await c.match(localKey(path));if(r)return remember(path,await r.blob());}catch{}return null;}
  async function localWrite(path,blob){remember(path,blob);try{const c=await caches.open(cacheName);await c.put(localKey(path),new Response(blob,{headers:{'Content-Type':blob.type||'audio/wav'}}));}catch{}return blob;}
  async function lookup(path){
    const local=await localRead(path);if(local)return local;
    if(pending.has(path))return pending.get(path);
    if((misses.get(path)||0)>Date.now())return null;
    const job=(async()=>{
      const {data,error}=await bucket.download(path);
      if(error){
        if(!isMissing(error))throw Error('Không đọc được kho âm thanh: '+error.message);
        // Confirm absence through listing; distinguishes missing bucket/permission.
        const dir=path.slice(0,path.lastIndexOf('/')),name=path.split('/').pop();
        const check=await bucket.list(dir,{search:name,limit:10});
        if(check.error)throw Error('Không kiểm tra được kho âm thanh: '+check.error.message);
        if(check.data?.some(x=>x.name===name))throw Error('File âm thanh tồn tại nhưng không tải được.');
        misses.set(path,Date.now()+30000);if(misses.size>100)misses.delete(misses.keys().next().value);return null;
      }
      if(!data||!data.size)throw Error('File âm thanh trống.');
      return localWrite(path,data);
    })();pending.set(path,job);try{return await job}finally{pending.delete(path)}
  }
  async function get(lang,text,{create=true}={}){
    if(!text?.trim())throw Error('Không có nội dung để đọc.');
    const path=await audioPath(uid,lang,text);
    if(generating.has(path))return generating.get(path);
    const found=await lookup(path);if(found||!create)return found;
    if(generating.has(path))return generating.get(path);
    const job=(async()=>{
      const out=await generate({action:'tts',lang,text});
      if(!out?.audio)throw Error('Gemini không trả về âm thanh.');
      const bytes=Uint8Array.from(atob(out.audio),x=>x.charCodeAt(0));
      const wav=new Blob([bytes],{type:'audio/wav'});
      if(!wav.size)throw Error('Gemini trả về âm thanh trống.');
      const blob=await compress(wav);
      const {error}=await bucket.upload(path,blob,{contentType:blob.type,upsert:false,cacheControl:'3600'});
      if(error){
        const status=String(error.statusCode??error.status??'');
        if(status==='409'||/already exists|duplicate/i.test(error.message||'')){
          misses.delete(path);const existing=await lookup(path);if(existing)return existing;
        }
        throw Error('Chưa lưu được âm thanh: '+error.message);
      }
      misses.delete(path);return localWrite(path,blob);
    })();generating.set(path,job);try{return await job}finally{generating.delete(path)}
  }
  return {get,async prepare(card){const results=[];for(const text of [card.word,card.example]){try{await get(card.lang,text);results.push(true)}catch(e){console.warn('Lexi audio:',e);results.push(false)}}return results.every(Boolean)},prefetch(card){if(!card)return;for(const text of [card.word,card.example])if(text?.trim())get(card.lang,text,{create:false}).catch(()=>{})}};
}
