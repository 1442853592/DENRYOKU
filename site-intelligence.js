/* PGM Site Intelligence — screen-aware insights and on-demand Workers AI analysis. */
(() => {
'use strict';
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const TAB_META={
 overview:{title:'全国概況',focus:'全国9エリアの需給状況、OCCTO予備率、データ鮮度を横断して確認'},
 'wide-reserve':{title:'広域予備率',focus:'エリア別・広域ブロック別の予備率を対象日と対象時刻を明示して比較'},
 imbalance:{title:'インバランス価格',focus:'選択エリア・選択日・対象コマの不足側／余剰側価格と掲載状況を分析'},
 area:{title:'エリア需給',focus:'エリア別の需要・発電実績・電源構成・データ鮮度を確認。発電実績を供給力と混同しない'},
 renewable:{title:'再エネ・出力制御',focus:'太陽光・風力の発電実績と発電実績に占める比率を確認。出力制御見通しと混同しない'},
 'solar-sources':{title:'太陽光抑制',focus:'当日・翌日・翌々日の出力制御見通しと各社の取得状態・公表時刻を確認'},
 bg:{title:'BG管理',focus:'画面内に表示されているBG関連データ、対象期間、単位、未取得項目を確認'},
 planning:{title:'計画・実績',focus:'画面内の計画値と実績値の差を、同一エリア・同一時刻・同一単位で比較'},
 alerts:{title:'アラート・データ',focus:'発生中の警報、データ更新遅延、取得エラー、未取得エリアを分けて確認'},
 'advanced-monitor':{title:'高度分析・監視',focus:'統計偏差、過去比較、短時間予測の検証結果、シナリオ検証の前提条件を確認'}
};
const $=id=>document.getElementById(id);
const fmt=(value,digits=1)=>Number.isFinite(Number(value))?Number(value).toLocaleString('ja-JP',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
const cleanText=value=>String(value==null?'':value).replace(/\s+/g,' ').trim();
const safeArray=value=>Array.isArray(value)?value:[];
let shell,leadNode,metaNode,detailsNode,responseNode,detailButton,screenButton,overallButton;
let busy=false,lastView='',lastSignature='',lastRunAt=0,lastAutoSignature='';
const responseCache=new Map();

function sharedData(){try{return window.PGM_DATA||{}}catch(_){return {}}}
function activeView(){return document.querySelector('.view.active')||null}
function activeViewId(){return activeView()?.id||document.querySelector('#mainTabs .tab.active')?.dataset.view||'overview'}
function activeTabLabel(){
 const id=activeViewId();
 const tab=document.querySelector('#mainTabs .tab.active')||document.querySelector('#mainTabs .tab[data-view="'+id+'"]');
 return cleanText(tab?.textContent||TAB_META[id]?.title||id);
}
function activeSubtabId(){
 return document.querySelector('#advSubtabs [aria-selected="true"]')?.dataset.advTab||'overview';
}
function responseKey(viewId=activeViewId()){
 return viewId==='advanced-monitor'?viewId+'::'+activeSubtabId():viewId;
}
function latestPowerRows(power){
 const map=new Map();
 safeArray(power?.records).forEach(row=>{
  const area=cleanText(row?.area),stamp=String(row?.ts||'');
  if(!area)return;
  const old=map.get(area);
  if(!old||stamp>String(old.ts||''))map.set(area,row);
 });
 return [...map.values()].sort((a,b)=>AREAS.indexOf(a.area)-AREAS.indexOf(b.area));
}
function normalizeOccto(occto){
 if(safeArray(occto?.areas).length)return occto.areas.filter(row=>row&&row.area);
 const latest=new Map();
 safeArray(occto?.records).forEach(row=>{
  const area=cleanText(row?.area);if(!area)return;
  const stamp=String(row.ts||row.targetDate+' '+row.time||'');
  const old=latest.get(area);
  if(!old||stamp>old.stamp){
   const demand=Number(row.area_demand_mw),reserve=Number(row.area_reserve_mw);
   latest.set(area,{area,targetDate:row.targetDate,time:row.time,ts:row.ts,demandMW:demand,supplyMW:Number(row.area_supply_mw),reserveMW:reserve,reserveRate:demand>0&&Number.isFinite(reserve)?reserve/demand*100:null,blockReserveRate:Number(row.wide_reserve_rate),_stamp:stamp});
  }
 });
 return [...latest.values()];
}
function getMonthRows(month){
 const rows=safeArray(month?.records);
 if(!rows.length)return [];
 const date=$('imbDate')?.value||'';
 const area=$('imbArea')?.value||'';
 const scoped=rows.filter(row=>(!date||row.date===date)&&(!area||row.area===area));
 const source=scoped.length?scoped:rows;
 const latest=new Map();
 source.forEach(row=>{
  const key=String(row.area||'')+'|'+String(row.date||'');
  const old=latest.get(key);
  if(!old||Number(row.period)>Number(old.period))latest.set(key,row);
 });
 return [...latest.values()].slice(0,10);
}
function buildContext(){
 const data=sharedData();
 const power=data.power||{};
 const occto=data.occto||{};
 const solar=data.solar||{};
 const index=data.imbalanceIndex||{};
 const month=data.imbalanceMonth||{};
 const powerRows=latestPowerRows(power);
 const context={
  sourceStamp:new Date().toISOString(),
  power:{
   updated:power.updated||'',
   records:powerRows,
   areaStatus:safeArray(power.areaStatus).map(row=>({area:row.area,latest:row.latest,status:row.status,warning:row.warning,fetchState:row.fetchState})).slice(0,9)
  },
  occto:{
   updated:occto.updated||'',
   sourceDataUpdated:occto.sourceDataUpdated||'',
   selectedAt:occto.selectedAt||'',
   defaultTargetDate:occto.defaultTargetDate||'',
   areas:normalizeOccto(occto).slice(0,9),
   blocks:safeArray(occto.blocks).slice(0,6)
  },
  imbalanceIndex:{updated:index.updated||''},
  solar:{
   updated:solar.updated||'',
   areas:safeArray(solar.areas).map(row=>({
    area:row.area,sourceUpdated:row.sourceUpdated,fetchStatus:row.fetchStatus,
    today:row.today,tomorrow:row.tomorrow,dayAfterTomorrow:row.dayAfterTomorrow
   })).slice(0,10)
  },
  month:{
   month:month.month||'',
   updated:month.updated||'',
   records:getMonthRows(month)
  }
 };
 return context;
}
function readScreen(){
 const view=activeView();
 if(!view)return {headings:[],rows:[],controls:[],text:'表示中の画面を特定できません。'};
 const visible=node=>!!(node&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden');
 const headings=[];
 if(view.id==='advanced-monitor'){
  const sub=document.querySelector('#advSubtabs [aria-selected="true"]');
  if(sub)headings.push('高度分析サブタブ：'+cleanText(sub.textContent));
 }
 view.querySelectorAll('h1,h2,h3').forEach(node=>{
  if(!visible(node))return;
  const text=cleanText(node.textContent);
  if(text&&!headings.includes(text)&&headings.length<16)headings.push(text);
 });
 const rows=[];
 view.querySelectorAll('table').forEach((table,tableIndex)=>{
  if(tableIndex>=4||!visible(table))return;
  const headers=[...table.querySelectorAll('thead th')].map(cell=>cleanText(cell.textContent)).filter(Boolean).slice(0,10);
  const bodyRows=[...table.querySelectorAll('tbody tr')].slice(0,5).map(row=>
   [...row.querySelectorAll('th,td')].map(cell=>cleanText(cell.textContent)).filter(Boolean).join(' | ')
  ).filter(Boolean);
  if(headers.length||bodyRows.length)rows.push((headers.length?'見出し: '+headers.join(' / ')+'。':'')+bodyRows.join(' ; '));
 });
 const controls=[];
 view.querySelectorAll('select,input:not([type="password"]):not([type="hidden"]),textarea').forEach(node=>{
  if(controls.length>=10||!visible(node))return;
  const id=node.id||node.name||node.getAttribute('aria-label')||node.tagName;
  let value='';
  if(node.tagName==='SELECT')value=cleanText(node.selectedOptions?.[0]?.textContent||node.value);
  else if(node.type==='checkbox'||node.type==='radio')value=node.checked?'ON':'OFF';
  else value=cleanText(node.value).slice(0,60);
  if(value)controls.push(id+': '+value);
 });
 const stats=[];
 view.querySelectorAll('.kpi-label,.kpi-value,.status,.notice,.adv-badge,#advSubtabDescription').forEach(node=>{
  if(!visible(node))return;
  const value=cleanText(node.textContent);
  if(value&&stats.length<22&&!stats.includes(value))stats.push(value);
 });
 return {
  headings,rows,controls,stats,
  text:cleanText([
   '見出し='+headings.join(' / '),
   '表示値='+stats.join(' / '),
   '選択条件='+controls.join(' / '),
   '表データ='+rows.join(' || ')
  ].join('\n')).slice(0,3200)
 };
}
function reserveRows(context){return safeArray(context.occto?.areas).map(row=>({area:row.area,rate:Number(row.reserveRate),time:row.time||row.ts||'',date:row.targetDate||'',demand:row.demandMW,supply:row.supplyMW,reserve:row.reserveMW})).filter(row=>Number.isFinite(row.rate)).sort((a,b)=>a.rate-b.rate)}
function powerStatus(context){return safeArray(context.power?.areaStatus)}
function buildLocalInsight(viewId,context,screen){
 const reserve=reserveRows(context),statuses=powerStatus(context);
 const stale=statuses.filter(row=>['stale','error','fallback','partial'].includes(String(row.status||'').toLowerCase()));
 const powerRows=safeArray(context.power?.records);
 const solarAreas=safeArray(context.solar?.areas);
 const solarErrors=solarAreas.filter(row=>!['ok','success',''].includes(String(row.fetchStatus||'').toLowerCase()));
 const cutInstruction=solarAreas.filter(row=>['instruction','possible'].includes(String(row.today?.kind||'')));
 const latestPower=powerRows.reduce((latest,row)=>String(row.ts||'')>latest?String(row.ts||''):latest,'');
 const facts=[],checks=[];
 let lead='画面データを照合しています。表示中の数値と選択条件を確認します。';
 let severity='neutral';
 if(viewId==='overview'||viewId==='wide-reserve'){
  if(reserve.length){
   const low=reserve[0],high=reserve[reserve.length-1];
   lead='予備率の最小は'+low.area+' '+fmt(low.rate,2)+'%（'+(low.date?low.date+' ':'')+low.time+'）。対象時刻をそろえて比較しています。';
   severity=low.rate<3?'critical':low.rate<5?'warning':'neutral';
   facts.push('最小：'+low.area+' '+fmt(low.rate,2)+'% / '+low.date+' '+low.time);
   facts.push('最大：'+high.area+' '+fmt(high.rate,2)+'% / '+high.date+' '+high.time);
   facts.push('OCCTO公表元データ更新：'+(context.occto?.sourceDataUpdated||context.occto?.updated||'時刻不明'));
   checks.push('エリア予備率と広域ブロック予備率は別指標として確認');
  }else{
   lead='OCCTO予備率データがまだ読み取れていません。公表データの更新状態を確認してください。';
   severity='warning';
  }
  if(stale.length){
   facts.push('需給実績の更新遅延・取得注意：'+stale.length+'エリア（'+stale.map(row=>row.area).join('・')+'）');
   checks.push('需給実績は最終データ時刻を確認。取得成功とデータの新しさは別です。');
   if(severity==='neutral')severity='warning';
  }
 }else if(viewId==='imbalance'){
  const month=context.month||{};
  const area=$('imbArea')?.value||'東京';
  const date=$('imbDate')?.value||'';
  const row=safeArray(month.records).find(item=>item.area===area&&(!date||item.date===date));
  if(row){
   lead=area+'の'+row.date+' 最新掲載 '+row.period+'コマ：不足 '+fmt(row.shortage,2)+' / 余剰 '+fmt(row.surplus,2)+' 円/kWh。';
   facts.push('対象：'+row.date+' 第'+row.period+'コマ / '+area);
   facts.push('不足側 '+fmt(row.shortage,2)+'円/kWh、余剰側 '+fmt(row.surplus,2)+'円/kWh');
   if(row.volume!=null)facts.push('インバランス量 '+fmt(row.volume,0)+' kWh');
   facts.push('月別データ更新：'+(month.updated||context.imbalanceIndex?.updated||'不明'));
   checks.push('選択コマと価格データの更新時刻を分けて確認');
  }else{
   lead='選択したエリア・日付の価格行を取得できていません。対象日と月別データの読み込みを確認してください。';
   severity='warning';
  }
 }else if(viewId==='area'){
  const area=screen.controls.find(x=>/area|エリア/i.test(x))||'画面上の選択エリア';
  lead='エリア需給では需要と発電実績を別々に確認します。供給力の代替値として発電実績を使わないよう監視しています。';
  facts.push('最新掲載の需給実績時刻：'+(latestPower||'取得できていません'));
  facts.push('需給実績が取得できたエリア：'+powerRows.length+' / 9');
  facts.push('選択条件：'+area);
  checks.push('需要・発電実績・連系線は対象時刻と単位をそろえて比較');
  if(stale.length){facts.push('更新遅延：'+stale.length+'エリア');severity='warning'}
 }else if(viewId==='renewable'){
  const mix=powerRows.map(row=>{
   const generation=Number(row.generation),renew=(Number(row.solar)||0)+(Number(row.wind)||0);
   return {area:row.area,ratio:generation>0?renew/generation*100:null,renew,generation,ts:row.ts};
  }).filter(row=>Number.isFinite(row.ratio)).sort((a,b)=>b.ratio-a.ratio);
  if(mix.length){
   lead='太陽光＋風力の発電実績比率が最も高いのは'+mix[0].area+' '+fmt(mix[0].ratio,1)+'%（発電実績比）。';
   facts.push('上位：'+mix.slice(0,3).map(row=>row.area+' '+fmt(row.ratio,1)+'%').join(' / '));
   facts.push('この比率は太陽光＋風力 ÷ 発電実績。設備容量比や出力制御率ではありません。');
   checks.push('再エネ比率と出力制御見通しは異なるデータとして判断');
  }else{lead='発電構成の比較に必要なデータがまだ揃っていません。';severity='warning'}
  if(stale.length){facts.push('需給実績の更新遅延：'+stale.length+'エリア');severity='warning'}
 }else if(viewId==='solar-sources'){
  const total=solarAreas.length,good=solarAreas.filter(row=>['ok','success'].includes(String(row.fetchStatus||'').toLowerCase())).length;
  lead='太陽光出力制御見通し：取得正常 '+good+' / '+total+' エリア。';
  facts.push('取得注意・未取得：'+solarErrors.length+'エリア'+(solarErrors.length?'（'+solarErrors.map(row=>row.area).join('・')+'）':''));
  facts.push('当日・翌日・翌々日の見通しを個別に確認。取得正常でも抑制の有無を意味しません。');
  facts.push('データセット更新：'+(context.solar?.updated||'不明'));
  if(cutInstruction.length){facts.push('本日見通しの instruction / possible：'+cutInstruction.map(row=>row.area).join('・'));severity='warning'}
  else if(solarErrors.length){severity='warning'}
  checks.push('各社公表の更新時刻と取得時刻を分けて確認');
 }else if(viewId==='alerts'){
  const active=document.querySelectorAll('#advLiveAlerts .adv-alert-row');
  const critical=document.querySelectorAll('#advLiveAlerts .adv-alert-row.critical').length;
  const warnings=document.querySelectorAll('#advLiveAlerts .adv-alert-row.warning').length;
  lead='監視アラート：重大 '+critical+' 件、注意 '+warnings+' 件。';
  facts.push('画面内アラート行：'+active.length+'件');
  facts.push('需給実績の更新注意：'+stale.length+'エリア');
  facts.push('需給しきい値アラートとデータ取得異常は分けて確認します。');
  if(critical){severity='critical'}else if(warnings||stale.length){severity='warning'}
  checks.push('アラートの対象時刻・しきい値・データ鮮度を確認');
 }else if(viewId==='bg'){
  lead='BG管理の表示値・対象期間・単位を抽出しています。AI分析では確認できる値と未取得値を分けて説明します。';
  facts.push('画面内の見出し：'+(screen.headings.slice(0,5).join(' / ')||'取得なし'));
  facts.push('表示中の表：'+screen.rows.length+'ブロックを確認');
  checks.push('BG関連の実績と計画は対象期間・計量単位を確認');
 }else if(viewId==='planning'){
  lead='計画・実績の画面を読み取り、同一条件で比較できる行だけを分析対象にします。';
  facts.push('画面内の見出し：'+(screen.headings.slice(0,5).join(' / ')||'取得なし'));
  facts.push('表示中の表：'+screen.rows.length+'ブロックを確認');
  checks.push('異なる対象時刻や単位の値を差分計算しない');
 }else if(viewId==='advanced-monitor'){
  lead='高度分析画面を同期しました。統計検知・予測・シナリオの前提と検証件数を重視します。';
  facts.push('サブタブ説明：'+cleanText($('advSubtabDescription')?.textContent||'').slice(0,130));
  facts.push('需給実績の更新注意：'+stale.length+'エリア');
  facts.push('最新の需給実績時刻：'+(latestPower||'取得なし'));
  checks.push('統計偏差は異常候補であり、設備故障や需給逼迫の断定材料ではありません');
  checks.push('予測値は過去検証件数・誤差とセットで確認');
  if(stale.length)severity='warning';
 }else{
  lead='画面の表示値・選択条件・表を読み取り、AI分析の対象を同期しました。';
  facts.push('画面内の見出し：'+(screen.headings.slice(0,6).join(' / ')||'取得なし'));
  facts.push('表示中の表：'+screen.rows.length+'ブロックを確認');
 }
 if(!facts.length)facts.push('現在の画面から追加で確認できる数値はありません。');
 if(!checks.length)checks.push('AI詳細分析で、対象時刻・更新時刻・単位・欠損状況を区別して確認');
 return {lead,facts,checks,severity,updated:context.power?.updated||context.occto?.updated||context.solar?.updated||''};
}
function render(){
 if(!shell)return;
 const viewId=activeViewId(),context=buildContext(),screen=readScreen();
 const insight=buildLocalInsight(viewId,context,screen);
 const signature=[responseKey(viewId),context.power.updated,context.occto.sourceDataUpdated,context.solar.updated,context.month.updated,screen.controls.join('|')].join('::');
 if(signature===lastSignature)return;
 lastSignature=signature;
 lastView=viewId;
 shell.dataset.severity=insight.severity;
 const title=TAB_META[viewId]?.title||activeTabLabel();
 $('siteAiView').textContent=title;
 leadNode.textContent=insight.lead;
 metaNode.textContent='自動照合 '+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+' / '+(insight.updated?'基礎データ更新 '+insight.updated:'画面データを確認中');
 const factHost=$('siteAiFacts'),checkHost=$('siteAiChecks');
 factHost.replaceChildren(...insight.facts.map(value=>{const li=document.createElement('li');li.textContent=value;return li}));
 checkHost.replaceChildren(...insight.checks.map(value=>{const li=document.createElement('li');li.textContent=value;return li}));
 const cached=responseCache.get(responseKey(viewId));
 if(cached){
  responseNode.textContent=cached;
  responseNode.hidden=false;
  $('siteAiAnswerWrap').hidden=false;
  detailsNode.hidden=false;
  detailButton.setAttribute('aria-expanded','true');
  detailButton.textContent='詳細を閉じる';
 }else{
  responseNode.textContent='';
  responseNode.hidden=true;
  $('siteAiAnswerWrap').hidden=true;
  detailsNode.hidden=true;
  detailButton.setAttribute('aria-expanded','false');
  detailButton.textContent='根拠・AI分析を表示';
 }
}
function mount(){
 if(shell||!document.body)return;
 const nav=$('mainTabs');
 if(!nav)return;
 shell=document.createElement('section');
 shell.className='site-ai-rail';
 shell.id='siteIntelligence';
 shell.setAttribute('aria-label','画面連動型AI運用インテリジェンス');
 shell.innerHTML=
  '<div class="site-ai-top">'+
   '<div class="site-ai-brand"><span class="site-ai-glyph" aria-hidden="true">✦</span><div><b>TEPCON INTELLIGENCE</b><small>画面連動型 AI 運用インサイト</small></div></div>'+
   '<div class="site-ai-actions"><span class="site-ai-live"><i></i> SCREEN LINKED</span><button type="button" class="site-ai-secondary" id="siteAiDetails" aria-expanded="false">根拠・AI分析を表示</button><button type="button" class="site-ai-primary" id="siteAiAnalyze">この画面をAI分析</button><button type="button" class="site-ai-secondary" id="siteAiAnalyzeAll">全国横断</button></div>'+
  '</div>'+
  '<div class="site-ai-main"><span class="site-ai-eyebrow">ACTIVE VIEW · <b id="siteAiView">全国概況</b></span><p class="site-ai-lead" id="siteAiLead">画面データを照合しています。</p><div class="site-ai-meta" id="siteAiMeta">現在のタブとデータを同期中</div></div>'+
  '<div class="site-ai-details" id="siteAiDetailsPanel" hidden>'+
   '<div class="site-ai-detail-grid"><section><h3>確認できた事実</h3><ul id="siteAiFacts"></ul></section><section><h3>次に確認する観点</h3><ul id="siteAiChecks"></ul></section></div>'+
   '<section class="site-ai-answer-wrap" id="siteAiAnswerWrap" hidden><div class="site-ai-answer-head"><b>テプコンAIの分析</b><span id="siteAiModel"></span></div><div class="site-ai-answer" id="siteAiAnswer" aria-live="polite"></div></section>'+
   '<div class="site-ai-footnote">自動照合は画面上のデータから生成。AI分析はWorkers AIを利用します。公表元データの更新遅延・欠損はそのまま明示し、供給力や予備率を推定で補いません。</div>'+
  '</div>';
 nav.insertAdjacentElement('afterend',shell);
 leadNode=$('siteAiLead');metaNode=$('siteAiMeta');detailsNode=$('siteAiDetailsPanel');responseNode=$('siteAiAnswer');
 detailButton=$('siteAiDetails');screenButton=$('siteAiAnalyze');overallButton=$('siteAiAnalyzeAll');
 detailButton.addEventListener('click',()=>{
  const opening=detailsNode.hidden;
  detailsNode.hidden=!opening;detailButton.setAttribute('aria-expanded',String(opening));
  detailButton.textContent=opening?'詳細を閉じる':'根拠・AI分析を表示';
 });
 screenButton.addEventListener('click',()=>analyze(false));
 overallButton.addEventListener('click',()=>analyze(true));
 render();
 const navObserver=new MutationObserver(()=>{queueRender()});
 navObserver.observe(nav,{subtree:true,attributes:true,attributeFilter:['class','hidden']});
 const advancedNav=$('advSubtabs');
 if(advancedNav){
  const subObserver=new MutationObserver(()=>{queueRender()});
  subObserver.observe(advancedNav,{subtree:true,attributes:true,attributeFilter:['class','aria-selected','tabindex']});
  advancedNav.addEventListener('click',()=>setTimeout(queueRender,0));
 }
 document.addEventListener('click',event=>{
  if(event.target.closest('#mainTabs .tab'))setTimeout(render,0);
 },true);
 document.addEventListener('change',event=>{
  if(event.target.closest('.view select,.view input')){responseCache.delete(responseKey());queueRender()}
 });
 window.addEventListener('pgm:data-updated',()=>queueRender());
 setInterval(()=>{if(document.visibilityState==='visible')render()},45000);
}
let renderQueued=false;
function queueRender(){
 if(renderQueued)return;renderQueued=true;
 requestAnimationFrame(()=>{renderQueued=false;render()});
}
function screenPrompt(viewId,screen,insight,overall){
 const tab=TAB_META[viewId]?.title||activeTabLabel();
 const scope=overall?'全国9エリアを横断した総合分析':'現在開いている「'+tab+'」タブの画面分析';
 const focus=overall?'全国の需給、OCCTO予備率、価格、再エネ、データ健全性を横断':'この画面の目的に沿って重要数値・注意点・次の確認事項を分析';
 const facts=insight.facts.slice(0,4).join(' / ').slice(0,210);
 const visible=screen.text.slice(0,260);
 return [
  scope+'。'+focus+'。',
  '必須：確認できた事実・読み取れる意味・注意点を分け、日本語で簡潔かつ具体的に回答。',
  'エリア・対象日・対象時刻・単位を示せる範囲で示す。欠損・更新遅延は明記。',
  '異なる対象時刻を混ぜない。需要・発電実績を供給力とみなさない。発電実績と需要の差から予備率を推定しない。',
  'データにない数値・原因・将来予測を作らない。独自評価は公式指標ではない参考評価と明記。',
  '分析重点：'+(TAB_META[viewId]?.focus||'画面データを根拠に分析')+'。',
  '自動照合：'+facts+'。',
  '画面データ：'+visible
 ].join('\n').slice(0,980);
}
async function readAiStream(response,onChunk){
 const reader=response.body?.getReader?.();if(!reader)throw new Error('AIストリームを読み取れませんでした');
 const decoder=new TextDecoder();let buffer='',answer='';
 function line(value){if(!value||!value.startsWith('data:'))return;const raw=value.slice(5).trim();if(!raw||raw==='[DONE]')return;try{const p=JSON.parse(raw);let d='';if(Array.isArray(p?.choices)&&p.choices[0]){const x=p.choices[0];d=x.delta?.content||x.message?.content||''}else if(typeof p?.response==='string')d=p.response;if(typeof d==='string'&&d){answer+=d;if(onChunk)onChunk(d,answer)}}catch(_){}}
 while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});const rows=buffer.split(/\r?\n/);buffer=rows.pop()||'';rows.forEach(line)}
 buffer+=decoder.decode();if(buffer)line(buffer);return answer;
}
async function analyze(overall){
 if(busy)return;
 const now=Date.now();
 if(now-lastRunAt<27000){
  showStatus('AI分析は連続実行を避けるため、27秒以上間隔を空けてください。','warning');
  return;
 }
 const viewId=activeViewId(),analysisKey=responseKey(viewId),screen=readScreen(),context=buildContext(),insight=buildLocalInsight(viewId,context,screen);
 const prompt=screenPrompt(viewId,screen,insight,overall);
 busy=true;lastRunAt=now;
 responseCache.delete(analysisKey);
 screenButton.disabled=true;overallButton.disabled=true;
 screenButton.textContent='AI分析中…';
 $('siteAiAnswerWrap').hidden=false;
 responseNode.hidden=false;
 detailsNode.hidden=false;
 detailButton.setAttribute('aria-expanded','true');
 detailButton.textContent='詳細を閉じる';
 responseNode.textContent='テプコンAIが画面データを照合しています。対象時刻・データ鮮度・指標の意味を分けて分析します…';
 $('siteAiModel').textContent='Workers AI · '+(overall?'全国横断':'画面連動');
 try{
  const gateway=String(window.PGM_UPDATE_GATEWAY_URL||'https://eit-manual-update.1442853592fan.workers.dev').trim().replace(/\/$/,'');
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),35000);
  let response;
  try{
   response=await fetch(gateway+'/tepcon-chat',{
    method:'POST',mode:'cors',credentials:'omit',cache:'no-store',signal:controller.signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({message:prompt,history:[],data:context})
   });
  }finally{clearTimeout(timeout)}
  if(!response.ok){let err={};try{err=await response.json()}catch(_){}throw new Error(err.message||('AI応答エラー HTTP '+response.status))}
  let answer='',modelName='Workers AI';
  if((response.headers.get('content-type')||'').toLowerCase().includes('text/event-stream')){
   responseNode.textContent='';
   answer=await readAiStream(response,(delta,full)=>{if(responseKey(viewId)===analysisKey)responseNode.textContent=full});
   if(!answer)throw new Error('AIから回答本文を受信できませんでした');
   modelName=response.headers.get('x-ai-model')||modelName;
  }else{
   let payload={};try{payload=await response.json()}catch(_){}
   if(!payload.reply)throw new Error(payload.message||'AI応答を読み取れませんでした');
   answer=String(payload.reply);modelName=payload.model||modelName;
  }
  if(responseKey(viewId)===analysisKey){
   responseNode.textContent=answer;responseCache.set(analysisKey,answer);
   $('siteAiModel').textContent='モデル '+modelName+' · '+(overall?'全国横断 · ':'')+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'});
   $('siteAiAnswerWrap').hidden=false;
  }else{responseCache.set(analysisKey,answer)}
  shell.dataset.aiState='ready';
 }catch(error){
  const message=error?.name==='AbortError'?'AI応答がタイムアウトしました。通信状態を確認して再試行してください。':String(error?.message||error);
  responseNode.textContent='AI分析を完了できませんでした：'+message+'。AI Binding「AI」・レート制限KV「UPDATE_RATE_LIMIT_KV」・Workerの接続状態を確認してください。';
  $('siteAiModel').textContent='接続状態を確認';
  shell.dataset.aiState='error';
 }finally{
  busy=false;screenButton.disabled=false;overallButton.disabled=false;
  screenButton.textContent='この画面をAI分析';
 }
}
function showStatus(message,severity){
 const old=leadNode?.textContent||'';
 if(leadNode)leadNode.textContent=message;
 if(shell)shell.dataset.severity=severity||'neutral';
 setTimeout(()=>{if(leadNode&&leadNode.textContent===message)render()},4200);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
})();
