import { normalizeMediaPath, type Message } from './data';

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
export function previewKind(asset?: LocalAsset): 'image' | 'audio' | undefined {
 const mime=asset?.file.type;
 if(mime && ['image/jpeg','image/png','image/gif','image/webp','image/avif','image/bmp'].includes(mime))return 'image';
 if(mime?.startsWith('audio/'))return 'audio';
 return undefined;
}
export function formatBytes(size: number): string {return size<1024?size+' B':size<1024*1024?(size/1024).toFixed(1)+' KB':(size/1024/1024).toFixed(1)+' MB';}
