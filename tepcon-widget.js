/* Tepcon: expressive mascot with live Tokyo power-system commentary. */
(function(){
'use strict';
var card=document.querySelector('.tepcon-card');
if(!card||card.dataset.widgetReady==='1')return;
/* Move out of tab/layout stacking contexts so the mascot stays above every tab. */
if(card.parentElement!==document.body)document.body.appendChild(card);
var bunny=card.querySelector('.tepcon-bunny'),bubble=card.querySelector('.tepcon-speech');
if(!bunny||!bubble)return;
/* Use the articulated WebGL model. The existing DOM character remains as a graceful offline fallback. */
card.dataset.widgetReady='1';
if(typeof window.PGM_INIT_TEPCON_3D==='function'){
 window.PGM_INIT_TEPCON_3D(bunny,card);
}
var STORE='denryoku_tepcon_position_v2',messageIndex=0;
var staticLines=[
 ['おはよう！今日も全国の電力需給をいっしょに見守ろうね！','happy'],
 ['東京エリアの数字を中心に、全国の動きもチェックしていこう！','excited'],
 ['予備率は供給の余力を示す目安だよ。需要・供給力・予備力もセットで見てね！','thinking'],
 ['広域ブロックの予備率と、各エリア単独の予備率は別の指標だよ。混同しないでね！','serious'],
 ['予備率が低いときは、数字だけでなく対象時刻と公表元も確認しよう！','concerned'],
 ['インバランス価格は30分ごとのコマで見ると、変化の流れがつかみやすいよ！','curious'],
 ['不足側と余剰側の単価は別々に確認しよう。片方だけでは全体像が分からないんだ！','thinking'],
 ['価格が急に動いたら、前後のコマやインバランス量も一緒に見てみよう！','surprised'],
 ['太陽光の出力制御見通しは、当日・翌日・翌々日を分けて確認してね！','excited'],
 ['「未取得」と「公表待ち」は意味が違うよ。データがない理由も大切なんだ！','serious'],
 ['取得時刻と対象時刻は別もの。最新ファイルでも中身の対象時刻が古いことがあるよ！','wink'],
 ['データが更新されていないときは、前回値なのか、公式発表待ちなのかを確かめようね。','concerned'],
 ['北海道から九州まで、エリアごとの違いを見比べてみるのも面白いよ！','happy'],
 ['需要が大きいエリアが、必ずしも予備率も低いとは限らないんだ。割合も見ようね！','thinking'],
 ['ぼくの吹き出しをタップすると、次のお話に切り替わるよ！','playful'],
 ['今日はどのエリアの数字が気になる？東京以外も一緒に見ていこう！','curious'],
 ['電力は万kW、価格は円/kWh、インバランス量はkWh。単位をそろえて見ようね！','serious'],
 ['広域予備率の表は横にスクロールできるよ。時間をずらして変化を見てみよう！','wink'],
 ['過去の実績と未来の見通しは区別してね。予測を実績のように扱わないのが大切！','thinking'],
 ['ぼくはデータを盛らずに、分からないものは分からないって伝えるよ！','happy'],
 ['監視画面の更新ボタンを使うと、表示中のデータをもう一度確認できるよ！','excited'],
 ['小さな変化も見逃さないように、時刻・エリア・指標の3つをそろえて見ようね！','curious'],
 ['数字が赤くても、すぐに断定しないで。対象時刻や取得状態も一緒に見よう！','concerned'],
 ['ふふっ、今日も一緒に電力の流れを追いかけようね！','shy']
];
var messages=staticLines.slice(),x=0,y=100,xRatio=null,yRatio=null,drag=null,suppressClick=false,resizeFrame=0,gestureIndex=0,latestSnapshot=null;
var gestures=['hop','double-hop','high-hop','side-hop','squat-bounce','wiggle','sway','excited-shake','tiptoe','float','twist','spin','bow','stretch','dash','happy-hop','tiny-hop','big-bounce','tilt-left','tilt-right','boing','shimmy','swing','hover','wave','greeting','paw-wave','clap','heart-hands','paw-cheek','giggle','cheer','peek','curious-peek','look-around','look-up','listening','think-tilt','sleepy','curtsy','stretch-yawn','shy','pout','surprise','nose-wiggle','ear-twitch','ear-perk','tail-wag','scoot','proud','happy-dance','bounce-bow'];
function pickGesture(){
 var next=Math.floor(Math.random()*gestures.length);
 if(gestures.length>1&&gestures[next]===card.dataset.gesture)next=(next+1+Math.floor(Math.random()*(gestures.length-1)))%gestures.length;
 gestureIndex=next;
 return gestures[next];
}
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
 if(saved&&Number.isFinite(saved.xRatio)&&Number.isFinite(saved.yRatio)){
  xRatio=clamp(saved.xRatio,0,1);yRatio=clamp(saved.yRatio,0,1);
  position(xRatio*l.maxX,yRatio*l.maxY,false);
 }else{
  position(innerWidth-l.width-18,Math.min(l.maxY,Math.max(86,innerHeight*.68)),false);
  l=limits();xRatio=l.maxX?x/l.maxX:1;yRatio=l.maxY?y/l.maxY:.15;
 }
}
function showMessage(i){
 if(!messages.length)return;
 messageIndex=(i+messages.length)%messages.length;
 var item=messages[messageIndex];bubble.textContent=item[0];card.dataset.mood=item[1]||'happy';
 card.dataset.gesture=pickGesture();
 card.classList.remove('is-speaking');void bubble.offsetWidth;card.classList.add('is-speaking');
 card.setAttribute('aria-label','テプコン：'+item[0]);
}
function nextMessage(){showMessage(messageIndex+1)}
/* Autonomous cute motions continue between speech messages as well. */
var autonomousMotionTimer=0;
function scheduleAutonomousMotion(){
 if(autonomousMotionTimer)clearTimeout(autonomousMotionTimer);
 autonomousMotionTimer=setTimeout(function(){
  if(!document.hidden&&!drag&&card.isConnected){
   card.dataset.gesture=pickGesture();
  }
  scheduleAutonomousMotion();
 },2800+Math.floor(Math.random()*3400));
}
scheduleAutonomousMotion();
document.addEventListener('visibilitychange',function(){
 if(!document.hidden&&!drag)card.dataset.gesture=pickGesture();
});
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
window.addEventListener('resize',function(){
 if(resizeFrame)return;
 resizeFrame=requestAnimationFrame(function(){
  resizeFrame=0;
  var l=limits();
  position((xRatio===null?.9:xRatio)*l.maxX,(yRatio===null?.15:yRatio)*l.maxY,false);
 });
});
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
async function loadPowerHistoryForAi(area){
 var today=jstDate(),parts=today.split('-').map(Number),dayStamp=Date.UTC(parts[0],parts[1]-1,parts[2]),cutoff=new Date(dayStamp-6*86400000).toISOString().slice(0,10);
 var monthKeys=[];
 for(var offset=0;offset<2;offset++){
  var date=new Date(Date.UTC(parts[0],parts[1]-1-offset,1));
  monthKeys.push(String(date.getUTCFullYear())+String(date.getUTCMonth()+1).padStart(2,'0'));
 }
 var payloads=await Promise.all(monthKeys.map(async function(month){try{return await json('power_history/'+month+'.json')}catch(_){return null}}));
 var records=[];
 payloads.forEach(function(payload){
  if(!payload||!Array.isArray(payload.records))return;
  payload.records.forEach(function(row){
   if(!row||row.area!==area||typeof row.ts!=='string')return;
   var day=row.ts.slice(0,10),minute=(row.ts.match(/:(\d\d)$/)||[])[1];
   if(day<cutoff||day>today||(minute!=='00'&&minute!=='30'))return;
   records.push({ts:row.ts,area:area,demand:row.demand??null,solar:row.solar??null,generation:row.generation??null,wind:row.wind??null,measurementInterval:row.measurementInterval||null,sourceType:row.sourceType||null});
  });
 });
 records.sort(function(a,b){return a.ts.localeCompare(b.ts)});
 return {area:area,updatedAt:payloads.map(function(p){return p&&p.updated}).filter(Boolean).sort().slice(-1)[0]||null,
  timezone:'Asia/Tokyo',windowStart:cutoff,windowEnd:today,interval:'Published observations only at :00 and :30 clock times. Five-minute source data is sampled at those actual timestamps; 30-minute and hourly rows remain at their published timestamps. No interpolation or synthetic averages.',
  recordCount:records.length,records:records.slice(-336)};
}
function add(list,text,mood){list.push([text,mood])}
function makeLive(power,occto,idx,solar,month){
 var out=[],today=jstDate(),now=new Date(),h=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 var dp=today.split('-'),spokenDate=Number(dp[0])+'年'+Number(dp[1])+'月'+Number(dp[2])+'日';
 var hour=Number(h.split(':')[0]),greeting=hour<5?'夜遅くまでおつかれさま！':hour<10?'おはよう！':hour<17?'こんにちは！':'こんばんは！';
 add(out,greeting+'今日は'+spokenDate+' '+h+'。東京を中心に全国の電力データをチェックするよ！','happy');
 if(occto&&Array.isArray(occto.areas)){
  var t=occto.areas.find(function(a){return a.area==='東京'});
  if(t){
   var rate=Number(t.reserveRate),demand=Number(t.demandMW),supply=Number(t.supplyMW),reserve=Number(t.reserveMW);
   add(out,'東京エリアの最新公表値（対象時刻 '+dateLabel(t.ts)+'）！予備率は'+fmt(rate,2)+'％、需要は'+fmt(demand/10,1)+'万kW、供給力は'+fmt(supply/10,1)+'万kW。予備力は'+fmt(reserve/10,1)+'万kWだよ。','happy');
   var ranks=occto.areas.filter(function(a){return Number.isFinite(Number(a.reserveRate))}).sort(function(a,b){return Number(b.reserveRate)-Number(a.reserveRate)});
   var rank=ranks.findIndex(function(a){return a.area==='東京'})+1;
   if(rank>0)add(out,'東京のエリア予備率は'+fmt(rate,2)+'％。掲載されているエリアの中では高い方から'+rank+'番目だよ。','curious');
   if(Number.isFinite(rate)&&rate<3)add(out,'東京の予備率は3％を下回っているよ。対象時刻と公表内容を確認して、需給の余裕に注意してね。','concerned');
   else if(Number.isFinite(rate)&&rate<5)add(out,'東京の予備率は5％未満。ほかのエリアの状況や広域ブロックの数字もあわせて確認しよう！','serious');
   else if(Number.isFinite(rate)&&rate>=8)add(out,'東京の予備率は'+fmt(rate,2)+'％。この値は対象時刻の公表値だから、最新の更新状況も忘れずに見てね！','happy');
  }
  var block=(occto.blocks||[]).find(function(b){return Array.isArray(b.areas)&&b.areas.includes('東京')});
  if(block)add(out,'東京を含む広域ブロックの予備率は'+fmt(block.reserveRate,2)+'％。東京単独のエリア予備率とは別の数字だから、見比べるときは注意してね！','thinking');
  var ranking=occto.areas.filter(function(a){return a.reserveRate!=null&&Number.isFinite(Number(a.reserveRate))}).sort(function(a,b){return Number(a.reserveRate)-Number(b.reserveRate)});
  if(ranking.length>=2){var low=ranking[0],high=ranking[ranking.length-1];add(out,'取得済みエリアの中では'+low.area+'が'+fmt(low.reserveRate,2)+'％で最も低く、'+high.area+'が'+fmt(high.reserveRate,2)+'％で最も高いよ。','curious');}
 }
 if(idx&&month&&Array.isArray(month.records)){
  var rows=month.records.filter(function(r){return r.area==='東京'&&r.date===today&&Number(r.period)>=1&&Number(r.period)<=48}).sort(function(a,b){return Number(a.period)-Number(b.period)});
  var r=rows[rows.length-1];
  if(r){
   add(out,'東京のインバランス価格、最新掲載コマは'+periodLabel(r.period)+'。不足側 '+fmt(r.shortage,2)+'円/kWh、余剰側 '+fmt(r.surplus,2)+'円/kWhだよ！','curious');
   add(out,'東京の価格データは'+r.period+'コマ目（'+periodLabel(r.period)+'）。30分ごとの変化を追うと動きが見やすいよ！','thinking');
   var shortage=Number(r.shortage),surplus=Number(r.surplus);
   if(Number.isFinite(shortage)&&Number.isFinite(surplus)){var spread=Math.abs(shortage-surplus);add(out,'今回の東京は不足側と余剰側の価格差が'+fmt(spread,2)+'円/kWh。どちらの側が高いかも確認してね。','curious');if(shortage>surplus)add(out,'このコマでは不足側の単価が余剰側を上回っているよ。対象コマを間違えずに見てね。','serious');else if(surplus>shortage)add(out,'このコマでは余剰側の単価が不足側を上回っているよ。価格の方向にも注目だね！','thinking');}
  }else add(out,'東京の本日分インバランス価格は、まだ掲載コマが見つからないよ。更新時刻も確認してね。','concerned');
  if(idx.updated)add(out,'インバランス価格データの更新時刻は'+dateLabel(idx.updated)+'。価格の対象コマと取得・更新時刻は分けて見るんだよ！','thinking');
 }
 if(power&&Array.isArray(power.records)){
  var pr=power.records.filter(function(r){return r.area==='東京'&&r.ts}).sort(function(a,b){return String(b.ts).localeCompare(String(a.ts))})[0];
  if(pr){
   var old=Date.now()-parseDate(pr.ts)>3*60*60*1000;
   if(old)add(out,'東京の需給実績は'+dateLabel(pr.ts)+'が最新で、'+ageLabel(pr.ts)+'前のデータ。需要 '+fmt(pr.demand,1)+'万kW、発電 '+fmt(pr.generation,1)+'万kWだよ。今の実績ではなく、更新遅れとして見てね。','concerned');
   else add(out,'東京の最新需給実績は'+dateLabel(pr.ts)+'。需要 '+fmt(pr.demand,1)+'万kW、発電 '+fmt(pr.generation,1)+'万kWだよ！','happy');
   if(pr.demand!=null&&pr.generation!=null){var balance=Number(pr.generation)-Number(pr.demand);add(out,'東京の掲載実績では発電と需要の差が'+fmt(balance,1)+'万kW。これは実績値の差で、予備率そのものではないよ！','thinking');}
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
  if(ts&&ts.latest&&Date.now()-parseDate(ts.latest)>3*60*60*1000)add(out,'東京の実績データは'+ts.latest+'が最新で、'+ageLabel(ts.latest)+'前の値だよ。ファイルの取得成功とデータ自体の新しさは分けて見ようね。','concerned');
  if(ts&&['error','stale','fallback'].includes(ts.status))add(out,'東京エリアの取得状態は「'+ts.status+'」だよ。最新の実績時刻と取得状況を確認してね。','serious');
  var delayed=(power.areaStatus||[]).filter(function(a){return ['error','stale','fallback'].includes(a.status)});
  if(delayed.length)add(out,'取得状態に注意が必要なエリアは'+delayed.map(function(a){return a.area}).join('・')+'。前回値や更新遅れの可能性もあるので、現在値と決めつけないでね。','concerned');
 }
 return out.concat(staticLines);
}
async function refresh(){
 if(document.visibilityState==='hidden')return;
 try{
  // キャラクター用の軽量スナップショットだけを取得。大型の履歴JSONは読み込まない。
  var snapshot=await json('tepcon_snapshot.json');
  if(!snapshot||snapshot.schemaVersion!==1)throw Error('テプコン用データ形式が不正です');
  // Weather API data is attached later through the allow-listed AI context only.
  snapshot.weather=null;
  latestSnapshot=snapshot;
  // 小さな要約データなので5分ごとに再計算し、挨拶時刻やデータの経過時間も更新する。
  messages=makeLive(snapshot.power||{},snapshot.occto||{},snapshot.imbalanceIndex||{},snapshot.solar||{},snapshot.month||{});
  showMessage(Math.min(messageIndex,messages.length-1));
 }catch(e){/* Keep last good values and never invent live statistics. */}
}



function initTepconAi(){
 if(card.querySelector('.tepcon-ai-launch'))return;
 var launcher=document.createElement('button');
 launcher.type='button';
 launcher.className='tepcon-ai-launch';
 launcher.textContent='AI';
 launcher.setAttribute('aria-label','テプコンAIに質問する');
 launcher.title='テプコンAIに質問する';
 card.appendChild(launcher);

 var panel=document.createElement('section');
 panel.className='tepcon-ai-panel';
 panel.hidden=true;
 panel.setAttribute('role','dialog');
 panel.setAttribute('aria-label','テプコンAIチャット');
 panel.innerHTML=
  '<div class="tepcon-ai-header"><div><b>テプコンAI 分析センター</b><small>全国比較・需給リスク・データ品質・価格・再エネを分析</small></div><button type="button" class="tepcon-ai-close" aria-label="閉じる">×</button></div>'+
  '<div class="tepcon-ai-notice">電力以外の一般的な質問や雑談にも答えるよ。質問文と公開監視データの要約をCloudflare Workers AIへ送信します。秘密情報は入力しないでね。</div>'+
  '<div class="tepcon-ai-messages" aria-live="polite" aria-relevant="additions text"></div>'+
  '<div class="tepcon-ai-quick"><button type="button" data-question="全国9エリアの予備率を低い順に比較して、注意が必要なエリアと対象時刻を教えて">全国リスク比較</button><button type="button" data-question="東京エリアの最新需給を、予備率・需要・供給力・予備力に分けて解説して">東京の需給</button><button type="button" data-question="全国のデータ更新状況を確認して、古いデータ・未取得・取得失敗をエリア別に整理して">データ鮮度</button><button type="button" data-question="インバランス価格の最新掲載コマについて、不足側と余剰側の価格差と注意点を教えて">価格分析</button><button type="button" data-question="全国の太陽光出力制御見通しを当日・翌日・翌々日で比較して">太陽光見通し</button><button type="button" data-question="選択エリアの明日の需要と太陽光発電出力を、直近7日実績と24時間の気象モデルから参考推計して。根拠・幅・不確実性も説明して">需要・太陽光予測</button><button type="button" data-question="今の監視データから確認できる事実、注意点、データ不足で判断できないことを分けて総合分析して">総合レポート</button></div>'+
  '<form class="tepcon-ai-form"><input class="tepcon-ai-input" type="text" maxlength="1000" autocomplete="off" placeholder="テプコンに何でも質問してね…" aria-label="テプコンへの質問"><button class="tepcon-ai-send" type="submit">送信</button></form>'+
  '<div class="tepcon-ai-foot">AIの回答は参考情報です。重要な判断は各社・OCCTOの公表情報を確認してね。</div>';
 document.body.appendChild(panel);

 var messagesEl=panel.querySelector('.tepcon-ai-messages');
 var form=panel.querySelector('.tepcon-ai-form');
 var input=panel.querySelector('.tepcon-ai-input');
 var send=panel.querySelector('.tepcon-ai-send');
 var close=panel.querySelector('.tepcon-ai-close');
 var chatHistory=[];
 var busy=false;

 function isMobileChatLayout(){
  return window.matchMedia('(max-width:700px)').matches||
   (window.matchMedia('(pointer:coarse)').matches&&window.innerHeight<=520);
 }
 function placePanel(){
  if(panel.hidden)return;
  if(isMobileChatLayout()){
   /* Keep the chat above the iOS keyboard using the visual viewport. */
   var viewport=window.visualViewport;
   var vLeft=viewport?viewport.offsetLeft:0;
   var vTop=viewport?viewport.offsetTop:0;
   var vWidth=viewport?viewport.width:window.innerWidth;
   var vHeight=viewport?viewport.height:window.innerHeight;
   var inset=Math.min(8,Math.max(5,Math.floor(Math.min(vWidth,vHeight)*.02)));
   var width=Math.max(260,vWidth-inset*2);
   var height=Math.max(240,vHeight-inset*2);
   panel.style.setProperty('position','fixed','important');
   panel.style.setProperty('left',(vLeft+inset)+'px','important');
   panel.style.setProperty('right','auto','important');
   panel.style.setProperty('top',(vTop+inset)+'px','important');
   panel.style.setProperty('bottom','auto','important');
   panel.style.setProperty('width',width+'px','important');
   panel.style.setProperty('height',height+'px','important');
   panel.style.setProperty('min-height','0px','important');
   panel.style.setProperty('max-height','none','important');
   panel.style.setProperty('max-width','none','important');
   panel.style.setProperty('box-sizing','border-box','important');
   return;
  }
  ['position','left','right','top','bottom','width','height','min-height','max-height','max-width','box-sizing'].forEach(function(name){
   panel.style.removeProperty(name);
  });
  var rect=card.getBoundingClientRect();
  var width=panel.offsetWidth||Math.min(360,innerWidth-24);
  var height=panel.offsetHeight||Math.min(540,innerHeight-24);
  var left=rect.left-width-12;
  if(left<12)left=Math.min(innerWidth-width-12,rect.right+12);
  left=clamp(left,12,Math.max(12,innerWidth-width-12));
  var top=clamp(rect.top,12,Math.max(12,innerHeight-height-12));
  panel.style.left=left+'px';
  panel.style.top=top+'px';
  panel.style.right='auto';
  panel.style.bottom='auto';
 }
 function addMessage(role,text,extraClass){
  var row=document.createElement('div');
  row.className='tepcon-ai-message '+(role==='user'?'is-user':'is-assistant')+(extraClass?' '+extraClass:'');
  var name=document.createElement('b');
  name.className='tepcon-ai-message-name';
  name.textContent=role==='user'?'あなた':'テプコン';
  var body=document.createElement('div');
  body.className='tepcon-ai-message-body';
  body.textContent=String(text||'');
  row.appendChild(name);
  row.appendChild(body);
  messagesEl.appendChild(row);
  messagesEl.scrollTop=messagesEl.scrollHeight;
  return row;
 }
 function openPanel(){
  panel.hidden=false;
  placePanel();
  if(!messagesEl.children.length){
   addMessage('assistant','やっほー！テプコンAIだよ。東京を中心に、全国の需給・予備率・インバランス価格・太陽光出力制御について何でも聞いてね。データが古いときは、そのこともちゃんと伝えるよ！');
  }
  if(!isMobileChatLayout())input.focus();
 }
 function closePanel(){panel.hidden=true;launcher.focus()}

  function aiPick(source,keys){
   var out={};
   keys.forEach(function(key){if(source&&Object.prototype.hasOwnProperty.call(source,key))out[key]=source[key]});
   return out;
  }
  function aiSampleRows(rows,limit){
   var list=Array.isArray(rows)?rows:[];
   if(list.length<=limit)return list.slice();
   if(limit<=1)return list.slice(-1);
   var out=[],last=-1;
   for(var i=0;i<limit;i++){
    var index=Math.round(i*(list.length-1)/(limit-1));
    if(index!==last){out.push(list[index]);last=index}
   }
   return out;
  }
  function aiCompactWeather(source,modelLimit,hourLimit){
   if(!source||typeof source!=='object')return null;
   var region=Array.isArray(source.regions)?source.regions[0]:null;
   if(!region)return aiPick(source,['updatedAt','selectedArea','forecastWindowStart','forecastHours','timezone','providers','notes']);
   var inputs=region.sources||{},jma=inputs.jma||{},open=inputs.open_meteo||{},met=inputs.met_no||{};
   var warning=jma.warning||jma.alert||{},models={};
   Object.entries(open.models||{}).slice(0,modelLimit).forEach(function(entry){
    var model=entry[1]||{},current=model.current||{};
    models[entry[0]]={
     modelName:model.modelName,checkedAt:model.checkedAt,
     current:aiPick(current,['temperature_2m','apparent_temperature','relative_humidity_2m','precipitation','rain','weather_code','wind_speed_10m','cloud_cover']),
     hourly:aiSampleRows(model.hourly,hourLimit).map(function(row){return aiPick(row,['time','temperature_2m','precipitation_probability','precipitation','rain','wind_speed_10m','cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','shortwave_radiation','direct_radiation','diffuse_radiation','direct_normal_irradiance','sunshine_duration','is_day'])}),
     daily:(Array.isArray(model.daily)?model.daily:[]).slice(0,7).map(function(row){return aiPick(row,['date','temperature_2m_max','temperature_2m_min','precipitation_probability_max','precipitation_sum'])})
    };
   });
   var metCurrent=met.current||{};
   return {
    updatedAt:source.updatedAt,selectedArea:source.selectedArea,forecastWindowStart:source.forecastWindowStart,
    forecastHours:source.forecastHours,timezone:source.timezone,providers:source.providers||{},
    regions:[{area:region.area,city:region.city,sources:{
     jma:{status:jma.status,publishedAt:jma.publishedAt,
      daily:(Array.isArray(jma.daily)?jma.daily:[]).slice(0,7).map(function(row){return aiPick(row,['date','weather','pop','temperature','minTemp','maxTemp'])}),
      warning:{headline:warning.headline,activeCount:warning.activeCount,scope:warning.scope}},
     open_meteo:{status:open.status,models:models},
     met_no:{status:met.status,
      current:aiPick(metCurrent,['temperature_2m','relative_humidity_2m','precipitation','wind_speed_10m']),
      hourly:aiSampleRows(met.hourly,hourLimit).map(function(row){return aiPick(row,['time','temperature_2m','precipitation'])})}
    }}],
    notes:(Array.isArray(source.notes)?source.notes:[]).slice(0,4).map(function(item){return String(item).slice(0,180)})
   };
  }
  function aiCompactSnapshot(source){
   source=source&&typeof source==='object'?source:{};
   var result={};
   if(source.sourceStamp)result.sourceStamp=source.sourceStamp;
   if(source.power){
    var power=source.power;
    result.power={updated:power.updated,
     records:(Array.isArray(power.records)?power.records:[]).slice(-10).map(function(row){return aiPick(row,['area','ts','demand','supply','generation','solar','wind','hydro','thermal','nuclear','tie'])}),
     areaStatus:(Array.isArray(power.areaStatus)?power.areaStatus:[]).slice(0,10).map(function(row){return aiPick(row,['area','latest','status','warning','fetchState'])})};
   }
   if(source.occto){
    var occto=source.occto;
    result.occto={updated:occto.updated,sourceDataUpdated:occto.sourceDataUpdated,selectedAt:occto.selectedAt,defaultTargetDate:occto.defaultTargetDate,
     areas:(Array.isArray(occto.areas)?occto.areas:[]).slice(0,10).map(function(row){return aiPick(row,['area','targetDate','time','demandMW','supplyMW','reserveMW','reserveRate','blockReserveRate'])}),
     blocks:(Array.isArray(occto.blocks)?occto.blocks:[]).slice(0,6).map(function(row){return aiPick(row,['label','ts','reserveRate','usageRate','blockDemandMW','blockSupplyMW','blockReserveMW'])})};
   }
   if(source.imbalanceIndex)result.imbalanceIndex=aiPick(source.imbalanceIndex,['updated']);
   if(source.solar){
    result.solar={updated:source.solar.updated,areas:(Array.isArray(source.solar.areas)?source.solar.areas:[]).slice(0,10).map(function(row){
     return {area:row.area,sourceUpdated:row.sourceUpdated,fetchStatus:row.fetchStatus,
      today:row.today&&row.today.label,tomorrow:row.tomorrow&&row.tomorrow.label,
      dayAfterTomorrow:row.dayAfterTomorrow&&row.dayAfterTomorrow.label};
    })};
   }
   if(source.month){
    result.month={month:source.month.month,updated:source.month.updated,
     records:(Array.isArray(source.month.records)?source.month.records:[]).slice(-10).map(function(row){return aiPick(row,['area','date','period','shortage','surplus'])})};
   }
   return result;
  }
  function buildTepconRequest(question,history,data,compactMode){
   var modes=compactMode?
    [{history:2,chars:220,records:48,models:1,hours:18},{history:1,chars:160,records:24,models:1,hours:12}]:
    [{history:4,chars:420,records:144,models:3,hours:24},{history:4,chars:360,records:96,models:2,hours:24},{history:3,chars:300,records:72,models:2,hours:18}];
   var lastBody='';
   for(var m=0;m<modes.length;m++){
    var mode=modes[m],payloadData=aiCompactSnapshot(data);
    if(data&&data.powerHistory){
     var original=Array.isArray(data.powerHistory.records)?data.powerHistory.records:[];
     var sampled=aiSampleRows(original,mode.records);
     payloadData.powerHistory={area:data.powerHistory.area,updatedAt:data.powerHistory.updatedAt,
      windowStart:data.powerHistory.windowStart,windowEnd:data.powerHistory.windowEnd,
      recordCount:data.powerHistory.recordCount,
      interval:String(data.powerHistory.interval||'')+(sampled.length<original.length?' 送信サイズ調整のため元の実観測行を時系列から等間隔抽出。平均・補間はしていません。':''),
      records:sampled.map(function(row){return aiPick(row,['ts','area','demand','solar','generation','wind','measurementInterval','sourceType'])})};
    }
    if(data&&data.weather)payloadData.weather=aiCompactWeather(data.weather,mode.models,mode.hours);
    var safeHistory=(Array.isArray(history)?history:[]).slice(-mode.history).map(function(item){
     return {role:item.role,content:String(item.content||'').slice(-mode.chars)};
    });
    lastBody=JSON.stringify({message:question,history:safeHistory,data:payloadData});
    if(new Blob([lastBody]).size<=56*1024)return lastBody;
   }
   if(!compactMode)return buildTepconRequest(question,history,data,true);
   if(new Blob([lastBody]).size>64*1024)throw Error('送信データを十分に小さくできなかったよ。質問を分けてもう一度試してね。');
   return lastBody;
  }


  /* Last-resort request: remove all optional context and retain only one short exchange. */
  function buildEmergencyTepconRequest(question,history){
   var safeHistory=(Array.isArray(history)?history:[]).slice(-2).map(function(item){
    return {role:item.role==='assistant'?'assistant':'user',content:String(item.content||'').slice(-180)};
   });
   var body=JSON.stringify({message:String(question||'').slice(0,700),history:safeHistory,data:{}});
   if(new Blob([body]).size>6000)body=JSON.stringify({message:String(question||'').slice(0,700),history:[],data:{}});
   return body;
  }
  function isContextLimitError(status,message){
   var value=String(message||'');
   return status===413||/context.?length|maximum context|token limit|too many tokens|conversation.{0,20}(too long|large)|history.{0,20}(too long|large)|履歴.{0,12}(長すぎ|上限)|会話.{0,12}(長すぎ|上限)|トークン.{0,12}(上限|超過)/i.test(value);
  }

 async function readAiStream(response,onDelta){
  if(!response.body||typeof response.body.getReader!=='function')throw Error('AIストリームを読み取れませんでした');
  var reader=response.body.getReader(),decoder=new TextDecoder(),buffer='',answer='';
  function line(value){if(!value||value.slice(0,5)!=='data:')return;var raw=value.slice(5).trim();if(!raw||raw==='[DONE]')return;try{var p=JSON.parse(raw),d='';if(p&&Array.isArray(p.choices)&&p.choices[0]){var x=p.choices[0];d=x.delta&&x.delta.content||x.message&&x.message.content||''}else if(p&&typeof p.response==='string')d=p.response;if(typeof d==='string'&&d){answer+=d;if(onDelta)onDelta(d,answer)}}catch(_){}}
  while(true){var part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});var rows=buffer.split(/\r?\n/);buffer=rows.pop()||'';rows.forEach(line)}
  buffer+=decoder.decode();if(buffer)line(buffer);return answer;
 }
 async function ask(question){
  if(busy)return;
  var text=String(question||'').trim();
  if(!text)return;
  input.value='';
  busy=true;send.disabled=true;input.disabled=true;
  addMessage('user',text);
  var thinking=addMessage('assistant','うーん…データを確認しながら考えているよ。','is-loading');
  var priorHistory=chatHistory.slice(-4).map(function(item){return {role:item.role,content:String(item.content||'').slice(-420)}});
  chatHistory.push({role:'user',content:text});
  try{
    var siteTerms=/(電力|需給|予備率|需要|供給力|供給|予備力|発電|エリア|広域|インバランス|太陽光|出力制御|再エネ|電源構成|電力市場|JEPX|OCCTO|気象|天気|天候|気温|湿度|降水|雨|風速|予報|警報|台風|雪|weather)/i;
    var weatherTerms=/(気象|天気|天候|気温|湿度|降水|雨|風速|日射|日照|雲量|予報|警報|台風|雪|weather)/i;
    var forecastTerms=/(予測|予想|見通し|明日|あす|あした|翌日|翌々日|来週|将来|予報)/i;
    var shortFollowUp=text.length<=72;
    var wantsSiteData=siteTerms.test(text)||(shortFollowUp&&priorHistory.slice(-2).some(function(item){return siteTerms.test(item.content)}));
    var wantsForecast=forecastTerms.test(text)||(shortFollowUp&&priorHistory.slice(-2).some(function(item){return forecastTerms.test(item.content)}));
    var wantsWeather=weatherTerms.test(text)||(wantsSiteData&&wantsForecast)||(shortFollowUp&&priorHistory.slice(-2).some(function(item){return weatherTerms.test(item.content)}));
    if(wantsSiteData&&!latestSnapshot)await refresh();
    var requestData=wantsSiteData?Object.assign({},latestSnapshot||{}):{};
    var selectedArea=String(window.PGM_WEATHER_SELECTED_AREA||'東京');
    if(wantsSiteData&&wantsForecast){
     try{requestData.powerHistory=await loadPowerHistoryForAi(selectedArea)}catch(_){requestData.powerHistory={area:selectedArea,recordCount:0,records:[]}}
    }
    if(wantsWeather&&typeof window.PGM_WEATHER_AI_CONTEXT==='function'){
     var weatherContext=window.PGM_WEATHER_AI_CONTEXT();if(weatherContext)requestData.weather=weatherContext;
    }
    var gateway=String(window.PGM_UPDATE_GATEWAY_URL||'https://eit-manual-update.1442853592fan.workers.dev').trim();
    var chatUrl=gateway.replace(/\/$/,'')+'/tepcon-chat';
    var requestBody=buildTepconRequest(text,priorHistory,requestData,false);
    var response=await fetch(chatUrl,{
     method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
     headers:{'Content-Type':'application/json'},body:requestBody
    });
    if(response.status===413){
     requestBody=buildTepconRequest(text,priorHistory,requestData,true);
     response=await fetch(chatUrl,{
      method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:requestBody
     });
    }
    if(!response.ok){
     var firstStatus=response.status,firstText=await response.text(),firstPayload={};
     try{firstPayload=JSON.parse(firstText)}catch(_){}
     var firstMessage=firstPayload.message||firstPayload.error||firstText.slice(0,500);
     if(isContextLimitError(firstStatus,firstMessage)){
      /* Retry once with no telemetry/weather payload and a tiny history window. */
      response=await fetch(chatUrl,{
       method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
       headers:{'Content-Type':'application/json'},body:buildEmergencyTepconRequest(text,priorHistory)
      });
     }
    }
    if(!response.ok){
     var errorText=await response.text(),errorPayload={};
     try{errorPayload=JSON.parse(errorText)}catch(_){}
     var finalMessage=errorPayload.message||errorPayload.error||'AI応答エラー（HTTP '+response.status+'）';
     if(isContextLimitError(response.status,finalMessage)){
      finalMessage='会話内容を自動で短縮して再試行しましたが、AIサービス側の処理上限に達しました。質問自体は消えていないので、少し時間をおいて再送してください。';
     }
     throw new Error(finalMessage);
    }
    var answer='',answerBody=thinking.querySelector('.tepcon-ai-message-body');
    if((response.headers.get('content-type')||'').toLowerCase().includes('text/event-stream')){
     thinking.classList.remove('is-loading');
     answer=await readAiStream(response,function(delta,full){answerBody.textContent=full;messagesEl.scrollTop=messagesEl.scrollHeight});
     if(!answer)throw Error('AIから回答本文を受信できませんでした');
    }else{
     var payload={};try{payload=await response.json()}catch(_){}
     if(!payload.reply)throw new Error(payload.message||'AI応答を読み取れませんでした');
     answer=String(payload.reply);thinking.classList.remove('is-loading');answerBody.textContent=answer;
    }
    /* Some Workers return context-limit notices as HTTP 200 reply text; catch those too. */
    if(isContextLimitError(200,answer)){
     response=await fetch(chatUrl,{
      method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:buildEmergencyTepconRequest(text,priorHistory)
     });
     if(!response.ok)throw Error('会話内容を自動短縮して再試行しましたが、AIサービス側の上限に達しました。少し時間をおいて再送してください。');
     if((response.headers.get('content-type')||'').toLowerCase().includes('text/event-stream')){
      answer=await readAiStream(response,function(delta,full){answerBody.textContent=full;messagesEl.scrollTop=messagesEl.scrollHeight});
     }else{
      var retryPayload={};try{retryPayload=await response.json()}catch(_){}
      answer=String(retryPayload.reply||retryPayload.message||'');
     }
     if(!answer||isContextLimitError(200,answer))throw Error('会話内容を自動短縮して再試行しましたが、AIサービス側の上限に達しました。少し時間をおいて再送してください。');
     answerBody.textContent=answer;
    }
    chatHistory.push({role:'assistant',content:answer});chatHistory=chatHistory.slice(-6);
    bubble.textContent=answer.slice(0,150);
   card.dataset.mood='happy';
   card.dataset.gesture=pickGesture();
   card.classList.remove('is-speaking');void bubble.offsetWidth;card.classList.add('is-speaking');
  }catch(error){
   thinking.remove();
   if(chatHistory.length&&chatHistory[chatHistory.length-1].role==='user')chatHistory.pop();
   addMessage('assistant',error&&error.message?error.message:'ごめんね、今はAIにつながらなかったよ。');
  }finally{
   busy=false;send.disabled=false;input.disabled=false;if(!isMobileChatLayout())input.focus();messagesEl.scrollTop=messagesEl.scrollHeight;
  }
 }
 window.PGM_ASK_TEPCON=function(question){if(panel.hidden)openPanel();ask(question)};
 window.PGM_OPEN_TEPCON_AI=openPanel;
 launcher.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();if(panel.hidden)openPanel();else closePanel()});
 close.addEventListener('click',closePanel);
 form.addEventListener('submit',function(e){e.preventDefault();ask(input.value)});
 panel.querySelector('.tepcon-ai-quick').addEventListener('click',function(e){
  var button=e.target.closest('button[data-question]');
  if(button)ask(button.getAttribute('data-question'));
 });
 window.addEventListener('resize',placePanel);
 window.addEventListener('scroll',placePanel,true);
 if(window.visualViewport){
  window.visualViewport.addEventListener('resize',placePanel);
  window.visualViewport.addEventListener('scroll',placePanel);
 }
 window.addEventListener('orientationchange',function(){setTimeout(placePanel,120)});
}

initTepconAi();
restorePosition();showMessage(0);
var messageTimer=0,snapshotTimer=0;
function startMascotTimers(){
 if(document.hidden)return;
 if(!messageTimer)messageTimer=setInterval(nextMessage,7800);
 if(!snapshotTimer){refresh();snapshotTimer=setInterval(refresh,300000)}
}
function stopMascotTimers(){
 if(messageTimer){clearInterval(messageTimer);messageTimer=0}
 if(snapshotTimer){clearInterval(snapshotTimer);snapshotTimer=0}
}
startMascotTimers();
document.addEventListener('visibilitychange',function(){
 var hidden=document.visibilityState==='hidden';
 card.classList.toggle('is-page-hidden',hidden);
 if(hidden)stopMascotTimers();
 else{if(!drag)card.dataset.gesture=pickGesture();startMascotTimers()}
});
})();
