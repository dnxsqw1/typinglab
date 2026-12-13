'use strict';
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const chars=s=>Array.from(segmenter.segment(s),x=>x.segment);
const splitWords=s=>s.match(/\S+\s*|^\s+/gu)||[];
function baseTick(text,wpm){
  const words=splitWords(text);
  const totalChars=chars(text).length;
  const charsPerWord=words.length?Math.min(12,Math.max(3,totalChars/words.length)):5;
  return (60000/wpm)/charsPerWord;
}
function* plan(text,wpm){
  const tick=baseTick(text,wpm);
  for(const c of chars(text)){
    yield {ms:tick,kind:c==='\n'?'Enter':'text',value:c,count:c.length};
  }
}
const DEMO_EXAMPLE='Hello, world! This is a typing test.';
const keyRows=['qwertyuiop','asdfghjkl','zxcvbnm','йцукенгшщзхъ','фывапролджэ','ячсмитьбю'];
function neighbor(c){
 const l=c.toLowerCase();
 if(l.length!==1)return '';
 for(const row of keyRows){
  const i=row.indexOf(l);
  if(i>=0){const n=row[i?i-1:1];return c===l?n:n.toUpperCase();}
 }return '';
}
function* demoPlan(text,wpm,{minSeconds=0,maxSeconds=0}={},rng=Math.random){
 const tick=baseTick(text,wpm);
 const scale=Math.min(1.5,Math.max(0.25,40/wpm));
 let prior='',index=0,nextBreak=2+Math.floor(rng()*4),seen=0;
 const last={letter:-Infinity,space:-Infinity,punct:-Infinity};
 for(const word of splitWords(text)){
  if(maxSeconds&&index===nextBreak){
   yield {kind:'pause',ms:1000*(minSeconds+(maxSeconds-minSeconds)*rng())};
   nextBreak=index+8+Math.floor(rng()*12);
  }
  if(prior){
   const ms=/\n\s*\n/u.test(prior)?(550+rng()*350)*scale:/[.!?…][»”"')\]]*\s*$/u.test(prior)?(220+rng()*280)*scale:0;
   if(ms)yield {kind:'pause',ms};
  }
  for(const c of chars(word)){
   const type=c===' '?'space':/[.,!?;:]/u.test(c)&&c.length===1?'punct':neighbor(c)?'letter':'';
   if(type&&seen>=4&&(last[type]===-Infinity||(seen-last[type]>=60&&rng()<0.025))){
    const wrong=type==='space'?' ':type==='punct'?(c===','?'.':','):neighbor(c);
    yield {ms:Math.min(tick*.65,250*scale),kind:'text',value:wrong,count:0};
    yield {ms:(220+rng()*200)*scale,kind:'Backspace',count:0};
    last[type]=seen;
   }
   yield {ms:tick*(.8+.4*rng()),kind:c==='\n'?'Enter':'text',value:c,count:c.length};
   seen++;
  }
  prior=word;index++;
 }
}