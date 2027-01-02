import { messageType, normalizeMediaPath, type Message } from './data';

export interface LocalAsset { file: File; url: string }
export type LocalAssets = Map<string, LocalAsset>;
const indexes=new WeakMap<LocalAssets,{relative:Map<string,LocalAsset|null>;names:Map<string,LocalAsset|null>}>();
export function createLocalAssets(files: File[]): LocalAssets {
 if(files.length>1000)throw Error('单次最多关联 1,000 个附件');
 if(files.some(f=>f.size>50*1024*1024))throw Error('单个附件不能超过 50 MB');
 if(files.reduce((n,f)=>n+f.size,0)>200*1024*1024)throw Error('附件总大小不能超过 200 MB');
 const assets: LocalAssets=new Map();
 try {
  for(const file of files){
   const path=normalizeMediaPath(file.webkitRelativePath||file.name);
   if(assets.has(path))throw Error('附件路径重复：'+path+'，请改用文件夹保留目录结构');
   assets.set(path,{file,url:URL.createObjectURL(file)});
  }
  return assets;
 }catch(error){releaseLocalAssets(assets);throw error;}
}
export function releaseLocalAssets(assets: LocalAssets){for(const asset of assets.values())URL.revokeObjectURL(asset.url);}
export function findLocalAsset(message: Message, assets: LocalAssets): LocalAsset | undefined {
 const reference=message.attachment?.path||message.attachment?.name;
 if(!reference)return undefined;
 let path: string;try{path=normalizeMediaPath(reference);}catch{return undefined;}
 if(assets.has(path))return assets.get(path);
 // Selecting individual files omits directories. A unique explicitly selected
 // file may still satisfy a path-based reference by its name.
 const flat=assets.get(path.split('/').at(-1)!);
 if(flat && !flat.file.webkitRelativePath)return flat;
 // Folder selection adds its root name. Allow this prefix only when unambiguous.
 let index=indexes.get(assets);
 if(!index){
  index={relative:new Map(),names:new Map()};
  const add=(map: Map<string,LocalAsset|null>,key:string,value:LocalAsset)=>map.set(key,map.has(key)?null:value);
  for(const [key,value] of assets){if(key.includes('/'))add(index.relative,key.slice(key.indexOf('/')+1),value);add(index.names,key.split('/').at(-1)!,value);}
  indexes.set(assets,index);
 }
 return (path.includes('/') ? index.relative.get(path) : index.names.get(path)) || undefined;
}
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i;
export function previewKind(asset?: LocalAsset): 'image' | 'video' | 'audio' | undefined {
 if (!asset) return undefined;
 const mime = (asset.file.type || '').toLowerCase();
 const name = asset.file.name || '';
 if (['image/jpeg','image/png','image/gif','image/webp','image/avif','image/bmp'].includes(mime) || (!mime && IMAGE_EXT.test(name))) return 'image';
 if (mime.startsWith('video/') || ((!mime || mime === 'application/octet-stream') && VIDEO_EXT.test(name))) return 'video';
 if (mime.startsWith('audio/') || ((!mime || mime === 'application/octet-stream') && AUDIO_EXT.test(name))) return 'audio';
 return undefined;
}
export function formatBytes(size: number): string {return size<1024?size+' B':size<1024*1024?(size/1024).toFixed(1)+' KB':(size/1024/1024).toFixed(1)+' MB';}
export function mediaFileName(message: Message): string {
 return message.attachment?.name || message.attachment?.path?.split('/').at(-1) || '';
}
export function formatDuration(seconds: number): string {
 const rounded = Math.round(seconds * 10) / 10;
 return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
export function mediaHint(message: Message, linked: boolean): string {
 if (linked) return '';
 if (message.attachment?.path || message.attachment?.name) return '附件未关联，可选择导出时的本地文件或文件夹；消息仍计入统计。';
 if (messageType(message) === 'audio') return '本机没有保存这条语音文件，时长仍会计入统计。';
 if (messageType(message) === 'video') return '本机没有保存这条视频文件，可在微信中先点播缓存后再重新导出。';
 return '导出时本机没有这个附件。';
}
