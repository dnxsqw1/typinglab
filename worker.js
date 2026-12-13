'use strict';
importScripts('engine.js');
const FOCUS="(() => ({url: location.href, online: navigator.onLine, focused: document.visibilityState === 'visible' && document.hasFocus() && document.activeElement instanceof HTMLIFrameElement && document.activeElement.classList.contains('docs-texteventtarget-iframe')}))()";
let active=null, starting=false;
const err=message=>({ok:false,message});
function documentKey(input){
  try{
    const u=new URL(input);
    const m=/^\/document\/(?:u\/\d+\/)?d\/([\w-]{10,150})\/edit\/?$/u.exec(u.pathname);
    if(u.origin!=='https://docs.google.com'||u.username||u.password||!m)return null;
    const tab=u.searchParams.get('tab')||'t.0';
    if(!/^t\.[\w-]{1,120}$/u.test(tab))return null;
    return m[1]+':'+tab;
  }catch{return null;}
}
function sleep(ms,run){
  return new Promise(resolve=>{
    if(run.stop)return resolve(false);
    const id=setTimeout(()=>{run.cancel=null;resolve(!run.stop);},ms);
    run.cancel=()=>{clearTimeout(id);run.cancel=null;resolve(false);};
  });
}
function stop(message,tabId){
  if(!active||(tabId!==undefined&&tabId!==active.target.tabId))return;
  active.stop=message||'Остановлено.';
  active.cancel?.();
}
function snapshot(s){
  if(!s)return null;
  return {phase:s.phase,message:s.message,done:s.done,total:s.total,title:s.title};
}
async function status(){
 const data=await chrome.storage.session.get('last');
 return {run:active?snapshot(active):(data.last||null)};
}
class FocusWait extends Error {}
function pauseRun(run){
  run.phase='paused';run.message='На паузе. Вернись в ту же вкладку, поставь курсор после последнего символа и нажми «Продолжить» в расширении.';
  void chrome.action.setBadgeText({text:'II'}).catch(()=>{});
}
async function awaitEditor(run,forceCheck=false){
  for(;;){
    if(run.stop)throw new Error(run.stop);
    if(run.phase==='paused'){await sleep(250,run);continue;}
    if(run.readyAt>performance.now()){await sleep(Math.min(250,run.readyAt-performance.now()),run);continue;}
    const now=performance.now();
    if(forceCheck||!run.lastFocusCheck||now-run.lastFocusCheck>=600){
      try{await ensureFocus(run);run.lastFocusCheck=performance.now();}
      catch(e){if(!(e instanceof FocusWait))throw e;pauseRun(run);continue;}
    }
    if(run.phase==='paused')continue;
    return;
  }
}
async function ensureFocus(run){
  if(run.stop)throw new Error(run.stop);
  const tab=await chrome.tabs.get(run.target.tabId);
  if(documentKey(tab.url)!==run.key)throw new Error('Документ изменился. Набор остановлен.');
  if(!tab.active)throw new FocusWait();
  const x=await chrome.debugger.sendCommand(run.target,'Runtime.evaluate',{expression:FOCUS,returnByValue:true});
  if(x.result?.value?.online===false)throw new Error('Chrome потерял подключение. Набор остановлен без автоповтора. Сверь конец текста в Docs.');
  if(documentKey(x.result?.value?.url)!==run.key)throw new Error('Документ изменился. Набор остановлен.');
  if(!x.result?.value?.focused)throw new FocusWait();
}
async function sendKey(run,event){
  if(event.kind==='text'){
    // Browser input with exactly one grapheme. The Docs API is not used.
    await chrome.debugger.sendCommand(run.target,'Input.insertText',{text:event.value});
    return;
  }
  const key=event.kind, code=key==='Enter'?13:8;
  const args={key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code};
  await chrome.debugger.sendCommand(run.target,'Input.dispatchKeyEvent',{type:'rawKeyDown',...args});
  await chrome.debugger.sendCommand(run.target,'Input.dispatchKeyEvent',{type:'keyUp',...args});
}
async function play(run,text,wpm,demoRange=null){
  let attached=false;
  try{
    await chrome.action.setBadgeText({text:'…'});
    const tab=await chrome.tabs.get(run.target.tabId);
    if(documentKey(tab.url)!==run.key)throw new Error('Открыт другой документ.');
    await chrome.windows.update(tab.windowId,{focused:true});
    await chrome.tabs.update(tab.id,{active:true});
    await chrome.debugger.attach(run.target,'1.3');attached=true;
    for(let i=6;i>0;i--){
      run.message='Кликни в точку ввода. Старт через '+i+' с.';
      await chrome.action.setBadgeText({text:String(i)});
      if(!await sleep(1000,run))throw new Error(run.stop);
    }
    run.phase='typing';
    await awaitEditor(run,true);
    run.message='Набор идёт. При смене вкладки он встанет на паузу.';
    await chrome.action.setBadgeText({text:'REC'});
    let nextAt=performance.now();
    for(const event of (demoRange?demoPlan(text,wpm,demoRange):plan(text,wpm))){
      if(event.kind==='pause')run.message='Пауза демо: '+Math.round(event.ms/1000)+' с.';
      nextAt+=Math.max(16,event.ms);
      const now=performance.now();
      if(now-nextAt>1000)nextAt=now;
      while(nextAt-performance.now()>0){
        if(!await sleep(Math.min(60000,nextAt-performance.now()),run))throw new Error(run.stop);
      }
      await awaitEditor(run,event.kind==='pause');
      if(run.readyAt>0){nextAt=performance.now();run.readyAt=0;}
      if(event.kind==='pause')continue;
      if(run.stop)throw new Error(run.stop);
      await sendKey(run,event);
      run.done+=event.count||0;
      run.message='Отправлено: '+run.done+' / '+run.total+' знаков.';
    }
    run.phase='done';run.message='Последний символ отправлен. Сверь итоговый текст в Google Docs.';
  }catch(e){
    run.phase=run.stop?'stopped':'error';
    run.message=(run.stop||(e?.message||'Chrome остановил ввод.'))+' Отправлено '+run.done+' / '+run.total+' знаков. Перед повтором сверь их в Docs.';
  }finally{
    try{if(attached){run.detaching=true;await chrome.debugger.detach(run.target);}}catch{}
    try{await chrome.action.setBadgeText({text:''});}catch{}
    try{await chrome.storage.session.set({last:snapshot(run)});}catch{}
    if(active===run)active=null;
  }
}
async function saveRecent(tab,key){
  const [id,part]=key.split(':');
  const url='https://docs.google.com/document/d/'+id+'/edit?tab='+part;
  const {recent=[]}=await chrome.storage.local.get('recent');
  const item={url,title:(tab.title||'Google Docs').slice(0,120)};
  await chrome.storage.local.set({recent:[item,...(Array.isArray(recent)?recent:[]).filter(x=>x?.url!==url)].slice(0,8)});
}
async function startPlain(m){
  if(active||starting)return err('Сначала останови текущий набор.');
  const wpm=Number(m.wpm),text=typeof m.custom==='string'?m.custom.replace(/\r\n?/gu,'\n'):'';
  if(!text.trim()||text.length>250000||/[\u0000-\u0008\u000b-\u001f]/u.test(text)||wpm<=0||!Number.isFinite(wpm)||!Number.isFinite(60000/wpm))return err('Проверь текст и скорость.');
  starting=true;
  try{
    const tab=await chrome.tabs.get(m.tabId),key=documentKey(tab.url);
    if(!tab.active||!key)return err('Открой вкладку редактирования Google Docs.');
    const run={key,target:{tabId:tab.id},phase:'countdown',message:'Поставь курсор в документ.',done:0,total:text.length,title:tab.title,stop:null};
    active=run;
    void saveRecent(tab,key).catch(()=>{});
    void play(run,text,wpm);
    return {ok:true,run:snapshot(run)};
  }finally{starting=false;}
}
async function startDemo(tabId,minSeconds,maxSeconds,custom,wpm){
  if(active||starting||!Number.isInteger(tabId))return err('Сначала останови текущий набор.');
  const body=(typeof custom==='string'?custom:'').replace(/\r\n?/gu,'\n');
  if(!Number.isFinite(wpm)||wpm<=0||!Number.isFinite(60000/wpm)||body.length>250000||/[\u0000-\u0008\u000b-\u001f]/u.test(body))return err('Проверь текст и положительную скорость.');
  const text=body.trim()?body:DEMO_EXAMPLE;
  if(!Number.isFinite(minSeconds)||!Number.isFinite(maxSeconds)||minSeconds<0||maxSeconds>600||minSeconds>maxSeconds)return err('Укажи диапазон от 0 до 600 секунд.');
  starting=true;
  try{
    const tab=await chrome.tabs.get(tabId),key=documentKey(tab.url);
    if(!tab.active||!key)return err('Открой вкладку редактирования личного Google Документа.');
    const run={key,target:{tabId},phase:'countdown',message:'Демо: поставь курсор в пустой документ.',done:0,total:text.length,title:tab.title,stop:null};
    active=run;
    void saveRecent(tab,key).catch(()=>{});
    void play(run,text,wpm,{minSeconds,maxSeconds});
    return {ok:true,run:snapshot(run)};
  }finally{starting=false;}
}
async function resume(tabId){
  const run=active;
  if(!run||run.phase!=='paused'||run.target.tabId!==tabId)return err('Продолжить можно только в выбранном документе.');
  const tab=await chrome.tabs.get(tabId);
  if(!tab.active||documentKey(tab.url)!==run.key||active!==run||run.stop)return err('Вернись в исходную вкладку Docs.');
  run.readyAt=performance.now()+3500;
  run.phase='typing';run.message='Поставь курсор после последнего символа. Продолжение через 3 с.';
  return {ok:true};
}
function respond(p,send){
  Promise.resolve(p).then(send,e=>send(err(e?.message||'Ошибка расширения.')));
  return true;
}
chrome.runtime.onMessage.addListener((m,s,send)=>{
  if(s.id!==chrome.runtime.id||s.url!==chrome.runtime.getURL('popup.html'))return false;
  if(m?.type==='startDemo')return respond(startDemo(m.tabId,Number(m.minSeconds),Number(m.maxSeconds),m.custom,Number(m.wpm)),send);
  if(m?.type==='startPlain')return respond(startPlain(m),send);
  if(m?.type==='resume')return respond(resume(m.tabId),send);
  if(m?.type==='popupStatus')return respond(status().then(x=>({active:!!active,canResume:active?.phase==='paused'&&active?.target.tabId===m.tabId,message:x.run?.message||''})),send);
  if(m?.type==='stop'){stop('Остановлено вручную.');send({ok:true});}
  return false;
});
chrome.tabs.onActivated.addListener(x=>{
  if(active?.phase==='typing'&&x.tabId!==active.target.tabId)pauseRun(active);
});
chrome.tabs.onRemoved.addListener(id=>stop('Вкладка закрыта.',id));
chrome.tabs.onUpdated.addListener((id,change)=>{
  if(active?.target.tabId===id&&((change.url&&documentKey(change.url)!==active.key)||change.status==='loading'))stop('Документ изменился. Набор остановлен.',id);
});
chrome.debugger.onDetach.addListener((target)=>{
  if(!active?.detaching)stop('Chrome прекратил управление вкладкой.',target.tabId);
});