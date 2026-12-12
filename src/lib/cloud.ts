import {ref} from 'vue';
import {parseRecords,type Conversation} from './data';
import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL; const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const supabase = url && key ? createClient(url,key) : null;
export async function api(path: string, init: RequestInit = {}) {
 const session = await supabase?.auth.getSession(); const token = session?.data.session?.access_token;
 if (!token) throw new Error('请先登录再使用云端功能');
 const response = await fetch('/api'+path,{...init,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,...init.headers}});
 if (!response.ok) { const error = await response.json().catch(()=>({detail:'服务暂时不可用'})); throw new Error(typeof error.detail === 'string' ? error.detail : '请求参数校验失败'); }
 return response.status===204 ? null : response.json();
}

interface CloudRecord {
 id:string;
 name:string;
 created_at:string;
 message_count:number;
}

export function useCloudRecords(){
 const cloudRows=ref<CloudRecord[]>([]);
 let generation=0;
 function invalidate(){generation++;}
 async function loadRecords(){
  const current=++generation;
  const records=await api('/conversations');
  if(current===generation)cloudRows.value=records;
 }
 function saveRecord({name,messages}:Conversation){
  return api('/conversations',{method:'POST',body:JSON.stringify({name,messages})});
 }
 async function readRecord(id:string):Promise<Conversation|undefined>{
  const current=++generation;
  const record=await api('/conversations/'+encodeURIComponent(id));
  if(current!==generation)return;
  record.messages=parseRecords(JSON.stringify(record.messages),'cloud.json');
  return record;
 }
 async function deleteRecord(id:string){
  const current=++generation;
  await api('/conversations/'+encodeURIComponent(id),{method:'DELETE'});
  if(current!==generation)return;
  cloudRows.value=cloudRows.value.filter(record=>record.id!==id);
 }
 return {cloudRows,loadRecords,saveRecord,readRecord,deleteRecord,invalidate};
}
