/* PGM National Command Center — live regional map, briefing, replay and anomaly radar. */
(() => {
'use strict';
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const POS={'北海道':[78,14],'東北':[81,38],'東京':[82,52],'中部':[67,66],'北陸':[34,47],'関西':[45,84],'中国':[15,67],'四国':[40,94],'九州':[13,84]};
const JAPAN_MAP_PATHS=["M171.9 431.0L170.4 432.7L167.7 432.1L166.1 429.8L166.6 427.1L169.5 425.0L172.2 429.2L171.9 431.0Z","M331.0 359.8L327.2 359.5L329.1 358.4L330.3 353.3L327.9 352.2L328.0 348.5L336.1 338.1L334.5 348.7L338.4 349.1L335.9 356.2L331.0 359.8Z","M221.9 515.3L218.4 519.1L215.4 518.8L213.4 515.1L218.7 507.2L224.2 504.1L221.0 510.5L221.9 515.3Z","M83.9 692.4L80.3 693.4L78.3 692.4L76.4 686.9L79.9 683.5L85.5 687.9L83.9 692.4Z","M94.7 686.5L91.9 687.0L91.9 684.5L94.3 674.5L97.9 667.5L97.8 675.7L94.7 686.5Z","M66.6 605.9L64.1 607.5L62.7 605.3L64.6 603.2L63.3 600.8L64.3 593.0L69.4 592.2L70.4 601.0L66.6 605.9Z","M40.9 522.6L38.9 524.4L38.0 521.6L38.9 513.9L42.8 515.5L40.9 522.6Z","M44.3 512.4L43.7 514.6L40.5 511.7L42.4 501.3L46.4 497.8L47.2 504.2L44.2 509.7L44.3 512.4Z","M21.3 581.5L22.5 582.7L26.8 582.4L28.6 587.3L25.3 588.0L24.0 590.2L22.2 589.4L20.8 586.9L21.3 581.5Z","M76.2 597.4L73.4 597.5L71.7 595.6L75.7 592.8L78.8 593.3L76.2 597.4Z","M418.3 29.4L417.1 32.1L415.1 23.5L417.8 24.2L418.3 29.4Z","M425.5 38.7L423.2 39.1L420.7 37.2L420.3 34.9L422.2 33.1L425.9 36.1L425.5 38.7Z","M367.4 172.4L365.9 172.3L365.8 167.2L369.9 165.7L367.4 172.4Z","M203.3 506.7L200.1 509.4L197.8 505.2L202.4 504.5L203.9 505.0L203.3 506.7Z","M34.5 579.0L33.7 579.5L31.9 574.1L35.5 566.2L37.8 572.3L34.5 579.0Z","M47.7 562.2L43.9 564.3L46.8 557.4L50.2 556.1L47.7 562.2Z","M57.5 539.1L55.2 540.9L53.6 539.5L55.0 534.2L56.8 535.5L57.5 539.1Z","M136.5 530.4L138.1 532.0L142.2 531.8L139.5 534.7L134.7 533.6L134.7 530.3L136.5 530.4Z","M506.4 82.9L515.2 83.5L527.4 90.2L534.9 91.2L539.9 88.8L555.8 73.6L555.3 77.9L548.0 93.7L547.2 98.4L548.5 102.8L554.9 118.7L559.6 119.7L565.6 114.9L570.7 115.0L564.0 119.2L560.2 124.3L555.1 124.2L541.5 132.0L532.2 134.3L518.3 133.2L511.0 137.2L498.6 149.7L493.7 157.6L490.0 172.3L487.6 176.0L464.3 164.6L443.2 150.5L429.0 151.9L415.6 160.9L406.7 151.6L399.4 151.4L395.2 156.9L394.5 163.1L400.9 170.2L407.5 170.9L420.8 184.6L416.0 187.6L405.1 184.1L399.7 190.4L396.3 197.2L392.6 199.9L386.7 200.9L383.9 194.6L387.5 179.8L385.8 173.0L378.7 163.8L379.5 150.4L380.5 147.4L387.7 143.7L397.8 134.0L399.6 129.8L396.7 124.6L396.6 118.7L399.6 117.1L410.2 123.0L420.4 124.1L425.5 123.2L428.0 119.7L429.2 115.2L428.7 103.7L436.6 87.1L437.1 76.4L440.4 66.8L441.0 56.5L439.0 46.6L434.7 37.1L437.4 26.3L442.5 24.7L446.0 21.6L461.3 38.5L476.3 58.5L489.2 70.5L506.4 82.9Z","M101.6 545.5L107.7 546.9L114.7 543.3L118.3 545.5L118.7 549.9L113.2 559.9L124.7 560.8L123.1 566.8L126.4 569.9L125.1 573.2L128.3 575.6L128.1 577.2L117.1 595.5L110.7 621.1L110.7 630.5L106.8 642.2L98.3 640.8L97.1 643.4L99.2 648.7L92.9 655.1L85.9 659.3L89.3 648.2L86.5 634.6L89.5 632.5L88.8 628.9L85.0 628.4L81.8 635.2L81.3 642.3L84.6 648.2L82.8 652.1L70.4 647.2L68.7 642.0L73.4 640.2L74.3 633.5L70.0 626.2L70.2 612.0L76.6 606.4L84.5 588.8L79.9 587.1L82.2 583.7L81.5 579.4L76.2 567.9L71.6 564.2L68.1 567.4L69.5 571.4L69.6 578.5L74.4 578.5L74.9 585.1L71.9 586.2L68.9 583.1L65.7 582.1L56.6 590.9L58.5 584.1L54.1 577.5L53.7 569.4L58.5 576.7L60.8 578.5L63.7 578.5L60.7 571.0L50.6 561.6L51.5 556.9L53.1 555.9L59.0 557.8L58.4 552.8L66.3 549.0L69.4 545.7L75.7 544.1L79.5 535.3L86.9 531.2L94.5 533.6L97.9 542.4L101.6 545.5Z","M203.4 516.7L207.9 518.6L212.4 518.0L212.3 526.1L214.2 531.2L213.6 534.7L215.6 535.9L204.1 545.2L199.8 552.7L197.8 561.1L190.7 552.3L187.3 550.3L180.2 549.5L169.2 556.2L164.7 568.3L160.5 572.7L159.3 579.0L155.8 582.8L148.5 582.5L150.7 576.3L143.8 575.7L143.8 571.7L141.7 569.4L144.4 559.1L141.0 557.4L141.2 553.1L129.0 557.0L148.6 541.6L153.1 528.3L157.9 523.8L159.7 524.1L164.3 531.2L166.2 530.9L178.6 527.2L180.6 522.1L179.3 517.3L182.6 517.6L190.3 512.7L194.4 512.2L203.4 516.7Z","M423.3 203.6L424.6 204.4L430.6 202.2L428.8 215.8L429.8 232.2L430.8 237.1L436.7 243.2L441.5 251.2L447.7 273.1L447.3 289.1L444.8 303.1L437.1 309.1L433.5 318.4L431.0 334.2L419.5 337.1L414.8 345.4L413.7 354.2L417.2 375.4L416.1 391.0L415.0 395.9L409.3 402.7L407.4 407.8L404.1 417.9L402.4 429.8L403.9 437.4L412.0 452.1L404.5 454.9L398.6 461.5L397.3 472.3L395.4 476.0L385.9 482.3L381.5 488.4L379.0 487.7L377.6 485.9L379.0 483.6L378.4 470.9L381.0 468.8L387.1 458.3L383.6 454.6L378.7 455.0L377.2 457.1L376.6 462.2L372.8 466.0L373.3 469.9L375.8 472.9L373.6 477.4L372.4 477.7L367.2 470.9L360.0 471.8L356.3 477.2L354.8 491.1L351.4 497.3L346.8 500.8L344.4 497.2L345.7 485.1L348.9 482.9L346.3 479.8L343.0 478.5L338.5 480.2L328.1 495.8L326.1 501.8L319.3 499.8L305.4 498.8L290.0 502.4L290.5 500.7L297.2 497.0L296.8 494.0L289.0 494.3L286.8 491.3L286.2 496.3L283.9 495.7L283.3 484.9L284.7 482.4L281.7 481.8L278.1 484.7L273.1 498.2L275.7 502.1L284.2 508.9L283.3 513.7L266.6 520.2L253.3 547.3L246.2 550.6L238.5 547.7L228.1 527.7L227.2 515.3L233.9 509.7L237.2 503.9L237.3 500.8L235.4 499.2L225.3 500.2L215.7 494.3L210.7 494.1L199.9 496.6L191.0 504.8L174.2 508.9L164.6 514.7L160.6 513.5L149.0 517.2L141.5 512.5L138.0 513.7L135.6 518.0L132.7 535.1L119.7 525.7L111.2 527.1L103.4 530.3L98.3 527.1L93.4 529.1L92.5 516.5L96.1 510.7L107.3 509.8L115.5 500.9L123.4 496.0L136.3 483.0L147.8 470.5L150.3 465.6L157.5 461.5L168.6 459.5L172.0 463.8L179.7 461.5L191.4 461.7L198.9 460.3L206.6 456.4L220.2 454.8L229.6 451.1L232.5 452.2L231.4 458.0L234.5 460.9L245.8 461.9L252.9 457.3L259.1 450.2L256.7 445.5L256.2 440.4L258.2 434.9L261.0 430.2L267.5 424.1L278.3 407.4L280.0 398.2L279.0 387.3L283.0 379.2L298.3 373.0L298.8 376.8L292.9 383.5L285.6 388.4L284.8 390.8L287.8 394.8L288.5 403.2L292.0 405.9L295.9 406.9L299.0 406.1L304.5 398.1L330.2 386.4L340.2 375.2L348.3 358.9L359.9 351.6L363.6 347.6L368.7 329.9L377.7 313.2L381.2 297.9L385.2 289.9L386.1 280.5L383.8 270.4L382.2 269.1L377.9 269.4L375.7 267.5L376.2 265.8L381.1 263.0L384.4 252.5L381.6 240.5L382.9 234.4L384.9 231.7L390.4 229.9L393.0 226.8L395.0 219.8L394.1 212.9L396.4 209.9L404.1 211.4L405.7 224.7L408.0 227.5L409.6 227.3L412.0 223.1L414.0 222.6L419.8 225.2L423.2 220.5L423.8 211.0L422.4 209.3L409.6 213.9L409.7 208.8L411.5 201.3L414.0 197.8L419.4 199.9L423.3 203.6Z"];
const MAP_LEADERS=[[427,129,468,106],[412,341,486,289],[374,454,492,395],[285,476,402,502],[276,415,204,357],[240,497,270,638],[143,511,90,509],[193,512,240,714],[77,546,78,638]];
const $=id=>document.getElementById(id);
const fmt=(v,d=1)=>v==null||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('ja-JP',{minimumFractionDigits:d,maximumFractionDigits:d});
const text=v=>String(v==null?'':v);
const safeArray=v=>Array.isArray(v)?v:[];
const escapeHtml=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={root:null,selectedArea:'東京',replay:false,replayIndex:0,timeline:[],timelineMap:new Map(),playing:false,timer:null,syncing:false,aiBusy:false,lastAiAt:0,lastSignature:'',latestMap:new Map(),latestAvailableMap:new Map(),reserveMap:new Map(),statusMap:new Map(),events:[],selectedSnapshot:null,generationMix:null,occtoGeneration:null,occtoDate:'',occtoTime:'',occtoManualSlot:false};
function shared(){try{return window.PGM_DATA||{}}catch(_){return {}}}
function dataSignature(d){const p=d.power||{},o=d.occto||{},s=d.solar||{},i=d.imbalanceIndex||{},m=d.imbalanceMonth||{},g=d.generationMix||{},og=d.occtoGeneration||{},last=safeArray(p.lastAvailableRecords).map(r=>String(r.area)+'@'+String(r.ts)).sort().join(','),genLast=safeArray(g.latestByArea).map(r=>String(r.area)+'@'+String(r.ts)).sort().join(',');return [p.updated,(p.records||[]).length,last,g.updated,(g.records48h||[]).length,genLast,og.updatedAt,og.status,og.targetDateFrom,og.targetDateTo,(og.records||[]).length,o.updated,o.sourceDataUpdated,o.selectedAt,s.updated,i.updated,m.month,m.updated].join('|')}
function parseJst(stamp){const m=text(stamp).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);return m?Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]-9,+m[5]):NaN}
function stampJst(ms){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));const get=k=>parts.find(p=>p.type===k)?.value||'00';return get('year')+'-'+get('month')+'-'+get('day')+' '+get('hour')+':'+get('minute')}
function shortStamp(stamp){return text(stamp).replace(/^(\d{4})-(\d{2})-(\d{2})\s+/,'$2/$3 ')}
function nowJst(){return new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())}
function todayJstKey(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function jstDateKey(value){const match=text(value).match(/^(\d{4}-\d{2}-\d{2})/);return match?match[1]:''}
function latestByArea(rows){const map=new Map(),today=todayJstKey();safeArray(rows).forEach(row=>{if(!row||!AREAS.includes(row.area)||!row.ts||jstDateKey(row.ts)!==today)return;const old=map.get(row.area);if(!old||String(row.ts)>String(old.ts))map.set(row.area,row)});return map}
function latestAvailableByArea(rows){const map=new Map();safeArray(rows).forEach(row=>{if(!row||!AREAS.includes(row.area)||!row.ts)return;const old=map.get(row.area);if(!old||String(row.ts)>String(old.ts))map.set(row.area,row)});return map}
function buildTimeline(occtoRows=[],occtoGenerationRows=[],occtoSelectedAt=''){
 const map=new Map(),bucketFor=(stamp,area)=>{
  let group=map.get(stamp);if(!group){group=new Map();map.set(stamp,group)}
  let item=group.get(area);if(!item){item={area,ts:stamp,generation:null,generationSourceName:'OCCTO ユニット別発電実績公開システム'};group.set(area,item)}
  return item;
 };
 // The OCCTO area CSV reports 30-minute values at the interval end (00:30 ... 24:00).
 // This is the authoritative timeline for demand, supply capacity and reserves.
 const latestPublished=String(occtoSelectedAt||'');
 const latestPublishedDate=latestPublished.slice(0,10),latestPublishedTime=latestPublished.slice(11,16);
 safeArray(occtoRows).forEach(row=>{
  if(!row||!AREAS.includes(row.area)||!row.targetDate||!row.time)return;
  const targetDate=String(row.targetDate),time=String(row.time).padStart(5,'0');
  // The daily OCCTO CSV can include forecast slots after the latest published actual slot.
  if(latestPublishedDate&&(targetDate>latestPublishedDate||(targetDate===latestPublishedDate&&latestPublishedTime&&time>latestPublishedTime)))return;
  const stamp=targetDate+' '+time;
  const item=bucketFor(stamp,row.area);
  item.occtoDemand=row.area_demand_mw==null?null:Number(row.area_demand_mw)/10;
  item.occtoSupply=row.area_supply_mw==null?null:Number(row.area_supply_mw)/10;
  item.occtoReserve=row.area_reserve_mw==null?null:Number(row.area_reserve_mw)/10;
  item.areaReserveRate=areaReservePercent(row);
  item.wideReserveRate=row.wide_reserve_rate==null?null:Number(row.wide_reserve_rate);
  item.blockNo=row.blockNo==null?null:Number(row.blockNo);
  item.occtoSource='OCCTO・エリア別需要／供給力／予備力';
 });
 // OCCTO unit actuals are kWh per 30-minute interval. Convert to average
 // power (万kW) and shift interval-start timestamps by 30 minutes to match
 // the end-of-interval labels in the OCCTO area dataset (23:30 -> 24:00).
 safeArray(occtoGenerationRows).forEach(row=>{
  if(!row||!AREAS.includes(row.area)||!row.ts)return;
  const date=String(row.ts).slice(0,10),clock=String(row.ts).slice(11,16);
  const match=clock.match(/^(\d{2}):(\d{2})$/);
  if(latestPublishedDate&&date>latestPublishedDate)return;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!match)return;
  const startMinute=Number(match[1])*60+Number(match[2]);
  if(!Number.isFinite(startMinute)||startMinute<0||startMinute>=1440||startMinute%30!==0)return;
  const endMinute=startMinute+30;
  const endLabel=endMinute===1440?'24:00':String(Math.floor(endMinute/60)).padStart(2,'0')+':'+String(endMinute%60).padStart(2,'0');
  if(latestPublishedDate&&date===latestPublishedDate&&latestPublishedTime&&endLabel>latestPublishedTime)return;
  const item=bucketFor(date+' '+endLabel,row.area);
  item.generation=row.complete===true&&row.generation!=null&&Number.isFinite(Number(row.generation))?Number(row.generation):null;
  item.generationSourceName='OCCTO ユニット別発電実績公開システム';
  item.generationComplete=row.complete===true;
  item.generationCoverage=row.coverage==null?null:Number(row.coverage);
  item.generationMissingUnitCount=row.missingUnitCount==null?null:Number(row.missingUnitCount);
  item.generationUpdatedAt=row.updatedAt||null;
 });
 const points=[...map.keys()].sort();
 state.timeline=points;state.timelineMap=map;
 state.replayIndex=Math.max(0,Math.min(state.replayIndex,points.length-1));
 return points;
}
function expectedCurrentSlot(){
 const stamp=stampJst(Date.now()),date=stamp.slice(0,10),minutes=slotMinutes(stamp.slice(11,16));
 if(!Number.isFinite(minutes))return {date,time:''};
 const end=Math.floor(minutes/30)*30+30;
 return {date,time:end===1440?'24:00':String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0')};
}
function reserveSnapshot(occto,overrideStamp){
 const map=new Map(),records=safeArray(occto?.records);
 const expected=overrideStamp?{date:String(overrideStamp).slice(0,10),time:String(overrideStamp).slice(11,16)}:expectedCurrentSlot();
 if(!expected.date||!expected.time)return map;
 const rows=records.filter(row=>row&&AREAS.includes(row.area)&&String(row.targetDate)===expected.date&&String(row.time||'').padStart(5,'0')===expected.time&&row.wide_reserve_rate!=null&&row.wide_reserve_rate!=='');
 rows.forEach(row=>{
  const rate=Number(row.wide_reserve_rate);
  if(!Number.isFinite(rate))return;
  const members=rows.filter(item=>String(item.blockNo)===String(row.blockNo)).map(item=>item.area);
  map.set(row.area,{area:row.area,rate,blockRate:rate,blockNo:row.blockNo==null?null:Number(row.blockNo),blockLabel:members.join('・'),areas:members.length?members:[row.area],time:expected.time,targetDate:expected.date,source:'OCCTO・広域予備率'});
 });
 return map;
}
function slotMinutes(value){const parts=String(value||'').split(':').map(Number);return parts.length===2&&parts.every(Number.isFinite)?parts[0]*60+parts[1]:NaN}
function slotClockLabel(minutes){
 if(minutes===1440)return '24:00';
 return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function slotRangeLabel(value){
 const end=slotMinutes(value);
 if(!Number.isFinite(end)||end<30||end>1440||end%30!==0)return text(value);
 return slotClockLabel(end-30)+'〜'+slotClockLabel(end);
}
function resolveOcctoSlot(snapshot){
 const records=safeArray(snapshot.occto.records).filter(r=>r&&AREAS.includes(r.area)&&r.targetDate&&r.time),dates=[...new Set(records.map(r=>String(r.targetDate)))].sort();
 const today=todayJstKey(),expected=expectedCurrentSlot(),publishedDate=String(snapshot.occto.selectedAt||'').slice(0,10);
 if(!dates.length){
  const date=state.occtoManualSlot&&state.occtoDate?state.occtoDate:expected.date;
  const time=state.occtoManualSlot&&state.occtoTime?state.occtoTime:expected.time;
  if(!state.occtoManualSlot){state.occtoDate=date;state.occtoTime=time}
  return {date,time,byArea:new Map(),records:[],times:[],coverage:0,published:false};
 }
 const preferredDate=dates.includes(today)?today:(dates.includes(publishedDate)?publishedDate:dates[dates.length-1]);
 const date=state.occtoManualSlot&&dates.includes(state.occtoDate)?state.occtoDate:preferredDate;
 const dayRows=records.filter(r=>String(r.targetDate)===date);
 const times=[...new Set(dayRows.map(r=>String(r.time).padStart(5,'0')))].sort((a,b)=>slotMinutes(a)-slotMinutes(b));
 let time=state.occtoManualSlot&&times.includes(state.occtoTime)?state.occtoTime:'';
 if(!time){
  if(date===today)time=expected.time;
  else time=times.includes(String(snapshot.occto.selectedAt||'').slice(11,16))?String(snapshot.occto.selectedAt).slice(11,16):(times[times.length-1]||'');
 }
 if(!state.occtoManualSlot){state.occtoDate=date;state.occtoTime=time}
 const selected=dayRows.filter(r=>String(r.time).padStart(5,'0')===time);
 return {date,time,byArea:new Map(selected.map(r=>[r.area,r])),records:selected,times,coverage:selected.length,published:selected.length>0};
}
function areaReservePercent(row){const demand=Number(row?.area_demand_mw),reserve=Number(row?.area_reserve_mw);return row&&row.area_demand_mw!=null&&row.area_reserve_mw!=null&&Number.isFinite(demand)&&demand>0&&Number.isFinite(reserve)?reserve/demand*100:null}
function publishOcctoAreaData(snapshot,slot){
 const rows=safeArray(snapshot?.occto?.records).filter(row=>row&&AREAS.includes(row.area)&&row.targetDate&&row.time).map(row=>{
  const ts=String(row.targetDate)+' '+String(row.time).padStart(5,'0');
  const demand=row.area_demand_mw==null?null:Number(row.area_demand_mw)/10;
  const supply=row.area_supply_mw==null?null:Number(row.area_supply_mw)/10;
  const reserve=row.area_reserve_mw==null?null:Number(row.area_reserve_mw)/10;
  const areaRate=areaReservePercent(row);
  return {area:row.area,ts,targetDate:String(row.targetDate),time:String(row.time).padStart(5,'0'),demand,supply,reserve,areaReserveRate:areaRate,wideReserveRate:row.wide_reserve_rate==null?null:Number(row.wide_reserve_rate),blockNo:row.blockNo==null?null:Number(row.blockNo)};
 });
 const byArea={};
 safeArray(slot?.records).forEach(row=>{
  const value=rows.find(item=>item.area===row.area&&item.targetDate===String(slot.date)&&item.time===String(slot.time).padStart(5,'0'));
  if(value)byArea[row.area]=value;
 });
 const payload={targetDate:slot?.date||'',time:slot?.time||'',sourceDataUpdated:snapshot?.occto?.sourceDataUpdated||snapshot?.occto?.updated||'',updatedAt:new Date().toISOString(),byArea};
 window.PGM_OCCTO_AREA_SLOT=payload;
 window.PGM_OCCTO_AREA_HISTORY={sourceDataUpdated:payload.sourceDataUpdated,updatedAt:payload.updatedAt,records:rows};
 try{window.dispatchEvent(new CustomEvent('pgm:occto-slot-updated',{detail:payload}))}catch(_){}
}
function uniqueWideBlocks(reserveMap){
 const groups=new Map();
 [...reserveMap.values()].forEach(row=>{
  const key=[row.targetDate,row.time,row.blockNo==null?(row.blockLabel||row.areas.join('・')):row.blockNo,row.rate].join('|');
  let group=groups.get(key);
  if(!group){group={...row,areas:[]};groups.set(key,group)}
  (row.areas||[row.area]).forEach(area=>{if(!group.areas.includes(area))group.areas.push(area)});
 });
 return [...groups.values()];
}
function currentSnapshot(){const d=shared(),power=d.power||{},occto=d.occto||{},occtoGeneration=state.occtoGeneration||d.occtoGeneration||{};const latest=latestByArea(power.records),latestAvailable=latestAvailableByArea(power.lastAvailableRecords),generationLatest=new Map(safeArray(state.generationMix?.latestByArea).filter(x=>x&&AREAS.includes(x.area)).map(x=>[x.area,x]));state.latestMap=latest;state.latestAvailableMap=latestAvailable;state.statusMap=new Map(safeArray(power.areaStatus).map(x=>[x.area,x]));state.reserveMap=reserveSnapshot(occto);return {d,power,occto,occtoGeneration,solar:d.solar||{},imbalance:d.imbalanceMonth||{},index:d.imbalanceIndex||{},latest,latestAvailable,generationLatest,generationMix:state.generationMix||{}}}
function areaStatusLabel(status){if(status==='error')return ['取得エラー','bad'];if(status==='stale')return ['更新遅延','warn'];if(status==='fallback')return ['代替ソース','warn'];if(status==='partial')return ['一部欠損','warn'];if(status==='ok')return ['正常','good'];return ['状態不明','neutral']}
function buildEvents(snapshot){
 const power=snapshot.power,solar=snapshot.solar,imbalance=snapshot.imbalance,latest=snapshot.latest,events=[];
 uniqueWideBlocks(state.reserveMap).sort((a,b)=>a.rate-b.rate).forEach(row=>{const areas=row.areas.join('・'),block=row.blockNo==null?'広域ブロック':'第'+row.blockNo+'ブロック';if(row.rate<3)events.push({level:'critical',area:areas,title:'広域予備率が低水準',detail:block+' '+fmt(row.rate,2)+'% / '+row.targetDate+' '+row.time,source:'OCCTO・広域予備率ブロック情報'});else if(row.rate<5)events.push({level:'warning',area:areas,title:'広域予備率に注意',detail:block+' '+fmt(row.rate,2)+'% / '+row.targetDate+' '+row.time,source:'OCCTO・広域予備率ブロック情報'})});
 const byStamp=new Map();safeArray(power.records).forEach(row=>{if(!row||!AREAS.includes(row.area)||!row.ts)return;if(!byStamp.has(row.area))byStamp.set(row.area,new Map());byStamp.get(row.area).set(String(row.ts),row)});
 latest.forEach((row,area)=>{const ms=parseJst(row.ts);if(!Number.isFinite(ms))return;const previous=byStamp.get(area)?.get(stampJst(ms-30*60000));const before=Number(previous?.demand),current=Number(row.demand);if(previous&&before>0&&Number.isFinite(current)){const delta=(current-before)/before*100;if(Math.abs(delta)>=15)events.push({level:'warning',area,title:'30分需要変動の候補',detail:(delta>0?'+':'')+fmt(delta,1)+'%（'+fmt(before,1)+' → '+fmt(current,1)+' 万kW）',source:'需給実績・前コマ比較'})}});
 const priceRows=safeArray(imbalance.records);
 if(priceRows.length){const latestDate=priceRows.reduce((v,r)=>String(r.date)>v?String(r.date):v,'');const byArea=new Map();priceRows.filter(r=>r.date===latestDate).forEach(r=>{const old=byArea.get(r.area);if(!old||Number(r.period)>Number(old.period))byArea.set(r.area,r)});byArea.forEach((row,area)=>{const price=Math.max(Number(row.shortage)||0,Number(row.surplus)||0);if(price>=100)events.push({level:'critical',area,title:'インバランス価格が高水準',detail:fmt(price,2)+' 円/kWh / '+row.date+' 第'+row.period+'コマ',source:'インバランス月別データ'});else if(price>=50)events.push({level:'warning',area,title:'インバランス価格を確認',detail:fmt(price,2)+' 円/kWh / '+row.date+' 第'+row.period+'コマ',source:'インバランス月別データ'})})}
 const statuses=safeArray(power.areaStatus),errors=statuses.filter(x=>x.status==='error'||x.fetchState==='error'),stale=statuses.filter(x=>['stale','fallback','partial'].includes(String(x.status||'')));
 if(errors.length)events.push({level:'warning',area:'全国',title:'需給データの取得エラー',detail:errors.length+'エリア：'+errors.map(x=>x.area).join('・'),source:'エリア別データ健全性'});
 if(stale.length)events.push({level:'info',area:'全国',title:'需給実績の公表・更新遅延',detail:stale.length+'エリア：'+stale.map(x=>x.area).join('・'),source:'エリア別データ健全性'});
 const coverage=AREAS.filter(area=>!latest.has(area));if(coverage.length){const csvAreas=[...snapshot.latestAvailable.keys()];const noCsv=AREAS.filter(area=>!snapshot.latestAvailable.has(area));events.push({level:'warning',area:'全国',title:'当日需給実績の未掲載',detail:'本日未取得 '+coverage.join('・')+' / 今月CSV等の直近実績あり '+csvAreas.join('・')+(noCsv.length?' / 直近値なし '+noCsv.join('・'):''),source:'data.json（当日実績）・月別CSV（直近実績）'});}
 const generationStale=[...snapshot.generationLatest.values()].filter(row=>{const ms=parseJst(row.ts);return Number.isFinite(ms)&&(Date.now()-ms)>6*60*60*1000;});
 if(generationStale.length)events.push({level:'warning',area:generationStale.map(row=>row.area).join('・'),title:'発電実績の公表時刻が古い',detail:generationStale.length+'/9エリア · 観測 '+(generationStale.map(row=>row.ts).sort().slice(-1)[0]||'時刻不明')+' · ファイル取得時刻とは別に評価',source:'generation_mix.json（9エリア需給マップ共有データ）'});
 const solarAreas=safeArray(solar.areas),instructions=solarAreas.filter(x=>x.today?.kind==='instruction'),possible=solarAreas.filter(x=>x.today?.kind==='possible');
 if(instructions.length)events.push({level:'warning',area:instructions.map(x=>x.area).join('・'),title:'出力制御の指示見通し',detail:instructions.map(x=>x.area+': '+(x.today.label||x.today.status||'指示')).join(' / '),source:'太陽光出力制御見通し（予測・実績ではありません）'});
 if(possible.length)events.push({level:'info',area:possible.map(x=>x.area).join('・'),title:'出力制御の可能性表示',detail:possible.map(x=>x.area).join('・'),source:'太陽光出力制御見通し'});
 const order={critical:0,warning:1,info:2};return events.sort((a,b)=>order[a.level]-order[b.level]).slice(0,18);
}
function renderMetrics(snapshot){
 const rows=[...snapshot.latest.values()],stamps=[...new Set(rows.map(x=>x.ts))],common=stamps.filter(stamp=>rows.filter(x=>x.ts===stamp).length===AREAS.length).sort().pop(),commonRows=common?rows.filter(x=>x.ts===common):[],demand=commonRows.length===9?commonRows.reduce((sum,r)=>sum+(Number(r.demand)||0),0):null;
 const minReserve=uniqueWideBlocks(state.reserveMap).sort((a,b)=>a.rate-b.rate)[0];
 $('pgmMetricDemand').textContent=demand==null?'—':fmt(demand,1);$('pgmMetricDemandNote').textContent=common?'9エリア同一時刻 '+shortStamp(common):'9エリア共通時刻のデータなし';
 $('pgmMetricReserve').textContent=minReserve?fmt(minReserve.rate,2)+'%':'—';$('pgmMetricReserveNote').textContent=minReserve?'最低：'+(minReserve.blockNo==null?'広域ブロック':'第'+minReserve.blockNo+'ブロック')+'（'+minReserve.areas.join('・')+'） / '+minReserve.targetDate+' '+minReserve.time:'OCCTO広域予備率データを同期してください';
 const critical=state.events.filter(e=>e.level==='critical').length,warning=state.events.filter(e=>e.level==='warning').length;
 $('pgmMetricEvents').textContent=String(critical+warning);$('pgmMetricEventsNote').textContent='重大候補 '+critical+' / 注意候補 '+warning+'（独自監視ルール）';
 $('pgmMetricUpdated').textContent=(snapshot.power.updated||'更新時刻不明').replace('T',' ').replace('+09:00',' JST');$('pgmMetricUpdatedNote').textContent='当日 '+rows.length+'/9エリア · 直近実績 '+snapshot.latestAvailable.size+'/9エリア';
}
function statusForArea(area,row,reserve){if(reserve&&reserve.rate<3)return 'bad';if(reserve&&reserve.rate<5)return 'warn';const status=state.statusMap.get(area)?.status;if(status==='error')return 'bad';if(status==='stale'||status==='fallback'||status==='partial')return 'warn';return row?'good':'neutral'}
function resolveMapSlot(snapshot){
 const live=resolveOcctoSlot(snapshot);
 if(!state.replay)return live;
 const stamp=state.timeline[state.replayIndex]||'';
 const date=stamp.slice(0,10),time=stamp.slice(11,16);
 if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||!/^\\d{2}:\\d{2}$/.test(time))return live;
 const rows=safeArray(snapshot.occto.records).filter(row=>row&&AREAS.includes(row.area)&&String(row.targetDate)===date&&String(row.time).padStart(5,'0')===time);
 return {date,time,byArea:new Map(rows.map(row=>[row.area,row])),records:rows,times:[],coverage:rows.length,published:rows.length>0,replay:true};
}
function syncMapSelection(area,host){
 if(!AREAS.includes(area))return;
 state.selectedArea=area;
 host.querySelectorAll('button.pgm-map-pin[data-area]').forEach(button=>{
  const selected=button.dataset.area===area;
  button.classList.toggle('is-selected',selected);
  button.setAttribute('aria-pressed',String(selected));
 });
 renderAreaSelection();
 const snapshot=currentSnapshot();
 const slot=resolveMapSlot(snapshot),slotMap=slot.byArea;
 const wideMap=slot.date&&slot.time?reserveSnapshot(snapshot.occto,slot.date+' '+slot.time):new Map();
 const stamp=state.timeline[state.replayIndex]||'';
 const viewMap=state.replay?state.timelineMap.get(stamp)||new Map():new Map();
 state.selectedSnapshot=viewMap;
 renderAreaDetail(snapshot,viewMap,wideMap,new Set(),slotMap,slot);
 const label=$('pgmHistoryAreaLabel');
 if(label)label.textContent=area+' · OCCTOエリア別コマ';
 drawHistory();
}
function renderMap(snapshot){
 const host=$('pgmMapPins');if(!host)return;
 const slot=resolveMapSlot(snapshot),slotMap=slot.byArea;
 const wideMap=slot.date&&slot.time?reserveSnapshot(snapshot.occto,slot.date+' '+slot.time):new Map();
 const stamp=state.timeline[state.replayIndex]||'';
 const viewMap=state.replay?state.timelineMap.get(stamp)||new Map():new Map();state.selectedSnapshot=viewMap;
 const existing=new Map([...host.querySelectorAll('button.pgm-map-pin[data-area]')].map(button=>[button.dataset.area,button]));
 AREAS.forEach(area=>{
  const slotRow=slotMap.get(area),wide=wideMap.get(area),widePct=wide?.rate??null,areaPct=areaReservePercent(slotRow),cls=statusForArea(area,slotRow,wide),pos=POS[area]||[50,50],metrics=[];
  if(slotRow?.area_demand_mw!=null&&Number.isFinite(Number(slotRow.area_demand_mw)))metrics.push('需要 '+fmt(Number(slotRow.area_demand_mw)/10,1));
  if(slotRow?.area_supply_mw!=null&&Number.isFinite(Number(slotRow.area_supply_mw)))metrics.push('供給力 '+fmt(Number(slotRow.area_supply_mw)/10,1));
  if(slotRow?.area_reserve_mw!=null&&Number.isFinite(Number(slotRow.area_reserve_mw)))metrics.push('予備力 '+fmt(Number(slotRow.area_reserve_mw)/10,1));
  const metricText=metrics.length?'<span class="pgm-map-demand">'+metrics.join(' · ')+' <small>万kW</small></span>':'';
  const wideMarkup=widePct==null?'':'<strong title="広域予備率">'+fmt(widePct,2)+'%</strong>';
  const areaMarkup=areaPct==null?'':'<span class="pgm-map-area-rate" title="エリア予備率">エリア '+fmt(areaPct,2)+'%</span>';
  const aria=[area,widePct==null?'':('広域予備率 '+fmt(widePct,2)+'%'),areaPct==null?'':('エリア予備率 '+fmt(areaPct,2)+'%'),...metrics].filter(Boolean).join('、');
  let button=existing.get(area);
  if(!button){
   button=document.createElement('button');button.type='button';button.className='pgm-map-pin';
   button.dataset.area=area;host.appendChild(button);
  }
  button.className='pgm-map-pin '+cls+(slotRow?'':' is-no-slot')+(area===state.selectedArea?' is-selected':'');
  button.style.left=pos[0]+'%';button.style.top=pos[1]+'%';
  button.setAttribute('aria-label',escapeHtml(aria));
  button.setAttribute('aria-pressed',String(area===state.selectedArea));
  const markup='<span class="pgm-map-pin-top"><span class="pgm-map-area">'+area+'</span></span>'+wideMarkup+areaMarkup+metricText;
  if(button.innerHTML!==markup)button.innerHTML=markup;
 });
 if(host.dataset.pgmMapBound!=='1'){
  host.addEventListener('click',event=>{
   const button=event.target?.closest?.('button.pgm-map-pin[data-area]');
   if(!button||!host.contains(button))return;
   event.preventDefault();event.stopPropagation();
   const area=button.dataset.area;
   if(area===state.selectedArea)return;
   syncMapSelection(area,host);
  });
  host.dataset.pgmMapBound='1';
 }
 renderAreaDetail(snapshot,viewMap,wideMap,new Set(),slotMap,slot);
 const slotValue=$('pgmMapSlotValue'),slotMode=$('pgmMapSlotMode');
 if(slotValue)slotValue.textContent=slot.date&&slot.time?(slot.date.replaceAll('-','/')+' '+slotRangeLabel(slot.time)):'該当コマなし';
 if(slotMode)slotMode.textContent=state.replay?'フライトレコーダー選択コマ':state.occtoManualSlot?'手動で選択中':slot.coverage===0?'対象コマ未公表':slot.coverage+'/9 エリア';
 $('pgmMapTimestamp').textContent='OCCTO同一対象コマ · '+(slot.date&&slot.time?slot.date+' '+slotRangeLabel(slot.time):'該当コマなし');
}

function renderAreaDetail(snapshot,viewMap,reserveMap,priorAreas=new Set(),slotMap=new Map(),slot={}){
 const row=viewMap.get(state.selectedArea),slotRow=slotMap.get(state.selectedArea);
 const exactStamp=slot.date&&slot.time?slot.date+' '+slot.time:'';
 const exactRow=exactStamp?state.timelineMap.get(exactStamp)?.get(state.selectedArea):null;
 const gen=exactRow&&exactRow.generationComplete===true&&exactRow.generation!=null?exactRow:null;
 const hasDemand=!!(slotRow&&slotRow.area_demand_mw!=null),hasSupply=!!(slotRow&&slotRow.area_supply_mw!=null),hasAreaReserve=!!(slotRow&&slotRow.area_reserve_mw!=null);
 const generation=gen?.generation??null,solar=gen?.solar??null,wind=gen?.wind??null,renewable=solar!=null||wind!=null?(Number(solar)||0)+(Number(wind)||0):null;
 const ratio=generation>0&&renewable!=null?renewable/generation*100:null,wideReserve=reserveMap.get(state.selectedArea),widePct=wideReserve?.rate??null,areaPct=areaReservePercent(slotRow);
 $('pgmDetailArea').textContent=state.selectedArea;
 const setMetric=(id,value)=>{const el=$(id);if(!el)return;el.textContent=value==null?'':value;el.parentElement.style.display=value==null?'none':''};
 setMetric('pgmDetailDemand',hasDemand?fmt(Number(slotRow.area_demand_mw)/10,1)+' 万kW':null);
 setMetric('pgmDetailPublishedSupply',hasSupply?fmt(Number(slotRow.area_supply_mw)/10,1)+' 万kW':null);
 setMetric('pgmDetailAreaReserve',hasAreaReserve?fmt(Number(slotRow.area_reserve_mw)/10,1)+' 万kW':null);
 setMetric('pgmDetailAreaReserveRate',areaPct==null?null:fmt(areaPct,2)+'%');
 setMetric('pgmDetailGeneration',generation!=null?fmt(generation,1)+' 万kW':null);
 setMetric('pgmDetailSolar',solar!=null?fmt(solar,1)+' 万kW':null);
 setMetric('pgmDetailRenewable',ratio==null?null:fmt(ratio,1)+'%');
 setMetric('pgmDetailReserve',widePct==null?null:fmt(widePct,2)+'%');
 $('pgmDetailTimestamp').textContent=(slot.date&&slot.time?'OCCTO '+slot.date+' '+slotRangeLabel(slot.time):'OCCTOコマ未取得')+(gen?' / 発電 '+gen.ts:'');
 $('pgmDetailStatus').textContent=state.replay?'履歴再生':slotRow?'OCCTOコマデータ':'コマデータなし';
 $('pgmDetailStatus').className='pgm-cc-status '+(state.replay?'neutral':slotRow?'good':'warn');
 $('pgmDetailReserveNote').textContent='エリア予備率＝エリア予備力 ÷ エリア需要 × 100。'+(widePct==null?'広域予備率はこのコマのOCCTOブロック値が未公表です':'広域予備率：OCCTO '+(wideReserve.blockNo==null?'広域ブロック':('第'+wideReserve.blockNo+'ブロック'))+'（'+wideReserve.areas.join('・')+'）');
 const fields=[hasDemand?'需要':'',hasSupply?'供給力':'',hasAreaReserve?'予備力':''].filter(Boolean).join('・');
 $('pgmDetailSource').textContent=(fields?'OCCTOエリア別需給：'+fields+'。':'このコマのOCCTOエリア別需給値はありません。')+(gen?' 発電実績：'+(gen.generationSourceName||gen.sourceName||'generation_mix.json')+' · 対象 '+(gen.ts||'時刻不明')+'。'+(gen.warning?' 取得経路：'+gen.warning+'。':''):'')+' 欠損項目は表示せず、推計値で補完しません。';
}

function renderBriefing(snapshot){
 const reserve=uniqueWideBlocks(state.reserveMap).sort((a,b)=>a.rate-b.rate),critical=state.events.filter(e=>e.level==='critical').length,warning=state.events.filter(e=>e.level==='warning').length,stale=safeArray(snapshot.power.areaStatus).filter(x=>['stale','fallback','partial','error'].includes(x.status)),latestStamp=[...snapshot.latest.values()].map(x=>x.ts).sort().pop()||'需給実績なし';
 let lines=[];
 if(reserve.length){const min=reserve[0],max=reserve[reserve.length-1],minName=(min.blockNo==null?'広域ブロック':'第'+min.blockNo+'ブロック')+'（'+min.areas.join('・')+'）';lines.push('OCCTO広域予備率：最低 '+minName+' '+fmt(min.rate,2)+'% / '+min.targetDate+' '+min.time+'。最高 '+fmt(max.rate,2)+'%。')}
 else lines.push('OCCTO広域予備率：未取得。同一時刻の広域予備率ブロック情報を確認してください。');
 lines.push('当日需給実績：'+snapshot.latest.size+'/9エリア。最新掲載時刻 '+latestStamp+'。');
 lines.push('今月CSV・公式公表値の直近実績：'+snapshot.latestAvailable.size+'/9エリア。各数値は記録日時を確認し、本日分とは区別してください。');
 lines.push('データ鮮度：更新遅延・取得注意 '+stale.length+'エリア。取得時刻と対象時刻を分けて確認してください。');
 const solar=state.events.filter(e=>e.source&&e.source.includes('太陽光出力'));if(solar.length)lines.push('再エネ出力制御見通し：'+solar.length+'件の注目情報。見通しは実績値ではありません。');
 lines.push('監視候補：重大 '+critical+'件 / 注意 '+warning+'件。予備率はOCCTO広域予備率ブロック情報のみで判定しています。');
 $('pgmBriefingLocal').textContent=lines.join('\n');$('pgmBriefingMeta').textContent='ローカル自動照合 · '+nowJst()+' JST · AIモデル未実行';
}
function renderRadar(){
 const events=state.events,critical=events.filter(x=>x.level==='critical').length,warning=events.filter(x=>x.level==='warning').length,info=events.filter(x=>x.level==='info').length;
 $('pgmRadarCount').textContent=events.length+' EVENTS';$('pgmRadarSummary').innerHTML='<span class="critical">'+critical+' 重大候補</span><span class="warning">'+warning+' 注意候補</span><span class="info">'+info+' 情報</span>';
 $('pgmRadarDots').innerHTML=events.slice(0,12).map((event,i)=>{const angle=(i*137.5-90)*Math.PI/180,r=18+(i%3)*13,x=50+Math.cos(angle)*r,y=50+Math.sin(angle)*r;return '<i class="pgm-radar-dot '+event.level+'" style="left:'+x+'%;top:'+y+'%" title="'+escapeHtml(event.title)+'"></i>'}).join('');
 $('pgmRadarList').innerHTML=events.length?events.slice(0,8).map(e=>'<li class="'+e.level+'"><span class="pgm-event-level">'+(e.level==='critical'?'重大候補':e.level==='warning'?'注意':'情報')+'</span><div><b>'+escapeHtml(e.title)+'</b><small>'+escapeHtml(e.area)+' · '+escapeHtml(e.detail)+'</small><em>'+escapeHtml(e.source)+'</em></div></li>').join(''):'<li class="pgm-event-empty">現在、設定した監視ルールに該当する候補はありません。データ未取得の項目は別途確認してください。</li>';
}
function drawHistory(){
 const canvas=$('pgmHistoryCanvas');if(!canvas)return;
 const rect=canvas.getBoundingClientRect(),w=Math.max(260,rect.width),h=Math.max(120,rect.height),dpr=Math.min(window.devicePixelRatio||1,2);
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const area=state.selectedArea;
 const valueAt=(stamp,key)=>{const row=state.timelineMap.get(stamp)?.get(area);const value=row?.[key];return value==null||value===''||!Number.isFinite(Number(value))?null:Number(value)};
 const demandValues=state.timeline.map(stamp=>valueAt(stamp,'occtoDemand'));
 const supplyValues=state.timeline.map(stamp=>valueAt(stamp,'occtoSupply'));
 const reserveValues=state.timeline.map(stamp=>valueAt(stamp,'occtoReserve'));
 const generationValues=state.timeline.map(stamp=>valueAt(stamp,'generation'));
 const valid=[...demandValues,...supplyValues,...reserveValues,...generationValues].filter(value=>value!=null&&Number.isFinite(value));
 const idx=state.replay?state.replayIndex:state.timeline.length-1;
 const metric=(label,value)=>value==null?label+' —':label+' '+fmt(value,1);
 const selectedRate=valueAt(state.timeline[idx]||'','areaReserveRate');
 $('pgmHistoryAreaLabel').textContent=area+' · OCCTOエリア別コマ';
 $('pgmHistoryValue').textContent=[metric('需要',demandValues[idx]),metric('供給力',supplyValues[idx]),metric('予備力',reserveValues[idx]),metric('発電',generationValues[idx]),selectedRate==null?'エリア予備率 —':'エリア予備率 '+fmt(selectedRate,2)+'%'].join(' / ');
 if(valid.length<2){
  ctx.fillStyle=getComputedStyle(state.root).getPropertyValue('--muted')||'#9aacbd';
  ctx.fillText(area+'のOCCTOエリア別需給履歴が不足しています',12,30);return;
 }
 const min=Math.min(0,...valid),max=Math.max(1,...valid),pad={l:12,r:12,t:12,b:20};
 const x=i=>pad.l+(w-pad.l-pad.r)*i/Math.max(1,state.timeline.length-1),y=v=>pad.t+(h-pad.t-pad.b)*(1-(v-min)/(max-min));
 ctx.strokeStyle='rgba(150,170,190,.18)';ctx.lineWidth=1;
 for(let n=0;n<4;n++){const yy=pad.t+(h-pad.t-pad.b)*n/3;ctx.beginPath();ctx.moveTo(pad.l,yy);ctx.lineTo(w-pad.r,yy);ctx.stroke()}
 const demandColor=getComputedStyle(state.root).getPropertyValue('--cyan').trim()||'#8ed8b4',supplyColor='#6da8ff',reserveColor='#f08ab5',generationColor='#f4c45e';
 const draw=(values,color,dash,width=2.1)=>{
  ctx.beginPath();let started=false;
  values.forEach((value,index)=>{if(value==null||!Number.isFinite(value)){started=false;return}if(!started){ctx.moveTo(x(index),y(value));started=true}else ctx.lineTo(x(index),y(value))});
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([]);
 };
 draw(demandValues,demandColor,[]);
 draw(supplyValues,supplyColor,[7,3]);
 draw(reserveValues,reserveColor,[2,3]);
 draw(generationValues,generationColor,[5,3]);
 [[demandValues[idx],demandColor],[supplyValues[idx],supplyColor],[reserveValues[idx],reserveColor],[generationValues[idx],generationColor]].forEach(([value,color])=>{
  if(value==null)return;ctx.beginPath();ctx.arc(x(idx),y(value),3.8,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#07110d';ctx.lineWidth=1.5;ctx.stroke();
 });
 ctx.fillStyle=getComputedStyle(state.root).getPropertyValue('--muted')||'#9aacbd';ctx.font='10px system-ui';ctx.textAlign='left';ctx.fillText(shortStamp(state.timeline[0]||''),pad.l,h-4);ctx.textAlign='right';ctx.fillText(shortStamp(state.timeline[state.timeline.length-1]||''),w-pad.r,h-4);
}
function renderTimeline(){
 const slider=$('pgmReplaySlider'),points=state.timeline;if(!points.length){slider.disabled=true;slider.max=0;slider.value=0;$('pgmReplayTime').textContent='履歴データなし';$('pgmReplayRange').textContent='需給実績の履歴がありません';return}
 slider.disabled=points.length<2;slider.max=String(points.length-1);if(!state.replay)state.replayIndex=points.length-1;slider.value=String(state.replayIndex);
 $('pgmReplayTime').textContent=points[state.replayIndex]||'—';$('pgmReplayRange').textContent=shortStamp(points[0])+' 〜 '+shortStamp(points[points.length-1])+' / '+points.length+'時刻 / OCCTO公式コマのみ';
 $('pgmReplayState').textContent=state.playing?'再生中':state.replay?'履歴を選択中':'最新表示';$('pgmReplayLive').disabled=!state.replay;$('pgmReplayBack').disabled=!points.length||state.replayIndex<=0;$('pgmReplayNext').disabled=!points.length||state.replayIndex>=points.length-1;drawHistory();
}
function renderOcctoSlotPanel(snapshot){
 const host=$('pgmOcctoSlotPanel');if(!host)return;
 const records=safeArray(snapshot.occto.records).filter(r=>r&&AREAS.includes(r.area)&&r.targetDate&&r.time),dates=[...new Set(records.map(r=>String(r.targetDate)))].sort();
 const slot=resolveOcctoSlot(snapshot);publishOcctoAreaData(snapshot,slot);
 if(!dates.length){host.innerHTML='<div class="pgm-slot-empty">OCCTOのエリア需要・供給力・予備力データを取得できていません。</div>';return}
 const dayRows=records.filter(r=>String(r.targetDate)===state.occtoDate);
 const times=[...new Set(dayRows.map(r=>String(r.time).padStart(5,'0')))].sort((a,b)=>slotMinutes(a)-slotMinutes(b));
 if(state.occtoTime&&!times.includes(state.occtoTime))times.push(state.occtoTime);
 times.sort((a,b)=>slotMinutes(a)-slotMinutes(b));
 const selected=dayRows.filter(r=>String(r.time).padStart(5,'0')===state.occtoTime),byArea=new Map(selected.map(r=>[r.area,r]));
 const toManKwh=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v)/10,value=v=>v==null?'—':fmt(v,1),coverage=AREAS.filter(a=>byArea.has(a)).length;
 host.innerHTML='<div class="pgm-slot-toolbar"><label>対象日 <select id="pgmOcctoDate">'+dates.map(d=>'<option value="'+escapeHtml(d)+'"'+(d===state.occtoDate?' selected':'')+'>'+escapeHtml(d)+'</option>').join('')+'</select></label><label>対象コマ <select id="pgmOcctoTime">'+times.map(t=>'<option value="'+escapeHtml(t)+'"'+(t===state.occtoTime?' selected':'')+'>'+escapeHtml(slotRangeLabel(t))+'</option>').join('')+'</select></label><span class="pgm-slot-coverage">'+coverage+'/9 エリア · 30分コマ</span></div>'+
 '<div class="pgm-slot-table-wrap"><table class="pgm-slot-table"><thead><tr><th>エリア</th><th>エリア需要</th><th>エリア供給力</th><th>エリア予備力</th><th>エリア予備率</th><th>広域予備率（ブロック）</th><th>広域ブロック</th></tr></thead><tbody>'+
 AREAS.map(area=>{const r=byArea.get(area),areaRate=areaReservePercent(r);return '<tr'+(r?'':' class="is-missing"')+'><th>'+area+'</th><td>'+value(r?toManKwh(r.area_demand_mw):null)+'</td><td>'+value(r?toManKwh(r.area_supply_mw):null)+'</td><td>'+value(r?toManKwh(r.area_reserve_mw):null)+'</td><td>'+(areaRate==null?'—':fmt(areaRate,2)+'%')+'</td><td>'+(r&&r.wide_reserve_rate!=null?fmt(r.wide_reserve_rate,2)+'%':'—')+'</td><td>'+(r&&r.blockNo!=null?'第'+escapeHtml(r.blockNo)+'ブロック':'—')+'</td></tr>'}).join('')+
 '</tbody></table></div><div class="pgm-slot-foot">単位：万kW（OCCTO CSVのMWを10で除算） · 対象 '+escapeHtml(state.occtoDate)+' '+escapeHtml(slotRangeLabel(state.occtoTime))+' · 出典：OCCTO広域予備率Web公表システム · 取得 '+escapeHtml(snapshot.occto.sourceDataUpdated||snapshot.occto.updated||'時刻不明')+'<br>※エリア予備率＝エリア予備力 ÷ エリア需要 × 100（各エリアの値から算出）。広域予備率はOCCTO公表のブロック単位の値で、同一ブロック内のエリアには同じ値が表示されます。両者は別指標です。エリア需要・供給力・予備力は同じ対象コマのエリア別CSV値です。欠損値は推計せず「—」で表示します。</div>';
 const ds=$('pgmOcctoDate'),ts=$('pgmOcctoTime');
 if(ds)ds.onchange=()=>{state.occtoManualSlot=true;state.occtoDate=ds.value;state.occtoTime='';render(currentSnapshot())};
 if(ts)ts.onchange=()=>{state.occtoManualSlot=true;state.occtoTime=ts.value;render(currentSnapshot())};
}

function render(snapshot){
 resolveOcctoSlot(snapshot);
 state.events=buildEvents(snapshot);renderMetrics(snapshot);renderMap(snapshot);renderOcctoSlotPanel(snapshot);renderBriefing(snapshot);renderRadar();renderTimeline();
 $('pgmCommandLastUpdated').textContent='最終照合 '+nowJst()+' JST';$('pgmCommandDeck').dataset.severity=state.events.some(x=>x.level==='critical')?'critical':state.events.some(x=>x.level==='warning')?'warning':'normal';
}
function refresh(){if(!state.root||document.visibilityState==='hidden')return;const snap=currentSnapshot(),before=state.occtoDate+'|'+state.occtoTime;resolveOcctoSlot(snap);const slotChanged=before!==state.occtoDate+'|'+state.occtoTime,sig=dataSignature({...snap.d,occtoGeneration:snap.occtoGeneration,generationMix:snap.generationMix});if(sig===state.lastSignature&&!slotChanged)return;state.lastSignature=sig;buildTimeline(safeArray(snap.occto.records),safeArray(snap.occtoGeneration.records),snap.occto.selectedAt||'');render(snap)}
function stopPlayback(){state.playing=false;if(state.timer){clearInterval(state.timer);state.timer=null}const btn=$('pgmReplayPlay');if(btn)btn.textContent='▶ 再生';const label=$('pgmReplayState');if(label)label.textContent=state.replay?'履歴を選択中':'最新表示'}
function startPlayback(){if(state.timeline.length<2)return;stopPlayback();state.replay=true;state.playing=true;$('pgmReplayPlay').textContent='Ⅱ 停止';const tick=()=>{if(state.replayIndex>=state.timeline.length-1){stopPlayback();return}state.replayIndex++;render(currentSnapshot())};const speed=Number($('pgmReplaySpeed')?.value||1);state.timer=setInterval(tick,Math.max(180,900/speed));render(currentSnapshot())}
function updateReplay(index){stopPlayback();state.replay=true;state.replayIndex=Math.max(0,Math.min(state.timeline.length-1,Number(index)||0));render(currentSnapshot())}
function jumpTab(id){const button=document.querySelector('#mainTabs .tab[data-view="'+id+'"]');if(button)button.click()}
function renderAreaSelection(){const select=$('areaSelect');if(select&&[...select.options].some(o=>o.value===state.selectedArea))select.value=state.selectedArea}
async function loadGenerationMix(){try{const payload=typeof window.PGM_LOAD_GENERATION_MIX==='function'?await window.PGM_LOAD_GENERATION_MIX():(shared().generationMix||null);if(!payload||payload.schemaVersion!==1||!Array.isArray(payload.latestByArea))throw new Error('共有 generation_mix.json データがありません');state.generationMix=payload;state.lastSignature='';refresh();const replayStatus=state.occtoGeneration?'フライトレコーダーOCCTO発電 '+new Set(safeArray(state.occtoGeneration.records).filter(row=>row?.complete===true&&row.generation!=null).map(row=>row.area)).size+'/9エリア':'フライトレコーダーOCCTO発電を確認中';$('pgmSyncStatus').textContent='マップ用電源構成 '+payload.latestByArea.length+'/9エリア · '+replayStatus;}catch(error){$('pgmSyncStatus').textContent='発電実績データ取得失敗：'+error.message+'（前回表示を維持）';}}
async function loadOcctoGeneration(){
 try{
  const payload=typeof window.PGM_LOAD_OCCTO_GENERATION==='function'
   ?await window.PGM_LOAD_OCCTO_GENERATION()
   :(shared().occtoGeneration||await (async()=>{const response=await fetch('./occto_generation.json',{cache:'no-cache'});if(!response.ok)throw new Error('occto_generation.json HTTP '+response.status);return response.json()})());
  if(!payload||payload.schemaVersion!==1||!Array.isArray(payload.records))throw new Error('OCCTO発電実績データの形式が不正です');
  state.occtoGeneration=payload;state.lastSignature='';refresh();
  const complete=payload.records.filter(row=>row&&row.complete===true&&row.generation!=null);
  const areas=[...new Set(complete.map(row=>row.area))];
  const latest=complete.map(row=>String(row.ts)).sort().pop()||'時刻不明';
  const mixAreas=new Set(safeArray(state.generationMix?.latestByArea).map(row=>row.area)).size;$('pgmSyncStatus').textContent='フライトレコーダー発電実績：OCCTO '+areas.length+'/9エリア · 完全コマ '+complete.length.toLocaleString('ja-JP')+'件 · '+latest+' · マップ電源構成 '+mixAreas+'/9エリア · '+(payload.status==='ok'?'正常取得':payload.status==='stale'?'前回取得値':'取得状態注意');
  return payload;
 }catch(error){
  $('pgmSyncStatus').textContent='OCCTO発電実績取得失敗：'+error.message+'（発電系列は欠損表示）';
  console.warn('[PGM] OCCTO generation load failed',error);
  return null;
 }
}
async function syncData(){
 if(state.syncing)return;state.syncing=true;const button=$('pgmCommandSync'),note=$('pgmSyncStatus');button.disabled=true;button.textContent='同期中…';note.textContent='需給・OCCTO・太陽光・価格の各データ取得を確認しています。';
 try{const hooks=window.PGM_RECOVERY_HOOKS||{},jobs=[];if(typeof hooks.power==='function')jobs.push(hooks.power());if(typeof hooks.occto02==='function')jobs.push(hooks.occto02());if(typeof hooks.solar==='function')jobs.push(hooks.solar());if(typeof hooks.imbalance==='function')jobs.push(hooks.imbalance());if(!jobs.length)throw new Error('既存のデータ取得フックが見つかりません');const results=await Promise.allSettled(jobs);const failed=results.filter(x=>x.status==='rejected');await Promise.all([loadGenerationMix(),loadOcctoGeneration()]);state.lastSignature='';refresh();note.textContent=failed.length?'一部未取得 '+failed.length+'件。各元タブの状態も確認してください。':'データ同期要求が完了しました。公表元の更新遅延はそのまま表示します。'}
 catch(error){note.textContent='同期に失敗しました：'+error.message}
 finally{state.syncing=false;button.disabled=false;button.textContent='↻ データ同期'}
}
async function runAiBriefing(){
 if(state.aiBusy)return;
 const now=Date.now();
 if(now-state.lastAiAt<27000){$('pgmBriefingMeta').textContent='AI連続実行を防ぐため27秒以上間隔を空けてください。';return}
 const snap=currentSnapshot();
 state.events=buildEvents(snap);
 const powerRows=[...snap.latest.values()].map(r=>({area:r.area,ts:r.ts,demand:r.demand,supply:r.supply,generation:r.generation,solar:r.solar,wind:r.wind,sourceName:r.sourceName,measurementInterval:r.measurementInterval,sourceUpdated:r.sourceUpdated}));
 const latestCsvRows=[...snap.latestAvailable.values()].map(r=>({area:r.area,ts:r.ts,demand:r.demand,generation:r.generation,solar:r.solar,wind:r.wind,sourceName:r.sourceName,measurementInterval:r.measurementInterval,sourceUpdated:r.sourceUpdated,recordKind:r.recordKind}));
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
   latestAvailableRecords:latestCsvRows,
   areaStatus:safeArray(snap.power.areaStatus).map(x=>({area:x.area,status:x.status,latest:x.latest,latestAvailable:x.latestAvailable,sourceName:x.sourceName,csvUrl:x.csvUrl,measurementInterval:x.latestMeasurementInterval||x.measurementInterval,sourceDataUpdated:x.sourceDataUpdated,warning:String(x.warning||'').slice(0,180),fetchState:x.fetchState}))
  },
  generationMix:{updated:snap.generationMix.updated,source:snap.generationMix.source,records:safeArray(snap.generationMix.latestByArea).map(r=>({area:r.area,ts:r.ts,generation:r.generation,solar:r.solar,wind:r.wind,sourceName:r.sourceName,sourceUrl:r.sourceUrl}))},
  occto:{
   updated:snap.occto.updated,
   sourceDataUpdated:snap.occto.sourceDataUpdated,
   selectedAt:snap.occto.selectedAt,
   defaultTargetDate:snap.occto.defaultTargetDate,
   areas:safeArray(snap.occto.areas).map(x=>({area:x.area,targetDate:x.targetDate,time:x.time,blockNo:x.blockNo,wideReserveRate:x.blockReserveRate})),
   blocks:safeArray(snap.occto.blocks).slice(0,9).map(x=>({label:x.label,blockNo:x.blockNo,areas:x.areas,ts:x.ts,wideReserveRate:x.reserveRate,usageRate:x.usageRate}))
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
  '発電実績を供給力とみなさず、需要との差から予備率を推定しない。表示・判定する予備率はOCCTOの広域予備率ブロック公表値のみ。エリア予備率は使用しない。',
  'latestAvailableRecordsは今月CSVの各エリア最終収録実績であり、recordsの当日実績とは別物。日時を併記し、当日値として扱わない。',
  '発電実績・太陽光・風力は generationMix の各エリア公表コマを使用し、需要の時刻と一致しないときは別々の時刻として扱う。',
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
 const mapSvgMarkup='<svg class="pgm-japan-svg" viewBox="0 0 600 760" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><defs><linearGradient id="pgmLand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b5d8c8" stop-opacity=".42"/><stop offset=".55" stop-color="#6e9bb8" stop-opacity=".2"/><stop offset="1" stop-color="#648bb6" stop-opacity=".12"/></linearGradient><pattern id="pgmMapGrid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0V60" fill="none" stroke="rgba(158,190,211,.16)" stroke-width="1"/></pattern></defs><rect width="600" height="760" fill="url(#pgmMapGrid)"/>'+JAPAN_MAP_PATHS.map(d=>'<path class="pgm-land" d="'+d+'"/>').join('')+'<g class="pgm-map-water-labels"><text x="82" y="385">日本海</text><text x="455" y="604">太平洋</text><text x="494" y="205">オホーツク海</text></g><g class="pgm-map-north-mark" transform="translate(560 55)"><path d="M0 26L0 0M0 0L-6 10M0 0L6 10"/><text x="0" y="-8">N</text></g></svg>';
 const mapLeaderMarkup='<svg class="pgm-map-leaders" viewBox="0 0 600 760" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g>'+MAP_LEADERS.map(v=>'<path d="M'+v[0]+' '+v[1]+' L'+v[2]+' '+v[3]+'"/>').join('')+'</g><g class="pgm-map-anchor-dots">'+MAP_LEADERS.map(v=>'<circle cx="'+v[0]+'" cy="'+v[1]+'" r="4"/>').join('')+'</g></svg>';
 root.innerHTML=[
 '<div class="pgm-cc-head"><div class="pgm-cc-brand"><span class="pgm-cc-mark">PG</span><div><span class="pgm-cc-kicker">NATIONAL POWER GRID · COMMAND CENTER</span><h2>全国統合管制センター</h2><p>9エリアの需給・予備率・データ健全性を横断監視</p></div></div><div class="pgm-cc-actions"><span class="pgm-cc-live"><i></i> LIVE DATA LINK</span><button type="button" id="pgmCommandSync">↻ データ同期</button><button type="button" id="pgmBriefingAI" class="primary">✦ AIブリーフィングを生成</button><button type="button" id="pgmScreenMode">⛶ 大型スクリーン</button></div></div>',
 '<div class="pgm-cc-metrics"><article><span>全国需要（9エリア同時刻）</span><b id="pgmMetricDemand">—</b><small id="pgmMetricDemandNote">共通時刻を確認中</small></article><article><span>OCCTO 広域予備率・最低値</span><b id="pgmMetricReserve">—</b><small id="pgmMetricReserveNote">OCCTOデータ未同期</small></article><article><span>異常・注意候補</span><b id="pgmMetricEvents">—</b><small id="pgmMetricEventsNote">独自監視ルール</small></article><article><span>需給データセット更新</span><b id="pgmMetricUpdated">—</b><small id="pgmMetricUpdatedNote">対象時刻とは異なります</small></article></div>',
 '<div class="pgm-cc-main-grid"><section class="pgm-cc-panel pgm-map-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">REGIONAL SYSTEM MAP</span><h3>日本列島・9エリア需給マップ</h3><p>エリア別の需要・供給力・予備力に加え、OCCTO公表の広域予備率（ブロック単位）を表示します。</p></div><span class="pgm-cc-tag" id="pgmMapTimestamp">データ照合中</span></div>',
 '<div class="pgm-map-toolbar"><span class="pgm-map-source"><i></i> OCCTO · WIDE-AREA RESERVE RATE / AREA BALANCE</span><span class="pgm-map-slot-readout"><span class="pgm-map-slot-label">表示中コマ · OCCTOエリア需給</span><strong id="pgmMapSlotValue">照合中</strong><small id="pgmMapSlotMode">最新利用可能データ</small></span></div>',
 '<div class="pgm-map-plot"><div class="pgm-map-stage">'+mapSvgMarkup+mapLeaderMarkup+'<div class="pgm-map-pins" id="pgmMapPins"></div></div></div>',
 '<div class="pgm-map-legend"><span><i class="good"></i>広域予備率 5%以上</span><span><i class="warn"></i>3〜5%未満</span><span><i class="bad"></i>3%未満・取得データ</span></div>',
 '<div class="pgm-map-foot"><span>日本列島の地理形状を縦横比を保って表示。各ノードはエリア代表点の概略位置です。表示値はOCCTOの同一対象コマのエリア別CSV値です。現在時刻が属する30分区間（例：13:46なら13:30〜14:00）を9エリア共通で選択します。対象コマが未公表の場合は前コマで代用せず空欄にします。広域予備率はOCCTO公表のブロック値です。同じブロックに属するエリアには同じ値を表示します。</span><button type="button" id="pgmOpenReserve">広域予備率を開く ↗</button></div></section>',
 '<div class="pgm-cc-side"><section class="pgm-cc-panel pgm-area-detail"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">AREA INSPECTOR</span><h3 id="pgmDetailArea">東京</h3></div><span class="pgm-cc-status neutral" id="pgmDetailStatus">未取得</span></div>',
 '<div class="pgm-detail-grid"><div><span>エリア需要</span><b id="pgmDetailDemand">—</b></div><div><span>エリア供給力</span><b id="pgmDetailPublishedSupply">—</b></div><div><span>エリア予備力</span><b id="pgmDetailAreaReserve">—</b></div><div><span>エリア予備率</span><b id="pgmDetailAreaReserveRate">—</b></div><div><span>広域予備率（ブロック）</span><b id="pgmDetailReserve">—</b></div><div><span>発電実績</span><b id="pgmDetailGeneration">—</b></div><div><span>太陽光実績</span><b id="pgmDetailSolar">—</b></div><div><span>太陽光＋風力比率</span><b id="pgmDetailRenewable">—</b></div></div><div class="pgm-detail-source"><b>対象時刻</b><span id="pgmDetailTimestamp">—</span></div><div class="pgm-detail-source"><b>予備率の基準</b><span id="pgmDetailReserveNote">—</span></div><p id="pgmDetailSource" class="pgm-detail-note">発電実績と供給力を混同しません。</p><div class="pgm-cc-actions compact"><button type="button" id="pgmOpenArea">エリア需給を開く ↗</button><button type="button" id="pgmOpenSolar">再エネ・抑制を開く ↗</button></div></section>',
 '<section class="pgm-cc-panel pgm-briefing-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">AI OPERATIONS BRIEFING</span><h3>AI運用ブリーフィング</h3></div><span class="pgm-cc-tag">根拠連動</span></div><div class="pgm-briefing-copy" id="pgmBriefingLocal">データ照合後に、全国の重要ポイントを整理します。</div><div class="pgm-briefing-meta" id="pgmBriefingMeta">ローカル自動照合待機中</div></section></div></div>',
 '<section class="pgm-cc-panel pgm-occto-slot-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">OCCTO · AREA BALANCE BY 30-MIN SLOT</span><h3>エリア別需要・供給力・予備力（コマ別）</h3><p>OCCTO公式CSVの各エリア値を、対象日・対象30分コマで完全一致させて表示</p></div><span class="pgm-cc-tag">9 AREAS / 30 MIN</span></div><div id="pgmOcctoSlotPanel"><div class="pgm-slot-empty">OCCTOデータを照合しています。</div></div></section>',
  '<div class="pgm-cc-lower-grid"><section class="pgm-cc-panel pgm-radar-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">ANOMALY & EVENT RADAR</span><h3>異常検知レーダー</h3><p>需給データの変化・予備率・価格・取得状態を監視</p></div><span class="pgm-cc-tag" id="pgmRadarCount">0 EVENTS</span></div>',
 '<div class="pgm-radar-layout"><div class="pgm-radar" aria-label="監視イベントの分布図"><i class="ring r1"></i><i class="ring r2"></i><i class="ring r3"></i><i class="sweep"></i><span class="radar-center">PGM</span><div id="pgmRadarDots"></div></div><div class="pgm-radar-events"><div id="pgmRadarSummary" class="pgm-radar-summary"></div><ul id="pgmRadarList"><li class="pgm-event-empty">イベントを確認しています。</li></ul></div></div><div class="pgm-radar-note">監視ルール：広域予備率ブロック 3%未満=重大候補・5%未満=注意、価格 100円/kWh以上=重大候補・50円以上=注意、30分需要変化 ±15%以上=注意。公的な警報・系統運用判断ではありません。データ品質の注意と需給上の候補を区別しています。</div></section>',
 '<section class="pgm-cc-panel pgm-replay-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">POWER GRID FLIGHT RECORDER</span><h3>電力需給フライトレコーダー</h3><p>蓄積済みの需給実績を時間軸で再生します。</p></div><span class="pgm-cc-tag" id="pgmReplayState">最新表示</span></div>',
 '<div class="pgm-history-value-row"><span id="pgmHistoryAreaLabel">東京 · OCCTOエリア別コマ</span><b id="pgmHistoryValue">—</b></div><div class="pgm-history-chart"><canvas id="pgmHistoryCanvas" aria-label="選択エリアの需要・供給力・予備力・発電実績の履歴推移" role="img"></canvas></div><div class="pgm-history-legend"><span><i class="demand"></i>需要</span><span><i class="supply"></i>供給力</span><span><i class="reserve"></i>予備力</span><span><i class="generation"></i>発電実績</span></div><div class="pgm-replay-note">需要・供給力・予備力・エリア予備率・広域予備率はOCCTO「エリア別需要・供給力・予備力」の公表値、発電実績はOCCTO「ユニット別発電実績」のみを使用します。発電量（kWh/30分）は30分平均の万kWに換算し、コマ終了時刻に整列します。OCCTO未収録期間・未公表コマ・ユニット欠測は「—」とし、各社CSVやData Hubで補完しません。最新公表コマ（selectedAt）より先の当日予測コマも履歴から除外します。</div><div class="pgm-replay-time" id="pgmReplayTime">履歴データ確認中</div><input type="range" id="pgmReplaySlider" min="0" max="0" value="0" disabled aria-label="需給履歴の再生位置"><div class="pgm-replay-range" id="pgmReplayRange">履歴を読み込み中</div>',
 '<div class="pgm-replay-controls"><button type="button" id="pgmReplayBack">◀ 1コマ</button><button type="button" id="pgmReplayPlay" class="primary">▶ 再生</button><button type="button" id="pgmReplayNext">1コマ ▶</button><label>再生速度 <select id="pgmReplaySpeed"><option value=".5">0.5倍</option><option value="1" selected>1倍</option><option value="2">2倍</option><option value="4">4倍</option></select></label><button type="button" id="pgmReplayLive">● 最新に戻る</button></div><div class="pgm-replay-note">再生中は、選択時刻の9エリア需給を地図にも反映します。OCCTO予備率は日付・時刻が完全一致するデータがある場合だけ表示します。</div></section></div>',
 '<div class="pgm-cc-footer"><span>POWER GRID MONITOR · NATIONAL OPERATIONS</span><span id="pgmCommandLastUpdated">最終照合待機中</span><span id="pgmSyncStatus">追加データは「データ同期」から取得できます。</span></div><button type="button" class="pgm-screen-exit" id="pgmScreenExit">⤢ 通常画面へ戻る</button>'
 ].join('');
 overview.insertAdjacentElement('afterbegin',root);state.root=root;$('pgmCommandBoot')?.remove();
 root.addEventListener('click',event=>{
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
 refresh();loadGenerationMix();loadOcctoGeneration();setInterval(refresh,15000);setInterval(loadGenerationMix,60000);setInterval(loadOcctoGeneration,5*60*1000);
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