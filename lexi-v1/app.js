import {mountBulk,canonical} from './src/features/bulk/index.mjs?v=1.6.0';
import {mountPairs} from './src/features/manual-import/pairs-view.mjs?v=1.7.0';
import {mountCardEditor} from './src/features/dictionary/card-editor.mjs?v=1.7.0';
import {searchCards} from './src/features/dictionary/search.mjs?v=1.7.0';
import {dayStart, scheduled, forDay, dailyPlan, dailyRecallProgress, recallPercent} from './src/domain/study-plan.mjs?v=1.5.0';
import {reviewDueLabel,nextReviewRefreshAt} from './src/domain/review-timing.mjs?v=1.0.0';
import {createWordImportQueue} from './src/features/word-import/queue.mjs?v=1.6.0';
import {createEnglishWordImport} from './src/features/word-import/server-import.mjs?v=1.8.0';
import {createTextRunner} from './src/features/word-import/text-runner.mjs?v=1.6.0';
import {bindStudySwipe} from './src/features/study-swipe.mjs';
import {createAudioCache} from './src/services/audio-cache.mjs';
import {callGemini} from './src/services/gemini.mjs?v=1.6.0';
import {DAY, TARGET, retention, nextReview, reviewTiming} from './src/domain/scheduler.mjs?v=1.5.0';
import {seed} from './src/data/seed.mjs';
import {createCard,normalizeWord} from './src/domain/cards.mjs';
import {createVocabStore} from './src/services/vocab-store.mjs?v=1.7.0';
import {createLexiSupabaseClient} from './src/services/supabase-client.mjs?v=1.7.0';
import {parseBackup,serializeBackup} from './src/features/backup.mjs';
import {parseManualPaste} from './src/features/manual-import/parse.mjs?v=1.5.0';
const cfg=window.LEXI_CONFIG||{}, cloud=!!(cfg.supabaseUrl&&cfg.supabaseKey), root=document.querySelector('#app'), nav=document.querySelector('#nav'), toast=document.querySelector('#toast');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let db, user, cards=[], tab='today', queue=[], cursor=0, revealed=false, busy=false, toastTimer, filter='', langFilter='all', audioCtx, geminiStatus='idle', geminiStatusOwner=null, geminiStatusMessage='', geminiStatusRequest=0, accountGeneration=0, accountLoading=false, accountLoadError='', accountLoadPromise=Promise.resolve();
const storage='lexi-v1-cards';
let audioCache, audioCacheOwner;
let wordImport, wordImportOwner, englishImport, englishImportOwner, englishImportError='', englishImportErrorOwner=null, textRunner, textRunnerOwner, bulkView, pairsView, editorView, vocabRevision=0, swipe, recallTimer;
let calendarOffset=0, calendarWeek=0, calendarAll=false, sessionMode='review';
const currentPlan=(now=Date.now())=>dailyPlan(cards,now,cfg.dailyNew||10,cfg.dailyReview||50);
const captureAccountScope=()=>({owner:user,generation:accountGeneration});
const isCurrentAccount=scope=>scope.generation===accountGeneration&&scope.owner?.id===user?.id;

async function verifyCurrentAccount(scope){
  if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
  if(!cloud)return;
  const {data,error}=await db.auth.getSession();
  if(error||data.session?.user?.id!==scope.owner?.id||!isCurrentAccount(scope)){
    throw Error('Phiên đăng nhập đã thay đổi. Hãy thử lại.');
  }
}

function wordImportView(){
  const legacy=wordImport?.snapshot();
  const rows=legacy?.rows||[],paused=legacy?.paused||false,wait=legacy?.wait||null;
  const onlineRows=(englishImport?.snapshot().rows||[]).filter(row=>!['cancelled','completed'].includes(row.status));
  const initError=englishImportErrorOwner?.generation===accountGeneration?englishImportError:'';
  if(!rows.length&&!onlineRows.length&&!initError)return '';
  const labels={queued:'Đang chờ',generating:'Đang tạo nội dung…',saving:'Đang lưu…',saved:'Đã lưu',duplicate:'Đã có trong kho',error:'Cần thử lại'};
  const waiting=wait?.manual?'<p class="notice">AI đang tạm dừng sau hai lần thử. Từ hiện tại và các từ phía sau vẫn được giữ.</p><button type="button" data-action="resume-ai">Tiếp tục hàng chờ</button>':wait?.retryAt?`<p class="notice" role="status">Gemini đang chờ; Lexi tự tiếp tục lúc ${esc(new Date(wait.retryAt).toLocaleString('vi-VN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}.</p>`:'';
  const newRows=onlineRows.filter(row=>row.status!=='cancelled').slice(0,30).map(row=>{
    const status={local:'Chờ đồng bộ',queued:'Đã lưu · chờ AI',processing:'Đang bổ sung bằng AI',retry:'Đã lưu · sẽ tự thử lại',failed:'Cần xử lý',completed:'Đã lưu'}[row.status]||'Đang xử lý';
    const meaning=row.data?.meaning?`<small>${esc(row.data.meaning)}</small>`:'';
    const failure=row.last_error||row.error;
    const actions=row.status==='local'
      ? `<button type="button" data-action="retry-online-import" data-id="${esc(row.id)}">Thử đồng bộ</button>`
      : row.status==='completed'?'':`<div class="import-actions">${row.status==='failed'?`<button type="button" data-action="retry-online-import" data-id="${esc(row.id)}">Tiếp tục</button>`:''}<button type="button" data-action="correct-import" data-id="${esc(row.id)}">Sửa từ</button><button type="button" data-action="complete-import" data-id="${esc(row.id)}">Điền thủ công</button><button type="button" data-action="remove-import" data-id="${esc(row.id)}">Hủy</button></div>`;
    return `<div class="word-import-row"><div><b>${esc(row.word)}</b><small>English · ${status}</small>${meaning}${failure?`<small class="import-error">${esc(failure)}</small>`:''}</div>${actions}</div>`;
  }).join('');
  return `<div class="word-import-list" role="status" aria-live="polite">${initError?`<p class="notice import-error" role="alert">Chưa khởi động được hàng lưu từ trên thiết bị: ${esc(initError)} Giữ từ trong ô nhập và thử lại sau khi tải lại trang.</p>`:''}${onlineRows.some(row=>row.status==='local')?'<p class="notice">“Chờ đồng bộ” còn lưu trên thiết bị này. Đợi trạng thái “Đã lưu” trước khi đóng hoặc chuyển thiết bị.</p>':''}${waiting}${paused?'<p class="notice">Hàng chờ đã tạm dừng. Kiểm tra lỗi bên dưới hoặc thử lại từ hiện tại.</p>':''}${rows.map(row=>`<div class="word-import-row"><div><b>${esc(row.word)}</b> <small>${row.lang==='zh'?'中文':'English'} · ${labels[row.status]}</small>${row.slow?'<small>Gemini đang phản hồi chậm…</small>':''}${row.error?`<small class="import-error">${esc(row.error)}</small>`:''}</div>${row.status==='error'?`<button type="button" data-action="retry-word-import" data-id="${row.id}">${row.cardReady?'Thử lưu lại':'Thử tạo lại'}</button>`:''}</div>`).join('')}${newRows}</div>`;
}

function updateWordImportView(){
  const target=document.getElementById('word-import-status');
  if(target)target.innerHTML=wordImportView();
}

function updateDictionaryResults(){
  const list=document.getElementById('word-list');
  if(list)list.innerHTML=wordList();
  const count=document.getElementById('dict-count');
  if(count){const counts=dictionaryCounts();count.textContent=`${counts.visible} / ${counts.total} từ`;}
}

function receiveImportedCard(card,scope){
  if(!isCurrentAccount(scope)||!card?.id)return;
  const existing=cards.find(item=>item.id===card.id)||cards.find(item=>item.lang===card.lang&&norm(item.word)===norm(card.word));
  if(!existing){cards=[...cards,card];vocabRevision++;}
  updateDictionaryResults();
}

function getEnglishImport(){
  if(!cloud||!user)throw Error('Cần đăng nhập để nhập từ.');
  if(englishImport&&englishImportOwner?.generation===accountGeneration)return englishImport;
  englishImport?.dispose();
  const scope=captureAccountScope();
  englishImportOwner=null;
  englishImport=null;
  englishImportError='';
  englishImportErrorOwner=null;
  try{
    const instance=createEnglishWordImport({
      db,getUser:()=>scope.owner,projectKey:cfg.supabaseUrl,
      hasWord:({word,lang})=>cards.some(card=>card.lang===lang&&norm(card.word)===norm(word)),
      onChange:()=>{if(isCurrentAccount(scope)){updateWordImportView();updateDictionaryResults();}},
      onCard:card=>receiveImportedCard(card,scope)
    });
    englishImportOwner=scope;
    englishImport=instance;
    Promise.resolve(instance.start()).catch(error=>{
      if(!isCurrentAccount(scope)||englishImport!==instance)return;
      englishImportError=error?.message||String(error);
      englishImportErrorOwner=scope;
      instance.dispose();
      englishImport=null;
      englishImportOwner=null;
      updateWordImportView();
      updateDictionaryResults();
    });
    return instance;
  }catch(error){
    englishImportError=error?.message||String(error);
    englishImportErrorOwner=scope;
    updateWordImportView();
    return null;
  }
}

function requireEnglishImport(){
  const importer=getEnglishImport();
  if(!importer)throw Error(englishImportError||'Không mở được hàng lưu từ trên thiết bị.');
  return importer;
}

function getWordImport(){
  if(wordImport&&wordImportOwner?.generation===accountGeneration)return wordImport;
  const scope=captureAccountScope();
  wordImportOwner=scope;
  wordImport=createWordImportQueue({
    hasWord:({word,lang})=>cards.some(card=>card.lang===lang&&norm(card.word)===norm(word)),
    generate:({word,lang},options)=>getTextRunner().run({action:'card',word,lang},{...options,timeoutMs:45000}),
    insert:card=>insertWordCard(card,scope),
    onChange:updateWordImportView
  });
  return wordImport;
}

function getTextRunner(){
  if(textRunner&&textRunnerOwner?.generation===accountGeneration)return textRunner;
  textRunner?.dispose();
  const scope=captureAccountScope();
  textRunnerOwner=scope;
  textRunner=createTextRunner({send:(body,options)=>ai(body,{...options,owner:scope.owner})});
  return textRunner;
}

async function insertWordCard(card,scope){
  await verifyCurrentAccount(scope);
  const store=getVocabStore(scope.owner);
  const inserted=await store.insertNew([card]);
  if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
  let savedCard=card;
  let outcome='saved';
  if(!inserted){
    savedCard=await store.findByWord(card.lang,card.word);
    if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
    if(!savedCard)throw Error('Chưa xác nhận lưu được từ. Hãy thử lưu lại.');
    outcome=savedCard.id===card.id?'saved':'duplicate';
  }
  if(!cards.some(existing=>existing.id===savedCard.id)){
    cards=[...cards,savedCard];
    vocabRevision++;
  }
  updateDictionaryResults();
  return outcome;
}

function dailyRecallView(now=Date.now()){
  const {remembered,answered}=dailyRecallProgress(cards,now);
  return `<section class="card daily-recall" data-daily-recall><div class="between"><h2>Đã tích Nhớ hôm nay</h2><strong>${remembered} từ</strong></div><progress value="${remembered}" max="${Math.max(1,answered)}" aria-label="Số từ đã chọn Nhớ hôm nay"></progress><small>Trong ${answered} từ đã trả lời</small></section>`;
}

function updateDailyRecallView(now=Date.now()){
  const target=document.querySelector('[data-daily-recall]');
  if(target)target.outerHTML=dailyRecallView(now);
}

function scheduleDailyRecallRefresh(){
  clearTimeout(recallTimer);
  const now=Date.now(),refreshAt=nextReviewRefreshAt(cards,now);
  recallTimer=setTimeout(()=>{
    refreshReviewViews(Date.now());
    scheduleDailyRecallRefresh();
  },Math.max(100,refreshAt-now+25));
}

function canGradeStudyCard(cardId){
  return tab==='study'&&revealed&&queue[cursor]===cardId&&!busy;
}

async function gradeStudyCard(cardId,remembered){
  if(!canGradeStudyCard(cardId))return;
  const scope=captureAccountScope();
  await locked(async()=>{
    if(tab!=='study'||!revealed||queue[cursor]!==cardId)return;
    const card=cards.find(item=>item.id===cardId);
    if(!card)return;
    await save([nextReview(card,remembered)],scope);
    if(!isCurrentAccount(scope)||queue[cursor]!==cardId)return;
    cursor++;
    revealed=false;
    render();
  });
}
const dayLabel=(offset,now=Date.now())=>offset===0?'Hôm nay':offset===1?'Ngày mai':new Date(dayStart(now,offset)).toLocaleDateString('vi-VN',{weekday:'short',day:'numeric',month:'numeric'});
function getAudioCache(){
  if(!cloud||!user)throw Error('Cần đăng nhập.');
  if(!audioCache||audioCacheOwner!==user.id){
    const owner=user;
    audioCacheOwner=owner.id;
    audioCache=createAudioCache({db,uid:owner.id,project:cfg.supabaseUrl,generate:body=>ai(body,{owner})});
  }
  return audioCache;
}
function prefetchStudy(){if(!cloud||!user||tab!=='study')return;const cache=getAudioCache();for(const id of queue.slice(cursor,cursor+2))cache.prefetch(cards.find(c=>c.id===id));}

const stamp=()=>new Date().toISOString();
const date=x=>x?new Date(x).toLocaleString('vi-VN',{dateStyle:'short',timeStyle:'short'}):'Chưa học';
const newCard=c=>createCard(c);
const langName=c=>c.lang==='zh'?'Tiếng Trung':'Tiếng Anh';
const norm=normalizeWord;
const mature=c=>c.successes>=3&&c.interval_days>=5;
const allHistory=()=>cards.flatMap(c=>c.history||[]);
function say(msg){toast.textContent=msg;toast.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.style.display='none',5500)}
async function locked(fn){if(busy)return;busy=true;const buttons=[...document.querySelectorAll('#app button,#nav button')].filter(b=>!b.disabled);buttons.forEach(b=>b.disabled=true);try{await fn()}catch(e){say(e.message||String(e))}finally{busy=false;buttons.forEach(b=>b.disabled=false)}}
function getVocabStore(owner=user){return createVocabStore({storage:localStorage,db:cloud?db:null,getUser:()=>owner,seed,createCard:newCard});}
async function load(){
  const owner=user?.id??null,generation=accountGeneration,revision=vocabRevision;
  if(cloud){
    const {data,error}=await db.auth.getSession();
    if(error)throw error;
    if((data.session?.user?.id??null)!==owner){void changeAccount(data.session?.user||null);return false;}
  }
  if((user?.id??null)!==owner||accountGeneration!==generation)return false;
  const loaded=await getVocabStore().list();
  if(cloud){
    const {data,error}=await db.auth.getSession();
    if(error)throw error;
    if((data.session?.user?.id??null)!==owner){void changeAccount(data.session?.user||null);return false;}
  }
  if((user?.id??null)!==owner||accountGeneration!==generation)return false;
  if(vocabRevision!==revision)return load();
  cards=loaded;
  return true;
}
async function changeAccount(nextUser){
  const nextId=nextUser?.id??null;
  if((user?.id??null)===nextId)return accountLoading?accountLoadPromise:undefined;
  wordImport?.dispose();wordImport=null;wordImportOwner=null;
  englishImport?.dispose();englishImport=null;englishImportOwner=null;englishImportError='';englishImportErrorOwner=null;
  textRunner?.dispose();textRunner=null;textRunnerOwner=null;
  bulkView?.dispose();bulkView=null;
  pairsView?.dispose();pairsView=null;
  editorView?.dispose();editorView=null;
  swipe?.reset();
  vocabRevision++;
  const generation=++accountGeneration;
  geminiStatusRequest++;
  user=nextUser||null;
  cards=[];queue=[];cursor=0;revealed=false;
  audioCache=null;audioCacheOwner=null;
  geminiStatus='idle';geminiStatusOwner=null;geminiStatusMessage='';
  accountLoadError='';
  if(!user){accountLoading=false;tab='login';render();return;}
  tab='today';accountLoading=true;render();
  accountLoadPromise=(async()=>{
    try{
      await load();
      if(generation!==accountGeneration)return;
      accountLoading=false;render();
    }catch(e){
      if(generation!==accountGeneration)return;
      accountLoading=false;
      accountLoadError=e.message||'Không tải được dữ liệu tài khoản.';
      render();
    }
  })();
  return accountLoadPromise;
}
async function retryAccountLoad(){if(!user)return;const generation=accountGeneration;accountLoading=true;accountLoadError='';cards=[];render();try{await load();if(generation!==accountGeneration)return;accountLoading=false;render()}catch(e){if(generation!==accountGeneration)return;accountLoading=false;accountLoadError=e.message||'Không tải được dữ liệu tài khoản.';render()}}
async function save(list,scope=captureAccountScope()){
  await verifyCurrentAccount(scope);
  await getVocabStore(scope.owner).save(list);
  if(!isCurrentAccount(scope))return;
  const map=new Map(cards.map(card=>[card.id,card]));
  list.forEach(card=>map.set(card.id,card));
  cards=[...map.values()];
  vocabRevision++;
}
async function addSeeds(){const list=seed.filter(s=>!cards.some(c=>c.lang===s.lang&&norm(c.word)===norm(s.word))).map(newCard);if(list.length)await save(list);say(`Đã thêm ${list.length} từ mẫu`);render()}
function bar(n){return `<div class="bar"><span style="width:${Math.max(0,Math.min(100,n))}%"></span></div>`}
function stat(icon,n,t){return `<div class="stat"><i>${icon}</i><b>${n}</b><small>${t}</small></div>`}
function streak(){const days=new Set(allHistory().map(h=>new Date(h.at).toDateString()));const d=new Date();if(!days.has(d.toDateString()))d.setDate(d.getDate()-1);let n=0;while(days.has(d.toDateString())){n++;d.setDate(d.getDate()-1)}return n}
function week(now=Date.now()){
 const a=Array.from({length:7},(_,i)=>{const offset=calendarWeek+i;return {offset,label:dayLabel(offset,now),n:forDay(cards,now,offset).length}}),max=Math.max(1,...a.map(x=>x.n));
 return `<div class="calendar-controls"><button data-action="calendar-prev" ${calendarWeek===0?'disabled':''} aria-label="Tuần trước">‹</button><small>${new Date(dayStart(now,calendarWeek)).toLocaleDateString('vi-VN')} – ${new Date(dayStart(now,calendarWeek+6)).toLocaleDateString('vi-VN')}</small><button data-action="calendar-next" ${calendarWeek>=364?'disabled':''} aria-label="Tuần sau">›</button></div><div class="week calendar-week">${a.map(x=>`<button data-action="calendar-day" data-id="${x.offset}" aria-pressed="${!calendarAll&&calendarOffset===x.offset}" class="${!calendarAll&&calendarOffset===x.offset?'selected':''}"><b>${x.n}</b><i style="height:${Math.max(4,92*x.n/max)}px"></i><span>${esc(x.label)}</span></button>`).join('')}</div>`;
}
function reviewRow(c,now){const pct=recallPercent(c,now),timing=reviewTiming(c),available=timing&&timing.opensAt<=now,when=reviewDueLabel(c,now);return `<button class="review-row" data-action="detail" data-id="${esc(c.id)}"><span class="review-word ${available?'due-word':''}">${esc(c.word)}</span><span class="recall" style="opacity:${pct===null?1:Math.max(.55,pct/100)}">${pct===null?'—':pct+'%'}</span><span class="review-time">${esc(when)}</span></button>`}
function calendar(now=Date.now()){const list=calendarAll?scheduled(cards):forDay(cards,now,calendarOffset),heading=calendarAll?'Tất cả từ đã có lịch':dayLabel(calendarOffset,now);return `<section class="card" id="review-calendar"><div class="between"><h2>Lịch ôn tập</h2><small>Chọn ngày</small></div>${week(now)}<div class="calendar-controls"><button data-action="calendar-today">Hôm nay</button><button data-action="calendar-all" aria-pressed="${calendarAll}">${calendarAll?'Theo ngày':'Tất cả lịch'}</button></div><div class="between"><h3>${esc(heading)}</h3><b>${list.length} từ</b></div><div class="review-header"><span>Từ vựng</span><span>Nhớ*</span><span>Lịch ôn</span></div><div class="review-list">${list.length?list.map(c=>reviewRow(c,now)).join(''):'<p class="muted">Không có từ được lên lịch cho ngày này.</p>'}</div><small>* Mức ghi nhớ ước tính tại thời điểm hiện tại, không phải kết quả kiểm tra. Lịch có thể đổi sau mỗi lần ôn; chưa bao gồm từ chưa học.</small></section>`}
function showCalendar(){render();document.getElementById('review-calendar')?.scrollIntoView({block:'start'});}

function levels(){return ['A1','A2','B1','B2','C1','C2','HSK1','HSK2','HSK3','HSK4','HSK5','HSK6'].filter(l=>l[0]!=='H'||cards.some(c=>c.level===l)).map(l=>{const a=cards.filter(c=>c.level===l),n=a.filter(mature).length;return `<div class="level"><span class="pill">${l}</span><div><div class="between"><b>${l.startsWith('HSK')?'Tiếng Trung':({A1:'Mới bắt đầu',A2:'Sơ cấp',B1:'Trung cấp',B2:'Trung cao cấp',C1:'Cao cấp',C2:'Thành thạo'}[l])}</b><small>${n} / ${a.length}</small></div>${bar(a.length?n/a.length*100:0)}</div></div>`}).join('')}
function renderNav(){nav.classList.toggle('hidden',tab==='study'||tab==='login'||tab==='bulk'||tab==='pairs'||tab==='edit');nav.innerHTML=[['today','☀','Hôm nay'],['dict','▤','Từ điển'],['progress','↗','Tiến độ']].map(([id,i,t])=>`<button data-action="tab" data-id="${id}" class="${tab===id?'active':''}"><i>${i}</i>${t}</button>`).join('')}
function todayHeading(now){return `<small>${esc(now.toLocaleDateString('vi-VN',{weekday:'long',day:'numeric',month:'long'}))}</small><h1>Chào ${now.getHours()<12?'buổi sáng':now.getHours()<18?'buổi chiều':'buổi tối'}</h1>`}
function reviewSummary(now=Date.now(),p=currentPlan(now)){return `<section class="hero" data-review-summary><b>Ôn bắt buộc hôm nay</b><h2>${p.today.length} từ</h2><b>${p.ready.length} đã đến hạn · ${p.later.length} đến hạn sau</b><p>${p.ready.length?'Ưu tiên ôn những từ đã đến hạn.':p.later.length?'Chưa đến giờ ôn các từ còn lại.':'Không còn từ phải ôn hôm nay.'}</p><button data-action="start" data-id="review" ${p.ready.length?'':'disabled'}>▶ Ôn ${p.batch.length} từ đến hạn</button><p class="plan-note">Đã ôn hôm nay: ${p.reviewed} từ khác nhau · Có thể chia nhiều phiên.</p></section>`}
function today(){const time=Date.now(),p=currentPlan(time),now=new Date(time),learned=cards.filter(mature).length;return `<header class="top"><div data-today-heading>${todayHeading(now)}</div><button class="icon" data-action="settings" aria-label="Cài đặt">⚙</button></header>${reviewSummary(time,p)}${dailyRecallView(time)}<section class="card new-plan"><div class="between"><h2>Học từ mới</h2><span class="pill">Tự chọn</span></div><div class="between"><div><b>Đề xuất hôm nay</b><p class="muted">Đã học mới ${p.introduced} từ · ${p.fresh.length} từ chưa học trong kho</p></div><strong class="plan-number">${p.recommended.length}</strong></div><button class="primary" data-action="start" data-id="new" ${p.recommended.length&&!p.ready.length?'':'disabled'}>Học ${p.recommended.length} từ mới đề xuất</button><button data-action="start" data-id="extra" ${p.extra.length&&!p.ready.length&&!p.recommended.length?'':'disabled'}>+ Học thêm ${p.extra.length} từ</button><small>${p.ready.length?'Hoàn thành các từ đã đến hạn trước.':p.recommended.length?'Hoàn thành nhóm đề xuất trước khi học thêm.':p.fresh.length?'Học thêm ngoài chỉ tiêu nếu bạn muốn.':'Thêm từ vào từ điển để tiếp tục học.'}</small></section><div class="stats">${stat('♨',streak(),'ngày liên tiếp')}${stat('✦',learned,'đã củng cố')}${stat('▤',cards.length-learned,'còn lại')}</div>${calendar(time)}<section class="card"><div class="between"><h2>Hành trình học</h2><small>${cards.length} từ</small></div>${levels()}<small>Cấp độ là nhãn tham khảo, không phải chứng nhận CEFR/HSK.</small></section>${!cards.length?'<button class="primary" data-action="seed">Thêm 20 từ mẫu</button>':''}`}

function dict(){
  if(cloud&&user)getEnglishImport();
  const counts=dictionaryCounts();
  return `<div class="between"><h1>Từ điển</h1><button class="icon primary" data-action="bulk" aria-label="Nhập từ từ tài liệu">＋</button></div><section class="card dictionary-search"><label for="search"><b>Tìm từ đã nhập</b></label><input id="search" autocomplete="off" placeholder="Gõ từ tiếng Anh hoặc nghĩa tiếng Việt…" value="${esc(filter)}"><div class="between"><small id="dict-count">${counts.visible} / ${counts.total} từ</small><select id="lang-filter"><option value="all">Mọi ngôn ngữ</option><option value="en" ${langFilter==='en'?'selected':''}>Tiếng Anh</option><option value="zh" ${langFilter==='zh'?'selected':''}>Tiếng Trung</option></select></div></section><section class="card bulk-entry"><div class="between"><div><h2>Nhập từ từ tài liệu</h2><small>PDF, Word, TXT hoặc bài đọc dán vào</small></div><button class="primary" data-action="bulk">＋ Nhập</button></div></section><section class="card"><div class="between"><div><h2>Thêm nhanh từ vựng</h2><small>Dán danh sách từ và nghĩa, không cần chờ AI</small></div><button class="primary" data-action="pairs">Dán danh sách</button></div></section><section class="card"><h2>Thêm từ mới</h2><form id="add-form"><div class="row"><input name="word" maxlength="120" required placeholder="Ví dụ: resilient"><select name="lang" style="width:120px"><option value="en">English</option><option value="zh">中文</option></select></div><button class="primary" style="width:100%;margin-top:12px">Lưu từ và bổ sung sau</button></form><div id="word-import-status">${wordImportView()}</div><p class="muted">Từ đã lưu vào Supabase sẽ hiện ngay; AI bổ sung IPA, định nghĩa và câu ví dụ ở nền. Audio Gemini chỉ tạo và lưu khi bạn bấm loa lần đầu.</p><button data-action="manual">+ Nhập từ thủ công</button> <button data-action="seed">Từ mẫu</button></section><section class="card"><h2>Kết quả tìm kiếm</h2><div id="word-list">${wordList()}</div></section>`;
}

function pendingWordRows(){
  return (englishImport?.snapshot().rows||[]).filter(row=>row.status!=='cancelled'&&!(row.status==='completed'&&cards.some(card=>card.id===(row.card_id||row.id))));
}

function dictionaryCounts(){
  const pending=pendingWordRows();
  const query=norm(filter);
  const visiblePending=pending.filter(row=>(langFilter==='all'||langFilter==='en')&&(!query||norm(`${row.word} ${row.data?.meaning||''}`).includes(query)));
  return {visible:searchCards(cards,filter,langFilter).length+visiblePending.length,total:cards.length+pending.length};
}

function wordList(now=Date.now()){
  const found=searchCards(cards,filter,langFilter);
  const pending=pendingWordRows().filter(row=>(langFilter==='all'||langFilter==='en')&&(!norm(filter)||norm(`${row.word} ${row.data?.meaning||''}`).includes(norm(filter))));
  const pendingMarkup=pending.map(row=>{
    const labels={local:'Chờ đồng bộ',queued:'Đã lưu · chờ AI',processing:'Đang bổ sung',retry:'Sẽ tự thử lại',failed:'Cần xử lý',completed:'Đã lưu'};
    const actions=row.status==='local'
      ? `<button data-action="retry-online-import" data-id="${esc(row.id)}">Đồng bộ</button> <button data-action="remove-import" data-id="${esc(row.id)}">Hủy</button>`
      : row.status==='completed'?'':`${row.status==='failed'?`<button data-action="retry-online-import" data-id="${esc(row.id)}">Tiếp tục</button> `:''}<button data-action="correct-import" data-id="${esc(row.id)}">Sửa từ</button> <button data-action="complete-import" data-id="${esc(row.id)}">Điền tay</button> <button data-action="remove-import" data-id="${esc(row.id)}">Hủy</button>`;
    return `<div class="wordrow pending-word"><div class="between"><div><b>${esc(row.word)}</b><span class="pill">${labels[row.status]||'Đang xử lý'}</span><small>${row.data?.ipa?esc(row.data.ipa)+' · ':''}${row.data?.meaning?esc(row.data.meaning):'Đang tra nghĩa…'}</small>${row.last_error?`<small class="import-error">${esc(row.last_error)}</small>`:''}</div></div>${actions}</div>`;
  }).join('');
  const cardMarkup=found.map(c=>`<div class="wordrow"><div class="between"><div><b>${esc(c.word)}</b> ${c.level?`<span class="pill">${esc(c.level)}</span>`:''}<small>${[c.ipa,c.meaning].filter(Boolean).map(esc).join(' · ')}</small></div><button data-action="listen" data-id="${c.id}">♪</button></div><small>${c.last_review?'Ôn lại: '+reviewDueLabel(c,now):'Chưa học'} · ${esc(langName(c))}</small><button data-action="detail" data-id="${c.id}">Chi tiết</button> <button data-action="edit" data-id="${c.id}">Sửa</button></div>`).join('');
  return pendingMarkup+cardMarkup||'<p class="muted">Không có từ phù hợp.</p>';
}
function progress(){const learned=cards.filter(mature).length, studied=cards.filter(c=>c.last_review).length, h=allHistory().filter(h=>Date.parse(h.at)>Date.now()-7*DAY), acc=h.length?Math.round(h.filter(x=>x.remembered).length/h.length*100)+'%':'—';const pct=cards.length?Math.round(1000*learned/cards.length)/10:0;return `<h1>Tiến độ</h1><section class="card"><div class="between"><svg width="112" viewBox="0 0 110 110"><circle cx="55" cy="55" r="44" fill="none" stroke="#efede8" stroke-width="11"/><circle cx="55" cy="55" r="44" fill="none" stroke="#5744ed" stroke-width="11" stroke-dasharray="${2*Math.PI*44*pct/100} ${2*Math.PI*44}" transform="rotate(-90 55 55)"/><text x="55" y="60" text-anchor="middle" font-size="21" font-weight="bold" fill="#201e29">${pct}%</text></svg><div><h2>${learned} / ${cards.length}</h2><p class="muted">Đã củng cố (≥3 lần nhớ liên tiếp và lịch ôn ≥5 ngày)</p></div></div><div class="stats">${stat('✓',studied,'đã học')}${stat('↻',studied-learned,'đang ôn')}${stat('◎',acc,'chính xác 7 ngày')}</div></section><section class="card"><h2>Đường cong lãng quên</h2>${curve()}<small><span style="color:#e94b55">●</span> Không ôn &nbsp; <span style="color:#5744ed">●</span> Có ôn &nbsp; <span style="color:#119c6b">●</span> Mục tiêu 90%</small><p>Mô hình minh họa hàm mũ với lịch ôn tăng dần khi nhớ đúng, giảm khi quên. Đây không phải phép đo trí nhớ thực tế.</p></section>${calendar()}<button data-action="export">Xuất dữ liệu JSON</button>`}
function curve(){const W=320,H=180,X=28,Y=10,w=282,h=143;const point=(d,r)=>`${(X+d/30*w).toFixed(1)},${(Y+(1-r)*h).toFixed(1)}`;let red=[],blue=[],last=0,interval=1,stable=interval/-Math.log(TARGET);for(let d=0;d<=30;d+=.1){red.push(point(d,retention(d,stable)));}for(let d=0;d<=30;d+=.1){if(d-last>=interval-0.0001){blue.push(point(d,retention(d-last,interval/-Math.log(TARGET))));last=d;interval=Math.round(interval*2.2);blue.push(point(d,1))}else blue.push(point(d,retention(d-last,interval/-Math.log(TARGET))))}return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ minh họa đường cong lãng quên">${[1,.75,.5,.25,0].map(v=>`<line x1="${X}" y1="${Y+(1-v)*h}" x2="310" y2="${Y+(1-v)*h}" stroke="#eeece8"/><text x="23" y="${Y+(1-v)*h+3}" font-size="8" fill="#777482" text-anchor="end">${100*v}%</text>`).join('')}<line x1="${X}" y1="${Y+.1*h}" x2="310" y2="${Y+.1*h}" stroke="#119c6b" stroke-dasharray="4 3"/><polyline points="${red.join(' ')}" fill="none" stroke="#e94b55" stroke-width="2.5"/><polyline points="${blue.join(' ')}" fill="none" stroke="#5744ed" stroke-width="2.5"/>${[0,10,20,30].map(d=>`<text x="${X+d/30*w}" y="170" font-size="9" text-anchor="${d===30?'end':'middle'}" fill="#777482">${d} ngày</text>`).join('')}</svg>`}
function intervalLabel(c){const n=nextReview(c,true).interval_days;return `sau ${n} ngày`}
function study(){
  const c=cards.find(item=>item.id===queue[cursor]);
  if(!c)return `${dailyRecallView()}<section class="card"><h1>Hoàn thành! 🎉</h1><p>Tiến độ đã được lưu. Từ quên sẽ xuất hiện khi đến hạn. Quay về Hôm nay để xem số từ còn phải ôn hoặc học thêm.</p><button class="primary" data-action="tab" data-id="today">Về hôm nay</button></section>`;
  const pronunciation=[c.ipa,c.pos].filter(Boolean).map(esc).join(' · ');
  const example=c.example||c.translation?`<div class="example">${c.example?`<div class="between"><p>${esc(c.example)}</p><button class="icon" data-action="example" data-id="${c.id}" aria-label="Đọc câu">♪</button></div>`:''}${revealed&&c.translation?`<small>${esc(c.translation)}</small>`:''}</div>`:'';
  return `<div class="study"><div class="row"><button data-action="tab" data-id="today" aria-label="Thoát">✕</button><div style="flex:1">${bar(cursor/queue.length*100)}</div><b>${cursor+1}/${queue.length}</b></div>${dailyRecallView()}<p class="muted">${sessionMode==='review'?'Ôn đến hạn':sessionMode==='new'?'Từ mới đề xuất':'Từ mới học thêm'}</p><article class="flash" data-study-card-id="${esc(c.id)}"><div class="flash-top"><div>${c.level?`<span class="pill">${esc(c.level)}</span> `:''}<span class="pill">${c.last_review?'Ôn tập':'Từ mới'}</span></div><span class="symbol">✦</span></div><div class="flash-content"><div class="between"><h2 class="word">${esc(c.word)}</h2><button class="icon" data-action="listen" data-id="${c.id}" aria-label="Đọc từ">♪</button></div>${pronunciation?`<p class="muted">${pronunciation}</p>`:''}${revealed?`<div>${c.definition?`<p>${esc(c.definition)}</p>`:''}<h2 style="color:var(--purple)">${esc(c.meaning)}</h2></div>`:'<button class="answer" data-action="reveal">◉ &nbsp; Nhớ lại rồi xem nghĩa</button>'}${example}<div id="audio-slot"></div></div></article><small class="swipe-instruction">Mở nghĩa rồi vuốt trái để chọn Không nhớ, vuốt phải để chọn Nhớ.</small><div class="grades"><button class="red" data-action="grade" data-id="0" data-card-id="${esc(c.id)}" ${revealed?'':'disabled'}>✕ Không nhớ<small>ôn lại sau 10 phút</small></button><button class="green" data-action="grade" data-id="1" data-card-id="${esc(c.id)}" ${revealed?'':'disabled'}>✓ Nhớ<small>${intervalLabel(c)}</small></button></div></div>`;
}
function geminiStatusView(){if(!cloud||!user)return '<p class="muted">Cần đăng nhập cloud để dùng Gemini.</p>';if(geminiStatusOwner!==user.id||geminiStatus==='idle')return '<p class="muted">Chưa kiểm tra trạng thái AI.</p>';if(geminiStatus==='loading')return '<p class="muted" role="status">Đang kiểm tra quyền dùng AI…</p>';if(geminiStatus==='ready')return '<p role="status">✅ AI cá nhân: Sẵn sàng. Gemini key được lưu phía máy chủ.</p>';if(geminiStatus==='missing')return '<p role="status">AI cá nhân chưa được kích hoạt. Hãy liên hệ chủ ứng dụng Lexi để được cài đặt. <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Tạo API key tại Google AI Studio</a>.</p>';return `<p role="status">${esc(geminiStatusMessage||'Không kiểm tra được trạng thái AI. Hãy thử lại khi có mạng.')}</p>`}
function updateGeminiStatusView(){const target=document.getElementById('gemini-status');if(target)target.innerHTML=geminiStatusView()}
async function refreshGeminiStatus(){const owner=user?.id;if(!cloud||!owner)return;const request=++geminiStatusRequest;geminiStatusOwner=owner;geminiStatus='loading';geminiStatusMessage='';updateGeminiStatusView();try{const result=await ai({action:'key-status'});if(user?.id!==owner||request!==geminiStatusRequest)return;geminiStatus=result.configured?'ready':'missing'}catch(e){if(user?.id!==owner||request!==geminiStatusRequest)return;geminiStatus='error';geminiStatusMessage=e.message||''}updateGeminiStatusView()}
function settings(){return `<h1>Cài đặt</h1><section class="card"><h2>${cloud?'Đồng bộ đám mây':'Chế độ thử nghiệm'}</h2><p>${cloud?esc(user.email):'Dữ liệu chỉ lưu trong trình duyệt này. Cấu hình Supabase để đồng bộ.'}</p>${cloud?'<button data-action="sync">Làm mới dữ liệu</button> <button data-action="logout">Đăng xuất</button>':''}<p>Mỗi ngày đề xuất tối đa ${cfg.dailyNew||10} từ mới; mỗi phiên tối đa ${cfg.dailyReview||50} từ đến hạn. Có thể học thêm từng nhóm 5 từ sau khi hoàn thành phần đề xuất. Có thể chỉnh trong config.js.</p><button data-action="export">Sao lưu JSON</button><p><label>Nhập bản sao JSON</label><input type="file" id="import" accept="application/json,.json"></p></section>${cloud?`<section class="card"><h2>Gemini</h2><div id="gemini-status">${geminiStatusView()}</div><button data-action="ai-status">Kiểm tra lại</button></section><section class="card"><h2>Đổi mật khẩu</h2><form id="change-password-form" data-user-id="${esc(user.id)}"><label>Mật khẩu mới</label><input name="password" type="password" minlength="12" autocomplete="new-password" required><label>Nhập lại mật khẩu mới</label><input name="confirmPassword" type="password" minlength="12" autocomplete="new-password" required><button class="primary" style="margin-top:12px">Lưu mật khẩu</button></form></section>`:''}<button data-action="tab" data-id="today">Quay lại</button>`}
async function updatePassword(form,data){const owner=form.dataset.userId;if(!owner||user?.id!==owner)throw Error('Tài khoản đăng nhập đã thay đổi. Tải lại dữ liệu rồi thử lại.');if(data.password!==data.confirmPassword)throw Error('Hai mật khẩu chưa khớp.');if(data.password.length<12)throw Error('Mật khẩu cần có ít nhất 12 ký tự.');const {data:sessionData,error:sessionError}=await db.auth.getSession();if(sessionError||sessionData.session?.user?.id!==owner)throw Error('Tài khoản đăng nhập đã thay đổi. Tải lại dữ liệu rồi thử lại.');const {data:updated,error}=await db.auth.updateUser({password:data.password});if(error)throw error;if(user?.id!==owner||updated.user?.id!==owner)throw Error('Tài khoản đăng nhập đã thay đổi. Tải lại dữ liệu rồi thử lại.');form.reset();say('Đã đổi mật khẩu.')}
function login(){return `<h1>Lexi</h1><section class="card"><h2>Đăng nhập để đồng bộ</h2><p class="muted">Dùng cùng tài khoản trên iPhone và laptop.</p><form id="login-form"><label>Email</label><input type="email" name="email" required autocomplete="username"><label>Mật khẩu</label><input type="password" name="password" required autocomplete="current-password"><button class="primary" style="width:100%;margin-top:18px">Đăng nhập</button></form></section>`}
function manual(){
  const fields=[
    ['word','Từ',true],['ipa','IPA / Pinyin',false],['pos','Từ loại',false],
    ['meaning','Nghĩa tiếng Việt',true],['definition','Định nghĩa',false],
    ['example','Câu ví dụ',false],['translation','Dịch ví dụ',false],
    ['level','Cấp độ (ví dụ B2, HSK1)',false]
  ];
  root.innerHTML=`<h1>Nhập từ thủ công</h1><section class="card"><label for="manual-paste">Dán nhiều thông tin cùng lúc</label><textarea id="manual-paste" class="manual-paste" rows="8" placeholder="Từ: resilient&#10;IPA: /rɪˈzɪliənt/&#10;Từ loại: tính từ&#10;Nghĩa tiếng Việt: kiên cường, có khả năng phục hồi&#10;Định nghĩa: able to recover quickly&#10;Cấp độ: B2&#10;Câu ví dụ: The team remained resilient.&#10;Dịch ví dụ: Nhóm vẫn giữ được sự kiên cường."></textarea><button type="button" data-action="parse-manual" style="margin-top:10px">Tách thông tin vào các ô</button><p class="muted">Dùng nhãn tiếng Việt hoặc tiếng Anh, ví dụ “Word:”, “IPA:”, “Meaning:”, “Example:”, “Level:”. Bạn cũng có thể dán một hàng từ bảng tính theo thứ tự Từ, IPA, Từ loại, Nghĩa, Định nghĩa, Ví dụ, Dịch ví dụ, Cấp độ.</p><p id="manual-paste-status" role="status" aria-live="polite"></p><form id="manual-form"><label>Ngôn ngữ</label><select name="lang"><option value="en">English</option><option value="zh">中文</option></select>${fields.map(([key,label,required])=>`<label>${label}${required?' *':''}</label><input name="${key}" ${required?'required':''} maxlength="${key==='word'?120:500}">`).join('')}<p class="muted">Chỉ cần nhập Từ và Nghĩa tiếng Việt. Các ô còn lại, gồm câu ví dụ, có thể bỏ trống.</p><button class="primary" style="margin-top:16px">Lưu từ</button></form></section><button data-action="tab" data-id="dict">Hủy</button>`;
}
function detail(c,now=Date.now()){
  const metadata=[c.ipa,c.pos,c.level].filter(Boolean).map(esc).join(' · ');
  const example=c.example||c.translation?`<div class="example">${c.example?`<p>${esc(c.example)}</p><button data-action="example" data-id="${c.id}">♪ Đọc ví dụ</button>`:''}${c.translation?`<p>${esc(c.translation)}</p>`:''}</div>`:'';
  const source=c.source?.url?`<p class="muted">Nguồn: <a href="${esc(c.source.url)}" target="_blank" rel="noopener noreferrer">${esc(c.source.name||'Wiktionary')}</a></p>`:'';
  root.innerHTML=`<h1>Chi tiết từ</h1><section class="card"><div class="between"><h2 class="word">${esc(c.word)}</h2><button class="icon" data-action="listen" data-id="${c.id}">♪</button></div>${metadata?`<p class="muted">${metadata}</p>`:''}${c.definition?`<p>${esc(c.definition)}</p>`:''}<h2>${esc(c.meaning)}</h2>${example}${source}<p data-review-timing="${esc(c.id)}">Ôn lại: ${esc(reviewDueLabel(c,now))}</p><p>Khoảng cách hiện tại: ${c.interval_days>=1?c.interval_days+' ngày':c.last_review?'10 phút':'—'}</p><p>Lịch sử: ${(c.history||[]).length} lượt · ${c.lapses||0} lần quên</p><div id="audio-slot"></div><button data-action="edit" data-id="${c.id}">Chỉnh sửa từ</button> <button class="red" data-action="delete" data-id="${c.id}">Xóa từ</button></section><button data-action="detail-back">Quay lại</button>`;
}

function refreshReviewViews(now=Date.now()){
  updateDailyRecallView(now);
  const heading=document.querySelector('[data-today-heading]');
  if(heading)heading.innerHTML=todayHeading(new Date(now));
  const summary=document.querySelector('[data-review-summary]');
  if(summary)summary.outerHTML=reviewSummary(now);
  const calendarView=document.getElementById('review-calendar');
  if(calendarView)calendarView.outerHTML=calendar(now);
  const wordResults=document.getElementById('word-list');
  if(wordResults)wordResults.innerHTML=wordList(now);
  for(const target of document.querySelectorAll('[data-review-timing]')){
    const card=cards.find(item=>item.id===target.dataset.reviewTiming);
    if(card)target.textContent=`Ôn lại: ${reviewDueLabel(card,now)}`;
  }
}
function render(){
  swipe?.reset();
  renderNav();
  if(accountLoading){nav.classList.add('hidden');root.innerHTML='<section class="card"><p role="status">Đang tải dữ liệu tài khoản…</p></section>';return;}
  if(accountLoadError){nav.classList.add('hidden');root.innerHTML=`<section class="card"><p role="alert">Không tải được dữ liệu tài khoản: ${esc(accountLoadError)}</p><button data-action="retry-account-load">Thử lại</button> <button data-action="logout">Đăng xuất</button></section>`;return;}
  root.innerHTML=tab==='login'?login():tab==='study'?study():tab==='dict'?dict():tab==='pairs'||tab==='edit'?'':tab==='progress'?progress():tab==='settings'?settings():today();
  window.scrollTo(0,0);
  prefetchStudy();
  scheduleDailyRecallRefresh();
}
async function ai(body,{owner=user,signal,timeoutMs}={}){
  return callGemini({db,config:cfg,user:owner},body,{signal,timeoutMs});
}
async function listen(card,example){
  const text=example?card.example:card.word;
  if(!cloud){
    if(!('speechSynthesis' in window))throw Error('Trình duyệt không hỗ trợ đọc.');
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang=card.lang==='zh'?'zh-CN':'en-GB';
    speechSynthesis.speak(utterance);
    say('Giọng hệ thống (chưa kết nối Gemini)');
    return;
  }
  const scope=captureAccountScope();
  if(window.AudioContext||window.webkitAudioContext){
    audioCtx??=new (window.AudioContext||window.webkitAudioContext)();
    audioCtx.resume().catch(()=>{});
  }
  const cache=getAudioCache();
  const blob=await cache.get(card.lang,text,{create:false})||await (async()=>{
    say('Đang tạo và lưu giọng đọc lần đầu…');
    return cache.get(card.lang,text);
  })();
  if(!isCurrentAccount(scope))return;
  const bytes=await blob.arrayBuffer();
  try{
    if(!audioCtx)throw Error();
    const decoded=await audioCtx.decodeAudioData(bytes.buffer.slice(0));
    await audioCtx.resume();
    if(!isCurrentAccount(scope)||audioCtx.state!=='running')throw Error();
    const source=audioCtx.createBufferSource();
    source.buffer=decoded;
    source.connect(audioCtx.destination);
    source.start();
  }catch{
    if(!isCurrentAccount(scope))return;
    let slot=document.getElementById('audio-slot');
    if(!slot){slot=document.createElement('div');root.prepend(slot);}
    const audio=document.createElement('audio');
    audio.controls=true;
    audio.className='audio-control';
    const previous=slot.querySelector('audio');
    if(previous?.src?.startsWith('blob:'))URL.revokeObjectURL(previous.src);
    audio.src=URL.createObjectURL(blob);
    slot.replaceChildren(audio);
    say('Nhấn Play để nghe.');
  }
}
// Never overwrite an existing card or reset its review history during bulk import.
async function saveBulk(items,scope=captureAccountScope()){
  await verifyCurrentAccount(scope);
  await load();
  if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
  const seen=new Set(cards.filter(card=>card.lang==='en').map(card=>canonical(card.word)));
  const list=[];
  for(const item of items){
    const word=canonical(item.word),surface=canonical(item.surface);
    if(seen.has(word)||seen.has(surface))continue;
    seen.add(word);seen.add(surface);
    list.push(newCard({...item,word,lang:'en'}));
  }
  if(!list.length)return 0;
  const inserted=await getVocabStore(scope.owner).insertNew(list);
  if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
  vocabRevision++;
  try{await load();}catch{say('Đã lưu từ, cần làm mới để xem kho từ.');}
  return inserted;
}
async function saveManualPairs(batch,scope=captureAccountScope(),{retry=false}={}){
  if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
  const store=getVocabStore(scope.owner),keyOf=card=>`${card.lang}:${norm(card.word)}`;
  let alreadyAdded=0,duplicates=0,toInsert=batch;
  if(retry){
    const latest=await store.list();
    if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
    const byKey=new Map(latest.map(card=>[keyOf(card),card]));
    toInsert=[];
    for(const card of batch){
      const existing=byKey.get(keyOf(card));
      if(!existing)toInsert.push(card);
      else if(existing.id===card.id)alreadyAdded++;
      else duplicates++;
    }
  }
  if(toInsert.length){
    await verifyCurrentAccount(scope);
    try{
      const inserted=await store.insertNew(toInsert);
      if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
      alreadyAdded+=inserted;
      duplicates+=toInsert.length-inserted;
    }catch(cause){
      if(!isCurrentAccount(scope))throw cause;
      const latest=await store.list();
      if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
      const byKey=new Map(latest.map(card=>[keyOf(card),card]));
      const missing=[];
      for(const card of toInsert){
        const existing=byKey.get(keyOf(card));
        if(!existing)missing.push(card);
        else if(existing.id===card.id)alreadyAdded++;
        else duplicates++;
      }
      if(missing.length){
        if(cause?.code==='DB_TIMEOUT')throw cause;
        await verifyCurrentAccount(scope);
        const inserted=await store.insertNew(missing);
        if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
        alreadyAdded+=inserted;
        duplicates+=missing.length-inserted;
      }
    }
  }
  if(alreadyAdded+duplicates<batch.length)throw Error('Chưa xác nhận lưu đủ danh sách. Hãy thử lưu lại.');
  vocabRevision++;
  try{
    const refreshed=await load();
    if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
    if(!refreshed)throw Error('Chưa làm mới được kho từ.');
  }catch(cause){
    if(!isCurrentAccount(scope))throw cause;
    return {added:alreadyAdded,duplicates,refreshNeeded:true};
  }
  return {added:alreadyAdded,duplicates,refreshNeeded:false};
}
async function add(c){
  const fields=['ipa','pos','meaning','definition','example','translation','level'];
  c={...c,word:String(c.word??'').trim()};
  for(const field of fields)c[field]=String(c[field]??'').trim();
  if(!c.word||!c.meaning)throw Error('Hãy nhập từ và nghĩa tiếng Việt.');
  if(cards.some(item=>item.lang===c.lang&&norm(item.word)===norm(c.word))){
    throw Error('Từ này đã có trong kho.');
  }
  const scope=captureAccountScope();
  const result=await insertWordCard(newCard(c),scope);
  if(result==='duplicate')throw Error('Từ này đã có trong kho.');
  if(!isCurrentAccount(scope))return;
  tab='dict';render();say('Đã lưu từ mới');
}
function exportData(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([serializeBackup(cards)],{type:'application/json'}));a.download='lexi-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function editPendingImport(id){
  const row=englishImport?.snapshot().rows.find(item=>item.id===id);
  if(!row||row.status==='local')return;
  const scope=captureAccountScope();
  const draft={id:row.id,word:row.word,lang:'en',ipa:'',pos:'',meaning:'',definition:'',example:'',translation:'',level:'',last_review:null,due_at:null,interval_days:0,stability:0,successes:0,lapses:0,history:[],...(row.data||{})};
  editorView?.dispose();
  tab='edit';renderNav();window.scrollTo(0,0);
  editorView=mountCardEditor(root,draft,{
    saveCard:async updated=>{
      await verifyCurrentAccount(scope);
      const result=await requireEnglishImport().completeManually(id,updated);
      if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
      if(result.status==='duplicate')say(`Từ “${updated.word}” đã có trong kho.`);
      else say(`Đã lưu từ “${updated.word}”.`);
    },
    close:word=>{
      editorView?.dispose();editorView=null;
      if(!isCurrentAccount(scope))return;
      filter=word||row.word;langFilter='all';tab='dict';render();
    }
  });
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-action="retry-account-load"]');if(!b)return;e.preventDefault();e.stopImmediatePropagation();void locked(retryAccountLoad)},true);
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  const card=cards.find(item=>item.id===id);
  if(action==='reveal'){revealed=true;render();return;}
  if(action==='settings'){tab='settings';render();void refreshGeminiStatus();return;}
  if(action==='ai-status'){void refreshGeminiStatus();return;}
  if(action==='retry-word-import'){wordImport?.retry(id);return;}
  if(action==='retry-online-import'){void (async()=>requireEnglishImport().retry(id))().catch(error=>say(error?.message||String(error)));return;}
  if(action==='correct-import'){
    let importer;
    try{importer=requireEnglishImport();}catch(error){say(error?.message||String(error));return;}
    const row=importer.snapshot().rows.find(item=>item.id===id);
    if(!row)return;
    const corrected=prompt('Nhập lại từ tiếng Anh:',row.word);
    if(corrected?.trim())void importer.correctWord(id,corrected).then(()=>say('Đã cập nhật từ.')).catch(error=>say(error?.message||String(error)));
    return;
  }
  if(action==='complete-import'){editPendingImport(id);return;}
  if(action==='remove-import'){
    let importer;
    try{importer=requireEnglishImport();}catch(error){say(error?.message||String(error));return;}
    const row=importer.snapshot().rows.find(item=>item.id===id);
    if(!row||!confirm(`Hủy yêu cầu nhập “${row.word}”?`))return;
    void importer.remove(id).then(()=>say('Đã hủy yêu cầu nhập.')).catch(error=>say(error?.message||String(error)));
    return;
  }
  if(action==='resume-ai'){textRunner?.resume();return;}
  if(action==='grade'){void gradeStudyCard(button.dataset.cardId,id==='1');return;}
  void locked(async()=>{
    switch(action){
      case 'tab':
        tab=id;
        if(cloud&&id!=='study')await load();
        render();
        break;
      case 'pairs':{
        const scope=captureAccountScope();
        if(cloud)await load();
        await verifyCurrentAccount(scope);
        pairsView?.dispose();
        tab='pairs';renderNav();window.scrollTo(0,0);
        pairsView=mountPairs(root,{
          getKnownWords:lang=>cards.filter(card=>card.lang===lang).map(card=>card.word),
          savePairs:(batch,options)=>saveManualPairs(batch,scope,options),
          close:search=>{
            pairsView?.dispose();pairsView=null;
            if(!isCurrentAccount(scope))return;
            if(search){filter=search;langFilter='all';}
            tab='dict';render();
          }
        });
        break;
      }
      case 'edit':{
        if(!card)break;
        const scope=captureAccountScope();
        let searchWord=card.word;
        editorView?.dispose();
        tab='edit';renderNav();window.scrollTo(0,0);
        editorView=mountCardEditor(root,card,{
          saveCard:async updated=>{
            await verifyCurrentAccount(scope);
            await save([updated],scope);
            if(!isCurrentAccount(scope))throw Error('Tài khoản đăng nhập đã thay đổi.');
            searchWord=updated.word;
            say(`Đã lưu thay đổi cho “${updated.word}”.`);
          },
          close:word=>{
            editorView?.dispose();editorView=null;
            if(!isCurrentAccount(scope))return;
            filter=searchWord||word||'';langFilter='all';
            tab='dict';render();
          }
        });
        break;
      }
      case 'bulk':{
        if(!cloud||!user)throw Error('Cần đăng nhập để nhập từ bằng AI.');
        await load();
        const scope=captureAccountScope();
        const runner=getTextRunner();
        tab='bulk';renderNav();window.scrollTo(0,0);
        bulkView=mountBulk(root,{
          ai:(body,options)=>runner.run(body,options),
          resumeAI:()=>runner.resume(),
          getKnown:()=>cards.filter(item=>item.lang==='en').map(item=>item.word),
          saveCards:items=>saveBulk(items,scope),
          close:message=>{
            bulkView?.dispose();bulkView=null;
            if(!isCurrentAccount(scope))return;
            tab='dict';render();if(message)say(message);
          }
        });
        break;
      }
      case 'seed':await addSeeds();break;
      case 'manual':manual();break;
      case 'parse-manual':{
        const form=document.getElementById('manual-form');
        const status=document.getElementById('manual-paste-status');
        const fields=parseManualPaste(document.getElementById('manual-paste')?.value);
        const entries=Object.entries(fields);
        if(!entries.length){status.textContent='Chưa nhận ra nhãn thông tin. Hãy dùng mẫu “Từ: …”, “Nghĩa tiếng Việt: …” rồi bấm lại.';break;}
        for(const [name,value] of entries){
          const input=form.elements.namedItem(name);
          if(input)input.value=value;
        }
        status.textContent=`Đã tách ${entries.length} mục. Kiểm tra lại thông tin, rồi bấm Lưu từ.`;
        break;
      }
      case 'detail':if(card)detail(card);break;
      case 'calendar-day':calendarOffset=Number(id);calendarAll=false;showCalendar();break;
      case 'calendar-prev':calendarWeek=Math.max(0,calendarWeek-7);calendarOffset=calendarWeek;calendarAll=false;showCalendar();break;
      case 'calendar-next':calendarWeek=Math.min(364,calendarWeek+7);calendarOffset=calendarWeek;calendarAll=false;showCalendar();break;
      case 'calendar-today':calendarOffset=0;calendarWeek=0;calendarAll=false;showCalendar();break;
      case 'calendar-all':calendarAll=!calendarAll;showCalendar();break;
      case 'detail-back':if(tab==='progress'||tab==='today')showCalendar();else render();break;
      case 'start':{
        if(cloud)await load();
        const plan=currentPlan();
        sessionMode=id||'review';
        const selected=sessionMode==='review'?plan.batch:
          plan.ready.length?[]:sessionMode==='new'?plan.recommended:
          plan.recommended.length?[]:plan.extra;
        if(!selected.length){say('Lịch đã thay đổi. Hãy kiểm tra kế hoạch hiện tại.');render();break;}
        queue=selected.map(item=>item.id);cursor=0;revealed=false;tab='study';render();
        break;
      }
      case 'listen':case 'example':if(card)await listen(card,action==='example');break;
      case 'sync':await load();render();say('Đã làm mới dữ liệu');break;
      case 'logout':{
        const {error}=await db.auth.signOut();
        if(error)throw error;
        await changeAccount(null);
        break;
      }
      case 'export':exportData();break;
      case 'delete':{
        if(!card||!confirm('Xóa '+card.word+' và toàn bộ lịch sử?'))return;
        const scope=captureAccountScope();
        await verifyCurrentAccount(scope);
        await getVocabStore(scope.owner).remove(card.id);
        if(!isCurrentAccount(scope))return;
        cards=cards.filter(item=>item.id!==card.id);vocabRevision++;
        tab='dict';render();break;
      }
    }
  });
});
document.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target;
  const data=Object.fromEntries(new FormData(form));
  if(form.id==='add-form'){
    if(!cloud||!user){say('Cần đăng nhập và kết nối Supabase để dùng Gemini.');return;}
    const input=form.elements.namedItem('word'),button=form.querySelector('button[type="submit"],button:not([type])');
    if(button)button.disabled=true;
    try{
      const result=data.lang==='en'
        ? await requireEnglishImport().enqueue({word:data.word})
        : getWordImport().enqueue({word:data.word,lang:data.lang});
      if(!result.accepted){
        say(result.reason==='known'?'Từ này đã có trong kho.':
          result.reason==='pending'?'Từ này đã nằm trong danh sách chờ.':'Hãy nhập một từ hợp lệ.');
        return;
      }
      input.value='';input.focus();
    }catch(error){say(error?.message||'Chưa lưu được yêu cầu trên thiết bị này. Từ vẫn còn trong ô nhập.');}
    finally{if(button)button.disabled=false;}
    return;
  }
  if(form.id==='card-editor-form')return;
  void locked(async()=>{
    if(form.id==='login-form'){
      const {data:loginData,error}=await db.auth.signInWithPassword(data);
      if(error)throw error;
      await changeAccount(loginData.user);
    }else if(form.id==='change-password-form'){
      await updatePassword(form,data);
    }else if(form.id==='manual-form'){
      await add(data);
    }
  });
});
document.addEventListener('input',e=>{if(e.target.id==='search'){filter=e.target.value;updateDictionaryResults();}});
document.addEventListener('change',event=>{
  if(event.target.id==='lang-filter'){
    langFilter=event.target.value;
    updateDictionaryResults();
  }
  if(event.target.id==='import'&&event.target.files[0]){
    const file=event.target.files[0];
    void locked(async()=>{
      const scope=captureAccountScope();
      const fresh=parseBackup(await file.text(),cards);
      for(let index=0;index<fresh.length;index+=100){
        await save(fresh.slice(index,index+100),scope);
      }
      if(!isCurrentAccount(scope))return;
      render();say('Đã nhập '+fresh.length+' từ; bỏ qua từ trùng');
    });
  }
});
async function init(){try{if(cloud){const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');db=createLexiSupabaseClient(createClient,cfg.supabaseUrl,cfg.supabaseKey);db.auth.onAuthStateChange((_event,session)=>{queueMicrotask(()=>{void changeAccount(session?.user||null)})});const {data,error}=await db.auth.getSession();if(error)throw error;if(!data.session?.user){tab='login';render();return}await changeAccount(data.session.user);return}await load();render()}catch(e){root.textContent='Không thể khởi động: '+e.message}}
swipe=bindStudySwipe(root,{canGrade:canGradeStudyCard,onGrade:gradeStudyCard});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'){
    refreshReviewViews(Date.now());
    scheduleDailyRecallRefresh();
  }
});
scheduleDailyRecallRefresh();
init();
