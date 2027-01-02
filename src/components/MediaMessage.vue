<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {Image,Film,Mic,FileText} from 'lucide-vue-next';
import {cleanMessageContent,messageType,typeLabels,type Message} from '../lib/data';
import {findLocalAsset,previewKind,formatBytes,formatDuration,mediaFileName,mediaHint,type LocalAssets} from '../lib/media';
const props=defineProps<{message:Message;assets:LocalAssets}>();
const type=computed(()=>messageType(props.message));
const text=computed(()=>cleanMessageContent(props.message.content).trim());
const asset=computed(()=>findLocalAsset(props.message,props.assets));
const kind=computed(()=>previewKind(asset.value));
const failed=ref(false);
const showExtra=computed(()=>type.value!=='text' && !!text.value && !/^\[(图片|语音|音频|文件|视频|动画表情|音视频通话)\]$/.test(text.value));
const fileName=computed(()=>mediaFileName(props.message));
const hint=computed(()=>mediaHint(props.message,!!asset.value));
const canPlayVideo=computed(()=>!!asset.value && !failed.value && kind.value==='video' && (type.value==='video'||type.value==='file'));
const canPlayAudio=computed(()=>!!asset.value && !failed.value && kind.value==='audio' && (type.value==='audio'||type.value==='file'));
const canViewImage=computed(()=>!!asset.value && !failed.value && kind.value==='image' && (type.value==='image'||type.value==='file'));
const formatWarning=computed(()=>{
 if (!asset.value) return '';
 if (failed.value || (type.value==='image' && kind.value!=='image') || (type.value==='video' && kind.value!=='video') || (type.value==='audio' && kind.value!=='audio')) {
  if (type.value==='audio') return '浏览器无法直接播放此格式，可下载后打开。微信原始 SILK / AMR 语音建议用导出助手自动转为 WAV 后播放。';
  if (type.value==='video') return '浏览器无法解码此视频编码，可下载后使用系统播放器打开。';
  return '浏览器无法预览此格式，可下载后打开。';
 }
 return '';
});
watch(()=>asset.value?.url,()=>failed.value=false);
</script>
<template>
 <p v-if="type==='text'">{{text}}</p>
 <div v-else class="media-card">
  <div class="media-heading">
   <Image v-if="type==='image'" :size="18"/>
   <Film v-else-if="type==='video'" :size="18"/>
   <Mic v-else-if="type==='audio'" :size="18"/>
   <FileText v-else :size="18"/>
   <b>{{typeLabels[type]}}</b>
   <span v-if="fileName">{{fileName}}</span>
  </div>
  <p v-if="showExtra">{{text}}</p>
  <a v-if="canViewImage" :href="asset!.url" target="_blank" rel="noopener" aria-label="查看原图"><img class="media-image" :src="asset!.url" :alt="message.attachment?.name || '聊天图片'" loading="lazy" @error="failed=true"/></a>
  <video v-if="canPlayVideo" class="media-video" :src="asset!.url" controls playsinline preload="metadata" @error="failed=true">浏览器不支持播放此视频</video>
  <audio v-if="canPlayAudio" class="media-audio" :src="asset!.url" controls preload="metadata" @error="failed=true">浏览器不支持播放此音频</audio>
  <div class="media-details">
   <span v-if="message.attachment?.duration!==undefined && (type==='audio'||type==='video')">{{formatDuration(message.attachment.duration)}} 秒</span>
   <span v-if="asset || message.attachment?.size!==undefined">{{formatBytes(asset?.file.size ?? message.attachment!.size!)}}</span>
   <a v-if="asset" :href="asset.url" :download="asset.file.name">下载附件</a>
  </div>
  <small v-if="hint" class="media-status">{{hint}}</small>
  <small v-else-if="formatWarning" class="media-status">{{formatWarning}}</small>
 </div>
 <div v-if="message.transcript" class="derived-text"><b>语音转写</b><p>{{message.transcript}}</p></div>
 <div v-if="message.extractedText" class="derived-text"><b>提取正文</b><p>{{message.extractedText}}</p></div>
</template>
