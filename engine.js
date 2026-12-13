'use strict';
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const chars=s=>Array.from(segmenter.segment(s),x=>x.segment);
const splitWords=s=>s.match(/\S+\s*|^\s+/gu)||[];
function* plan(text,wpm){
  for(const word of splitWords(text)){
    const parts=chars(word),tick=(60000/wpm)/parts.length;
    for(const c of parts)yield {ms:tick,kind:c==='\n'?'Enter':'text',value:c,count:c.length};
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
 let prior='',index=0,nextBreak=2+Math.floor(rng()*4),seen=0;
 const last={letter:-Infinity,space:-Infinity,punct:-Infinity};
 for(const word of splitWords(text)){
  if(maxSeconds&&index===nextBreak){
   yield {kind:'pause',ms:1000*(minSeconds+(maxSeconds-minSeconds)*rng())};
   nextBreak=index+8+Math.floor(rng()*12);
  }
  if(prior){
   const ms=/\n\s*\n/u.test(prior)?900+rng()*600:/[.!?…][»”"')\]]*\s*$/u.test(prior)?350+rng()*450:0;
   if(ms)yield {kind:'pause',ms};
  }
  const parts=chars(word),tick=(60000/wpm)/parts.length;
  for(const c of parts){
   const type=c===' '?'space':/[.,!?;:]/u.test(c)&&c.length===1?'punct':neighbor(c)?'letter':'';
   if(type&&seen>=4&&(last[type]===-Infinity||(seen-last[type]>=60&&rng()<0.025))){
    const wrong=type==='space'?' ':type==='punct'?(c===','?'.':','):neighbor(c);
    yield {ms:Math.min(tick*.65,300),kind:'text',value:wrong,count:0};
    yield {ms:350+rng()*300,kind:'Backspace',count:0};
    last[type]=seen;
   }
   yield {ms:tick*(.8+.4*rng()),kind:c==='\n'?'Enter':'text',value:c,count:c.length};
   seen++;
  }
  prior=word;index++;
 }
}