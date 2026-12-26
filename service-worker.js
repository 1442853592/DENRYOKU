'use strict';
const VERSION='pgm-pwa-v176-haida-paper-structured';
const SHELL_CACHE=VERSION+'-shell';
const DATA_CACHE=VERSION+'-data';
const BASE=self.registration.scope;

// Offline datasets cached on demand: data.json, generation_mix.json, occto_generation.json, solar_outlook.json, demand_forecast.json, tepcon_snapshot.json, imbalance_index.json, monthly price files and OCCTO per-day reserve archives.

// weather.json is cached on demand by the SMALL_DATA network-first data strategy.
// Cache the exact versioned assets requested by index.html.
// Large datasets are cached on demand by the data strategies below.
const SHELL_FILES=[
 '',
 'index.html',
 'manifest.webmanifest',
 'icon.svg',
 'advanced-monitor.css?v=20261224-pc-responsive1',
 'tepcon-widget.css?v=20261224-pc-responsive1',
 'manual-update.css?v=20261224-pc-responsive1',
 'site-theme.css?v=20261224-pc-responsive1',
 'site-intelligence.css?v=20261225-ai-actions3',
 'site-ui.css?v=20261224-pc-responsive1',
 'site-clarity.css?v=20261224-pc-responsive1',
 'grid-command-center.css?v=20261224-pc-responsive1',
 'site-experience.css?v=20261224-pc-responsive1',
 'weather-center.css?v=20261225-weekly-icon-centered-v2',
 'demand-forecast.css?v=20261226-haida-adaptive4',
 'site-layout-lock.css?v=20261224-pc-responsive1',
 'site-typography.css?v=20261224-pc-responsive1',
 'site-readability.css?v=20261224-pc-responsive1',
 'layout-customizer.css?v=20261224-pc-responsive4',
 'responsive-density.css?v=20261224-pc-responsive1',
 'desktop-optimization.css?v=20261225-density2',
 'responsive-layout.css?v=20261225-view-hardguard1',
 'mobile-experience.css?v=20261225-mobile-final1',
 'device-finish.css?v=20261225-workspace-tabs-hotfix1',
 'site-control-bars.css?v=20261225-area-unified1',
 'tepcon-3d.js?v=20261224-fluid1',
 'tepcon-widget.js?v=20261225-mobile-chat-fullscreen1',
 'weather-center.js?v=20261224-noradar1',
 'demand-forecast.js?v=20261226-haida-paper-structured6',
 'advanced-monitor.js?v=20261225-tab-render-fix1',
 'precision-analytics.js?v=20261224-mapshared1',
 'self-recovery.js',
 'manual-update-config.js?v=20261222-connection-fix',
 'manual-update.js?v=20261222-connection-fix',
 'site-intelligence.js?v=20261225-ai-actions2',
 'site-ui.js?v=20261223-ui3',
 'grid-command-center.js?v=20261225-command-tabs1',
 'site-experience.js?v=20261224-pc-reset1',
 'site-quality-monitor.js?v=20261224-quality3',
 'site-readability.js?v=20261224-a11y4',
 'site-accessibility.js?v=20261224-a11y1',
 'layout-customizer.js?v=20261225-view-owner2',
];
const SMALL_DATA=/^(data[.]json|generation_mix[.]json|occto_generation[.]json|solar_outlook[.]json|demand_forecast[.]json|tepcon_snapshot[.]json|imbalance_index[.]json|weather[.]json)$/;
const MONTHLY_DATA=/^imbalance_data\/[0-9]{6}[.]json$/;
const OCCTO_DAILY_DATA=/^occto_reserve_history\/(?:index|[0-9]{4}-[0-9]{2}-[0-9]{2})[.]json$/;
function inScope(url){return url.origin===self.location.origin&&url.pathname.startsWith(new URL(BASE).pathname)}
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(SHELL_CACHE)
  .then(cache=>cache.addAll(SHELL_FILES.map(path=>new URL(path,BASE).href)))
  .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys()
  .then(keys=>Promise.all(keys.filter(key=>key.startsWith('pgm-pwa-')&&![SHELL_CACHE,DATA_CACHE].includes(key)).map(key=>caches.delete(key))))
  .then(()=>self.clients.claim()));
});
async function networkFirst(request,cacheName,cacheable){
 const cache=await caches.open(cacheName);
 try{
  const response=await fetch(request);
  if(response&&response.ok&&cacheable(response))await cache.put(request,response.clone());
  return response;
 }catch(error){
  const cached=await cache.match(request);
  if(cached)return cached;
  throw error;
 }
}
function staleWhileRevalidate(request,cacheName){
 const cachePromise=caches.open(cacheName);
 const cachedPromise=cachePromise.then(cache=>cache.match(request));
 const updatePromise=cachePromise.then(cache=>fetch(request).then(response=>{
  if(response&&response.ok)return cache.put(request,response.clone()).then(()=>response);
  return response;
 }));
 const responsePromise=cachedPromise.then(cached=>cached||updatePromise).then(response=>{
  if(response)return response;
  throw new Error('Network unavailable and no cached asset');
 });
 return {response:responsePromise,update:updatePromise};
}
self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method!=='GET')return;
 const url=new URL(request.url);if(!inScope(url))return;
 const relative=url.pathname.slice(new URL(BASE).pathname.length);
 if(request.mode==='navigate'){
  event.respondWith(networkFirst(request,SHELL_CACHE,()=>true).catch(async()=>await caches.match(new URL('index.html',BASE).href)));
  return;
 }
 if(SMALL_DATA.test(relative)||MONTHLY_DATA.test(relative)||OCCTO_DAILY_DATA.test(relative)){
  event.respondWith(networkFirst(request,DATA_CACHE,response=>{
   const length=Number(response.headers.get('content-length')||0);return !length||length<2500000;
  }).catch(()=>new Response(JSON.stringify({offline:true,error:'このデータはまだ端末に保存されていません。オンライン時に再読み込みしてください。'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8'}})));
  return;
 }
 if(/\.(css|js|svg|webmanifest|webp)$/.test(relative)){
  const task=staleWhileRevalidate(request,SHELL_CACHE);
  event.waitUntil(task.update.catch(()=>{}));
  event.respondWith(task.response.catch(async()=>await caches.match(request)));
 }
});
