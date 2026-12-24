/* PGM desktop layout customizer: per-tab drag, keyboard-friendly moves, sizing and local persistence. */
(() => {
'use strict';
const STORAGE_KEY='pgm_desktop_layout_v1';
const BLOCK_SELECTOR=[
 // Main dashboard cards, groups and independent functional sections.
 '.panel','.grid2','.grid3','.grid4','.kpis','.heading','.notice','section','article','[data-layout-block]',
 '.tab-toolbar','.imb-toolbar','.occto-toolbar','.adv-grid','.adv-overview','.adv-command-strip',
 '.adv-panel','.adv-stat','[data-adv-panel]','.admin-center-panel','.data-quality-panel','.recovery-panel',
 '.balance-history-panel','.weather-summary-strip','.weather-forecast-grid','.weather-analysis-grid',
 '.weather-selected-layout','.weather-forecast-section','.weather-nowcast-panel','.weather-now-content',
 '.weather-source-panel','.weather-alert-panel','.weather-rain24-panel','.weather-daily-panel',
 '.weather-hourly-panel','.weather-detail-panel','.weather-model-panel','.weather-model-panel-wide',
 '.weather-source-grid','.weather-section-nav','.weather-google-card','.occto-history-panel',
 '.occto-area-panel','.occto-wide-shell','.occto-area-shell','.imb-page-head','.imb-footnote',
 '.imb-section-head','.imb-chart-panel','.imb-detail-panel','.imb-control-card','.imb-toolbar-grid',
 '.solar-source-grid','.solar-source-card'
].join(',');
const $=(selector,root=document)=>root.querySelector(selector);
const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
let toolbar=null,editMode=false,dragBlock=null,dragTarget=null,resizeState=null,pointerState=null;
let state={version:2,orders:{},locations:{},fullWidth:{},sizes:{}};
const zones=new Map();
const blocks=new Map();
const baseOrders=new Map();
const baseLocations=new Map();
const baseSpans=new Map();
const baseStyles=new Map();
let storageAvailable=true;

function readState(){
 try{
  const raw=localStorage.getItem(STORAGE_KEY);
  if(!raw)return;
  const parsed=JSON.parse(raw);
  if(parsed&&(parsed.version===1||parsed.version===2)){
   state={version:2,orders:parsed.orders||{},locations:parsed.locations||{},fullWidth:parsed.fullWidth||{},sizes:parsed.sizes||{}};
  }
 }catch(_){storageAvailable=false}
}
function saveState(){
 try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));storageAvailable=true;return true}
 catch(_){storageAvailable=false;return false}
}
function activeView(){return $('.view.active')}
function viewOf(node){return node?.closest('.view')||null}

/* Keep OCCTO's wide-area reserve panel owned by its dedicated top-level tab.
   This also repairs older local layouts that may have left the panel elsewhere. */
let wideReserveOwnershipObserver=null;
function normalizeWideReserveOwnership(){
 const view=$('#wide-reserve');
 const panel=$('#occtoReservePanel');
 if(!view||!panel)return;
 if(!view.contains(panel))view.prepend(panel);
 ['.occto-block-summary','.occto-history-panel','.occto-area-panel'].forEach(selector=>{
  $$(selector).forEach(node=>{
   if(!panel.contains(node))panel.appendChild(node);
  });
 });
}
function installWideReserveOwnershipGuard(){
 normalizeWideReserveOwnership();
 if(wideReserveOwnershipObserver||typeof MutationObserver==='undefined')return;
 const observer=new MutationObserver(records=>{
  const panel=$('#occtoReservePanel');
  const movedOwnedNode=records.some(record=>[...record.removedNodes].some(node=>{
   if(node.nodeType!==1)return false;
   return node===panel||node.contains?.(panel)||
    node.matches?.('.occto-block-summary,.occto-history-panel,.occto-area-panel')||
    !!node.querySelector?.('.occto-block-summary,.occto-history-panel,.occto-area-panel');
  }));
  if(movedOwnedNode)normalizeWideReserveOwnership();
 });
 observer.observe(document.body,{childList:true,subtree:true});
 wideReserveOwnershipObserver=observer;
}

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
 const key=block.dataset.pgmLayoutBlockKey;
 block.dataset.pgmLayoutFullWidth=on?'1':'0';
 if(on)block.style.gridColumn='1 / -1';
 else{
  const saved=state.sizes?.[key];
  block.style.gridColumn=saved?.gridSpan>1?'span '+saved.gridSpan:(baseSpans.get(key)||'');
 }
}
function applySavedSizes(){
 Object.entries(state.sizes||{}).forEach(([key,size])=>{
  const block=blocks.get(key);if(!block||!size)return;
  if(Number.isFinite(size.gridSpan)&&getGridColumnCount(block.parentElement)>1){
   block.style.gridColumn='span '+Math.max(1,Math.min(getGridColumnCount(block.parentElement),size.gridSpan));
  }else if(Number.isFinite(size.widthPct)){
   const pct=Math.max(25,Math.min(100,size.widthPct));
   block.style.width=pct+'%';
   if(getComputedStyle(block.parentElement).display.includes('flex'))block.style.flexBasis=pct+'%';
  }
  if(Number.isFinite(size.heightPx)){
   block.style.height=Math.max(120,Math.min(1800,size.heightPx))+'px';
   block.style.overflow='auto';
  }
 });
}
function getGridColumnCount(parent){
 if(!parent)return 1;
 const style=getComputedStyle(parent);
 if(style.display!=='grid'&&style.display!=='inline-grid')return 1;
 const value=style.gridTemplateColumns;
 if(!value||value==='none')return 1;
 return value.trim().split(/\s+/).length;
}
function collectLayout(){
 zones.clear();blocks.clear();baseOrders.clear();baseLocations.clear();baseSpans.clear();baseStyles.clear();
 $$('.view').forEach(view=>{
  // Only decorate leaf layout blocks. Parent grids/sections that contain
  // editable child cards must not place a second toolbar over those controls.
  const candidates=Array.from(view.querySelectorAll(BLOCK_SELECTOR)).filter(node=>
   viewOf(node)===view&&! [...node.children].some(isLayoutBlock)
  );
  candidates.forEach(node=>{
   const key=blockKey(node,view);
   node.dataset.pgmLayoutBlockKey=key;
   blocks.set(key,node);
   baseSpans.set(key,node.style.gridColumn||'');
   baseStyles.set(key,{width:node.style.width,height:node.style.height,flexBasis:node.style.flexBasis,
    overflow:node.style.overflow,maxWidth:node.style.maxWidth,gridColumn:node.style.gridColumn});
  });
  const parents=[view,...$$('*',view)];
  parents.forEach(parent=>{
   const direct=[...parent.children].filter(isLayoutBlock);
   if(direct.length<1)return;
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
 applySavedSizes();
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
 if(toggle){
  toggle.textContent=editMode?'▣ 編集を終了':'▦ レイアウト編集';
  toggle.setAttribute('aria-pressed',editMode?'true':'false');
  toggle.classList.toggle('is-editing',editMode);
 }
 if(reset)reset.hidden=!editMode;
 toolbar.hidden=!editMode;
 toolbar.setAttribute('aria-hidden',editMode?'false':'true');
 toolbar.dataset.activeView=view?.id||'';
 setToolbarStatus(label+'：'+count+'ブロックを移動・サイズ調整できます');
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
 grip.classList.add('pgm-layout-drag-handle');grip.dataset.pgmLayoutDragHandle='true';grip.draggable=false;
 const up=makeButton('↑','up','ひとつ上へ移動');
 const down=makeButton('↓','down','ひとつ下へ移動');
 const width=makeButton('全幅','width','標準幅と全幅を切り替え');
 tools.append(grip,up,down,width);
 block.appendChild(tools);
 const resizeX=document.createElement('span');resizeX.className='pgm-layout-resize-handle pgm-layout-resize-x';
 resizeX.dataset.pgmLayoutResize='x';resizeX.setAttribute('role','separator');resizeX.setAttribute('aria-orientation','vertical');
 resizeX.setAttribute('aria-label','右端をドラッグして横幅を変更');resizeX.title='右端をドラッグ：横幅';
 const resizeY=document.createElement('span');resizeY.className='pgm-layout-resize-handle pgm-layout-resize-y';
 resizeY.dataset.pgmLayoutResize='y';resizeY.setAttribute('role','separator');resizeY.setAttribute('aria-orientation','horizontal');
 resizeY.setAttribute('aria-label','下端をドラッグして高さを変更');resizeY.title='下端をドラッグ：高さ';
 const resizeBoth=document.createElement('span');resizeBoth.className='pgm-layout-resize-handle pgm-layout-resize-both';
 resizeBoth.dataset.pgmLayoutResize='both';resizeBoth.setAttribute('role','separator');
 resizeBoth.setAttribute('aria-label','右下をドラッグして幅と高さを変更');resizeBoth.title='右下をドラッグ：幅と高さ';
 block.append(resizeX,resizeY,resizeBoth);
 syncBlockTools(block);
}
function removeTools(){
 blocks.forEach(block=>{
  directTools(block)?.remove();
  block.querySelectorAll('.pgm-layout-resize-handle').forEach(node=>node.remove());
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
 // Return every block to its original zone and restore its original inline dimensions.
 blocks.forEach((block,key)=>{
  if(viewOf(block)!==view)return;
  const destination=zones.get(baseLocations.get(key));
  if(destination&&block.parentElement!==destination.parent)destination.parent.appendChild(block);
  const original=baseStyles.get(key)||{};
  block.style.width=original.width||'';
  block.style.height=original.height||'';
  block.style.flexBasis=original.flexBasis||'';
  block.style.overflow=original.overflow||'';
  block.style.maxWidth=original.maxWidth||'';
  block.style.gridColumn=original.gridColumn||'';
  block.dataset.pgmLayoutFullWidth='0';
  delete state.fullWidth[key];
  delete state.locations[key];
  delete state.sizes[key];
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
  '<div class="pgm-layout-brand"><span class="pgm-layout-brand-mark" aria-hidden="true">▦</span><div><b>レイアウト編集中</b><small id="pgmLayoutStatus">配置はこの端末に自動保存されます</small></div></div>'+
  '<div class="pgm-layout-actions"><span class="pgm-layout-hint" id="pgmLayoutHint">⠿移動 ・ 右端＝横幅 ・ 下端＝高さ ・ 右下＝両方</span><button type="button" class="pgm-layout-reset" id="pgmLayoutReset" hidden>このタブを初期配置に戻す</button></div>';
 const navigationEditor=$('#tabReorderToolbar');
 if(navigationEditor){
  navigationEditor.classList.add('pgm-layout-navigation');
  navigationEditor.setAttribute('aria-label','画面ナビゲーションの配置編集');
  toolbar.appendChild(navigationEditor);
 }
 toolbar.hidden=true;toolbar.setAttribute('aria-hidden','true');
 tabs.after(toolbar);
 const entry=$('#pgmLayoutToggle');
 if(entry)entry.addEventListener('click',()=>setEditMode(!editMode));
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
function handlePointerDown(event){
 if(!editMode||event.button!==0)return;
 const resizeHandle=event.target.closest?.('[data-pgm-layout-resize]');
 const dragHandle=event.target.closest?.('[data-pgm-layout-drag-handle]');
 const block=(resizeHandle||dragHandle)?.closest('[data-pgm-layout-block-key]');
 if(!block)return;
 event.preventDefault();
 event.stopPropagation();
 if(resizeHandle){
  const rect=block.getBoundingClientRect();
  const parent=block.parentElement;
  resizeState={block,mode:resizeHandle.dataset.pgmLayoutResize,pointerId:event.pointerId,
   startX:event.clientX,startY:event.clientY,startWidth:rect.width,startHeight:rect.height,
   parentWidth:parent?.clientWidth||rect.width,columns:getGridColumnCount(parent)};
  block.classList.add('pgm-layout-resizing');
  try{resizeHandle.setPointerCapture(event.pointerId)}catch(_){}
  return;
 }
 pointerState={block,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,moved:false};
 dragBlock=block;clearDropMarkers();
 try{dragHandle.setPointerCapture(event.pointerId)}catch(_){}
}
function updateResize(event){
 const current=resizeState;if(!current||current.pointerId!==event.pointerId)return;
 const {block,mode,startX,startY,startWidth,startHeight,parentWidth,columns}=current;
 const key=block.dataset.pgmLayoutBlockKey;
 const size={...(state.sizes[key]||{})};
 if(mode==='x'||mode==='both'){
  const desired=Math.max(160,Math.min(Math.max(240,parentWidth),startWidth+event.clientX-startX));
  if(columns>1){
   const parent=block.parentElement,style=getComputedStyle(parent);
   const gap=parseFloat(style.columnGap)||0;
   const left=(parseFloat(style.paddingLeft)||0)+(parseFloat(style.paddingRight)||0);
   const unit=Math.max(80,(parent.clientWidth-left-gap*(columns-1))/columns);
   const span=Math.max(1,Math.min(columns,Math.round((desired+gap)/(unit+gap))));
   block.style.gridColumn=span>1?'span '+span:(baseSpans.get(key)||'');
   block.style.width='';block.style.flexBasis='';
   size.gridSpan=span;delete size.widthPct;
  }else{
   const parentWidth=Math.max(1,block.parentElement?.clientWidth||parentWidth);
   const pct=Math.max(25,Math.min(100,desired/parentWidth*100));
   block.style.width=pct+'%';
   if(getComputedStyle(block.parentElement).display.includes('flex'))block.style.flexBasis=pct+'%';
   size.widthPct=Math.round(pct*10)/10;delete size.gridSpan;
  }
 }
 if(mode==='y'||mode==='both'){
  const height=Math.max(120,Math.min(1800,startHeight+event.clientY-startY));
  block.style.height=Math.round(height)+'px';block.style.overflow='auto';
  size.heightPx=Math.round(height);
 }
 state.sizes[key]=size;
}
function updateDragTarget(event){
 if(!pointerState||!pointerState.moved||!dragBlock)return;
 const view=viewOf(dragBlock);
 const hit=document.elementFromPoint(event.clientX,event.clientY);
 const zone=findZone(hit,view);
 if(!zone||zone.parent===dragBlock||dragBlock.contains(zone.parent)){
  clearDropMarkers();return;
 }
 const target=directBlockUnder(hit,zone.parent);
 if(target===dragBlock){clearDropMarkers();return}
 clearDropMarkers();
 if(target){
  const rect=target.getBoundingClientRect(),parentRect=zone.parent.getBoundingClientRect();
  const style=getComputedStyle(zone.parent);
  const horizontal=style.display.includes('grid')||style.flexDirection.startsWith('row')||rect.width<parentRect.width*.72;
  const before=horizontal?event.clientX<rect.left+rect.width/2:event.clientY<rect.top+rect.height/2;
  target.classList.add(before?'pgm-layout-drop-before':'pgm-layout-drop-after');
  dragTarget={zone,target,before};
 }else dragTarget={zone,target:null,before:false};
}
function handlePointerMove(event){
 if(resizeState){updateResize(event);return}
 if(!pointerState||pointerState.pointerId!==event.pointerId)return;
 const dx=event.clientX-pointerState.startX,dy=event.clientY-pointerState.startY;
 if(!pointerState.moved&&Math.hypot(dx,dy)<6)return;
 pointerState.moved=true;
 dragBlock.classList.add('pgm-layout-dragging');
 updateDragTarget(event);
}
function handlePointerUp(event){
 if(resizeState&&resizeState.pointerId===event.pointerId){
  const block=resizeState.block;
  block.classList.remove('pgm-layout-resizing');
  resizeState=null;
  persistCurrentLayout();
  blocks.forEach(syncBlockTools);
  return;
 }
 if(!pointerState||pointerState.pointerId!==event.pointerId)return;
 const block=pointerState.block;
 if(pointerState.moved&&dragTarget&&dragTarget.zone){
  const {zone,target,before}=dragTarget;
  if(target&&target!==block)zone.parent.insertBefore(block,before?target:target.nextSibling);
  else if(!target)zone.parent.appendChild(block);
  persistAfterDrop();
 }
 block.classList.remove('pgm-layout-dragging');
 pointerState=null;dragBlock=null;clearDropMarkers();
}
function handlePointerCancel(event){handlePointerUp(event)}
function updateToolbarForTab(){
 if(toolbar)requestAnimationFrame(updateToolbar);
}
let lastViewportWidth=window.innerWidth;
function init(){
 installWideReserveOwnershipGuard();
 readState();
 collectLayout();
 restoreSavedLayout();
 installToolbar();
 document.addEventListener('click',handleToolClick,true);
 document.addEventListener('pointerdown',handlePointerDown,true);
 document.addEventListener('pointermove',handlePointerMove,true);
 document.addEventListener('pointerup',handlePointerUp,true);
 document.addEventListener('pointercancel',handlePointerCancel,true);
 $('#mainTabs')?.addEventListener('click',updateToolbarForTab);
 window.addEventListener('resize',()=>{
  const nextWidth=window.innerWidth;
  // A desktop editing session must not remain open after moving to a
  // phone-sized viewport. Mobile navigation editing can still be opened
  // explicitly with the layout entry button after this transition.
  if(lastViewportWidth>900&&nextWidth<=900&&editMode)setEditMode(false);
  lastViewportWidth=nextWidth;
  if(editMode)blocks.forEach(syncBlockTools);
 });
 updateToolbar();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
})();