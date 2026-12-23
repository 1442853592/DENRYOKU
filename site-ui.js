/* PGM UI command bar — fast tab navigation with keyboard support. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
let bar,search,count,activeLabel,clearButton;
const nav=()=>$('mainTabs');
const buttons=()=>[...(nav()?.querySelectorAll('.tab[data-view]')||[])];
function tabName(button){return String(button?.dataset.defaultLabel||button?.textContent||'').replace(/\s+/g,' ').trim()}
function tabShell(button){return button.closest('.tab-item')||button}
function visibleButtons(){return buttons().filter(button=>!tabShell(button).hidden)}
function syncActive(){
 const active=buttons().find(button=>button.classList.contains('active'))||buttons()[0];
 if(activeLabel)activeLabel.textContent=active?tabName(active):'画面未選択';
 const total=buttons().length;
 if(count)count.textContent=total+' MODULES';
}
function applySearch(){
 const query=String(search?.value||'').trim().toLocaleLowerCase('ja-JP');
 let visible=0;
 buttons().forEach(button=>{
  const name=tabName(button).toLocaleLowerCase('ja-JP');
  const view=String(button.dataset.view||'').toLocaleLowerCase('ja-JP');
  const match=!query||name.includes(query)||view.includes(query);
  const shell=tabShell(button);
  shell.hidden=!match;
  button.setAttribute('aria-hidden',match?'false':'true');
  if(match)visible++;
 });
 if(count)count.textContent=query?visible+' / '+buttons().length+' MODULES':buttons().length+' MODULES';
 if(clearButton)clearButton.hidden=!query;
}
function clearSearch(focus=false){
 if(search)search.value='';
 applySearch();
 if(focus)search?.focus();
}
function mount(){
 const mainTabs=nav();
 if(!mainTabs||$('siteCommandBar'))return;
 bar=document.createElement('section');
 bar.id='siteCommandBar';
 bar.className='site-commandbar';
 bar.setAttribute('aria-label','画面ナビゲーション');
 bar.innerHTML=
  '<div class="site-command-context">'+
   '<span class="site-command-icon" aria-hidden="true">⌘</span>'+
   '<div><small>ACTIVE MODULE</small><b id="siteCommandActive">全国概況</b></div>'+
  '</div>'+
  '<div class="site-command-search">'+
   '<label for="siteCommandInput">画面・機能を検索</label>'+
   '<div class="site-command-input-wrap"><span aria-hidden="true">⌕</span><input id="siteCommandInput" type="search" autocomplete="off" spellcheck="false" placeholder="例：予備率、価格、太陽光…"><kbd>/</kbd></div>'+
   '<button type="button" id="siteCommandClear" hidden aria-label="検索をクリア">×</button>'+
  '</div>'+
  '<div class="site-command-tools"><span id="siteCommandCount">10 MODULES</span></div>';
 mainTabs.before(bar);
 search=$('siteCommandInput');
 count=$('siteCommandCount');
 activeLabel=$('siteCommandActive');
 clearButton=$('siteCommandClear');
 search.addEventListener('input',applySearch);
 search.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();clearSearch(true);return}
  if(event.key==='Enter'){
   event.preventDefault();
   const match=visibleButtons()[0];
   if(match){clearSearch();match.click()}
  }
 });
 clearButton.addEventListener('click',()=>clearSearch(true));
 const floatingTop=document.createElement('button');
 floatingTop.id='siteFloatingTop';
 floatingTop.type='button';
 floatingTop.className='site-floating-top';
 floatingTop.setAttribute('aria-label','ページの一番上へ戻る');
 floatingTop.setAttribute('aria-hidden','true');
 floatingTop.tabIndex=-1;
 floatingTop.innerHTML='<span aria-hidden="true">↑</span><small>TOP</small>';
 document.body.append(floatingTop);
 floatingTop.addEventListener('click',()=>window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}));
 const syncFloatingTop=()=>{
  const visible=window.scrollY>320;
  floatingTop.classList.toggle('is-visible',visible);
  floatingTop.setAttribute('aria-hidden',visible?'false':'true');
  floatingTop.tabIndex=visible?0:-1;
 };
 window.addEventListener('scroll',syncFloatingTop,{passive:true});
 window.addEventListener('resize',syncFloatingTop,{passive:true});
 syncFloatingTop();
 mainTabs.addEventListener('click',event=>{
  if(event.target.closest('.tab'))setTimeout(syncActive,0);
 });
 const observer=new MutationObserver(()=>{syncActive();if(search?.value)applySearch()});
 observer.observe(mainTabs,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
 document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey)return;
  const target=event.target;
  const typing=target&&(/INPUT|TEXTAREA|SELECT/.test(target.tagName)||target.isContentEditable);
  if(event.key==='/'&&!typing){event.preventDefault();search.focus();search.select()}
  if(event.key==='Escape'&&document.activeElement===search){clearSearch();search.blur()}
 });
 syncActive();
 applySearch();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
})();
