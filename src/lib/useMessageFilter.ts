import {computed,ref,shallowRef,watch,nextTick,toRaw,type Ref} from 'vue';
import {isRecallNotice,messageType,searchableText,type Message,type Conversation,type MessageType} from './data';
import {inRange} from './memories';

export function useMessageFilter(conversation:Ref<Conversation>,notes:Ref<Map<Message,string>>){
 const range=ref('all'),startDate=ref(''),endDate=ref('');
 const search=ref(''),sender=ref('all');
 const mediaType=ref<MessageType|'all'>('all');
 const onlyStars=ref(false);
 const focus=shallowRef<Message>();
 const resultPage=ref(1);
 const visible=computed(()=>conversation.value.messages.filter(m=>!isRecallNotice(m)));
 const filtered=computed(()=>inRange(visible.value,range.value,startDate.value,endDate.value));
 const hiddenRecalls=computed(()=>conversation.value.messages.length-visible.value.length);
 // Imported rows are immutable. Cache searchable text only as long as its row lives.
 const searchCache=new WeakMap<Message,string>();
 function normalizeQuery(value:string){
  return value.normalize('NFKC').trim().toLowerCase();
 }
 const noteIndex=computed(()=>{
  const index=new Map<Message,string>();
  for(const [row,note] of notes.value)index.set(toRaw(row),normalizeQuery(note));
  return index;
 });
 const matches=computed(()=>{
  const query=normalizeQuery(search.value);
  const person=sender.value;
  const kind=mediaType.value;
  const starred=onlyStars.value;
  const saved=query||starred?noteIndex.value:undefined;
  if(!query&&!starred&&person==='all'&&kind==='all')return filtered.value;
  return filtered.value.filter(row=>{
   if(person!=='all'&&row.sender!==person)return false;
   if(kind!=='all'&&messageType(row)!==kind)return false;
   if(starred&&!saved?.has(row))return false;
   if(!query)return true;
   let text=searchCache.get(row);
   if(text===undefined){
    text=normalizeQuery(searchableText(row));
    searchCache.set(row,text);
   }
   return text.includes(query)||saved?.get(row)?.includes(query);
  });
 });
 const pageSize=50;
 const pageCount=computed(()=>Math.max(1,Math.ceil(matches.value.length/pageSize)));
 watch(pageCount,count=>{resultPage.value=Math.min(resultPage.value,count);});
 function goToResultPage(number:number){
  resultPage.value=Math.min(pageCount.value,Math.max(1,number));
  nextTick(()=>document.querySelector('.message-toolbar')?.scrollIntoView({block:'start'}));
 }
 const messages=computed(()=>{
  if(!focus.value){
   const start=(resultPage.value-1)*pageSize;
   return matches.value.slice(start,start+pageSize);
  }
  const index=visible.value.indexOf(focus.value);
  return visible.value.slice(Math.max(0,index-4),index+5);
 });
 watch([onlyStars,search,sender,mediaType,range,startDate,endDate],()=>resultPage.value=1);
 return {
  range,startDate,endDate,search,sender,mediaType,onlyStars,focus,visible,filtered,
  hiddenRecalls,matches,messages,pageCount,resultPage,goToResultPage,
 };
}
