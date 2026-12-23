/* Precision analytics: rolling-origin backtests, robust anomaly checks,
   scenario analysis and historical replay. All outputs are reference-only. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const HORIZONS=[1,2,3,4];
const MODEL_LABELS={persistence:'直近値維持',trend:'ロバスト傾向',seasonal:'同時刻中央値'};
let powerRows=[],rowsByArea=new Map(),generationRowsByArea=new Map(),loadedAt=0,loading=false,replayTimer=null;
let latestByArea=new Map(),powerDataPayload=null,anomalyCache=[],forecastCache=null;

function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function num(v){if(v==null||v===''||!Number.isFinite(Number(v)))return null;return Number(v);}
function fmt(v,d=1){return v==null||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('ja-JP',{minimumFractionDigits:d,maximumFractionDigits:d});}
function parseJst(s){
 const m=String(s||'').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
 if(!m)return null;
 return Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]-9,+m[5]);
}
function clockOf(s){return String(s||'').slice(11,16);}
function dateOf(s){return String(s||'').slice(0,10);}
function ageMinutes(s){const t=parseJst(s);return t==null?null:(Date.now()-t)/60000;}
function median(values){
 const a=values.filter(Number.isFinite).slice().sort((x,y)=>x-y);
 if(!a.length)return null;
 const m=Math.floor(a.length/2);
 return a.length%2?a[m]:(a[m-1]+a[m])/2;
}
function quantile(values,p){
 const a=values.filter(Number.isFinite).slice().sort((x,y)=>x-y);
 if(!a.length)return null;
 const i=(a.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);
 return a[lo]+(a[hi]-a[lo])*(i-lo);
}
function metricValue(row,key){
 if(key==='renewable'){
  const solar=num(row.solar),wind=num(row.wind);
  return solar==null&&wind==null?null:Math.max(0,solar||0)+Math.max(0,wind||0);
 }
 return num(row[key]);
}
async function fetchJson(path){
 const response=await fetch(path,{cache:'no-cache'});
 if(!response.ok)throw new Error(path+' HTTP '+response.status);
 return response.json();
}
function addMonth(day,delta){
 const p=String(day||'').slice(0,7).split('-').map(Number);
 if(p.length!==2||!p[0]||!p[1])return '';
 const d=new Date(Date.UTC(p[0],p[1]-1+delta,1));
 return String(d.getUTCFullYear())+String(d.getUTCMonth()+1).padStart(2,'0');
}
async function loadData(force=false){
 if(loading)return;
 if(!force&&Date.now()-loadedAt<3*60*1000&&powerRows.length)return;
 loading=true;
 try{
  let payload=window.PGM_DATA?.power;
  if(!payload||!Array.isArray(payload.records))payload=await fetchJson('data.json');
  powerDataPayload=payload;
  const current=Array.isArray(payload.records)?payload.records:[];
  let generationPayload=window.PGM_DATA?.generationMix||null;
  if(!generationPayload&&typeof window.PGM_LOAD_GENERATION_MIX==='function'){
   try{generationPayload=await window.PGM_LOAD_GENERATION_MIX()}catch(error){console.warn('[precision-analytics] shared generation data unavailable',error)}
  }
  if(!generationPayload){try{generationPayload=await fetchJson('generation_mix.json')}catch(error){console.warn('[precision-analytics] generation_mix.json unavailable',error)}}
  const generationMap=new Map();
  [...(Array.isArray(generationPayload?.records48h)?generationPayload.records48h:[]),...(Array.isArray(generationPayload?.latestByArea)?generationPayload.latestByArea:[])].forEach(row=>{
   if(row&&AREAS.includes(row.area)&&row.ts)generationMap.set(row.area+'|'+row.ts,row);
  });
  generationRowsByArea=new Map(AREAS.map(area=>[area,[...generationMap.values()].filter(row=>row.area===area).sort((a,b)=>String(a.ts).localeCompare(String(b.ts)))]));
  const latestStamp=current.reduce((m,r)=>String(r.ts||'')>m?String(r.ts):m,'');
  const latestDay=dateOf(latestStamp)||new Date().toISOString().slice(0,10);
  const monthKeys=[addMonth(latestDay,0)];
  if(Number(latestDay.slice(8,10))<=7)monthKeys.push(addMonth(latestDay,-1));
  const archives=await Promise.allSettled(monthKeys.filter(Boolean).map(m=>fetchJson('power_history/'+m+'.json')));
  const map=new Map();
  archives.forEach(result=>{
   if(result.status!=='fulfilled'||!Array.isArray(result.value.records))return;
   result.value.records.forEach(r=>{if(r&&r.area&&r.ts)map.set(r.area+'|'+r.ts,r);});
  });
  current.forEach(r=>{if(r&&r.area&&r.ts)map.set(r.area+'|'+r.ts,r);});
  powerRows=[...map.values()].filter(r=>AREAS.includes(r.area)&&parseJst(r.ts)!=null).sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
  rowsByArea=new Map();latestByArea=new Map();
  AREAS.forEach(area=>{
   const list=powerRows.filter(r=>r.area===area);
   rowsByArea.set(area,list);
   if(list.length)latestByArea.set(area,list[list.length-1]);
  });
  loadedAt=Date.now();
 }catch(error){
  console.warn('[precision-analytics] data load failed',error);
 }finally{loading=false;}
}
function makeSeries(area,key){
 return (rowsByArea.get(area)||[]).map(row=>({ts:String(row.ts),ms:parseJst(row.ts),clock:clockOf(row.ts),v:metricValue(row,key)}))
  .filter(p=>p.ms!=null&&p.v!=null).sort((a,b)=>a.ms-b.ms);
}
function contiguousWindow(series,index,count){
 const out=[];
 for(let i=index;i>=0&&out.length<count;i--){
  if(out.length&&Math.round((out[out.length-1].ms-series[i].ms)/60000)!==30)return null;
  out.unshift(series[i]);
 }
 return out.length===count?out:null;
}
function robustSlope(values){
 const slopes=[];
 for(let i=0;i<values.length;i++){
  for(let j=i+1;j<values.length;j++)slopes.push((values[j]-values[i])/(j-i));
 }
 return median(slopes);
}
function trendPrediction(series,origin,step){
 const window=contiguousWindow(series,origin,6);
 if(!window)return null;
 const values=window.map(x=>x.v),slope=robustSlope(values);
 if(!Number.isFinite(slope))return null;
 let damped=0;
 for(let i=1;i<=step;i++)damped+=Math.pow(0.72,i-1);
 return Math.max(0,values[values.length-1]+slope*damped);
}
function targetClock(ms){
 const d=new Date(ms+9*60*60000);
 return String(d.getUTCHours()).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0');
}
function seasonalPrediction(series,origin,targetMs){
 const from=series[origin].ms-8*24*60*60000;
 const clock=targetClock(targetMs);
 const values=series.filter((p,i)=>i<=origin&&p.ms>=from&&p.ms<series[origin].ms&&p.clock===clock).map(p=>p.v);
 return values.length>=3?median(values):null;
}
function predictCandidate(series,origin,step,model,targetMs){
 if(model==='persistence')return series[origin]?.v??null;
 if(model==='trend')return trendPrediction(series,origin,step);
 if(model==='seasonal')return seasonalPrediction(series,origin,targetMs);
 return null;
}
function backtestMetric(series){
 const errors=HORIZONS.map(()=>({persistence:[],trend:[],seasonal:[]}));
 if(series.length<30)return {forecasts:[],errors,selected:[],tests:0};
 const start=Math.max(6,series.length-240);
 let tests=0;
 for(let origin=start;origin<series.length-4;origin++){
  for(let h=1;h<=4;h++){
   const target=series[origin+h];
   if(!target||Math.round((target.ms-series[origin].ms)/60000)!==h*30)continue;
   let any=false;
   ['persistence','trend','seasonal'].forEach(model=>{
    const prediction=predictCandidate(series,origin,h,model,target.ms);
    if(prediction==null||!Number.isFinite(prediction))return;
    errors[h-1][model].push({originMs:series[origin].ms,error:Math.abs(target.v-prediction)});
    any=true;
   });
   if(any)tests++;
  }
 }
 // Select using the earlier training window and reserve the newest 48 hours
 // as a holdout, so displayed MAE and error bands are not the selection score.
 const validationStart=series[series.length-1].ms-48*60*60000;
 const selected=errors.map(group=>{
  const candidates=Object.keys(group).map(name=>{
   const train=group[name].filter(x=>x.originMs<validationStart).map(x=>x.error);
   const validation=group[name].filter(x=>x.originMs>=validationStart).map(x=>x.error);
   if(train.length<8||validation.length<6)return null;
   return {
    name:name,
    trainMae:train.reduce((a,b)=>a+b,0)/train.length,
    mae:validation.reduce((a,b)=>a+b,0)/validation.length,
    count:validation.length,
    q90:quantile(validation,0.9),
    q50:quantile(validation,0.5)
   };
  }).filter(Boolean).sort((a,b)=>a.trainMae-b.trainMae);
  return candidates[0]||null;
 });
 const forecasts=selected.map((choice,h)=>{
  if(!choice)return null;
  const origin=series.length-1;
  const targetMs=series[origin].ms+(h+1)*30*60000;
  const value=predictCandidate(series,origin,h+1,choice.name,targetMs);
  if(value==null||!Number.isFinite(value))return null;
  const margin=Math.max(choice.q90||0,choice.q50||0,0.2);
  return {value,low:Math.max(0,value-margin),high:value+margin,margin,mae:choice.mae,trainMae:choice.trainMae,count:choice.count,model:choice.name};
 });
 return {forecasts,errors,selected,tests};
}
function latestValue(area,key){
 const row=latestByArea.get(area);
 return row?metricValue(row,key):null;
}
function renderForecast(){
 const area=$('advForecastArea')?.value||'東京';
 const latest=latestByArea.get(area);
 const stamp=latest?.ts||'';
 const age=stamp?ageMinutes(stamp):null;
 const keys=[['demand','需要'],['solar','太陽光'],['wind','風力']];
 const results={};
 keys.forEach(([key])=>results[key]=backtestMetric(makeSeries(area,key)));
 forecastCache={area:area,stamp:stamp,age:age,results:results};
 const fresh=age!=null&&age>=-30&&age<=90;
 const hasDemand=results.demand.forecasts.some(Boolean);
 const tested=keys.filter(([key])=>results[key].selected.filter(Boolean).length>=2).length;
 const badge=$('advForecastConfidence');
 if(badge){badge.textContent=!fresh?'予測停止：データ鮮度不足':hasDemand&&tested>=2?'過去検証済み（参考）':'検証サンプル不足';badge.className='adv-badge '+(fresh&&hasDemand&&tested>=2?'warn':'bad');}
 const summary=$('advForecastSummary'),cards=$('advForecastCards'),table=$('advForecastTable'),meta=$('advForecastMeta');
 if(!latest){
  if(summary)summary.textContent=area+' の需給実績がありません。';
  if(cards)cards.innerHTML='<div class="adv-empty">対象エリアの実績データがありません。</div>';
  if(table)table.innerHTML='';
  if(meta)meta.textContent='予測停止：入力データなし';
  drawForecast(null);return;
 }
 const cardRows=[];
 const addCard=(label,value,unit,sub)=>cardRows.push('<div class="adv-forecast-card"><span>'+esc(label)+'</span><b>'+fmt(value,1)+' <small>'+esc(unit)+'</small></b><span>'+esc(sub||'')+'</span></div>');
 addCard('最新需要',latestValue(area,'demand'),'万kW',stamp);
 let allValidated=0;
 if(fresh){
  HORIZONS.forEach((h,i)=>{
   const d=results.demand.forecasts[i];
   if(d){allValidated++;addCard('需要 '+(h*30)+'分後',d.value,'万kW','±'+fmt(d.margin,1)+' / '+MODEL_LABELS[d.model]+' / 検証'+d.count+'件');}
  });
  const s60=results.solar.forecasts[1],w60=results.wind.forecasts[1];
  addCard('太陽光 60分後',s60?.value,'万kW',s60?MODEL_LABELS[s60.model]+' / MAE '+fmt(s60.mae,1):'検証サンプル不足');
  addCard('風力 60分後',w60?.value,'万kW',w60?MODEL_LABELS[w60.model]+' / MAE '+fmt(w60.mae,1):'検証サンプル不足');
 }else{
  addCard('最新太陽光',latestValue(area,'solar'),'万kW','実績のみ');
  addCard('最新風力',latestValue(area,'wind'),'万kW','実績のみ');
 }
 if(cards)cards.innerHTML=cardRows.join('');
 if(summary){
  summary.textContent=fresh
   ?area+'：直近の連続実績と過去の予測再現テストで、直近値維持・ロバスト傾向・同時刻中央値の3方式を比較し、予測時間ごとに過去MAEが最小の方式を採用します。天候・需給運用・設備停止は入力していないため、公式予測ではありません。'
   :area+'：最新実績から'+(age==null?'時刻が確認できません':Math.max(0,age).toFixed(0)+'分経過')+'しているため、未来値の表示を停止しています。';
 }
 if(table){
  if(!fresh){
   table.innerHTML='<div class="adv-empty">最新実績が90分を超えて古いため、予測値を表示していません。データ提供元の更新後に再評価します。</div>';
  }else{
   const lines=HORIZONS.map((h,i)=>{
    const d=results.demand.forecasts[i],s=results.solar.forecasts[i],w=results.wind.forecasts[i];
    const net=d&&s&&w?d.value-s.value-w.value:null;
    return '<tr><td>+'+(h*30)+'分</td><td class="num">'+(d?fmt(d.value,1)+' ±'+fmt(d.margin,1):'—')+'</td><td>'+(d?MODEL_LABELS[d.model]+' / MAE '+fmt(d.mae,1)+' / n='+d.count:'検証不足')+'</td><td class="num">'+(s?fmt(s.value,1)+' ±'+fmt(s.margin,1):'—')+'</td><td class="num">'+(w?fmt(w.value,1)+' ±'+fmt(w.margin,1):'—')+'</td><td class="num">'+(net==null?'—':fmt(net,1))+'</td></tr>';
   }).join('');
   table.innerHTML='<table class="adv-forecast-table"><thead><tr><th>予測時点</th><th class="num">需要（万kW）±過去誤差90%点</th><th>需要モデル・検証誤差</th><th class="num">太陽光</th><th class="num">風力</th><th class="num">推定ネット需要*</th></tr></thead><tbody>'+lines+'</tbody></table><p class="adv-hint">*ネット需要＝需要−太陽光−風力。供給力・連系線制約・予備率の予測ではありません。</p>';
  }
 }
 if(meta){
  const modelText=keys.map(([key,label])=>{
   const valid=results[key].selected.filter(Boolean);
   const mae=valid.length?valid.reduce((s,x)=>s+x.mae,0)/valid.length:null;
   return label+'：'+(valid.length?MODEL_LABELS[valid[0].name]+'等 / 平均MAE '+fmt(mae,2)+' / 検証'+valid.reduce((s,x)=>s+x.count,0)+'件':'検証不足');
  }).join(' ｜ ');
  meta.textContent='対象 '+area+' / 最新実績 '+stamp+' / '+(age==null?'時刻不明':Math.round(age)+'分前')+' / '+modelText+'。誤差幅は過去の時系列外検証における絶対誤差90%点であり、将来の保証区間ではありません。';
 }
 drawForecast({area,results,fresh});
}
function drawForecast(model){
 const canvas=$('advForecastChart');if(!canvas)return;
 const rect=canvas.getBoundingClientRect(),w=Math.max(260,rect.width||600),h=240,dpr=Math.min(2,window.devicePixelRatio||1);
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 if(!model?.fresh){
  ctx.fillStyle='#aab8af';ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillText('データ鮮度または検証サンプル不足のため予測停止',w/2,h/2);return;
 }
 const series=[['demand','需要','#65d99a'],['solar','太陽光','#62c5d8'],['wind','風力','#d8b56b']];
 const all=series.flatMap(([key])=>model.results[key].forecasts.filter(Boolean).map(x=>x.value));
 if(!all.length){ctx.fillStyle='#aab8af';ctx.textAlign='center';ctx.fillText('予測を算出できる項目がありません',w/2,h/2);return;}
 const max=Math.max(...all)*1.12,min=0,left=44,right=15,top=18,bottom=h-30;
 ctx.strokeStyle='rgba(180,200,190,.18)';ctx.fillStyle='#b7c5bc';ctx.font='10px system-ui';
 for(let i=0;i<=4;i++){const y=top+(bottom-top)*i/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();ctx.textAlign='right';ctx.fillText(fmt(max-(max-min)*i/4,0),left-6,y+3);}
 const x=i=>left+(w-right-left)*i/3;
 series.forEach(([key,label,color])=>{
  const fit=model.results[key].forecasts;
  if(!fit.some(Boolean))return;
  ctx.beginPath();let started=false;
  fit.forEach((point,i)=>{if(!point){started=false;return;}const y=bottom-(point.value/max)*(bottom-top);if(!started){ctx.moveTo(x(i),y);started=true;}else ctx.lineTo(x(i),y);});
  ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
  fit.forEach((point,i)=>{if(!point)return;const y=bottom-(point.value/max)*(bottom-top);ctx.beginPath();ctx.arc(x(i),y,3,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();});
 });
 ['+30分','+60分','+90分','+120分'].forEach((label,i)=>{ctx.fillStyle='#b7c5bc';ctx.textAlign='center';ctx.fillText(label,x(i),h-9);});
}
function renderAnomalies(){
 const entries=[];let evaluated=0,insufficient=0,staleGeneration=0;
 const specs=[
  {key:'demand',label:'需要',floor:15,ratio:0.02,source:'power'},
  {key:'solar',label:'太陽光',floor:8,ratio:0.12,source:'generation'},
  {key:'wind',label:'風力',floor:5,ratio:0.15,source:'generation'}
 ];
 AREAS.forEach(area=>{
  specs.forEach(spec=>{
   const rows=spec.source==='generation'?(generationRowsByArea.get(area)||[]):(rowsByArea.get(area)||[]);
   const latest=rows[rows.length-1];
   if(!latest){insufficient++;return;}
   const age=ageMinutes(latest.ts);
   if(age==null||age>120||age< -30){insufficient++;if(spec.source==='generation'&&age!=null&&age>120)staleGeneration++;return;}
   const current=num(latest[spec.key]);
   if(current==null){insufficient++;return;}
   const history=rows.filter(r=>r.ts<latest.ts&&clockOf(r.ts)===clockOf(latest.ts)&&parseJst(r.ts)>=parseJst(latest.ts)-10*86400000)
    .map(r=>num(r[spec.key])).filter(v=>v!=null);
   if(history.length<4){insufficient++;return;}
   evaluated++;
   const base=median(history),mad=median(history.map(v=>Math.abs(v-base)))||0;
   const scale=Math.max(1.4826*mad,Math.abs(base)*0.005,spec.floor);
   const threshold=Math.max(4*scale,Math.abs(base)*spec.ratio,spec.floor*2);
   const deviation=current-base;
   if(Math.abs(deviation)>threshold){
    entries.push({area,label:spec.label,current,base,deviation,pct:base!==0?deviation/Math.abs(base)*100:null,n:history.length,stamp:latest.ts});
   }
  });
 });
 entries.sort((a,b)=>Math.abs(b.deviation)-Math.abs(a.deviation));
 anomalyCache=entries.slice(0,10);
 const summary=$('precisionAnomalySummary'),body=$('precisionAnomalyRows');
 if(summary)summary.innerHTML='<b>検査 '+evaluated+'項目 / 基準不足 '+insufficient+'項目 / 統計的偏差 '+entries.length+'件</b><span>'+(evaluated===0?'鮮度条件または比較履歴を満たすデータがないため、統計判定を保留しています。 ':'')+'需要は data.json、太陽光・風力は日本列島・9エリア需給マップと同じ generation_mix.json を使用。指標ごとの公表時刻を基準に、同じ30分時刻の過去10日間中央値・MADと比較します。'+(staleGeneration?' 発電データは2時間超のため '+Math.ceil(staleGeneration/2)+'エリア分の指標を評価対象外にしました。':'')+' 自然な天候変化も検出対象となるため、故障・需給異常を断定しません。</span>';
 if(body)body.innerHTML=entries.length?entries.slice(0,20).map(x=>'<tr><td>'+esc(x.area)+'</td><td>'+esc(x.label)+'</td><td class="num">'+fmt(x.current,1)+'</td><td class="num">'+fmt(x.base,1)+'</td><td class="num '+(x.deviation>0?'adv-up':'adv-down')+'">'+(x.deviation>0?'+':'')+fmt(x.deviation,1)+' ('+(x.pct==null?'—':fmt(x.pct,1)+'%')+')</td><td>'+x.n+'日分目安</td><td>'+esc(x.stamp)+'</td></tr>').join(''):'<tr><td colspan="7">'+(evaluated?'統計的な大幅偏差は検出されませんでした。':'比較できる鮮度・履歴データが不足しています。')+'</td></tr>';
}
function simValues(){
 const area=$('precisionSimArea')?.value||'東京';
 const base=latestByArea.get(area);
 const dp=Number($('precisionSimDemand')?.value||0),sp=Number($('precisionSimSolar')?.value||0),wp=Number($('precisionSimWind')?.value||0);
 const demand=base?metricValue(base,'demand'):null,solar=base?metricValue(base,'solar'):null,wind=base?metricValue(base,'wind'):null;
 const complete=demand!=null&&solar!=null&&wind!=null;
 const simulatedDemand=demand==null?null:demand*(1+dp/100);
 const simulatedSolar=solar==null?null:Math.max(0,solar*(1+sp/100));
 const simulatedWind=wind==null?null:Math.max(0,wind*(1+wp/100));
 const baseNet=complete?demand-solar-wind:null;
 const nextNet=complete?simulatedDemand-simulatedSolar-simulatedWind:null;
 const labels=[
  ['precisionSimDemandValue',(dp>0?'+':'')+dp+'%'],
  ['precisionSimSolarValue',(sp>0?'+':'')+sp+'%'],
  ['precisionSimWindValue',(wp>0?'+':'')+wp+'%']
 ];
 labels.forEach(([id,v])=>{const el=$(id);if(el)el.textContent=v;});
 const out=$('precisionSimResult');
 const sourceAge=base?ageMinutes(base.ts):null;
 if(out){
  if(!base||sourceAge==null||sourceAge>120||sourceAge< -30){out.innerHTML='<div class="adv-empty">基準となる最新実績が2時間を超えて古いため、シナリオ計算を停止しています。データ更新後に再実行してください。</div>';return;}
  out.innerHTML=base&&complete
   ?'<div class="precision-sim-grid"><div><span>基準ネット需要</span><b>'+fmt(baseNet,1)+' 万kW</b></div><div><span>仮想ネット需要</span><b>'+fmt(nextNet,1)+' 万kW</b></div><div><span>差分</span><b class="'+(nextNet>baseNet?'adv-up':'adv-down')+'">'+(nextNet>baseNet?'+':'')+fmt(nextNet-baseNet,1)+' 万kW</b></div></div><p class="adv-hint">基準時刻：'+esc(base.ts)+' / 需要 '+fmt(demand,1)+'・太陽光 '+fmt(solar,1)+'・風力 '+fmt(wind,1)+' 万kW</p>'
   :'<div class="adv-empty">対象エリアの需要・太陽光・風力が揃っていないため計算できません。</div>';
 }
}
function renderReplay(){
 const area=$('precisionReplayArea')?.value||'東京';
 const records=rowsByArea.get(area)||[];
 const range=$('precisionReplayRange'),meta=$('precisionReplayMeta'),host=$('precisionReplayValues');
 const max=records.length-1;
 if(!range||!host)return;
 range.max=String(Math.max(0,max));
 range.disabled=max<0;
 if(range.dataset.initialized!=='1'){range.value=String(Math.max(0,max));range.dataset.initialized='1';}
 let index=Number(range.value||max);if(index>max)index=max;if(index<0)index=0;
 range.value=String(index);
 const row=records[index];
 if(!row){host.innerHTML='<div class="adv-empty">再生できる履歴データがありません。</div>';if(meta)meta.textContent='履歴なし';return;}
 const cards=[['需要',row.demand],['発電実績',row.generation],['太陽光',row.solar],['風力',row.wind],['連系線',row.tie],['太陽光制御',row.solarCut]];
 host.innerHTML=cards.map(([label,value])=>'<div class="precision-value-card"><span>'+label+'</span><b>'+fmt(num(value),1)+' <small>万kW</small></b></div>').join('');
 if(meta)meta.textContent=area+' / '+row.ts+' / '+(index+1)+' / '+records.length+'コマ。蓄積範囲 '+records[0].ts+' ～ '+records[records.length-1].ts;
}
function stopReplay(){
 if(replayTimer){clearInterval(replayTimer);replayTimer=null;}
 const button=$('precisionReplayPlay');if(button)button.textContent='▶ 再生';
}
function toggleReplay(){
 if(replayTimer){stopReplay();return;}
 const range=$('precisionReplayRange');if(!range)return;
 const button=$('precisionReplayPlay');if(button)button.textContent='Ⅱ 停止';
 if(Number(range.value)>=Number(range.max))range.value='0';
 replayTimer=setInterval(()=>{
  const value=Number(range.value||0),max=Number(range.max||0);
  if(value>=max){stopReplay();return;}
  range.value=String(value+1);renderReplay();
 },650);
}
async function generateAiReport(){
 const button=$('precisionAiReportButton'),host=$('precisionAiReport');
 if(!button||!host)return;
 button.disabled=true;button.textContent='AIレポート生成中…';
 host.textContent='テプコンAIが最新データを確認しています。';
 try{
  const latestRecords=[...latestByArea.values()];
  const shared=window.PGM_DATA||{};
  const rawOccto=shared.occto||{};
  const occtoRecords=Array.isArray(rawOccto.records)?rawOccto.records:[];
  const occtoAreas=Array.isArray(rawOccto.areas)?rawOccto.areas:occtoRecords.map(r=>{
   const demand=num(r.area_demand_mw),reserve=num(r.area_reserve_mw);
   return {area:r.area,targetDate:r.targetDate,time:r.time,demandMW:demand,supplyMW:num(r.area_supply_mw),reserveMW:reserve,reserveRate:demand>0&&reserve!=null?reserve/demand*100:null,blockReserveRate:num(r.wide_reserve_rate)};
  });
  const power={
   updated:powerDataPayload?.updated||'',
   records:latestRecords,
   areaStatus:Array.isArray(powerDataPayload?.areaStatus)?powerDataPayload.areaStatus:[]
  };
  const occto={
   updated:rawOccto.updated||'',
   sourceDataUpdated:rawOccto.sourceDataUpdated||'',
   selectedAt:rawOccto.selectedAt||'',
   defaultTargetDate:rawOccto.defaultTargetDate||'',
   areas:occtoAreas,
   blocks:Array.isArray(rawOccto.blocks)?rawOccto.blocks:[]
  };
  const context={
   sourceStamp:'precision-'+Date.now(),
   power:power,occto:occto,
   imbalanceIndex:shared.imbalanceIndex||{},
   solar:shared.solar||{},
   month:shared.imbalanceMonth||{}
  };
  const anomalyText=anomalyCache.length
   ?anomalyCache.slice(0,5).map(x=>x.area+' '+x.label+' '+fmt(x.current,1)+'（基準 '+fmt(x.base,1)+'、偏差 '+(x.deviation>0?'+':'')+fmt(x.deviation,1)+'）').join(' / ')
   :'統計的な大幅偏差は検出されていない、または比較基準不足';
  let forecastText='短時間予測は未評価';
  if(forecastCache){
   forecastText=Object.keys(forecastCache.results).map(key=>{
    const valid=forecastCache.results[key].selected.filter(Boolean);
    return key+': '+(valid.length?valid.map(x=>MODEL_LABELS[x.name]+' MAE '+fmt(x.mae,2)+' n='+x.count).join(', '):'検証不足');
   }).join(' / ');
  }
  const message='最新の電力監視データについて総合レポートを作成してください。確認できる事実、注意候補、データ鮮度・欠損、追加確認事項に分け、エリア・対象時刻・単位を示してください。異なる時刻の値を同時点として混ぜず、需要・発電実績を供給力と扱わず、数値や将来予測を創作しないでください。サイト内統計検知：'+anomalyText+'。短時間予測の過去検証：'+forecastText+'。';
  const gateway=String(window.PGM_UPDATE_GATEWAY_URL||'https://eit-manual-update.1442853592fan.workers.dev').trim().replace(/\/$/,'');
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),35000);
  let response;
  try{
   response=await fetch(gateway+'/tepcon-chat',{
    method:'POST',mode:'cors',credentials:'omit',cache:'no-store',signal:controller.signal,
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message:message,history:[],data:context})
   });
  }finally{clearTimeout(timeout);}
  let payload={};try{payload=await response.json();}catch(_){}
  if(!response.ok||!payload.reply)throw new Error(payload.message||('AI応答エラー（HTTP '+response.status+'）'));
  host.textContent=payload.reply;
 }catch(error){
  host.textContent='AIレポートを生成できませんでした：'+String(error?.message||error)+'。テプコンAIのWorker・AI Binding・レート制限KVの設定と通信状態を確認してください。';
 }finally{
  button.disabled=false;button.textContent='テプコンAIで総合レポートを生成';
 }
}
function renderAll(){
 if(!powerRows.length){
  const host=$('precisionAnomalyRows');if(host)host.innerHTML='<tr><td colspan="7">需給履歴を読み込めませんでした。</td></tr>';
  return;
 }
 renderForecast();renderAnomalies();simValues();renderReplay();
}
async function refresh(force=false){
 if(loading)return;
 await loadData(force);
 renderAll();
}
function init(){
 if(!$('advanced-monitor'))return;
 const areaOptions=AREAS.map(a=>'<option value="'+esc(a)+'">'+esc(a)+'</option>').join('');
 ['precisionSimArea','precisionReplayArea'].forEach(id=>{const el=$(id);if(el)el.innerHTML=areaOptions;});
 if($('precisionSimArea'))$('precisionSimArea').value='東京';
 if($('precisionReplayArea'))$('precisionReplayArea').value='東京';
 $('precisionSimArea')?.addEventListener('change',simValues);
 ['precisionSimDemand','precisionSimSolar','precisionSimWind'].forEach(id=>$(id)?.addEventListener('input',simValues));
 $('precisionReplayArea')?.addEventListener('change',()=>{stopReplay();renderReplay();});
 $('precisionReplayRange')?.addEventListener('input',()=>{stopReplay();renderReplay();});
 $('precisionReplayPlay')?.addEventListener('click',toggleReplay);
 $('precisionAiReportButton')?.addEventListener('click',generateAiReport);
 $('advForecastArea')?.addEventListener('change',renderForecast);
 $('advRefresh')?.addEventListener('click',()=>setTimeout(()=>refresh(true),1200));
 $('mainTabs')?.addEventListener('click',event=>{
  if(event.target.closest('.tab[data-view="advanced-monitor"]'))setTimeout(()=>refresh(false),800);
 });
 const target=$('advLastRefresh');
 if(target&&typeof MutationObserver!=='undefined'){
  let timer=null;
  new MutationObserver(()=>{
   if(timer)clearTimeout(timer);
   timer=setTimeout(()=>{if($('advanced-monitor')?.classList.contains('active'))refresh(true);},900);
  }).observe(target,{childList:true,subtree:true,characterData:true});
 }
 setInterval(()=>{
  if(document.visibilityState==='visible'&&$('advanced-monitor')?.classList.contains('active')&&Date.now()-loadedAt>4*60*1000)refresh(true);
 },60000);
 if($('advanced-monitor')?.classList.contains('active'))refresh(false);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.PGM_PRECISION_ANALYTICS={refresh:()=>refresh(true)};
})();