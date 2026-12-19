import {LEVELS, MAX_TEXT, MAX_PER_CHUNK, canonical, splitText, filterCandidates} from './candidates.mjs';
import {readDocument} from './read-document.mjs?v=1.3.3';
import {containsSurface} from './candidates.mjs';

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function mountBulk(root,{ai,getKnown,saveCards,close,resumeAI}){
 let files=[], fileText=[], pasted='', level='B1', chunks=[], index=0, candidates=[], checked=new Set(), duplicates=0,rejected=0,capped=0,busy=false,status='', error='', warnings=[], phase='input', disposed=false, runToken=0, controller=null, knownAccepted=new Set(), waitInfo=null;
 try{const stored=localStorage.getItem('lexi-import-min-level');if(LEVELS.includes(stored))level=stored;}catch{}
 function draw(){if(disposed)return;root.innerHTML=`<div class="between"><h1>Nhập từ vựng</h1><button id="bulk-close" class="icon" aria-label="Quay lại" ${busy?'disabled':''}>×</button></div><section class="card bulk-card"><h2>✦ AI lọc từ từ bài đọc</h2><p class="muted">Tải PDF, Word hoặc dán nhiều bài đọc tiếng Anh. Từ đã có trong từ điển sẽ được bỏ qua.</p>${phase==='input'?`<label class="bulk-upload" for="bulk-files">＋ Chọn tài liệu <small>PDF · DOCX · TXT (tối đa 10 tệp, 15 MB/tệp)</small></label><input type="file" id="bulk-files" accept=".pdf,.docx,.txt" multiple ${busy?'disabled':''}><div>${files.map((f,i)=>`<div class="between bulk-file"><span>${escape(f.name)}</span><button class="bulk-remove" data-remove="${i}" ${busy?'disabled':''}>Xóa</button></div>`).join('')}</div><label for="bulk-text">Hoặc dán bài đọc (có thể dùng cả hai)</label><textarea id="bulk-text" rows="7" placeholder="Paste your English reading here…" ${busy?'disabled':''}>${escape(pasted)}</textarea><label for="bulk-level">Lọc từ cấp độ trở lên (ước tính CEFR)</label><select id="bulk-level" ${busy?'disabled':''}>${LEVELS.map(l=>`<option ${l===level?'selected':''}>${l}</option>`).join('')}</select><p class="muted">Tối đa 48.000 ký tự/lần. Nội dung chữ được gửi đến Gemini để phân tích; không lưu file gốc lên Supabase. Không đưa tài liệu nhạy cảm.</p><button class="primary bulk-wide" id="bulk-analyze" ${busy?'disabled':''}>${busy?'Đang phân tích…':'✦ Lọc từ bằng AI'}</button>`:`<p class="muted">Đã xử lý ${index}/${chunks.length} đoạn · từ ${escape(level)} trở lên</p><div class="bar"><span style="width:${chunks.length?index/chunks.length*100:0}%"></span></div><div class="between"><b>${candidates.length} từ mới</b><small>${duplicates} trùng · ${rejected} không hợp lệ</small></div>${capped?`<p class="notice">${capped} đoạn đã đạt giới hạn ${MAX_PER_CHUNK} từ/đoạn. Có thể còn từ chưa được trích; chia bài nhỏ hơn để rà kỹ.</p>`:''}<div class="bulk-actions"><button id="bulk-all" ${busy?'disabled':''}>Chọn tất cả</button><button id="bulk-none" ${busy?'disabled':''}>Bỏ chọn</button></div><div class="bulk-preview">${candidates.map((c,i)=>`<label class="bulk-row"><input type="checkbox" data-pick="${i}" ${checked.has(i)?'checked':''} ${busy?'disabled':''}><span><b>${escape(c.word)}</b> <span class="pill">${escape(c.level)}</span><small>${escape(c.ipa)} · ${escape(c.pos)}</small><span>${escape(c.meaning)}</span><small>${escape(c.example)}</small><small>${escape(c.translation)}</small></span></label>`).join('')||'<p class="muted">'+(busy?'Đang chờ kết quả từ AI…':index<chunks.length?'Chưa có kết quả ở các đoạn đã xử lý.':'Chưa có từ mới phù hợp.')+'</p>'}</div><button class="primary bulk-wide" id="bulk-save" ${busy||!checked.size?'disabled':''}>Lưu ${checked.size} từ đã chọn</button>${busy&&phase==='preview'?'<button class="bulk-wide" id="bulk-stop">Dừng phân tích</button>':''}${index<chunks.length?`<button class="bulk-wide" id="bulk-resume" ${busy?'disabled':''}>Tiếp tục phân tích ${chunks.length-index} đoạn còn lại</button>`:''}<button class="bulk-wide" id="bulk-reset" ${busy?'disabled':''}>Quay lại tài liệu</button><small>Từ nhập hàng loạt chưa được tính là đã học. Audio Gemini sẽ được tạo và lưu khi nghe lần đầu.</small>`}<div role="status" class="bulk-status" aria-live="polite">${escape(status)}</div>${waitInfo?.manual?'<button class="bulk-wide" id="bulk-ai-resume">Tiếp tục phân tích</button>':''}${phase==='preview'?warnings.map(message=>'<p class="notice">'+escape(message)+'</p>').join(''):''}${error?`<p role="alert" class="notice">${escape(error)}</p>`:''}</section>`;bind();}
 function bind(){root.querySelector('#bulk-close').onclick=()=>{if(!busy&&(!candidates.length||confirm('Rời màn hình và bỏ danh sách chưa lưu?'))){dispose();close()}};const q=id=>root.querySelector('#'+id);if(phase==='input'){q('bulk-files').onchange=e=>{const selected=[...e.target.files];const merged=[...files,...selected.filter(f=>!files.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))];if(merged.length>10){error='Chỉ chọn tối đa 10 tệp.';}else{files=merged;error='';}draw();};q('bulk-text').oninput=e=>pasted=e.target.value;q('bulk-level').onchange=e=>{level=e.target.value;try{localStorage.setItem('lexi-import-min-level',level)}catch{}};root.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{files.splice(Number(b.dataset.remove),1);draw()});q('bulk-analyze').onclick=analyze;}else{root.querySelectorAll('[data-pick]').forEach(b=>b.onchange=()=>{const i=Number(b.dataset.pick);b.checked?checked.add(i):checked.delete(i);q('bulk-save').textContent=`Lưu ${checked.size} từ đã chọn`;q('bulk-save').disabled=!checked.size;});q('bulk-all').onclick=()=>{checked=new Set(candidates.map((_,i)=>i));draw()};q('bulk-none').onclick=()=>{checked.clear();draw()};q('bulk-resume')?.addEventListener('click',run);q('bulk-ai-resume')?.addEventListener('click',()=>{waitInfo=null;status='Đang tiếp tục phân tích…';draw();resumeAI?.()});q('bulk-stop')?.addEventListener('click',stop);q('bulk-save').onclick=save;q('bulk-reset').onclick=()=>{if(candidates.length&&!confirm('Bỏ danh sách chưa lưu để phân tích lại?'))return;phase='input';status='';error='';draw()};}}
 async function analyze(){
  if(busy||disposed)return;
  const token=++runToken;
  busy=true;status='Đang đọc tài liệu…';error='';draw();
  try{
    fileText=[];warnings=[];waitInfo=null;
    for(const file of files){
      status='Đang đọc: '+file.name;draw();
      fileText.push(await readDocument(file,count=>warnings.push(file.name+': bỏ qua '+count+' trang PDF không có chữ.')));
      if(disposed||token!==runToken)return;
    }
    const inputs=[pasted,...fileText].map(value=>value.trim()).filter(Boolean);
    if(!inputs.length)throw Error('Hãy dán bài đọc hoặc chọn tài liệu.');
    if(inputs.join('\n\n').length>MAX_TEXT)throw Error('Tổng nội dung vượt 48.000 ký tự. Hãy chia thành nhiều lần nhập.');
    chunks=inputs.flatMap(text=>splitText(text));
    index=0;candidates=[];checked.clear();knownAccepted.clear();
    duplicates=0;rejected=0;capped=0;phase='preview';busy=false;
    draw();void run();
  }catch(cause){
    if(disposed||token!==runToken)return;
    error=cause.message||String(cause);status='';busy=false;draw();
  }
}
 async function run(){
  if(busy||disposed)return;
  const token=++runToken;
  busy=true;error='';waitInfo=null;
  try{
    while(index<chunks.length){
      const text=chunks[index];
      status='Đang phân tích đoạn '+(index+1)+'/'+chunks.length+'…';draw();
      const known=[...getKnown(),...knownAccepted,...candidates.flatMap(card=>[card.word,card.surface])];
      const relevant=[...new Set(known.map(canonical))].filter(word=>word&&containsSurface(text,word)).slice(0,500);
      controller=new AbortController();
      const result=await ai({action:'extract',lang:'en',text,minLevel:level,known:relevant},
        {signal:controller.signal,timeoutMs:90000,onWait:info=>{
          waitInfo=info;
          status=info.manual?'AI đang tạm dừng. Bấm tiếp tục để thử lại.':
            `Gemini đang chờ; tự tiếp tục lúc ${new Date(info.retryAt).toLocaleString('vi-VN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}.`;
          draw();
        }});
      if(disposed||token!==runToken)return;
      waitInfo=null;
      if(!Array.isArray(result.cards))throw Error('AI không trả về danh sách hợp lệ.');
      const filtered=filterCandidates(result.cards,text,level,known);
      duplicates+=filtered.duplicates;rejected+=filtered.rejected;
      if(result.cards.length>=MAX_PER_CHUNK||result.more===true)capped++;
      for(const card of filtered.accepted){
        knownAccepted.add(card.word);knownAccepted.add(card.surface);
        checked.add(candidates.length);candidates.push(card);
      }
      index++;
      controller=null;
      draw();
    }
    status='Đã phân tích xong. Chọn các từ bạn muốn lưu.';
  }catch(cause){
    if(disposed||token!==runToken)return;
    waitInfo=null;
    error=(cause.message||String(cause))+' — Kết quả đã có được giữ lại. Bạn có thể lưu chúng hoặc tiếp tục sau.';
    status='Phân tích tạm dừng.';
  }finally{
    if(!disposed&&token===runToken){busy=false;controller=null;draw();}
  }
}
 async function save(){
  if(busy||disposed||!checked.size)return;
  busy=true;error='';status='Đang lưu từ vựng…';draw();
  try{
    const picked=candidates.filter((_,position)=>checked.has(position));
    const saved=await saveCards(picked);
    if(disposed)return;
    status='Đã lưu '+saved+' từ; bỏ qua '+(picked.length-saved)+' từ trùng.';
    if(index===chunks.length){dispose();close(status);return;}
    const remaining=candidates.map((card,position)=>({card,selected:checked.has(position)}))
      .filter(item=>!item.selected);
    candidates=remaining.map(item=>item.card);
    checked=new Set(remaining.flatMap((item,position)=>item.selected?[position]:[]));
  }catch(cause){
    if(disposed)return;
    error=cause.message||String(cause);
    status='Chưa xác nhận lưu xong. Có thể thử lại an toàn.';
  }finally{
    busy=false;
    if(!disposed)draw();
  }
}
  function stop(){
  if(!busy||disposed||phase!=='preview')return;
  runToken++;
  controller?.abort();controller=null;
  waitInfo=null;
  busy=false;
  status='Phân tích tạm dừng. Các từ đã lọc được giữ lại.';
  draw();
 }
 function dispose(){
  disposed=true;
  runToken++;
  controller?.abort();controller=null;
  waitInfo=null;
 }
 draw();
 return {dispose};
}

