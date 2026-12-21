/* Tepcon: expressive mascot with live Tokyo power-system commentary. */
(function(){
'use strict';
var card=document.querySelector('.tepcon-card');
if(!card||card.dataset.widgetReady==='1')return;
var bunny=card.querySelector('.tepcon-bunny'),bubble=card.querySelector('.tepcon-speech');
if(!bunny||!bubble)return;
card.dataset.widgetReady='1';
var STORE='denryoku_tepcon_position_v2',messageIndex=0,refreshStamp='';
var staticLines=[
 ['おはよう！今日も東京の電力需給をいっしょに見守ろうね！','happy'],
 ['予備率は「供給の余力」を見る数字だよ。需要と供給力もセットで確認しよう！','thinking'],
 ['インバランス価格は30分ごとに変わるよ。東京エリアの最新コマをチェックしてね！','curious'],
 ['データの「取得時刻」と「対象時刻」は別もの。ここを分けて見るのが監視のコツだよ！','wink'],
 ['太陽光の出力制御は、当日だけじゃなく翌日・翌々日の見通しも大切なんだ！','excited'],
 ['数字が更新されていないときは、需給が変わっていないのではなく、公表待ちかもしれないよ。','concerned'],
 ['北海道から九州まで、エリアを切り替えて比べてみよう！','happy'],
 ['ぼくの吹き出しをクリックすると、別のお話に切り替わるよ。たくさん聞いてね！','playful'],
 ['古い実績を「今の値」と思い込まないように、データの鮮度も確認しようね！','serious']
];
var messages=staticLines.slice(),x=0,y=100,xRatio=null,yRatio=null,drag=null,suppressClick=false,resizeFrame=0;
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function limits(){var r=card.getBoundingClientRect();return {maxX:Math.max(8,innerWidth-r.width-8),maxY:Math.max(8,innerHeight-r.height-8),width:r.width,height:r.height}}
function position(px,py,persist){
 var l=limits();x=clamp(px,8,l.maxX);y=clamp(py,8,l.maxY);
 card.style.setProperty('left',x+'px','important');card.style.setProperty('top',y+'px','important');
 card.style.setProperty('right','auto','important');card.style.setProperty('bottom','auto','important');card.style.setProperty('transform','none','important');
 if(persist){xRatio=l.maxX?x/l.maxX:1;yRatio=l.maxY?y/l.maxY:.15;try{localStorage.setItem(STORE,JSON.stringify({xRatio:xRatio,yRatio:yRatio}))}catch(e){}}
}
function restorePosition(){
 var saved=null;try{saved=JSON.parse(localStorage.getItem(STORE)||'null')}catch(e){}
 var l=limits();
 if(saved&&Number.isFinite(saved.xRatio)&&Number.isFinite(saved.yRatio)){xRatio=clamp(saved.xRatio,0,1);yRatio=clamp(saved.yRatio,0,1);position(xRatio*l.maxX,yRatio*l.maxY,false)}
 else{position(innerWidth-l.width-18,Math.max(86,Math.min(140,innerHeight*.15)),false);l=limits();xRatio=l.maxX?x/l.maxX:1;yRatio=l.maxY?y/l.maxY:.15}
}
function showMessage(i){
 if(!messages.length)return;
 messageIndex=(i+messages.length)%messages.length;
 var item=messages[messageIndex];bubble.textContent=item[0];card.dataset.mood=item[1]||'happy';
 card.classList.remove('is-speaking');void bubble.offsetWidth;card.classList.add('is-speaking');
 card.setAttribute('aria-label','テプコン：'+item[0]);
}
function nextMessage(){showMessage(messageIndex+1)}
bubble.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();nextMessage()});
bubble.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();nextMessage()}});
bubble.setAttribute('role','button');bubble.setAttribute('tabindex','0');bubble.setAttribute('aria-live','polite');
bubble.setAttribute('aria-label','クリックするとテプコンの話が切り替わるよ');
bunny.setAttribute('title','ドラッグしてテプコンを移動');bunny.style.cursor='grab';
var face=card.querySelector('.tepcon3d-head');
if(face){['left','right'].forEach(function(side){
 var brow=document.createElement('span');brow.className='tepcon3d-brow tepcon3d-brow-'+side;face.insertBefore(brow,face.firstChild);
 var cheek=document.createElement('span');cheek.className='tepcon3d-cheek tepcon3d-cheek-'+side;face.appendChild(cheek);
})}
bunny.addEventListener('pointerdown',function(e){
 if(e.pointerType==='mouse'&&e.button!==0)return;
 var r=card.getBoundingClientRect();drag={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top,sx:e.clientX,sy:e.clientY,moved:false};
 try{bunny.setPointerCapture(e.pointerId)}catch(err){}e.preventDefault();
});
bunny.addEventListener('pointermove',function(e){
 if(!drag||drag.id!==e.pointerId)return;
 if(!drag.moved&&Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy)<4)return;
 drag.moved=true;card.classList.add('is-dragging');position(e.clientX-drag.dx,e.clientY-drag.dy,false);e.preventDefault();
});
function endDrag(e){
 if(!drag||drag.id!==e.pointerId)return;
 var moved=drag.moved;drag=null;card.classList.remove('is-dragging');
 if(moved){position(x,y,true);suppressClick=true;setTimeout(function(){suppressClick=false},260)}
 try{bunny.releasePointerCapture(e.pointerId)}catch(err){}
}
bunny.addEventListener('pointerup',endDrag);bunny.addEventListener('pointercancel',endDrag);
card.addEventListener('click',function(e){if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false}},true);
window.addEventListener('resize',function(){if(resizeFrame)return;resizeFrame=requestAnimationFrame(function(){resizeFrame=0;var l=limits();position((xRatio===null?.9:xRatio)*l.maxX,(yRatio===null?.15:yRatio)*l.maxY,false)})});
function jstDate(){var p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),o={};p.forEach(function(x){o[x.type]=x.value});return o.year+'-'+o.month+'-'+o.day}
function parseDate(v){
 var s=String(v||'');if(!s)return NaN;
 if(/[zZ]|[+-]\d\d:?\d\d$/.test(s))return new Date(s).getTime();
 if(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s))return new Date(s.replace(' ','T')+':00+09:00').getTime();
 return new Date(s).getTime();
}
function dateLabel(v){var s=String(v||'').replace('T',' ').replace(/[+-]\d\d:\d\d$/,'');var m=s.match(/(\d{4})-(\d\d)-(\d\d)\s*(\d\d:\d\d)?/);return m?(Number(m[2])+'/'+Number(m[3])+(m[4]?' '+m[4]:'')):s}
function ageLabel(v){var t=parseDate(v);if(!Number.isFinite(t))return '時刻不明';var n=Math.max(0,Math.floor((Date.now()-t)/60000));return n<60?n+'分前':Math.floor(n/60)+'時間'+(n%60)+'分前'}
function fmt(v,d){var n=Number(v);return Number.isFinite(n)?n.toLocaleString('ja-JP',{minimumFractionDigits:d,maximumFractionDigits:d}):'—'}
function periodLabel(p){var a=(Number(p)-1)*30,b=a+30;function f(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}return f(a)+'〜'+(b===1440?'24:00':f(b))}
async function json(path){var r=await fetch(path,{cache:'no-cache'});if(!r.ok)throw Error(path);return r.json()}
function add(list,text,mood){list.push([text,mood])}
function makeLive(power,occto,idx,solar,month){
 var out=[],today=jstDate(),now=new Date(),h=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 var dp=today.split('-'),spokenDate=Number(dp[0])+'年'+Number(dp[1])+'月'+Number(dp[2])+'日';
 add(out,'やっほー！今日は'+spokenDate+' '+h+'。東京の電力データを見ていくよ！','happy');
 if(occto&&Array.isArray(occto.areas)){
  var t=occto.areas.find(function(a){return a.area==='東京'});
  if(t){
   var rate=Number(t.reserveRate),demand=Number(t.demandMW),supply=Number(t.supplyMW),reserve=Number(t.reserveMW);
   add(out,'東京エリアの最新公表値（対象時刻 '+dateLabel(t.ts)+'）！予備率は'+fmt(rate,2)+'％、需要は'+fmt(demand,0)+'MW、供給力は'+fmt(supply,0)+'MW。余力は'+fmt(reserve,0)+'MWだよ。','happy');
   var ranks=occto.areas.filter(function(a){return Number.isFinite(Number(a.reserveRate))}).sort(function(a,b){return Number(b.reserveRate)-Number(a.reserveRate)});
   var rank=ranks.findIndex(function(a){return a.area==='東京'})+1;
   if(rank>0)add(out,'東京のエリア予備率は'+fmt(rate,2)+'％。掲載されている9エリアの中では高い方から'+rank+'番目だよ。','curious');
  }
  var block=(occto.blocks||[]).find(function(b){return Array.isArray(b.areas)&&b.areas.includes('東京')});
  if(block)add(out,'東京が属する第3ブロックの広域予備率は'+fmt(block.reserveRate,2)+'％。東京単独のエリア予備率とは別の数字だから、見比べるときは注意してね！','thinking');
 }
 if(idx&&month&&Array.isArray(month.records)){
  var rows=month.records.filter(function(r){return r.area==='東京'&&r.date===today&&Number(r.period)>=1&&Number(r.period)<=48}).sort(function(a,b){return Number(a.period)-Number(b.period)});
  var r=rows[rows.length-1];
  if(r){
   add(out,'東京のインバランス価格、最新掲載コマは'+periodLabel(r.period)+'。不足側 '+fmt(r.shortage,2)+'円/kWh、余剰側 '+fmt(r.surplus,2)+'円/kWhだよ！','curious');
   add(out,'東京の価格データは'+r.period+'コマ目（'+periodLabel(r.period)+'）。30分ごとに動くから、ひとつ前のコマと比べるのもおすすめ！','thinking');
  }else add(out,'東京の本日分インバランス価格は、まだ掲載コマが見つからないよ。更新時刻も確認してね。','concerned');
  if(idx.updated)add(out,'インバランス価格データの更新時刻は'+dateLabel(idx.updated)+'。価格の対象コマと取得・更新時刻は分けて見るんだよ！','thinking');
 }
 if(power&&Array.isArray(power.records)){
  var pr=power.records.filter(function(r){return r.area==='東京'&&r.ts}).sort(function(a,b){return String(b.ts).localeCompare(String(a.ts))})[0];
  if(pr){
   var old=Date.now()-parseDate(pr.ts)>3*60*60*1000;
   if(old)add(out,'東京の需給実績は'+dateLabel(pr.ts)+'が最新で、'+ageLabel(pr.ts)+'前のデータ。需要 '+fmt(pr.demand,1)+'万kW、発電 '+fmt(pr.generation,1)+'万kWだよ。今の実績ではなく、更新遅れとして見てね。','concerned');
   else add(out,'東京の最新需給実績は'+dateLabel(pr.ts)+'。需要 '+fmt(pr.demand,1)+'万kW、発電 '+fmt(pr.generation,1)+'万kWだよ！','happy');
  }
 }
 if(solar&&Array.isArray(solar.areas)){
  var st=solar.areas.find(function(a){return a.area==='東京'});
  if(st){
   function label(k){var v=st[k]||{};return v.label||v.status||'未掲載'}
   add(out,'東京の太陽光出力制御見通しは、当日「'+label('today')+'」、翌日「'+label('tomorrow')+'」、翌々日「'+label('dayAfterTomorrow')+'」だよ。','happy');
   if(st.sourceUpdated)add(out,'東京の太陽光見通しは東京電力の公表データを参照。元データの更新時刻は'+st.sourceUpdated+'だよ。','thinking');
  }
 }
 if(power&&Array.isArray(power.areaStatus)){
  var ts=power.areaStatus.find(function(a){return a.area==='東京'});
  if(ts&&ts.latest&&Date.now()-parseDate(ts.latest)>3*60*60*1000)add(out,'東京の実績データは'+ts.latest+'以降の値がまだ届いていないよ。ファイルの取得成功と、データ自体の新しさは別々に確認しようね。','concerned');
 }
 return out.concat(staticLines);
}
async function refresh(){
 try{
  var date=jstDate(),key=date.slice(0,4)+date.slice(5,7);
  var all=await Promise.all([json('data.json'),json('occto_reserve.json'),json('imbalance_index.json'),json('solar_outlook.json'),json('imbalance_data/'+key+'.json')]);
  var stamp=all.map(function(v){return v&&v.updated||''}).join('|');
  if(stamp!==refreshStamp){messages=makeLive(all[0],all[1],all[2],all[3],all[4]);refreshStamp=stamp;showMessage(Math.min(messageIndex,messages.length-1))}
 }catch(e){/* Keep last good values and never invent live statistics. */}
}

// ── Text chat connected to the live dashboard data ──
var chatPanel=document.getElementById('tepconChatPanel');
var chatLaunch=document.getElementById('tepconChatLaunch');
var chatClose=document.getElementById('tepconChatClose');
var chatForm=document.getElementById('tepconChatForm');
var chatInput=document.getElementById('tepconChatInput');
var chatMessages=document.getElementById('tepconChatMessages');
var chatStatus=document.getElementById('tepconChatStatus');
var chatSend=document.getElementById('tepconChatSend');
var chatHistory=[];
var chatApiUrl=String(window.TEPCON_CHAT_API_URL||'').trim();
try{if(!chatApiUrl)chatApiUrl=String(localStorage.getItem('denryoku_tepcon_chat_endpoint_v1')||'').trim()}catch(e){}
function setChatStatus(text,kind){if(chatStatus){chatStatus.textContent=text;chatStatus.dataset.state=kind||'info'}}
function openChat(){if(window.__tepconOpenChat){window.__tepconOpenChat();return}if(!chatPanel)return;chatPanel.hidden=false;card.classList.add('chat-open');setTimeout(function(){if(chatInput)chatInput.focus()},60);if(!chatApiUrl)setChatStatus('AI接続先が未設定です。READMEの初期設定を行ってください。','warn');else setChatStatus('接続先設定済み。質問送信時にCloudflare Workers AIへ接続します。','ok')}
function closeChat(){if(window.__tepconCloseChat){window.__tepconCloseChat();return}if(chatPanel)chatPanel.hidden=true;card.classList.remove('chat-open')}
if(chatLaunch)chatLaunch.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();if(window.__tepconToggleChat){window.__tepconToggleChat();return}if(chatPanel&&chatPanel.hidden)openChat();else closeChat()});
if(bubble)bubble.addEventListener('dblclick',function(e){e.preventDefault();e.stopPropagation();openChat()});
bunny.addEventListener('click',function(e){if(suppressClick)return;if(window.__tepconOpenChat)window.__tepconOpenChat()});
if(chatClose)chatClose.addEventListener('click',closeChat);
function appendChat(role,text){
 if(!chatMessages)return;
 var wrap=document.createElement('div');wrap.className='tepcon-chat-message '+role;
 var who=document.createElement('b');who.textContent=role==='user'?'あなた':'テプコン';
 var p=document.createElement('p');p.textContent=text;
 wrap.appendChild(who);wrap.appendChild(p);chatMessages.appendChild(wrap);chatMessages.scrollTop=chatMessages.scrollHeight;
}
async function dashboardContext(){
 var date=jstDate(),month=date.slice(0,4)+date.slice(5,7);
 var paths=['data.json','occto_reserve.json','imbalance_index.json','solar_outlook.json','imbalance_data/'+month+'.json'];
 var values=await Promise.all(paths.map(async function(path){var r=await fetch(path,{cache:'no-cache'});if(!r.ok)throw Error(path+' HTTP '+r.status);return r.json()}));
 var power=values[0],occto=values[1],idx=values[2],solar=values[3],imb=values[4];
 function latestByArea(rows,key,filter){var map={};(Array.isArray(rows)?rows:[]).forEach(function(r){if(!r||!r.area||!filter(r))return;var old=map[r.area];if(!old||String(r[key]||'')>String(old[key]||''))map[r.area]=r});return Object.keys(map).map(function(k){return map[k]})}
 var pRows=latestByArea(power.records,'ts',function(){return true});
 var iRows={};(imb.records||[]).forEach(function(r){if(r.date!==date)return;var old=iRows[r.area];if(!old||Number(r.period)>Number(old.period))iRows[r.area]=r});
 return {
  generatedAt:new Date().toISOString(),todayJST:date,
  sourceUpdated:{power:power.updated,occto:occto.updated,imbalance:idx.updated,solar:solar.updated},
  powerByArea:pRows.map(function(r){return {area:r.area,ts:r.ts,demand万kW:r.demand,generation万kW:r.generation,solar万kW:r.solar,wind万kW:r.wind,solarCut万kW:r.solarCut,windCut万kW:r.windCut}}),
  occtoAreas:(occto.areas||[]).map(function(r){return {area:r.area,targetDate:r.targetDate,time:r.time,ts:r.ts,demandMW:r.demandMW,supplyMW:r.supplyMW,reserveMW:r.reserveMW,reserveRate:r.reserveRate,wideReserveRate:r.wideReserveRate}}),
  occtoBlocks:(occto.blocks||[]).map(function(r){return {label:r.label,areas:r.areas,targetDate:r.targetDate,time:r.time,reserveRate:r.reserveRate,usageRate:r.usageRate}}),
  imbalanceToday:Object.keys(iRows).map(function(k){var r=iRows[k];return {area:r.area,date:r.date,period:r.period,periodTime:periodLabel(r.period),surplusYenPerKWh:r.surplus,shortageYenPerKWh:r.shortage,volumeKWh:r.volume}}),
  solarOutlook:(solar.areas||[]).map(function(r){return {area:r.area,available:r.available,fetchStatus:r.fetchStatus,sourceUpdated:r.sourceUpdated,today:r.today,tomorrow:r.tomorrow,dayAfterTomorrow:r.dayAfterTomorrow,error:r.error}})
 };
}
async function sendChat(text){
 if(!text||!text.trim()||!chatSend)return;
 if(!chatApiUrl){setChatStatus('AI接続先が未設定です。Cloudflare WorkerのURL設定が必要です。','warn');return}
 var userText=text.trim();if(userText.length>1200){setChatStatus('質問は1,200文字以内にしてください。','warn');return}
 appendChat('user',userText);chatHistory.push({role:'user',content:userText});chatInput.value='';chatSend.disabled=true;chatSend.textContent='送信中…';setChatStatus('需給データを確認してテプコンが考えています…','busy');
 try{
  var context=await dashboardContext();
  var response=await fetch(chatApiUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:chatHistory.slice(-12),dashboard:context})});
  var payload=await response.json().catch(function(){return {}});
  if(!response.ok)throw Error(payload.error||('APIエラー HTTP '+response.status));
  if(!payload.reply)throw Error('AIから回答がありませんでした');
  appendChat('assistant',payload.reply);chatHistory.push({role:'assistant',content:payload.reply});if(chatHistory.length>12)chatHistory=chatHistory.slice(-12);
  showMessage(0);bubble.textContent=payload.shortMessage||'質問に答えたよ！ほかにも聞いてね。';card.dataset.mood='happy';setChatStatus('データ連携済み・回答しました','ok');
 }catch(error){appendChat('assistant','ごめんね。AIに接続できなかったよ。接続先・APIキー設定・ネットワークを確認してね。 ('+error.message+')');setChatStatus('接続エラー：'+error.message,'error')}
 finally{chatSend.disabled=false;chatSend.textContent='送信';chatMessages.scrollTop=chatMessages.scrollHeight}
}
if(chatForm)chatForm.addEventListener('submit',function(e){e.preventDefault();sendChat(chatInput.value)});
if(chatInput)chatInput.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(chatForm.requestSubmit)chatForm.requestSubmit();else sendChat(chatInput.value)}});


var CHAT_ENDPOINT_KEY='denryoku_tepcon_chat_endpoint_v1';
function el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n}
function setupChat(){
 var toggle=el('button','tepcon-chat-toggle','✉ テプコンに相談');
 toggle.type='button';toggle.setAttribute('aria-label','テプコンAIチャットを開く');
 var panel=el('section','tepcon-chat-panel');panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','テプコンAIチャット');
 var head=el('div','tepcon-chat-head'),brand=el('div','tepcon-chat-brand');
 brand.appendChild(el('strong','', 'TEPCON AI'));brand.appendChild(el('small','','電力需給データ連携アシスタント'));
 var headActions=el('div','tepcon-chat-head-actions');
 var settings=el('button','tepcon-chat-icon','⚙');settings.type='button';settings.setAttribute('aria-label','接続設定');
 var close=el('button','tepcon-chat-icon','×');close.type='button';close.setAttribute('aria-label','チャットを閉じる');
 headActions.append(settings,close);head.append(brand,headActions);
 var status=el('div','tepcon-chat-status','接続先を設定してください');
 var feed=el('div','tepcon-chat-feed');feed.setAttribute('aria-live','polite');
 feed.appendChild(el('div','tepcon-chat-msg bot','こんにちは！ぼくはテプコンだよ。東京の需給状況や広域予備率、インバランス価格、再エネ出力制御について聞いてね。'));
 var config=el('div','tepcon-chat-config');config.hidden=true;
 config.appendChild(el('label','','AI接続先（Cloudflare Worker URL）'));
 var endpoint=el('input','tepcon-chat-endpoint');endpoint.type='url';endpoint.placeholder='https://your-worker.workers.dev/api/chat';
 try{endpoint.value=localStorage.getItem(CHAT_ENDPOINT_KEY)||chatApiUrl||''}catch(e){}
 var save=el('button','tepcon-chat-save','接続先を保存');save.type='button';
 config.append(endpoint,save,el('p','tepcon-chat-help','APIキーはここに入力しないでください。APIキーはWorker側のSecretに安全に保管します。'));
 var form=el('form','tepcon-chat-form'),input=el('textarea','tepcon-chat-input');input.rows=2;input.maxLength=2000;input.placeholder='例：東京エリアの最新予備率は？';input.setAttribute('aria-label','テプコンへのメッセージ');
 var send=el('button','tepcon-chat-send','送信');send.type='submit';form.append(input,send);
 panel.append(head,status,config,feed,form);
 document.body.appendChild(toggle);document.body.appendChild(panel);
 function setStatus(t,kind){status.textContent=t;status.dataset.state=kind||'info'}
 async function checkConnection(){
  var url=endpointValue();
  if(!url){setStatus('AI接続先未設定：⚙からWorker URLを一度だけ登録してください。','warn');return false}
  setStatus('Cloudflare Workers AIへの接続を確認しています…','busy');
  try{
   var r=await fetch(url,{method:'GET',cache:'no-store'});
   var data=await r.json().catch(function(){return {}});
   if(!r.ok||!data.ok)throw Error(data.error||('HTTP '+r.status));
   setStatus('Cloudflare Workers AI接続済み · '+(data.model||'OpenAI')+' · 質問できます','ok');
   return true;
  }catch(err){setStatus('接続できません：Workerの公開状態・APIキーを確認してください。','error');return false}
 }
 function openPanel(){panel.hidden=false;card.classList.add('chat-open');setTimeout(function(){input.focus()},80);checkConnection()}
 function closePanel(){panel.hidden=true;card.classList.remove('chat-open')}
 window.__tepconOpenChat=openPanel;window.__tepconCloseChat=closePanel;window.__tepconToggleChat=function(){if(panel.hidden)openPanel();else closePanel()};
 function appendMessage(text,who){var n=el('div','tepcon-chat-msg '+who,text);feed.appendChild(n);feed.scrollTop=feed.scrollHeight;return n}
 function endpointValue(){return (endpoint.value||'').trim()}
 toggle.addEventListener('click',function(){if(panel.hidden)openPanel();else closePanel()});
 close.addEventListener('click',closePanel);
 settings.addEventListener('click',function(){config.hidden=!config.hidden});
 save.addEventListener('click',function(){var v=endpointValue();if(v&&!/^https:\/\/[^/]+\/api\/chat(?:\?.*)?$/.test(v)){setStatus('https:// で始まるWorkerの /api/chat URLを入力してください。','error');return}try{localStorage.setItem(CHAT_ENDPOINT_KEY,v)}catch(e){}chatApiUrl=v;if(v){config.hidden=true;checkConnection()}else setStatus('接続先をクリアしました。','warn')});
 async function dashboardSnapshot(){
  var date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).format(new Date()).replace('-','');
  var paths=['data.json','occto_reserve.json','occto_reserve_dayafter.json','imbalance_index.json','imbalance_data/'+date+'.json','solar_outlook.json'];
  var vals=await Promise.all(paths.map(async function(p){try{var r=await fetch(p,{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}catch(e){return null}}));
  var power=vals[0],occto=vals[1],dayafter=vals[2],idx=vals[3],month=vals[4],solar=vals[5];
  function latestByArea(rows,field){var out={};(rows||[]).forEach(function(r){if(!r||!r.area)return;var old=out[r.area];if(!old||String(r[field]||'')>String(old[field]||''))out[r.area]=r});return Object.keys(out).map(function(k){return out[k]})}
  var today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  var pRows=latestByArea(power&&power.records,'ts').map(function(r){return {area:r.area,ts:r.ts,demand:r.demand,generation:r.generation,solar:r.solar,wind:r.wind,solarCut:r.solarCut,windCut:r.windCut}});
  var imRows=(month&&month.records||[]).filter(function(r){return r.date===today}).sort(function(a,b){return Number(b.period)-Number(a.period)});
  var imLatest=latestByArea(imRows,'period').map(function(r){return {area:r.area,date:r.date,period:r.period,shortage:r.shortage,surplus:r.surplus,volume:r.volume}});
  var reserveAreas=(occto&&occto.areas||[]).map(function(r){return {area:r.area,ts:r.ts,reserveRate:r.reserveRate,demandMW:r.demandMW,supplyMW:r.supplyMW,reserveMW:r.reserveMW}});
  var reserveBlocks=(occto&&occto.blocks||[]).map(function(r){return {targetDate:r.targetDate,time:r.time,label:r.label,areas:r.areas,reserveRate:r.reserveRate,blockDemandMW:r.blockDemandMW,blockSupplyMW:r.blockSupplyMW,blockReserveMW:r.blockReserveMW}});
  var solarAreas=(solar&&solar.areas||[]).map(function(r){return {area:r.area,available:r.available,fetchStatus:r.fetchStatus,error:r.error,sourceUpdated:r.sourceUpdated,today:r.today,tomorrow:r.tomorrow,dayAfterTomorrow:r.dayAfterTomorrow}});
  return {asOf:new Date().toISOString(),power:{updated:power&&power.updated,unit:power&&power.unit,areaStatus:(power&&power.areaStatus||[]).map(function(r){return {area:r.area,status:r.status,latest:r.latest,warning:r.warning,fetchState:r.fetchState}}),latestByArea:pRows},occto:{updated:occto&&occto.updated,sourceDataUpdated:occto&&occto.sourceDataUpdated,selectedAt:occto&&occto.selectedAt,areas:reserveAreas,blocks:reserveBlocks,dayAfter:{updated:dayafter&&dayafter.updated,selectedAt:dayafter&&dayafter.selectedAt,blocks:(dayafter&&dayafter.blocks||[]).slice(0,18).map(function(r){return {targetDate:r.targetDate,time:r.time,label:r.label,areas:r.areas,reserveRate:r.reserveRate}})}},imbalance:{indexUpdated:idx&&idx.updated,monthUpdated:month&&month.updated,latestToday:imLatest.slice(0,27)},solar:{updated:solar&&solar.updated,today:solar&&solar.today,tomorrow:solar&&solar.tomorrow,dayAfterTomorrow:solar&&solar.dayAfterTomorrow,areas:solarAreas}};
 }
 var history=[];
 form.addEventListener('submit',async function(e){
  e.preventDefault();var message=input.value.trim();if(!message)return;
  var url=endpointValue();if(!url){config.hidden=false;setStatus('AI接続先が未設定です。Worker URLを保存してください。','warn');return}
  appendMessage(message,'user');input.value='';input.disabled=true;send.disabled=true;send.textContent='…';
  var waiting=appendMessage('需給データを確認しているよ…','bot waiting');setStatus('データ取得・AI応答待ち','busy');
  try{
   var snapshot=await dashboardSnapshot();
   var response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:message,history:history.slice(-8),dashboardData:snapshot})});
   var payload=await response.json().catch(function(){return {}});
   if(!response.ok)throw Error(payload.error||('API接続エラー（HTTP '+response.status+'）'));
   var reply=String(payload.reply||'').trim();if(!reply)throw Error('AIから回答が返りませんでした。');
   waiting.remove();appendMessage(reply,'bot');history.push({role:'user',content:message},{role:'assistant',content:reply});history=history.slice(-12);
   setStatus('Cloudflare Workers AI接続済み · 電力需給データ連携済み','ok');card.dataset.mood='happy';
  }catch(err){waiting.remove();appendMessage('ごめんね、うまく回答できなかったよ。'+(err&&err.message?'\n'+err.message:''),'bot error');setStatus('接続エラー：自動再接続できませんでした。Worker URL・デプロイ・APIキーを確認してください。','error')}
  finally{input.disabled=false;send.disabled=false;send.textContent='送信';input.focus()}
 });
 input.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit()}});
}

setupChat();
restorePosition();showMessage(0);refresh();setInterval(nextMessage,9500);setInterval(refresh,300000);
})();