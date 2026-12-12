<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue';
import {api} from '../lib/cloud';

interface HistoryEntry {
 id:string;
 created_at:string;
 start_date:string;
 end_date:string;
 question:string;
 answer:string;
}

const emit=defineEmits<{removed:[id:string]}>();
const rows=ref<HistoryEntry[]>([]);
const hasMore=ref(false);
const busy=ref(false);
const error=ref('');
const lifetime=new AbortController();
onBeforeUnmount(()=>lifetime.abort());

async function load(){
 if(busy.value)return;
 busy.value=true;
 error.value='';
 try{
  const page=await api('/assistant/history?offset='+rows.value.length,{signal:lifetime.signal});
  const existing=new Set(rows.value.map(row=>row.id));
  rows.value.push(...page.items.filter((row:HistoryEntry)=>!existing.has(row.id)));
  hasMore.value=page.has_more;
 }catch(reason){
  error.value=reason instanceof Error?reason.message:'加载失败，请重试';
 }finally{
  busy.value=false;
 }
}

async function remove(id:string){
 if(busy.value||!confirm('从当前账号永久删除这条分析记录？'))return;
 busy.value=true;
 error.value='';
 try{
  await api('/assistant/history/'+encodeURIComponent(id),{method:'DELETE',signal:lifetime.signal});
  rows.value=rows.value.filter(row=>row.id!==id);
  emit('removed',id);
 }catch(reason){
  error.value=reason instanceof Error?reason.message:'删除失败，请重试';
 }finally{
  busy.value=false;
 }
 if(!error.value&&!rows.value.length&&hasMore.value)await load();
}

onMounted(load);
</script>
<template>
 <section aria-label="分析历史">
  <p>当前账号的全部分析，按提问时间从新到旧排列。</p>
  <details v-for="row in rows" :key="row.id">
   <summary>
    <strong>{{row.question}}</strong>
    <small>提问于 {{new Date(row.created_at).toLocaleString('zh-CN')}} · 分析范围 {{row.start_date}} 至 {{row.end_date}}</small>
   </summary>
   <p class="answer">{{row.answer}}</p>
   <button type="button" class="button subtle" :disabled="busy" @click="remove(row.id)">删除这条记录</button>
  </details>
  <p v-if="busy" role="status">正在处理…</p>
  <p v-else-if="error" role="alert">{{error}}</p>
  <p v-else-if="!rows.length">还没有分析记录。发送问题后，回答会保存在这里。</p>
  <button v-if="hasMore||(!rows.length&&error)" type="button" class="button subtle" :disabled="busy" @click="load">加载更多记录</button>
 </section>
</template>
<style scoped>
details{border-top:1px solid #ebe6f6;padding:12px 0}
summary{cursor:pointer;line-height:1.7}
small,p{display:block;color:#69627d;margin:8px 0;line-height:1.7}
.answer{white-space:pre-wrap;color:#373045;background:#f7f5fd;padding:14px;border-radius:10px}
</style>
