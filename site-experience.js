/* PGM Experience Runtime — measure sticky chrome for iOS and responsive navigation. */
(() => {
'use strict';
const root=document.documentElement;
const header=document.querySelector('body[data-pgm-theme] header,header');
const tabs=document.getElementById('mainTabs');
const subtabs=document.getElementById('advSubtabs');
if(!header&&!tabs)return;
let frame=0;
function measure(){
 frame=0;
 if(header){
  const height=Math.max(48,Math.round(header.getBoundingClientRect().height));
  root.style.setProperty('--pgm-header-height',height+'px');
 }
 if(tabs){
  const height=Math.max(40,Math.round(tabs.getBoundingClientRect().height));
  root.style.setProperty('--pgm-main-tabs-height',height+'px');
 }
}
function schedule(){
 if(frame)return;
 frame=requestAnimationFrame(measure);
}
measure();
if(typeof ResizeObserver!=='undefined'){
 const observer=new ResizeObserver(schedule);
 if(header)observer.observe(header);
 if(tabs)observer.observe(tabs);
 if(subtabs)observer.observe(subtabs);
}
window.addEventListener('resize',schedule,{passive:true});
window.addEventListener('orientationchange',()=>setTimeout(schedule,80),{passive:true});
window.addEventListener('pageshow',schedule,{passive:true});
if(window.visualViewport)window.visualViewport.addEventListener('resize',schedule,{passive:true});
if(tabs){
 tabs.addEventListener('click',event=>{
  const tab=event.target.closest('.tab[data-view]');
  if(!tab)return;
  requestAnimationFrame(()=>{
   const navRect=tabs.getBoundingClientRect(),tabRect=tab.getBoundingClientRect();
   const delta=tabRect.left+tabRect.width/2-(navRect.left+navRect.width/2);
   if(Math.abs(delta)>navRect.width*.32)tabs.scrollBy({left:delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
   schedule();
  });
 });
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
})();