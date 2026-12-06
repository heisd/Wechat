export type AppPlatform = 'windows' | 'android';
export interface AppRelease { platform: AppPlatform; title: string; version: string; url: string; configured: boolean }
export function isLocalDownload(value: string): boolean {
 try{return ['localhost','127.0.0.1','[::1]'].includes(new URL(value).hostname);}catch{return false;}
}

export function resolveDownloadUrl(value: string | undefined, origin: string): string {
 const raw=value?.trim();
 if(!raw || /[\x00-\x20\x7f\\]/.test(raw) || raw.startsWith('//'))return '';
 try {
  const url=raw.startsWith('/') ? new URL(raw,origin) : new URL(raw);
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.username || url.password || !(url.protocol==='https:' || (url.protocol==='http:' && local)))return '';
  return url.href;
 }catch{return '';}
}
export function appReleases(env: Record<string,string|undefined>, origin: string): AppRelease[] {
 return (['windows','android'] as const).map(platform=>{
  const key=platform.toUpperCase(),raw=env['VITE_APP_'+key+'_URL'];
  return {platform,title:platform==='windows'?'Windows 桌面版':'Android 手机版',version:env['VITE_APP_'+key+'_VERSION']?.trim()||'',url:resolveDownloadUrl(raw,origin),configured:Boolean(raw?.trim())};
 });
}
