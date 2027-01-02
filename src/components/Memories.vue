<script setup lang="ts">
import {computed,ref} from 'vue';
import {messageType,type Message} from '../lib/data';
import {dayKey,dayOf,download} from '../lib/memories';
import {findLocalAsset,type LocalAssets} from '../lib/media';
import MediaMessage from './MediaMessage.vue';

const props=defineProps<{rows:Message[];notes:Map<Message,string>;assets:LocalAssets}>();
const emit=defineEmits<{day:[date:string];context:[message:Message]}>();
const tabs=['回忆日历','收藏瞬间','回忆相册','那年今日','年度回顾'];
const tab=defineModel<string>('tab',{required:true});
const today=dayKey(new Date());
const months=computed(()=>[...new Set(props.rows.map(m=>dayOf(m).slice(0,7)))].reverse());
const month=defineModel<string>('month',{required:true});
const selectedMonth=computed({
 get:()=>month.value||months.value[0]||today.slice(0,7),
 set:value=>month.value=value
});
const years=computed(()=>[...new Set(months.value.map(m=>m.slice(0,4)))]);
const year=ref(years.value[0]||today.slice(0,4));
const first=computed(()=>new Date(selectedMonth.value+'-01T12:00:00'));
const length=computed(()=>new Date(first.value.getFullYear(),first.value.getMonth()+1,0).getDate());
const date=(n:number)=>selectedMonth.value+'-'+String(n).padStart(2,'0');
const counts=computed(()=>{
 const days=new Map<string,number>();
 for(const row of props.rows){
  const key=dayOf(row);
  days.set(key,(days.get(key)??0)+1);
 }
 return days;
});
const limit=defineModel<number>('limit',{required:true});
const items=computed(()=>props.rows.filter(row=>{
 if(tab.value==='收藏瞬间') return props.notes.has(row);
 const key=dayOf(row);
 if(tab.value==='那年今日') return key<today&&key.slice(4)===today.slice(4);
 if(!key.startsWith(selectedMonth.value))return false;
 const media=row.attachment;
 if(messageType(row)==='image'||messageType(row)==='video')return true;
 if(messageType(row)!=='file')return false;
 const mime=findLocalAsset(row,props.assets)?.file.type||media?.mimeType||'';
 return /^(video|image)\//i.test(mime)||/\.(mp4|mov|webm|m4v|png|jpe?g|gif|webp|avif|bmp)$/i.test(media?.path||media?.name||'');
}).reverse());
const busiest=computed(()=>[...counts.value].filter(([key])=>key.startsWith(year.value)).sort((a,b)=>b[1]-a[1])[0]);
const summary=computed(()=>{
 const days=[...counts.value.keys()].filter(key=>key.startsWith(year.value));
 const rows=props.rows.filter(m=>dayOf(m).startsWith(year.value));
 return [
  year.value+' · 年度回顾',
  '留下了 '+rows.length+' 条消息',
  '在 '+days.length+' 天里聊过天',
  '分享了 '+rows.filter(m=>messageType(m)==='image').length+' 张图片、'+rows.filter(m=>messageType(m)==='video').length+' 段视频',
  '发出了 '+rows.filter(m=>messageType(m)==='audio').length+' 条语音',
  '收藏了 '+rows.filter(m=>props.notes.has(m)).length+' 个瞬间',
  '聊得最多的一天',
  (busiest.value?.[0]||'')+' · '+(busiest.value?.[1]||0)+' 条消息'
 ];
});
function poster(){
 const canvas=document.createElement('canvas');
 canvas.width=900;
 canvas.height=1400;
 const ctx=canvas.getContext('2d')!;
 const gradient=ctx.createLinearGradient(0,0,900,1400);
 gradient.addColorStop(0,'#eee8ff');
 gradient.addColorStop(1,'#e4f6ee');
 ctx.fillStyle=gradient;
 ctx.fillRect(0,0,900,1400);
 ctx.textAlign='center';
 ctx.fillStyle='#6b54ac';
 ctx.font='32px sans-serif';
 ctx.fillText('拾 语    /    日 常 手 记',450,120);
 summary.value.forEach((line,i)=>{
  ctx.font=i===0?'bold 68px sans-serif':'44px sans-serif';
  ctx.fillStyle=i===0||i===7?'#664baf':'#39334d';
  ctx.fillText(line,450,275+i*135,820);
 });
 canvas.toBlob(blob=>{if(blob)download(blob,year.value+'-拾语.png');});
}
</script>
<template>
<section class="panel memories">
 <div class="memories-toolbar">
  <div class="segmented" role="tablist" aria-label="回忆视图">
   <button v-for="label in tabs" :key="label" role="tab" :aria-selected="tab===label" :class="{active:tab===label}" @click="tab=label;limit=24">{{label}}</button>
  </div>
  <select v-if="rows.length&&(tab==='回忆日历'||tab==='回忆相册')" v-model="selectedMonth" aria-label="选择年月" class="plain-select" @change="limit=24"><option v-for="m in months">{{m}}</option></select>
 </div>
 <p v-if="!rows.length" class="empty">暂无可回看的记录</p>
 <template v-else>
  <div v-if="tab==='回忆日历'" class="calendar">
   <b v-for="weekday in '一二三四五六日'" :key="weekday">{{weekday}}</b>
   <span v-for="i in (first.getDay()+6)%7" :key="'empty-'+i"></span>
   <button v-for="n in length" :key="n" :disabled="!counts.has(date(n))" :aria-label="date(n)" @click="emit('day',date(n))">
    {{n}}<small v-if="counts.has(date(n))">{{counts.get(date(n))}} 条</small>
   </button>
  </div>
  <div v-else-if="tab==='年度回顾'" class="annual">
   <select v-model="year" aria-label="回顾年份" class="plain-select"><option v-for="y in years">{{y}}</option></select>
   <h2>{{summary[0]}}</h2>
   <p v-for="line in summary.slice(1)" :key="line">{{line}}</p>
   <div class="annual-actions">
    <button v-if="busiest" class="button subtle" @click="emit('day',busiest[0])">重温这一天</button>
    <button class="button primary" @click="poster">导出年度长图</button>
   </div>
  </div>
  <template v-else>
   <p v-if="!items.length" class="empty">{{tab==='收藏瞬间'?'在聊天记录中点击收藏，给回忆写下备注。':tab==='那年今日'?'往年的今天没有聊天记录。':'这个月没有图片或视频。'}}</p>
   <div class="memory-grid">
    <article v-for="(row,idx) in items.slice(0,limit)" :key="idx">
     <div class="memory-card-head"><b>{{notes.get(row)||row.sender}}</b><span>{{dayOf(row)}}</span></div>
     <MediaMessage :message="row" :assets="assets"/>
     <button class="button subtle" @click="emit('context',row)">查看上下文</button>
    </article>
   </div>
   <button v-if="items.length>limit" class="button subtle load-more" @click="limit+=24">显示更多</button>
  </template>
 </template>
</section>
</template>
<style scoped>
.memories-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.segmented{display:inline-flex;align-items:center;gap:4px;padding:4px;border-radius:var(--radius-md);background:var(--raised);border:1px solid var(--line);max-width:100%;overflow-x:auto}
.segmented button{background:transparent;color:var(--secondary);font-size:13px;font-weight:500;padding:8px 14px;min-height:36px;border-radius:10px;white-space:nowrap}
.segmented button:hover:not(.active){color:var(--text)}
.segmented button.active{background:var(--surface);color:var(--accent);font-weight:650;box-shadow:0 1px 4px rgba(0,0,0,.08)}
.calendar,.memory-grid{display:grid;gap:10px;margin:20px auto 0;max-width:880px;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center}
.calendar>b{font-size:12px;font-weight:600;color:var(--secondary);padding-bottom:6px}
.calendar button,.memory-grid article,.annual{border-radius:var(--radius-md);background:var(--raised);border:1px solid var(--line);color:var(--heading);overflow-wrap:anywhere}
.calendar button{padding:14px 4px;font-weight:600;font-variant-numeric:tabular-nums;background:var(--tint);color:var(--accent);border-color:transparent}
.calendar button:disabled{background:var(--raised);color:var(--tertiary);opacity:.55;border-color:var(--line)}
.calendar button:hover:enabled{background:var(--tint-hover);transform:translateY(-1px)}
.calendar small{display:block;font-size:11px;font-weight:500;color:var(--secondary);margin-top:4px}
.memory-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));text-align:left;gap:14px}
.memory-grid article{padding:18px;min-width:0;display:flex;flex-direction:column;gap:10px}
.memory-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:13px}
.memory-card-head span{font-size:12px;color:var(--secondary);font-variant-numeric:tabular-nums}
.memory-grid article>.button{align-self:flex-start;margin-top:auto}
.load-more{display:flex;margin:20px auto 0}
.annual{max-width:540px;text-align:center;margin:8px auto 0;padding:32px 24px;background:linear-gradient(145deg,color-mix(in srgb,var(--tint) 70%,var(--surface)),var(--surface));line-height:2.1}
.annual h2{margin:20px 0 12px;font-size:22px}
.annual p{margin:6px 0;color:var(--text)}
.annual-actions{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:24px}
@media(max-width:600px){
 .calendar{gap:4px;font-size:12px}
 .calendar button{padding:10px 2px;border-radius:10px}
 .calendar small{font-size:10px}
 .segmented{width:100%}
 .segmented button{flex:1;padding:8px 10px}
}
</style>
