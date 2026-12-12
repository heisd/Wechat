import type {Message} from './data';

export function dayKey(date: Date) {
 return [date.getFullYear().toString().padStart(4,'0'), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}
export function dayOf(message:Message) {
 return dayKey(new Date(message.timestamp));
}
export function inRange(rows:Message[], range:string, start:string, end:string) {
 if (range==='all'||!rows.length) return rows;
 if (range!=='custom') {
  const last=new Date(rows.at(-1)!.timestamp);
  last.setDate(last.getDate()-Number(range)+1);
  start=dayKey(last);
  end='';
 }
 return rows.filter(row=>{
  const day=dayOf(row);
  return (!start||day>=start)&&(!end||day<=end);
 });
}

// Keep the larger multiplicity from either export, including genuine same-second repeats.
export function mergeRows(current:Message[], incoming:Message[]) {
 const remaining=new Map<string,number>();
 for(const row of current){
  const key=JSON.stringify(row);
  remaining.set(key,(remaining.get(key)??0)+1);
 }
 const added=incoming.filter(row=>{
  const key=JSON.stringify(row);
  const copies=remaining.get(key)??0;
  if(!copies) return true;
  remaining.set(key,copies-1);
  return false;
 });
 const messages=current.concat(added).sort((a,b)=>a.timestamp.localeCompare(b.timestamp));
 if(messages.length>50000) throw Error('合并后超过 50,000 条，请分开保存档案');
 return messages;
}

export function trend(daily:[string,number][]) {
 if(!daily.length) return [];
 const cursor=new Date(daily[0][0]+'T12:00:00');
 const last=daily.at(-1)![0];
 const days=Math.round((Date.parse(last+'T12:00:00')-cursor.getTime())/86400000)+1;
 const unit=days<=90?'日':days<=630?'周':days<=3650?'月':'年';
 const buckets=[];
 let index=0;
 while(dayKey(cursor)<=last){
  const start=dayKey(cursor);
  if(unit==='年') cursor.setMonth(11,31);
  if(unit==='月') cursor.setMonth(cursor.getMonth()+1,0);
  if(unit==='周') cursor.setDate(cursor.getDate()+6);
  const end=dayKey(cursor)>last?last:dayKey(cursor);
  let total=0;
  while(index<daily.length&&daily[index][0]<=end) total+=daily[index++][1];
  buckets.push({start,end,total,unit});
  cursor.setDate(cursor.getDate()+1);
 }
 return buckets;
}

export function download(blob:Blob,name:string){
 const link=document.createElement('a');
 link.href=URL.createObjectURL(blob);
 link.download=name;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
