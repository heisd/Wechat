<script setup lang="ts">
import {computed,onUnmounted,ref} from 'vue';
import {Check,ChevronDown,Monitor,Moon,Palette,Sun,X} from 'lucide-vue-next';

const choices=[
 {id:'system',name:'跟随系统',icon:Monitor},
 {id:'light',name:'浅色',icon:Sun},
 {id:'dark',name:'深色',icon:Moon},
 {id:'sea',name:'海盐蓝'},
 {id:'pine',name:'松林绿'},
 {id:'peach',name:'桃花粉'},
 {id:'amber',name:'琥珀橙'},
 {id:'night',name:'星夜紫'},
] as const;
type Theme=typeof choices[number]['id'];
const key='shiyu-theme';
const fontKey='shiyu-font';
const fonts={auto:'随主题',sans:'黑体',serif:'宋体'};
type Font=keyof typeof fonts;
const font=ref<Font>('auto');

function setFont(value:Font){
 font.value=value;
 document.documentElement.dataset.font=value;
}
function chooseFont(value:Font){
 setFont(value);
 try{localStorage.setItem(fontKey,value);}catch{/* Keep the in-memory choice. */}
}
const system=window.matchMedia('(prefers-color-scheme: dark)');
const preference=ref<Theme>('system');
const current=computed(()=>choices.find(choice=>choice.id===preference.value)!);
const dialog=ref<HTMLDialogElement>();

function apply(){
 const id=preference.value;
 const dark=id==='system'?system.matches:id==='dark'||id==='night';
 const root=document.documentElement;
 root.dataset.theme=dark?'dark':'light';
 if('icon' in current.value)delete root.dataset.palette;
 else root.dataset.palette=id;
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',getComputedStyle(root).backgroundColor);
}
function restore(){
 let value:string|null=null;
 try{
  value=localStorage.getItem(key);
  const stored=localStorage.getItem(fontKey);
  setFont(stored==='sans'||stored==='serif'?stored:'auto');
 }catch{/* Storage may be disabled. */}
 preference.value=choices.find(choice=>choice.id===value)?.id??'system';
 apply();
}
function choose(id:Theme){
 preference.value=id;
 apply();
 try{localStorage.setItem(key,id);}catch{/* Keep the in-memory choice. */}
 dialog.value?.close();
}
function sync(event:StorageEvent){
 if(event.key===key||event.key===fontKey||event.key===null)restore();
}

restore();
system.addEventListener('change',apply);
window.addEventListener('storage',sync);
onUnmounted(()=>{
 system.removeEventListener('change',apply);
 window.removeEventListener('storage',sync);
});
</script>

<template>
 <button class="theme-picker" aria-haspopup="dialog" :aria-label="'切换主题，当前'+current.name" @click="dialog?.showModal()">
  <Palette :size="18"/><span>{{current.name}}</span><ChevronDown :size="14"/>
 </button>
 <dialog ref="dialog" aria-labelledby="theme-title" @click.self="dialog?.close()">
  <section>
   <div class="theme-heading">
    <h2 id="theme-title">选择主题</h2>
    <button class="icon-button" aria-label="关闭主题选择" @click="dialog?.close()"><X :size="20"/></button>
   </div>
   <div class="themes">
    <button v-for="choice in choices" :key="choice.id" :data-palette="choice.id"
     :aria-pressed="preference===choice.id" @click="choose(choice.id)">
     <component v-if="'icon' in choice" :is="choice.icon" :size="20"/>
     <span v-else class="swatch" aria-hidden="true"></span>
     {{choice.name}}
     <Check v-if="preference===choice.id" :size="16" class="selected"/>
    </button>
   </div>
   <div class="font-row" role="group" aria-label="阅读字体">
    <b>阅读字体</b>
    <button v-for="(label,id) in fonts" :key="id" :aria-pressed="font===id"
     :class="id" @click="chooseFont(id)">{{label}}</button>
   </div>
   <div class="font-preview">在对话里，发现我们的故事。</div>
   <p>仅保存在此浏览器，随时可以更换。</p>
  </section>
 </dialog>
</template>

<style scoped>
.font-row{display:flex;align-items:center;gap:4px;margin-top:20px;padding:4px;border-radius:var(--radius-md);background:var(--raised);border:1px solid var(--line);font-size:13px}
.font-row b{margin:0 auto 0 10px;font-size:13px;font-weight:600;color:var(--secondary)}
.font-row button{background:transparent;color:var(--secondary);border-radius:10px;padding:0 11px;min-height:38px;font-weight:500}
.font-row button[aria-pressed=true]{background:var(--surface);color:var(--accent);font-weight:650;box-shadow:0 1px 4px rgba(0,0,0,.08)}
.serif{font-family:var(--serif)}
.sans{font-family:var(--sans)}
.font-preview{font:500 17px/1.75 var(--reading);color:var(--heading);margin-top:12px;padding:12px 14px;border-radius:var(--radius-md);background:var(--raised);border:1px solid var(--line);text-align:center}
@media(max-width:370px){.font-row button{padding:0 7px;font-size:12px}.font-row b{margin-left:6px;font-size:12px}}
.theme-picker,.themes button,.theme-heading{display:flex;align-items:center;gap:8px}
.theme-picker{justify-content:center;min-width:102px;min-height:36px;padding:0 12px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:13px;font-weight:600}
.theme-picker:hover{background:var(--tint-hover)}
dialog{width:min(410px,94vw);padding:0;border:1px solid var(--glass-border);border-radius:var(--radius-xl);background:var(--glass-strong);backdrop-filter:saturate(180%) blur(26px);-webkit-backdrop-filter:saturate(180%) blur(26px);color:var(--text);box-shadow:var(--shadow-sheet)}
dialog::backdrop{background:rgba(16,14,28,.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
section{padding:22px}
.theme-heading{justify-content:space-between;margin-bottom:16px}
.theme-heading h2{font-size:18px;font-weight:700;margin:0}
.themes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.themes button{position:relative;background:var(--tint);color:var(--accent);font-size:14px;font-weight:600;padding:15px 12px;border-radius:var(--radius-md);border:1px solid transparent}
.themes button[aria-pressed=true]{box-shadow:inset 0 0 0 2px currentColor}
.themes button:hover{transform:translateY(-1px)}
.selected{margin-left:auto}
.swatch{width:20px;height:20px;border-radius:50%;flex-shrink:0;background:linear-gradient(135deg,var(--brand) 52%,var(--companion) 52%);box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}
[data-palette=system]{--tint:#ebecf2;--accent:#3f4158}
[data-palette=light]{--tint:#efeafc;--accent:#5840b5}
[data-palette=dark]{--tint:#222434;--accent:#e5e4fa}
p{font-size:12px;color:var(--secondary);margin:14px 0 0}
@media(max-width:760px){
 .theme-picker{min-width:40px;min-height:40px;padding:0}
 .theme-picker span,.theme-picker svg:last-of-type{display:none}
}
@media(max-width:370px){
 section{padding:14px}
 .themes{gap:8px}
 .themes button{font-size:13px;gap:6px;padding:13px 8px}
}
</style>
