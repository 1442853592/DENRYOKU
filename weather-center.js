/* National weather center UI + grounded TEPCON weather context. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const AREAS=['北海道','東北','東京','中部','北陸','関西','中国','四国','九州','沖縄'];
const MODEL_LABELS={jma_msm:'気象庁 MSM',ecmwf:'ECMWF IFS',gfs:'NOAA GFS',icon:'DWD ICON'};
const PROVIDERS=[
 {id:'jma',name:'気象庁',kind:'公式予報・警報',url:'https://www.jma.go.jp/bosai/forecast/',role:'発表主体の公式予報・警報'},
 {id:'weathernews',name:'ウェザーニュース',kind:'WxTech公式API',url:'https://wxtech.weathernews.com/products/data/api/',role:'高解像度メッシュ予報（APIキー必要）'},
 {id:'yahoo',name:'Yahoo!天気',kind:'公式降水ナウキャストAPI',url:'https://developer.yahoo.co.jp/webapi/map/openlocalplatform/v1/weather.html',role:'降水ナウキャスト（APIキー必要）'},
 {id:'open_meteo',name:'Open-Meteo',kind:'数値予報モデル集約',url:'https://open-meteo.com/',role:'JMA・ECMWF・GFS・ICONのモデル出力'},
 {id:'met_no',name:'MET Norway',kind:'国家気象機関API',url:'https://api.met.no/weatherapi/locationforecast/2.0/documentation',role:'独立した国家気象機関の予報'},
 {id:'jwa',name:'日本気象協会 / tenki.jp',kind:'契約API',url:'https://weather-jwa.jp/service/weather_api',role:'Weather Data API契約が必要。tenki.jp画面の自動取得は行いません'}
];
let data=null,area='東京',busy=false,promise=null;
const n=(v,d=1)=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('ja-JP',{maximumFractionDigits:d,minimumFractionDigits:d});
const s=(v,otherwise='—')=>v===null||v===undefined||v===''?otherwise:String(v);
const stamp=v=>{if(!v)return '—';const m=String(v).match(/(\d{2})-(\d{2})[T ](\d{2}):?(\d{2})?/);return m?m[1]+'/'+m[2]+' '+m[3]+(m[4]?':'+m[4]:''):String(v)};
const day=v=>v?new Date(String(v)+'T12:00:00+09:00').toLocaleDateString('ja-JP',{month:'numeric',day:'numeric',weekday:'short',timeZone:'Asia/Tokyo'}):'—';
const region=()=>data?.regions?.find(x=>x.area===area)||null;
const provider=id=>data?.providers?.[id]||{};
function node(parent,tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=text;parent.appendChild(el);return el}
function status(v){return ({ok:['取得済み','good'],partial:['一部取得','warn'],stale:['前回値','warn'],error:['取得エラー','bad'],not_configured:['APIキー未設定','muted'],contract_required:['契約が必要','muted']})[v]||['状態確認中','muted']}
function current(){
 const src=region()?.sources||{};
 if(src.weathernews?.status==='ok'&&src.weathernews.current)return {name:'ウェザーニュース',data:src.weathernews.current,kind:'provider'};
 const e=src.open_meteo?.models?.ecmwf;
 if(e?.current)return {name:'ECMWF IFS（予報値）',data:e.current,kind:'model'};
 const j=src.jma?.daily?.[0];
 if(j)return {name:'気象庁（当日予報）',data:j,kind:'jma'};
 if(src.met_no?.current)return {name:'MET Norway（予報値）',data:src.met_no.current,kind:'model'};
 return null;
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
 const j=region()?.sources?.jma,w=j?.warning;
 if(!j||j.status!=='ok'){node(host,'p','weather-alert-muted','気象庁の警報・注意報は未取得です。警報なしとは判断できません。');return}
 if(w?.headline?.trim())node(host,'p','weather-alert-text',w.headline);
 else node(host,'p','weather-alert-muted','選択地点に関連する発表文を取得できませんでした。警報なしとは断定しません。');
 if(w?.scope)node(host,'small','weather-alert-muted',w.scope);
 if(j.publishedAt)node(host,'small','weather-alert-meta','気象庁発表 '+stamp(j.publishedAt));
}
function renderNow(){
 const host=$('weatherNow');host.replaceChildren();const picked=current();
 if(!picked){node(host,'div','weather-empty','利用可能な天気データがありません。情報源の接続状態を確認してください。');$('weatherNowSource').textContent='未取得';return}
 const d=picked.data||{};$('weatherNowSource').textContent=picked.name;
 const temp=d.temperature??d.temperature_2m,feels=d.feelsLike??d.apparent_temperature,humidity=d.humidity??d.relative_humidity_2m,pop=d.pop??d.precipitation_probability,rain=d.precipitation??d.rain,wind=d.windSpeed??d.wind_speed_10m;
 const hero=node(host,'div','weather-now-hero',n(temp,1));node(hero,'small','','°C');
 node(host,'p','weather-now-caption',d.weather||'');node(host,'small','weather-now-source',picked.kind==='provider'?'提供元の予報値':picked.kind==='jma'?'気象庁の当日予報':'数値予報モデルの値。地上観測値ではありません。');
 const metrics=document.createElement('div');metrics.className='weather-now-metrics';host.appendChild(metrics);
 [['体感',n(feels,1)+'°C'],['湿度',n(humidity,0)+'%'],['降水確率',n(pop,0)+'%'],['雨量',n(rain,1)+' mm'],['風速',n(wind,1)+' m/s']].forEach(([k,v])=>{const cell=document.createElement('div');cell.className='weather-now-metric';node(cell,'span','',k);node(cell,'b','',v);metrics.appendChild(cell)});
 const yahoo=region()?.sources?.yahoo;
 if(yahoo?.status==='ok'){
  const values=(yahoo.rainNowcast||[]).map(x=>Number(x.rainfall)).filter(Number.isFinite),max=values.length?Math.max(...values):null;
  node(host,'p','weather-now-yahoo','Yahoo!降水ナウキャスト：'+(max===null?'雨量値なし':'最大 '+n(max,1)+' mm/h')+'（雨量強度）');
 }
}
function renderModels(){
 const host=$('weatherModelRows');host.replaceChildren();const models=region()?.sources?.open_meteo?.models||{};const entries=Object.entries(models);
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
function renderHourly(){
 const host=$('weatherHourly');host.replaceChildren();const src=region()?.sources||{};
 const wn=src.weathernews?.status==='ok'?src.weathernews.hourly:null;
 const model=src.open_meteo?.models?.ecmwf||src.open_meteo?.models?.jma_msm||src.open_meteo?.models?.gfs;
 const rows=(wn&&wn.length?wn:model?.hourly)||src.met_no?.hourly||[];
 if(!rows.length){node(host,'div','weather-empty','時間別予報を取得できません。');return}
 rows.slice(0,12).forEach(r=>{const card=document.createElement('div');card.className='weather-hour';const t=String(r.time||'').match(/T(\d{2}:\d{2})/);node(card,'b','',t?t[1]:stamp(r.time));node(card,'strong','',n(r.temperature??r.temperature_2m,1)+'°');node(card,'span','','降水 '+n(r.precipitation_probability??r.pop,0)+'%');node(card,'small','','雨 '+n(r.precipitation??r.rain,1)+' mm');host.appendChild(card)});
}
function renderDaily(){
 const host=$('weatherDaily');host.replaceChildren();const src=region()?.sources||{},jma=src.jma?.daily||[];
 const models=src.open_meteo?.models||{},forecast=(models.ecmwf||models.jma_msm||models.gfs)?.daily||[];
 const dates=[...new Set([...jma.map(x=>x.date),...forecast.map(x=>x.date)])].filter(Boolean).sort().slice(0,7);
 if(!dates.length){node(host,'div','weather-empty','週間予報を取得できません。');return}
 dates.forEach(date=>{const j=jma.find(x=>x.date===date)||{},m=forecast.find(x=>x.date===date)||{},row=document.createElement('div');row.className='weather-day';node(row,'b','',day(date));node(row,'span','weather-day-desc',j.weather||'数値予報モデル');node(row,'strong','',n(j.maxTemp??m.temperature_2m_max,0)+'° / '+n(j.minTemp??m.temperature_2m_min,0)+'°');node(row,'small','','降水 '+n(j.pop??m.precipitation_probability_max,0)+'% · 雨量 '+n(m.precipitation_sum,1)+' mm');host.appendChild(row)});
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
 $('weatherSourceNote').textContent='Open-Meteoの4モデル（JMA・ECMWF・GFS・ICON）はモデル比較であり、独立した4社のサイトとして重複計数しません。Weathernews/Yahooは公式APIキー、日本気象協会はAPI契約が必要です。';
}
function render(){
 if(!region()){$('weatherLoadStatus').textContent='選択地点のデータなし';return}
 renderSummary();renderAlerts();renderNow();renderModels();renderHourly();renderDaily();renderSources();
 window.PGM_WEATHER_SELECTED_AREA=area;
}
async function load(force=false){
 if(busy&&promise)return promise;
 busy=true;$('weatherLoadStatus').textContent='取得中…';
 promise=(async()=>{
  try{const r=await fetch('./weather.json',{cache:force?'no-store':'no-cache'});if(!r.ok)throw Error('weather.json HTTP '+r.status);const next=await r.json();if(next.schemaVersion!==1||!Array.isArray(next.regions))throw Error('気象データ形式が不正です');data=next;window.PGM_WEATHER_DATA=next;render();window.dispatchEvent(new CustomEvent('pgm:weather-updated'));$('weatherLoadStatus').textContent='取得済み';return next}
  catch(error){$('weatherLoadStatus').textContent='取得エラー';if(!$('weatherSourceCards').children.length)$('weatherNow').textContent='気象データが未生成です。GitHub Actionsの気象データ取得処理を確認してください。';console.warn('[PGM weather]',error);return null}
  finally{busy=false;promise=null}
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
 const r=region();
 if(!data||!r)return null;
 const allowed=['jma','open_meteo','met_no'];
 const sources=r.sources||{};
 const safeRegion={area:r.area,city:r.city,sources:{}};
 allowed.forEach(id=>{if(sources[id])safeRegion.sources[id]=sources[id]});
 const providers=Object.fromEntries(Object.entries(data.providers||{}).filter(([id])=>allowed.includes(id)));
 return {updatedAt:data.updatedAt,selectedArea:area,timezone:'Asia/Tokyo',providers,regions:[safeRegion],notes:data.notes||[]};
};
document.addEventListener('DOMContentLoaded',()=>{
 const sel=$('weatherArea');sel?.addEventListener('change',()=>{area=AREAS.includes(sel.value)?sel.value:'東京';window.PGM_WEATHER_SELECTED_AREA=area;render()});
 $('weatherRefresh')?.addEventListener('click',()=>load(true));$('weatherAskAI')?.addEventListener('click',askWeather);
 load(false);setInterval(()=>{if(document.visibilityState!=='hidden')load(false)},300000);
});
})();