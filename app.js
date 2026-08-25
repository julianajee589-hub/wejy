const KEY='we-memory-lab-data-v4';
const OLD_KEYS=['we-memory-lab-data-v3','we-memory-lab-data-v2'];
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const clone=x=>JSON.parse(JSON.stringify(x));
let timerHandles={template:null,timed:null};
let templateDeadline=0,timedDeadline=0;
let timedStartedAt=0;

function defaultState(){
  return {
    version:4,
    questions:clone(window.DEFAULT_QUESTIONS||[]),
    personalNotes:{},
    timedHistory:{},
    settings:{templateMinutes:8,lastUnderstandId:null,lastTimedId:null}
  };
}

function loadState(){
  try{
    const raw=localStorage.getItem(KEY);
    if(raw) return normalizeState(JSON.parse(raw));
    for(const key of OLD_KEYS){
      const old=localStorage.getItem(key);
      if(old){
        const prev=JSON.parse(old);
        const s=defaultState();
        if(Array.isArray(prev.questions)&&prev.questions.length) s.questions=prev.questions;
        return normalizeState(s);
      }
    }
  }catch(e){console.warn('读取本地数据失败',e)}
  return defaultState();
}

function normalizeState(s){
  const base=defaultState();
  return {
    ...base,...s,version:4,
    questions:Array.isArray(s.questions)&&s.questions.length?s.questions:base.questions,
    personalNotes:s.personalNotes||{},
    timedHistory:s.timedHistory||{},
    settings:{...base.settings,...(s.settings||{})}
  };
}

let state=loadState();

function save(){localStorage.setItem(KEY,JSON.stringify(state))}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),1700)}
function words(s=''){return (String(s).trim().match(/[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g)||[])}
function normWord(w=''){return String(w).toLowerCase().replace(/’/g,"'")}
function timeText(sec){sec=Math.max(0,Math.ceil(sec));return `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`}
function insertBlank(id){const el=$('#'+id),start=el.selectionStart,end=el.selectionEnd;el.setRangeText('【】',start,end,'end');el.focus();updateCounts()}

function go(id){
  $$('.page').forEach(x=>x.classList.toggle('active',x.id===id));
  $$('.tabs button').forEach(x=>x.classList.toggle('active',x.dataset.page===id));
  if(id==='understand') renderUnderstand();
  if(id==='timed') renderTimedQuestion();
  window.scrollTo({top:0,behavior:'smooth'});
}

function init(){
  Object.keys(DEFAULT_STRUCTURE_TEMPLATES||{}).forEach(k=>$('#templateType').add(new Option(k,k)));
  $('#templateMinutes').value=state.settings.templateMinutes||8;
  fillQuestionSelects();
  $('#understandSearch').addEventListener('input',filterUnderstandQuestions);
  $('#understandQuestion').addEventListener('change',()=>{state.settings.lastUnderstandId=+$('#understandQuestion').value;save();renderUnderstand()});
  $('#timedQuestion').addEventListener('change',()=>{state.settings.lastTimedId=+$('#timedQuestion').value;save();resetTimedPractice(false);renderTimedQuestion()});
  $('#templateInput').addEventListener('input',updateCounts);
  $('#timedInput').addEventListener('input',updateCounts);
  $$('.tabs button').forEach(b=>b.onclick=()=>go(b.dataset.page));
  updateCounts();
  renderUnderstand();
  renderTimedQuestion();
  if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});
}

function fillQuestionSelects(){
  ['understandQuestion','timedQuestion'].forEach(id=>{
    const sel=$('#'+id);sel.innerHTML='';
    state.questions.forEach(q=>sel.add(new Option(`${String(q.id).padStart(2,'0')}｜${q.titleZh}｜${q.titleEn}`,q.id)));
  });
  const first=state.questions[0]?.id;
  $('#understandQuestion').value=state.questions.some(q=>q.id===state.settings.lastUnderstandId)?state.settings.lastUnderstandId:first;
  $('#timedQuestion').value=state.questions.some(q=>q.id===state.settings.lastTimedId)?state.settings.lastTimedId:first;
  $('#understandCount').textContent=state.questions.length;
}

function qById(id){return state.questions.find(q=>q.id===+id)}
function currentUnderstand(){const sel=$('#understandQuestion');if(!sel||!sel.options.length)return null;return qById(sel.value)||null}
function currentTimed(){return qById($('#timedQuestion').value)||state.questions[0]}

function filterUnderstandQuestions(){
  const term=$('#understandSearch').value.trim().toLowerCase();
  const current=+$('#understandQuestion').value;
  const list=state.questions.filter(q=>`${q.id} ${q.titleZh} ${q.titleEn} ${q.question} ${q.structure}`.toLowerCase().includes(term));
  const sel=$('#understandQuestion');sel.innerHTML='';
  list.forEach(q=>sel.add(new Option(`${String(q.id).padStart(2,'0')}｜${q.titleZh}｜${q.titleEn}`,q.id)));
  if(list.some(q=>q.id===current)) sel.value=current;
  else if(list.length){sel.value=list[0].id;state.settings.lastUnderstandId=list[0].id;save()}
  renderUnderstand();
}

function jumpQuestion(delta,module){
  const sel=module==='understand'?$('#understandQuestion'):$('#timedQuestion');
  if(!sel.options.length)return;
  let idx=sel.selectedIndex+delta;idx=(idx+sel.options.length)%sel.options.length;sel.selectedIndex=idx;
  if(module==='understand'){
    state.settings.lastUnderstandId=+sel.value;save();renderUnderstand();
  }else{
    state.settings.lastTimedId=+sel.value;save();resetTimedPractice(false);renderTimedQuestion();
  }
}

function highlightEssay(essay=''){
  const safe=esc(essay);
  return safe.replace(/【([^】]+)】/g,'<mark class="fill-highlight">【$1】</mark>');
}

function renderUnderstand(){
  const q=currentUnderstand();
  if(!q){$('#understandContent').innerHTML='<div class="panel empty-state">没有匹配题目。</div>';return}
  const note=state.personalNotes[q.id]||{understanding:'',memory:''};
  $('#understandContent').innerHTML=`
    <div class="question-header panel">
      <div><p class="question-no">WE ${String(q.id).padStart(2,'0')}</p><h2>${esc(q.titleZh)} <span>${esc(q.titleEn)}</span></h2><p>${esc(q.question)}</p></div>
      <div class="meta-chip">${esc(q.structure||'')}</div>
    </div>
    <div class="understand-grid">
      <div class="panel essay-study">
        <div class="panel-title"><div><p class="eyebrow">MODEL ESSAY</p><h2>范文</h2></div><span class="legend"><i></i>【非模版内容】</span></div>
        <div class="essay-text">${highlightEssay(q.essay)}</div>
      </div>
      <div class="notes-column">
        <div class="panel source-notes">
          <div class="panel-title"><div><p class="eyebrow">SOURCE STRUCTURE</p><h2>原结构笔记</h2></div></div>
          <div class="source-summary"><b>题目核心</b><p>${esc(q.core||'')}</p><b>人话</b><p>${esc(q.plain||'')}</p></div>
          <details><summary>展开 B1 / B2 结构笔记</summary><div class="preline">${esc(q.notes||'')}</div></details>
        </div>
        <div class="panel personal-note-card">
          <div class="note-head"><div><p class="eyebrow">MY NOTE 01</p><h2>理解笔记</h2></div><span id="understandingSaved">自动保存</span></div>
          <textarea id="understandingNote" placeholder="写你真正需要理解的逻辑，例如：为什么这里用这个论点？B1→Why→Example→Result 如何连接？">${esc(note.understanding||'')}</textarea>
        </div>
        <div class="panel personal-note-card">
          <div class="note-head"><div><p class="eyebrow">MY NOTE 02</p><h2>记忆笔记</h2></div><span id="memorySaved">自动保存</span></div>
          <textarea id="memoryNote" placeholder="写帮助你回忆的线索，例如：关键词链、中文提示、容易忘的 chunk、首字母提示。">${esc(note.memory||'')}</textarea>
        </div>
      </div>
    </div>`;
  $('#understandingNote').addEventListener('input',()=>savePersonalNote(q.id,'understanding',$('#understandingNote').value,'understandingSaved'));
  $('#memoryNote').addEventListener('input',()=>savePersonalNote(q.id,'memory',$('#memoryNote').value,'memorySaved'));
}

let noteTimers={};
function savePersonalNote(id,key,value,labelId){
  state.personalNotes[id]=state.personalNotes[id]||{understanding:'',memory:''};
  state.personalNotes[id][key]=value;
  const label=$('#'+labelId);if(label)label.textContent='保存中…';
  clearTimeout(noteTimers[key]);
  noteTimers[key]=setTimeout(()=>{save();const x=$('#'+labelId);if(x)x.textContent='已保存'},450);
}

function startTemplateTimer(){
  clearInterval(timerHandles.template);
  const min=Math.max(1,Math.min(60,+$('#templateMinutes').value||8));
  state.settings.templateMinutes=min;save();
  templateDeadline=Date.now()+min*60000;
  $('#templateInput').value='';$('#templateInput').focus();
  $('#templateStatus').textContent='默写中';
  $('#templateResult').className='empty-state';$('#templateResult').innerHTML='计时中。完成后点击“完成并批改”。';
  timerHandles.template=setInterval(tickTemplate,250);tickTemplate();updateCounts();
}
function tickTemplate(){
  const left=(templateDeadline-Date.now())/1000;$('#templateTimer').textContent=timeText(left);
  if(left<=0){clearInterval(timerHandles.template);timerHandles.template=null;$('#templateStatus').textContent='时间到';toast('模版默写时间到')}
}
function resetTemplatePractice(){
  clearInterval(timerHandles.template);timerHandles.template=null;templateDeadline=0;
  $('#templateInput').value='';$('#templateTimer').textContent=timeText((+$('#templateMinutes').value||8)*60);$('#templateStatus').textContent='未开始';
  $('#templateResult').className='empty-state';$('#templateResult').textContent='完成默写后，这里会显示固定结构准确率、【】数量是否一致，以及主要漏写内容。';updateCounts();
}

function stripPlaceholders(s=''){
  return String(s).replace(/【[^】]*】/g,' __BLANK__ ');
}
function tokeniseTemplate(s=''){
  return stripPlaceholders(s).match(/__BLANK__|[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g)?.map(x=>x==='__BLANK__'?x:normWord(x))||[];
}
function lcsDiff(expected,user){
  const n=expected.length,m=user.length;
  const dp=Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++)dp[i][j]=expected[i-1]===user[j-1]?dp[i-1][j-1]+1:Math.max(dp[i-1][j],dp[i][j-1]);
  let i=n,j=m,missing=[],extra=[];
  while(i>0||j>0){
    if(i>0&&j>0&&expected[i-1]===user[j-1]){i--;j--}
    else if(j>0&&(i===0||dp[i][j-1]>=dp[i-1][j])){extra.push(user[j-1]);j--}
    else{missing.push(expected[i-1]);i--}
  }
  return {match:dp[n][m],missing:missing.reverse(),extra:extra.reverse()};
}
function checkTemplate(){
  const input=$('#templateInput').value.trim();if(!input){toast('请先默写模版');return}
  const answer=DEFAULT_STRUCTURE_TEMPLATES[$('#templateType').value];
  const expected=tokeniseTemplate(answer),user=tokeniseTemplate(input),d=lcsDiff(expected,user);
  const fixedExpected=expected.filter(x=>x!=='__BLANK__'),fixedUser=user.filter(x=>x!=='__BLANK__');
  const fixedDiff=lcsDiff(fixedExpected,fixedUser);
  const acc=Math.round(fixedDiff.match/Math.max(1,fixedExpected.length)*100);
  const expectedBlanks=expected.filter(x=>x==='__BLANK__').length,userBlanks=user.filter(x=>x==='__BLANK__').length;
  const missing=fixedDiff.missing.filter((x,i,a)=>i===0||x!==a[i-1]).slice(0,18);
  $('#templateResult').className='result-content';
  $('#templateResult').innerHTML=`
    <div class="score-row"><div><strong>${acc}%</strong><span>固定结构覆盖率</span></div><div><strong>${userBlanks}/${expectedBlanks}</strong><span>【】填充位</span></div></div>
    <div class="diagnosis ${acc>=95&&userBlanks===expectedBlanks?'good':'warn'}"><b>${acc>=95&&userBlanks===expectedBlanks?'结构已经比较稳定':'优先修复固定结构，不要先纠结具体题目内容'}</b><p>${missing.length?'主要漏写/错序词：'+missing.map(esc).join(' · '):'没有明显固定词遗漏。'}</p></div>
    <details class="answer-details"><summary>查看标准模版</summary><div class="preline template-answer">${highlightEssay(answer)}</div></details>`;
  $('#templateStatus').textContent='已批改';
}
function showTemplateAnswer(){
  const answer=DEFAULT_STRUCTURE_TEMPLATES[$('#templateType').value];
  $('#templateResult').className='result-content';
  $('#templateResult').innerHTML=`<details open class="answer-details"><summary>标准模版</summary><div class="preline template-answer">${highlightEssay(answer)}</div></details>`;
}

function renderTimedQuestion(){
  const q=currentTimed();if(!q)return;
  const h=state.timedHistory[q.id]||[];
  const last=h[h.length-1];
  $('#timedQuestionCard').innerHTML=`
    <div class="prompt-top"><div><p class="question-no">WE ${String(q.id).padStart(2,'0')}</p><h2>${esc(q.titleZh)} <span>${esc(q.titleEn)}</span></h2></div><div class="meta-chip">${esc(q.structure||'')}</div></div>
    <p class="exam-prompt">${esc(q.question)}</p>
    <div class="prompt-foot"><span>标准范文约 ${words(q.essay).length} 词</span><span>${last?`上次 ${last.accuracy}% · ${Math.round(last.seconds/60)} 分钟`:'尚无练习记录'}</span></div>`;
}
function pickRandomTimed(){
  if(!state.questions.length)return;
  const current=+$('#timedQuestion').value;
  const pool=state.questions.filter(q=>q.id!==current);
  const q=pool[Math.floor(Math.random()*pool.length)]||state.questions[0];
  $('#timedQuestion').value=q.id;state.settings.lastTimedId=q.id;save();resetTimedPractice(false);renderTimedQuestion();
}
function startTimedPractice(){
  clearInterval(timerHandles.timed);
  timedStartedAt=Date.now();timedDeadline=timedStartedAt+20*60000;
  $('#timedInput').disabled=false;$('#timedInput').value='';$('#timedInput').focus();
  $('#timedSubmitBtn').disabled=false;$('#timedStatus').textContent='默写中';$('#timedStartBtn').disabled=true;
  $('#timedResult').classList.add('hidden');
  timerHandles.timed=setInterval(tickTimed,250);tickTimed();updateCounts();
}
function tickTimed(){
  const left=(timedDeadline-Date.now())/1000;$('#timedTimer').textContent=timeText(left);
  if(left<=0){clearInterval(timerHandles.timed);timerHandles.timed=null;$('#timedStatus').textContent='时间到';toast('20分钟到，可以立即提交批改')}
}
function resetTimedPractice(clear=true){
  clearInterval(timerHandles.timed);timerHandles.timed=null;timedStartedAt=0;timedDeadline=0;
  $('#timedTimer').textContent='20:00';$('#timedStatus').textContent='未开始';$('#timedStartBtn').disabled=false;$('#timedSubmitBtn').disabled=true;$('#timedInput').disabled=true;
  if(clear)$('#timedInput').value='';$('#timedResult').classList.add('hidden');updateCounts();
}

function fullTokens(s=''){return words(s).map(normWord)}
function submitTimedPractice(){
  const text=$('#timedInput').value.trim();if(!text){toast('请先完成默写');return}
  const q=currentTimed();const expected=fullTokens(q.essay),user=fullTokens(text),d=lcsDiff(expected,user);
  const recall=Math.round(d.match/Math.max(1,expected.length)*100);
  const precision=Math.round(d.match/Math.max(1,user.length)*100);
  const accuracy=Math.round((recall+precision)/2);
  const seconds=Math.max(1,Math.round((Date.now()-timedStartedAt)/1000));
  state.timedHistory[q.id]=state.timedHistory[q.id]||[];
  state.timedHistory[q.id].push({at:new Date().toISOString(),accuracy,recall,precision,seconds,words:user.length});
  if(state.timedHistory[q.id].length>20)state.timedHistory[q.id]=state.timedHistory[q.id].slice(-20);save();
  clearInterval(timerHandles.timed);timerHandles.timed=null;$('#timedStatus').textContent='已提交';$('#timedInput').disabled=true;$('#timedSubmitBtn').disabled=true;$('#timedStartBtn').disabled=false;
  const missUnique=[...new Set(d.missing)].slice(0,30),extraUnique=[...new Set(d.extra)].slice(0,20);
  $('#timedResult').classList.remove('hidden');
  $('#timedResult').innerHTML=`
    <div class="panel-title"><div><p class="eyebrow">RESULT</p><h2>本次默写结果</h2></div></div>
    <div class="score-row three"><div><strong>${accuracy}%</strong><span>综合匹配</span></div><div><strong>${recall}%</strong><span>标准内容召回</span></div><div><strong>${user.length}</strong><span>默写词数</span></div></div>
    <div class="result-grid">
      <div class="diagnosis"><b>主要漏写内容</b><p>${missUnique.length?missUnique.map(esc).join(' · '):'没有明显漏词。'}</p></div>
      <div class="diagnosis"><b>额外/可能写错内容</b><p>${extraUnique.length?extraUnique.map(esc).join(' · '):'没有明显额外词。'}</p></div>
    </div>
    <details class="answer-details"><summary>对照标准范文</summary><div class="essay-text compact">${highlightEssay(q.essay)}</div></details>
    <div class="memory-cue"><b>你的记忆笔记</b><p>${esc((state.personalNotes[q.id]||{}).memory||'这道题还没有添加记忆笔记。')}</p></div>`;
  $('#timedResult').scrollIntoView({behavior:'smooth',block:'start'});
}

function updateCounts(){
  if($('#templateWordCount'))$('#templateWordCount').textContent=words($('#templateInput')?.value||'').length;
  if($('#timedWordCount'))$('#timedWordCount').textContent=words($('#timedInput')?.value||'').length;
}

function exportData(){
  const payload={version:4,exportedAt:new Date().toISOString(),questions:state.questions,personalNotes:state.personalNotes,timedHistory:state.timedHistory,settings:state.settings};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`WE-Memory-Lab-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500);toast('备份已导出');
}
function importData(e){
  const f=e.target.files?.[0];if(!f)return;
  const r=new FileReader();r.onload=()=>{try{const x=JSON.parse(r.result);if(!Array.isArray(x.questions))throw Error('bad');state=normalizeState(x);save();fillQuestionSelects();renderUnderstand();renderTimedQuestion();toast('备份已导入')}catch{alert('备份文件格式不正确。')}};r.readAsText(f);e.target.value='';
}

init();
