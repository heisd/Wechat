<script setup lang="ts">
import {computed,onUnmounted,ref,watch} from 'vue';
import {Sparkles,ChevronDown} from 'lucide-vue-next';
import AssistantHistory from './AssistantHistory.vue';
import {api} from '../lib/cloud';
import {storyText,type Message,type analyze} from '../lib/data';
import {dayOf} from '../lib/memories';

const props=defineProps<{
 rows:Message[];
 stats:ReturnType<typeof analyze>;
 pending:boolean;
 account:string;
}>();
const emit=defineEmits<{login:[];day:[date:string]}>();
const expanded=ref(false);
const historyOpen=ref(false);
const prompts=['这段时间我们聊天有什么规律？','哪些日子值得回看？为什么？','根据勾选的原话，写一段日常回忆。'];
const question=ref(prompts[0]);
const query=ref('');
const selected=ref<string[]>([]);
const loading=ref(false);
const error=ref('');
const result=ref<{question:string;answer:string;historyId?:string}>();
let controller:AbortController|undefined;

const summary=computed(()=>{
 const {daily,total,days,participants,types,peak}=props.stats;
 if(!total)return;
 return {
  start:daily[0][0],end:daily.at(-1)![0],messages:total,active_days:days,
  participants:participants.length,photos:types.image,audio:types.audio,files:types.file,
  peak_hour:peak,
  busiest:[...daily].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([date,messages])=>({date,messages}))
 };
});
const candidates=computed(()=>{
 const lines=new Set<string>();
 const term=query.value.trim().toLowerCase();
 for(let i=props.rows.length-1;i>=0&&lines.size<12;i--){
  const row=props.rows[i];
  const text=storyText(row);
  if(text&&text.toLowerCase().includes(term))lines.add(dayOf(row)+' · '+text);
 }
 return [...lines];
});
function cancel(){
 controller?.abort();
 controller=undefined;
 loading.value=false;
}
function clear(){
 cancel();
 selected.value=[];
 query.value='';
 question.value=prompts[0];
 result.value=undefined;
 error.value='';
}
watch(()=>props.rows,clear,{flush:'sync'});
watch(()=>props.account,()=>{
 clear();
 historyOpen.value=false;
},{flush:'sync'});
onUnmounted(cancel);

async function ask(){
 const prompt=question.value.trim();
 if(!prompt||!summary.value||loading.value||props.pending||!props.account)return;
 const request=new AbortController();
 controller=request;
 loading.value=true;
 error.value='';
 result.value=undefined;
 try{
  const data=await api('/assistant',{
   method:'POST',signal:request.signal,
   body:JSON.stringify({question:prompt,summary:summary.value,excerpts:selected.value})
  });
  if(request.signal.aborted)return;
  if(!data?.answer)throw Error('没有收到回答，请重试');
  result.value={question:prompt,answer:data.answer,historyId:data.history_id};
 }catch(reason){
  if(!request.signal.aborted)error.value=reason instanceof Error?reason.message:'分析失败，请重试';
 }finally{
  if(controller===request){controller=undefined;loading.value=false;}
 }
}
</script>
<template>
<section class="panel assistant">
 <button class="heading" :aria-expanded="expanded" @click="expanded=!expanded">
  <Sparkles :size="20"/><strong>AI 分析助手</strong><span>DeepSeek</span>
  <ChevronDown :class="{up:expanded}" :size="18"/>
 </button>
 <template v-if="expanded">
  <div v-if="!account" class="memory-actions">
   <p>登录后可使用 AI 分析助手，回看自己的分析记录。</p>
   <button type="button" class="button primary" @click="emit('login')">登录后使用</button>
  </div>
  <template v-else>
   <div class="memory-actions">
    <button type="button" class="button" :class="historyOpen?'subtle':'primary'" :aria-pressed="!historyOpen" @click="historyOpen=false">新分析</button>
    <button type="button" class="button" :class="historyOpen?'primary':'subtle'" :aria-pressed="historyOpen" :disabled="loading" @click="historyOpen=true">历史记录</button>
   </div>
   <AssistantHistory v-if="historyOpen" :key="account" @removed="id=>{if(result?.historyId===id)result=undefined}"/>
  <p v-else-if="pending" role="status">正在整理本机统计…</p>
  <p v-else-if="!summary">当前日期范围没有可分析的消息。</p>
  <form v-else @submit.prevent>
   <fieldset :disabled="loading">
    <div class="memory-actions">
     <button v-for="prompt in prompts" type="button" class="button subtle" @click="question=prompt">{{prompt}}</button>
    </div>
    <textarea v-model="question" rows="2" maxlength="400" aria-label="想问的问题" placeholder="写下你想了解的日常细节"></textarea>
    <h3>发送预览</h3>
    <p>{{summary.start}} 至 {{summary.end}} · {{summary.messages}} 条消息 · {{summary.active_days}} 个活跃日 · {{summary.participants}} 人</p>
    <p>图片 {{summary.photos}} 张 · 语音 {{summary.audio}} 条 · 文件 {{summary.files}} 个 · 最常聊天时段 {{summary.peak_hour}} 点</p>
    <div class="days">消息最多的日子
     <button v-for="day in summary.busiest" type="button" @click="emit('day',day.date)">{{day.date}}（{{day.messages}} 条）</button>
    </div>
    <details>
     <summary>可选原话 · 已选 {{selected.length}} / 8 条</summary>
     <input class="plain-select" v-model="query" aria-label="本机搜索原话" placeholder="按关键词找原话，显示最近 12 条匹配短句"/>
     <label v-for="line in candidates" :key="line">
      <input type="checkbox" v-model="selected" :value="line" :disabled="selected.length>=8&&!selected.includes(line)"/> {{line}}
     </label>
     <p v-if="!candidates.length">未找到可选短句。</p>
    </details>
    <button v-for="line in selected" class="excerpt" type="button" @click="selected=selected.filter(value=>value!==line)">移除 ×　{{line}}</button>
   </fieldset>
   <p>每次仅将上方问题、统计摘要和勾选的原话经拾语后端发送给 DeepSeek。原话可能含姓名等隐私信息。问题、回答和分析日期会保存到当前账号的历史记录。回答可能引用原话。</p>
   <div class="memory-actions">
    <button v-if="!loading" type="button" class="button primary" @click="ask" :disabled="!question.trim()">发送给 DeepSeek</button>
    <button v-else type="button" class="button subtle" @click="cancel">停止等待</button>
    <button type="button" class="button subtle" @click="clear">清空当前问答</button>
   </div>
   <p role="status" v-if="loading">DeepSeek 正在分析…</p>
   <p role="alert" v-if="error" class="error">{{error}}</p>
   <article v-if="result" aria-live="polite"><b>{{result.question}}</b><p>{{result.answer}}</p><p v-if="!result.historyId" role="alert">未能确认历史记录已保存，请先保留本次回答。</p><small>AI 生成，重要细节请对照聊天原文。</small></article>
  </form>
  </template>
 </template>
</section>
</template>
<style scoped>
.assistant{margin:18px 0;overflow-wrap:anywhere}
.heading,.days{display:flex;align-items:center;gap:10px;color:#6853ae;flex-wrap:wrap}
.heading{width:100%;text-align:left;padding:6px 0}
.heading strong{font-size:17px;color:#35304e}
.heading span{font-size:12px;margin-right:auto}
.up{transform:rotate(180deg)}
fieldset{border:none;margin:0;padding:0;min-width:0}
textarea,.plain-select{width:100%;font:inherit;resize:vertical;border:1px solid #d9d3ed;border-radius:12px;padding:12px;color:inherit}
h3,summary{font-size:14px;margin:16px 0 8px}
summary,.days button,label{cursor:pointer}
.days button{text-decoration:underline;color:inherit}
p,label,.days,.excerpt{display:block;font-size:14px;line-height:1.7;margin:8px 0}
.excerpt,article{background:#f5f2fc;text-align:left;padding:12px;border-radius:10px;max-width:100%}
article p{white-space:pre-wrap}
.memory-actions button{white-space:normal;height:auto;min-height:44px}
@media(max-width:600px){textarea,.plain-select{font-size:16px}}
</style>
