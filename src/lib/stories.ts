import {isRecallNotice,messageType,storyText,type Message} from './data';
import {dayOf} from './memories';

interface Day {
 date:string;
 total:number;
 photos:number;
 stars:number;
 note:string;
 quotes:Set<string>;
}

// Rank dates by explicit saves, photos and activity. Prefer quotes unique to
// a day so a repeated greeting cannot fill the timeline.
export function stories(rows:Message[],notes:Map<Message,string>,titles:Map<string,string>){
 const days=new Map<string,Day>();
 const frequency=new Map<string,number>();
 for(const row of rows){
  if(isRecallNotice(row))continue;
  const date=dayOf(row);
  let day=days.get(date);
  if(!day){
   day={date,total:0,photos:0,stars:0,note:'',quotes:new Set()};
   days.set(date,day);
  }
  day.total++;
  if(messageType(row)==='image')day.photos++;
  if(notes.has(row)){
   day.stars++;
   day.note ||= notes.get(row)?.trim()||'';
  }
  const quote=storyText(row);
  if(!quote||day.quotes.has(quote))continue;
  day.quotes.add(quote);
  frequency.set(quote,(frequency.get(quote)??0)+1);
 }
 const selected=[];
 for(const day of days.values()){
  let excerpt='';
  for(const quote of day.quotes){
   if(frequency.get(quote)===1&&quote.length>excerpt.length)excerpt=quote;
  }
  const manual=titles.get(day.date);
  if(!manual&&!day.note&&!excerpt&&!day.photos&&!day.stars)continue;
  const reason=[
   day.stars&&day.stars+' 条收藏',
   day.photos&&day.photos+' 张照片',
   day.total+' 条消息',
  ].filter(Boolean).join(' · ');
  const original=day.note||excerpt;
  const fallback=day.photos?'这一天的照片':'收藏的瞬间';
  const automatic=original.length>36?Array.from(original).slice(0,36).join('')+'…':original||fallback;
  const score=(manual?100:0)+(day.stars?50:0)+(excerpt?10:0)+Math.min(10,day.photos)*2+Math.log2(day.total+1);
  selected.push({date:day.date,title:manual||automatic,reason,score});
 }
 return selected.sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date));
}
