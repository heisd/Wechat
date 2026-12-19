import {ref} from 'vue';
import {parseRecords,type Conversation} from './data';
import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL; const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const authUrl=import.meta.env.VITE_NEON_AUTH_URL;
export const usingNeon=!!authUrl;
export const neonAuth=authUrl ? import('@neondatabase/auth').then(({createAuthClient})=>createAuthClient(authUrl)) : null;
export const provider=usingNeon?'Neon':'Supabase';
export async function signOut(){
 if(!neonAuth)return supabase?.auth.signOut();
 const result=await (await neonAuth).signOut();
 if(!result.error)location.replace('/');
 return result;
}
const callback = new URLSearchParams(location.hash.slice(1));
export const resetting = location.pathname === '/reset-password' || callback.get('type') === 'recovery';
export const supabase = !usingNeon && url && key ? createClient(url,key,{
 auth:{detectSessionInUrl:!resetting}
}) : null;

// Never persist a recovery session or broadcast it to signed-in tabs.
const expiry = Number(callback.get('expires_at') ?? (Date.now()/1000 + Number(callback.get('expires_in'))));
export function recoveryActive(){
 return callback.get('type')==='recovery' && !callback.has('error') &&
  !!callback.get('access_token') && !!callback.get('refresh_token') &&
  Number.isFinite(expiry) && expiry>Date.now()/1000;
}
export const recovery = resetting && recoveryActive() && !usingNeon && url && key ? createClient(url,key,{
 auth:{storageKey:'shiyu-recovery',persistSession:false,autoRefreshToken:false}
}) : null;

export async function verifyRecovery(){
 try{
  if(!recovery)return null;
  const {data:{session}}=await recovery.auth.getSession();
  if(!session || !recoveryActive() ||
     session.access_token!==callback.get('access_token') || !session.expires_at ||
     session.expires_at<=Date.now()/1000)return null;
  const {data,error}=await recovery.auth.getUser(session.access_token);
  return error ? null : data.user;
 }finally{
  history.replaceState(null,'','/reset-password');
 }
}
export async function api(path: string, init: RequestInit = {}) {
 const token = neonAuth
  ? (await (await neonAuth).getSession()).data?.session?.token
  : (await supabase?.auth.getSession())?.data.session?.access_token;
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
