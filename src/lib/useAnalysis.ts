import {ref,shallowRef,watch,type ComputedRef} from 'vue';
import {analyze,type Message} from './data';

export function useAnalysis(rows:()=>Message[],knownNames:ComputedRef<string[]>){
 const result=shallowRef(analyze([]));
 const pending=ref(false);
 watch(rows,(batch,_,cleanup)=>{
  result.value=analyze([]);
  pending.value=!!batch.length;
  if(!batch.length)return;
  const names=knownNames.value;
  let worker:Worker|undefined;
  let cancelled=false;
  cleanup(()=>{
   cancelled=true;
   worker?.terminate();
  });
  function finish(value:ReturnType<typeof analyze>){
   worker?.terminate();
   if(cancelled)return;
   result.value=value;
   pending.value=false;
  }
  function fallback(){
   if(!cancelled)finish(analyze(batch,names));
  }
  try{
   worker=new Worker(new URL('./stats.worker.ts',import.meta.url),{type:'module'});
   worker.onmessage=event=>finish(event.data);
   worker.onerror=fallback;
   worker.postMessage({rows:batch,names});
  }catch{fallback();}
 },{immediate:true});
 return {result,pending};
}
