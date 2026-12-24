/* Advanced analytics module. Runs independently from the existing monitor. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const STATE_KEY='pgm_advanced_settings_v1';
const HISTORY_KEY='pgm_advanced_alert_history_v1';
const THEME_PRESETS={"forest":{"label":"フォレストグリーン","note":"深い森を思わせる標準レーシンググリーン","bg":"#07120F","panel":"#10221A","panel2":"#172D22","line":"#31513F","muted":"#91A99A","text":"#E7F2EA","cyan":"#9BCBAD","blue":"#8CAFC8","glow":"#163526"},"racing":{"label":"ブリティッシュレーシング","note":"英国スポーツカーの濃密なレーシンググリーン","bg":"#07110D","panel":"#102016","panel2":"#182C1D","line":"#35543A","muted":"#9AAE98","text":"#EAF2E8","cyan":"#86C98D","blue":"#9EB9A8","glow":"#1C3C25"},"emerald":{"label":"エメラルド","note":"鮮やかさを抑えた深みのあるエメラルド","bg":"#071512","panel":"#0E2420","panel2":"#15312B","line":"#28554A","muted":"#91AEA4","text":"#E5F4EF","cyan":"#65D8B6","blue":"#83C9CB","glow":"#12463B"},"midnight":{"label":"ミッドナイトブルー","note":"夜のコックピットをイメージした濃紺","bg":"#080F1B","panel":"#111D30","panel2":"#192A42","line":"#304968","muted":"#91A9C4","text":"#E7F0FC","cyan":"#91B8F4","blue":"#6E9EFF","glow":"#172C50"},"sapphire":{"label":"サファイア","note":"透明感のあるサファイアブルー","bg":"#07121D","panel":"#102338","panel2":"#16314B","line":"#2D5673","muted":"#8EADC3","text":"#E5F3FC","cyan":"#72C8F0","blue":"#71A9F7","glow":"#154365"},"titanium":{"label":"チタニウム","note":"冷たい金属光沢と精密機器のシルバー","bg":"#10151B","panel":"#1A232D","panel2":"#25313D","line":"#465564","muted":"#A8B5C1","text":"#EDF2F6","cyan":"#C4D2DF","blue":"#91B7D8","glow":"#344352"},"gunmetal":{"label":"ガンメタル","note":"硬質で落ち着いたダークメタリック","bg":"#0B1015","panel":"#171E25","panel2":"#222C35","line":"#414E59","muted":"#9AA8B4","text":"#E8EDF1","cyan":"#AEBCC8","blue":"#819CB3","glow":"#283744"},"amethyst":{"label":"アメジスト","note":"深い紫に淡いパープルの光を添えた配色","bg":"#100D1A","panel":"#1D172B","panel2":"#2A203D","line":"#4B3A63","muted":"#AA9BBE","text":"#F0EAF8","cyan":"#C4A7EF","blue":"#9EA9F7","glow":"#34234E"},"burgundy":{"label":"バーガンディ","note":"上質なワインレッドと控えめなローズ","bg":"#170D13","panel":"#26151E","panel2":"#35202B","line":"#5A3747","muted":"#B99BA8","text":"#F5EAF0","cyan":"#E2A1B7","blue":"#B5A5D7","glow":"#4A1F34"},"copper":{"label":"コッパー","note":"銅の質感と温かみのあるブロンズ","bg":"#17110D","panel":"#261B14","panel2":"#35271D","line":"#5C4330","muted":"#B8A28D","text":"#F4EDE5","cyan":"#DDAA7D","blue":"#B7A5D2","glow":"#4A2E1B"},"champagne":{"label":"シャンパンゴールド","note":"控えめな金色でまとめたラグジュアリー仕様","bg":"#15130D","panel":"#242116","panel2":"#332F20","line":"#5B5237","muted":"#B8B09A","text":"#F4F0E4","cyan":"#E2CB8B","blue":"#B5B4D0","glow":"#463D1E"},"arctic":{"label":"アークティック","note":"氷のような淡いシアンとスチールブルー","bg":"#09151A","panel":"#12242B","panel2":"#1B333C","line":"#365965","muted":"#98B3BB","text":"#E8F5F7","cyan":"#9BE1E8","blue":"#86C8E8","glow":"#16414A"},"volcanic":{"label":"ボルケーノ","note":"暗い溶岩色に鮮烈なアンバーを少しだけ","bg":"#170F0D","panel":"#271A17","panel2":"#38241F","line":"#604036","muted":"#B8A097","text":"#F4ECE8","cyan":"#E6A083","blue":"#B5A0C8","glow":"#4A261B"}};
const ACTIVE_KEY='pgm_advanced_active_alerts_v1';
const DEFAULTS={
 reserveCritical:3,reserveWarning:5,priceWarning:50,priceCritical:100,
 demandSpike:15,density:'compact',theme:'forest',fontScale:'standard',reducedMotion:false,defaultView:'overview',layoutVersion:2,hiddenKpis:[],hiddenPanels:[],panelOrder:[],favorites:['東京'],notify:false,widgetOrder:{},
 subtabOrder:[],subtabLabels:{},panelGroups:{},
 mainTabOrder:[],mainTabLabels:{},hiddenMainTabs:[],hiddenWidgets:[],hiddenSitePanels:[]
};
let settings=loadStored(STATE_KEY,DEFAULTS);
let eventHistory=loadStored(HISTORY_KEY,[]);
let previousAlertIds=loadStored(ACTIVE_KEY,[]);
let powerPayload=null,reservePayload=null,solarPayload=null,imbalanceIndex=null;
let monthCache=new Map(),powerHistoryCache=new Map(),lastRefresh=0,refreshing=false;
let currentAlerts=[];
let lastFetchResults=[];
let latestForecastModel=null;
let recoveryHistory=loadStored('pgm_recovery_history_v2',[]);
let recoveryRunning=false;
let advancedSubtabController=null;

function normalizeSettings(source){
 const raw=source&&typeof source==='object'&&!Array.isArray(source)?source:{};
 const result={...DEFAULTS};
 Object.keys(DEFAULTS).forEach(key=>{if(Object.prototype.hasOwnProperty.call(raw,key))result[key]=raw[key]});
 const ids=MAIN_TAB_DEFAULT_ORDER;
 const subtabs=['overview','alerts','analytics','lab','settings'];
 const groups=['overview','alerts','analytics','lab','settings'];
 const unique=(values,allowed)=>Array.isArray(values)?[...new Set(values.filter(value=>typeof value==='string'&&(!allowed||allowed.includes(value))).slice(0,200))]:[];
 const safeObject=(value,allowed,limit)=>Object.fromEntries(Object.entries(value&&typeof value==='object'&&!Array.isArray(value)?value:{}).filter(([key,val])=>
  typeof key==='string'&&(!allowed||allowed.includes(key))&&typeof val==='string'
 ).slice(0,100).map(([key,val])=>[key,String(val).replace(/[\u0000-\u001f]/g,'').slice(0,limit)]));
 const number=(value,fallback,min,max)=>{const n=Number(value);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback};
 result.reserveCritical=number(result.reserveCritical,3,0,100);
 result.reserveWarning=number(result.reserveWarning,5,result.reserveCritical,100);
 result.priceWarning=number(result.priceWarning,50,0,1000000);
 result.priceCritical=number(result.priceCritical,100,result.priceWarning,1000000);
 result.demandSpike=number(result.demandSpike,15,1,100);
 result.density=['compact','normal','comfortable'].includes(result.density)?result.density:'compact';
 if(result.theme==='ocean')result.theme='sapphire';
 if(result.theme==='graphite')result.theme='gunmetal';
 result.theme=Object.prototype.hasOwnProperty.call(THEME_PRESETS,result.theme)?result.theme:'forest';
 result.fontScale=['standard','large'].includes(result.fontScale)?result.fontScale:'standard';
 result.reducedMotion=!!result.reducedMotion;
 result.defaultView=ids.includes(result.defaultView)?result.defaultView:'overview';
 result.hiddenKpis=Array.isArray(result.hiddenKpis)?result.hiddenKpis.filter(value=>Number.isInteger(value)&&value>=0&&value<=3):[];
 result.hiddenPanels=unique(result.hiddenPanels);
 result.panelOrder=unique(result.panelOrder);
 result.favorites=unique(result.favorites,AREAS);
 result.notify=!!result.notify;
 result.widgetOrder=result.widgetOrder&&typeof result.widgetOrder==='object'&&!Array.isArray(result.widgetOrder)
  ?Object.fromEntries(Object.entries(result.widgetOrder).slice(0,20).map(([key,value])=>[key,unique(value)])):{};
 result.subtabOrder=unique(result.subtabOrder,subtabs);
 if(!result.subtabOrder.length)result.subtabOrder=[...subtabs];
 result.subtabLabels=safeObject(result.subtabLabels,subtabs,16);
 result.panelGroups=Object.fromEntries(Object.entries(result.panelGroups&&typeof result.panelGroups==='object'?result.panelGroups:{}).filter(([key,value])=>
  /^[a-z0-9_-]{1,90}$/.test(key)&&groups.includes(value)
 ).slice(0,100));
 result.mainTabOrder=unique(result.mainTabOrder,ids);
 ids.forEach(id=>{if(!result.mainTabOrder.includes(id))result.mainTabOrder.push(id)});
 result.mainTabLabels=safeObject(result.mainTabLabels,ids,18);
 result.hiddenMainTabs=unique(result.hiddenMainTabs,ids).filter(id=>id!=='advanced-monitor');
 result.hiddenWidgets=unique(result.hiddenWidgets);
 result.hiddenSitePanels=unique(result.hiddenSitePanels);
 result.layoutVersion=2;
 return result;
}

async function verifyAdminCenter(){
 const password=$('advAdminPassword'),button=$('advAdminVerify'),message=$('advAdminMessage');
 const readiness=$('advAdminReadiness'),runs=$('advAdminRuns');
 const secret=String(password?.value||'');
 if(!secret){if(message)message.textContent='管理用パスワードを入力してください。';password?.focus();return}
 const gateway=String(window.PGM_UPDATE_GATEWAY_URL||'').trim().replace(/\/$/,'');
 if(!/^https:\/\//i.test(gateway)){if(message)message.textContent='管理WorkerのHTTPS URLが設定されていません。';return}
 if(button?.disabled)return;
 button.disabled=true;button.textContent='認証・確認中…';
 if(message)message.textContent='Workerで認証し、GitHub Actionsの状態を確認しています…';
 if(readiness)readiness.innerHTML='<div class="admin-readiness-empty">状態を取得中…</div>';
 if(runs)runs.innerHTML='<span class="small">最新の実行履歴を取得中…</span>';
 try{
  const response=await fetch(gateway+'/admin-status',{
   method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({password:secret})
  });
  let payload={};try{payload=await response.json()}catch(_){}
  if(response.status===401)throw new Error('パスワードが一致しません。');
  if(response.status===429)throw new Error('認証試行回数の上限です。時間をおいて再試行してください。');
  if(!response.ok||payload.authenticated!==true)throw new Error(payload.message||'管理状態を取得できません。Workerの更新と設定を確認してください。');
  const components=payload.components||{};
  const rows=[
   ['パスワード認証','passwordAuth','Worker上で照合'],
   ['GitHub接続','githubApi','Actions API'],
   ['GitHub Token','githubToken','Secret設定済み'],
   ['認証制限KV','rateLimitKV','試行回数制限'],
   ['Workers AI','workersAI','テプコンAI Binding']
  ];
  if(readiness)readiness.innerHTML=rows.map(([label,key,detail])=>{
   const ok=!!components[key];
   return '<div class="admin-readiness-item '+(ok?'is-ready':'is-warning')+'"><span class="admin-led"></span><div><b>'+esc(label)+'</b><small>'+esc(ok?'正常：'+detail:'未設定または未接続')+'</small></div><strong>'+(ok?'OK':'要確認')+'</strong></div>';
  }).join('');
  const list=Array.isArray(payload.latestRuns)?payload.latestRuns:[];
  if(runs)runs.innerHTML=list.length?list.map(run=>{
   const status=String(run.conclusion||run.status||'unknown');
   const tone=status==='success'?'is-ready':status==='failure'?'is-warning':'is-pending';
   const stamp=run.createdAt?new Date(run.createdAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'時刻不明';
   const href=/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/[0-9]+$/.test(run.url||'')?run.url:'#';
   return '<a class="admin-run-row" href="'+href+'" target="_blank" rel="noopener noreferrer"><span class="admin-run-light '+tone+'"></span><span><b>'+esc(run.name||'ワークフロー')+'</b><small>'+esc(stamp)+' ・ '+esc(run.event||'')+'</small></span><strong>'+esc(status)+'</strong></a>';
  }).join(''):'<div class="admin-readiness-empty">実行履歴がありません。</div>';
  if(message)message.textContent='認証成功：'+esc(payload.repository||'POWER-GRID-MONITOR')+' の状態を確認しました。確認時刻 '+new Date(payload.checkedAt||Date.now()).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
 }catch(error){
  if(message)message.textContent='確認できませんでした：'+String(error?.message||error);
  if(readiness)readiness.innerHTML='<div class="admin-readiness-empty">Workerの /admin-status が未反映の場合、Cloudflare Workerへ最新版の worker/manual-update.js を再デプロイしてください。</div>';
  if(runs)runs.innerHTML='<span class="small">GitHub Actionsの状態は未取得です。</span>';
 }finally{
  if(password)password.value='';
  if(button){button.disabled=false;button.textContent='認証してシステム状態を確認'}
 }
}

function renderThemeChoices(){
 const select=$('advTheme'),host=$('advThemePalette');
 if(!select)return;
 if(!Object.prototype.hasOwnProperty.call(THEME_PRESETS,settings.theme))settings.theme='forest';
 select.innerHTML=Object.entries(THEME_PRESETS).map(([key,theme])=>'<option value="'+esc(key)+'">'+esc(theme.label)+'</option>').join('');
 select.value=settings.theme;
 if(host)host.innerHTML=Object.entries(THEME_PRESETS).map(([key,theme])=>
  '<button type="button" class="adv-theme-choice '+(key===settings.theme?'is-selected':'')+'" data-theme-pick="'+esc(key)+'" aria-pressed="'+(key===settings.theme?'true':'false')+'" title="'+esc(theme.note)+'" style="--theme-swatch-a:'+theme.cyan+';--theme-swatch-b:'+theme.blue+';--theme-swatch-bg:'+theme.panel+'"><span class="adv-theme-swatch"></span><span class="adv-theme-choice-copy"><b>'+esc(theme.label)+'</b><small>'+esc(theme.note)+'</small></span><span class="adv-theme-check" aria-hidden="true">✓</span></button>'
 ).join('');
 const note=$('advThemeNote');
 if(note)note.textContent=THEME_PRESETS[settings.theme].note;
}
function applyGlobalPreferences(){
 const theme=THEME_PRESETS[settings.theme]||THEME_PRESETS.forest;
 document.body.dataset.pgmTheme=settings.theme||'forest';
 document.body.dataset.pgmFont=settings.fontScale||'standard';
 Object.entries({
  '--bg':theme.bg,'--panel':theme.panel,'--panel2':theme.panel2,'--line':theme.line,
  '--muted':theme.muted,'--text':theme.text,'--cyan':theme.cyan,'--blue':theme.blue,
  '--bg-glow':theme.glow
 }).forEach(([name,value])=>document.body.style.setProperty(name,value));
 document.body.classList.toggle('pgm-reduce-motion',!!settings.reducedMotion);
 document.body.classList.toggle('adv-density-compact',settings.density==='compact');
 document.body.classList.toggle('adv-density-comfortable',settings.density==='comfortable');
 renderThemeChoices();
}
function renderDefaultViewOptions(){
 const select=$('advDefaultView');if(!select)return;
 const visible=mainTabItems().filter(item=>!item.hidden);
 select.innerHTML=visible.map(item=>{
  const id=item.dataset.view,tab=item.querySelector('.tab');
  const label=settings.mainTabLabels?.[id]||MAIN_TAB_LABELS[id]||mainTabDefaultLabel(tab);
  return '<option value="'+esc(id)+'">'+esc(label)+'</option>';
 }).join('');
 if(!visible.some(item=>item.dataset.view===settings.defaultView))settings.defaultView=visible[0]?.dataset.view||'overview';
 select.value=settings.defaultView;
}
function saveGlobalPreferences(){
 settings.theme=$('advTheme')?.value||'forest';
 settings.fontScale=$('advFontScale')?.value||'standard';
 settings.defaultView=$('advDefaultView')?.value||'overview';
 settings.reducedMotion=!!$('advReduceMotion')?.checked;
 settings.density=$('advDensity')?.value||'compact';
 saveStored(STATE_KEY,settings);
 applySettings();
 const status=$('advCustomizeStatus');
 if(status)status.textContent='サイト共通の表示設定を保存しました。この端末で次回起動時からも適用されます。';
}

function applyGlobalPreferencePreset(name){
 const presets={
  operations:{theme:'forest',fontScale:'standard',density:'compact',defaultView:'overview',reducedMotion:false,label:'運用監視向け'},
  analysis:{theme:'titanium',fontScale:'large',density:'comfortable',defaultView:'advanced-monitor',reducedMotion:false,label:'詳細分析向け'}
 };
 const preset=presets[name];if(!preset)return;
 Object.assign(settings,{theme:preset.theme,fontScale:preset.fontScale,density:preset.density,defaultView:preset.defaultView,reducedMotion:preset.reducedMotion});
 $('advTheme').value=settings.theme;$('advFontScale').value=settings.fontScale;$('advDensity').value=settings.density;
 $('advDefaultView').value=settings.defaultView;$('advReduceMotion').checked=settings.reducedMotion;
 saveGlobalPreferences();
 const status=$('advCustomizeStatus');
 if(status)status.textContent='「'+preset.label+'」プリセットを適用しました。画面構成やアラートしきい値は変更していません。';
}
function applyStartupView(){
 if(window.__PGM_USER_SELECTED_MAIN_TAB)return;
 const items=mainTabItems();
 const target=items.find(item=>item.dataset.view===settings.defaultView&&!item.hidden)||items.find(item=>!item.hidden);
 const button=target?.querySelector('.tab');
 if(button&&!button.classList.contains('active'))button.click();
}
function exportSettingsBackup(){
 saveCustomization();
 const payload={format:'pgm-site-settings',version:1,createdAt:new Date().toISOString(),settings:normalizeSettings(settings)};
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download='power-grid-monitor-settings-'+jstDate()+'.json';
 document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
 const status=$('advSettingsBackupStatus');
 if(status)status.textContent='バックアップを作成しました：'+jstDate();
}
async function importSettingsBackup(file){
 const status=$('advSettingsBackupStatus');
 try{
  if(!file)throw new Error('ファイルが選択されていません。');
  if(file.size>1024*1024)throw new Error('設定ファイルが大きすぎます。');
  const payload=JSON.parse(await file.text());
  if(payload?.format!=='pgm-site-settings'||payload?.version!==1||!payload.settings||typeof payload.settings!=='object'||Array.isArray(payload.settings))
   throw new Error('このサイトの設定バックアップ形式ではありません。');
  if(!window.confirm('現在の画面設定・しきい値をバックアップ内容で置き換えます。よろしいですか？'))return;
  const currentNotify=settings.notify;
  settings=normalizeSettings(payload.settings);
  settings.notify=currentNotify;
  saveStored(STATE_KEY,settings);
  try{localStorage.setItem('pgm_tab_order_v1',JSON.stringify(settings.mainTabOrder))}catch(error){}
  renderThresholdInputs();
  renderCustomization();
  advancedSubtabController?.apply();
  renderRankings();
  if(status)status.textContent='設定を復元しました。起動時の画面は次回再読み込み時に反映されます。';
 }catch(error){
  if(status)status.textContent='復元できませんでした：'+String(error?.message||error);
 }
}

function loadStored(key,fallback){
 try{const value=JSON.parse(localStorage.getItem(key));return value==null?fallback:value}catch(e){return fallback}
}
function saveStored(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch(e){}}
function esc(value){
 return String(value==null?'':value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function jstDate(date=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const val=k=>parts.find(x=>x.type===k)?.value||'00';
 return val('year')+'-'+val('month')+'-'+val('day');
}
function parseDateTime(value){
 if(!value)return null;
 const s=String(value).trim();
 const m=s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
 if(m)return new Date(Number(m[1]),Number(m[2])-1,Number(m[3]),Number(m[4]),Number(m[5]));
 const d=new Date(s);
 return Number.isNaN(d.getTime())?null:d;
}
function ageHours(value){
 const d=parseDateTime(value);
 return d==null?null:(Date.now()-d.getTime())/3600000;
}
function shiftDate(day,days){
 const d=new Date(day+'T12:00:00+09:00');
 d.setDate(d.getDate()+days);
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function monthKey(day){return String(day||'').slice(0,7).replace('-','')}
function fmt(value,d=1){
 return value==null||!Number.isFinite(Number(value))?'—':Number(value).toLocaleString('ja-JP',{maximumFractionDigits:d,minimumFractionDigits:d});
}
function fmtAge(value){
 const age=ageHours(value);
 if(age==null)return '時刻不明';
 if(age<0)return '時刻確認';
 if(age<1)return Math.round(age*60)+'分前';
 if(age<48)return age.toFixed(1)+'時間前';
 return (age/24).toFixed(1)+'日前';
}
async function fetchJson(path){
 const response=await fetch(path,{cache:'no-cache'});
 if(!response.ok)throw new Error(path+' HTTP '+response.status);
 return response.json();
}
async function loadPowerMonth(ym){
 if(!ym)return null;
 if(powerHistoryCache.has(ym))return powerHistoryCache.get(ym);
 const task=fetchJson('power_history/'+ym+'.json').then(x=>Array.isArray(x.records)?x.records:null).catch(()=>null);
 powerHistoryCache.set(ym,task);
 return task;
}
async function loadImbalanceMonth(ym){
 if(!ym||!imbalanceIndex?.months?.[ym])return null;
 if(monthCache.has(ym))return monthCache.get(ym);
 const task=fetchJson('imbalance_data/'+ym+'.json').then(x=>{
  const valid=Array.isArray(x.records)?x:null;
  monthCache.set(ym,valid);
  return valid;
 }).catch(()=>{monthCache.set(ym,null);return null});
 monthCache.set(ym,task);
 return task;
}
function getPowerRowsForDay(day){
 return (powerPayload?.records||[]).filter(r=>String(r.ts||'').slice(0,10)===day);
}
async function powerRowsForDay(day){
 const fromCurrent=getPowerRowsForDay(day);
 const historical=await loadPowerMonth(monthKey(day));
 const all=[...(historical||[]),...fromCurrent];
 const map=new Map();
 all.forEach(r=>map.set(String(r.ts)+'|'+String(r.area),r));
 return [...map.values()].filter(r=>String(r.ts||'').slice(0,10)===day).sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
}
function latestPowerDate(area){
 const rows=(powerPayload?.records||[]).filter(r=>!area||area==='全国計'||r.area===area);
 return rows.reduce((latest,r)=>String(r.ts||'').slice(0,10)>latest?String(r.ts||'').slice(0,10):latest,'');
}
function latestPowerRow(area,rows){
 const list=(rows||powerPayload?.records||[]).filter(r=>!area||r.area===area);
 return list.sort((a,b)=>String(b.ts).localeCompare(String(a.ts)))[0]||null;
}
function getDayMetric(rows,area,metric,clock){
 const chosen=(rows||[]).filter(r=>!area||area==='全国計'||r.area===area);
 if(!chosen.length)return {value:null,clock:null,count:0};
 let times=[...new Set(chosen.map(r=>String(r.ts||'').slice(11,16)).filter(Boolean))].sort();
 let target=clock;
 if(!target||!times.includes(target)){
  if(target&&times.length){
   target=times.reduce((best,t)=>Math.abs(timeMinutes(t)-timeMinutes(clock))<Math.abs(timeMinutes(best)-timeMinutes(clock))?t:best,times[0]);
  }else target=times[times.length-1]||null;
 }
 const atTime=chosen.filter(r=>String(r.ts||'').slice(11,16)===target);
 if(!atTime.length)return {value:null,clock:target,count:0};
 const valueOf=r=>{
  if(metric==='demand')return Number(r.demand);
  if(metric==='generation')return Number(r.generation);
  if(metric==='renewables')return (Number(r.solar)||0)+(Number(r.wind)||0);
  return null;
 };
 const values=atTime.map(valueOf).filter(Number.isFinite);
 return {value:values.length?values.reduce((a,b)=>a+b,0):null,clock:target,count:values.length};
}
function timeMinutes(v){const p=String(v||'00:00').split(':').map(Number);return (p[0]||0)*60+(p[1]||0)}
function imbalanceMetricForDay(rows,area,metric,period){
 const selected=(rows||[]).filter(r=>!area||area==='全国計'||r.area===area);
 if(!selected.length)return {value:null,period:null};
 const currentPeriod=period||Math.max(...selected.map(r=>Number(r.period)||0));
 const at=selected.filter(r=>Number(r.period)===currentPeriod);
 const vals=at.map(r=>Number(r[metric])).filter(Number.isFinite);
 if(!vals.length)return {value:null,period:currentPeriod};
 const value=area==='全国計'?vals.reduce((a,b)=>a+b,0):vals[0];
 return {value,period:currentPeriod};
}
function selectedArea(){return $('advCompareArea')?.value||'東京'}
function selectedMetric(){return $('advCompareMetric')?.value||'demand'}
function updateComparisonDefaults(){
 const metric=selectedMetric();
 const area=selectedArea();
 if(metric.startsWith('imbalance')){
  const ym=Object.keys(imbalanceIndex?.months||{}).sort().pop();
  const dataDate=ym?ym.slice(0,4)+'-'+ym.slice(4,6):jstDate().slice(0,7);
  if($('advCompareDate')&&!$('advCompareDate').dataset.userChanged){
   const monthRows=monthCache.get(ym);
   const records=monthRows&&typeof monthRows.then!=='function'?monthRows.records:[];
   const dates=(records||[]).map(r=>r.date).filter(Boolean).sort();
   $('advCompareDate').value=dates[dates.length-1]||jstDate();
  }
 }else if($('advCompareDate')&&!$('advCompareDate').dataset.userChanged){
  $('advCompareDate').value=latestPowerDate(area)||latestPowerDate('')||jstDate();
 }
}
async function metricAt(day,area,metric,clock,period){
 if(metric.startsWith('imbalance')){
  const ym=monthKey(day),payload=await loadImbalanceMonth(ym);
  if(!payload)return {value:null,reason:'インバランス月別データ未収録'};
  const key=metric==='imbalanceSurplus'?'surplus':metric==='imbalanceShortage'?'shortage':'volume';
  const rows=payload.records.filter(r=>r.date===day);
  const areaRows=rows.filter(r=>!area||area==='全国計'||r.area===area);
  if(!areaRows.length)return {value:null,reason:'対象日のデータなし'};
  const usePeriod=period||Math.max(...areaRows.map(r=>Number(r.period)||0));
  return Object.assign(imbalanceMetricForDay(rows,area,key,usePeriod),{period:usePeriod,reason:'同じ30分コマで比較'});
 }
 const rows=await powerRowsForDay(day);
 if(!rows.length)return {value:null,reason:'需給アーカイブ未蓄積'};
 const result=getDayMetric(rows,area,metric,clock);
 return Object.assign(result,{reason:result.value==null?'対象時刻のデータなし':'同じ時刻で比較'});
}
async function renderComparison(){
 const area=selectedArea(),metric=selectedMetric(),baseDay=$('advCompareDate')?.value||latestPowerDate(area);
 if(!baseDay)return;
 const isImbalance=metric.startsWith('imbalance');
 const labelMap={demand:'需要',generation:'発電実績',renewables:'太陽光・風力',imbalanceSurplus:'余剰単価',imbalanceShortage:'不足単価',imbalanceVolume:'インバランス量'};
 const unit=metric==='imbalanceVolume'?'kWh':isImbalance?'円/kWh':'万kW';
 const currentRows=isImbalance?null:await powerRowsForDay(baseDay);
 const currentImb=isImbalance?await loadImbalanceMonth(monthKey(baseDay)):null;
 let clock=null,period=null;
 if(isImbalance){
  const areaRows=(currentImb?.records||[]).filter(r=>r.date===baseDay&&(!area||area==='全国計'||r.area===area));
  period=areaRows.length?Math.max(...areaRows.map(r=>Number(r.period)||0)):null;
 }else{
  const latest=latestPowerRow(area,currentRows);
  clock=latest?String(latest.ts).slice(11,16):null;
 }
 const current=isImbalance
  ?imbalanceMetricForDay((currentImb?.records||[]).filter(r=>r.date===baseDay),area,metric==='imbalanceSurplus'?'surplus':metric==='imbalanceShortage'?'shortage':'volume',period)
  :getDayMetric(currentRows,area,metric,clock);
 $('advCompareCurrent').textContent=labelMap[metric]+'：'+(current.value==null?'データなし':fmt(current.value,metric==='imbalanceVolume'?0:2)+' '+unit);
 $('advCompareBasis').textContent='基準日 '+baseDay+(isImbalance?' / 第'+(period||'—')+'コマ':' / '+(clock||'時刻不明'));
 const bases=[{label:'前日',days:-1},{label:'前週',days:-7},{label:'前年同日',days:-365}];
 const rows=[];
 for(const base of bases){
  const day=shiftDate(baseDay,base.days);
  const past=await metricAt(day,area,metric,clock,period);
  const diff=current.value!=null&&past.value!=null?current.value-past.value:null;
  const pct=diff!=null&&past.value!==0?diff/Math.abs(past.value)*100:null;
  const state=past.value==null?'unavailable':diff==null?'unavailable':diff>0?'up':diff<0?'down':'same';
  rows.push('<tr><td>'+base.label+'</td><td>'+day+'</td><td class="num">'+(past.value==null?'未収録':fmt(past.value,metric==='imbalanceVolume'?0:2))+'</td><td class="num '+(state==='up'?'adv-up':state==='down'?'adv-down':'')+'">'+(diff==null?'—':(diff>0?'+':'')+fmt(diff,2))+'</td><td class="num">'+(pct==null?'—':(pct>0?'+':'')+fmt(pct,1)+'%')+'</td></tr>');
 }
 $('advCompareRows').innerHTML=rows.join('');
 $('advCompareHint').textContent=isImbalance
  ?'インバランス価格は同じエリア・同じ30分コマで比較します。'
  :'需要・発電・再エネは基準日の最新取得時刻と同じ時刻で比較します。前年データはアーカイブ蓄積開始前だと未収録になります。';
}
function forecastNumber(value){
 if(value==null||value===''||!Number.isFinite(Number(value)))return null;
 return Number(value);
}
function fitForecastTrend(values){
 const pairs=values.map((value,index)=>({x:index,y:forecastNumber(value)})).filter(item=>item.y!=null);
 if(pairs.length<4)return null;
 const newestIndex=values.length-1;
 const weights=pairs.map(item=>0.7+0.9*(item.x/Math.max(1,newestIndex)));
 const sumWeight=weights.reduce((a,b)=>a+b,0);
 const meanX=pairs.reduce((sum,item,i)=>sum+item.x*weights[i],0)/sumWeight;
 const meanY=pairs.reduce((sum,item,i)=>sum+item.y*weights[i],0)/sumWeight;
 let numerator=0,denominator=0;
 pairs.forEach((item,i)=>{
  numerator+=weights[i]*(item.x-meanX)*(item.y-meanY);
  denominator+=weights[i]*(item.x-meanX)*(item.x-meanX);
 });
 const slope=denominator?numerator/denominator:0;
 const intercept=meanY-slope*meanX;
 const residuals=pairs.map(item=>item.y-(intercept+slope*item.x));
 const rmse=Math.sqrt(residuals.reduce((sum,value)=>sum+value*value,0)/Math.max(1,residuals.length-2));
 const last=pairs[pairs.length-1].y;
 const forecasts=[1,2,3,4].map(step=>{
  const dampedSteps=(1-Math.pow(0.72,step))/(1-0.72);
  const value=Math.max(0,last+slope*dampedSteps);
  const margin=Math.max(rmse*1.45*Math.sqrt(step),Math.abs(value)*0.005,0.2);
  return {value,low:Math.max(0,value-margin),high:value+margin,margin};
 });
 return {last,slope,rmse,relativeError:rmse/Math.max(1,Math.abs(meanY)),forecasts,count:pairs.length};
}
function trendLabel(fit){
 if(!fit)return '算出不可';
 const rate=fit.slope*2/Math.max(1,Math.abs(fit.last))*100;
 if(rate>0.45)return '上昇傾向';
 if(rate< -0.45)return '低下傾向';
 return 'おおむね横ばい';
}
function renderForecast(){
 const area=$('advForecastArea')?.value||'東京';
 const rows=(powerPayload?.records||[]).filter(row=>row.area===area&&row.ts).slice().sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
 const unique=new Map();
 rows.forEach(row=>unique.set(String(row.ts),row));
 const ordered=[...unique.values()].sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
 if(!ordered.length){
  latestForecastModel=null;
  $('advForecastConfidence').textContent='予測不可';
  $('advForecastConfidence').className='adv-badge bad';
  $('advForecastSummary').textContent=area+' の需給実績がありません。データ取得状況を確認してください。';
  $('advForecastCards').innerHTML='<div class="adv-empty">対象エリアの実績データがありません。</div>';
  $('advForecastTable').innerHTML='';
  $('advForecastMeta').textContent='予測未実施';
  drawForecastChart(null);
  return;
 }
 const latestDate=String(ordered[ordered.length-1].ts).slice(0,10);
 const dayRows=ordered.filter(row=>String(row.ts).slice(0,10)===latestDate);
 const validRows=dayRows.filter(row=>forecastNumber(row.demand)!=null&&parseDateTime(row.ts));
 // 予測入力は30分間隔が途切れない直近区間だけを使う。
 const segment=[];
 for(let i=validRows.length-1;i>=0;i--){
  const current=validRows[i];
  if(segment.length){
   const newer=parseDateTime(segment[0].ts),older=parseDateTime(current.ts);
   const gap=newer&&older?(newer.getTime()-older.getTime())/60000:NaN;
   if(Math.round(gap)!==30)break;
  }
  segment.unshift(current);
  if(segment.length>=12)break;
 }
 const samples=segment.slice(-12);
 if(!samples.length){
  latestForecastModel=null;
  $('advForecastConfidence').textContent='予測不可';
  $('advForecastConfidence').className='adv-badge bad';
  $('advForecastSummary').textContent=area+'：需要実績の数値がありません。';
  $('advForecastCards').innerHTML='<div class="adv-empty">有効な需要実績が見つかりません。</div>';
  $('advForecastTable').innerHTML='';
  $('advForecastMeta').textContent='予測未実施';
  drawForecastChart(null);
  return;
 }
 const latest=samples[samples.length-1];
 const age=latest?ageHours(latest.ts):null;
 const baseDemand=samples.map(row=>forecastNumber(row.demand));
 const solarValues=samples.map(row=>forecastNumber(row.solar));
 const windValues=samples.map(row=>forecastNumber(row.wind));
 const renewableValues=samples.map((row,index)=>{
  const solar=solarValues[index],wind=windValues[index];
  return solar==null&&wind==null?null:(solar||0)+(wind||0);
 });
 const generationValues=samples.map(row=>forecastNumber(row.generation));
 const demandFit=fitForecastTrend(baseDemand);
 const solarFit=fitForecastTrend(solarValues);
 const windFit=fitForecastTrend(windValues);
 const renewableFit=fitForecastTrend(renewableValues);
 const generationFit=fitForecastTrend(generationValues);
 const stale=age==null||age<0||age>3;
 const enough=samples.length>=6&&demandFit&&renewableFit;
 const canForecast=!stale&&enough;
 const fitError=Math.max(demandFit?.relativeError||0,renewableFit?.relativeError||0);
 let confidence='低',confidenceReason='';
 if(canForecast&&age<=0.75&&samples.length>=10&&fitError<=0.045){confidence='高';confidenceReason='データが新しく、連続コマ数と変動の安定度が十分です。'}
 else if(canForecast&&age<=1.5&&samples.length>=8&&fitError<=0.12){confidence='中';confidenceReason='直近実績を利用できますが、変動幅を含む参考値です。'}
 else if(canForecast){confidence='低';confidenceReason='更新間隔または直近の変動が大きいため、参考レンジを広めに見てください。'}
 else if(stale){confidenceReason='最新実績が3時間を超えて古いため、現在時点の短時間予測は停止しています。'}
 else{confidenceReason='連続した30分実績が6コマ未満、または再エネ・需要の入力が不足しています。'}
 const confidenceNode=$('advForecastConfidence');
 confidenceNode.textContent='予測信頼度：'+(canForecast?confidence:'算出不可');
 confidenceNode.className='adv-badge '+(canForecast&&confidence==='高'?'':canForecast&&confidence==='中'?'warn':'bad');
 const valueOrNull=fit=>fit?.forecasts||[];
 const demandForecast=valueOrNull(demandFit),solarForecast=valueOrNull(solarFit),windForecast=valueOrNull(windFit),renewableForecast=valueOrNull(renewableFit),generationForecast=valueOrNull(generationFit);
 const cards=[];
 const addCard=(label,value,unit,sub='')=>{
  cards.push('<div class="adv-forecast-card"><span>'+esc(label)+'</span><b>'+fmt(value,1)+' <small>'+esc(unit)+'</small></b>'+(sub?'<span>'+esc(sub)+'</span>':'')+'</div>');
 };
 addCard('最新需要',demandFit?.last,'万kW',latest?.ts||'');
 if(canForecast){
  [0,1,2,3].forEach(index=>addCard('需要 '+((index+1)*30)+'分後',demandForecast[index]?.value,'万kW','±'+fmt(demandForecast[index]?.margin,1)+' 万kW'));
  addCard('太陽光 60分後',solarForecast[1]?.value,'万kW');
  addCard('太陽光 120分後',solarForecast[3]?.value,'万kW');
  addCard('風力 60分後',windForecast[1]?.value,'万kW');
  addCard('風力 120分後',windForecast[3]?.value,'万kW');
  const ratioNow=generationFit?.last>0&&renewableFit?.last!=null?renewableFit.last/generationFit.last*100:null;
  const ratio60=generationForecast[1]?.value>0&&renewableForecast[1]?.value!=null?renewableForecast[1].value/generationForecast[1].value*100:null;
  addCard('直近の再エネ比率',ratioNow,'%');
  addCard('再エネ比率 60分後',ratio60,'%');
  addCard('需要の変化',demandFit.slope*2,'万kW/時',trendLabel(demandFit));
  addCard('再エネの変化',renewableFit.slope*2,'万kW/時',trendLabel(renewableFit));
 }else{
  addCard('直近太陽光',solarFit?.last,'万kW');
  addCard('直近風力',windFit?.last,'万kW');
  addCard('直近再エネ',renewableFit?.last,'万kW');
 }
 $('advForecastCards').innerHTML=cards.join('');
 if(canForecast){
  $('advForecastSummary').textContent=area+'：需要は'+trendLabel(demandFit)+'、再エネは'+trendLabel(renewableFit)+'。直近'+samples.length+'コマ（約'+(samples.length*0.5)+'時間）の連続実績を重み付けして外挿しています。'+confidenceReason;
  const rows=[1,2,3,4].map((step,index)=>{
   const d=demandForecast[index],r=renewableForecast[index],ratio=generationForecast[index]?.value>0?r?.value/generationForecast[index].value*100:null;
   return '<tr><td>+'+(step*30)+'分</td><td class="num">'+fmt(d?.value,1)+'</td><td class="num">±'+fmt(d?.margin,1)+'</td><td class="num">'+fmt(r?.value,1)+'</td><td class="num">±'+fmt(r?.margin,1)+'</td><td class="num">'+fmt(ratio,1)+'%</td></tr>';
  }).join('');
  $('advForecastTable').innerHTML='<table class="adv-forecast-table"><thead><tr><th>予測時点</th><th class="num">需要（万kW）</th><th class="num">需要参考幅</th><th class="num">再エネ（万kW）</th><th class="num">再エネ参考幅</th><th class="num">再エネ比率</th></tr></thead><tbody>'+rows+'</tbody></table>';
 }else{
  $('advForecastSummary').textContent=area+'：'+confidenceReason+' 最新実績は '+latest.ts+' です。表示中の数値は実績であり、未来値ではありません。';
  $('advForecastTable').innerHTML='<div class="adv-empty">'+esc(confidenceReason)+'</div>';
 }
 $('advForecastMeta').textContent='対象 '+area+' / 最新実績 '+latest.ts+' / '+(age==null?'時刻不明':age.toFixed(1)+'時間前')+' / 連続実績 '+samples.length+'コマ / 予測方式：重み付き傾向＋時間経過による減衰 / 参考幅は直近残差と予測時間から計算。公式予測・統計的な信頼区間ではありません。';
 latestForecastModel={
  samples:samples.map(row=>({time:String(row.ts).slice(11,16),demand:forecastNumber(row.demand),renewable:((forecastNumber(row.solar)==null&&forecastNumber(row.wind)==null)?null:(forecastNumber(row.solar)||0)+(forecastNumber(row.wind)||0))})),
  demand:demandForecast,renewable:renewableForecast,
  canForecast,area
 };
 drawForecastChart(latestForecastModel);
}
function drawForecastChart(model){
 const canvas=$('advForecastChart');if(!canvas)return;
 const rect=canvas.getBoundingClientRect(),w=Math.max(260,rect.width),h=260,dpr=window.devicePixelRatio||1;
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 if(!model?.samples?.length){
  ctx.fillStyle='#9eaca3';ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillText('連続した実績データがありません',w/2,h/2);return;
 }
 const n=model.samples.length,total=n+(model.canForecast?4:0),left=52,right=18,plotWidth=w-left-right;
 const labels=model.samples.map(row=>row.time).concat(model.canForecast?['+30','+60','+90','+120']:[]);
 const panels=[
  {key:'demand',label:'需要（万kW）',color:'#65d99a',fit:model.demand},
  {key:'renewable',label:'太陽光＋風力（万kW）',color:'#62c5d8',fit:model.renewable}
 ];
 panels.forEach((panel,panelIndex)=>{
  const top=panelIndex===0?12:139,plotTop=top+18,plotHeight=78,bottom=plotTop+plotHeight;
  const actual=model.samples.map(row=>row[panel.key]);
  const future=panel.fit||[];
  const latestActual=actual.slice().reverse().find(value=>Number.isFinite(value));
  const values=actual.filter(Number.isFinite).concat(future.flatMap(item=>item?[item.low,item.high]:[]));
  if(!values.length)return;
  let min=Math.min(...values),max=Math.max(...values);
  const pad=Math.max((max-min)*0.16,Math.max(0.5,Math.abs(max)*0.01));
  min=Math.max(0,min-pad);max=max+pad;
  const y=value=>plotTop+(max-value)/Math.max(0.01,max-min)*plotHeight;
  const x=index=>left+index*plotWidth/Math.max(1,total-1);
  ctx.strokeStyle='rgba(181,198,188,.17)';ctx.lineWidth=1;
  for(let line=0;line<=2;line++){
   const yy=plotTop+line*plotHeight/2;
   ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right,yy);ctx.stroke();
  }
  ctx.fillStyle='#b8c5bd';ctx.font='10px system-ui';ctx.textAlign='left';ctx.fillText(panel.label,8,top+9);
  ctx.textAlign='right';ctx.fillText(fmt(max,0),left-7,plotTop+4);ctx.fillText(fmt(min,0),left-7,bottom);
  if(model.canForecast&&future.length){
   ctx.beginPath();
   future.forEach((item,index)=>{const xx=x(n+index);index?ctx.lineTo(xx,y(item.high)):ctx.moveTo(x(n-1),y(latestActual??item.high));ctx.lineTo(xx,y(item.high))});
   for(let index=future.length-1;index>=0;index--)ctx.lineTo(x(n+index),y(future[index].low));
   ctx.closePath();ctx.fillStyle=panelIndex===0?'rgba(101,217,154,.12)':'rgba(98,197,216,.12)';ctx.fill();
  }
  ctx.beginPath();let started=false;
  actual.forEach((value,index)=>{
   if(value==null||!Number.isFinite(value)){started=false;return}
   if(!started){ctx.moveTo(x(index),y(value));started=true}else ctx.lineTo(x(index),y(value));
  });
  ctx.strokeStyle=panel.color;ctx.lineWidth=2.1;ctx.setLineDash([]);ctx.stroke();
  if(model.canForecast&&future.length){
   ctx.beginPath();ctx.moveTo(x(n-1),y(latestActual??future[0].value));
   future.forEach((item,index)=>ctx.lineTo(x(n+index),y(item.value)));
   ctx.strokeStyle=panel.color;ctx.lineWidth=2.1;ctx.setLineDash([5,4]);ctx.stroke();ctx.setLineDash([]);
  }
  const marks=[0,Math.max(0,n-1),...(model.canForecast?[n+1,n+3]:[])];
  [...new Set(marks)].forEach(index=>{
   if(index>=total)return;
   ctx.fillStyle='#b8c5bd';ctx.textAlign='center';ctx.font='9px system-ui';
   ctx.fillText(labels[index]||'',x(index),bottom+13);
  });
 });
}
function renderOperationalPanels(){
 const rows=latestPowerByArea();
 const getValue=(row,key)=>row&&row[key]!=null&&Number.isFinite(Number(row[key]))?Number(row[key]):null;
 const sum=values=>values.length?values.reduce((a,b)=>a+b,0):null;
 const demand=sum(rows.map(row=>getValue(row,'demand')).filter(value=>value!=null));
 const generation=sum(rows.map(row=>getValue(row,'generation')).filter(value=>value!=null));
 const renewable=sum(rows.map(row=>{
  const solar=getValue(row,'solar'),wind=getValue(row,'wind');
  return solar==null&&wind==null?null:(solar||0)+(wind||0);
 }).filter(value=>value!=null));
 const ratio=generation>0&&renewable!=null?renewable/generation*100:null;
 const reserve=reserveByArea().sort((a,b)=>a.rate-b.rate);
 const latestMonth=Object.keys(imbalanceIndex?.months||{}).sort().pop();
 const cached=latestMonth?monthCache.get(latestMonth):null;
 const prices=cached&&typeof cached.then!=='function'?latestImbalanceRows(cached).map(row=>({
  area:row.area,price:Math.max(getValue(row,'surplus')||0,getValue(row,'shortage')||0),
  period:row.period,date:row.date
 })).sort((a,b)=>b.price-a.price):[];
 const solarAreas=solarPayload?.areas||[];
 const instructions=solarAreas.filter(row=>row.today?.kind==='instruction');
 const possibles=solarAreas.filter(row=>row.today?.kind==='possible');
 const missingPower=(powerPayload?.areaStatus||[]).filter(row=>['stale','fallback','error'].includes(row.status));
 const solarOk=solarAreas.filter(row=>row.fetchStatus==='ok').length;
 const solarStale=solarAreas.filter(row=>row.fetchStatus==='stale').length;
 const solarFailed=solarAreas.filter(row=>['error','unparsed'].includes(row.fetchStatus)).length;
 const demandMoves=rows.map(row=>{
  const latestTime=parseDateTime(row.ts);
  if(!latestTime)return null;
  const previousTime=new Date(latestTime.getTime()-30*60000);
  const stamp=previousTime.getFullYear()+'-'+String(previousTime.getMonth()+1).padStart(2,'0')+'-'+String(previousTime.getDate()).padStart(2,'0')+' '+String(previousTime.getHours()).padStart(2,'0')+':'+String(previousTime.getMinutes()).padStart(2,'0');
  const previous=(powerPayload?.records||[]).find(item=>item.area===row.area&&item.ts===stamp);
  const before=getValue(previous,'demand'),current=getValue(row,'demand');
  return before>0&&current!=null?{area:row.area,delta:(current-before)/before*100}:null;
 }).filter(Boolean).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
 const wideRates=reserveSnapshot();
 const worstWide=wideRates.length?wideRates.reduce((a,b)=>a.rate<b.rate?a:b):null;
 const worstPrice=prices[0]?.price;
 // Transparent heuristic index: this is an internal monitoring aid, not an OCCTO metric.
 const scoreParts=[];
 if(worstWide)scoreParts.push({weight:35,score:worstWide.rate<settings.reserveCritical?100:worstWide.rate<settings.reserveWarning?65:0});
 if(Number.isFinite(worstPrice))scoreParts.push({weight:20,score:worstPrice>=settings.priceCritical?100:worstPrice>=settings.priceWarning?65:0});
 if(solarAreas.length)scoreParts.push({weight:20,score:instructions.length?100:possibles.length?60:solarFailed||solarStale?25:0});
 if(demandMoves.length)scoreParts.push({weight:15,score:Math.min(100,Math.abs(demandMoves[0].delta)/Math.max(1,settings.demandSpike)*65)});
 if(powerPayload?.areaStatus?.length)scoreParts.push({weight:10,score:Math.min(100,missingPower.length/9*100)});
 const scoreWeight=scoreParts.reduce((n,x)=>n+x.weight,0);
 const riskScore=scoreWeight>=35?Math.round(scoreParts.reduce((n,x)=>n+x.score*x.weight,0)/scoreWeight):null;
 const riskLevel=riskScore==null?'未評価':riskScore>=65?'高':riskScore>=40?'上昇':riskScore>=20?'注意':'低';
 const riskTone=riskScore==null?'':riskScore>=65?'bad':riskScore>=20?'warning':'';
 const cards=[
  {label:'エリア別需要合計',value:fmt(demand,1),unit:'万kW',note:'各エリアの最新値を合算'},
  {label:'発電実績合計',value:fmt(generation,1),unit:'万kW',note:rows.length+'/9エリアの最新値'},
  {label:'太陽光＋風力',value:fmt(renewable,1),unit:'万kW',note:'発電実績比 '+fmt(ratio,1)+'%'},
  {label:'最低エリア予備率',value:reserve.length?fmt(reserve[0].rate,2):'—',unit:'%',note:reserve.length?reserve[0].area+' / '+reserve[0].time:'OCCTOデータ未取得',tone:reserve.length&&reserve[0].rate<settings.reserveCritical?'bad':reserve.length&&reserve[0].rate<settings.reserveWarning?'warning':''},
  {label:'最高インバランス価格',value:prices.length?fmt(prices[0].price,2):'—',unit:'円/kWh',note:prices.length?prices[0].area+' / '+prices[0].date+' 第'+prices[0].period+'コマ':'月別価格データ未取得',tone:prices.length&&prices[0].price>=settings.priceCritical?'bad':prices.length&&prices[0].price>=settings.priceWarning?'warning':''},
  {label:'出力制御見通し',value:instructions.length+'件',unit:'指示',note:'可能性 '+possibles.length+'件 / 正常 '+solarOk+'・遅延 '+solarStale+'・失敗 '+solarFailed, tone:instructions.length?'bad':possibles.length||solarStale||solarFailed?'warning':''},
  {label:'総合需給リスク指数',value:riskScore==null?'—':riskScore,unit:riskScore==null?'':'/100',note:riskScore==null?'評価材料が不足':riskLevel+' / 独自参考指標・公式指標ではありません',tone:riskTone}
 ];
 const host=$('advOpsCards');
 if(host)host.innerHTML=cards.map(card=>'<div class="adv-ops-card '+(card.tone||'')+'"><span>'+esc(card.label)+'</span><b>'+esc(card.value)+' <small>'+esc(card.unit)+'</small></b><em>'+esc(card.note)+'</em></div>').join('');
 const insights=[];
 if(reserve.length&&reserve[0].rate<settings.reserveWarning)insights.push({
  level:reserve[0].rate<settings.reserveCritical?'bad':'warning',
  title:'予備率が低いエリア',detail:reserve[0].area+' '+fmt(reserve[0].rate,2)+'%（'+reserve[0].time+'）'
 });
 if(prices.length&&prices[0].price>=settings.priceWarning)insights.push({
  level:prices[0].price>=settings.priceCritical?'bad':'warning',
  title:'インバランス価格がしきい値以上',detail:prices[0].area+' '+fmt(prices[0].price,2)+'円/kWh / 第'+prices[0].period+'コマ'
 });
 if(instructions.length)insights.push({level:'bad',title:'出力制御の指示見通し',detail:instructions.map(row=>row.area).join('・')});
 else if(possibles.length)insights.push({level:'warning',title:'出力制御の可能性',detail:possibles.map(row=>row.area).join('・')});
 if(missingPower.length)insights.push({
  level:'warning',title:'需給実績の更新に注意',detail:missingPower.slice(0,4).map(row=>row.area+' '+row.status).join('・')+(missingPower.length>4?' ほか':'')
 });
 if(demandMoves[0]&&Math.abs(demandMoves[0].delta)>=settings.demandSpike)insights.push({
  level:'warning',title:'30分間の需要変動',detail:demandMoves[0].area+' '+(demandMoves[0].delta>0?'+':'')+fmt(demandMoves[0].delta,1)+'%'
 });
 if(!insights.length)insights.push({level:'ok',title:'重大なしきい値超過なし',detail:'取得済みの予備率・価格・出力制御・更新状態は設定した注意条件に該当していません。'});
 const insightHost=$('advOpsInsights');
 if(insightHost)insightHost.innerHTML=insights.slice(0,5).map(item=>'<div class="adv-ops-insight '+item.level+'"><i></i><div><b>'+esc(item.title)+'</b><span>'+esc(item.detail)+'</span></div></div>').join('');
 const updated=$('advCommandUpdated');
 if(updated)updated.textContent='分析更新 '+new Date().toLocaleTimeString('ja-JP',{hour12:false})+' / 実績 '+rows.length+'/9エリア';
 const table=$('advAreaBalanceRows');
 if(table){
  const map=new Map(rows.map(row=>[row.area,row]));
  table.innerHTML=AREAS.map(area=>{
   const row=map.get(area);
   if(!row)return '<tr><td>'+area+'</td><td colspan="8">データなし</td></tr>';
   const latestTime=parseDateTime(row.ts);
   const previousTime=latestTime?new Date(latestTime.getTime()-30*60000):null;
   const previousStamp=previousTime?previousTime.getFullYear()+'-'+String(previousTime.getMonth()+1).padStart(2,'0')+'-'+String(previousTime.getDate()).padStart(2,'0')+' '+String(previousTime.getHours()).padStart(2,'0')+':'+String(previousTime.getMinutes()).padStart(2,'0'):'';
   const previous=(powerPayload?.records||[]).find(item=>item.area===area&&item.ts===previousStamp);
   const currentDemand=getValue(row,'demand'),previousDemand=getValue(previous,'demand');
   const delta=currentDemand!=null&&previousDemand>0?(currentDemand-previousDemand)/previousDemand*100:null;
   const solar=getValue(row,'solar'),wind=getValue(row,'wind');
   const renewableValue=solar==null&&wind==null?null:(solar||0)+(wind||0);
   const generationValue=getValue(row,'generation');
   const renewableRatio=generationValue>0&&renewableValue!=null?renewableValue/generationValue*100:null;
   const solarCut=getValue(row,'solarCut'),windCut=getValue(row,'windCut');
   const curtail=solarCut==null&&windCut==null?null:(solarCut||0)+(windCut||0);
   const tie=getValue(row,'tie');
   const deltaClass=delta==null?'':delta>0?'adv-up':delta<0?'adv-down':'';
   return '<tr><td>'+esc(area)+(settings.favorites.includes(area)?' ★':'')+'</td>'+
    '<td class="num">'+fmt(currentDemand,1)+'</td>'+
    '<td class="num '+deltaClass+'">'+(delta==null?'—':(delta>0?'+':'')+fmt(delta,1)+'%')+'</td>'+
    '<td class="num">'+fmt(generationValue,1)+'</td>'+
    '<td class="num">'+fmt(renewableValue,1)+'</td>'+
    '<td class="num">'+(renewableRatio==null?'—':fmt(renewableRatio,1)+'%')+'</td>'+
    '<td class="num">'+fmt(curtail,1)+'</td>'+
    '<td class="num">'+fmt(tie,1)+'</td>'+
    '<td>'+esc(row.ts)+'</td></tr>';
  }).join('');
 }
}

function latestImbalanceRows(payload){
 const records=payload?.records||[];
 const latestDate=records.reduce((v,r)=>String(r.date)>v?String(r.date):v,'');
 const subset=records.filter(r=>r.date===latestDate);
 const byArea=new Map();
 subset.forEach(r=>{
  const old=byArea.get(r.area);
  if(!old||Number(r.period)>Number(old.period))byArea.set(r.area,r);
 });
 return [...byArea.values()];
}
function reserveSnapshot(){
 const p=reservePayload;
 if(!p?.records?.length)return [];
 const today=jstDate();
 const date=p.defaultTargetDate||today;
 const now=new Date(),mins=now.getHours()*60+now.getMinutes();
 let rows=p.records.filter(r=>String(r.targetDate)===date);
 if(!rows.length)rows=p.records.filter(r=>String(r.targetDate)===p.defaultTargetDate);
 const periodEnd=t=>{
  const parts=String(t||'00:00').split(':').map(Number);
  return parts[0]*60+parts[1];
 };
 const eligible=rows.filter(r=>periodEnd(r.time)<=mins+30);
 const chosen=eligible.length?eligible:rows;
 const latestTime=chosen.reduce((v,r)=>periodEnd(r.time)>v?periodEnd(r.time):v,-1);
 const snapshot=chosen.filter(r=>periodEnd(r.time)===latestTime);
 const unique=new Map();
 snapshot.forEach(r=>{
  const key=String(r.blockNo||r.block_no||r.area||'');
  const reserve=Number(r.wide_reserve_rate);
  if(Number.isFinite(reserve))unique.set(key,{area:r.area,block:key,rate:reserve,time:r.time,targetDate:r.targetDate});
 });
 return [...unique.values()];
}
function detectAlerts(){
 const list=[];
 const push=(id,level,title,detail)=>list.push({id,level,title,detail,at:new Date().toISOString()});
 const rates=reserveSnapshot();
 if(rates.length){
  const worst=rates.reduce((a,b)=>a.rate<b.rate?a:b);
  if(worst.rate<settings.reserveCritical)push('reserve-critical-'+worst.block,'critical','広域予備率が危険水準',worst.block+' / '+fmt(worst.rate,2)+'%');
  else if(worst.rate<settings.reserveWarning)push('reserve-warning-'+worst.block,'warning','広域予備率が低下',worst.block+' / '+fmt(worst.rate,2)+'%');
 }
 reserveTrendByArea().forEach(item=>{
  if(item.delta<=-2)push('reserve-drop-'+item.area,'warning','予備率が短時間で低下',item.area+' / '+fmt(item.previous,2)+'% → '+fmt(item.latest,2)+'%（'+fmt(item.delta,2)+'pt）');
 });
 const month=monthKey((Object.keys(imbalanceIndex?.months||{}).sort().pop()||''));
 const imb=monthCache.get(month);
 if(imb&&typeof imb.then!=='function'){
  latestImbalanceRows(imb).forEach(r=>{
   const value=Math.max(Number(r.surplus)||0,Number(r.shortage)||0);
   if(value>=settings.priceCritical)push('price-critical-'+r.area,'critical','インバランス価格が高騰',r.area+' / '+fmt(value,2)+'円/kWh / 第'+r.period+'コマ');
   else if(value>=settings.priceWarning)push('price-warning-'+r.area,'warning','インバランス価格が上昇',r.area+' / '+fmt(value,2)+'円/kWh / 第'+r.period+'コマ');
  });
 }
 (powerPayload?.areaStatus||[]).forEach(item=>{
  if(item.status==='stale'||item.status==='fallback'){
   push('source-stale-'+item.area,'warning','需給データの更新遅延',item.area+' / '+(item.latest||'最終時刻不明'));
  }else{
   const age=ageHours(item.latest);
   if(age!=null&&age>36)push('source-stale-'+item.area,'warning','需給データの更新遅延',item.area+' / '+fmt(age,1)+'時間経過');
  }
 });
 const newestByArea=new Map();
 (powerPayload?.records||[]).forEach(r=>{
  const old=newestByArea.get(r.area);
  if(!old||String(r.ts)>String(old.ts))newestByArea.set(r.area,r);
 });
 newestByArea.forEach((latest,area)=>{
  const t=parseDateTime(latest.ts);
  if(!t)return;
  const priorTime=new Date(t.getTime()-30*60000);
  const priorStamp=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0')+' '+String(priorTime.getHours()).padStart(2,'0')+':'+String(priorTime.getMinutes()).padStart(2,'0');
  const prev=(powerPayload?.records||[]).find(r=>r.area===area&&r.ts===priorStamp);
  if(prev&&Number(prev.demand)>0){
   const change=(Number(latest.demand)-Number(prev.demand))/Number(prev.demand)*100;
   if(Math.abs(change)>=settings.demandSpike)push('demand-change-'+area,'warning','需要が大きく変動',area+' / '+(change>0?'+':'')+fmt(change,1)+'%');
  }
 });
 (solarPayload?.areas||[]).forEach(item=>{
  const status=item.today||{};
  if(status.kind==='instruction')push('solar-instruction-'+item.area,'critical','再エネ出力制御の指示予定',item.area+' / '+status.label);
  else if(status.kind==='possible')push('solar-possible-'+item.area,'warning','再エネ出力制御の可能性',item.area+' / '+status.label);
  if(item.fetchStatus==='error'||item.fetchStatus==='unparsed')push('solar-source-'+item.area,'warning','出力制御見通しの取得失敗',item.area+' / '+(item.error||'未取得'));
  else if(item.fetchStatus==='stale')push('solar-stale-'+item.area,'warning','出力制御見通しが古いデータ',item.area+' / '+(item.sourceUpdated||'前回公表値')+' / '+(item.error||'最新公表を確認できません'));
 });
 const activeIds=list.map(x=>x.id);
 const newAlerts=list.filter(x=>!previousAlertIds.includes(x.id));
 if(newAlerts.length){
  newAlerts.forEach(x=>eventHistory.unshift({level:x.level,title:x.title,detail:x.detail,at:x.at}));
  eventHistory=eventHistory.slice(0,100);
  saveStored(HISTORY_KEY,eventHistory);
  if(settings.notify&&'Notification'in window&&Notification.permission==='granted'){
   newAlerts.filter(x=>x.level==='critical').forEach(x=>new Notification(x.title,{body:x.detail,tag:x.id}));
  }
 }
 previousAlertIds=activeIds;
 saveStored(ACTIVE_KEY,previousAlertIds);
 currentAlerts=list;
}
function renderAlerts(){
 const critical=currentAlerts.filter(x=>x.level==='critical').length;
 const warning=currentAlerts.filter(x=>x.level==='warning').length;
 $('advAlertSummary').innerHTML=
  '<div class="adv-stat '+(critical?'critical':'')+'"><span>重大アラート</span><b>'+critical+'</b></div>'+
  '<div class="adv-stat '+(warning?'warning':'')+'"><span>注意アラート</span><b>'+warning+'</b></div>'+
  '<div class="adv-stat"><span>監視エリア</span><b>'+AREAS.length+'</b></div>'+
  '<div class="adv-stat"><span>履歴保存</span><b>'+eventHistory.length+'</b></div>';
 $('advLiveAlerts').innerHTML=currentAlerts.length?currentAlerts.map(x=>'<div class="adv-alert-row '+x.level+'"><i></i><div><b>'+esc(x.title)+'</b><small>'+esc(x.detail)+'</small></div><span>'+ (x.level==='critical'?'重大':'注意')+'</span></div>').join(''):'<div class="adv-empty">現在、設定した条件に該当するアラートはありません。</div>';
 $('advAlertHistory').innerHTML=eventHistory.slice(0,10).map(x=>'<div class="adv-history-row"><span class="adv-level '+esc(x.level)+'">'+(x.level==='critical'?'重大':'注意')+'</span><div><b>'+esc(x.title)+'</b><small>'+esc(x.detail)+'</small></div><time>'+new Date(x.at).toLocaleString('ja-JP',{hour12:false})+'</time></div>').join('')||'<div class="adv-empty">アラート履歴はまだありません。</div>';
}
function renderSourceHealth(){
 const cards=[];
 const powerAge=ageHours(powerPayload?.updated);
 cards.push({name:'需給データ',stamp:powerPayload?.updated||'未取得',age:powerAge,level:powerPayload?'good':'bad',detail:'data.json / '+(powerPayload?.records?.length||0)+'件'});
 const reserveAge=ageHours(reservePayload?.sourceDataUpdated);
 cards.push({name:'OCCTO広域予備率',stamp:reservePayload?.sourceDataUpdated||'公表時刻不明',age:reserveAge,level:!reservePayload?'bad':reserveAge!=null&&reserveAge>2?'warning':'good',detail:'取得 '+(reservePayload?.updated||'未取得')});
 const latestMonth=Object.keys(imbalanceIndex?.months||{}).sort().pop();
 const monthPayload=latestMonth?monthCache.get(latestMonth):null;
 cards.push({name:'インバランス価格',stamp:monthPayload&&typeof monthPayload.then!=='function'?monthPayload.updated:(imbalanceIndex?.updated||'未取得'),age:ageHours(monthPayload&&typeof monthPayload.then!=='function'?monthPayload.updated:imbalanceIndex?.updated),level:imbalanceIndex?'good':'bad',detail:latestMonth?latestMonth.slice(0,4)+'/'+latestMonth.slice(4,6):'月別索引なし'});
 const solarRows=solarPayload?.areas||[];
 const solarGood=solarRows.filter(x=>x.fetchStatus==='ok').length;
 const solarStaleRows=solarRows.filter(x=>x.fetchStatus==='stale');
 const solarBadRows=solarRows.filter(x=>['error','unparsed'].includes(x.fetchStatus));
 const solarLevel=!solarPayload||solarBadRows.length?'bad':solarStaleRows.length?'warning':'good';
 const solarProblemNames=[...solarStaleRows,...solarBadRows].map(x=>x.area+(x.fetchStatus==='stale'?'(遅延)':'(取得失敗)'));
 cards.push({name:'太陽光抑制見通し',stamp:solarPayload?.updated||'未取得',age:ageHours(solarPayload?.updated),level:solarLevel,detail:solarGood+'/'+solarRows.length+'エリア正常'+(solarProblemNames.length?' / '+solarProblemNames.join('・'):'')});
 $('advSourceCards').innerHTML=cards.map(x=>{
  const age=x.age;
  const level=x.level==='bad'||(age!=null&&age>24)?'bad':x.level==='warning'||(age!=null&&age>3)?'warning':'good';
  return '<div class="adv-source-card '+level+'"><div><b>'+esc(x.name)+'</b><span class="adv-pill '+level+'">'+(level==='good'?'正常':level==='warning'?'遅延注意':'未取得')+'</span></div><small>'+esc(x.detail)+'</small><small>更新 '+esc(x.stamp)+' / '+fmtAge(x.stamp)+'</small></div>';
 }).join('');
 const areaRows=(powerPayload?.areaStatus||[]).map(x=>{
  const level=x.status==='ok'?'good':x.status==='stale'||x.status==='fallback'?'warning':'bad';
  return '<tr><td>'+esc(x.area)+'</td><td><span class="adv-pill '+level+'">'+esc(x.status)+'</span></td><td>'+esc(x.latest||'—')+'</td><td>'+esc(x.warning||fmtAge(x.latest))+'</td></tr>';
 }).join('');
 $('advAreaHealthRows').innerHTML=areaRows||'<tr><td colspan="4">エリア別状態なし</td></tr>';
}
function latestPowerByArea(){
 const map=new Map(),today=jstDate();
 (powerPayload?.records||[]).filter(r=>String(r.ts||'').slice(0,10)===today).forEach(r=>{
  const old=map.get(r.area);
  if(!old||String(r.ts)>String(old.ts))map.set(r.area,r);
 });
 return [...map.values()];
}
function reserveByArea(){
 const p=reservePayload;
 if(!p?.records?.length)return [];
 const date=p.defaultTargetDate||jstDate();
 const mins=new Date().getHours()*60+new Date().getMinutes();
 const rows=p.records.filter(r=>String(r.targetDate)===date&&r.area);
 const map=new Map();
 rows.forEach(r=>{
  const tm=timeMinutes(r.time);
  if(tm>mins+30)return;
  const demand=Number(r.area_demand_mw),reserve=Number(r.area_reserve_mw);
  if(!(demand>0)||!Number.isFinite(reserve))return;
  const old=map.get(r.area);
  if(!old||tm>old.tm)map.set(r.area,{area:r.area,rate:reserve/demand*100,time:r.time,tm});
 });
 return [...map.values()];
}
function reserveTrendByArea(){
 const p=reservePayload;
 if(!p?.records?.length)return [];
 const target=p.defaultTargetDate||jstDate();
 const mins=new Date().getHours()*60+new Date().getMinutes();
 const grouped=new Map();
 p.records.filter(r=>String(r.targetDate)===target&&r.area).forEach(r=>{
  const tm=timeMinutes(r.time),demand=Number(r.area_demand_mw),reserve=Number(r.area_reserve_mw);
  if(tm>mins+30||!(demand>0)||!Number.isFinite(reserve))return;
  const list=grouped.get(r.area)||[];
  list.push({time:r.time,tm,rate:reserve/demand*100});
  grouped.set(r.area,list);
 });
 const out=[];
 grouped.forEach((list,area)=>{
  list.sort((a,b)=>a.tm-b.tm);
  if(list.length<2)return;
  const previous=list[list.length-2],latest=list[list.length-1];
  out.push({area,previous:previous.rate,latest:latest.rate,delta:latest.rate-previous.rate,from:previous.time,to:latest.time});
 });
 return out;
}
function renderRankings(){
 const latest=latestPowerByArea();
 const demand=latest.slice().sort((a,b)=>Number(b.demand)-Number(a.demand));
 $('advDemandRanks').innerHTML=demand.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.area)+(settings.favorites.includes(r.area)?' ★':'')+'</td><td class="num">'+fmt(r.demand,1)+'</td><td>'+esc(r.ts)+'</td></tr>').join('')||'<tr><td colspan="4">需給データなし</td></tr>';
 const renewable=latest.map(r=>({area:r.area,ratio:Number(r.generation)>0?((Number(r.solar)||0)+(Number(r.wind)||0))/Number(r.generation)*100:null,stamp:r.ts})).sort((a,b)=>(b.ratio??-1)-(a.ratio??-1));
 $('advRenewableRanks').innerHTML=renewable.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.area)+(settings.favorites.includes(r.area)?' ★':'')+'</td><td class="num">'+fmt(r.ratio,1)+'%</td><td>'+esc(r.stamp)+'</td></tr>').join('')||'<tr><td colspan="4">再エネデータなし</td></tr>';
 const reserve=reserveByArea().sort((a,b)=>a.rate-b.rate);
 $('advReserveRanks').innerHTML=reserve.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.area)+(settings.favorites.includes(r.area)?' ★':'')+'</td><td class="num">'+fmt(r.rate,2)+'%</td><td>'+esc(r.time)+'</td></tr>').join('')||'<tr><td colspan="4">OCCTO予備率データなし</td></tr>';
 const latestMonth=Object.keys(imbalanceIndex?.months||{}).sort().pop();
 const payload=latestMonth?monthCache.get(latestMonth):null;
 const prices=payload&&typeof payload.then!=='function'?latestImbalanceRows(payload).map(r=>({area:r.area,price:Math.max(Number(r.surplus)||0,Number(r.shortage)||0),period:r.period,date:r.date})).sort((a,b)=>b.price-a.price):[];
 $('advPriceRanks').innerHTML=prices.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.area)+(settings.favorites.includes(r.area)?' ★':'')+'</td><td class="num">'+fmt(r.price,2)+'</td><td>'+esc(r.date)+' / '+r.period+'コマ</td></tr>').join('')||'<tr><td colspan="4">価格データを読み込み中</td></tr>';
 const curtailKinds={instruction:3,possible:2,biomass:1,battery:1,none:0,unknown:-1};
 const solarRanks=(solarPayload?.areas||[]).map(r=>({area:r.area,label:r.today?.label||'未取得',kind:r.today?.kind||'unknown',status:r.fetchStatus||'unknown'})).sort((a,b)=>(curtailKinds[b.kind]??-1)-(curtailKinds[a.kind]??-1));
 $('advSolarRanks').innerHTML=solarRanks.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.area)+(settings.favorites.includes(r.area)?' ★':'')+'</td><td>'+esc(r.label)+'</td><td><span class="adv-pill '+(r.kind==='instruction'?'bad':r.kind==='possible'?'warning':r.status==='ok'?'good':'bad')+'">'+esc(r.status)+'</span></td></tr>').join('')||'<tr><td colspan="4">見通しデータなし</td></tr>';
}
function overviewGroups(){
 const groups=[
  {id:'overview-two',title:'全国概況：2列パネル',selector:'#overview>.grid2'},
  {id:'overview-three',title:'全国概況：3列パネル',selector:'#overview>.grid3'}
 ];
 groups.forEach(group=>{
  const parent=document.querySelector(group.selector);
  if(parent)[...parent.querySelectorAll(':scope>.panel')].forEach((panel,index)=>{if(!panel.dataset.advWidget)panel.dataset.advWidget=group.id+'-'+index});
 });
 return groups;
}
function reorderOverviewGroup(groupId){
 const group=overviewGroups().find(x=>x.id===groupId);
 const parent=group?document.querySelector(group.selector):null;
 if(!parent)return;
 const panels=[...parent.querySelectorAll(':scope>.panel')];
 const current=panels.map(x=>x.dataset.advWidget);
 const order=(settings.widgetOrder||{})[groupId]||current;
 const map=new Map(panels.map(x=>[x.dataset.advWidget,x]));
 order.forEach(id=>{const node=map.get(id);if(node){parent.appendChild(node);map.delete(id)}});
 map.forEach(node=>parent.appendChild(node));
}
function renderOverviewOrder(){
 const host=$('advOverviewOrder');if(!host)return;
 const groups=overviewGroups();
 host.innerHTML=groups.map(group=>{
  const parent=document.querySelector(group.selector);
  const panels=parent?[...parent.querySelectorAll(':scope>.panel')]:[];
  return '<div class="adv-widget-group"><b>'+group.title+'</b>'+panels.map((panel,index)=>{
   const id=panel.dataset.advWidget;
   const label=panel.querySelector('h2')?.textContent?.trim()||'パネル '+(index+1);
   return '<div class="adv-widget-row"><span>'+esc(label)+'</span><span><button type="button" data-widget-move="'+id+'" data-widget-group="'+group.id+'" data-direction="-1" '+(index===0?'disabled':'')+'>↑</button><button type="button" data-widget-move="'+id+'" data-widget-group="'+group.id+'" data-direction="1" '+(index===panels.length-1?'disabled':'')+'>↓</button></span></div>';
  }).join('')+'</div>';
 }).join('');
}
function moveOverviewWidget(groupId,widgetId,direction){
 const group=overviewGroups().find(x=>x.id===groupId);
 const parent=group?document.querySelector(group.selector):null;
 if(!parent)return;
 const panels=[...parent.querySelectorAll(':scope>.panel')];
 const order=panels.map(x=>x.dataset.advWidget);
 const from=order.indexOf(widgetId),to=from+direction;
 if(from<0||to<0||to>=order.length)return;
 const swap=order[from];order[from]=order[to];order[to]=swap;
 settings.widgetOrder=Object.assign({},settings.widgetOrder,{[groupId]:order});
 saveStored(STATE_KEY,settings);
 reorderOverviewGroup(groupId);
 renderOverviewOrder();
}
function advancedPanelNodes(){
 return [...document.querySelectorAll('#advanced-monitor .adv-grid>.adv-panel[data-adv-panel]')];
}
function allAdvancedPanelNodes(){
 return [...document.querySelectorAll('#advanced-monitor [data-adv-panel]')];
}
function advancedPanelLabel(panel){
 return panel.querySelector('h2')?.textContent?.trim()||panel.dataset.advPanel;
}
function reorderAdvancedPanels(){
 const grid=document.querySelector('#advanced-monitor .adv-grid');
 if(!grid)return;
 const nodes=advancedPanelNodes();
 const map=new Map(nodes.map(panel=>[panel.dataset.advPanel,panel]));
 const order=Array.isArray(settings.panelOrder)?settings.panelOrder:[];
 order.forEach(id=>{const panel=map.get(id);if(panel){grid.appendChild(panel);map.delete(id)}});
 map.forEach(panel=>grid.appendChild(panel));
 const pinned=grid.querySelector('.adv-panel[data-adv-panel-settings]');
 if(pinned)grid.appendChild(pinned);
}
function renderAdvancedPanelControls(){
 const panels=advancedPanelNodes();
 const allPanels=allAdvancedPanelNodes();
 const visibility=$('advPanelVisibility'),orderHost=$('advPanelOrder');
 if(visibility){
  visibility.innerHTML=allPanels.map(panel=>{
   const id=panel.dataset.advPanel;
   const checked=!(settings.hiddenPanels||[]).includes(id);
   return '<label class="adv-check"><input type="checkbox" data-adv-panel-visible="'+esc(id)+'" '+(checked?'checked':'')+'><span>'+esc(advancedPanelLabel(panel))+'</span></label>';
  }).join('');
 }
 if(orderHost){
  orderHost.innerHTML=panels.map((panel,index)=>{
   const id=panel.dataset.advPanel;
   return '<div class="adv-widget-row"><span>'+esc(advancedPanelLabel(panel))+'</span><span><button type="button" data-adv-panel-move="'+esc(id)+'" data-direction="-1" '+(index===0?'disabled':'')+'>↑</button><button type="button" data-adv-panel-move="'+esc(id)+'" data-direction="1" '+(index===panels.length-1?'disabled':'')+'>↓</button></span></div>';
  }).join('');
 }
}
function sitePanelNodes(){
 const result=[];
 document.querySelectorAll('.view:not(#overview):not(#advanced-monitor)').forEach(view=>{
  [...view.querySelectorAll('.panel')].forEach((panel,index)=>{
   if(!panel.dataset.pgmSitePanel)panel.dataset.pgmSitePanel=view.id+'-panel-'+index;
   result.push(panel);
  });
 });
 return result;
}
function renderSitePanelVisibility(){
 const host=$('advSitePanelVisibility');if(!host)return;
 const hidden=new Set(settings.hiddenSitePanels||[]);
 host.innerHTML=sitePanelNodes().map(panel=>{
  const view=panel.closest('.view'),id=panel.dataset.pgmSitePanel;
  const title=panel.querySelector('h2')?.textContent?.trim()||panel.querySelector('h3')?.textContent?.trim()||'パネル';
  const viewName=MAIN_TAB_LABELS[view?.id]||view?.id||'画面';
  return '<label class="adv-check"><input type="checkbox" data-site-panel-visible="'+esc(id)+'" '+(!hidden.has(id)?'checked':'')+'><span>'+esc(viewName+' / '+title)+'</span></label>';
 }).join('');
}
function applySettings(){
 applyGlobalPreferences();
 const kpis=[...document.querySelectorAll('.kpis>.panel')];
 kpis.forEach((card,i)=>card.classList.toggle('adv-kpi-hidden',(settings.hiddenKpis||[]).includes(i)));
 allAdvancedPanelNodes().forEach(panel=>panel.classList.toggle('adv-panel-hidden',(settings.hiddenPanels||[]).includes(panel.dataset.advPanel)));
 overviewGroups().forEach(group=>reorderOverviewGroup(group.id));
 const hiddenWidgets=new Set(settings.hiddenWidgets||[]);
 overviewGroups().forEach(group=>{
  const parent=document.querySelector(group.selector);
  parent?.querySelectorAll(':scope>.panel').forEach(panel=>panel.classList.toggle('adv-widget-hidden',hiddenWidgets.has(panel.dataset.advWidget)));
 });
 const hiddenSitePanels=new Set(settings.hiddenSitePanels||[]);
 sitePanelNodes().forEach(panel=>panel.classList.toggle('adv-site-panel-hidden',hiddenSitePanels.has(panel.dataset.pgmSitePanel)));
 reorderAdvancedPanels();
 applyMainNavigationCustomization();
}
function mainTabItems(){
 const nav=$('mainTabs');
 return nav?[...nav.querySelectorAll(':scope > .tab-item')]:[];
}
function mainTabViewName(tab){
 return tab?.dataset.view||tab?.closest('.tab-item')?.dataset.view||'';
}
function mainTabDefaultLabel(tab){
 return tab?.dataset.defaultLabel||[...tab.childNodes].filter(node=>node.nodeType===3).map(node=>node.nodeValue).join('').trim()||mainTabViewName(tab);
}
function orderedMainTabItems(){
 const items=mainTabItems(),map=new Map(items.map(item=>[item.dataset.view,item]));
 const order=Array.isArray(settings.mainTabOrder)?settings.mainTabOrder:[];
 const result=[];
 order.forEach(id=>{const item=map.get(id);if(item){result.push(item);map.delete(id)}});
 map.forEach(item=>result.push(item));
 return result;
}
function applyMainNavigationCustomization(){
 const nav=$('mainTabs');if(!nav)return;
 const items=mainTabItems(),map=new Map(items.map(item=>[item.dataset.view,item]));
 const saved=Array.isArray(settings.mainTabOrder)?settings.mainTabOrder:[];
 const order=saved.length?saved:(()=>{try{return JSON.parse(localStorage.getItem('pgm_tab_order_v1')||'[]')}catch(e){return []}})();
 order.forEach(id=>{const item=map.get(id);if(item){nav.appendChild(item);map.delete(id)}});
 map.forEach(item=>nav.appendChild(item));
 const hidden=new Set(settings.hiddenMainTabs||[]);
 items.forEach(item=>{
  const view=item.dataset.view,tab=item.querySelector('.tab'),required=view==='advanced-monitor';
  item.hidden=!required&&hidden.has(view);
  if(!tab)return;
  const label=(settings.mainTabLabels||{})[view]||mainTabDefaultLabel(tab);
  const textNode=[...tab.childNodes].find(node=>node.nodeType===3);
  if(textNode)textNode.nodeValue=' '+label;
  else tab.appendChild(document.createTextNode(' '+label));
  tab.setAttribute('aria-label',label);
 });
 const appliedOrder=mainTabItems().map(item=>item.dataset.view);
 settings.mainTabOrder=appliedOrder;
 try{localStorage.setItem('pgm_tab_order_v1',JSON.stringify(appliedOrder))}catch(e){}
 const active=nav.querySelector('.tab.active')?.closest('.tab-item');
 if(active?.hidden){
  const fallback=items.find(item=>!item.hidden)?.querySelector('.tab');
  if(fallback)fallback.click();
 }
}
const MAIN_TAB_DEFAULT_ORDER=['overview','wide-reserve','imbalance','area','renewable','solar-sources','alerts','weather','advanced-monitor'];
const MAIN_TAB_LABELS={
 overview:'全国概況','wide-reserve':'広域予備率',imbalance:'インバランス価格',area:'エリア需給',
 renewable:'再エネ・出力制御','solar-sources':'太陽光抑制',
 alerts:'アラート・データ',weather:'天気','advanced-monitor':'高度分析・監視'
};
function moveMainTabDraft(id,direction){
 const order=[...settings.mainTabOrder],from=order.indexOf(id),to=from+direction;
 if(from<0||to<0||to>=order.length)return;
 [order[from],order[to]]=[order[to],order[from]];
 settings.mainTabOrder=order;
 renderMainSiteCustomization();
}
function renderMainSiteCustomization(){
 const orderHost=$('advMainTabOrderEditor'),visibility=$('advMainTabVisibilityEditor');
 if(!orderHost||!visibility)return;
 const items=mainTabItems();
 if(!Array.isArray(settings.mainTabOrder)||!settings.mainTabOrder.length)settings.mainTabOrder=items.map(item=>item.dataset.view);
 const itemMap=new Map(items.map(item=>[item.dataset.view,item]));
 const ordered=settings.mainTabOrder.map(id=>itemMap.get(id)).filter(Boolean);
 orderHost.innerHTML=ordered.map((item,index)=>{
  const id=item.dataset.view,tab=item.querySelector('.tab');
  const label=(settings.mainTabLabels||{})[id]||MAIN_TAB_LABELS[id]||mainTabDefaultLabel(tab);
  return '<div class="adv-widget-row adv-main-tab-row"><label><span>'+esc(MAIN_TAB_LABELS[id]||id)+'</span><input type="text" maxlength="18" data-main-tab-label="'+esc(id)+'" value="'+esc(label)+'" aria-label="'+esc(MAIN_TAB_LABELS[id]||id)+'の表示名"></label><span><button type="button" data-main-tab-move="'+esc(id)+'" data-direction="-1" '+(index===0?'disabled':'')+'>前へ</button><button type="button" data-main-tab-move="'+esc(id)+'" data-direction="1" '+(index===ordered.length-1?'disabled':'')+'>後へ</button></span></div>';
 }).join('');
 const hidden=new Set(settings.hiddenMainTabs||[]);
 visibility.innerHTML=items.map(item=>{
  const id=item.dataset.view,required=id==='advanced-monitor';
  return '<label class="adv-check"><input type="checkbox" data-main-tab-visible="'+esc(id)+'" '+(!hidden.has(id)||required?'checked':'')+' '+(required?'disabled':'')+'><span>'+esc(MAIN_TAB_LABELS[id]||id)+(required?'（設定入口のため必須）':'')+'</span></label>';
 }).join('');
}
function renderOverviewVisibility(){
 const host=$('advOverviewVisibility');if(!host)return;
 const panels=overviewGroups().flatMap(group=>{
  const parent=document.querySelector(group.selector);
  return parent?[...parent.querySelectorAll(':scope>.panel')]:[];
 });
 const hidden=new Set(settings.hiddenWidgets||[]);
 host.innerHTML=panels.map(panel=>{
  const id=panel.dataset.advWidget,label=panel.querySelector('h2')?.textContent?.trim()||id;
  return '<label class="adv-check"><input type="checkbox" data-overview-visible="'+esc(id)+'" '+(!hidden.has(id)?'checked':'')+'><span>'+esc(label)+'</span></label>';
 }).join('');
}
function renderAdvancedSubtabCustomization(){
 const nav=$('advSubtabs'),orderHost=$('advSubtabOrderEditor'),groupHost=$('advPanelGroupEditor');
 if(!nav||!orderHost||!groupHost)return;
 const buttons=[...nav.querySelectorAll('[data-adv-tab]')];
 const ids=buttons.map(button=>button.dataset.advTab);
 const order=Array.isArray(settings.subtabOrder)?settings.subtabOrder.filter((id,i,arr)=>ids.includes(id)&&arr.indexOf(id)===i):[];
 ids.forEach(id=>{if(!order.includes(id))order.push(id)});
 settings.subtabOrder=order;
 const labels=Object.fromEntries(buttons.map(button=>[button.dataset.advTab,button.dataset.defaultLabel||button.querySelector('b')?.textContent||button.dataset.advTab]));
 const orderedButtons=order.map(id=>buttons.find(button=>button.dataset.advTab===id)).filter(Boolean);
 orderHost.innerHTML=orderedButtons.map((button,index)=>{
  const id=button.dataset.advTab,label=esc(settings.subtabLabels?.[id]||labels[id]);
  return '<div class="adv-widget-row adv-subtab-editor-row"><label><span>'+esc(labels[id])+'</span><input type="text" maxlength="16" data-subtab-label="'+id+'" value="'+label+'" aria-label="'+esc(labels[id])+'の表示名"></label><span><button type="button" data-subtab-move="'+id+'" data-direction="-1" '+(index===0?'disabled':'')+'>前へ</button><button type="button" data-subtab-move="'+id+'" data-direction="1" '+(index===orderedButtons.length-1?'disabled':'')+'>後へ</button></span></div>';
 }).join('');
 const groups=['overview','alerts','analytics','lab','settings'];
 const groupLabels={overview:'運用概要',alerts:'アラート・異常',analytics:'比較・予測',lab:'AI・検証',settings:'データ・設定'};
 groupHost.innerHTML=allAdvancedPanelNodes().map(panel=>{
  const id=panel.dataset.advPanel,group=settings.panelGroups?.[id]||panel.dataset.advDefaultGroup||panel.dataset.advGroup||'overview';
  return '<label class="adv-panel-group-row"><span>'+esc(advancedPanelLabel(panel))+'</span><select data-panel-group="'+esc(id)+'" aria-label="'+esc(advancedPanelLabel(panel))+'の表示先">'+groups.map(value=>'<option value="'+value+'" '+(group===value?'selected':'')+'>'+groupLabels[value]+'</option>').join('')+'</select></label>';
 }).join('');
}
function moveSubtabDraft(id,direction){
 const ids=[...settings.subtabOrder],from=ids.indexOf(id),to=from+direction;
 if(from<0||to<0||to>=ids.length)return;
 [ids[from],ids[to]]=[ids[to],ids[from]];
 settings.subtabOrder=ids;
 renderAdvancedSubtabCustomization();
}
function resetWholeSiteLayout(){
 settings.mainTabOrder=[...MAIN_TAB_DEFAULT_ORDER];settings.mainTabLabels={};settings.hiddenMainTabs=[];
 settings.hiddenWidgets=[];settings.hiddenSitePanels=[];settings.hiddenKpis=[];
 settings.widgetOrder={
  'overview-two':['overview-two-0','overview-two-1'],
  'overview-three':['overview-three-0','overview-three-1','overview-three-2']
 };
 settings.subtabOrder=['overview','alerts','analytics','lab','settings'];settings.subtabLabels={};settings.panelGroups={};
 settings.hiddenPanels=[];
 settings.panelOrder=['operations','area-balance','alerts-settings','alerts-live','comparison','forecast','precision-anomaly','precision-simulator','precision-replay','sources','rankings','reports'];
 settings.density='compact';settings.theme='forest';settings.fontScale='standard';settings.reducedMotion=false;settings.defaultView='overview';settings.layoutVersion=2;
 try{localStorage.setItem('pgm_tab_order_v1',JSON.stringify(MAIN_TAB_DEFAULT_ORDER))}catch(e){}
 saveStored(STATE_KEY,settings);
 applySettings();renderMainSiteCustomization();renderOverviewVisibility();renderSitePanelVisibility();
 $('advDensity').value=settings.density;$('advTheme').value=settings.theme;$('advFontScale').value=settings.fontScale;$('advReduceMotion').checked=!!settings.reducedMotion;
 renderDefaultViewOptions();$('advDefaultView').value=settings.defaultView;
 renderAdvancedSubtabCustomization();renderAdvancedPanelControls();
 advancedSubtabController?.apply();
 const status=$('advCustomizeStatus');
 if(status)status.textContent='サイト全体の表示設定を初期状態に戻しました。アラートしきい値・履歴データは保持しています。';
}
function resetAdvancedSubtabs(){
 settings.subtabOrder=['overview','alerts','analytics','lab','settings'];
 settings.subtabLabels={};
 settings.panelGroups={};
 saveStored(STATE_KEY,settings);
 renderAdvancedSubtabCustomization();
 advancedSubtabController?.apply();
 const status=$('advCustomizeStatus');
 if(status)status.textContent='サブタブの名前・順番・パネルの所属先を初期状態に戻しました。';
}
function renderCustomization(){
 const names=['全国予備率','全国エリア需要','再エネ出力制御量','データ最終更新'];
 if(!['normal','compact','comfortable'].includes(settings.density))settings.density='compact';
 if(settings.theme==='ocean')settings.theme='sapphire';
 if(settings.theme==='graphite')settings.theme='gunmetal';
 if(!Object.prototype.hasOwnProperty.call(THEME_PRESETS,settings.theme))settings.theme='forest';
 if(!['standard','large'].includes(settings.fontScale))settings.fontScale='standard';
 $('advTheme').value=settings.theme;$('advFontScale').value=settings.fontScale;$('advReduceMotion').checked=!!settings.reducedMotion;
 renderDefaultViewOptions();$('advDefaultView').value=settings.defaultView;
 $('advKpiOptions').innerHTML=names.map((name,i)=>'<label class="adv-check"><input type="checkbox" data-adv-kpi="'+i+'" '+(!(settings.hiddenKpis||[]).includes(i)?'checked':'')+'><span>'+name+'</span></label>').join('');
 $('advFavoriteAreas').innerHTML=AREAS.map(area=>'<label class="adv-check"><input type="checkbox" data-adv-favorite="'+area+'" '+(settings.favorites.includes(area)?'checked':'')+'><span>'+area+'</span></label>').join('');
 if(!['normal','compact','comfortable'].includes(settings.density))settings.density='compact';
 $('advDensity').value=settings.density;
 applySettings();
 renderOverviewOrder();
 renderAdvancedPanelControls();
 renderAdvancedSubtabCustomization();
 renderMainSiteCustomization();
 renderOverviewVisibility();
 renderSitePanelVisibility();
}
function saveCustomization(){
 settings.hiddenKpis=[...document.querySelectorAll('[data-adv-kpi]:not(:checked)')].map(x=>Number(x.dataset.advKpi));
 settings.hiddenPanels=[...document.querySelectorAll('[data-adv-panel-visible]:not(:checked)')].map(x=>x.dataset.advPanelVisible);
 settings.favorites=[...document.querySelectorAll('[data-adv-favorite]:checked')].map(x=>x.dataset.advFavorite);
 settings.density=$('advDensity').value;
 settings.theme=$('advTheme').value;settings.fontScale=$('advFontScale').value;settings.defaultView=$('advDefaultView').value;settings.reducedMotion=$('advReduceMotion').checked;
 settings.panelOrder=advancedPanelNodes().map(panel=>panel.dataset.advPanel);
 settings.subtabLabels=Object.fromEntries([...document.querySelectorAll('[data-subtab-label]')].map(input=>[input.dataset.subtabLabel,(input.value.trim()||input.dataset.subtabLabel).slice(0,16)]));
 settings.subtabOrder=[...document.querySelectorAll('#advSubtabOrderEditor [data-subtab-move]')].filter((button,index,all)=>all.findIndex(x=>x.dataset.subtabMove===button.dataset.subtabMove)===index).map(button=>button.dataset.subtabMove);
 settings.panelGroups=Object.fromEntries([...document.querySelectorAll('[data-panel-group]')].map(select=>[select.dataset.panelGroup,select.value]));
 settings.mainTabLabels=Object.fromEntries([...document.querySelectorAll('[data-main-tab-label]')].map(input=>[input.dataset.mainTabLabel,(input.value.trim()||MAIN_TAB_LABELS[input.dataset.mainTabLabel]||input.dataset.mainTabLabel).slice(0,18)]));
 settings.mainTabOrder=[...document.querySelectorAll('#advMainTabOrderEditor [data-main-tab-move]')].filter((button,index,all)=>all.findIndex(x=>x.dataset.mainTabMove===button.dataset.mainTabMove)===index).map(button=>button.dataset.mainTabMove);
 settings.hiddenMainTabs=[...document.querySelectorAll('[data-main-tab-visible]:not(:checked)')].map(input=>input.dataset.mainTabVisible);
 settings.hiddenWidgets=[...document.querySelectorAll('[data-overview-visible]:not(:checked)')].map(input=>input.dataset.overviewVisible);
 settings.hiddenSitePanels=[...document.querySelectorAll('[data-site-panel-visible]:not(:checked)')].map(input=>input.dataset.sitePanelVisible);
 saveStored(STATE_KEY,settings);
 applySettings();
 renderAdvancedPanelControls();
 renderAdvancedSubtabCustomization();
 renderMainSiteCustomization();
 renderOverviewVisibility();
 renderSitePanelVisibility();
 renderDefaultViewOptions();$('advDefaultView').value=settings.defaultView;
 advancedSubtabController?.apply();
 $('advCustomizeStatus').textContent='サイト全体のタブ名・順番・表示、全国概況カード、サブタブ設定を保存しました（このブラウザー内）。';
 renderRankings();
}
function setAdvancedPanelPreset(mode){
 const panels=allAdvancedPanelNodes();
 const basic=['data-health','recovery','operations','area-balance','alerts-live','forecast','sources','rankings'];
 if(mode==='all')settings.hiddenPanels=[];
 else settings.hiddenPanels=panels.map(panel=>panel.dataset.advPanel).filter(id=>!basic.includes(id));
 saveStored(STATE_KEY,settings);
 applySettings();
 renderAdvancedPanelControls();
 document.querySelectorAll('[data-adv-panel-visible]').forEach(input=>input.checked=!settings.hiddenPanels.includes(input.dataset.advPanelVisible));
 const status=$('advCustomizeStatus');
 if(status)status.textContent=mode==='all'?'すべての高度分析パネルを表示しました。':'基本セットを適用しました。必要なパネルは個別に再表示できます。';
}
function moveAdvancedPanel(id,direction){
 const order=advancedPanelNodes().map(panel=>panel.dataset.advPanel);
 const from=order.indexOf(id),to=from+direction;
 if(from<0||to<0||to>=order.length)return;
 [order[from],order[to]]=[order[to],order[from]];
 settings.panelOrder=order;
 saveStored(STATE_KEY,settings);
 reorderAdvancedPanels();
 renderAdvancedPanelControls();
}
function renderThresholdInputs(){
 $('advReserveCritical').value=settings.reserveCritical;
 $('advReserveWarning').value=settings.reserveWarning;
 $('advPriceWarning').value=settings.priceWarning;
 $('advPriceCritical').value=settings.priceCritical;
 $('advDemandSpike').value=settings.demandSpike;
 $('advNotifyState').textContent=settings.notify?'通知ON':'通知OFF';
}
function saveThresholds(){
 settings.reserveCritical=Number($('advReserveCritical').value)||3;
 settings.reserveWarning=Number($('advReserveWarning').value)||5;
 settings.priceWarning=Number($('advPriceWarning').value)||50;
 settings.priceCritical=Number($('advPriceCritical').value)||100;
 settings.demandSpike=Number($('advDemandSpike').value)||15;
 if(settings.reserveWarning<settings.reserveCritical)settings.reserveWarning=settings.reserveCritical;
 if(settings.priceCritical<settings.priceWarning)settings.priceCritical=settings.priceWarning;
 saveStored(STATE_KEY,settings);
 computeAndRenderAlerts();
}
async function requestNotifications(){
 if(!('Notification'in window)){
  $('advNotifyState').textContent='このブラウザは通知非対応';
  return;
 }
 const permission=await Notification.requestPermission();
 settings.notify=permission==='granted';
 saveStored(STATE_KEY,settings);
 $('advNotifyState').textContent=settings.notify?'通知ON':'通知OFF';
}
const recoveryTargets=[
 {id:'power',name:'需給実績',path:'data.json',cached:()=>powerPayload},
 {id:'occto02',name:'広域予備率・当日翌日（02）',path:'occto_reserve.json',cached:()=>reservePayload},
 {id:'occto05',name:'広域予備率・翌々日（05）',path:'occto_reserve_dayafter.json',cached:()=>null},
 {id:'imbalance',name:'インバランス価格',path:'imbalance_index.json',cached:()=>imbalanceIndex},
 {id:'solar',name:'太陽光・出力制御見通し',path:'solar_outlook.json',cached:()=>solarPayload},
 {id:'snapshot',name:'テプコン軽量データ',path:'tepcon_snapshot.json',cached:()=>null}
];
function recoveryAgeMinutes(stamp){
 if(!stamp)return null;
 const date=parseDateTime(stamp);
 return date?Math.max(0,(Date.now()-date.getTime())/60000):null;
}
function recoveryAgeText(minutes){
 if(minutes==null)return '時刻不明';
 if(minutes<60)return Math.round(minutes)+'分前';
 if(minutes<1440)return (minutes/60).toFixed(1)+'時間前';
 return (minutes/1440).toFixed(1)+'日前';
}
function inspectRecoveryTarget(target,data){
 const row={id:target.id,name:target.name,state:'ok',label:'正常',detail:'JSON形式・必須項目を確認しました。',retryable:false};
 const warn=(detail,retryable=false)=>{row.state='warning';row.label='注意';row.detail=detail;row.retryable=retryable};
 const bad=(detail)=>{row.state='bad';row.label='エラー';row.detail=detail;row.retryable=true};
 if(!data||typeof data!=='object'){bad('JSONデータが空、またはオブジェクト形式ではありません。');return row;}
 if(target.id==='power'){
  const records=Array.isArray(data.records)?data.records:[];
  const statuses=Array.isArray(data.areaStatus)?data.areaStatus:[];
  if(!records.length||statuses.length!==AREAS.length){bad('需給実績または9エリア分の取得状態が不足しています。');return row;}
  const stale=statuses.filter(item=>['stale','fallback'].includes(item.status));
  const failed=statuses.filter(item=>item.status==='error'||item.fetchState==='error');
  const areas=new Set(records.map(item=>item.area));
  if(failed.length||stale.length){
   warn('実績 '+areas.size+'/9エリア / 公表更新遅延 '+stale.length+' / 取得失敗・前回補完 '+failed.length+'。'+(failed[0]?.warning||stale[0]?.warning||''),true);
  }else{
   row.detail='9エリアの実績 '+records.length.toLocaleString('ja-JP')+'件 / 取得時刻 '+(data.updated||'不明');
  }
 }else if(target.id==='occto02'||target.id==='occto05'){
  const expected=target.id==='occto02'?'02':'05';
  if(String(data.dataType)!==expected){
   bad('情報種別が一致しません（期待 jhSybt='+expected+'）。');return row;
  }
  if(!Array.isArray(data.records)||!data.records.length){
   if(target.id==='occto05')warn('翌々日用（05）の対象データが未公表、または未取得です。02データで代替しません。',false);
   else bad('当日・翌日用（02）のレコードがありません。');
   return row;
  }
  const sourceAge=recoveryAgeMinutes(data.sourceDataUpdated);
  if(sourceAge!=null&&sourceAge>24*60)warn('CSVの元データが'+recoveryAgeText(sourceAge)+'です。公開元の更新を確認してください。',true);
  else row.detail='jhSybt='+expected+' / '+data.records.length.toLocaleString('ja-JP')+'件 / 取得 '+(data.updated||'時刻不明');
 }else if(target.id==='imbalance'){
  const months=data.months&&typeof data.months==='object'?data.months:{};
  const keys=Object.keys(months).sort();
  if(!Array.isArray(data.areas)||!keys.length){bad('月別索引またはエリア一覧がありません。');return row;}
  const latest=months[keys[keys.length-1]]||{};
  const stamp=latest.fetchedAt||latest.updated||data.updated;
  const age=recoveryAgeMinutes(stamp);
  if(age!=null&&age>180)warn('最新月 '+keys[keys.length-1]+' の取得が'+recoveryAgeText(age)+'です。',true);
  else row.detail='全'+keys.length+'か月 / '+(Array.isArray(data.availableDates)?data.availableDates.length:'—')+'日分の日付索引 / 最新月 '+keys[keys.length-1];
 }else if(target.id==='solar'){
  const areas=Array.isArray(data.areas)?data.areas:[];
  if(!areas.length){bad('エリア別見通しがありません。');return row;}
  const success=areas.filter(item=>item.available&&item.fetchState!=='error'&&item.fetchStatus!=='stale').length;
  const problems=areas.filter(item=>!item.available||item.fetchState==='error'||['error','unparsed','stale'].includes(item.fetchStatus));
  if(!success)bad('公式データの取得成功エリアがありません。');
  else if(problems.length)warn('公式取得 '+success+'/'+areas.length+'エリア。未取得・前回値・公表遅延：'+problems.map(item=>item.area).join('・'),true);
  else row.detail='公式データ '+success+'/'+areas.length+'エリア / ファイル更新 '+(data.updated||'時刻不明');
 }else if(target.id==='snapshot'){
  if(data.schemaVersion!==1||!data.sourceStamp||!data.power||!data.occto||!data.solar){bad('スナップショットの必須項目またはschemaVersionが不正です。');return row;}
  row.detail='schemaVersion '+data.schemaVersion+' / sourceStamp '+String(data.sourceStamp).slice(0,12);
 }
 return row;
}
async function diagnoseRecovery({force=false,record=false}={}){
 const results=await Promise.all(recoveryTargets.map(async target=>{
  try{
   let data=!force?target.cached?.():null;
   if(!data)data=await fetchJson(target.path);
   return inspectRecoveryTarget(target,data);
  }catch(error){
   return {id:target.id,name:target.name,state:'bad',label:'取得失敗',detail:String(error?.message||error).slice(0,240),retryable:true};
  }
 }));
 renderRecoveryStatus(results);
 if(record){
  const bad=results.filter(item=>item.state==='bad').length;
  const warn=results.filter(item=>item.state==='warning').length;
  const status=bad?'bad':warn?'warning':'ok';
  const entry={
   at:new Date().toISOString(),status,
   summary:bad?'取得エラー '+bad+'件':warn?'注意 '+warn+'件':'全項目正常',
   detail:results.filter(item=>item.state!=='ok').map(item=>item.name+'：'+item.detail).join(' / ')||'取得元6系統の確認に成功'
  };
  recoveryHistory.unshift(entry);recoveryHistory=recoveryHistory.slice(0,20);
  saveStored('pgm_recovery_history_v2',recoveryHistory);
  renderRecoveryHistory();
 }
 return results;
}
function renderRecoveryStatus(results=[]){
 const el=$('recoverySummary'),badge=$('recoveryOverall'),stamp=$('recoveryUpdated'),checks=$('recoveryChecks');
 if(!el||!badge||!stamp||!checks)return;
 if(!results.length){el.textContent='初回データ確認後に診断結果を表示します。';return;}
 const bad=results.filter(item=>item.state==='bad'),warn=results.filter(item=>item.state==='warning');
 badge.textContent=bad.length?'要復旧 '+bad.length+'件':warn.length?'注意 '+warn.length+'件':'全系統正常';
 badge.className='status '+(bad.length?'bad':warn.length?'warn':'good');
 el.innerHTML='<b>'+results.length+'系統を診断：正常 '+(results.length-bad.length-warn.length)+' / 注意 '+warn.length+' / エラー '+bad.length+'</b><p>'+(bad.length?'取得失敗・形式異常を検知しました。問題のある取得元だけ再試行します。':warn.length?'通信は可能ですが、公表データの遅延や一部エリアの未取得があります。':'主要データの必須項目と配信状態に異常はありません。')+'</p>';
 checks.innerHTML=results.map(item=>'<div class="recovery-check-row '+item.state+'"><i class="recovery-check-dot"></i><b>'+esc(item.name)+'</b><span>'+esc(item.detail)+'</span><em>'+esc(item.label)+'</em></div>').join('');
 stamp.textContent='最終診断：'+new Date().toLocaleString('ja-JP',{hour12:false});
}
function renderRecoveryHistory(){
 const el=$('recoveryHistory');if(!el)return;
 el.innerHTML=recoveryHistory.length?recoveryHistory.slice(0,5).map(item=>{
  const level=item.status==='bad'?'bad':item.status==='warning'?'warning':'ok';
  const label=level==='bad'?'エラー':level==='warning'?'注意':'正常';
  return '<div class="recovery-history-row"><span><b>'+label+' / '+esc(item.summary)+'</b><br>'+esc(item.detail)+'</span><time>'+new Date(item.at).toLocaleString('ja-JP',{hour12:false})+'</time></div>';
 }).join(''):'<span class="small">復旧履歴はまだありません。</span>';
}
async function runRecovery(){
 if(recoveryRunning)return;
 recoveryRunning=true;
 const button=$('recoveryRun');
 if(button){button.disabled=true;button.textContent='診断・復旧中…'}
 const el=$('recoverySummary');if(el)el.textContent='6系統の公開状態・データ形式・更新鮮度を再確認しています…';
 try{
  const before=await diagnoseRecovery({force:true});
  const retryTargets=before.filter(item=>item.state!=='ok'&&item.retryable);
  const actions=[];
  const hooks=window.PGM_RECOVERY_HOOKS||{};
  for(const item of retryTargets){
   try{
    const hook=hooks[item.id];
    if(typeof hook==='function')await hook();
    else await fetchJson(recoveryTargets.find(target=>target.id===item.id).path);
    actions.push(item.name+'：再取得を実行');
   }catch(error){
    actions.push(item.name+'：再取得失敗（'+String(error?.message||error).slice(0,100)+'）');
   }
  }
  if(hooks.refreshAdvanced)await hooks.refreshAdvanced();
  const after=await diagnoseRecovery({force:true});
  const resolved=before.filter(item=>item.state!=='ok').filter(old=>after.find(item=>item.id===old.id)?.state==='ok').length;
  const remained=after.filter(item=>item.state!=='ok').length;
  if(el){
   el.innerHTML='<b>復旧処理完了：改善 '+resolved+'件 / 残存 '+remained+'件</b><p>'+esc(actions.length?actions.join(' / '):'再取得が必要なエラーはありませんでした。')+'</p><p>'+(remained?'残った注意・エラーは公表元の未更新、取得制限、またはデータ欠損の可能性があります。':'全6系統の再診断が正常です。')+'</p>';
  }
  const bad=after.filter(item=>item.state==='bad').length,warn=after.filter(item=>item.state==='warning').length;
  const status=bad?'bad':warn?'warning':'ok';
  recoveryHistory.unshift({
   at:new Date().toISOString(),status,
   summary:'改善 '+resolved+'件 / 残存 '+remained+'件',
   detail:actions.join(' / ')||'再取得対象なし'
  });
  recoveryHistory=recoveryHistory.slice(0,20);saveStored('pgm_recovery_history_v2',recoveryHistory);
  renderRecoveryStatus(after);renderRecoveryHistory();
 }catch(error){
  if(el)el.textContent='診断・復旧処理でエラーが発生しました：'+String(error?.message||error);
 }finally{
  recoveryRunning=false;
  if(button){button.disabled=false;button.textContent='問題箇所を診断・復旧'}
 }
}

async function refreshAll(showMessage=true){
 if(refreshing)return;
 refreshing=true;
 const status=$('advLastRefresh');
 if(status)status.textContent='データ確認中…';
 try{
  // メイン画面が取得済みのデータを共有し、大型JSONの二重ダウンロードを防ぐ。
  const shared=window.PGM_DATA||{};
  const fromDashboard=(value,path)=>value&&typeof value==='object'?Promise.resolve(value):fetchJson(path);
  const results=await Promise.allSettled([
   fromDashboard(shared.power,'data.json'),
   fromDashboard(shared.occto,'occto_reserve.json'),
   fromDashboard(shared.solar,'solar_outlook.json'),
   fromDashboard(shared.imbalanceIndex,'imbalance_index.json')
  ]);
  lastFetchResults=results;
  if(results[0].status==='fulfilled')powerPayload=results[0].value;
  if(results[1].status==='fulfilled')reservePayload=results[1].value;
  if(results[2].status==='fulfilled')solarPayload=results[2].value;
  if(results[3].status==='fulfilled')imbalanceIndex=results[3].value;
  const ym=Object.keys(imbalanceIndex?.months||{}).sort().pop();
  const sharedMonth=window.PGM_DATA?.imbalanceMonth;
  if(ym&&sharedMonth?.month===ym&&Array.isArray(sharedMonth.records))monthCache.set(ym,sharedMonth);
  if(ym)await loadImbalanceMonth(ym);
  await diagnoseRecovery({force:false});
  computeAndRenderAlerts();
  renderSourceHealth();renderRankings();renderForecast();renderOperationalPanels();renderCustomization();
  updateComparisonDefaults();
  await renderComparison();
  const failed=results.filter(result=>result.status==='rejected').length;
  if(status)status.textContent='画面取得 '+new Date().toLocaleString('ja-JP',{hour12:false})+
   ' / データ更新時刻は各公表元に準拠'+(failed?' / '+failed+'系統の取得失敗':'');
  lastRefresh=Date.now();
 }catch(error){
  console.error('[PGM] advanced monitor render failed',error);
  if(status)status.textContent='分析画面の更新に失敗：'+String(error?.message||error)+'（「分析データ更新」から再試行できます）';
 }finally{
  // 途中の描画処理で例外が出ても、次回の更新操作をロックしない。
  refreshing=false;
 }
}
window.PGM_RECOVERY_HOOKS=window.PGM_RECOVERY_HOOKS||{};
window.PGM_RECOVERY_HOOKS.refreshAdvanced=()=>refreshAll(false);
function computeAndRenderAlerts(){
 detectAlerts();
 renderAlerts();
}
function csvCell(value){
 const s=String(value==null?'':value);
 return '"'+s.replace(/"/g,'""')+'"';
}
function downloadCsv(filename,rows,columns){
 const header=columns.map(c=>csvCell(c.label)).join(',');
 const lines=(rows||[]).map(row=>columns.map(c=>csvCell(row[c.key])).join(','));
 const blob=new Blob(['\ufeff'+[header].concat(lines).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=filename;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function exportPowerMonth(){
 const month=$('advPowerExportMonth').value||monthKey(latestPowerDate(''));
 const records=(await loadPowerMonth(month))||[];
 const fallback=(powerPayload?.records||[]).filter(r=>monthKey(String(r.ts).slice(0,10))===month);
 const map=new Map();
 [...records,...fallback].forEach(r=>map.set(String(r.ts)+'|'+String(r.area),r));
 const merged=[...map.values()].sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
 if(!merged.length){$('advReportStatus').textContent='需給アーカイブがまだありません。定期取得後に再試行してください。';return}
 const cols=['ts','area','demand','generation','solar','wind','hydro','thermal','nuclear','geothermal','biomass','other','tie','solarCut','windCut'];
 const labels=['日時','エリア','需要（万kW）','発電実績（万kW）','太陽光','風力','水力','火力','原子力','地熱','バイオマス','その他','連系線','太陽光制御','風力制御'];
 downloadCsv('power_history_'+month+'.csv',merged,cols.map((key,i)=>({key,label:labels[i]})));
 $('advReportStatus').textContent=month+' の需給データ '+merged.length+' 件を書き出しました。';
}
async function exportImbalanceMonth(){
 const month=$('advImbalanceExportMonth').value||Object.keys(imbalanceIndex?.months||{}).sort().pop();
 const payload=await loadImbalanceMonth(month);
 if(!payload?.records?.length){$('advReportStatus').textContent='指定した月のインバランスデータがありません。';return}
 downloadCsv('imbalance_'+month+'.csv',payload.records,[
  {key:'date',label:'日付'},{key:'period',label:'コマ'},{key:'area',label:'エリア'},
  {key:'surplus',label:'余剰単価（円/kWh）'},{key:'shortage',label:'不足単価（円/kWh）'},{key:'volume',label:'インバランス量（kWh）'}
 ]);
 $('advReportStatus').textContent=month+' のインバランスデータ '+payload.records.length+' 件を書き出しました。';
}
async function dailyReport(){
 const range=$('advReportRange')?.value||'day';
 const rangeEnd=latestPowerDate('')||jstDate();
 let start=rangeEnd,month='';
 if(range==='week')start=shiftDate(rangeEnd,-6);
 if(range==='month'){
  month=$('advPowerExportMonth').value||rangeEnd.slice(0,7);
  start=month+'-01';
 }
 const end=range==='month'?shiftDate(new Date(Number(month.slice(0,4)),Number(month.slice(4,6)),0).getFullYear()+'-'+String(new Date(Number(month.slice(0,4)),Number(month.slice(4,6)),0).getMonth()+1).padStart(2,'0')+'-'+String(new Date(Number(month.slice(0,4)),Number(month.slice(4,6)),0).getDate()).padStart(2,'0'),0):rangeEnd;
 const powerMonths=new Set([monthKey(start),monthKey(end)]);
 const archiveLists=await Promise.all([...powerMonths].map(ym=>loadPowerMonth(ym)));
 const allPower=[...(powerPayload?.records||[]),...archiveLists.flatMap(x=>x||[])];
 const map=new Map();
 allPower.forEach(r=>{if(String(r.ts||'').slice(0,10)>=start&&String(r.ts||'').slice(0,10)<=end)map.set(String(r.ts)+'|'+String(r.area),r)});
 const powerRows=[...map.values()];
 const rows=[];
 AREAS.forEach(area=>{
  const data=powerRows.filter(r=>r.area===area);
  if(!data.length)return;
  const demands=data.map(r=>Number(r.demand)).filter(Number.isFinite);
  const generations=data.map(r=>Number(r.generation)).filter(Number.isFinite);
  const renewable=data.map(r=>(Number(r.solar)||0)+(Number(r.wind)||0)).filter(Number.isFinite);
  rows.push({category:'需給集計',name:area,value:'平均需要 '+fmt(demands.reduce((a,b)=>a+b,0)/demands.length,1)+' / 最大 '+fmt(Math.max(...demands),1)+' 万kW',status:'発電実績平均 '+fmt(generations.reduce((a,b)=>a+b,0)/Math.max(1,generations.length),1)+' / 太陽光・風力平均 '+fmt(renewable.reduce((a,b)=>a+b,0)/Math.max(1,renewable.length),1)+' 万kW / '+data.length+'件'});
 });
 currentAlerts.forEach(a=>rows.push({category:'現在のアラート',name:a.title,value:a.detail,status:a.level}));
 reserveByArea().forEach(r=>rows.push({category:'最新予備率',name:r.area,value:fmt(r.rate,2)+'%',status:r.time}));
 const imbalanceMonths=new Set([monthKey(start),monthKey(end)]);
 const imbPayloads=await Promise.all([...imbalanceMonths].map(ym=>loadImbalanceMonth(ym)));
 imbPayloads.filter(Boolean).flatMap(p=>p.records||[]).filter(r=>r.date>=start&&r.date<=end).forEach(r=>{
  if(!r.surplus&&!r.shortage)return;
  rows.push({category:'インバランス',name:r.area,value:'余剰 '+fmt(r.surplus,2)+' / 不足 '+fmt(r.shortage,2)+' 円/kWh',status:r.date+' 第'+r.period+'コマ'});
 });
 const label=range==='day'?'日次':range==='week'?'週次':'月次';
 if(!rows.length)rows.push({category:'状態',name:'未取得',value:'—',status:'指定期間のデータを取得できません'});
 downloadCsv('power_grid_'+label+'_report_'+start+'_to_'+end+'.csv',rows,[
  {key:'category',label:'区分'},{key:'name',label:'項目'},{key:'value',label:'値'},{key:'status',label:'補足'}
 ]);
 $('advReportStatus').textContent=label+'レポートを出力しました（'+start+'〜'+end+' / '+rows.length+'行）。';
}
function exportCharts(){
 const ids=['balanceChart','mixChart','imbChart','advForecastChart'];
 let count=0;
 ids.forEach(id=>{
  const canvas=$(id);
  if(!canvas||!canvas.width||!canvas.height)return;
  try{
   const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=id+'.png';a.click();count++;
  }catch(e){}
 });
 $('advReportStatus').textContent=count+' 枚のグラフ画像を保存しました。';
}
function initControls(){
 $('advRefresh').addEventListener('click',()=>refreshAll(true));
 $('recoveryRun')?.addEventListener('click',runRecovery);
 $('recoveryCheck')?.addEventListener('click',async()=>{
  const button=$('recoveryCheck');if(button.disabled)return;
  button.disabled=true;button.textContent='診断中…';
  try{await diagnoseRecovery({force:true,record:true})}
  finally{button.disabled=false;button.textContent='状態を再診断'}
 });
 $('advSaveThresholds').addEventListener('click',saveThresholds);
 $('advNotify').addEventListener('click',requestNotifications);
 $('advSaveCustomization').addEventListener('click',saveCustomization);
 $('advPanelOrder').addEventListener('click',event=>{
  const button=event.target.closest('[data-adv-panel-move]');
  if(button&&!button.disabled)moveAdvancedPanel(button.dataset.advPanelMove,Number(button.dataset.direction));
 });
 window.addEventListener('pgm:main-tab-order-changed',event=>{
  if(!Array.isArray(event.detail?.order))return;
  settings.mainTabOrder=event.detail.order.slice();
  renderMainSiteCustomization();
 });
 $('advMainTabOrderEditor')?.addEventListener('click',event=>{
  const button=event.target.closest('[data-main-tab-move]');
  if(button&&!button.disabled)moveMainTabDraft(button.dataset.mainTabMove,Number(button.dataset.direction));
 });
 $('advMainTabOrderEditor')?.addEventListener('input',event=>{
  const input=event.target.closest('[data-main-tab-label]');
  if(input)settings.mainTabLabels=Object.assign({},settings.mainTabLabels,{[input.dataset.mainTabLabel]:input.value.slice(0,18)});
 });
 $('advSubtabOrderEditor')?.addEventListener('click',event=>{
  const button=event.target.closest('[data-subtab-move]');
  if(button&&!button.disabled)moveSubtabDraft(button.dataset.subtabMove,Number(button.dataset.direction));
 });
 $('advSubtabOrderEditor')?.addEventListener('input',event=>{
  const input=event.target.closest('[data-subtab-label]');
  if(input){settings.subtabLabels=Object.assign({},settings.subtabLabels,{[input.dataset.subtabLabel]:input.value.slice(0,16)});}
 });
 $('advResetSubtabs')?.addEventListener('click',resetAdvancedSubtabs);
 $('advResetSiteLayout')?.addEventListener('click',resetWholeSiteLayout);
 $('advShowAllPanels').addEventListener('click',()=>setAdvancedPanelPreset('all'));
 $('advBasicPanels').addEventListener('click',()=>setAdvancedPanelPreset('basic'));
 $('advOverviewOrder').addEventListener('click',event=>{
  const button=event.target.closest('[data-widget-move]');
  if(button&&!button.disabled)moveOverviewWidget(button.dataset.widgetGroup,button.dataset.widgetMove,Number(button.dataset.direction));
 });
 $('advDensity').addEventListener('change',saveGlobalPreferences);
 $('advTheme')?.addEventListener('change',()=>{settings.theme=$('advTheme').value;saveGlobalPreferences()});
 $('advThemePalette')?.addEventListener('click',event=>{const choice=event.target.closest('[data-theme-pick]');if(!choice)return;settings.theme=choice.dataset.themePick;$('advTheme').value=settings.theme;saveGlobalPreferences()});
 ['advFontScale','advDefaultView','advReduceMotion'].forEach(id=>$(id)?.addEventListener('change',saveGlobalPreferences));
 $('advExportSettings')?.addEventListener('click',exportSettingsBackup);
 $('advAdminVerify')?.addEventListener('click',verifyAdminCenter);
 $('advAdminPassword')?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();verifyAdminCenter()}});
 $('advImportSettings')?.addEventListener('click',()=>$('advSettingsFile')?.click());
 $('advSettingsFile')?.addEventListener('change',async event=>{const file=event.target.files?.[0];if(file)await importSettingsBackup(file);event.target.value=''});
 $('advGlobalPresets')?.addEventListener('click',event=>{const button=event.target.closest('[data-global-preset]');if(button)applyGlobalPreferencePreset(button.dataset.globalPreset)});
 $('advCompare').addEventListener('click',renderComparison);
 $('advCompareDate').addEventListener('change',()=>{$('advCompareDate').dataset.userChanged='1';renderComparison()});
 ['advCompareArea','advCompareMetric'].forEach(id=>$(id).addEventListener('change',()=>{if(id==='advCompareMetric')delete $('advCompareDate').dataset.userChanged;updateComparisonDefaults();renderComparison()}));
 $('advForecastArea').addEventListener('change',renderForecast);
 if(settings.layoutVersion!==2){if(!['compact','normal','comfortable'].includes(settings.density))settings.density='compact';settings.layoutVersion=2;saveStored(STATE_KEY,settings)}
 $('advPowerExport').addEventListener('click',exportPowerMonth);
 $('advImbalanceExport').addEventListener('click',exportImbalanceMonth);
 $('advDailyReport').addEventListener('click',dailyReport);
 $('advChartExport').addEventListener('click',exportCharts);
 $('advPrint').addEventListener('click',()=>window.print());
 window.addEventListener('beforeprint',()=>document.body.classList.add('adv-printing'));
 window.addEventListener('afterprint',()=>document.body.classList.remove('adv-printing'));
 const todayMonth=jstDate().slice(0,7);
 $('advPowerExportMonth').value=todayMonth;
 $('advImbalanceExportMonth').value=todayMonth;
}
function init(){
 if(!$('advanced-monitor'))return;
 settings=normalizeSettings(settings);
 initControls();
 renderThresholdInputs();
 renderCustomization();
 renderRecoveryHistory();
 initAdvancedSubtabs();
 requestAnimationFrame(applyStartupView);
 const options=['全国計'].concat(AREAS).map(area=>'<option value="'+area+'">'+area+'</option>').join('');
 $('advCompareArea').innerHTML=options;
 $('advForecastArea').innerHTML=AREAS.map(area=>'<option value="'+area+'">'+area+'</option>').join('');
 $('advCompareArea').value='東京';
 $('advForecastArea').value='東京';
 // 高度分析は初回表示では取得せず、タブを開いたときに初回ロードする。
 const tabs=$('mainTabs');
 tabs?.addEventListener('click',event=>{
  const tab=event.target.closest('.tab[data-view="advanced-monitor"]');
  if(tab&&(!lastRefresh||Date.now()-lastRefresh>4*60*1000))refreshAll(false);
 });
 const isActive=()=>$('advanced-monitor')?.classList.contains('active')===true;
 setInterval(()=>{
  if(document.visibilityState!=='hidden'&&isActive()&&Date.now()-lastRefresh>4*60*1000)refreshAll(false);
 },60*1000);
 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&isActive()&&Date.now()-lastRefresh>4*60*1000)refreshAll(false);
 });
 let resizeFrame=0;
 window.addEventListener('resize',()=>{
  if(resizeFrame)return;
  resizeFrame=requestAnimationFrame(()=>{
   resizeFrame=0;
   if(isActive())renderForecast();
  });
 });
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
function initAdvancedSubtabs(){
  const root=$('advanced-monitor'),nav=$('advSubtabs');
  if(!root||!nav)return;
  const descriptions={
   overview:'全国の運用状況、データの鮮度、エリア別需給をまとめて確認できます。',
   alerts:'しきい値アラート、発生履歴、統計的な偏差を確認できます。統計検知は異常の候補であり、故障や需給逼迫を断定するものではありません。',
   analytics:'過去データとの比較、短時間の参考予測、エリア別ランキングを確認できます。',
   lab:'需要・太陽光・風力の仮想条件を試し、保存済みの30分実績を時系列で再生できます。',
   settings:'データ取得状態の詳細、CSV・レポート出力、画面表示のカスタマイズを行います。'
  };
  const defaultOrder=['overview','alerts','analytics','lab','settings'];
  let active='overview',pointerDrag=null;
  const collapsedStorageKey='pgm_advanced_collapsed_panels_v1';
  let collapsedPanels=new Set();
  try{
   const saved=JSON.parse(localStorage.getItem(collapsedStorageKey)||'[]');
   if(Array.isArray(saved))collapsedPanels=new Set(saved.filter(value=>typeof value==='string'));
  }catch(_){}
  let quickNav=$('advPanelQuickNav');
  if(!quickNav){
   quickNav=document.createElement('nav');
   quickNav.id='advPanelQuickNav';
   quickNav.className='adv-panel-quicknav';
   quickNav.setAttribute('aria-label','この分類のパネルへ移動');
   const description=$('advSubtabDescription');
   if(description)description.insertAdjacentElement('afterend',quickNav);
   else nav.insertAdjacentElement('afterend',quickNav);
  }
  const panelKey=panel=>panel.dataset.advPanel||'site-settings';
  const groupPanels=name=>[...root.querySelectorAll('[data-adv-group]')].filter(panel=>
   panel.dataset.advGroup===name&&(panel.hasAttribute('data-adv-panel')||panel.hasAttribute('data-adv-panel-settings'))
  );
  function saveCollapsedPanels(){
   try{localStorage.setItem(collapsedStorageKey,JSON.stringify([...collapsedPanels].slice(0,100)))}catch(_){}
  }
  function syncPanelCollapse(panel,button){
   const collapsed=collapsedPanels.has(panelKey(panel));
   panel.classList.toggle('adv-collapsed',collapsed);
   button.textContent=collapsed?'展開':'折りたたむ';
   button.setAttribute('aria-expanded',String(!collapsed));
   button.setAttribute('aria-label',(panel.querySelector('h2')?.textContent?.trim()||'パネル')+(collapsed?'を展開':'を折りたたむ'));
  }
  function bindPanelCollapse(){
   ['overview','alerts','analytics','lab','settings'].flatMap(groupPanels).forEach(panel=>{
    const header=panel.querySelector(':scope > .adv-panel-head, :scope > .quality-head');
    if(!header)return;
    let button=header.querySelector('.adv-panel-collapse');
    if(!button){
     button=document.createElement('button');
     button.type='button';
     button.className='adv-panel-collapse';
     button.addEventListener('click',()=>{
      const key=panelKey(panel);
      if(collapsedPanels.has(key))collapsedPanels.delete(key);else collapsedPanels.add(key);
      saveCollapsedPanels();
      syncPanelCollapse(panel,button);
     });
     header.appendChild(button);
    }
    syncPanelCollapse(panel,button);
    panel.tabIndex=-1;
   });
  }
  function renderPanelQuickNav(name){
   bindPanelCollapse();
   const panels=groupPanels(name).filter(panel=>!panel.hidden&&!panel.classList.contains('adv-panel-hidden'));
   quickNav.replaceChildren();
   quickNav.hidden=!panels.length;
   if(!panels.length)return;
   const label=document.createElement('span');
   label.className='adv-panel-quicknav-label';
   label.textContent='この分類の項目';
   quickNav.appendChild(label);
   const list=document.createElement('div');
   list.className='adv-panel-quicknav-list';
   panels.forEach(panel=>{
    const key=panelKey(panel);
    const heading=panel.querySelector('h2')?.textContent?.replace(/\s+/g,' ').trim()||key;
    if(!panel.id)panel.id='advPanel-'+key;
    const button=document.createElement('button');
    button.type='button';
    button.className='adv-panel-jump';
    button.dataset.advJump=panel.id;
    button.textContent=heading.length>15?heading.slice(0,14)+'…':heading;
    button.title='「'+heading+'」へ移動';
    list.appendChild(button);
   });
   quickNav.appendChild(list);
   const expand=document.createElement('button');
   expand.type='button';
   expand.className='adv-panel-expand-all';
   expand.textContent='すべて展開';
   expand.addEventListener('click',()=>{
    panels.forEach(panel=>collapsedPanels.delete(panelKey(panel)));
    saveCollapsedPanels();
    bindPanelCollapse();
   });
   quickNav.appendChild(expand);
  }
  if(!quickNav.dataset.bound){
   quickNav.dataset.bound='1';
   quickNav.addEventListener('click',event=>{
    const button=event.target.closest('[data-adv-jump]');
    if(!button)return;
    const panel=document.getElementById(button.dataset.advJump);
    if(!panel)return;
    collapsedPanels.delete(panelKey(panel));
    saveCollapsedPanels();
    bindPanelCollapse();
    panel.scrollIntoView({behavior:settings.reducedMotion?'auto':'smooth',block:'start'});
    panel.focus({preventScroll:true});
   });
  }
  let toolbar=$('advSubtabReorderToolbar');
  if(!toolbar){
   toolbar=document.createElement('div');
   toolbar.id='advSubtabReorderToolbar';
   toolbar.className='adv-subtab-toolbar';
   toolbar.innerHTML=
    '<div class="adv-subtab-toolbar-actions">'+
     '<button type="button" id="advSubtabReorderToggle" aria-pressed="false">分類を編集</button>'+
     '<button type="button" data-reset id="advSubtabReorderReset">初期配置に戻す</button>'+
    '</div>'+
    '<small id="advSubtabReorderHint" aria-live="polite">編集を開始し、⠿ をつかんでドラッグすると順番を変更できます。</small>';
   nav.before(toolbar);
  }
  const reorderToggle=$('advSubtabReorderToggle');
  const reorderReset=$('advSubtabReorderReset');
  const reorderHint=$('advSubtabReorderHint');
  const orderedIds=()=>[...nav.querySelectorAll('[data-adv-tab]')].map(button=>button.dataset.advTab);
  function updateSubtabControls(){
   const editing=nav.classList.contains('reorder-mode');
   nav.querySelectorAll('[data-adv-tab]').forEach(button=>{
    button.draggable=editing;
    button.setAttribute('aria-grabbed',button.classList.contains('is-dragging')?'true':'false');
    button.setAttribute('aria-label',(button.dataset.defaultLabel||button.dataset.advTab)+(editing?'。ドラッグで順番変更':'タブを開く'));
   });
  }
  function persistSubtabOrder(){
   settings.subtabOrder=orderedIds();
   saveStored(STATE_KEY,settings);
   apply();
   renderAdvancedSubtabCustomization();
   if(reorderHint)reorderHint.textContent='配置を保存しました。順番はこのブラウザに記憶されます。';
  }
  function setReorderMode(editing){
   nav.classList.toggle('reorder-mode',editing);
   if(reorderToggle){
    reorderToggle.setAttribute('aria-pressed',String(editing));
    reorderToggle.textContent=editing?'✓ 配置を保存':'分類を編集';
   }
   if(reorderHint)reorderHint.textContent=editing
    ?'「⠿」をつかんでドラッグ。完了すると自動保存されます。'
    :'編集を開始し、⠿ をつかんでドラッグすると順番を変更できます。';
   updateSubtabControls();
  }
  function apply(){
   const buttons=[...nav.querySelectorAll('[data-adv-tab]')];
   const ids=buttons.map(button=>button.dataset.advTab);
   const order=Array.isArray(settings.subtabOrder)?settings.subtabOrder.filter((id,i,arr)=>ids.includes(id)&&arr.indexOf(id)===i):[];
   ids.forEach(id=>{if(!order.includes(id))order.push(id)});
   order.forEach(id=>{
    const button=buttons.find(item=>item.dataset.advTab===id);
    if(button)nav.appendChild(button);
   });
   [...nav.querySelectorAll('[data-adv-tab]')].forEach(button=>{
    let grip=button.querySelector('.adv-subtab-grip');
    if(!grip){
     grip=document.createElement('span');
     grip.className='adv-subtab-grip';
     grip.textContent='⠿';
     grip.setAttribute('aria-hidden','true');
     grip.title='つかんでドラッグ';
     button.insertBefore(grip,button.firstChild);
    }
    const label=settings.subtabLabels?.[button.dataset.advTab]||button.dataset.defaultLabel||button.dataset.advTab;
    if(button.querySelector('b'))button.querySelector('b').textContent=label;
   });
   root.querySelectorAll('[data-adv-panel][data-adv-group]').forEach(panel=>{
    const id=panel.dataset.advPanel,group=settings.panelGroups?.[id]||panel.dataset.advDefaultGroup||'overview';
    panel.dataset.advGroup=descriptions[group]?group:'overview';
   });
   const settingsPanel=root.querySelector('[data-adv-panel-settings]');
   if(settingsPanel)settingsPanel.dataset.advGroup='settings';
   activate(active);
   updateSubtabControls();
  }
  function activate(name,focusButton=false){
   const buttons=[...nav.querySelectorAll('[data-adv-tab]')];
   if(!descriptions[name])name='overview';
   if(!buttons.some(button=>button.dataset.advTab===name))name='overview';
   active=name;
   buttons.forEach(button=>{
    const selected=button.dataset.advTab===name;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-selected',selected?'true':'false');
    button.tabIndex=selected?0:-1;
    if(selected&&focusButton)button.focus();
   });
   root.querySelectorAll('[data-adv-group]').forEach(panel=>panel.classList.toggle('adv-subtab-hidden',panel.dataset.advGroup!==name));
   const description=$('advSubtabDescription');
   if(description)description.textContent=descriptions[name];
   renderPanelQuickNav(name);
  }
  function insertByPointer(pointX,pointY,target,dragged){
   if(!target||!dragged||target===dragged)return false;
   const rect=target.getBoundingClientRect();
   const midY=rect.top+rect.height/2,midX=rect.left+rect.width/2;
   const after=pointY>midY||(Math.abs(pointY-midY)<rect.height*.48&&pointX>midX);
   nav.insertBefore(dragged,after?target.nextSibling:target);
   nav.querySelectorAll('[data-adv-tab]').forEach(button=>button.classList.toggle('is-drop-target',button===target));
   return true;
  }
  nav.addEventListener('dragstart',event=>{
   const button=event.target.closest('[data-adv-tab]');
   if(!nav.classList.contains('reorder-mode')||!button){event.preventDefault();return}
   button.classList.add('is-dragging');
   if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',button.dataset.advTab)}
  });
  nav.addEventListener('dragover',event=>{
   if(!nav.classList.contains('reorder-mode'))return;
   const dragged=nav.querySelector('[data-adv-tab].is-dragging');
   const target=event.target.closest('[data-adv-tab]');
   if(!dragged||!target||!nav.contains(target)||dragged===target)return;
   event.preventDefault();
   if(event.dataTransfer)event.dataTransfer.dropEffect='move';
   insertByPointer(event.clientX,event.clientY,target,dragged);
  });
  nav.addEventListener('drop',event=>{if(nav.classList.contains('reorder-mode'))event.preventDefault()});
  nav.addEventListener('dragend',()=>{
   const moved=!!nav.querySelector('.is-dragging');
   nav.querySelectorAll('[data-adv-tab]').forEach(button=>button.classList.remove('is-dragging','is-drop-target'));
   if(moved)persistSubtabOrder();
  });
  nav.addEventListener('pointerdown',event=>{
   if(!nav.classList.contains('reorder-mode')||event.pointerType==='mouse')return;
   if(!event.target.closest('.adv-subtab-grip'))return;
   const button=event.target.closest('[data-adv-tab]');
   if(!button)return;
   pointerDrag={button,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,active:false};
   try{nav.setPointerCapture(event.pointerId)}catch(error){}
   event.preventDefault();
  });
  nav.addEventListener('pointermove',event=>{
   if(!pointerDrag||pointerDrag.pointerId!==event.pointerId)return;
   if(!pointerDrag.active){
    if(Math.hypot(event.clientX-pointerDrag.startX,event.clientY-pointerDrag.startY)<7)return;
    pointerDrag.active=true;
    pointerDrag.button.classList.add('is-dragging');
   }
   const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-adv-tab]');
   if(target&&nav.contains(target)&&target!==pointerDrag.button)insertByPointer(event.clientX,event.clientY,target,pointerDrag.button);
   event.preventDefault();
  });
  const finishPointerDrag=event=>{
   if(!pointerDrag||pointerDrag.pointerId!==event.pointerId)return;
   const moved=pointerDrag.active;
   nav.querySelectorAll('[data-adv-tab]').forEach(button=>button.classList.remove('is-dragging','is-drop-target'));
   pointerDrag=null;
   if(moved)persistSubtabOrder();
   try{nav.releasePointerCapture(event.pointerId)}catch(error){}
  };
  nav.addEventListener('pointerup',finishPointerDrag);
  nav.addEventListener('pointercancel',finishPointerDrag);
  reorderToggle?.addEventListener('click',()=>setReorderMode(!nav.classList.contains('reorder-mode')));
  reorderReset?.addEventListener('click',()=>{
   settings.subtabOrder=[...defaultOrder];
   saveStored(STATE_KEY,settings);
   apply();
   renderAdvancedSubtabCustomization();
   setReorderMode(false);
   if(reorderHint)reorderHint.textContent='5つの分類を初期配置に戻しました。';
  });
  nav.addEventListener('click',event=>{
   if(nav.classList.contains('reorder-mode')){event.preventDefault();return}
   const button=event.target.closest('[data-adv-tab]');
   if(button)activate(button.dataset.advTab);
  });
  nav.addEventListener('keydown',event=>{
   if(nav.classList.contains('reorder-mode'))return;
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   const buttons=[...nav.querySelectorAll('[data-adv-tab]')];
   let current=buttons.indexOf(document.activeElement);
   if(current<0)current=0;
   let next=current;
   if(event.key==='ArrowRight')next=(current+1)%buttons.length;
   if(event.key==='ArrowLeft')next=(current-1+buttons.length)%buttons.length;
   if(event.key==='Home')next=0;
   if(event.key==='End')next=buttons.length-1;
   event.preventDefault();activate(buttons[next].dataset.advTab,true);
  });
  advancedSubtabController={apply,activate};
  apply();
 }

})();