/* Safe client-side diagnostics and recovery for the public dashboard. */
(()=>{
'use strict';
if(window.__powerGridRecoveryReady)return;
window.__powerGridRecoveryReady=true;
const state={events:[],lastRepair:0,checking:false};
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function log(kind,message){state.events.unshift({kind,message:String(message).slice(0,240),at:new Date()});state.events=state.events.slice(0,12);renderEvents()}
function ensurePanel(){
 // 既存の高度分析パネルがある場合は、同名IDの診断パネルを重ねて作らない。
 if($('selfRecoveryPanel')||($('recoveryRun')&&!$('recoveryBadge')))return;
 const quality=document.querySelector('.data-quality-panel');
 if(!quality)return;
 const panel=document.createElement('section');
 panel.id='selfRecoveryPanel';panel.className='panel self-recovery-panel';
 panel.innerHTML='<div class="recovery-head"><div><div class="eyebrow">SYSTEM SELF CHECK</div><h2>自動エラー診断・復旧</h2><p class="small">通信・公開JSON・画面スクリプトを確認し、安全な再取得を試します。</p></div><span id="recoveryBadge" class="status warn">未診断</span></div><div id="recoverySummary" class="recovery-summary">診断待機中です。</div><div id="recoveryChecks" class="recovery-checks"><span class="small">診断を実行してください。</span></div><div class="recovery-actions"><button type="button" class="primary" id="recoveryRun">自動診断・復旧を実行</button><button type="button" id="recoveryCheck">状態だけ確認</button><button type="button" id="recoveryReload" class="ghost">画面を再読み込み</button></div><div id="recoveryEvents" class="recovery-events" aria-live="polite"></div>';
 quality.insertAdjacentElement('afterend',panel);
 $('recoveryRun').addEventListener('click',()=>repair());
 $('recoveryCheck').addEventListener('click',()=>diagnose());
 $('recoveryReload').addEventListener('click',()=>location.reload());
}
function renderEvents(){
 const el=$('recoveryEvents');if(!el)return;
 el.innerHTML=state.events.length?state.events.slice(0,5).map(x=>'<div class="recovery-event"><b>'+esc(x.kind)+'</b><span>'+esc(x.message)+'</span><time>'+x.at.toLocaleTimeString('ja-JP')+'</time></div>').join(''):'<span class="small">現在、記録された画面エラーはありません。</span>';
}
function setStatus(kind,summary,rows){
 const badge=$('recoveryBadge'),sum=$('recoverySummary'),checks=$('recoveryChecks');
 if(!badge||!sum||!checks)return;
 badge.className='status '+(kind==='ok'?'good':kind==='bad'?'bad':'warn');
 badge.textContent=kind==='ok'?'正常':kind==='bad'?'要確認':'一部注意';
 sum.textContent=summary;
 checks.innerHTML=rows.map(r=>'<div class="recovery-check-row"><span class="recovery-dot '+(r.ok?'ok':r.warn?'warn':'bad')+'"></span><b>'+esc(r.name)+'</b><span>'+esc(r.detail)+'</span></div>').join('');
}
const targets=[
 {name:'需給実績',url:'data.json',json:true},
 {name:'広域予備率・当日',url:'occto_reserve.json'},
 {name:'広域予備率・翌々日',url:'occto_reserve_dayafter.json'},
 {name:'インバランス索引',url:'imbalance_index.json',json:true},
 {name:'太陽光抑制見通し',url:'solar_outlook.json',json:true},
 {name:'テプコン用軽量データ',url:'tepcon_snapshot.json',json:true}
];
async function probe(t){
 try{
  // 大型履歴JSONはHEADで配信可否だけを確認し、診断のために全量をダウンロードしない。
  const r=await fetch(t.url,{method:t.json?'GET':'HEAD',cache:'no-store',headers:{'Accept':'application/json'}});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const size=Number(r.headers.get('content-length')||0);
  if(t.json){
   const data=await r.json();
   if(!data||typeof data!=='object')throw new Error('JSON形式が不正');
   if(t.url==='data.json'){
    if(!Array.isArray(data.areaStatus))throw new Error('エリア別更新状況なし');
    const stale=data.areaStatus.filter(x=>['stale','fallback','error'].includes(x.status));
    const failed=data.areaStatus.filter(x=>x.fetchState==='error');
    if(stale.length||failed.length){
     const details=[...stale.map(x=>x.area+' '+x.status),...failed.map(x=>x.area+' 取得失敗')];
     return {name:t.name,ok:false,detail:'JSON配信は正常ですが、データ更新に注意：'+details.join('・')};
    }
   }
   if(t.url==='solar_outlook.json'&&!Array.isArray(data.areas))throw new Error('エリア一覧なし');
   if(t.url==='solar_outlook.json'){
    const unavailable=data.areas.filter(x=>!x.available||x.fetchState==='error'||x.fetchStatus==='stale');
    if(unavailable.length)return {name:t.name,ok:false,detail:'JSON配信は正常ですが、公式データ未取得・更新遅延：'+unavailable.map(x=>x.area).join('・')};
   }
   if(t.url==='imbalance_index.json'&&(!data.months||!Array.isArray(data.areas)))throw new Error('索引項目なし');
   if(t.url==='tepcon_snapshot.json'&&data.schemaVersion!==1)throw new Error('スナップショット形式不正');
  }
  return {name:t.name,ok:true,detail:'取得可能'+(size?' / '+Math.round(size/1024)+'KB':'')};
 }catch(e){return {name:t.name,ok:false,detail:e.message||'通信エラー'}}
}
async function diagnose(){
 if(state.checking)return;
 state.checking=true;ensurePanel();
 const summary=$('recoverySummary');if(summary)summary.textContent='公開データと通信状態を確認しています…';
 try{
  const results=await Promise.all(targets.map(probe));
  const online=navigator.onLine;
  const rows=[{name:'インターネット接続',ok:online,detail:online?'オンライン':'オフライン'} ,...results];
  const bad=rows.filter(x=>!x.ok);
  setStatus(!bad.length?'ok':!online?'bad':'warn',!bad.length?'主要データの取得とJSON形式を確認しました。':bad.length+'項目で問題を検知しました。公式データの未公表・配信遅延は通信エラーと区別して表示します。',rows);
  if(bad.length)log('診断',bad.map(x=>x.name+': '+x.detail).join(' / '));
  return rows;
 }finally{state.checking=false}
}
async function repair(){
 if(Date.now()-state.lastRepair<12000){log('保護','連続実行を防ぐため、少し待ってから再実行してください。');return}
 state.lastRepair=Date.now();ensurePanel();
 const btn=$('recoveryRun');if(btn){btn.disabled=true;btn.textContent='復旧処理中…'}
 const summary=$('recoverySummary');if(summary)summary.textContent='安全な再取得を実行しています。手入力データや保存設定は変更しません。';
 try{
  if(!navigator.onLine){setStatus('bad','端末がオフラインです。Wi-Fiまたはモバイル通信を確認してください。',[{name:'ネットワーク',ok:false,detail:'オフライン'}]);return}
  const tasks=[
   ['需給実績',()=>window.autoLoad?.({silent:true})],
   ['広域予備率',()=>window.loadOcctoReserve?.()],
   ['インバランス価格',()=>window.loadImbalance?.()],
   ['太陽光抑制',()=>window.loadSolarOutlook?.()]
  ];
  const results=await Promise.allSettled(tasks.map(async([name,fn])=>{if(typeof fn!=='function')throw new Error('再取得関数が見つかりません');await fn();return name}));
  results.forEach((r,i)=>{if(r.status==='rejected')log('復旧失敗',tasks[i][0]+': '+(r.reason?.message||r.reason));else log('再取得',r.value+' の再取得処理を実行')});
  await new Promise(resolve=>setTimeout(resolve,700));
  const checks=await diagnose();
  const failed=results.filter(x=>x.status==='rejected').length;
  if(!failed&&checks?.every(x=>x.ok))log('復旧','再取得と公開データ確認が完了しました。');
  else log('案内','復旧できない場合は、データ提供元の未公表・GitHub Pages側の配信遅延・通信制限の可能性があります。');
 }catch(e){log('復旧処理エラー',e.message||e)}
 finally{if(btn){btn.disabled=false;btn.textContent='自動診断・復旧を実行'}}
}
window.addEventListener('error',e=>log('画面エラー',(e.message||'JavaScript error')+' '+(e.filename||'')+':'+(e.lineno||'')));
window.addEventListener('unhandledrejection',e=>log('非同期エラー',e.reason?.message||e.reason||'Promise rejection'));
window.addEventListener('offline',()=>log('通信','端末がオフラインになりました。'));
window.addEventListener('online',()=>{
 log('通信','オンラインに復帰しました。');
 if($('recoveryBadge'))setTimeout(()=>diagnose(),500);
});
/* Retry only read-only same-origin dashboard JSON requests once after transient errors. */
if(!window.__powerGridFetchRetry){
 const original=window.fetch.bind(window);
 window.fetch=async(input,init={})=>{
  const method=String(init.method||input?.method||'GET').toUpperCase();
  let url='';try{url=new URL(typeof input==='string'?input:input.url,location.href).href}catch(e){}
  const eligible=method==='GET'&&url.startsWith(location.origin)&&/\.(json)(?:[?#]|$)/i.test(url);
  let response;
  try{response=await original(input,init)}catch(error){
   if(!eligible)throw error;
   await new Promise(resolve=>setTimeout(resolve,650));
   try{return await original(url,{...init,cache:'reload'})}catch(retryError){log('通信再試行失敗',retryError.message||retryError);throw retryError}
  }
  if(eligible&&(response.status===429||response.status>=500)){
   await new Promise(resolve=>setTimeout(resolve,650));
   try{const retry=await original(url,{...init,cache:'reload'});if(retry.ok)return retry;return response}catch(e){log('通信再試行失敗',e.message||e);return response}
  }
  return response;
 };
 window.__powerGridFetchRetry=true;
}
document.addEventListener('DOMContentLoaded',()=>{
 const integratedRecovery=$('recoveryRun')&&!$('recoveryBadge');
 if(!integratedRecovery){
  ensurePanel();
  renderEvents();
  setTimeout(()=>diagnose(),1800);
 }
});
})();
