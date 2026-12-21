/* Draggable animated Tepcon widget with rotating comment bubbles. */
(()=>{
'use strict';
const card=document.querySelector('.tepcon-card');
if(!card||card.dataset.widgetReady==='1')return;
const bunny=card.querySelector('.tepcon-bunny');
const bubble=card.querySelector('.tepcon-speech');
if(!bunny||!bubble)return;
card.dataset.widgetReady='1';
const STORE='denryoku_tepcon_position_v2';
const messages=[
 'こんにちは！今日の電力需給を一緒にチェックしよう！',
 '広域予備率は、需給の余力を確認する大切な指標だよ。',
 'インバランス価格は、エリアと30分コマごとに確認してね！',
 '太陽光の出力制御見通しは、当日・翌日・翌々日を確認できるよ。',
 'データの更新時刻も見てね。取得時刻と公式の公表時刻は違うことがあるよ。',
 '「未取得」は「抑制なし」とは違うよ。公表元の状況も確認してね。',
 '気になるエリアを選んで、需要や予備率の変化を追いかけよう！',
 '今日も安定した電力供給を目指していこう！'
];
let messageIndex=0;
let x=0,y=110,xRatio=null,yRatio=null,drag=null,suppressClick=false,resizeFrame=0;
function clamp(value,min,max){return Math.max(min,Math.min(max,value))}
function limits(){
 const rect=card.getBoundingClientRect();
 return {maxX:Math.max(8,window.innerWidth-rect.width-8),maxY:Math.max(8,window.innerHeight-rect.height-8),width:rect.width,height:rect.height};
}
function position(xValue,yValue,persist){
 const lim=limits();
 x=clamp(xValue,8,lim.maxX);
 y=clamp(yValue,8,lim.maxY);
 card.style.setProperty('left',x+'px','important');
 card.style.setProperty('top',y+'px','important');
 card.style.setProperty('right','auto','important');
 card.style.setProperty('bottom','auto','important');
 card.style.setProperty('transform','none','important');
 if(persist){
  xRatio=lim.maxX?x/lim.maxX:1;
  yRatio=lim.maxY?y/lim.maxY:0.15;
  try{localStorage.setItem(STORE,JSON.stringify({xRatio,yRatio}))}catch(e){}
 }
}
function restorePosition(){
 let saved=null;
 try{saved=JSON.parse(localStorage.getItem(STORE)||'null')}catch(e){}
 const lim=limits();
 if(saved&&Number.isFinite(saved.xRatio)&&Number.isFinite(saved.yRatio)){
  xRatio=clamp(saved.xRatio,0,1);
  yRatio=clamp(saved.yRatio,0,1);
  position(xRatio*lim.maxX,yRatio*lim.maxY,false);
 }else{
  position(window.innerWidth-lim.width-18,Math.max(90,Math.min(150,window.innerHeight*.16)),false);
  const initial=limits();
  xRatio=initial.maxX?x/initial.maxX:1;
  yRatio=initial.maxY?y/initial.maxY:0.15;
 }
}
function nextMessage(){
 messageIndex=(messageIndex+1)%messages.length;
 bubble.textContent=messages[messageIndex];
 bubble.classList.remove('is-speaking');
 void bubble.offsetWidth;
 bubble.classList.add('is-speaking');
}
bubble.addEventListener('click',event=>{
 event.preventDefault();
 event.stopPropagation();
 nextMessage();
});
bubble.addEventListener('keydown',event=>{
 if(event.key==='Enter'||event.key===' '){
  event.preventDefault();
  event.stopPropagation();
  nextMessage();
 }
});
bubble.setAttribute('role','button');
bubble.setAttribute('tabindex','0');
bubble.setAttribute('aria-label','テプコンのコメント。クリックすると次のコメント');
bunny.setAttribute('title','ドラッグしてテプコンを移動');
bunny.style.cursor='grab';
bunny.addEventListener('pointerdown',event=>{
 if(event.pointerType==='mouse'&&event.button!==0)return;
 const rect=card.getBoundingClientRect();
 drag={id:event.pointerId,offsetX:event.clientX-rect.left,offsetY:event.clientY-rect.top,startX:event.clientX,startY:event.clientY,moved:false};
 try{bunny.setPointerCapture(event.pointerId)}catch(e){}
 event.preventDefault();
});
bunny.addEventListener('pointermove',event=>{
 if(!drag||drag.id!==event.pointerId)return;
 const distance=Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY);
 if(!drag.moved&&distance<4)return;
 drag.moved=true;
 card.classList.add('is-dragging');
 position(event.clientX-drag.offsetX,event.clientY-drag.offsetY,false);
 event.preventDefault();
});
function finishDrag(event){
 if(!drag||drag.id!==event.pointerId)return;
 const moved=drag.moved;
 drag=null;
 card.classList.remove('is-dragging');
 if(moved){
  position(x,y,true);
  suppressClick=true;
  window.setTimeout(()=>{suppressClick=false},260);
 }
 try{bunny.releasePointerCapture(event.pointerId)}catch(e){}
}
bunny.addEventListener('pointerup',finishDrag);
bunny.addEventListener('pointercancel',finishDrag);
card.addEventListener('click',event=>{
 if(suppressClick){
  event.preventDefault();
  event.stopPropagation();
  suppressClick=false;
 }
},true);
window.addEventListener('resize',()=>{
 if(resizeFrame)return;
 resizeFrame=window.requestAnimationFrame(()=>{
  resizeFrame=0;
  const lim=limits();
  position((xRatio??0.9)*lim.maxX,(yRatio??0.15)*lim.maxY,false);
 });
});
restorePosition();
window.setInterval(nextMessage,8500);
})();