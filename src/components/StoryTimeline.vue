<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {PencilLine,ChevronRight} from 'lucide-vue-next';
import type {Message} from '../lib/data';
import {stories} from '../lib/stories';

const props=defineProps<{rows:Message[];notes:Map<Message,string>;titles:Map<string,string>}>();
const emit=defineEmits<{day:[date:string];rename:[date:string,title:string]}>();
const limit=ref(4);
const editing=ref('');
const draft=ref('');
const ranked=computed(()=>stories(props.rows,props.notes,props.titles));
const timeline=computed(()=>ranked.value.slice(0,limit.value).sort((a,b)=>b.date.localeCompare(a.date)));
watch(()=>props.rows,()=>{limit.value=4;editing.value='';});
function save(date:string){
 emit('rename',date,draft.value.trim());
 editing.value='';
}
</script>
<template>
 <section v-if="timeline.length" class="panel stories">
  <h2>那些值得记住的日子</h2>
  <p>从收藏、照片和聊天原文中挑选。点击回看当天的对话。</p>
  <article v-for="item in timeline" :key="item.date">
   <time :datetime="item.date">{{item.date}}</time>
   <form v-if="editing===item.date" @submit.prevent="save(item.date)" @keydown.esc="editing=''">
    <input v-model="draft" aria-label="回忆标题" maxlength="80" placeholder="留空恢复自动标题" class="plain-select"/>
    <button class="button primary">保存标题</button>
    <button type="button" class="button subtle" @click="editing=''">取消</button>
   </form>
   <template v-else>
    <button class="story" @click="emit('day',item.date)">
     <b>{{item.title}}</b><small>{{item.reason}}</small>
    </button>
    <button class="icon-button" :aria-label="'编辑标题 '+item.date" @click="editing=item.date;draft=item.title"><PencilLine :size="16"/></button>
    <button class="icon-button" :aria-label="'回看 '+item.date" @click="emit('day',item.date)"><ChevronRight :size="18"/></button>
   </template>
  </article>
  <button v-if="limit<ranked.length" class="button subtle" @click="limit+=12">更多日子</button>
 </section>
</template>
<style scoped>
.stories{margin:0 0 var(--space-6)}
.stories p,.story small,time{font-size:13px;color:var(--secondary)}
.stories p{margin:4px 0 var(--space-4)}
article,form{display:flex;align-items:center;gap:12px}
article{padding:12px 10px;margin:0 -10px;border-top:1px solid var(--line);border-radius:var(--radius-sm);transition:background-color .16s var(--ease)}
article:hover{background:var(--raised)}
time{color:var(--accent);font-weight:600;font-variant-numeric:tabular-nums;min-width:104px;flex-shrink:0}
.story{background:transparent;flex:1;text-align:left;min-width:0;padding:4px 0;overflow-wrap:anywhere}
.story b{display:block;transition:color .16s var(--ease)}
.story:hover b{color:var(--accent)}
.story small{display:block;margin-top:3px}
form{flex:1;flex-wrap:wrap}
form input{flex:1;min-width:150px;max-width:100%}
.stories>.button{margin-top:var(--space-4)}
@media(max-width:600px){article{flex-wrap:wrap;gap:6px}time{width:100%}form input{flex-basis:100%}}
</style>
