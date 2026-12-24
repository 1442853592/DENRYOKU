/* National weather center — Google Search-style visual forecast card, backed by official/model feeds. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州','沖縄'];
const MODEL_LABELS={jma_msm:'気象庁 MSM',ecmwf:'ECMWF IFS',gfs:'NOAA GFS',icon:'DWD ICON'};
const MODEL_ORDER=['ecmwf','jma_msm','gfs','icon'];
const PROVIDERS=[
 {id:'jma',name:'気象庁',kind:'公式予報・警報',url:'https://www.jma.go.jp/bosai/forecast/',role:'発表主体の公式予報・警報'},
 {id:'weathernews',name:'ウェザーニュース',kind:'WxTech公式API',url:'https://wxtech.weathernews.com/products/data/api/',role:'高解像度メッシュ予報（APIキー必要）'},
 {id:'yahoo',name:'Yahoo!天気',kind:'公式降水ナウキャストAPI',url:'https://developer.yahoo.co.jp/webapi/map/openlocalplatform/v1/weather.html',role:'降水ナウキャスト（APIキー必要）'},
 {id:'open_meteo',name:'Open-Meteo',kind:'数値予報モデル集約',url:'https://open-meteo.com/',role:'JMA・ECMWF・GFS・ICONのモデル出力'},
 {id:'met_no',name:'MET Norway',kind:'国家気象機関API',url:'https://api.met.no/weatherapi/locationforecast/2.0/documentation',role:'独立した国家気象機関の予報'},
 {id:'jwa',name:'日本気象協会 / tenki.jp',kind:'契約API',url:'https://weather-jwa.jp/service/weather_api',role:'Weather Data API契約が必要。tenki.jp画面の自動取得は行いません'}
];
const METRICS={
 temperature:{label:'気温',key:'temperature_2m',unit:'°C',digits:1,summary:'時間ごとの気温予報'},
 precipitation:{label:'降水',key:'precipitation',unit:'mm',digits:1,summary:'時間ごとの予想降水量'},
 wind:{label:'風',key:'wind_speed_10m',unit:'m/s',digits:1,summary:'時間ごとの風速予報'},
 humidity:{label:'湿度',key:'relative_humidity_2m',unit:'%',digits:0,summary:'時間ごとの相対湿度予報'}
};
let data=null,area='東京',busy=false,promise=null;
let selectedForecastDate='',selectedMetric='temperature';
const n=(v,d=1)=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('ja-JP',{maximumFractionDigits:d,minimumFractionDigits:d});
const s=(v,otherwise='—')=>v===null||v===undefined||v===''?otherwise:String(v);
const stamp=v=>{if(!v)return '—';const m=String(v).match(/(\d{2})-(\d{2})[T ](\d{2}):?(\d{2})?/);return m?m[1]+'/'+m[2]+' '+m[3]+(m[4]?':'+m[4]:''):String(v)};
const region=()=>data?.regions?.find(x=>x.area===area)||null;
const provider=id=>data?.providers?.[id]||{};
function node(parent,tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;parent.appendChild(el);return el}
function jstToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function rowDate(row){
 const raw=String(row?.time||'');
 if(!raw)return '';
 if(/Z$|[+-]\d{2}:\d{2}$/.test(raw)){
  const d=new Date(raw);if(!Number.isFinite(d.getTime()))return raw.slice(0,10);
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
 }
 return raw.slice(0,10);
}
function rowHour(row){
 const raw=String(row?.time||'');
 if(!raw)return '—';
 if(/Z$|[+-]\d{2}:\d{2}$/.test(raw)){
  const d=new Date(raw);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',hourCycle:'h23'}).format(d)+'時':'—';
 }
 const match=raw.match(/T(\d{2}):/);return match?String(Number(match[1]))+'時':'—';
}
function day(v){return v?new Date(String(v)+'T12:00:00+09:00').toLocaleDateString('ja-JP',{month:'numeric',day:'numeric',weekday:'short',timeZone:'Asia/Tokyo'}):'—'}
function weatherCodeLabel(code){
 const c=Number(code);
 if(!Number.isFinite(c))return '天気予報';
 if(c>=100&&c<1000){const group=Math.floor(c/100);return group===1?'晴れ':group===2?'くもり':group===3?'雨':group===4?'雪':'天気予報'}
 if(c===0)return '快晴';
 if(c===1)return 'おおむね晴れ';
 if(c===2)return '晴れ時々くもり';
 if(c===3)return 'くもり';
 if(c===45||c===48)return '霧';
 if([51,53,55,56,57].includes(c))return '霧雨';
 if([61,63,65,66,67].includes(c))return c===61?'弱い雨':c===65?'強い雨':'雨';
 if([71,73,75,77,85,86].includes(c))return '雪';
 if([80,81,82].includes(c))return 'にわか雨';
 if([95,96,99].includes(c))return '雷雨';
 return '天気予報';
}
function weatherGlyph(code,symbol){
 const label=String(symbol||'').toLowerCase();
 if(label.includes('thunder')||label.includes('雷'))return '⛈️';
 if(label.includes('snow')||label.includes('sleet')||label.includes('雪'))return '🌨️';
 if(label.includes('rain')||label.includes('drizzle')||label.includes('shower')||label.includes('雨'))return '🌧️';
 if(label.includes('fog')||label.includes('霧'))return '🌫️';
 if(label.includes('cloud')||label.includes('曇'))return '☁️';
 const c=Number(code);
 if(Number.isFinite(c)&&c>=100&&c<1000){const group=Math.floor(c/100);return group===1?'🌤️':group===2?'☁️':group===3?'🌧️':group===4?'🌨️':'☀️'}
 if([95,96,99].includes(c))return '⛈️';
 if([71,73,75,77,85,86].includes(c))return '🌨️';
 if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(c))return '🌧️';
 if(c===45||c===48)return '🌫️';
 if(c===2)return '🌤️';
 if(c===3)return '☁️';
 if(c===1)return '🌤️';
 return '☀️';
}
function status(v){return ({ok:['取得済み','good'],partial:['一部取得','warn'],stale:['前回値','warn'],error:['取得エラー','bad'],not_configured:['APIキー未設定','muted'],contract_required:['契約が必要','muted']})[v]||['状態確認中','muted']}
function models(){
 const source=region()?.sources?.open_meteo?.models||{};
 return source;
}
function forecastModel(){
 const source=models();
 for(const id of MODEL_ORDER){const model=source[id];if(model?.hourly?.length||model?.current||model?.daily?.length)return {id,name:MODEL_LABELS[id]||id,data:model}}
 return null;
}
function current(){
 const src=region()?.sources||{};
 if(src.weathernews?.status==='ok'&&src.weathernews.current)return {name:'ウェザーニュース',data:src.weathernews.current,kind:'provider'};
 const model=forecastModel();
 if(model?.data?.current)return {name:model.name,data:model.data.current,kind:'model',model};
 if(src.met_no?.current)return {name:'MET Norway',data:src.met_no.current,kind:'model'};
 const j=src.jma?.daily?.[0];
 if(j)return {name:'気象庁（当日予報）',data:j,kind:'jma'};
 return null;
}
function dailyRows(){
 const model=forecastModel(),modelDays=model?.data?.daily||[];
 const jmaDays=region()?.sources?.jma?.daily||[];
 const byDate=new Map();
 modelDays.forEach(row=>byDate.set(row.date,{...row}));
 jmaDays.forEach(row=>byDate.set(row.date,{...(byDate.get(row.date)||{}),...row,
  temperature_2m_max:row.maxTemp??byDate.get(row.date)?.temperature_2m_max,
  temperature_2m_min:row.minTemp??byDate.get(row.date)?.temperature_2m_min,
  weather:row.weather||byDate.get(row.date)?.weather,
  weather_code:row.weatherCode||byDate.get(row.date)?.weather_code,
  precipitation_probability_max:row.pop??byDate.get(row.date)?.precipitation_probability_max
 }));
 return [...byDate.values()].filter(row=>row.date).sort((a,b)=>String(a.date).localeCompare(String(b.date))).slice(0,7);
}
function selectedDay(){
 const rows=dailyRows();
 return rows.find(row=>row.date===selectedForecastDate)||rows.find(row=>row.date===jstToday())||rows[0]||null;
}
function selectedDayHourlyRows(){return (forecastModel()?.data?.hourly||[]).filter(row=>rowDate(row)===selectedForecastDate)}
function conditionKind(code,text,symbol){
 const v=(String(text||'')+' '+String(symbol||'')).toLowerCase();
 if(/雷|thunder/.test(v))return 'thunder';if(/雪|みぞれ|snow|sleet/.test(v))return 'snow';if(/雨|霧雨|にわか|rain|drizzle|shower/.test(v))return 'rain';if(/霧|fog/.test(v))return 'fog';
 if(/くもり|曇|cloud|overcast/.test(v))return /晴|sun/.test(v)?'partly':'cloud';if(/晴|快晴|sun|clear/.test(v))return /雨|くもり|曇|cloud/.test(v)?'partly':'clear';
 const n=Number(code);if(Number.isFinite(n)){if(n>=100&&n<200)return 'clear';if(n>=200&&n<300)return 'cloud';if(n>=300&&n<400)return 'rain';if(n>=400&&n<500)return 'snow';if(n===0||n===1)return 'clear';if(n===2)return 'partly';if(n===3)return 'cloud';if(n===45||n===48)return 'fog';if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(n))return 'rain';if([71,73,75,77,85,86].includes(n))return 'snow';if([95,96,99].includes(n))return 'thunder'}
 return 'cloud';
}
function conditionName(kind){return ({clear:'晴れ',partly:'晴れ間',cloud:'くもり',rain:'雨',snow:'雪',fog:'霧',thunder:'雷雨'})[kind]||'天気予報'}
function scenePlan(dayRow){
 const rows=selectedDayHourlyRows().filter(row=>row.weather_code!==undefined||row.symbol);
 if(rows.length){const first=rows[0],last=rows[rows.length-1];let from=conditionKind(first.weather_code,first.weather,first.symbol),to=conditionKind(last.weather_code,last.weather,last.symbol);
  if(from===to&&rows.length>2){const change=rows.slice(1).find(row=>conditionKind(row.weather_code,row.weather,row.symbol)!==from);if(change)to=conditionKind(change.weather_code,change.weather,change.symbol)}
  if(from!==to)return {from,to,fromTime:rowHour(first),toTime:rowHour(last),transition:true}}
 const kind=conditionKind(dayRow?.weather_code??dayRow?.weatherCode,dayRow?.weather,dayRow?.symbol);return {from:kind,to:kind,fromTime:'',toTime:'',transition:false};
}
function addSceneLayer(scene,kind,phase){
 const layer=node(scene,'div','weather-scene-layer weather-scene-layer--'+phase);layer.setAttribute('aria-hidden','true');
 if(kind==='clear'||kind==='partly')node(layer,'i','weather-scene-sun');
 if(['partly','cloud','rain','snow','fog','thunder'].includes(kind))node(layer,'i','weather-scene-cloud');
 if(kind==='rain'||kind==='thunder'){const rain=node(layer,'span','weather-scene-rain');for(let i=0;i<5;i++)node(rain,'i','')}
 if(kind==='snow'){const snow=node(layer,'span','weather-scene-snow');for(let i=0;i<5;i++)node(snow,'i','')}
 if(kind==='thunder')node(layer,'i','weather-scene-lightning','⚡');if(kind==='fog')node(layer,'i','weather-scene-fog');
}
function renderWeatherScene(host,plan,date){
 host.replaceChildren();host.dataset.from=plan.from;host.dataset.to=plan.to;host.dataset.selectedDate=date;host.dataset.weatherKind=plan.to;host.classList.toggle('is-transition',plan.transition);
 if(plan.transition){addSceneLayer(host,plan.from,'from');addSceneLayer(host,plan.to,'to')}else addSceneLayer(host,plan.from,'static');
}
function selectedHourlyRows(){
 const model=forecastModel();
 const rows=model?.data?.hourly||[];
 let result=rows.filter(row=>rowDate(row)===selectedForecastDate);
 if(selectedForecastDate===jstToday()){
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  const future=result.filter(row=>Number((String(row.time||'').match(/T(\d{2}):/)||[])[1]??'0')>=hour);
  if(future.length)result=future;
 }
 return result;
}
function renderSummary(){
 const main=['jma','weathernews','yahoo','open_meteo','met_no'];
 const count=main.filter(id=>['ok','partial','stale'].includes(provider(id).status)).length;
 $('weatherLoadStatus').textContent=data?'気象データ取得済み':'データ未取得';
 $('weatherProviderSummary').textContent=count+'/5系統に有効データ';
 $('weatherLastUpdated').textContent=stamp(data?.updatedAt);
 $('weatherSelectedPlace').textContent=area+' · '+s(region()?.city,'地点未設定');
 $('weatherSourceCount').textContent=count+'/5系統';
}
function renderAlerts(){
 const host=$('weatherAlerts');host.replaceChildren();node(host,'b','','気象庁・気象警報／注意報');
 const j=region()?.sources?.jma,w=j?.alert||j?.warning;
 if(!j||j.status!=='ok'){node(host,'p','weather-alert-muted','気象庁の警報・注意報は未取得です。警報なしとは判断できません。');return}
 if(w?.headline?.trim())node(host,'p','weather-alert-text',w.headline);
 else if(Number(w?.activeCount)===0)node(host,'p','weather-alert-muted','取得した発表情報では、対象となる警報・注意報はありません。');
 else node(host,'p','weather-alert-muted','発表文を取得できませんでした。警報なしとは断定しません。');
 if(w?.scope)node(host,'small','weather-alert-muted',w.scope);
 if(w?.publishedAt)node(host,'small','weather-alert-meta','気象庁発表 '+stamp(w.publishedAt));
}
function renderNow(){
 const host=$('weatherNow');host.replaceChildren();const today=jstToday(),isToday=selectedForecastDate===today,dayRow=selectedDay()||{};
 const picked=isToday?current():null,model=forecastModel(),hourly=selectedDayHourlyRows();
 if(!picked&&!dayRow.date){node(host,'div','weather-empty','利用可能な天気データがありません。情報源の接続状態を確認してください。');$('weatherNowSource').textContent='未取得';return}
 const d=picked?.data||{},temp=d.temperature??d.temperature_2m,feels=d.feelsLike??d.apparent_temperature,humidity=d.humidity??d.relative_humidity_2m,wind=d.windSpeed??d.wind_speed_10m;
 const plan=scenePlan(dayRow),mainKind=plan.transition?plan.to:plan.from;
 const condition=plan.transition?conditionName(plan.from)+' → '+conditionName(plan.to):(dayRow.weather||d.weather||weatherCodeLabel(dayRow.weather_code??dayRow.weatherCode??d.weather_code??d.weatherCode));
 const root=node(host,'div','weather-google-current');root.dataset.selectedDate=selectedForecastDate||today;root.dataset.weatherKind=mainKind;
 const main=node(root,'div','weather-google-main'),copy=node(main,'div','weather-google-copy');
 node(copy,'div','weather-location-line',area+' · '+s(region()?.city,'地点')+' · '+day(selectedForecastDate));
 node(copy,'div','weather-current-label',isToday?'現在の予報目安':'選択日の予報');
 const tempLine=node(copy,'div','weather-current-temp'+(isToday?'':' is-range'));
 if(isToday&&temp!==undefined&&temp!==null){node(tempLine,'strong','',n(temp,1));node(tempLine,'span','','°C')}
 else{node(tempLine,'strong','',n(dayRow.temperature_2m_max,0)+'° / '+n(dayRow.temperature_2m_min,0)+'°');node(tempLine,'span','','最高 / 最低')}
 node(copy,'div','weather-current-condition',condition);
 node(copy,'div','weather-current-feels',plan.transition?plan.fromTime+' → '+(plan.toTime||''):isToday?'体感 '+n(feels,1)+'°C':'時間別予報から天気の移り変わりを表示');
 const sceneWrap=node(main,'div','weather-scene-wrap'),scene=node(sceneWrap,'div','weather-current-scene');renderWeatherScene(scene,plan,selectedForecastDate||today);
 node(sceneWrap,'div','weather-scene-caption',plan.transition?conditionName(plan.from)+' → '+conditionName(plan.to):conditionName(mainKind));
 const meta=node(root,'div','weather-current-meta');let metrics=[];
 if(isToday)metrics=[['最高 / 最低',n(dayRow.temperature_2m_max,0)+'° / '+n(dayRow.temperature_2m_min,0)+'°'],['湿度',n(humidity,0)+'%'],['風速',n(wind,1)+' m/s'],['降水確率',n(dayRow.precipitation_probability_max,0)+'%']];
 else{const temps=hourly.map(row=>Number(row.temperature_2m)).filter(Number.isFinite),average=temps.length?temps.reduce((sum,value)=>sum+value,0)/temps.length:null;metrics=[['平均気温',average===null?'—':n(average,1)+'°'],['降水確率',n(dayRow.precipitation_probability_max,0)+'%'],['予想雨量',n(dayRow.precipitation_sum,1)+' mm'],['最大風速',n(dayRow.wind_speed_10m_max,1)+' m/s']]}
 metrics.forEach(([labelText,value])=>{const card=node(meta,'div','weather-current-metric');node(card,'span','',labelText);node(card,'b','',value)});
 const note=isToday?(picked?.kind==='model'?'予報目安 · '+picked.name+' · 取得 '+stamp(picked.model?.data?.checkedAt||model?.data?.checkedAt):picked?.kind==='provider'?'提供元の予報値 · '+picked.name:'気象庁の地域予報'):'予報モデル · '+(model?.name||'取得済みデータ')+' · 対象 '+day(selectedForecastDate);
 node(root,'div','weather-current-source',note+' / 観測値ではなく予報情報を含みます');
 $('weatherNowSource').textContent=isToday?(picked?.name||'予報目安'):'選択日 · '+day(selectedForecastDate);
}
function renderHourly(){
 const host=$('weatherHourly');host.replaceChildren();
 const rows=selectedHourlyRows();
 const caption=$('weatherHourlyCaption');if(caption)caption.textContent=day(selectedForecastDate)+' · '+rows.length+'コマ';
 const detailDate=$('weatherDetailDate');if(detailDate)detailDate.textContent=day(selectedForecastDate);
 if(!rows.length){node(host,'div','weather-empty','選択日の時間別予報がありません。モデルの時間別データが更新されると表示されます。');return}
 rows.forEach((r,index)=>{
  const icon=weatherGlyph(r.weather_code,r.symbol),card=node(host,'div','weather-hour');
  node(card,'b','',rowHour(r));
  node(card,'span','weather-hour-icon',icon);
  node(card,'strong','',n(r.temperature_2m,0)+'°');
  node(card,'span','','降水 '+n(r.precipitation_probability,0)+'%');
  node(card,'small','','雨量 '+n(r.precipitation,1)+' mm');
  card.setAttribute('aria-label',rowHour(r)+'、気温'+n(r.temperature_2m,0)+'度、降水確率'+n(r.precipitation_probability,0)+'パーセント');
 });
}
function renderDaily(){
 const host=$('weatherDaily');host.replaceChildren();
 const days=dailyRows();
 if(!days.length){node(host,'div','weather-empty','週間予報を取得できません。');return}
 if(!days.some(row=>row.date===selectedForecastDate))selectedForecastDate=days.find(row=>row.date===jstToday())?.date||days[0].date;
 days.forEach((row,index)=>{
  const button=node(host,'button','weather-day'+(row.date===selectedForecastDate?' is-selected':''),'');
  button.type='button';button.dataset.weatherDate=row.date;
  button.setAttribute('aria-pressed',String(row.date===selectedForecastDate));
  node(button,'b','',index===0&&row.date===jstToday()?'今日':day(row.date));
  node(button,'span','weather-day-icon',weatherGlyph(row.weather_code,row.weather));
  node(button,'span','weather-day-desc',row.weather||weatherCodeLabel(row.weather_code));
  node(button,'strong','','↑ '+n(row.temperature_2m_max,0)+'°');
  node(button,'strong','weather-day-low','↓ '+n(row.temperature_2m_min,0)+'°');
  node(button,'small','','降水 '+n(row.precipitation_probability_max,0)+'%');
  host.appendChild(button);
 });
 host.querySelectorAll('button[data-weather-date]').forEach(button=>button.addEventListener('click',()=>{
  selectedForecastDate=button.dataset.weatherDate;
  renderDaily();renderNow();renderHourly();renderMetricGraph();
 }));
}
function svgEl(name,attrs,parent){
 const el=document.createElementNS('http://www.w3.org/2000/svg',name);
 Object.entries(attrs||{}).forEach(([key,value])=>el.setAttribute(key,String(value)));
 if(parent)parent.appendChild(el);return el;
}
function renderMetricGraph(){
 const host=$('weatherMetricGraph'),summary=$('weatherMetricSummary');
 if(!host||!summary)return;
 host.replaceChildren();summary.replaceChildren();
 const rows=selectedHourlyRows(),metric=METRICS[selectedMetric]||METRICS.temperature;
 const plotted=rows.map((row,index)=>({row,index,value:Number(row[metric.key])}));
 const valid=plotted.filter(item=>Number.isFinite(item.value));
 if(!valid.length){
  node(host,'div','weather-empty','この日時の'+metric.label+'データはありません。別の日を選ぶか、次回の気象データ更新を確認してください。');
  node(summary,'span','weather-detail-note','欠測値は補間していません。');return;
 }
 const svg=svgEl('svg',{viewBox:'0 0 760 220',role:'img','aria-label':area+' '+day(selectedForecastDate)+' '+metric.summary},host);
 const left=46,right=730,top=20,bottom=164,height=bottom-top,width=right-left;
 const values=valid.map(item=>item.value);
 const windGusts=selectedMetric==='wind'?valid.map(item=>Number(item.row.wind_gusts_10m)).filter(Number.isFinite):[];
 let min=Math.min(...values),max=Math.max(...values);
 if(selectedMetric==='temperature'){min=Math.floor((min-2)/2)*2;max=Math.ceil((max+2)/2)*2}
 else if(selectedMetric==='precipitation'){min=0;max=Math.max(1,Math.ceil(max*1.15*2)/2)}
 else if(selectedMetric==='wind'){min=0;max=Math.max(5,Math.ceil(Math.max(max,...windGusts)*1.15/2)*2)}
 else{min=0;max=100}
 if(max<=min)max=min+1;
 const xAt=i=>left+(rows.length<=1?0:i/(rows.length-1))*width;
 const yAt=v=>bottom-(v-min)/(max-min)*height;
 const pathFor=key=>{
  let path='',open=false;
  rows.forEach((row,index)=>{
   const value=Number(row[key]);
   if(!Number.isFinite(value)){open=false;return}
   path+=(open?'L':'M')+xAt(index).toFixed(1)+' '+yAt(value).toFixed(1)+' ';
   open=true;
  });
  return path.trim();
 };
 for(let tick=0;tick<=3;tick++){
  const y=top+height*tick/3;
  svgEl('line',{x1:left,y1:y,x2:right,y2:y,class:'weather-chart-gridline'},svg);
  const value=max-(max-min)*tick/3;
  const t=svgEl('text',{x:left-10,y:y+4,'text-anchor':'end',class:'weather-chart-axis'},svg);t.textContent=n(value,metric.digits);
 }
 if(selectedMetric==='precipitation'){
  const barWidth=Math.max(7,Math.min(24,width/Math.max(1,rows.length)*.56));
  valid.forEach(item=>{
   const x=xAt(item.index)-barWidth/2,y=yAt(item.value);
   svgEl('rect',{x,y,width:barWidth,height:Math.max(1,bottom-y),rx:4,class:'weather-chart-bar'},svg);
  });
 }else{
  svgEl('path',{d:pathFor(metric.key),fill:'none',class:'weather-chart-line'},svg);
  valid.forEach(item=>svgEl('circle',{cx:xAt(item.index),cy:yAt(item.value),r:3.5,class:'weather-chart-point'},svg));
  if(selectedMetric==='wind'&&windGusts.length){
   svgEl('path',{d:pathFor('wind_gusts_10m'),fill:'none',class:'weather-chart-gust'},svg);
  }
 }
 [0,Math.floor((rows.length-1)*.25),Math.floor((rows.length-1)*.5),Math.floor((rows.length-1)*.75),rows.length-1].filter((v,i,a)=>a.indexOf(v)===i).forEach(index=>{
  const t=svgEl('text',{x:xAt(index),y:195,'text-anchor':'middle',class:'weather-chart-axis'},svg);t.textContent=rowHour(rows[index]);
 });
 const stats=node(summary,'div','weather-detail-stats');
 if(selectedMetric==='precipitation'){
  const total=valid.reduce((sum,item)=>sum+Math.max(0,item.value),0);
  const maxPop=Math.max(-1,...valid.map(item=>Number(item.row.precipitation_probability)).filter(Number.isFinite));
  [['予想雨量合計',n(total,1)+' mm'],['時間最大',n(max,1)+' mm'],['最大降水確率',maxPop<0?'—':n(maxPop,0)+'%']].forEach(([k,v])=>{const box=node(stats,'div','weather-detail-stat');node(box,'span','',k);node(box,'b','',v)});
 }else if(selectedMetric==='wind'){
  const average=values.reduce((sum,value)=>sum+value,0)/values.length;
  [['平均風速',n(average,1)+' m/s'],['最大風速',n(Math.max(...values),1)+' m/s'],['最大瞬間風速',windGusts.length?n(Math.max(...windGusts),1)+' m/s':'—']].forEach(([k,v])=>{const box=node(stats,'div','weather-detail-stat');node(box,'span','',k);node(box,'b','',v)});
 }else if(selectedMetric==='humidity'){
  const average=values.reduce((sum,value)=>sum+value,0)/values.length;
  [['平均湿度',n(average,0)+'%'],['最高湿度',n(Math.max(...values),0)+'%'],['最低湿度',n(Math.min(...values),0)+'%']].forEach(([k,v])=>{const box=node(stats,'div','weather-detail-stat');node(box,'span','',k);node(box,'b','',v)});
 }else{
  [['予想最高',n(Math.max(...values),1)+'°C'],['予想最低',n(Math.min(...values),1)+'°C'],['予報コマ',valid.length+'時間']].forEach(([k,v])=>{const box=node(stats,'div','weather-detail-stat');node(box,'span','',k);node(box,'b','',v)});
 }
 const source=forecastModel();
 node(summary,'small','weather-detail-note',day(selectedForecastDate)+' · '+(source?.name||'時間別予報モデル')+' · 取得 '+stamp(source?.data?.checkedAt)+'。欠測時間は補間せず、空白のまま表示します。');
 document.querySelectorAll('[data-weather-metric]').forEach(button=>{
  const active=button.dataset.weatherMetric===selectedMetric;
  button.setAttribute('aria-pressed',String(active));
 });
}
function renderModels(){
 const host=$('weatherModelRows');host.replaceChildren();const entries=Object.entries(models());
 entries.forEach(([id,m])=>{
  const card=document.createElement('article');card.className='weather-model-card';
  node(card,'b','weather-model-name',MODEL_LABELS[id]||m.modelName||id);
  const c=m.current||{},d=m.daily?.[0]||{};
  node(card,'strong','weather-model-temp',n(c.temperature_2m,1)+'°');
  node(card,'span','weather-model-range','最高 '+n(d.temperature_2m_max,1)+'° · 最低 '+n(d.temperature_2m_min,1)+'°');
  node(card,'span','weather-model-rain','降水確率 '+n(d.precipitation_probability_max,0)+'%');
  node(card,'small','weather-model-time','取得 '+stamp(m.checkedAt));host.appendChild(card);
 });
 const met=region()?.sources?.met_no;
 if(met?.current){const c=met.current,card=document.createElement('article');card.className='weather-model-card weather-model-independent';node(card,'b','weather-model-name','MET Norway');node(card,'strong','weather-model-temp',n(c.temperature_2m,1)+'°');node(card,'span','weather-model-range','湿度 '+n(c.relative_humidity_2m,0)+'%');node(card,'span','weather-model-rain','降水 '+n(c.precipitation,1)+' mm');node(card,'small','weather-model-time','取得 '+stamp(met.checkedAt));host.appendChild(card)}
 if(!host.children.length)node(host,'div','weather-empty','数値予報モデルを取得できません。');
}
function renderSources(){
 const host=$('weatherSourceCards');host.replaceChildren();
 PROVIDERS.forEach(meta=>{
  const p=provider(meta.id),st=status(p.status),card=document.createElement('article');card.className='weather-source-card '+st[1];
  const top=document.createElement('div');top.className='weather-source-top';node(top,'b','',meta.name);node(top,'span','weather-status '+st[1],st[0]);card.appendChild(top);
  node(card,'small','weather-source-kind',meta.kind);node(card,'p','weather-source-role',meta.role);
  if(p.checkedAt)node(card,'small','weather-source-meta','最終確認 '+stamp(p.checkedAt));
  if(p.sourceUpdatedAt)node(card,'small','weather-source-meta','元データ更新 '+stamp(p.sourceUpdatedAt));
  if(p.message)node(card,'small','weather-source-message',p.message);
  const a=document.createElement('a');a.href=meta.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='情報源・API仕様 ↗';card.appendChild(a);host.appendChild(card);
 });
 $('weatherSourceNote').textContent='Open-Meteoの4モデル（JMA・ECMWF・GFS・ICON）はモデル比較であり、独立した4社のサイトとして重複計数しません。Yahoo!気象情報APIはClient ID必須で降水強度の実測・60分先予測が対象です。ウェザーニュースWxTechはAPIキー認証が必要（30日無料トライアルあり）。APIキーなしの無断スクレイピングは行わず、気象庁・Open-Meteo・MET Norwayの公開データで補います。日本気象協会はAPI契約が必要です。';
}
function render(){
 if(!region()){$('weatherLoadStatus').textContent='選択地点のデータなし';return}
 renderSummary();renderNow();renderHourly();renderDaily();renderMetricGraph();renderAlerts();renderModels();renderSources();
 window.PGM_WEATHER_SELECTED_AREA=area;
}
async function load(force=false){
 if(busy&&promise)return promise;
 busy=true;$('weatherLoadStatus').textContent='取得中…';
 promise=(async()=>{
  try{
   const r=await fetch('./weather.json',{cache:force?'no-store':'no-cache'});
   if(!r.ok)throw Error('weather.json HTTP '+r.status);
   const next=await r.json();
   if(next.schemaVersion!==1||!Array.isArray(next.regions))throw Error('気象データ形式が不正です');
   data=next;window.PGM_WEATHER_DATA=next;
   if(!selectedForecastDate||!dailyRows().some(row=>row.date===selectedForecastDate))selectedForecastDate=jstToday();
   render();window.dispatchEvent(new CustomEvent('pgm:weather-updated'));$('weatherLoadStatus').textContent='取得済み';
   return next;
  }catch(error){
   $('weatherLoadStatus').textContent='取得エラー';
   if(!$('weatherSourceCards').children.length)$('weatherNow').textContent='気象データが未生成です。GitHub Actionsの気象データ取得処理を確認してください。';
   console.warn('[PGM weather]',error);return null;
  }finally{busy=false;promise=null}
 })();return promise;
}
function askWeather(){
 const q=area+'の現在の天気と今日・明日の予報を教えて。気象庁の公式予報・警報を優先し、Open-Meteoの数値予報モデルとMET Norwayのうち実際にAI利用可能な情報源を比較して。各情報源の更新時刻と予報対象時刻を分け、実測値と予報値も区別して。';
 if(typeof window.PGM_ASK_TEPCON==='function')window.PGM_ASK_TEPCON(q);
 else if(typeof window.PGM_OPEN_TEPCON_AI==='function')window.PGM_OPEN_TEPCON_AI();
}
window.PGM_WEATHER_RENDER=()=>load(false);
window.PGM_WEATHER_REFRESH=()=>load(true);
window.PGM_WEATHER_SELECTED_AREA=area;
window.PGM_WEATHER_AI_CONTEXT=()=>{
 const r=region();if(!data||!r)return null;
 const sources=r.sources||{},jma=sources.jma||{},om=sources.open_meteo||{},met=sources.met_no||{};
 const safeRegion={area:r.area,city:r.city,sources:{}};
 safeRegion.sources.jma={status:jma.status,publishedAt:jma.publishedAt,daily:(Array.isArray(jma.daily)?jma.daily:[]).slice(0,7).map(x=>({date:x.date,weather:x.weather,pop:x.pop,temperature:x.temperature,minTemp:x.minTemp,maxTemp:x.maxTemp})),warning:jma.warning||jma.alert||null};
 const models={};
 Object.entries(om.models||{}).slice(0,4).forEach(([id,m])=>{
  const current=m.current||{};
  models[id]={modelName:m.modelName,checkedAt:m.checkedAt,current:{
   temperature_2m:current.temperature_2m,apparent_temperature:current.apparent_temperature,relative_humidity_2m:current.relative_humidity_2m,
   precipitation:current.precipitation,rain:current.rain,weather_code:current.weather_code,wind_speed_10m:current.wind_speed_10m
  },hourly:(Array.isArray(m.hourly)?m.hourly:[]).slice(0,12).map(x=>({
   time:x.time,temperature_2m:x.temperature_2m,precipitation_probability:x.precipitation_probability,precipitation:x.precipitation,rain:x.rain,wind_speed_10m:x.wind_speed_10m
  })),daily:(Array.isArray(m.daily)?m.daily:[]).slice(0,7).map(x=>({
   date:x.date,temperature_2m_max:x.temperature_2m_max,temperature_2m_min:x.temperature_2m_min,precipitation_probability_max:x.precipitation_probability_max,precipitation_sum:x.precipitation_sum
  }))};
 });
 safeRegion.sources.open_meteo={status:om.status,models};
 safeRegion.sources.met_no={status:met.status,current:{
  temperature_2m:met.current&&met.current.temperature_2m,relative_humidity_2m:met.current&&met.current.relative_humidity_2m,
  precipitation:met.current&&met.current.precipitation,wind_speed_10m:met.current&&met.current.wind_speed_10m
 },hourly:(Array.isArray(met.hourly)?met.hourly:[]).slice(0,12).map(x=>({time:x.time,temperature_2m:x.temperature_2m,precipitation:x.precipitation}))};
 const allowed=['jma','open_meteo','met_no'];
 const providers=Object.fromEntries(Object.entries(data.providers||{}).filter(([id])=>allowed.includes(id)).map(([id,p])=>[id,{name:p.name,status:p.status,checkedAt:p.checkedAt,message:p.message,url:p.url}]));
 return {updatedAt:data.updatedAt,selectedArea:area,timezone:'Asia/Tokyo',providers,regions:[safeRegion],notes:(data.notes||[]).slice(0,5)};
};

document.addEventListener('DOMContentLoaded',()=>{
 const sel=$('weatherArea');
 sel?.addEventListener('change',()=>{
  area=AREAS.includes(sel.value)?sel.value:'東京';selectedForecastDate=jstToday();
  window.PGM_WEATHER_SELECTED_AREA=area;render();
 });
 $('weatherRefresh')?.addEventListener('click',()=>load(true));
 $('weatherAskAI')?.addEventListener('click',askWeather);
 $('weatherMetricTabs')?.addEventListener('click',event=>{
  const button=event.target.closest('button[data-weather-metric]');
  if(!button||!METRICS[button.dataset.weatherMetric])return;
  selectedMetric=button.dataset.weatherMetric;renderMetricGraph();
 });
 load(false);setInterval(()=>{if(document.visibilityState!=='hidden')load(false)},300000);
});
})();