import type {Message} from './data';

export interface Snapshot {
 name:string;
 messages:Message[];
 notes:[number,string][];
 hidden:string[];
 titles?:[string,string][];
}

// Serialize operations from the moment they are requested, including database opening.
export function archive<T>(action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 if(navigator.locks)return navigator.locks.request('shiyu-snapshots',()=>transaction(action));
 return transaction(action);
}

async function transaction<T>(action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('shiyu-local',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('snapshots');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
 try{
  return await new Promise<T>((resolve,reject)=>{
   const tx=db.transaction('snapshots','readwrite');
   const request=action(tx.objectStore('snapshots'));
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=()=>reject(tx.error);
  });
 }finally{db.close();}
}
