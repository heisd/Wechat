<script setup lang="ts">
import StoryTimeline from './components/StoryTimeline.vue';
import {demoAssets} from './lib/demoAssets';
import Memories from './components/Memories.vue';
import {archive,type Snapshot} from './lib/archive';
import {download,inRange,mergeRows,trend} from './lib/memories';
import {toRaw,shallowRef,ref,computed,onMounted,onUnmounted,watch,nextTick} from 'vue';
import {MessagesSquare,LayoutDashboard,MessageCircle,Phone,Cloud,Settings2,Upload,Download,Search,X,ShieldCheck,Heart,Clock3,CalendarDays,Users,AlignLeft,Sparkles,ChevronDown,Check,Trash2,Menu} from 'lucide-vue-next';
import {analyze,analyzeCalls,demoConversation,parseRecords,messageType,searchableText,typeLabels,isRecallNotice,type Message,type MessageType,type Conversation} from './lib/data';
import {createLocalAssets,releaseLocalAssets,findLocalAsset,type LocalAssets} from './lib/media';
import MediaMessage from './components/MediaMessage.vue';
import AppDownloads from './components/AppDownloads.vue';
import CallStats from './components/CallStats.vue';
import {api,supabase} from './lib/cloud';
const conversation=shallowRef<Conversation>(demoConversation()),page=ref(location.pathname==='/download'?'downloads':'overview'),range=ref('all'),search=ref(''),sender=ref('all'),resultPage=ref(1),modal=ref(''),notice=ref(''),busy=ref(false),error=ref(''),mobile=ref(false),email=ref(''),password=ref(''),userEmail=ref(''),importName=ref(''),file=ref<File|null>(null),signup=ref(false),input=ref<HTMLInputElement>();
const cloudRows=ref<{id:string;name:string;created_at:string;message_count:number}[]>([]);
const mediaType=ref<MessageType|'all'>('all'),pendingAttachments=ref<File[]>([]),assets=ref<LocalAssets>(new Map()),attachmentInput=ref<HTMLInputElement>(),folderInput=ref<HTMLInputElement>();
const mediaTypes: MessageType[]=['text','image','audio','file'];
const mediaCount=computed(()=>conversation.value.messages.filter(m=>messageType(m)!=='text').length);
const matchedCount=computed(()=>conversation.value.messages.filter(m=>messageType(m)!=='text'&&findLocalAsset(m,assets.value)).length);
const isDemo=computed(()=>conversation.value.id==='demo');
const demoOverview=computed(()=>page.value==='overview'&&isDemo.value);
async function openExportGuide(){
 modal.value='';
 await navigate('downloads');
 await nextTick();
 document.querySelector<HTMLElement>('.page-title h1')?.focus();
}
const startDate=ref(''),endDate=ref('');
const append=ref(false),onlyStars=ref(false),anonymous=ref(false);
const titles=ref(new Map<string,string>());
function renameStory(date:string,title:string){
 if(title)titles.value.set(date,title);
 else titles.value.delete(date);
 toast('标题已更新。保存本机快照可在刷新后恢复。');
}
const notes=ref(new Map<Message,string>());
const hidden=shallowRef<string[]>([]);
const fromMemories=ref(false);
const memoryLimit=ref(24);
const memoryTab=ref('回忆日历');
const memoryMonth=ref('');
const voice=ref('');
const focus=shallowRef<Message>();
const visible=computed(()=>conversation.value.messages.filter(m=>!isRecallNotice(m)));
const filtered=computed(()=>inRange(visible.value,range.value,startDate.value,endDate.value));
const hiddenRecalls=computed(()=>conversation.value.messages.length-visible.value.length);
function useAnalysis(rows:()=>Message[]){
 const result=shallowRef(analyze([]));
 const pending=ref(false);
 watch(rows,(batch,_,cleanup)=>{
  result.value=analyze([]);
  pending.value=!!batch.length;
  if(!batch.length)return;
  const names=[...new Set(conversation.value.messages.map(m=>m.sender))];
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
   worker=new Worker(new URL('./lib/stats.worker.ts',import.meta.url),{type:'module'});
   worker.onmessage=event=>finish(event.data);
   worker.onerror=fallback;
   worker.postMessage({rows:batch,names});
  }catch{fallback();}
 },{immediate:true});
 return {result,pending};
}
const {result:stats,pending:processing}=useAnalysis(()=>filtered.value);
const {result:personal,pending:personalPending}=useAnalysis(()=>
 voice.value?filtered.value.filter(row=>row.sender===voice.value):[]
);
const cloud=computed(()=>{
 const words=voice.value?personal.value.words:stats.value.words;
 return words.filter(([word])=>!hidden.value.includes(word));
});
const callReport=computed(()=>analyzeCalls(filtered.value));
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
let returnScroll=0;
function closeContext(){
 if(fromMemories.value)navigate('memories');
 else focus.value=undefined;
 nextTick(()=>window.scrollTo(0,returnScroll));
}
function openContext(row:Message){
 returnScroll=window.scrollY;
 fromMemories.value=page.value==='memories';
 navigate('messages');
 focus.value=row;
 nextTick(()=>document.querySelector('.highlight')?.scrollIntoView({block:'center'}));
}
function openDates(start:string,end=start){
 reset();
 startDate.value=start;
 endDate.value=end;
 range.value='custom';
 navigate('messages');
}
function findWord(word:string){
 focus.value=undefined;
 onlyStars.value=false;
 mediaType.value='all';
 search.value=word;
 sender.value=voice.value||'all';
 navigate('messages');
}
function star(row:Message){
 if(!notes.value.has(row))notes.value.set(row,'');
 else if(!notes.value.get(row)||confirm('取消收藏并删除备注？'))notes.value.delete(row);
}
watch([range,startDate,endDate],()=>{voice.value='';sender.value='all';focus.value=undefined;},{flush:'sync'});
watch(page,()=>{focus.value=undefined;},{flush:'sync'});
watch([onlyStars,search,sender,mediaType,range,startDate,endDate],()=>resultPage.value=1);
const dates=computed(()=>stats.value.daily.length?stats.value.daily[0]![0]+' — '+stats.value.daily.at(-1)![0]:'暂无消息');
const colors=['#8070df','#91c9b9','#e6bc83','#adb7db'];
const buckets=computed(()=>trend(stats.value.daily));
const maxDaily=computed(()=>Math.max(0,...buckets.value.map(b=>b.total)));
const maxHeat=computed(()=>Math.max(1,...stats.value.heat.flat()));
const donut=computed(()=>{
 const {participants,total}=stats.value;
 if(!total)return 'conic-gradient(#f0edf8 0% 100%)';
 let previous=0;
 const stops=participants.slice(0,4).map(([,count],i)=>{
  const start=previous;
  previous+=count/total*100;
  return colors[i]+' '+start+'% '+previous+'%';
 });
 if(participants.length>4)stops.push('#dedde8 '+previous+'% 100%');
 return 'conic-gradient('+stops.join(',')+')';
});
function toast(text:string){notice.value=text;setTimeout(()=>notice.value='',4500);}function open(name:string){error.value='';if(name==='import'){append.value=false;file.value=null;importName.value='';pendingAttachments.value=[];}modal.value=name;}function reset(){onlyStars.value=false;focus.value=undefined;voice.value='';startDate.value='';endDate.value='';range.value='all';search.value='';sender.value='all';mediaType.value='all';resultPage.value=1;}
watch(conversation,()=>{
 notes.value.clear();
 titles.value.clear();
 hidden.value=[];
 memoryLimit.value=24;
 memoryTab.value='回忆日历';
 memoryMonth.value='';
},{flush:'sync'});
function clearAssets(){releaseLocalAssets(assets.value);assets.value=new Map();}
watch(isDemo,async(active,_,cleanup)=>{
 if(!active)return;
 let cancelled=false;
 cleanup(()=>{cancelled=true;});
 try{
  const samples=await demoAssets();
  if(cancelled||!isDemo.value)releaseLocalAssets(samples);
  else assets.value=samples;
 }catch{
  if(!cancelled)toast('演示附件暂时无法加载，请刷新重试');
 }
},{immediate:true});
function selectAttachments(event:Event){const target=event.target as HTMLInputElement;try{const next=createLocalAssets(Array.from(target.files||[]));clearAssets();assets.value=next;toast('已关联附件：'+matchedCount.value+' / '+mediaCount.value+' 条多媒体消息');}catch(e){toast((e as Error).message);}finally{target.value='';}}
function selectPendingAttachments(event:Event){const target=event.target as HTMLInputElement;pendingAttachments.value=Array.from(target.files||[]);}
function showDemo(){if(!isDemo.value)clearAssets();conversation.value=demoConversation();reset();navigate('overview');}
function exportReport(){
 const report={name:conversation.value.name,dateRange:dates.value,statistics:stats.value};
 if(anonymous.value){
  report.name='聊天记录';
  report.statistics={...stats.value,words:[],participants:stats.value.participants.map(([,n],i)=>['参与者 '+(i+1),n])};
 }
 download(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'拾语分析报告.json');
}
const copies=ref<string[]>([]);
function snapshot():Snapshot{
 const {name,messages}=conversation.value;
 const saved:Snapshot={name,messages,hidden:[...hidden.value],titles:[...titles.value],notes:[]};
 messages.forEach((m,i)=>{
  if(notes.value.has(m)) saved.notes.push([i,notes.value.get(m)!]);
 });
 return saved;
}
async function localAction(action:'list'|'save'|'load'|'clear'|'remove',key=''){
 if(busy.value)return;
 busy.value=true;
 try{
  if(action==='save'){
   const copy=snapshot();
   await archive(store=>store.add(copy,copy.name+' · '+new Date().toISOString()));
   toast('已保存本机快照，修改后请重新保存');
  }
  if(action==='load'){
   const copy:Snapshot=await archive(store=>store.get(key));
   if(!copy)throw Error('档案已移除');
   clearAssets();
   install(copy);
   navigate('overview');
  }
  if(action==='remove'&&confirm('删除本机快照「'+key+'」？')){
   await archive(store=>store.delete(key));
   toast('已移除这份本机快照');
  }
  if(action==='clear'&&confirm('删除此浏览器内所有拾语档案和收藏，清空当前记录？')){
   await archive(store=>store.clear());
   showDemo();
  }
  copies.value=(await archive(store=>store.getAllKeys())).map(String).reverse();
 }catch{toast('本机档案操作失败，请检查浏览器存储权限或可用空间');}
 finally{busy.value=false;}
}
watch(page,value=>{if(value==='settings')localAction('list');});
function install(copy:Snapshot){
 conversation.value={id:'local-'+Date.now(),name:copy.name,messages:copy.messages};
 notes.value=new Map(copy.notes.map(([index,note])=>[copy.messages[index],note]));
 hidden.value=copy.hidden;
 titles.value=new Map(copy.titles??[]);
 reset();
}
function backup(){
 const data=JSON.stringify({format:'shiyu-1',...snapshot()});
 download(new Blob([data],{type:'application/json'}),'拾语本机备份.shiyu.json');
}
async function importFile(){
 const source=file.value;
 if(!source){error.value='请先选择文件';return;}
 busy.value=true;
 try{
  if(!/\.(json|txt)$/i.test(source.name))throw Error('请选择 JSON 或 TXT 聊天记录');
  const large=source.size>5*1024*1024;
  if(large&&!source.name.endsWith('.shiyu.json'))throw Error('普通文件不能超过 5 MB');
  if(large&&!(await source.slice(0,100).text()).startsWith('{"format":"shiyu-1",'))throw Error('大文件仅支持拾语导出的备份');
  const text=await source.text();
  const rows=parseRecords(text,source.name);
  const data=/\.json$/i.test(source.name)&&text.trimStart().startsWith('{')?JSON.parse(text.trimStart()):null;
  const restoring=data?.format==='shiyu-1';
  if(large&&!restoring)throw Error('请选择有效的拾语备份');
  if(restoring&&append.value)throw Error('恢复备份请取消追加选项');
  const copy:Snapshot={messages:rows,notes:[],hidden:[],name:importName.value.trim().slice(0,100)||source.name.slice(0,100)};
  if(restoring){
   if(typeof data.name!=='string'||!Array.isArray(data.notes)||!Array.isArray(data.hidden)||
    !data.hidden.every((v:unknown)=>typeof v==='string')||
    !data.notes.every((pair:unknown)=>Array.isArray(pair)&&Number.isInteger(pair[0])&&rows[pair[0]]&&typeof pair[1]==='string'))throw Error('备份数据无效');
   if(data.titles!==undefined){
    if(!Array.isArray(data.titles)||!data.titles.every((pair:unknown)=>Array.isArray(pair)&&
      typeof pair[0]==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(pair[0])&&typeof pair[1]==='string'&&pair[1].length<=80))
     throw Error('回忆标题数据无效');
    copy.titles=data.titles;
   }
   copy.notes=data.notes;
   copy.hidden=data.hidden;
   copy.name=data.name;
  }
  const previous=conversation.value.messages;
  if(append.value){
   copy.messages=mergeRows(previous,rows);
   copy.name=conversation.value.name;
   copy.hidden=hidden.value;
   copy.titles=[...titles.value];
   copy.messages.forEach((row,i)=>{
    if(notes.value.has(row))copy.notes.push([i,notes.value.get(row)!]);
   });
  }
  const files=append.value?[...assets.value.values()].map(a=>a.file):[];
  const next=createLocalAssets(files.concat(pendingAttachments.value));
  clearAssets();
  assets.value=next;
  install(copy);
  pendingAttachments.value=[];
  modal.value='';
  file.value=null;
  navigate('overview');
  const added=copy.messages.length-previous.length;
  toast(append.value?'新增 '+added+' 条，跳过重复 '+(rows.length-added)+' 条':'成功导入 '+rows.length+' 条消息，仅在本次浏览器会话保存');
 }catch(e){error.value=(e as Error).message;}
 finally{busy.value=false;}
}
async function auth(){busy.value=true;error.value='';try{if(!supabase)throw Error('请先在 .env.local 配置 Supabase，参考 README');const result=signup.value?await supabase.auth.signUp({email:email.value,password:password.value,options:{emailRedirectTo:location.origin}}):await supabase.auth.signInWithPassword({email:email.value,password:password.value});if(result.error)throw result.error;if(result.data.session){userEmail.value=result.data.user?.email||'';modal.value='';toast('登录成功');}else toast('注册成功，请查看邮箱确认链接');}catch(e){error.value=(e as Error).message;}finally{busy.value=false;}}
async function logout(){const result=await supabase?.auth.signOut();if(result?.error){toast(result.error.message);return;}userEmail.value='';cloudRows.value=[];showDemo();toast('已退出并清除当前记录');}
async function navigate(id:string){if(id!==page.value)window.scrollTo(0,0);page.value=id;mobile.value=false;const path=id==='downloads'?'/download':'/';if(location.pathname!==path)history.pushState({page:id},'',path);if(id==='cloud'){error.value='';if(!userEmail.value)return;busy.value=true;try{cloudRows.value=await api('/conversations');}catch(e){error.value=(e as Error).message;}finally{busy.value=false;}}}
async function save(){if(!userEmail.value){open('auth');return;}busy.value=true;try{await api('/conversations',{method:'POST',body:JSON.stringify({name:conversation.value.name,messages:conversation.value.messages})});toast('已保存到你的云端空间');if(page.value==='cloud')await navigate('cloud');}catch(e){toast((e as Error).message);}finally{busy.value=false;}}
async function openCloud(id:string){busy.value=true;try{const record=await api('/conversations/'+id);record.messages=parseRecords(JSON.stringify(record.messages),'cloud.json');clearAssets();conversation.value=record;reset();page.value='overview';}catch(e){toast((e as Error).message);}finally{busy.value=false;}}
async function removeCloud(id:string){if(!confirm('确定永久删除这份云端记录？'))return;busy.value=true;try{await api('/conversations/'+id,{method:'DELETE'});cloudRows.value=cloudRows.value.filter(r=>r.id!==id);toast('已删除');}catch(e){toast((e as Error).message);}finally{busy.value=false;}}
function selectFile(event:Event){file.value=(event.target as HTMLInputElement).files?.[0]||null;}
let previouslyFocused: HTMLElement | null = null;
watch(modal,async(value)=>{if(!value){file.value=null;pendingAttachments.value=[];}if(value){previouslyFocused=document.activeElement as HTMLElement;await nextTick();document.querySelector<HTMLElement>('.modal input:not(.hidden), .modal button')?.focus();}else previouslyFocused?.focus();});
function keyboard(event:KeyboardEvent){
 if(!modal.value)return;
 if(event.key==='Escape'&&!busy.value){modal.value='';return;}
 if(event.key==='Tab'){const items=[...document.querySelectorAll<HTMLElement>('.modal button:not(:disabled), .modal input:not(.hidden), .modal summary')];const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
}
function popstate(){page.value=history.state?.page||(location.pathname==='/download'?'downloads':'overview');mobile.value=false;}
onMounted(()=>{document.addEventListener('keydown',keyboard);window.addEventListener('popstate',popstate);});
onUnmounted(()=>{document.removeEventListener('keydown',keyboard);window.removeEventListener('popstate',popstate);});
onUnmounted(clearAssets);
onMounted(async()=>{userEmail.value=(await supabase?.auth.getSession())?.data.session?.user.email||'';supabase?.auth.onAuthStateChange((_e,s)=>{userEmail.value=s?.user.email||'';});});
</script>
<template>
<div class="shell"><aside :class="['sidebar',{expanded:mobile}]"><a class="brand" href="#" @click.prevent="navigate('overview')"><span class="brand-icon"><MessagesSquare :size="24"/></span><span>拾语<small>CHAT INSIGHTS</small></span></a><div class="workspace"><span class="workspace-icon">拾</span><div><b>我的聊天空间</b><small>让每段对话都有迹可循</small></div><ChevronDown :size="14"/></div><span class="caption">工作空间</span><nav><button :class="{active:page==='memories'}" @click="navigate('memories')"><CalendarDays :size="18"/>回忆手记</button><button :class="{active:page==='overview'}" @click="navigate('overview')"><LayoutDashboard :size="18"/>数据概览<span class="nav-dot" v-if="page==='overview'"></span></button><button :class="{active:page==='messages'}" @click="navigate('messages')"><MessageCircle :size="18"/>聊天记录<small>{{stats.total.toLocaleString()}}</small></button><button :class="{active:page==='calls'}" @click="navigate('calls')"><Phone :size="18"/>通话<small>{{callReport.total.toLocaleString()}}</small></button><button :class="{active:page==='cloud'}" @click="navigate('cloud')"><Cloud :size="18"/>云端空间</button></nav><span class="caption second">工具与设置</span><nav><button :class="{active:page==='downloads'}" @click="navigate('downloads')"><Download :size="18"/>下载导出助手</button><button :class="{active:page==='settings'}" @click="navigate('settings')"><Settings2 :size="18"/>设置与帮助</button></nav><div class="sidebar-bottom"><div class="memory"><span>✦</span><b>每一句，都值得被记住</b><p>从日常对话中，发现那些<br>不曾留意的小美好。</p><button @click="open('import')">导入我的聊天 <Upload :size="13"/></button></div><button class="profile" @click="userEmail?logout():open('auth')"><span class="avatar">{{userEmail?userEmail[0]?.toUpperCase():'访'}}</span><span><b>{{userEmail||'访客模式'}}</b><small>{{userEmail?'点击退出登录':'登录以同步你的聊天记录'}}</small></span><ChevronDown :size="15"/></button></div></aside>
<div class="main-shell"><header><div class="breadcrumbs"><button class="icon-button mobile-menu" @click="mobile=!mobile" aria-label="打开导航"><Menu :size="20"/></button><span>工作空间</span><span>/</span><b>{{{memories:'回忆手记',overview:'数据概览',messages:'聊天记录',calls:'通话',cloud:'云端空间',settings:'设置与帮助',downloads:'下载导出助手'}[page]}}</b></div><div class="top-actions"><span class="privacy"><ShieldCheck :size="14"/>你的回忆，由你掌握</span><button class="icon-button" @click="navigate('settings')" aria-label="设置"><Settings2 :size="18"/></button><span class="mini-avatar">{{userEmail?userEmail[0]?.toUpperCase():'访'}}</span></div></header><main><div class="page-title"><div><div class="eyebrow">A LITTLE CLOSER, EVERY DAY</div><h1 tabindex="-1">{{page==='memories'?'回忆手记':page==='overview'?'在对话里，发现我们的故事':page==='messages'?'那些说过的话，都在这里':page==='calls'?'我们打过的电话':page==='cloud'?'让回忆，有一个安心的家':page==='downloads'?'带上我们的故事，从这里出发':'按你的方式，整理回忆'}} <span>✳</span></h1><p>{{page==='memories'?conversation.name+' · 全部时间':page==='overview'?'导入微信聊天记录，在浏览器里搜索消息、查看趋势和常聊的词。':page==='messages'?'搜索一句话，重温一个平凡却珍贵的瞬间。':page==='calls'?'同一次通话只算一次，最长的那通也记在这里。':page==='cloud'?'保存和管理你的专属聊天记录。':page==='downloads'?'下载本地导出助手，连接微信记录与拾语。':'了解数据来源、分析方式与云端连接。'}}</p></div><div class="page-title-actions">
  <button class="button primary" @click="open('import')"><Upload :size="16"/>导入我的聊天</button>
  <button v-if="page==='overview'&&!isDemo" class="button subtle" @click="navigate('memories')"><CalendarDays :size="16"/>回忆手记</button>
  <a v-if="demoOverview" class="onboarding-link" href="/download" @click.prevent="navigate('downloads')">还没导出？查看 Windows 指南</a>
</div></div>
<aside v-if="demoOverview" class="demo-notice" aria-label="示例说明">
  <Sparkles :size="18" aria-hidden="true"/>
  <div><strong>你正在查看示例</strong><p>下方数字和聊天内容均为虚构。导入后，这里会显示你自己的分析结果。</p></div>
</aside>
<section v-if="page==='overview'||page==='messages'||page==='calls'" class="conversation-bar"><div class="conversation-info"><div class="double-avatar"><span>我</span><span>{{stats.participants.find(p=>p[0]!=='我')?.[0]?.slice(0,1)||'聊'}}</span></div><div><b>{{conversation.name}}</b><span class="tag">{{isDemo?'演示数据':'当前记录'}}</span><small>{{dates}} <i>·</i> {{stats.participants.length}} 位参与者</small></div></div><div class="filter-actions"><label class="select-wrap"><CalendarDays :size="14"/><select v-model="range" aria-label="日期范围"><option value="all">全部时间</option><option value="30">最近 30 天</option><option value="7">最近 7 天</option><option value="custom">自定义</option></select></label>
<template v-if="range==='custom'">
 <input class="plain-select" type="date" aria-label="开始日期" :max="endDate" v-model="startDate"/>
 <input class="plain-select" type="date" aria-label="结束日期" :min="startDate" v-model="endDate"/>
 <small v-if="startDate&&endDate&&endDate<startDate">结束日期需晚于或等于开始日期</small>
</template>
<label><input type="checkbox" v-model="anonymous"/>匿名报告</label>
<button :disabled="processing" class="button subtle" @click="exportReport"><Download :size="14"/>导出报告</button></div></section>
<p v-if="hiddenRecalls&&(page==='overview'||page==='messages'||page==='calls')" class="recall-note">整份记录已隐藏 {{hiddenRecalls.toLocaleString()}} 条撤回通知。它们不出现在消息数、参与者占比和聊天记录里。</p>
<div v-if="page==='messages'||(page==='memories'&&memoryTab==='回忆相册')" class="memory-actions">
 <span>已关联 {{matchedCount}} / {{mediaCount}} 条多媒体消息 · 附件仅在本机使用</span>
 <template v-if="!isDemo"><input ref="attachmentInput" class="hidden" type="file" multiple @change="selectAttachments"/><input ref="folderInput" class="hidden" type="file" webkitdirectory multiple @change="selectAttachments"/><button class="button subtle" @click="attachmentInput?.click()">关联附件</button><button class="button subtle" @click="folderInput?.click()">关联附件文件夹</button></template>
</div>
<Memories v-model:limit="memoryLimit" v-model:tab="memoryTab" v-model:month="memoryMonth" v-if="page==='memories'" :rows="visible" :notes="notes" :assets="assets" @day="openDates" @context="openContext"/>
<CallStats v-if="page==='calls'" :report="callReport"/>
<AppDownloads v-if="page==='downloads'" @import="open('import')"/><template v-if="page==='overview'"><p v-if="processing" role="status">正在本机分析…</p><div class="stats-grid"><article class="stat"><div class="stat-top">消息总数<span class="stat-icon purple"><MessageCircle :size="18"/></span></div><strong>{{stats.total.toLocaleString()}}<small>条</small></strong><p><i class="purple-bg"></i>每一次分享，都是靠近</p></article><article class="stat"><div class="stat-top">活跃天数<span class="stat-icon green"><CalendarDays :size="18"/></span></div><strong>{{stats.days}}<small>天</small></strong><p><i class="green-bg"></i>在平凡日子里保持联系</p></article><article class="stat"><div class="stat-top">文字里的陪伴<span class="stat-icon orange"><AlignLeft :size="18"/></span></div><strong>{{stats.characters.toLocaleString()}}<small>字符</small></strong><p><i class="orange-bg"></i>藏着认真表达的心意</p></article><article class="stat"><div class="stat-top">最常聊天的时刻<span class="stat-icon pink"><Clock3 :size="18"/></span></div><strong>{{String(stats.peak).padStart(2,'0')}}:00<small>时段</small></strong><p><i class="pink-bg"></i>一天里，我们最有话聊</p></article></div>
<StoryTimeline :rows="filtered" :notes="notes" :titles="titles" @day="openDates" @rename="renameStory"/>
<section class="panel media-summary"><div class="panel-heading"><div><h2>每一种分享，都有记录</h2><p>图片、语音和文件均计入消息总数；识别正文单独统计。</p></div></div><div class="media-type-grid"><button v-for="kind in mediaTypes" :key="kind" @click="navigate('messages');mediaType=kind"><span>{{typeLabels[kind]}}</span><strong>{{stats.types[kind].toLocaleString()}}<small> 条</small></strong></button></div><p class="media-summary-note">已知语音时长 {{Math.round(stats.audioSeconds)}} 秒 · 转写 / 提取正文 {{stats.derivedCharacters.toLocaleString()}} 字符 · 仅统计导出记录提供的信息</p></section><div class="chart-grid"><section class="panel trend"><div class="panel-heading"><div><h2>对话的温度 <span>按{{buckets[0]?.unit||'日'}}统计</span></h2><p>点击柱形回看这段时间的消息。</p></div><small>最高 {{maxDaily}} 条</small></div>
<div class="bars">
 <button v-for="b in buckets" :title="b.start+' 至 '+b.end+' · '+b.total+' 条'" :disabled="!b.total" @click="openDates(b.start,b.end)">
  <i :style="{height:b.total/maxDaily*100+'%'}"></i>
 </button>
</div>
<div class="dates-row"><span>{{buckets[0]?.start}}</span><span>{{buckets.at(-1)?.end}}</span></div>
<div class="chart-note"><Sparkles :size="14"/>平均每个活跃日 {{Math.round(stats.total/Math.max(1,stats.days))}} 条消息，点滴日常也有自己的节奏。</div></section><section class="panel participants"><div class="panel-heading"><div><h2>谁更爱分享</h2><p>每一次回应，都让对话更完整。</p></div><Users :size="18" class="muted"/></div><div class="donut" :style="{background:donut}"><div><Heart :size="21"/><b>{{stats.participants.length}}</b><small>位对话参与者</small></div></div><div class="people-list"><div v-for="(p,i) in stats.participants.slice(0,4)" :key="p[0]"><span><i :style="{background:colors[i%4]}"></i>{{p[0]}}</span><b>{{p[1].toLocaleString()}}<small>{{(p[1]/stats.total*100).toFixed(1)}}%</small></b></div>
<div v-if="stats.participants.length>4"><span><i style="background:#dedde8"></i>其他 {{stats.participants.length-4}} 人</span><b>{{stats.participants.slice(4).reduce((sum,p)=>sum+p[1],0).toLocaleString()}}</b></div>
</div></section></div>
<div class="bottom-grid"><section class="panel"><div class="panel-heading"><div><h2>我们的聊天时钟 <span>活跃热力图</span></h2><p>看看哪一刻，总有说不完的话。</p></div><Clock3 :size="18" class="muted"/></div><div class="heat"><div class="heat-hours"><span></span><span v-for="h in [0,4,8,12,16,20]" :key="h">{{String(h).padStart(2,'0')}}:00</span></div><div class="heat-row" v-for="(row,d) in stats.heat" :key="d"><span>{{['周一','周二','周三','周四','周五','周六','周日'][d]}}</span><div v-for="(n,h) in row" :key="h" :title="['周一','周二','周三','周四','周五','周六','周日'][d]+' '+h+':00 · '+n+' 条消息'" :style="{background:n?'rgba(120,105,217,'+(.16+.84*n/maxHeat)+')':'#f0edf8'}"></div></div></div><div class="heat-legend">安静<i v-for="n in 5" :key="n" :style="{background:'rgba(120,105,217,'+n*.2+')'}"></i>热闹</div></section><section class="panel"><div class="panel-heading"><div><h2>常挂在嘴边的话</h2><p>看看聊天里常说的短句和常用的词。</p></div><Sparkles :size="18" class="muted"/></div><div class="memory-actions">
 <select class="plain-select" v-model="voice" aria-label="词云发送人"><option value="">所有人</option><option v-for="[name] in stats.participants">{{name}}</option></select>
 <button v-if="hidden.length" @click="hidden=[]">恢复隐藏词</button>
</div>
<p v-if="personalPending||processing" class="word-empty" role="status">正在整理常用词…</p>
<div v-else-if="cloud.length" class="word-cloud">
 <span v-for="([word,count],i) in cloud" :key="word" :title="count+' 次'">
  <button :style="{fontSize:(i<3?24:i<8?19:15)+'px',color:['#7156b6','#397865','#976c32','#686283'][i%4]}" @click="findWord(word)">{{word}}</button>
  <button :aria-label="'隐藏'+word" @click="hidden=[...hidden,word]">×</button>
 </span>
</div>
<p v-else class="word-empty">这段时间暂无可显示的词。</p>
<div class="word-note">点击词语搜索原文 · × 隐藏词语</div></section></div><section class="closing"><Heart :size="18"/><p>数据记录频率，而陪伴的意义，只有你们知道。</p><button @click="navigate('messages')">重温聊天记录</button></section></template>
<section v-if="page==='messages'" class="panel messages-panel"><div v-if="focus" class="memory-actions"><button class="button subtle" @click="closeContext">{{fromMemories?'返回手记':'返回筛选结果'}}</button>前后各 4 条 · 跨日期显示</div>
<div v-else class="message-toolbar"><label><input type="checkbox" v-model="onlyStars"/>只看收藏</label>
<button v-if="pageCount>1" class="button subtle" @click="goToResultPage(resultPage===pageCount?1:pageCount)">{{resultPage===pageCount?'回到首页':'跳到最新'}}</button><h2>聊天记录 <span>{{matches.length}} 条结果</span></h2><div class="filter-actions"><label class="search-box"><Search :size="16"/><input v-model="search" placeholder="搜索消息、备注、文件或转写" aria-label="搜索聊天记录"/></label><select v-model="mediaType" class="plain-select" aria-label="筛选消息类型"><option value="all">全部类型</option><option v-for="kind in mediaTypes" :key="kind" :value="kind">{{typeLabels[kind]}}</option></select><select v-model="sender" class="plain-select" aria-label="筛选参与者"><option value="all">全部参与者</option><option v-for="p in stats.participants" :key="p[0]">{{p[0]}}</option></select></div></div><div class="message-row" :class="{highlight:m===focus}" v-for="(m,i) in messages" :key="i"><span :class="['avatar',{other:m.sender!=='我'}]">{{m.sender.slice(0,1)}}</span><div><div class="message-meta"><b>{{m.sender}}</b><time>{{new Date(m.timestamp).toLocaleString('zh-CN',{hour12:false})}}</time>
<button :aria-pressed="notes.has(m)" @click="star(m)">{{notes.has(m)?'★ 已收藏':'☆ 收藏'}}</button>
<button v-if="!focus" @click="openContext(m)">上下文</button></div>
<input v-if="notes.has(m)" class="plain-select note-input" placeholder="给这个瞬间写一句备注" maxlength="200" :value="notes.get(m)" @change="notes.set(m,($event.target as HTMLInputElement).value)"/>
<MediaMessage :message="m" :assets="assets"/></div></div><div class="empty" v-if="!messages.length">没有符合条件的消息</div><p v-if="!focus&&pageCount>1" class="memory-actions pager">
 <button :disabled="resultPage===1" @click="goToResultPage(1)">首页</button>
 <button :disabled="resultPage===1" @click="goToResultPage(resultPage-1)">上一页</button>
 <span>{{resultPage}} / {{pageCount}}</span>
 <button :disabled="resultPage===pageCount" @click="goToResultPage(resultPage+1)">下一页</button>
 <button :disabled="resultPage===pageCount" @click="goToResultPage(pageCount)">末页</button>
</p></section>
<section v-if="page==='cloud'" class="panel cloud-panel"><div class="panel-heading"><div><h2>我的云端记录</h2><p>保存消息及附件信息，原文件保留在本机；重新打开后可关联附件。只有本人可以读取和删除。</p></div><button class="button primary" :disabled="busy" @click="save"><Cloud :size="16"/>保存当前记录</button></div><div v-if="!userEmail" class="empty"><Cloud :size="40"/><h3>让回忆随时可见</h3><p>登录后，将聊天保存到你的私人空间。</p><button class="button primary" @click="open('auth')">登录 / 注册</button></div><p v-if="error" class="error">{{error}}</p><div v-if="busy" class="empty">正在连接云端…</div><div v-else-if="userEmail&&!cloudRows.length&&!error" class="empty">还没有云端记录，保存当前记录开始吧。</div><div v-for="row in cloudRows" :key="row.id" class="cloud-row"><span class="stat-icon purple"><MessagesSquare :size="20"/></span><div><b>{{row.name}}</b><small>{{row.message_count.toLocaleString()}} 条 · {{new Date(row.created_at).toLocaleDateString()}}</small></div><button class="button subtle" :disabled="busy" @click="openCloud(row.id)">打开</button><button class="icon-button" :disabled="busy" aria-label="删除云端记录" @click="removeCloud(row.id)"><Trash2 :size="18"/></button></div></section>
<section v-if="page==='settings'" class="settings-grid"><article class="panel"><h2>本机档案</h2>
<p>快照含聊天、回忆标题、收藏备注和隐藏词，保存在当前浏览器，退出账号后仍可打开。修改后需再保存。备份为明文 JSON，可从导入窗口恢复，附件需重新关联。</p>
<div class="memory-actions">
 <button class="button primary" :disabled="busy" @click="localAction('save')">保存本机快照</button>
 <button class="button subtle" @click="backup">下载备份</button>
 <button class="button subtle" :disabled="busy" @click="localAction('clear')">清空本机档案</button>
</div>
<div v-for="key in copies" :key="key" class="snapshot-row">
<button class="copy" :disabled="busy" @click="localAction('load',key)">打开 {{key}}</button>
<button class="icon-button" :aria-label="'删除快照 '+key" :disabled="busy" @click="localAction('remove',key)"><Trash2 :size="16"/></button>
</div>
</article><article class="panel"><ShieldCheck :size="26"/><h2>数据与你</h2><p>导入文件先在浏览器内存中解析。点击保存到云端后，消息文字、转写、正文及附件信息才会上传到 Supabase；附件原文件仅在本机使用。刷新后需重新关联附件。匿名报告省略聊天名和词云，用编号代替参与者姓名。</p><p>云端使用 Supabase 登录和行级访问策略，隔离不同账号的数据。演示记录均为虚构数据。</p><button class="button subtle" :disabled="busy" @click="save">保存当前记录到云端</button></article><article class="panel"><Upload :size="26"/><h2>支持哪些格式？</h2><p>支持 UTF-8 编码的 JSON 和 TXT，单文件不超过 5 MB、50,000 条消息。使用你已有的工具导出后，再导入本站。</p><p>支持文字、图片、语音和文件消息，可关联本地附件预览或下载。不直接读取微信加密数据库或备份，不自动识字或转写语音。</p><button class="button subtle" @click="open('import')">查看格式示例</button></article><article class="panel"><Settings2 :size="26"/><h2>连接状态</h2><p>Supabase：{{supabase?'已配置':'未配置'}}<br>账号：{{userEmail||'未登录'}}</p><p>前端部署 Vercel，/api 代理至 Render。详细步骤见项目 README。</p><button class="button subtle" @click="userEmail?logout():open('auth')">{{userEmail?'退出登录':'登录账号'}}</button></article><article class="panel"><Sparkles :size="26"/><h2>关于分析</h2><p>统计基于所选时间段，不调用外部 AI 服务。图表使用浏览器所在时区；最近 7 / 30 天含最后一条可见消息所在的自然日。</p><p>关键词包含消息文字和已有转写 / 提取正文，不计附件文件名或占位符。文字字符数仅统计文字消息；关键词在本机分词，保留重复出现的中文短句，过滤常见独立应答、链接、通话状态和表情名。撤回通知不进入这些统计和聊天记录。通话页按一次通话合并同一个 roomid，最长时长取该次记录上的时间。</p><button class="button subtle" @click="showDemo()">重新体验演示数据</button></article></section>
<footer><span>拾语 · 让对话，留下回响</span><span>{{isDemo?'当前为虚构演示数据':'当前记录在本次会话中打开'}} · 用心记录每一次连接</span></footer></main></div>
<div class="toast" v-if="notice" role="status"><Check :size="17"/>{{notice}}</div>
<div class="modal-backdrop" v-if="modal" @click.self="!busy&&(modal='')"><section class="modal" role="dialog" aria-modal="true" :aria-label="modal==='import'?'导入聊天记录':'登录账号'"><button class="modal-close icon-button" :disabled="busy" @click="modal=''" aria-label="关闭"><X :size="21"/></button><span class="modal-icon"><Upload v-if="modal==='import'" :size="26"/><ShieldCheck v-else :size="26"/></span><h2>{{modal==='import'?'导入我的聊天':signup?'创建你的聊天空间':'欢迎回到拾语'}}</h2><p class="modal-subtitle">{{modal==='import'?'先选导出的聊天文件，有媒体需要预览时再选附件。':'用邮箱登录，让回忆在云端相聚。'}}</p><form v-if="modal==='import'" @submit.prevent="importFile"><p class="import-download-tip">还没导出？<button type="button" @click="openExportGuide">查看 Windows 导出指南 <Download :size="13"/></button></p><input ref="input" class="hidden" type="file" accept=".json,.txt" @change="selectFile"/><button type="button" class="upload-area" @click="input?.click()"><Upload :size="27"/><b>{{file?.name||'选择已导出的聊天文件'}}</b><span>JSON / TXT · 普通文件最大 5 MB · 最多 50,000 条</span></button>
<label v-if="!isDemo" class="memory-actions"><input type="checkbox" v-model="append"/>追加到「{{conversation.name}}」并去重（仅限同一对话，仅选新增附件）</label>
<label v-if="!append" class="field attachment-picker">聊天名称（可选）<input v-model="importName" maxlength="100" placeholder="默认使用文件名"/></label>
<label class="field attachment-picker">选择附件文件（可选）<input type="file" multiple @change="selectPendingAttachments"/></label><label class="field attachment-picker">或选择导出的附件文件夹<input type="file" webkitdirectory multiple @change="selectPendingAttachments"/></label><p class="import-note">已选择 {{pendingAttachments.length}} 个附件。建议选择助手生成的完整导出文件夹，并保留里面的 media 子目录。</p><details class="format-help"><summary>查看文件格式和附件限制</summary><p>附件按相对路径或唯一文件名匹配。单个最大 50 MB，总计 200 MB，最多 1,000 个；不自动识字或转写。</p><p>JSON 数组或包含 messages 数组的对象：</p><pre>[{ "sender": "我",
  "timestamp": "2026-11-01T10:30:00+08:00",
  "content": "周末一起去看展吧" }]</pre><p>多媒体 JSON（type：image / audio / file；voice 也可）：</p><pre>{ "sender": "我",
  "timestamp": "2026-11-01T10:31:00+08:00",
  "type": "audio",
  "attachment": { "name": "招呼.mp3",
    "path": "media/招呼.mp3", "duration": 12 },
  "transcript": "这是导出时已有的转写" }</pre><p>图片识字 / 文件正文可放在 extractedText。附件路径为相对路径，不支持网址。TXT 的 [图片]、[语音]、[文件] 占位符也会分类。</p><p>TXT（日期、发送人和冒号）：</p><pre>2026-11-01 10:30:00 我: 周末一起去看展吧
2026-11-01 10:31:00 小满: 好呀！</pre></details><p v-if="error" class="error" role="alert">{{error}}</p>
<div id="import-privacy" class="import-privacy">
  <ShieldCheck :size="18" aria-hidden="true"/>
  <p><strong>在浏览器内分析，不会自动上传。</strong> 刷新或切换记录会清除未保存的内容和收藏。可在设置中保存本机档案。只有登录后主动保存到云端，才会上传聊天内容和附件信息；附件原文件不上传。</p>
</div>
<button class="button primary full" aria-describedby="import-privacy" :disabled="busy">{{busy?'正在解析…':'开始分析'}}</button></form><form v-else @submit.prevent="auth"><label class="field">邮箱<input v-model="email" type="email" autocomplete="email" placeholder="you@example.com" required/></label><label class="field">密码<input v-model="password" type="password" :autocomplete="signup?'new-password':'current-password'" minlength="8" placeholder="至少 8 位密码" required/></label><p v-if="error" class="error" role="alert">{{error}}</p><button class="button primary full" :disabled="busy">{{busy?'正在连接…':signup?'注册账号':'登录'}}</button><button class="auth-switch" type="button" @click="signup=!signup;error=''">{{signup?'已有账号？登录':'还没有账号？注册'}}</button></form></section></div>
</div></template>
