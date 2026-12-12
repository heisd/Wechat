<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {Image,Mic,FileText} from 'lucide-vue-next';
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
watch(()=>asset.value?.url,()=>failed.value=false);
</script>
<template>
 <p v-if="type==='text'">{{text}}</p>
 <div v-else class="media-card">
  <div class="media-heading"><Image v-if="type==='image'" :size="18"/><Mic v-else-if="type==='audio'" :size="18"/><FileText v-else :size="18"/><b>{{typeLabels[type]}}</b><span v-if="fileName">{{fileName}}</span></div>
  <p v-if="showExtra">{{text}}</p>
  <a v-if="asset && kind==='image' && (type==='image'||type==='file') && !failed" :href="asset.url" target="_blank" rel="noopener" aria-label="查看原图"><img class="media-image" :src="asset.url" :alt="message.attachment?.name || '聊天图片'" loading="lazy" @error="failed=true"/></a>
  <video v-if="asset && asset.file.type.startsWith('video/') && !failed" :src="asset.url" controls preload="none" @error="failed=true"></video>
  <audio v-if="asset && kind==='audio' && type==='audio' && !failed" :src="asset.url" controls preload="none" @error="failed=true">浏览器不支持播放此音频</audio>
  <div class="media-details"><span v-if="message.attachment?.duration!==undefined && type==='audio'">{{formatDuration(message.attachment.duration)}} 秒</span><span v-if="asset || message.attachment?.size!==undefined">{{formatBytes(asset?.file.size ?? message.attachment!.size!)}}</span><a v-if="asset" :href="asset.url" :download="asset.file.name">下载附件</a></div>
  <small v-if="hint" class="media-status">{{hint}}</small>
  <small v-else-if="failed || (type==='image' && kind!=='image') || (type==='audio' && kind!=='audio')" class="media-status">浏览器无法预览此格式，可下载后打开。微信原始 SILK / AMR 音频需先转换为 MP3 / WAV 等格式。</small>
 </div>
 <div v-if="message.transcript" class="derived-text"><b>语音转写</b><p>{{message.transcript}}</p></div>
 <div v-if="message.extractedText" class="derived-text"><b>提取正文</b><p>{{message.extractedText}}</p></div>
</template>
