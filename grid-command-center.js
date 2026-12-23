/* PGM National Command Center — live regional map, briefing, replay and anomaly radar. */
(() => {
'use strict';
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州'];
const POS={'北海道':[78,14],'東北':[81,38],'東京':[82,52],'中部':[63,70],'北陸':[34,47],'関西':[49,80],'中国':[15,67],'四国':[40,94],'九州':[13,84]};
const JAPAN_MAP_PATHS=["M171.9 450.6L170.4 452.3L167.7 451.8L166.1 449.3L166.6 446.5L169.5 444.4L172.2 448.7L171.9 450.6Z","M331.0 376.2L327.2 375.8L329.1 374.7L330.3 369.4L327.9 368.2L328.0 364.4L336.1 353.5L334.5 364.5L338.4 365.0L335.9 372.4L331.0 376.2Z","M221.9 538.7L218.4 542.7L215.4 542.4L213.4 538.5L218.7 530.3L224.2 527.0L221.0 533.7L221.9 538.7Z","M83.9 723.9L80.3 724.9L78.3 723.8L76.4 718.1L79.9 714.6L85.5 719.1L83.9 723.9Z","M94.7 717.7L91.9 718.2L91.9 715.6L94.3 705.1L97.9 697.9L97.8 706.4L94.7 717.7Z","M66.6 633.4L64.1 635.1L62.7 632.8L64.6 630.6L63.3 628.1L64.3 620.0L69.4 619.1L70.4 628.3L66.6 633.4Z","M40.9 546.3L38.9 548.2L38.0 545.3L38.9 537.2L42.8 538.9L40.9 546.3Z","M44.3 535.7L43.7 537.9L40.5 535.0L42.4 524.1L46.4 520.4L47.2 527.1L44.2 532.8L44.3 535.7Z","M21.3 607.9L22.5 609.2L26.8 608.9L28.6 614.0L25.3 614.7L24.0 617.0L22.2 616.2L20.8 613.5L21.3 607.9Z","M76.2 624.5L73.4 624.7L71.7 622.7L75.7 619.7L78.8 620.3L76.2 624.5Z","M418.3 30.7L417.1 33.6L415.1 24.6L417.8 25.3L418.3 30.7Z","M425.5 40.5L423.2 40.8L420.7 38.9L420.3 36.5L422.2 34.6L425.9 37.8L425.5 40.5Z","M367.4 180.3L365.9 180.1L365.8 174.8L369.9 173.2L367.4 180.3Z","M203.3 529.8L200.1 532.5L197.8 528.1L202.4 527.4L203.9 528.0L203.3 529.8Z","M34.5 605.3L33.7 605.8L31.9 600.2L35.5 591.9L37.8 598.3L34.5 605.3Z","M47.7 587.7L43.9 589.9L46.8 582.8L50.2 581.4L47.7 587.7Z","M57.5 563.6L55.2 565.5L53.6 564.0L55.0 558.5L56.8 559.9L57.5 563.6Z","M136.5 554.5L138.1 556.2L142.2 556.0L139.5 559.0L134.7 557.8L134.7 554.4L136.5 554.5Z","M506.4 86.6L515.2 87.3L527.4 94.3L534.9 95.3L539.9 92.8L555.8 76.9L555.3 81.4L548.0 98.0L547.2 102.8L548.5 107.5L554.9 124.1L559.6 125.1L565.6 120.1L570.7 120.2L564.0 124.6L560.2 130.0L555.1 129.9L541.5 138.0L532.2 140.4L518.3 139.2L511.0 143.5L498.6 156.5L493.7 164.7L490.0 180.1L487.6 184.0L483.6 183.0L464.3 172.1L443.2 157.4L429.0 158.8L415.6 168.3L406.7 158.4L399.4 158.3L395.2 164.0L394.5 170.5L400.9 177.9L407.5 178.6L420.8 193.0L416.0 196.1L405.1 192.5L399.7 199.1L396.3 206.1L392.6 209.0L386.7 210.0L383.9 203.5L387.5 188.0L385.8 180.9L378.7 171.2L379.5 157.2L380.5 154.1L387.7 150.3L397.8 140.1L399.6 135.7L396.7 130.3L396.6 124.1L399.6 122.4L410.2 128.5L420.4 129.7L425.5 128.8L428.0 125.1L429.2 120.5L428.7 108.4L436.6 91.1L437.1 79.9L440.4 69.8L441.0 59.0L439.0 48.7L434.7 38.8L437.4 27.5L442.5 25.8L446.0 22.6L461.3 40.3L476.3 61.2L489.2 73.8L506.4 86.6Z","M101.6 570.3L107.7 571.7L114.7 568.0L118.3 570.3L118.7 574.9L113.2 585.4L124.7 586.3L123.1 592.6L126.4 595.8L125.1 599.2L128.3 601.7L128.1 603.4L119.4 616.7L117.1 622.6L110.7 649.4L110.7 659.1L106.8 671.4L98.3 669.9L97.1 672.6L99.2 678.2L92.9 684.8L85.9 689.3L89.3 677.6L86.5 663.4L89.5 661.3L88.8 657.5L85.0 657.0L81.8 664.1L81.3 671.5L84.6 677.7L82.8 681.8L70.4 676.6L68.7 671.2L73.4 669.3L74.3 662.3L70.0 654.6L70.2 639.8L74.2 637.4L76.6 633.9L84.5 615.5L79.9 613.8L82.2 610.2L81.5 605.7L78.1 600.2L76.2 593.7L71.6 589.8L68.1 593.2L69.5 597.4L69.6 604.8L74.4 604.8L74.9 611.7L71.9 612.9L68.9 609.6L65.7 608.5L56.6 617.7L58.5 610.6L54.1 603.7L53.7 595.2L58.5 602.9L60.8 604.8L63.7 604.8L60.7 597.0L50.6 587.1L51.5 582.2L53.1 581.2L59.0 583.2L58.4 577.9L66.3 574.0L69.4 570.5L72.8 570.5L75.7 568.8L79.5 559.6L86.9 555.3L94.5 557.9L97.9 567.0L101.6 570.3Z","M203.4 540.2L207.9 542.1L212.4 541.6L212.3 550.0L214.2 555.3L213.6 559.0L215.6 560.3L204.1 570.0L199.8 577.8L197.8 586.6L190.7 577.4L187.3 575.3L180.2 574.5L169.2 581.4L164.7 594.2L160.5 598.7L159.3 605.3L155.8 609.3L148.5 608.9L150.7 602.5L143.8 601.8L143.8 597.6L141.7 595.3L144.4 584.5L141.0 582.8L141.2 578.2L129.0 582.4L148.6 566.3L153.1 552.3L157.9 547.6L159.7 547.9L164.3 555.3L166.2 555.1L171.2 553.1L175.1 553.3L178.6 551.2L180.6 545.8L179.3 540.8L182.6 541.1L190.3 536.0L194.4 535.5L203.4 540.2Z","M423.3 212.9L424.6 213.7L430.6 211.4L428.8 225.6L429.8 242.7L430.8 247.9L436.7 254.2L441.5 262.6L447.7 285.6L447.3 302.3L444.8 316.9L437.1 323.2L433.5 332.9L431.0 349.4L419.5 352.5L414.8 361.2L413.7 370.3L417.2 392.5L416.1 408.7L415.0 413.9L409.3 421.0L407.4 426.3L404.1 436.9L402.4 449.4L403.9 457.3L412.0 472.7L404.5 475.6L398.6 482.5L397.3 493.7L395.4 497.7L385.9 504.2L381.5 510.6L379.0 509.9L377.6 508.0L379.0 505.5L378.4 492.4L381.0 490.1L387.1 479.1L383.6 475.3L378.7 475.7L377.2 477.8L376.6 483.2L372.8 487.2L373.3 491.3L375.8 494.4L373.6 499.1L372.4 499.5L367.2 492.3L360.0 493.2L356.3 498.9L354.8 513.4L351.4 519.9L346.8 523.5L344.4 519.8L345.7 507.2L348.9 504.8L346.3 501.6L343.0 500.3L338.5 502.0L328.1 518.3L326.1 524.6L319.3 522.5L305.4 521.4L290.0 525.2L290.5 523.4L297.2 519.6L296.8 516.5L289.0 516.8L286.8 513.6L286.2 518.8L283.9 518.3L283.3 507.0L284.7 504.4L281.7 503.7L278.1 506.7L273.1 520.8L275.7 524.9L284.2 532.1L283.3 537.1L266.6 543.9L253.3 572.2L246.2 575.6L238.5 572.5L228.1 551.7L227.2 538.7L233.9 532.8L237.2 526.8L237.3 523.6L235.4 521.9L225.3 523.0L215.7 516.8L210.7 516.6L199.9 519.2L191.0 527.7L174.2 532.1L164.6 538.1L160.6 536.8L149.0 540.7L141.5 535.7L138.0 537.1L135.6 541.6L132.7 559.4L119.7 549.6L111.2 551.1L103.4 554.4L98.3 551.0L93.4 553.1L92.5 540.0L96.1 533.9L107.3 533.0L115.5 523.7L123.4 518.6L136.3 505.0L147.8 491.9L150.3 486.8L157.5 482.5L168.6 480.4L172.0 484.9L179.7 482.5L191.4 482.7L198.9 481.2L206.6 477.1L220.2 475.5L229.6 471.6L232.5 472.8L231.4 478.8L234.5 481.8L245.8 482.9L252.9 478.1L259.1 470.7L256.7 465.8L256.2 460.4L258.2 454.6L261.0 449.7L267.5 443.4L278.3 425.9L280.0 416.3L279.0 404.9L283.0 396.4L298.3 390.0L298.8 393.9L292.9 401.0L285.6 406.1L284.8 408.6L287.8 412.8L288.5 421.5L292.0 424.4L295.9 425.4L299.0 424.6L304.5 416.2L330.2 404.0L340.2 392.3L348.3 375.2L359.9 367.6L363.6 363.4L368.7 344.9L377.7 327.4L381.2 311.5L385.2 303.1L386.1 293.3L383.8 282.7L382.2 281.3L377.9 281.6L375.7 279.6L376.2 277.9L381.1 275.0L384.4 264.0L381.6 251.4L382.9 245.1L384.9 242.3L390.4 240.4L393.0 237.1L395.0 229.7L394.1 222.6L396.4 219.4L404.1 221.0L405.7 234.9L408.0 237.8L409.6 237.6L412.0 233.2L414.0 232.7L419.8 235.4L423.2 230.5L423.8 220.5L422.4 218.8L409.6 223.6L409.7 218.3L411.5 210.4L414.0 206.7L419.4 209.0L423.3 212.9Z"];
const MAP_LEADERS=[[427,135,468,106],[412,357,486,289],[374,475,492,395],[285,498,378,532],[276,434,204,357],[240,520,294,608],[143,534,90,509],[193,536,240,714],[77,571,78,638]];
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
 const put=(area,rawRate,meta={})=>{
  const rate=Number(rawRate);
  if(!AREAS.includes(area)||rawRate==null||rawRate===''||!Number.isFinite(rate))return;
  const members=safeArray(meta.areas).filter(x=>AREAS.includes(x));
  map.set(area,{area,rate,blockRate:rate,blockNo:meta.blockNo==null?null:Number(meta.blockNo),blockLabel:meta.blockLabel||members.join('・'),areas:members.length?members:[area],time:meta.time||'',targetDate:meta.targetDate||'',source:'OCCTO・広域予備率'});
 };
 if(overrideStamp){
  const date=overrideStamp.slice(0,10),time=overrideStamp.slice(11,16);
  const rows=records.filter(r=>r.targetDate===date&&String(r.time||'').padStart(5,'0')===time&&AREAS.includes(r.area));
  rows.forEach(r=>{
   const members=rows.filter(x=>String(x.blockNo)===String(r.blockNo)).map(x=>x.area);
   put(r.area,r.wide_reserve_rate,{blockNo:r.blockNo,areas:members,time:r.time,targetDate:r.targetDate});
  });
  return map;
 }
 safeArray(occto?.blocks).forEach(block=>{
  const members=safeArray(block.areas).filter(area=>AREAS.includes(area));
  members.forEach(area=>put(area,block.reserveRate,{blockNo:block.blockNo,blockLabel:block.label,areas:members,time:block.time||(block.ts||'').slice(11,16),targetDate:block.targetDate||(block.ts||'').slice(0,10)}));
 });
 if(map.size)return map;
 safeArray(occto?.areas).forEach(row=>put(row.area,row.blockReserveRate,{blockNo:row.blockNo,blockLabel:row.blockLabel,areas:row.areas,time:row.time||'',targetDate:row.targetDate||''}));
 if(map.size)return map;
 const target=String(occto?.defaultTargetDate||''),now=new Date(),limit=now.getHours()*60+now.getMinutes()+30;
 const parseTime=t=>{const p=String(t||'').split(':').map(Number);return(p[0]||0)*60+(p[1]||0)};
 const rows=records.filter(r=>r.targetDate===target&&AREAS.includes(r.area)),latest=new Map();
 rows.forEach(row=>{
  const t=parseTime(row.time);if(t>limit)return;
  const rate=Number(row.wide_reserve_rate);
  if(row.wide_reserve_rate==null||row.wide_reserve_rate===''||!Number.isFinite(rate))return;
  const old=latest.get(row.area);if(!old||t>old.t)latest.set(row.area,{t,row});
 });
 const selected=[...latest.values()].map(x=>x.row);
 selected.forEach(row=>{
  const members=selected.filter(x=>String(x.blockNo)===String(row.blockNo)).map(x=>x.area);
  put(row.area,row.wide_reserve_rate,{blockNo:row.blockNo,areas:members,time:row.time,targetDate:row.targetDate});
 });
 return map;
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
function currentSnapshot(){const d=shared(),power=d.power||{},occto=d.occto||{};const latest=latestByArea(power.records);state.latestMap=latest;state.statusMap=new Map(safeArray(power.areaStatus).map(x=>[x.area,x]));state.reserveMap=reserveSnapshot(occto);return {d,power,occto,solar:d.solar||{},imbalance:d.imbalanceMonth||{},index:d.imbalanceIndex||{},latest}}
function areaStatusLabel(status){if(status==='error')return ['取得エラー','bad'];if(status==='stale')return ['更新遅延','warn'];if(status==='fallback')return ['前回値','warn'];if(status==='partial')return ['一部欠損','warn'];if(status==='ok')return ['正常','good'];return ['状態不明','neutral']}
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
 const coverage=AREAS.filter(area=>!latest.has(area));if(coverage.length)events.push({level:'warning',area:'全国',title:'需給実績の未取得エリア',detail:coverage.join('・'),source:'data.json・収録状況'});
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
 $('pgmMetricUpdated').textContent=(snapshot.power.updated||'更新時刻不明').replace('T',' ').replace('+09:00',' JST');$('pgmMetricUpdatedNote').textContent=rows.length+' / 9エリアの最新需給実績';
}
function statusForArea(area,row,reserve){if(reserve&&reserve.rate<3)return 'bad';if(reserve&&reserve.rate<5)return 'warn';const status=state.statusMap.get(area)?.status;if(status==='error')return 'bad';if(status==='stale'||status==='fallback'||status==='partial')return 'warn';return row?'good':'neutral'}
function renderMap(snapshot){
 const host=$('pgmMapPins');if(!host)return;
 const viewMap=state.replay?state.timelineMap.get(state.timeline[state.replayIndex])||new Map():snapshot.latest;state.selectedSnapshot=viewMap;
 const replayReserve=state.replay?reserveSnapshot(snapshot.occto,state.timeline[state.replayIndex]):state.reserveMap;
 host.innerHTML=AREAS.map(area=>{
  const row=viewMap.get(area),reserve=replayReserve.get(area),cls=statusForArea(area,row,reserve),demand=row?fmt(row.demand,0):'—',rate=reserve?fmt(reserve.rate,1):'—',block=reserve?.blockNo==null?'WIDE':'BLK '+reserve.blockNo,pos=POS[area]||[50,50];
  const rateText=reserve?rate+'%':'未取得';
  return '<button type="button" class="pgm-map-pin '+cls+(area===state.selectedArea?' is-selected':'')+'" data-area="'+area+'" style="left:'+pos[0]+'%;top:'+pos[1]+'%" aria-label="'+area+'、OCCTO広域予備率 '+rateText+'、需要 '+demand+' 万kW">'+
   '<span class="pgm-map-pin-top"><span class="pgm-map-area">'+area+'</span><span class="pgm-map-block">'+block+'</span></span>'+
   '<strong>'+(reserve?rate+'%':'—')+'</strong><span class="pgm-map-demand">需要 '+demand+' <small>万kW</small></span></button>';
 }).join('');
 renderAreaDetail(snapshot,viewMap,replayReserve);
 $('pgmMapTimestamp').textContent=state.replay?'履歴再生 · '+state.timeline[state.replayIndex]:'需給 '+(snapshot.power.updated||'更新時刻不明')+' / 広域予備率 '+(snapshot.occto.selectedAt||'未取得');
}
function renderAreaDetail(snapshot,viewMap,reserveMap){
 const row=viewMap.get(state.selectedArea),reserve=reserveMap.get(state.selectedArea),status=state.statusMap.get(state.selectedArea),solar=(Number(row?.solar)||0)+(Number(row?.wind)||0),ratio=Number(row?.generation)>0?solar/Number(row.generation)*100:null,st=areaStatusLabel(status?.status);
 $('pgmDetailArea').textContent=state.selectedArea;$('pgmDetailDemand').textContent=row?fmt(row.demand,1)+' 万kW':'—';$('pgmDetailGeneration').textContent=row?fmt(row.generation,1)+' 万kW':'—';$('pgmDetailRenewable').textContent=ratio==null?'—':fmt(ratio,1)+'%';$('pgmDetailReserve').textContent=reserve?fmt(reserve.rate,2)+'%':'—';
 $('pgmDetailTimestamp').textContent=row?row.ts:(state.replay?'この時刻の需給データなし':'未取得');$('pgmDetailStatus').textContent=state.replay?'履歴表示':st[0];$('pgmDetailStatus').className='pgm-cc-status '+(state.replay?'neutral':st[1]);
 $('pgmDetailReserveNote').textContent=reserve?(reserve.blockNo==null?'広域ブロック':('第'+reserve.blockNo+'ブロック'))+' · '+(reserve.blockLabel||reserve.areas.join('・'))+' · '+reserve.targetDate+' '+reserve.time:'同一対象時刻のOCCTO広域予備率はありません';
 $('pgmDetailSource').textContent='表示値はOCCTOの広域予備率ブロック公表値です。同じブロックに属するエリアは同一の予備率を表示します。エリア予備率は使用していません。'+(state.replay?' 需給実績は選択した履歴時刻を表示しています。':'');
}
function renderBriefing(snapshot){
 const reserve=uniqueWideBlocks(state.reserveMap).sort((a,b)=>a.rate-b.rate),critical=state.events.filter(e=>e.level==='critical').length,warning=state.events.filter(e=>e.level==='warning').length,stale=safeArray(snapshot.power.areaStatus).filter(x=>['stale','fallback','partial','error'].includes(x.status)),latestStamp=[...snapshot.latest.values()].map(x=>x.ts).sort().pop()||'需給実績なし';
 let lines=[];
 if(reserve.length){const min=reserve[0],max=reserve[reserve.length-1],minName=(min.blockNo==null?'広域ブロック':'第'+min.blockNo+'ブロック')+'（'+min.areas.join('・')+'）';lines.push('OCCTO広域予備率：最低 '+minName+' '+fmt(min.rate,2)+'% / '+min.targetDate+' '+min.time+'。最高 '+fmt(max.rate,2)+'%。')}
 else lines.push('OCCTO広域予備率：未取得。同一時刻の広域予備率ブロック情報を確認してください。');
 lines.push('需給実績：'+snapshot.latest.size+'/9エリア。最新掲載時刻 '+latestStamp+'。');lines.push('データ鮮度：更新遅延・取得注意 '+stale.length+'エリア。取得時刻と対象時刻を分けて確認してください。');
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
   areas:safeArray(snap.occto.areas).map(x=>({area:x.area,targetDate:x.targetDate,time:x.time,demandMW:x.demandMW,supplyMW:x.supplyMW,reserveMW:x.reserveMW,wideReserveRate:x.blockReserveRate})),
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
 const mapSvgMarkup='<svg class="pgm-japan-svg" viewBox="0 0 600 760" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="pgmLand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b5d8c8" stop-opacity=".42"/><stop offset=".55" stop-color="#6e9bb8" stop-opacity=".2"/><stop offset="1" stop-color="#648bb6" stop-opacity=".12"/></linearGradient><pattern id="pgmMapGrid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0V60" fill="none" stroke="rgba(158,190,211,.16)" stroke-width="1"/></pattern></defs><rect width="600" height="760" fill="url(#pgmMapGrid)"/>'+JAPAN_MAP_PATHS.map(d=>'<path class="pgm-land" d="'+d+'"/>').join('')+'<g class="pgm-map-water-labels"><text x="82" y="385">日本海</text><text x="455" y="604">太平洋</text><text x="494" y="205">オホーツク海</text></g><g class="pgm-map-north-mark" transform="translate(560 55)"><path d="M0 26L0 0M0 0L-6 10M0 0L6 10"/><text x="0" y="-8">N</text></g></svg>';
 const mapLeaderMarkup='<svg class="pgm-map-leaders" viewBox="0 0 600 760" preserveAspectRatio="none" aria-hidden="true"><g>'+MAP_LEADERS.map(v=>'<path d="M'+v[0]+' '+v[1]+' L'+v[2]+' '+v[3]+'"/>').join('')+'</g><g class="pgm-map-anchor-dots">'+MAP_LEADERS.map(v=>'<circle cx="'+v[0]+'" cy="'+v[1]+'" r="4"/>').join('')+'</g></svg>';
 root.innerHTML=[
 '<div class="pgm-cc-head"><div class="pgm-cc-brand"><span class="pgm-cc-mark">PG</span><div><span class="pgm-cc-kicker">NATIONAL POWER GRID · COMMAND CENTER</span><h2>全国統合管制センター</h2><p>9エリアの需給・予備率・データ健全性を横断監視</p></div></div><div class="pgm-cc-actions"><span class="pgm-cc-live"><i></i> LIVE DATA LINK</span><button type="button" id="pgmCommandSync">↻ データ同期</button><button type="button" id="pgmBriefingAI" class="primary">✦ AIブリーフィングを生成</button><button type="button" id="pgmScreenMode">⛶ 大型スクリーン</button></div></div>',
 '<div class="pgm-cc-metrics"><article><span>全国需要（9エリア同時刻）</span><b id="pgmMetricDemand">—</b><small id="pgmMetricDemandNote">共通時刻を確認中</small></article><article><span>OCCTO 広域予備率・最低値</span><b id="pgmMetricReserve">—</b><small id="pgmMetricReserveNote">OCCTOデータ未同期</small></article><article><span>異常・注意候補</span><b id="pgmMetricEvents">—</b><small id="pgmMetricEventsNote">独自監視ルール</small></article><article><span>需給データセット更新</span><b id="pgmMetricUpdated">—</b><small id="pgmMetricUpdatedNote">対象時刻とは異なります</small></article></div>',
 '<div class="pgm-cc-main-grid"><section class="pgm-cc-panel pgm-map-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">REGIONAL SYSTEM MAP</span><h3>日本列島・9エリア需給マップ</h3><p>地理的位置に合わせた需給ノードと、OCCTO広域予備率ブロックを表示します。</p></div><span class="pgm-cc-tag" id="pgmMapTimestamp">データ照合中</span></div>',
 '<div class="pgm-map-toolbar"><span class="pgm-map-source"><i></i> OCCTO · WIDE-AREA RESERVE</span><span class="pgm-map-toolbar-note">JAPAN / 9 AREAS</span></div>',
 '<div class="pgm-map-plot">'+mapSvgMarkup+mapLeaderMarkup+'<div class="pgm-map-pins" id="pgmMapPins"></div></div>',
 '<div class="pgm-map-legend"><span><i class="good"></i>広域予備率 5%以上</span><span><i class="warn"></i>3〜5%未満</span><span><i class="bad"></i>3%未満・取得エラー</span></div>',
 '<div class="pgm-map-foot"><span>地図輪郭：Natural Earth 1:50mを簡略化。各エリアの位置は代表点の概略で、連系線・潮流・正確な供給区域境界は示していません。予備率はOCCTO広域予備率ブロックの公表値です。</span><button type="button" id="pgmOpenReserve">広域予備率を開く ↗</button></div></section>',
 '<div class="pgm-cc-side"><section class="pgm-cc-panel pgm-area-detail"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">AREA INSPECTOR</span><h3 id="pgmDetailArea">東京</h3></div><span class="pgm-cc-status neutral" id="pgmDetailStatus">未取得</span></div>',
 '<div class="pgm-detail-grid"><div><span>需要</span><b id="pgmDetailDemand">—</b></div><div><span>発電実績</span><b id="pgmDetailGeneration">—</b></div><div><span>太陽光＋風力比率</span><b id="pgmDetailRenewable">—</b></div><div><span>OCCTO広域予備率</span><b id="pgmDetailReserve">—</b></div></div><div class="pgm-detail-source"><b>対象時刻</b><span id="pgmDetailTimestamp">—</span></div><div class="pgm-detail-source"><b>予備率の基準</b><span id="pgmDetailReserveNote">—</span></div><p id="pgmDetailSource" class="pgm-detail-note">発電実績と供給力を混同しません。</p><div class="pgm-cc-actions compact"><button type="button" id="pgmOpenArea">エリア需給を開く ↗</button><button type="button" id="pgmOpenSolar">再エネ・抑制を開く ↗</button></div></section>',
 '<section class="pgm-cc-panel pgm-briefing-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">AI OPERATIONS BRIEFING</span><h3>AI運用ブリーフィング</h3></div><span class="pgm-cc-tag">根拠連動</span></div><div class="pgm-briefing-copy" id="pgmBriefingLocal">データ照合後に、全国の重要ポイントを整理します。</div><div class="pgm-briefing-meta" id="pgmBriefingMeta">ローカル自動照合待機中</div></section></div></div>',
 '<div class="pgm-cc-lower-grid"><section class="pgm-cc-panel pgm-radar-panel"><div class="pgm-cc-panel-head"><div><span class="pgm-cc-kicker">ANOMALY & EVENT RADAR</span><h3>異常検知レーダー</h3><p>需給データの変化・予備率・価格・取得状態を監視</p></div><span class="pgm-cc-tag" id="pgmRadarCount">0 EVENTS</span></div>',
 '<div class="pgm-radar-layout"><div class="pgm-radar" aria-label="監視イベントの分布図"><i class="ring r1"></i><i class="ring r2"></i><i class="ring r3"></i><i class="sweep"></i><span class="radar-center">PGM</span><div id="pgmRadarDots"></div></div><div class="pgm-radar-events"><div id="pgmRadarSummary" class="pgm-radar-summary"></div><ul id="pgmRadarList"><li class="pgm-event-empty">イベントを確認しています。</li></ul></div></div><div class="pgm-radar-note">監視ルール：広域予備率ブロック 3%未満=重大候補・5%未満=注意、価格 100円/kWh以上=重大候補・50円以上=注意、30分需要変化 ±15%以上=注意。公的な警報・系統運用判断ではありません。データ品質の注意と需給上の候補を区別しています。</div></section>',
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