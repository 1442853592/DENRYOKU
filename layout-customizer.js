/* PGM desktop layout customizer: per-tab drag, keyboard-friendly moves, sizing and local persistence. */
(() => {
'use strict';
const STORAGE_KEY='pgm_desktop_layout_v1';
const BLOCK_SELECTOR=[
 '.panel','.grid2','.grid3','.grid4','.kpis','.adv-grid','.adv-overview','.adv-command-strip',
 '.weather-summary-strip','.weather-forecast-grid','.weather-analysis-grid','.weather-selected-layout',
 '.weather-forecast-section','.weather-nowcast-panel','.weather-now-content','.weather-source-panel',
 '.weather-alert-panel','.occto-history-panel','.imb-page-head','.imb-footnote','.solar-source-grid',
 '.imb-control-card','.adv-panel','.adv-stat','[data-adv-panel]'
].join(',');
const $=(selector,root=document)=>root.querySelector(selector);
const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
let toolbar=null,editMode=false,dragBlock=null,dragSourceParent=null,dragTarget=null;
let state={version:1,orders:{},locations:{},fullWidth:{}};
const zones=new Map();
const blocks=new Map();
const baseOrders=new Map();
const baseLocations=new Map();
const baseSpans=new Map();
let storageAvailable=true;

function readState(){
 try{
  const raw=localStorage.getItem(STORAGE_KEY);
  if(!raw)return;
  const parsed=JSON.parse(raw);
  if(parsed&&parsed.version===1){
   state={version:1,orders:parsed.orders||{},locations:parsed.locations||{},fullWidth:parsed.fullWidth||{}};
  }
 }catch(_){storageAvailable=false}
}
function saveState(){
 try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));storageAvailable=true;return true}
 catch(_){storageAvailable=false;return false}
}
function activeView(){return $('.view.active')}
function viewOf(node){return node?.closest('.view')||null}
function normalizedText(value){return String(value||'').replace(/\\s+/g,' ').trim().slice(0,60)}
function signature(node){
 const classes=[...node.classList].filter(name=>!['active','hidden','selected','is-current'].includes(name)).sort().join('.');
 const heading=node.querySelector(':scope > h1,:scope > h2,:scope > h3');
 return node.tagName.toLowerCase()+'.'+classes+'~'+normalizedText(heading?.textContent);
}
function segmentFor(node){
 if(node.id)return '#'+node.id;
 const parent=node.parentElement;
 if(!parent)return signature(node)+'[0]';
 const sig=signature(node);
 const peers=[...parent.children].filter(child=>signature(child)===sig);
 return sig+'['+peers.indexOf(node)+']';
}
function pathFrom(ancestor,node){
 const parts=[];let current=node;
 while(current&&current!==ancestor){parts.unshift(segmentFor(current));current=current.parentElement}
 return parts.join('/');
}
function blockKey(node,view){return view.id+'::block::'+pathFrom(view,node)}
function zoneKey(parent,view){
 if(parent===view)return view.id+'::zone::root';
 let anchor=parent;
 while(anchor&&anchor!==view&&!anchor.dataset.pgmLayoutBlockKey)anchor=anchor.parentElement;
 if(anchor&&anchor!==view){
  const relative=anchor===parent?'self':pathFrom(anchor,parent);
  return view.id+'::zone::within::'+anchor.dataset.pgmLayoutBlockKey+'::'+relative;
 }
 return view.id+'::zone::'+pathFrom(view,parent);
}
function isLayoutBlock(node){return node instanceof HTMLElement&&node.matches(BLOCK_SELECTOR)}
function replaceBlockSlots(parent,ordered){
 const slots=[],nodes=[...parent.childNodes],current=[...parent.children].filter(node=>node.dataset.pgmLayoutBlockKey&&blocks.has(node.dataset.pgmLayoutBlockKey));
 current.forEach(node=>{const index=nodes.indexOf(node);if(index>=0)slots.push(index)});
 const safeOrder=ordered.filter(node=>current.includes(node));
 current.forEach(node=>{if(!safeOrder.includes(node))safeOrder.push(node)});
 slots.forEach((slot,index)=>{nodes[slot]=safeOrder[index]});
 parent.replaceChildren(...nodes);
}
function currentZoneBlocks(zone){
 return [...zone.parent.children].filter(node=>node.dataset.pgmLayoutBlockKey&&blocks.has(node.dataset.pgmLayoutBlockKey));
}
function applyOrder(zone,keys){
 const current=currentZoneBlocks(zone),byKey=new Map(current.map(node=>[node.dataset.pgmLayoutBlockKey,node]));
 const ordered=[];
 (keys||[]).forEach(key=>{const node=byKey.get(key);if(node&&!ordered.includes(node))ordered.push(node)});
 current.forEach(node=>{if(!ordered.includes(node))ordered.push(node)});
 replaceBlockSlots(zone.parent,ordered);
}
function applyFullWidth(block,on){
 block.dataset.pgmLayoutFullWidth=on?'1':'0';
 block.style.gridColumn=on?'1 / -1':'';
}
function getGridColumnCount(parent){
 if(!parent)return 1;
 const style=getComputedStyle(parent);
 if(style.display!=='grid'&&style.display!=='inline-grid')return 1;
 const value=style.gridTemplateColumns;
 if(!value||value==='none')return 1;
 return value.trim().split(/\\s+/).length;
}
function collectLayout(){
 zones.clear();blocks.clear();baseOrders.clear();baseLocations.clear();baseSpans.clear();
 $$('.view').forEach(view=>{
  const candidates=$$(BLOCK_SELECTOR,view).filter(node=>viewOf(node)===view);
  candidates.forEach(node=>{
   const key=blockKey(node,view);
   node.dataset.pgmLayoutBlockKey=key;
   blocks.set(key,node);
   baseSpans.set(key,node.style.gridColumn||'');
  });
  const parents=[view,...$$('*',view)];
  parents.forEach(parent=>{
   const direct=[...parent.children].filter(isLayoutBlock);
   if(direct.length<2)return;
   const key=zoneKey(parent,view);
   const zone={key,parent,view,baseOrder:direct.map(node=>node.dataset.pgmLayoutBlockKey)};
   zones.set(key,zone);
   parent.dataset.pgmLayoutZoneKey=key;
   direct.forEach(node=>baseLocations.set(node.dataset.pgmLayoutBlockKey,key));
   baseOrders.set(key,zone.baseOrder.slice());
  });
 });
}
function restoreSavedLayout(){
 // Rebuild cross-column / cross-container placements first, then apply each zone's order.
 Object.entries(state.locations||{}).forEach(([blockId,zoneId])=>{
  const block=blocks.get(blockId),zone=zones.get(zoneId);
  if(!block||!zone||block===zone.parent||block.contains(zone.parent))return;
  if(viewOf(block)!==zone.view)return;
  if(block.parentElement!==zone.parent)zone.parent.appendChild(block);
 });
 zones.forEach(zone=>{
  const order=state.orders[zone.key];
  if(Array.isArray(order))applyOrder(zone,order);
 });
 Object.entries(state.fullWidth||{}).forEach(([key,on])=>{
  const block=blocks.get(key);if(block)applyFullWidth(block,!!on);
 });
}
function currentBlockCount(view){
 let count=0;
 blocks.forEach(block=>{if(viewOf(block)===view&&zones.has(block.parentElement?.dataset.pgmLayoutZoneKey))count++});
 return count;
}
function setToolbarStatus(message){
 const status=$('#pgmLayoutStatus');
 if(status)status.textContent=message;
}
function updateToolbar(){
 if(!toolbar)return;
 const view=activeView();
 const tab=view&&$('#mainTabs .tab[data-view="'+view.id+'"]');
 const count=view?currentBlockCount(view):0;
 const label=tab?.dataset.defaultLabel||view?.id||'画面';
 const toggle=$('#pgmLayoutToggle');
 const reset=$('#pgmLayoutReset');
 if(toggle)toggle.textContent=editMode?'編集を終了':'レイアウト編集';
 if(reset)reset.hidden=!editMode;
 toolbar.dataset.activeView=view?.id||'';
 setToolbarStatus(editMode?label+'：'+count+'ブロックを配置変更できます':'配置はこの端末に自動保存されます');
}
function makeButton(text,action,label){
 const button=document.createElement('button');
 button.type='button';button.className='pgm-layout-tool';
 button.textContent=text;button.dataset.pgmLayoutAction=action;
 button.setAttribute('aria-label',label);button.title=label;
 return button;
}
function directTools(block){return [...block.children].find(node=>node.classList.contains('pgm-layout-tools'))||null}
function syncBlockTools(block){
 const tools=directTools(block);
 if(!tools)return;
 const width= $('[data-pgm-layout-action="width"]',tools);
 const columns=getGridColumnCount(block.parentElement);
 if(width){
  width.hidden=columns<2;
  const full=block.dataset.pgmLayoutFullWidth==='1';
  width.textContent=full?'標準幅':'全幅';
  width.setAttribute('aria-pressed',full?'true':'false');
 }
 const parent=block.parentElement;
 const siblings=parent?[...parent.children].filter(node=>node.dataset.pgmLayoutBlockKey&&blocks.has(node.dataset.pgmLayoutBlockKey)):[];
 const index=siblings.indexOf(block);
 const up=$('[data-pgm-layout-action="up"]',tools),down=$('[data-pgm-layout-action="down"]',tools);
 if(up)up.disabled=index<=0;
 if(down)down.disabled=index<0||index>=siblings.length-1;
}
function attachTools(block){
 if(directTools(block))return;
 block.classList.add('pgm-layout-block');
 if(block.classList.contains('panel'))block.classList.add('pgm-layout-panel');
 const tools=document.createElement('div');
 tools.className='pgm-layout-tools';tools.setAttribute('role','group');tools.setAttribute('aria-label','ブロック配置操作');
 const grip=makeButton('⠿','drag','ドラッグして移動');
 grip.classList.add('pgm-layout-drag-handle');grip.dataset.pgmLayoutDragHandle='true';grip.draggable=true;
 const up=makeButton('↑','up','ひとつ上へ移動');
 const down=makeButton('↓','down','ひとつ下へ移動');
 const width=makeButton('全幅','width','標準幅と全幅を切り替え');
 tools.append(grip,up,down,width);
 block.appendChild(tools);
 syncBlockTools(block);
}
function removeTools(){
 blocks.forEach(block=>{
  directTools(block)?.remove();
  block.classList.remove('pgm-layout-block','pgm-layout-panel','pgm-layout-dragging','pgm-layout-drop-before','pgm-layout-drop-after');
  block.draggable=false;
 });
}
function isMovableBlock(block){return !!zones.get(block.parentElement?.dataset.pgmLayoutZoneKey)}
function prepareTools(){
 blocks.forEach(block=>{if(isMovableBlock(block))attachTools(block)});
 blocks.forEach(syncBlockTools);
}
function persistCurrentLayout(){
 zones.forEach(zone=>{
  const current=currentZoneBlocks(zone);
  state.orders[zone.key]=current.map(node=>node.dataset.pgmLayoutBlockKey);
  current.forEach(node=>{state.locations[node.dataset.pgmLayoutBlockKey]=zone.key});
 });
 const ok=saveState();
 setToolbarStatus(ok?'配置を自動保存しました':'このブラウザーでは保存できませんでした');
 updateToolbar();
}
function moveBlock(block,direction){
 const parent=block?.parentElement;if(!parent)return;
 const siblings=[...parent.children].filter(node=>node.dataset.pgmLayoutBlockKey&&blocks.has(node.dataset.pgmLayoutBlockKey));
 const index=siblings.indexOf(block),next=index+direction;
 if(index<0||next<0||next>=siblings.length)return;
 if(direction<0)parent.insertBefore(block,siblings[next]);
 else parent.insertBefore(block,siblings[next].nextSibling);
 persistCurrentLayout();
 blocks.forEach(syncBlockTools);
}
function toggleFullWidth(block){
 const on=block.dataset.pgmLayoutFullWidth!=='1';
 applyFullWidth(block,on);
 state.fullWidth[block.dataset.pgmLayoutBlockKey]=on;
 persistCurrentLayout();
 syncBlockTools(block);
}
function setEditMode(on){
 editMode=!!on;
 document.body.classList.toggle('pgm-layout-editing',editMode);
 if(editMode)prepareTools();else removeTools();
 updateToolbar();
}
function resetActiveView(){
 const view=activeView();if(!view)return;
 // Return every block to its original zone before restoring the original slot order.
 blocks.forEach((block,key)=>{
  if(viewOf(block)!==view)return;
  const destination=zones.get(baseLocations.get(key));
  if(destination&&block.parentElement!==destination.parent)destination.parent.appendChild(block);
  block.style.gridColumn=baseSpans.get(key)||'';
  block.dataset.pgmLayoutFullWidth='0';
  delete state.fullWidth[key];
  delete state.locations[key];
 });
 zones.forEach(zone=>{
  if(zone.view!==view)return;
  applyOrder(zone,baseOrders.get(zone.key)||zone.baseOrder);
  delete state.orders[zone.key];
 });
 saveState();
 if(editMode)prepareTools();
 updateToolbar();
 setToolbarStatus('このタブを初期配置に戻しました');
}
function findZone(target,view){
 let node=target;
 while(node&&node!==view){
  if(node.dataset?.pgmLayoutBlockKey){
   const owner=node.parentElement;
   const ownerZone=owner&&zones.get(owner.dataset.pgmLayoutZoneKey);
   if(ownerZone&&ownerZone.view===view)return ownerZone;
  }
  node=node.parentElement;
 }
 const parent=target?.closest?.('[data-pgm-layout-zone-key]');
 if(!parent||viewOf(parent)!==view)return null;
 return zones.get(parent.dataset.pgmLayoutZoneKey)||null;
}
function directBlockUnder(target,parent){
 let node=target;
 while(node&&node.parentElement!==parent)node=node.parentElement;
 return node?.parentElement===parent&&node.dataset.pgmLayoutBlockKey&&blocks.has(node.dataset.pgmLayoutBlockKey)?node:null;
}
function clearDropMarkers(){
 blocks.forEach(block=>block.classList.remove('pgm-layout-drop-before','pgm-layout-drop-after'));
 dragTarget=null;
}
function persistAfterDrop(){
 persistCurrentLayout();
 blocks.forEach(syncBlockTools);
}
function installToolbar(){
 const tabs=$('#mainTabs');
 if(!tabs||$('#pgmLayoutToolbar'))return;
 toolbar=document.createElement('section');
 toolbar.id='pgmLayoutToolbar';toolbar.className='pgm-layout-toolbar';
 toolbar.setAttribute('aria-label','PC版レイアウト編集');
 toolbar.innerHTML=
  '<div class="pgm-layout-brand"><span class="pgm-layout-brand-mark" aria-hidden="true">▦</span><div><b>レイアウトカスタマイズ</b><small id="pgmLayoutStatus">配置はこの端末に自動保存されます</small></div></div>'+
  '<div class="pgm-layout-actions"><span class="pgm-layout-hint" id="pgmLayoutHint">編集モードでブロックを自由に配置できます</span><button type="button" class="pgm-layout-reset" id="pgmLayoutReset" hidden>このタブを初期配置に戻す</button><button type="button" class="pgm-layout-toggle" id="pgmLayoutToggle">レイアウト編集</button></div>';
 tabs.after(toolbar);
 $('#pgmLayoutToggle').addEventListener('click',()=>setEditMode(!editMode));
 $('#pgmLayoutReset').addEventListener('click',resetActiveView);
}
function handleToolClick(event){
 const button=event.target.closest('[data-pgm-layout-action]');
 if(!button||!editMode)return;
 event.preventDefault();event.stopPropagation();
 const block=button.closest('[data-pgm-layout-block-key]');
 if(!block)return;
 if(button.dataset.pgmLayoutAction==='up')moveBlock(block,-1);
 else if(button.dataset.pgmLayoutAction==='down')moveBlock(block,1);
 else if(button.dataset.pgmLayoutAction==='width')toggleFullWidth(block);
}
function handleDragStart(event){
 const handle=event.target.closest?.('[data-pgm-layout-drag-handle]');
 const block=handle?.closest('[data-pgm-layout-block-key]');
 if(!editMode||!block){event.preventDefault();return}
 dragBlock=block;dragSourceParent=block.parentElement;clearDropMarkers();
 block.classList.add('pgm-layout-dragging');
 if(event.dataTransfer){
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData('text/plain',block.dataset.pgmLayoutBlockKey);
  try{event.dataTransfer.setDragImage(block,Math.min(60,block.offsetWidth/2),18)}catch(_){}
 }
}
function handleDragOver(event){
 if(!editMode||!dragBlock)return;
 const view=viewOf(dragBlock),zone=findZone(event.target,view);
 if(!zone||zone.parent===dragBlock||dragBlock.contains(zone.parent))return;
 const target=directBlockUnder(event.target,zone.parent);
 if(target===dragBlock)return;
 event.preventDefault();
 if(event.dataTransfer)event.dataTransfer.dropEffect='move';
 clearDropMarkers();
 if(target){
  const rect=target.getBoundingClientRect(),parentRect=zone.parent.getBoundingClientRect();
  const horizontal=getComputedStyle(zone.parent).display.includes('grid')||getComputedStyle(zone.parent).flexDirection.startsWith('row')||rect.width<parentRect.width*.72;
  const before=horizontal?event.clientX<rect.left+rect.width/2:event.clientY<rect.top+rect.height/2;
  target.classList.add(before?'pgm-layout-drop-before':'pgm-layout-drop-after');
  dragTarget={zone,target,before};
 }else dragTarget={zone,target:null,before:false};
}
function handleDrop(event){
 if(!editMode||!dragBlock)return;
 const view=viewOf(dragBlock),zone=findZone(event.target,view);
 if(!zone||zone.parent===dragBlock||dragBlock.contains(zone.parent))return;
 const target=directBlockUnder(event.target,zone.parent);
 if(target===dragBlock)return;
 event.preventDefault();
 if(target){
  const rect=target.getBoundingClientRect(),parentRect=zone.parent.getBoundingClientRect();
  const style=getComputedStyle(zone.parent);
  const horizontal=style.display.includes('grid')||style.flexDirection.startsWith('row')||rect.width<parentRect.width*.72;
  const before=horizontal?event.clientX<rect.left+rect.width/2:event.clientY<rect.top+rect.height/2;
  zone.parent.insertBefore(dragBlock,before?target:target.nextSibling);
 }else zone.parent.appendChild(dragBlock);
 clearDropMarkers();
 dragBlock.classList.remove('pgm-layout-dragging');
 dragBlock=null;dragSourceParent=null;
 persistAfterDrop();
}
function handleDragEnd(){
 if(dragBlock)dragBlock.classList.remove('pgm-layout-dragging');
 dragBlock=null;dragSourceParent=null;clearDropMarkers();
}
function updateToolbarForTab(){
 if(toolbar)requestAnimationFrame(updateToolbar);
}
function init(){
 readState();
 collectLayout();
 restoreSavedLayout();
 installToolbar();
 document.addEventListener('click',handleToolClick,true);
 document.addEventListener('dragstart',handleDragStart,true);
 document.addEventListener('dragover',handleDragOver);
 document.addEventListener('drop',handleDrop);
 document.addEventListener('dragend',handleDragEnd,true);
 $('#mainTabs')?.addEventListener('click',updateToolbarForTab);
 window.addEventListener('resize',()=>{
  if(window.innerWidth<=900&&editMode)setEditMode(false);
  else if(editMode)blocks.forEach(syncBlockTools);
 });
 updateToolbar();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
})();