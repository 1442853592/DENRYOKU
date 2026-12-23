/* PGM National Command Center — live regional map, briefing, replay and anomaly radar. */
(() => {
'use strict';
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const POS={'北海道':[76,8],'東北':[67,28],'北陸':[42,42],'中部':[57,54],'東京':[72,62],'関西':[37,65],'中国':[19,68],'四国':[35,82],'九州':[13,86]};
const $=id=>document.getElementById(id);
const fmt=(v,d=1)=>v==null||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('ja-JP',{minimumFractionDigits:d,maximumFractionDigits:d});
const text=v=>String(v==null?'':v);
const safeArray=v=>Array.isArray(v)?v:[];
const escapeHtml=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={root:null,selectedArea:'東京',replay:false,replayIndex:0,timeline:[],timelineMap:new Map(),playing:false,timer:null,syncing:false,aiBusy:false,lastAiAt:0,lastSignature:'',latestMap:new Map(),reserveMap:new Map(),statusMap:new Map(),events:[],selectedSnapshot:null};
function shared(){try{return window.PGM_DATA||{}}catch(_){return {}}}
function dataSignature(d){const p=d.power||{},o=d.occto||{},s=d.solar||{},i=d.imbalanceIndex||{},m=d.imbalanceMonth||{};return [p.updated,(p.records||[]).length,o.updated,o.sourceDataUpdated,o.selectedAt,s.updated,i.updated,m.month,m.updated].join('|')}
function parseJst(stamp){const m=text(stamp).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);return m?Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]-9,+m[5]):NaN}
function stampJst(ms){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));const get=k=>parts.find(p=>p.type===k)?.value||'00';return get('year')+'-'+get('month')+'-'+get('day')+' '+get('hour')+':'+get('minute')}
function shortStamp(stamp){return text(stamp).replace(/^(\d{4})-(\d{2})-(\d{2})\s+/,'$2/$3 ')}
function nowJst(){return new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())}
function latestByArea(rows){const map=new Map();safeArray(rows).forEach(row=>{if(!row||!AREAS.includes(row.area)||!row.ts)return;const old=map.get(row.area);if(!old||String(row.ts)>String(old.ts))map.set(row.area,row)});return map}
function buildTimeline(rows){const map=new Map();safeArray(rows).forEach(row=>{if(!row||!AREAS.includes(row.area)||!row.ts)return;let group=map.get(String(row.ts));if(!group){group=new Map();map.set(String(row.ts),group)}group.set(row.area,row)});const points=[...map.keys()].sort();state.timeline=points;state.timelineMap=map;state.replayIndex=Math.max(0,Math.min(state.replayIndex,points.length-1));return points}
function reserveSnapshot(occto,overrideStamp){
 const map=new Map(),records=safeArray(occto?.records);
 if(overrideStamp){
  const date=overrideStamp.slice(0,10),time=overrideStamp.slice(11,16);
  records.filter(r=>r.targetDate===date&&String(r.time||'').padStart(5,'0')===time&&AREAS.includes(r.area)).forEach(r=>{const demand=Number(r.area_demand_mw),reserve=Number(r.area_reserve_mw);if(demand>0&&Number.isFinite(reserve))map.set(r.area,{area:r.area,rate:reserve/demand*100,time:r.time,targetDate:r.targetDate,blockRate:Number(r.wide_reserve_rate),source:'OCCTO'})});
  return map;
 }
 safeArray(occto?.areas).forEach(r=>{const rawRate=r.reserveRate,rate=Number(rawRate);if(AREAS.includes(r.area)&&rawRate!=null&&rawRate!==''&&Number.isFinite(rate))map.set(r.area,{area:r.area,rate,time:r.time||r.ts||'',targetDate:r.targetDate||'',blockRate:Number(r.blockReserveRate),source:'OCCTO'})});
 if(map.size)return map;
 const target=String(occto?.defaultTargetDate||''),now=new Date(),limit=now.getHours()*60+now.getMinutes()+30;
 const rows=records.filter(r=>r.targetDate===target&&AREAS.includes(r.area));
 const parseTime=t=>{const p=String(t||'').split(':').map(Number);return (p[0]||0)*60+(p[1]||0)};
 const latest=new Map();
 rows.forEach(r=>{const t=parseTime(r.time);if(t>limit)return;const demand=Number(r.area_demand_mw),reserve=Number(r.area_reserve_mw);if(!(demand>0)||!Number.isFinite(reserve))return;const old=latest.get(r.area);if(!old||t>old.t)latest.set(r.area,{t,row:r})});
 latest.forEach(({row})=>{const demand=Number(row.area_demand_mw),reserve=Number(row.area_reserve_mw);map.set(row.area,{area:row.area,rate:reserve/demand*100,time:row.time,targetDate:row.targetDate,blockRate:Number(row.wide_reserve_rate),source:'OCCTO'})});
 return map;
}
function currentSnapshot(){const d=shared(),power=d.power||{},occto=d.occto||{};const latest=latestByArea(power.records);state.latestMap=latest;state.statusMap=new Map(safeArray(power.areaStatus).map(x=>[x.area,x]));state.reserveMap=reserveSnapshot(occto);return {d,power,occto,solar:d.solar||{},imbalance:d.imbalanceMonth||{},index:d.imbalanceIndex||{},latest}}
function areaStatusLabel(status){if(status==='error')return ['取得エラー','bad'];if(status==='stale')return ['更新遅延','warn'];if(status==='fallback')return ['前回値','warn'];if(status==='partial')return ['一部欠損','warn'];if(status==='ok')return ['正常','good'];return ['状態不明','neutral']}
function buildEvents(snapshot){
 const power=snapshot.power,solar=snapshot.solar,imbalance=snapshot.imbalance,latest=snapshot.latest,events=[];
 [...state.reserveMap.values()].sort((a,b)=>a.rate-b.rate).forEach(row=>{if(row.rate<3)events.push({level:'critical',area:row.area,title:'エリア予備率が低水準',detail:fmt(row.rate,2)+'% / '+row.targetDate+' '+row.time,source:'OCCTO・エリア別予備率'});else if(row.rate<5)events.push({level:'warning',area:row.area,title:'エリア予備率に注意',detail:fmt(row.rate,2)+'% / '+row.targetDate+' '+row.time,source:'OCCTO・エリア別予備率'})});
 const byStamp=new Map();safeArray(power.records).forEach(row=>{if(!row||!AREAS.includes(row.area)||!row.ts)return;if(!byStamp.has(row.area))byStamp.set(row.area,new Map());byStamp.get(row.area).set(String(row.ts),row)});
 latest.forEach((row,area)=>{const ms=parseJst(row.ts);if(!Number.isFinite(ms))return;const previous=byStamp.get(area)?.get(stampJst(ms-30*60000));const before=Number(previous?.demand),current=Number(row.demand);if(previous&&before>0&&Number.isFinite(current)){const delta=(current-before)/before*100;if(Math.abs(delta)>=15)events.push({level:'warning',area,title:'30分需要変動の候補',detail:(delta>0?'+':'')+fmt(delta,1)+'%（'+fmt(before,1)+' → '+fmt(current,1)+' 万kW）',source:'需給実績・前コマ比較'})}});
 const priceRows=safeArray(imbalance.records);
 if(priceRows.length){const latestDate=priceRows.reduce((v,r)=>String(r.date)>v?String(r.date):v,'');const byArea=new Map();priceRows.filter(r=>r.date===latestDate).forEach(r=>{const old=byArea.get(r.area);if(!old||Number(r.period)>Number(old.period))byArea.set(r.area,r)});byArea.forEach((row,area)=>{const price=Math.max(Number(row.shortage)||0,Number(row.surplus)||0);if(price>=100)events.push({level:'critical',area,title:'インバランス価格が高水準',detail:fmt(price,2)+' 円/kWh / '+row.date+' 第'+row.period+'コマ',source:'インバランス月別データ'});else if(price>=50)events.push({level:'warning',area,title:'インバランス価格を確認',detail:fmt(price,2)+' 円/kWh / '+row.date+' 第'+row.period+'コマ',source:'インバランス月別データ'})})}
 const statuses=safeArray(power.areaStatus),errors=statuses.filter(x=>x.status==='error'||x.fetchState==='error'),stale=statuses.filter(x=>['stale','fallback','partial'].includes(String(x.status||'')));
 if(errors.length)events.push({level:'warning',area:'全国',title:'需給データの取得エラー',detail:errors.length+'エリア：'+errors.map(x=>x.area).join('・'),source:'エリア別データ健全性'});
 if(stale.length)events.push({level:'info',area:'全国',title:'需給実績の公表・更新遅延',detail:stale.length+'エリア：'+stale.map(x=>x.area).join('・'),source:'エリア別データ健全性'});
 const coverage=AREAS.filter(area=>!latest.has(area));if(coverage.length)events.push({level:'warning',area:'全国',title:'需給実績の未取得エリア',detail:coverage.join('・'),source:'data.json・収録状況'});
 const solarAreas=safeArray(solar.areas),instructions=solarAreas.filter(x=>x.today?.kind==='instruction'),possible=solarAreas.filter(x=>x.today?.kind==='possible');
 if(instructions.length)events.push({level:'warning',area:instructions.map(x=>x.area).join('・'),title:'出力制御の指示見通し',detail:instructions.map(x=>x.area+': '+(x.today.label||x.today.status||'指示')).join(' / '),source:'太陽光出力制御見通し（予測・実績ではありません）'});
 if(possible.length)events.push({level:'info',area:possible.map(x=>x.area).join('・'),title:'出力制御の可能性表示',detail:possible.map(x=>x.area).join('・'),source:'太陽光出力制御見通し'});
 const order={critical:0,warning:1,info:2};return events.sort((a,b)=>order[a.level]-order[b.level]).slice(0,18);
}
function renderMetrics(snapshot){
 const rows=[...snapshot.latest.values()],stamps=[...new Set(rows.map(x=>x.ts))],common=stamps.filter(stamp=>rows.filter(x=>x.ts===stamp).length===AREAS.length).sort().pop(),commonRows=common?rows.filter(x=>x.ts===common):[],demand=commonRows.length===9?commonRows.reduce((sum,r)=>sum+(Number(r.demand)||0),0):null;
 const minReserve=[...state.reserveMap.values()].sort((a,b)=>a.rate-b.rate)[0];
 $('pgmMetricDemand').textContent=demand==null?'—':fmt(demand,1);$('pgmMetricDemandNote').textContent=common?'9エリア同一時刻 '+shortStamp(common):'9エリア共通時刻のデータなし';
 $('pgmMetricReserve').textContent=minReserve?fmt(minReserve.rate,2)+'%':'—';$('pgmMetricReserveNote').textContent=minReserve?'最小：'+minReserve.area+' / '+minReserve.targetDate+' '+minReserve.time:'OCCTOデータを同期してください';
 const critical=state.events.filter(e=>e.level==='critical').length,warning=state.events.filter(e=>e.level==='warning').length;
 $('pgmMetricEvents').textContent=String(critical+warning);$('pgmMetricEventsNote').textContent='重大候補 '+critical+' / 注意候補 '+warning+'（独自監視ルール）';
 $('pgmMetricUpdated').textContent=(snapshot.power.updated||'更新時刻不明').replace('T',' ').replace('+09:00',' JST');$('pgmMetricUpdatedNote').textContent=rows.length+' / 9エリアの最新需給実績';
}
function statusForArea(area,row,reserve){if(reserve&&reserve.rate<3)return 'bad';if(reserve&&reserve.rate<5)return 'warn';const status=state.statusMap.get(area)?.status;if(status==='error')return 'bad';if(status==='stale'||status==='fallback'||status==='partial')return 'warn';return row?'good':'neutral'}
function renderMap(snapshot){
 const host=$('pgmMapPins');if(!host)return;
 const viewMap=state.replay?state.timelineMap.get(state.timeline[state.replayIndex])||new Map():snapshot.latest;state.selectedSnapshot=viewMap;
 const replayReserve=state.replay?reserveSnapshot(snapshot.occto,state.timeline[state.replayIndex]):state.reserveMap;
 host.innerHTML=AREAS.map(area=>{const row=viewMap.get(area),reserve=replayReserve.get(area),cls=statusForArea(area,row,reserve),demand=row?fmt(row.demand,0):'—',generation=row?fmt(row.generation,0):'—',rate=reserve?fmt(reserve.rate,1)+'%':'予備率 —',pos=POS[area]||[50,50];return '<button type="button" class="pgm-map-pin '+cls+(area===state.selectedArea?' is-selected':'')+'" data-area="'+area+'" style="left:'+pos[0]+'%;top:'+pos[1]+'%" aria-label="'+area+'、需要 '+demand+'、発電実績 '+generation+'、'+rate+'"><span class="pgm-map-area">'+area+'</span><strong>'+demand+' <small>万kW</small></strong><span class="pgm-map-meta">'+rate+'</span></button>'}).join('');
 renderAreaDetail(snapshot,viewMap,replayReserve);
 $('pgmMapTimestamp').textContent=state.replay?'再生中 · '+state.timeline[state.replayIndex]:('需給実績 '+(snapshot.power.updated||'更新時刻不明')+' / OCCTO '+(snapshot.occto.selectedAt||'未取得'));
}
function renderAreaDetail(snapshot,viewMap,reserveMap){
 const row=viewMap.get(state.selectedArea),reserve=reserveMap.get(state.selectedArea),status=state.statusMap.get(state.selectedArea),solar=(Number(row?.solar)||0)+(Number(row?.wind)||0),ratio=Number(row?.generation)>0?solar/Number(row.generation)*100:null,st=areaStatusLabel(status?.status);
 $('pgmDetailArea').textContent=state.selectedArea;$('pgmDetailDemand').textContent=row?fmt(row.demand,1)+' 万kW':'—';$('pgmDetailGeneration').textContent=row?fmt(row.generation,1)+' 万kW':'—';$('pgmDetailRenewable').textContent=ratio==null?'—':fmt(ratio,1)+'%';$('pgmDetailReserve').textContent=reserve?fmt(reserve.rate,2)+'%':'—';
 $('pgmDetailTimestamp').textContent=row?row.ts:(state.replay?'この時刻のデータなし':'未取得');$('pgmDetailStatus').textContent=state.replay?'履歴表示':st[0];$('pgmDetailStatus').className='pgm-cc-status '+(state.replay?'neutral':st[1]);
 $('pgmDetailReserveNote').textContent=reserve?'OCCTO '+reserve.targetDate+' '+reserve.time+(Number.isFinite(reserve.blockRate)?' / 広域ブロック '+fmt(reserve.blockRate,2)+'%':''):'同一対象時刻のOCCTO予備率はありません';
 $('pgmDetailSource').textContent=state.replay?'過去需給実績のみ。OCCTOは日時が完全一致するデータがある場合だけ表示します。':'需給実績とOCCTO公表データを別々に表示。発電実績から供給力・予備率は推定しません。';
}
function renderBriefing(snapshot){
 const reserve=[...state.reserveMap.values()].sort((a,b)=>a.rate-b.rate),critical=state.events.filter(e=>e.level==='critical').length,warning=state.events.filter(e=>e.level==='warning').length,stale=safeArray(snapshot.power.areaStatus).filter(x=>['stale','fallback','partial','error'].includes(x.status)),latestStamp=[...snapshot.latest.values()].map(x=>x.ts).sort().pop()||'需給実績なし';
 let lines=[];if(reserve.length){const min=reserve[0],max=reserve[reserve.length-1];lines.push('OCCTOエリア別予備率：最小 '+min.area+' '+fmt(min.rate,2)+'%（'+min.targetDate+' '+min.time+'）。最大 '+max.area+' '+fmt(max.rate,2)+'%。')}else lines.push('OCCTO予備率：未取得。広域予備率タブまたはデータ同期で確認してください。');
 lines.push('需給実績：'+snapshot.latest.size+'/9エリア。最新掲載時刻 '+latestStamp+'。');lines.push('データ鮮度：更新遅延・取得注意 '+stale.length+'エリア。取得時刻と対象時刻を分けて確認してください。');
 const solar=state.events.filter(e=>e.source&&e.source.includes('太陽光出力'));if(solar.length)lines.push('再エネ出力制御見通し：'+solar.length+'件の注目情報。見通しは実績値ではありません。');
 lines.push('監視候補：重大 '+critical+'件 / 注意 '+warning+'件。しきい値・30分比較に基づく独自の参考検知です。');
 $('pgmBriefingLocal').textContent=lines.join('\n');$('pgmBriefingMeta').textContent='ローカル自動照合 · '+nowJst()+' JST · AIモデル未実行';
}
function renderRadar(){
 const events=state.events,critical=events.filter(x=>x.level==='critical').length,warning=events.filter(x=>x.level==='warning').length,info=events.filter(x=>x.level==='info').length;
 $('pgmRadarCount').textContent=events.length+' EVENTS';$('pgmRadarSummary').innerHTML='<span class="critical">'+critical+' 重大候補</span><span class="warning">'+warning+' 注意候補</span><span class="info">'+info+' 情報</span>';
 $('pgmRadarDots').innerHTML=events.slice(0,12).map((event,i)=>{const angle=(i*137.5-90)*Math.PI/180,r=18+(i%3)*13,x=50+Math.cos(angle)*r,y=50+Math.sin(angle)*r;return '<i class="pgm-radar-dot '+event.level+'" style="left:'+x+'%;top:'+y+'%" title="'+escapeHtml(event.title)+'"></i>'}).join('');
 $('pgmRadarList').innerHTML=events.length?events.slice(0,8).map(e=>'<li class="'+e.level+'"><span class="pgm-event-level">'+(e.level==='critical'?'重大候補':e.level==='warning'?'注意':'情報')+'</span><div><b>'+escapeHtml(e.title)+'</b><small>'+escapeHtml(e.area)+' · '+escapeHtml(e.detail)+'</small><em>'+escapeHtml(e.source)+'</em></div></li>').join(''):'<li class="pgm-event-empty">現在、設定した監視ルールに該当する候補はありません。データ未取得の項目は別途確認してください。</li>';
}
function drawHistory(){
 const canvas=$('pgmHistoryCanvas');if(!canvas)return;const rect=canvas.getBoundingClientRect(),w=Math.max(260,rect.width),h=Math.max(120,rect.height),dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const values=state.timeline.map(stamp=>{const map=state.timelineMap.get(stamp)||new Map();if(map.size!==9)return null;return [...map.values()].reduce((sum,row)=>sum+(Number(row.demand)||0),0)}),valid=values.filter(Number.isFinite);
 if(valid.length<2){ctx.fillStyle=getComputedStyle(state.root).getPropertyValue('--muted')||'#9aacbd';ctx.fillText('共通時刻の全国需要データが不足しています',12,30);return}
 const min=Math.min(...valid),max=Math.max(...valid),range=Math.max(1,max-min),pad={l:12,r:12,t:12,b:20},x=i=>pad.l+(w-pad.l-pad.r)*i/(values.length-1),y=v=>pad.t+(h-pad.t-pad.b)*(1-(v-min)/range);
 ctx.strokeStyle='rgba(150,170,190,.18)';ctx.lineWidth=1;for(let n=0;n<4;n++){const yy=pad.t+(h-pad.t-pad.b)*n/3;ctx.beginPath();ctx.moveTo(pad.l,yy);ctx.lineTo(w-pad.r,yy);ctx.stroke()}
 const accent=getComputedStyle(state.root).getPropertyValue('--cyan').trim()||'#8ed8b4';ctx.beginPath();let started=false;values.forEach((v,i)=>{if(v==null||!Number.isFinite(v)){started=false;return}if(!started){ctx.moveTo(x(i),y(v));started=true}else ctx.lineTo(x(i),y(v))});ctx.strokeStyle=accent;ctx.lineWidth=2.2;ctx.stroke();
 const idx=state.replay?state.replayIndex:values.length-1;if(values[idx]!=null){ctx.beginPath();ctx.arc(x(idx),y(values[idx]),4.5,0,Math.PI*2);ctx.fillStyle=accent;ctx.fill();ctx.strokeStyle='#07110d';ctx.lineWidth=2;ctx.stroke()}
 ctx.fillStyle=getComputedStyle(state.root).getPropertyValue('--muted')||'#9aacbd';ctx.font='10px system-ui';ctx.textAlign='left';ctx.fillText(shortStamp(state.timeline[0]||''),pad.l,h-4);ctx.textAlign='right';ctx.fillText(shortStamp(state.timeline[state.timeline.length-1]||''),w-pad.r,h-4);
 $('pgmHistoryValue').textContent=values[idx]==null?'全国同一時刻値なし':fmt(values[idx],1)+' 万kW';
}
function renderTimeline(){
 const slider=$('pgmReplaySlider'),points=state.timeline;if(!points.length){slider.disabled=true;slider.max=0;slider.value=0;$('pgmReplayTime').textContent='履歴データなし';$('pgmReplayRange').textContent='需給実績の履歴がありません';return}
 slider.disabled=points.length<2;slider.max=String(points.length-1);if(!state.replay)state.replayIndex=points.length-1;slider.value=String(state.replayIndex);
 $('pgmReplayTime').textContent=points[state.replayIndex]||'—';$('pgmReplayRange').textContent=shortStamp(points[0])+' 〜 '+shortStamp(points[points.length-1])+' / '+points.length+'時刻 / 30分単位の記録';
 $('pgmReplayState').textContent=state.playing?'再生中':state.replay?'履歴を選択中':'最新表示';$('pgmReplayLive').disabled=!state.replay;$('pgmReplayBack').disabled=!points.length||state.replayIndex<=0;$('pgmReplayNext').disabled=!points.length||state.replayIndex>=points.length-1;drawHistory();
}
function render(snapshot){
 state.events=buildEvents(snapshot);renderMetrics(snapshot);renderMap(snapshot);renderBriefing(snapshot);renderRadar();renderTimeline();
 $('pgmCommandLastUpdated').textContent='最終照合 '+nowJst()+' JST';$('pgmCommandDeck').dataset.severity=state.events.some(x=>x.level==='critical')?'critical':state.events.some(x=>x.level==='warning')?'warning':'normal';
}
function refresh(){if(!state.root||document.visibilityState==='hidden')return;const snap=currentSnapshot(),sig=dataSignature(snap.d);if(sig===state.lastSignature)return;state.lastSignature=sig;buildTimeline(safeArray(snap.power.records));render(snap)}
function stopPlayback(){state.playing=false;if(state.timer){clearInterval(state.timer);state.timer=null}const btn=$('pgmReplayPlay');if(btn)btn.textContent='▶ 再生';const label=$('pgmReplayState');if(label)label.textContent=state.replay?'履歴を選択中':'最新表示'}
function startPlayback(){if(state.timeline.length<2)return;stopPlayback();state.replay=true;state.playing=true;$('pgmReplayPlay').textContent='Ⅱ 停止';const tick=()=>{if(state.replayIndex>=state.timeline.length-1){stopPlayback();return}state.replayIndex++;render(currentSnapshot())};const speed=Number($('pgmReplaySpeed')?.value||1);state.timer=setInterval(tick,Math.max(180,900/speed));render(currentSnapshot())}
function updateReplay(index){stopPlayback();state.replay=true;state.replayIndex=Math.max(0,Math.min(state.timeline.length-1,Number(index)||0));render(currentSnapshot())}
function jumpTab(id){const button=document.querySelector('#mainTabs .tab[data-view="'+id+'"]');if(button)button.click()}
function renderAreaSelection(){const select=$('areaSelect');if(select&&[...select.options].some(o=>o.value===state.selectedArea))select.value=state.selectedArea}
async function syncData(){
 if(state.syncing)return;state.syncing=true;const button=$('pgmCommandSync'),note=$('pgmSyncStatus');button.disabled=true;button.textContent='同期中…';note.textContent='需給・OCCTO・太陽光・価格の各データ取得を確認しています。';
 try{const hooks=window.PGM_RECOVERY_HOOKS||{},jobs=[];if(typeof hooks.power==='function')jobs.push(hooks.power());if(typeof hooks.occto02==='function')jobs.push(hooks.occto02());if(typeof hooks.solar==='function')jobs.push(hooks.solar());if(typeof hooks.imbalance==='function')jobs.push(hooks.imbalance());if(!jobs.length)throw new Error('既存のデータ取得フックが見つかりません');const results=await Promise.allSettled(jobs);const failed=results.filter(x=>x.status==='rejected');state.lastSignature='';refresh();note.textContent=failed.length?'一部未取得 '+failed.length+'件。各元タブの状態も確認してください。':'データ同期要求が完了しました。公表元の更新遅延はそのまま表示します。'}
 catch(error){note.textContent='同期に失敗しました：'+error.message}
 finally{state.syncing=false;button.disabled=false;button.textContent='↻ データ同期'}
}
async function runAiBriefing(){
 if(state.aiBusy)return;
 const now=Date.now();
 if(now-state.lastAiAt<27000){$('pgmBriefingMeta').textContent='AI連続実行を防ぐため27秒以上間隔を空けてください。';return}
 const snap=currentSnapshot();
 state.events=buildEvents(snap);
 const powerRows=[...snap.latest.values()].map(r=>({area:r.area,ts:r.ts,demand:r.demand,supply:r.supply,generation:r.generation,solar:r.solar,wind:r.wind}));
 const priceRows=safeArray(snap.imbalance.records);
 const latestPriceDate=priceRows.reduce((latest,row)=>String(row.date||'')>latest?String(row.date||''):latest,'');
 const latestPrices=new Map();
 priceRows.filter(row=>row.date===latestPriceDate).forEach(row=>{
  const old=latestPrices.get(row.area);
  if(!old||Number(row.period)>Number(old.period))latestPrices.set(row.area,row);
 });
 const context={
  sourceStamp:new Date().toISOString(),
  power:{
   updated:snap.power.updated,
   records:powerRows,
   areaStatus:safeArray(snap.power.areaStatus).map(x=>({area:x.area,status:x.status,latest:x.latest,warning:String(x.warning||'').slice(0,80),fetchState:x.fetchState}))
  },
  occto:{
   updated:snap.occto.updated,
   sourceDataUpdated:snap.occto.sourceDataUpdated,
   selectedAt:snap.occto.selectedAt,
   defaultTargetDate:snap.occto.defaultTargetDate,
   areas:safeArray(snap.occto.areas).map(x=>({area:x.area,targetDate:x.targetDate,time:x.time,demandMW:x.demandMW,supplyMW:x.supplyMW,reserveMW:x.reserveMW,reserveRate:x.reserveRate,blockReserveRate:x.blockReserveRate})),
   blocks:safeArray(snap.occto.blocks).slice(0,3).map(x=>({label:x.label,ts:x.ts,reserveRate:x.reserveRate,usageRate:x.usageRate}))
  },
  imbalanceIndex:{updated:snap.index.updated},
  month:{
   month:snap.imbalance.month,
   updated:snap.imbalance.updated,
   records:[...latestPrices.values()].slice(0,10).map(x=>({area:x.area,date:x.date,period:x.period,shortage:x.shortage,surplus:x.surplus}))
  },
  solar:{
   updated:snap.solar.updated,
   areas:safeArray(snap.solar.areas).map(x=>({area:x.area,sourceUpdated:x.sourceUpdated,fetchStatus:x.fetchStatus,today:{label:x.today?.label||''},tomorrow:{label:x.tomorrow?.label||''},dayAfterTomorrow:{label:x.dayAfterTomorrow?.label||''}}))
  }
 };
 const prompt=[
  '全国電力需給の運用ブリーフィングを作成してください。',
  '確認事実・監視上の注意・追加確認事項を分け、日本語で具体的にまとめてください。',
  '対象エリア・対象日時・単位・データ更新時刻を明記できる範囲で示してください。',
  '発電実績を供給力とみなさず、需要との差から予備率を推定しない。予備率はOCCTO公表値のみ使用。',
  '太陽光出力制御は見通しであり実績ではない。更新遅延や欠損は需給リスクと区別する。',
  '独自の異常候補は公式警報ではない。根拠のない原因・数値・運用判断を作らない。'
 ].join('\n');
 state.aiBusy=true;state.lastAiAt=now;
 const button=$('pgmBriefingAI');button.disabled=true;button.textContent='AI分析中…';
 $('pgmBriefingMeta').textContent='Workers AIへ照会中。既存のTEPCON AIゲートウェイを利用しています。';
 try{
  const gateway=String(window.PGM_UPDATE_GATEWAY_URL||'https://eit-manual-update.1442853592fan.workers.dev').trim().replace(/\/$/,'');
  const body=JSON.stringify({message:prompt,history:[],data:context});
  if(new TextEncoder().encode(body).length>13500)throw new Error('AIへ渡すデータが大きすぎます。対象月・データを確認してください。');
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),35000);
  let response;
  try{response=await fetch(gateway+'/tepcon-chat',{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json'},body})}
  finally{clearTimeout(timeout)}
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||!payload.reply)throw new Error(payload.message||('HTTP '+response.status));
  $('pgmBriefingLocal').textContent=payload.reply;
  $('pgmBriefingMeta').textContent='Workers AI · '+(payload.model||'TEPCON AI')+' · '+nowJst()+' JST';
 }catch(error){
  $('pgmBriefingMeta').textContent=(error.name==='AbortError'?'AI応答がタイムアウトしました。':'AI接続を確認できません：'+error.message)+' / ローカル自動照合は引き続き利用できます。';
 }finally{
  state.aiBusy=false;button.disabled=false;button.textContent='✦ AIブリーフィングを生成';
 }
}
function enterScreenMode(){const deck=$('pgmCommandDeck');if(deck.requestFullscreen)deck.requestFullscreen().catch(()=>{document.body.classList.add('pgm-command-fallback');updateScreenButton()});else{document.body.classList.add('pgm-command-fallback');updateScreenButton()}}
function exitScreenMode(){if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen().catch(()=>{});document.body.classList.remove('pgm-command-fallback')}
function updateScreenButton(){const full=!!document.fullscreenElement||document.body.classList.contains('pgm-command-fallback');document.body.classList.toggle('pgm-command-fullscreen',!!document.fullscreenElement&&document.fullscreenElement.id==='pgmCommandDeck');if($('pgmScreenMode'))$('pgmScreenMode').textContent=full?'⤢ 通常画面へ':'⛶ 大型スクリーン'}
function mount(){
 const overview=$('overview');if(!overview||$('pgmCommandDeck'))return;
 const root=document.createElement('section');root.id='pgmCommandDeck';root.className='pgm-command-deck';root.setAttribute('aria-label','全国統合電力需給管制センター');
 root.innerHTML=[
 '<div class="pgm-cc-head"><div class="pgm-cc-brand"><span class="pgm-cc-mark">PG</span><div><span class="pgm-cc-kicker">NATIONAL POWER GRID · COMMAND CENTER</span><h2>全国統合管制センター</h2><p>9エリアの需給・予備率・データ健全性を横断監視</p></div></div><div class="pgm-cc-actions"><span class="pgm-cc-live"><i></i> LIVE DATA LINK</span><button type="button" id="pgmCommandSync">↻ データ同期</button><button type="button" id="pgmBriefingAI" class="primary">✦ AIブリーフィングを生成</button><button type="button" id="pgmScreenMode">⛶ 大型スクリーン</button></div></div>',
 '<div class="pgm-cc-metrics"><article><span>全国需要（9エリア同時刻）</span><b id="pgmMetricDemand">—</b><small id="pgmMetricDemandNote">共通時刻を確認中</small></article><article><span>OCCTO エリア別・最低予備率</span><b id="pgmMetricReserve">—</b><small id="pgmMetricReserveNote">OCCTOデータ未同期</small></article><article><span>異常・注意候補</span><b id="pgmMetricEvents">—</b><small id="pgmMetricEventsNote">独自監視ルール</small></article><article><span>需給データセット更新</span><b id="pgmMetricUpdated">—</b><small id="pgmMetricUpdatedNote">対象時刻とは異なります</small></article></div>',
 '<div class="pgm-cc-main-grid"><section class="pgm-cc-panel pgm-map-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">REGIONAL SYSTEM MAP</span><h3>全国9エリア・系統マップ</h3><p>エリアを選択すると需給・予備率・更新状態を表示します。</p></div><span class="pgm-cc-tag" id="pgmMapTimestamp">データ照合中</span></div>',
 '<div class="pgm-map-plot"><svg class="pgm-japan-svg" viewBox="0 0 440 500" aria-hidden="true"><defs><linearGradient id="pgmLand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--cyan)" stop-opacity=".2"/><stop offset="1" stop-color="var(--blue)" stop-opacity=".04"/></linearGradient></defs><path class="pgm-land" d="M304 32 C333 25 356 38 358 57 C362 76 349 94 329 101 C311 109 292 98 286 81 C279 61 285 41 304 32Z"/><path class="pgm-land" d="M277 119 C291 130 295 151 287 172 C279 194 270 211 271 233 C272 254 258 273 249 294 C241 311 236 333 220 344 C206 353 197 339 202 322 C209 300 218 281 222 260 C226 240 234 218 239 198 C244 178 247 157 258 139 C263 129 269 122 277 119Z"/><path class="pgm-land" d="M191 294 C208 298 214 309 211 320 C206 333 190 336 177 329 C164 321 164 306 176 299 C180 296 185 294 191 294Z"/><path class="pgm-land" d="M123 333 C139 327 155 337 158 351 C161 366 150 379 138 391 C127 402 119 421 104 427 C90 434 77 420 83 405 C89 391 100 375 102 359 C104 346 111 337 123 333Z"/><path class="pgm-land" d="M170 392 C186 387 197 396 196 406 C195 419 180 424 167 418 C156 412 158 399 170 392Z"/><path class="pgm-land" d="M55 466 C60 461 70 463 72 470 C74 476 67 482 60 481 C53 479 50 472 55 466Z"/><path class="pgm-land" d="M18 489 C22 486 29 487 31 492 C32 497 26 500 21 498 C16 496 15 492 18 489Z"/></svg><div class="pgm-map-pins" id="pgmMapPins"></div><div class="pgm-map-legend"><span><i class="good"></i>データ正常</span><span><i class="warn"></i>確認・更新注意</span><span><i class="bad"></i>取得エラー・低予備率</span></div></div>',
 '<div class="pgm-map-foot"><span>※エリア配置を示す模式図です。連系線・潮流の地理的な位置や流量は表していません。</span><button type="button" id="pgmOpenReserve">広域予備率を開く ↗</button></div></section>',
 '<div class="pgm-cc-side"><section class="pgm-cc-panel pgm-area-detail"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">AREA INSPECTOR</span><h3 id="pgmDetailArea">東京</h3></div><span class="pgm-cc-status neutral" id="pgmDetailStatus">未取得</span></div>',
 '<div class="pgm-detail-grid"><div><span>需要</span><b id="pgmDetailDemand">—</b></div><div><span>発電実績</span><b id="pgmDetailGeneration">—</b></div><div><span>太陽光＋風力比率</span><b id="pgmDetailRenewable">—</b></div><div><span>OCCTOエリア予備率</span><b id="pgmDetailReserve">—</b></div></div><div class="pgm-detail-source"><b>対象時刻</b><span id="pgmDetailTimestamp">—</span></div><div class="pgm-detail-source"><b>予備率の基準</b><span id="pgmDetailReserveNote">—</span></div><p id="pgmDetailSource" class="pgm-detail-note">発電実績と供給力を混同しません。</p><div class="pgm-cc-actions compact"><button type="button" id="pgmOpenArea">エリア需給を開く ↗</button><button type="button" id="pgmOpenSolar">再エネ・抑制を開く ↗</button></div></section>',
 '<section class="pgm-cc-panel pgm-briefing-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">AI OPERATIONS BRIEFING</span><h3>AI運用ブリーフィング</h3></div><span class="pgm-cc-tag">根拠連動</span></div><div class="pgm-briefing-copy" id="pgmBriefingLocal">データ照合後に、全国の重要ポイントを整理します。</div><div class="pgm-briefing-meta" id="pgmBriefingMeta">ローカル自動照合待機中</div></section></div></div>',
 '<div class="pgm-cc-lower-grid"><section class="pgm-cc-panel pgm-radar-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">ANOMALY & EVENT RADAR</span><h3>異常検知レーダー</h3><p>需給データの変化・予備率・価格・取得状態を監視</p></div><span class="pgm-cc-tag" id="pgmRadarCount">0 EVENTS</span></div>',
 '<div class="pgm-radar-layout"><div class="pgm-radar" aria-label="監視イベントの分布図"><i class="ring r1"></i><i class="ring r2"></i><i class="ring r3"></i><i class="sweep"></i><span class="radar-center">PGM</span><div id="pgmRadarDots"></div></div><div class="pgm-radar-events"><div id="pgmRadarSummary" class="pgm-radar-summary"></div><ul id="pgmRadarList"><li class="pgm-event-empty">イベントを確認しています。</li></ul></div></div><div class="pgm-radar-note">監視ルール：予備率 3%未満=重大候補・5%未満=注意、価格 100円/kWh以上=重大候補・50円以上=注意、30分需要変化 ±15%以上=注意。公的な警報・系統運用判断ではありません。データ品質の注意と需給上の候補を区別しています。</div></section>',
 '<section class="pgm-cc-panel pgm-replay-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">POWER GRID FLIGHT RECORDER</span><h3>電力需給フライトレコーダー</h3><p>蓄積済みの需給実績を時間軸で再生します。</p></div><span class="pgm-cc-tag" id="pgmReplayState">最新表示</span></div>',
 '<div class="pgm-history-value-row"><span>全国需要（9エリア同時刻）</span><b id="pgmHistoryValue">—</b></div><div class="pgm-history-chart"><canvas id="pgmHistoryCanvas" aria-label="全国需要の履歴推移" role="img"></canvas></div><div class="pgm-replay-time" id="pgmReplayTime">履歴データ確認中</div><input type="range" id="pgmReplaySlider" min="0" max="0" value="0" disabled aria-label="需給履歴の再生位置"><div class="pgm-replay-range" id="pgmReplayRange">履歴を読み込み中</div>',
 '<div class="pgm-replay-controls"><button type="button" id="pgmReplayBack">◀ 1コマ</button><button type="button" id="pgmReplayPlay" class="primary">▶ 再生</button><button type="button" id="pgmReplayNext">1コマ ▶</button><label>再生速度 <select id="pgmReplaySpeed"><option value=".5">0.5倍</option><option value="1" selected>1倍</option><option value="2">2倍</option><option value="4">4倍</option></select></label><button type="button" id="pgmReplayLive">● 最新に戻る</button></div><div class="pgm-replay-note">再生中は、選択時刻の9エリア需給を地図にも反映します。OCCTO予備率は日付・時刻が完全一致するデータがある場合だけ表示します。</div></section></div>',
 '<div class="pgm-cc-footer"><span>POWER GRID MONITOR · NATIONAL OPERATIONS</span><span id="pgmCommandLastUpdated">最終照合待機中</span><span id="pgmSyncStatus">追加データは「データ同期」から取得できます。</span></div><button type="button" class="pgm-screen-exit" id="pgmScreenExit">⤢ 通常画面へ戻る</button>'
 ].join('');
 overview.insertAdjacentElement('afterbegin',root);state.root=root;$('pgmCommandBoot')?.remove();
 root.addEventListener('click',event=>{
  const pin=event.target.closest('[data-area]');if(pin){state.selectedArea=pin.dataset.area;render(currentSnapshot());return}
  if(event.target.closest('#pgmCommandSync'))syncData();
  if(event.target.closest('#pgmBriefingAI'))runAiBriefing();
  if(event.target.closest('#pgmScreenMode')){if(document.fullscreenElement||document.body.classList.contains('pgm-command-fallback'))exitScreenMode();else enterScreenMode()}
  if(event.target.closest('#pgmScreenExit'))exitScreenMode();
  if(event.target.closest('#pgmOpenReserve'))jumpTab('wide-reserve');
  if(event.target.closest('#pgmOpenArea')){renderAreaSelection();jumpTab('area')}
  if(event.target.closest('#pgmOpenSolar'))jumpTab('renewable');
  if(event.target.closest('#pgmReplayPlay'))state.playing?stopPlayback():startPlayback();
  if(event.target.closest('#pgmReplayBack'))updateReplay(state.replayIndex-1);
  if(event.target.closest('#pgmReplayNext'))updateReplay(state.replayIndex+1);
  if(event.target.closest('#pgmReplayLive')){stopPlayback();state.replay=false;state.replayIndex=Math.max(0,state.timeline.length-1);render(currentSnapshot())}
 });
 $('pgmReplaySlider').addEventListener('input',e=>updateReplay(e.target.value));
 $('pgmReplaySpeed').addEventListener('change',()=>{if(state.playing)startPlayback()});
 document.addEventListener('fullscreenchange',updateScreenButton);
 document.addEventListener('keydown',event=>{if(event.key==='Escape')document.body.classList.remove('pgm-command-fallback')});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')stopPlayback()});
 window.addEventListener('resize',()=>{if(state.root?.isConnected)drawHistory()},{passive:true});
 if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(()=>drawHistory());observer.observe(root)}else window.addEventListener('resize',drawHistory,{passive:true});
 refresh();setInterval(refresh,15000);
}
function safeMount(){
 try{mount()}catch(error){
  console.error('[PGM] Command Center initialization failed:',error);
  const boot=$('pgmCommandBoot'),overview=$('overview');
  if(boot){boot.dataset.state='error';boot.innerHTML='<b>全国統合管制センターを起動できませんでした</b><small>ページを再読み込みしてください。詳細は開発者コンソールに記録しました。</small>';}
  else if(overview&&!$('pgmCommandDeck')){
   const note=document.createElement('div');note.className='pgm-command-boot';note.dataset.state='error';note.textContent='全国統合管制センターを起動できませんでした。ページを再読み込みしてください。';overview.insertAdjacentElement('afterbegin',note);
  }
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',safeMount,{once:true});
else safeMount();
})();