/* Advanced analytics module. Runs independently from the existing monitor. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const STATE_KEY='pgm_advanced_settings_v1';
const HISTORY_KEY='pgm_advanced_alert_history_v1';
const ACTIVE_KEY='pgm_advanced_active_alerts_v1';
const DEFAULTS={
 reserveCritical:3,reserveWarning:5,priceWarning:50,priceCritical:100,
 demandSpike:15,density:'normal',hiddenKpis:[],favorites:['東京'],notify:false,widgetOrder:{}
};
let settings=loadStored(STATE_KEY,DEFAULTS);
let eventHistory=loadStored(HISTORY_KEY,[]);
let previousAlertIds=loadStored(ACTIVE_KEY,[]);
let powerPayload=null,reservePayload=null,solarPayload=null,imbalanceIndex=null;
let monthCache=new Map(),powerHistoryCache=new Map(),lastRefresh=0,refreshing=false;
let currentAlerts=[];
let lastFetchResults=[];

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
function renderForecast(){
 const area=$('advForecastArea')?.value||'東京';
 const rows=(powerPayload?.records||[]).filter(r=>r.area===area).slice().sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
 const latestDate=rows.reduce((v,r)=>String(r.ts).slice(0,10)>v?String(r.ts).slice(0,10):v,'');
 const dayRows=rows.filter(r=>String(r.ts).slice(0,10)===latestDate);
 const samples=dayRows.filter(r=>Number.isFinite(Number(r.demand))).slice(-12);
 const latest=samples[samples.length-1];
 const age=latest?ageHours(latest.ts):null;
 if(samples.length<3||!latest){
  $('advForecastCards').innerHTML='<div class="adv-empty">予測に必要な連続データが不足しています。</div>';
  $('advForecastMeta').textContent='予測未実施';
  drawForecastChart([]);
  return;
 }
 const regression=values=>{
  const n=values.length,meanX=(n-1)/2,meanY=values.reduce((a,b)=>a+b,0)/n;
  let num=0,den=0;
  values.forEach((v,i)=>{num+=(i-meanX)*(v-meanY);den+=(i-meanX)*(i-meanX)});
  return {last:values[values.length-1],slope:den?num/den:0};
 };
 const demandFit=regression(samples.map(r=>Number(r.demand)));
 const renewableValues=samples.map(r=>(Number(r.solar)||0)+(Number(r.wind)||0));
 const renewableFit=regression(renewableValues);
 const forecasts=[1,2,3].map(step=>Math.max(0,demandFit.last+demandFit.slope*step));
 const renewableForecasts=[1,2,3].map(step=>Math.max(0,renewableFit.last+renewableFit.slope*step));
 const generation=Number(latest.generation);
 const renewable=renewableFit.last;
 const ratio=generation>0?renewable/generation*100:null;
 const maxRow=dayRows.reduce((best,r)=>!best||Number(r.demand)>Number(best.demand)?r:best,null);
 const peak=maxRow?Number(maxRow.demand):null;
 $('advForecastCards').innerHTML=
  '<div class="adv-forecast-card"><span>直近需要</span><b>'+fmt(demandFit.last,1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>需要 30分後</span><b>'+fmt(forecasts[0],1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>需要 60分後</span><b>'+fmt(forecasts[1],1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>需要 90分後</span><b>'+fmt(forecasts[2],1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>直近の太陽光・風力</span><b>'+fmt(renewable,1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>再エネ 30分後</span><b>'+fmt(renewableForecasts[0],1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>再エネ 60分後</span><b>'+fmt(renewableForecasts[1],1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>再エネ 90分後</span><b>'+fmt(renewableForecasts[2],1)+' <small>万kW</small></b></div>'+
  '<div class="adv-forecast-card"><span>直近の再エネ比率</span><b>'+fmt(ratio,1)+' <small>%</small></b></div>'+
  '<div class="adv-forecast-card"><span>当日観測ピーク</span><b>'+fmt(peak,1)+' <small>万kW</small></b></div>';
 $('advForecastMeta').textContent='対象 '+area+' / 最終データ '+latest.ts+' / '+(age==null?'時刻不明':age.toFixed(1)+'時間前')+'。需要・再エネとも直近12コマ以内の線形傾向を延長した参考値です。元データが古い場合、予測も最新状況を表しません。';
 drawForecastChart([demandFit.last].concat(forecasts));
}
function drawForecastChart(values){
 const canvas=$('advForecastChart');if(!canvas)return;
 const rect=canvas.getBoundingClientRect(),w=Math.max(260,rect.width),h=170,dpr=window.devicePixelRatio||1;
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 if(values.length<2)return;
 const min=Math.min(...values)*.98,max=Math.max(...values)*1.02,range=Math.max(1,max-min);
 const left=44,right=14,top=18,bottom=30,pw=w-left-right,ph=h-top-bottom;
 const x=i=>left+i*pw/(values.length-1),y=v=>top+(max-v)/range*ph;
 ctx.strokeStyle='rgba(181,198,188,.2)';ctx.fillStyle='#aebbb3';ctx.font='10px system-ui';
 for(let i=0;i<4;i++){const yy=top+i*ph/3;ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right,yy);ctx.stroke()}
 ctx.strokeStyle='#65d99a';ctx.lineWidth=2.5;ctx.beginPath();values.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));ctx.stroke();
 values.forEach((v,i)=>{ctx.fillStyle=i===0?'#e2d0a0':'#65d99a';ctx.beginPath();ctx.arc(x(i),y(v),3.5,0,Math.PI*2);ctx.fill()});
 const labels=['直近','+30分','+60分','+90分'];
 ctx.fillStyle='#b8c5bd';ctx.textAlign='center';labels.forEach((t,i)=>ctx.fillText(t,x(i),h-9));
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
 cards.push({name:'太陽光抑制見通し',stamp:solarPayload?.updated||'未取得',age:ageHours(solarPayload?.updated),level:!solarPayload?'bad':'good',detail:(solarPayload?.areas||[]).filter(x=>x.fetchStatus==='ok').length+'/10エリア取得'});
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
 const map=new Map();
 (powerPayload?.records||[]).forEach(r=>{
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
  if(parent)[...parent.querySelectorAll(':scope>.panel')].forEach((panel,index)=>{panel.dataset.advWidget=group.id+'-'+index});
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
function applySettings(){
 document.body.classList.toggle('adv-density-compact',settings.density==='compact');
 const kpis=[...document.querySelectorAll('.kpis>.panel')];
 kpis.forEach((card,i)=>card.classList.toggle('adv-kpi-hidden',(settings.hiddenKpis||[]).includes(i)));
 overviewGroups().forEach(group=>reorderOverviewGroup(group.id));
}
function renderCustomization(){
 const names=['全国予備率','全国エリア需要','再エネ出力制御量','データ最終更新'];
 $('advKpiOptions').innerHTML=names.map((name,i)=>'<label class="adv-check"><input type="checkbox" data-adv-kpi="'+i+'" '+(!(settings.hiddenKpis||[]).includes(i)?'checked':'')+'><span>'+name+'</span></label>').join('');
 $('advFavoriteAreas').innerHTML=AREAS.map(area=>'<label class="adv-check"><input type="checkbox" data-adv-favorite="'+area+'" '+(settings.favorites.includes(area)?'checked':'')+'><span>'+area+'</span></label>').join('');
 $('advDensity').value=settings.density||'normal';
 applySettings();
 renderOverviewOrder();
}
function saveCustomization(){
 settings.hiddenKpis=[...document.querySelectorAll('[data-adv-kpi]:not(:checked)')].map(x=>Number(x.dataset.advKpi));
 settings.favorites=[...document.querySelectorAll('[data-adv-favorite]:checked')].map(x=>x.dataset.advFavorite);
 settings.density=$('advDensity').value;
 saveStored(STATE_KEY,settings);
 applySettings();
 $('advCustomizeStatus').textContent='表示設定を保存しました（このブラウザ内）';
 renderRankings();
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
function renderRecoveryStatus(){
 const el=$('recoverySummary'),badge=$('recoveryOverall'),stamp=$('recoveryUpdated');
 if(!el||!badge||!stamp)return;
 if(!lastFetchResults.length){el.textContent='初回データ確認後に診断結果を表示します。';return;}
 const names=['需給データ data.json','広域予備率 occto_reserve.json','太陽光見通し solar_outlook.json','インバランス索引 imbalance_index.json'];
 const failed=lastFetchResults.map((r,i)=>({r,i})).filter(x=>x.r.status==='rejected');
 const ok=lastFetchResults.length-failed.length;
 if(failed.length){
  badge.textContent='取得エラー '+failed.length+'件';badge.className='status bad';
  el.innerHTML='<b>'+ok+'/'+lastFetchResults.length+' 系統の取得成功</b><ul>'+failed.map(x=>'<li>'+names[x.i]+'：'+esc(x.r.reason?.message||'取得に失敗しました')+'</li>').join('')+'</ul><p>「診断して再取得」で4系統を再取得します。公表元の未更新は通信エラーとは別に扱います。</p>';
 }else{
  badge.textContent='取得正常';badge.className='status good';
  el.innerHTML='<b>主要 '+ok+' 系統の取得に成功しました。</b><p>データの鮮度・エリア別の更新状況は上の「データ健全性」で確認してください。</p>';
 }
 stamp.textContent='最終診断：'+new Date().toLocaleString('ja-JP',{hour12:false});
}
async function refreshAll(showMessage=true){
 if(refreshing)return;
 refreshing=true;
 $('advLastRefresh').textContent='データ確認中…';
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
 renderRecoveryStatus();
 if(results[0].status==='fulfilled')powerPayload=results[0].value;
 if(results[1].status==='fulfilled')reservePayload=results[1].value;
 if(results[2].status==='fulfilled')solarPayload=results[2].value;
 if(results[3].status==='fulfilled')imbalanceIndex=results[3].value;
 const ym=Object.keys(imbalanceIndex?.months||{}).sort().pop();
 const sharedMonth=window.PGM_DATA?.imbalanceMonth;
 if(ym&&sharedMonth?.month===ym&&Array.isArray(sharedMonth.records))monthCache.set(ym,sharedMonth);
 if(ym)await loadImbalanceMonth(ym);
 computeAndRenderAlerts();
 renderSourceHealth();renderRankings();renderForecast();renderCustomization();
 updateComparisonDefaults();
 await renderComparison();
 $('advLastRefresh').textContent='画面取得 '+new Date().toLocaleString('ja-JP',{hour12:false})+' / データ更新時刻は各公表元に準拠';
 if(showMessage&&results.every(x=>x.status==='rejected'))$('advLastRefresh').textContent+=' / 取得失敗';
 lastRefresh=Date.now();
 refreshing=false;
}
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
 $('recoveryRun')?.addEventListener('click',async()=>{
  const button=$('recoveryRun');if(button.disabled)return;button.disabled=true;button.textContent='診断・再取得中…';
  try{await refreshAll(true);if(lastFetchResults.some(x=>x.status==='rejected'))await refreshAll(true);renderRecoveryStatus();}
  finally{button.disabled=false;button.textContent='診断して再取得';}
 });
 $('advSaveThresholds').addEventListener('click',saveThresholds);
 $('advNotify').addEventListener('click',requestNotifications);
 $('advSaveCustomization').addEventListener('click',saveCustomization);
 $('advOverviewOrder').addEventListener('click',event=>{
  const button=event.target.closest('[data-widget-move]');
  if(button&&!button.disabled)moveOverviewWidget(button.dataset.widgetGroup,button.dataset.widgetMove,Number(button.dataset.direction));
 });
 $('advDensity').addEventListener('change',()=>{settings.density=$('advDensity').value;applySettings()});
 $('advCompare').addEventListener('click',renderComparison);
 $('advCompareDate').addEventListener('change',()=>{$('advCompareDate').dataset.userChanged='1';renderComparison()});
 ['advCompareArea','advCompareMetric'].forEach(id=>$(id).addEventListener('change',()=>{if(id==='advCompareMetric')delete $('advCompareDate').dataset.userChanged;updateComparisonDefaults();renderComparison()}));
 $('advForecastArea').addEventListener('change',renderForecast);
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
 initControls();
 renderThresholdInputs();
 renderCustomization();
 const options=['全国計'].concat(AREAS).map(area=>'<option value="'+area+'">'+area+'</option>').join('');
 $('advCompareArea').innerHTML=options;
 $('advForecastArea').innerHTML=AREAS.map(area=>'<option value="'+area+'">'+area+'</option>').join('');
 $('advCompareArea').value='東京';
 $('advForecastArea').value='東京';
 // 高度分析は初回表示では取得せず、タブを開いたときに初回ロードする。
 const tabs=$('mainTabs');
 tabs?.addEventListener('click',event=>{
  const tab=event.target.closest('.tab[data-view="advanced-monitor"]');
  if(tab&&!lastRefresh)refreshAll(false);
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
})();