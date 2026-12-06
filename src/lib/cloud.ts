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