'use strict';
const by=id=>document.getElementById(id);
const msg=text=>{by('status').textContent=text;};
const docUrl=/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[\w-]{10,150}\/edit(?:[?#]|$)/u;
const sample=`Привет, мир! Сейчас я проверяю, как выглядят опечатки, лишние пробелы и исправления.

Это вторая строка.`;
const count=s=>(s.trim().match(/\S+/gu)||[]).length;
const saveDraft=()=>chrome.storage.session.set({draft:by('text').value.slice(0,250000)}).catch(()=>{});
function present(){
 const n=count(by('text').value),wpm=Number(by('rate').value),seconds=Math.ceil(6+n*60/wpm);
 by('eta').textContent=n&&wpm>0&&Number.isFinite(seconds)?'≈ '+Math.floor(seconds/60)+' мин '+seconds%60+' сек. без исправлений и длинных пауз.':'Вставь текст, чтобы увидеть примерное время.';
}
async function listRecent(){
 const {recent=[]}=await chrome.storage.local.get('recent');
 by('recent').replaceChildren(...(Array.isArray(recent)?recent:[]).filter(x=>docUrl.test(x?.url||'')).slice(0,8).map(x=>new Option(x.title,x.url)));
 by('history').hidden=!by('recent').options.length;
}
async function setup(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const isDoc=Number.isInteger(tab?.id)&&docUrl.test(tab.url||'');
 by('name').textContent=isDoc?(tab.title||'Google Docs'):'Открой документ Google Docs, затем снова нажми значок Typing Lab.';
 const state=await chrome.runtime.sendMessage({type:'popupStatus',tabId:tab?.id});
 msg(state?.message||'');
 by('stop').hidden=!state?.active;
 by('resume').hidden=!state?.canResume;
 by('editor').disabled=!!state?.active;
 const {draft}=await chrome.storage.session.get('draft');
 if(typeof draft==='string')by('text').value=draft;
 function refresh(){
  const show=by('mode').value==='show';
  by('instruction').textContent=show?'Исправления видны в документе.':'Печатает готовый текст по буквам без опечаток.';
  by('pauses').hidden=!show;
  by('start').disabled=!isDoc||!!state?.active||!by('text').value.trim();
  present();
 }
 for(const id of ['mode','rate','text'])by(id).addEventListener('input',refresh);
 by('text').addEventListener('input',saveDraft);
 by('example').onclick=()=>{by('text').value=sample;saveDraft();refresh();};
 by('start').onclick=async()=>{
  by('start').disabled=true;
  try{
   const type=by('mode').value==='show'?'startDemo':'startPlain';
   const r=await chrome.runtime.sendMessage({type,tabId:tab.id,custom:by('text').value,wpm:by('rate').value,minSeconds:by('min').value,maxSeconds:by('max').value});
   if(r?.ok){window.close();return;}
   msg(r?.message||'Набор не запустился.');
  }catch{msg('Не удалось запустить набор.');}
  refresh();
 };
 by('stop').onclick=async()=>{await chrome.runtime.sendMessage({type:'stop'});msg('Останавливаю…');by('stop').disabled=true;};
 by('resume').onclick=async()=>{try{const r=await chrome.runtime.sendMessage({type:'resume',tabId:tab.id});if(r?.ok)window.close();else msg(r?.message||'Не удалось продолжить.');}catch{msg('Не удалось продолжить.');}};
 by('open').onclick=async()=>{const url=by('recent').value;if(docUrl.test(url))await chrome.tabs.create({url});};
 by('clear').onclick=async()=>{await chrome.storage.local.remove('recent');await listRecent();};
 refresh();await listRecent();
}
setup().catch(()=>msg('Не удалось открыть Typing Lab. Попробуй обновить расширение.'));