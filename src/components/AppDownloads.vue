<script setup lang="ts">
import {ref,onMounted} from 'vue';
import {Monitor,Smartphone,Download,QrCode,Copy,Check,ArrowRight,ShieldCheck} from 'lucide-vue-next';
import QRCode from 'qrcode';
import {appReleases,isLocalDownload,type AppPlatform} from '../lib/downloads';
defineEmits<{import:[]}>();
const releases=appReleases(import.meta.env,location.origin);
const codes=ref<Partial<Record<AppPlatform,string>>>({}),codeErrors=ref<Partial<Record<AppPlatform,boolean>>>({});
const guideUrl=new URL('/download',location.origin).href;
const copied=ref<AppPlatform|'guide'>(),copyError=ref('');
onMounted(async()=>{
 await Promise.all(releases.filter(release=>release.url).map(async release=>{
  try{codes.value[release.platform]=await QRCode.toDataURL(release.url,{width:232,margin:4,errorCorrectionLevel:'M',color:{dark:'#231d3bff',light:'#ffffffff'}});}
  catch{codeErrors.value[release.platform]=true;}
 }));
});
async function copy(platform: AppPlatform|'guide',url: string){
 copyError.value='';
 try{await navigator.clipboard.writeText(url);copied.value=platform;}
 catch{copyError.value=platform==='guide'?'复制未成功，请长按页面链接手动复制。':'复制未成功，请长按或右键下载按钮复制链接。';}
}
</script>
<template>
 <section class="download-intro panel"><span class="download-intro-icon"><Download :size="26"/></span><div><h2>图片、视频、语音，一键带到拾语</h2><p>支持 Windows 桌面版与 Android 手机版导出助手，自动按分类目录整理聊天与媒体文件；导入拾语网页后可直接预览图片、在线播放视频与语音。</p></div></section>
 <div class="download-grid"><article v-for="release in releases" :key="release.platform" class="panel download-card" :class="{'windows-download':release.platform==='windows'}">
  <div class="download-card-heading"><span class="download-platform-icon"><Monitor v-if="release.platform==='windows'" :size="26"/><Smartphone v-else :size="26"/></span><div><h2>{{release.title}}</h2><p>{{release.platform==='windows'?'一键导出文字、图片、视频、语音（转 WAV）与文件':'免 Root 一键导出微信图片/视频/语音 + 内置拾语网页'}}</p></div><span :class="['release-status',{available:release.url}]">{{release.url?'可下载':release.configured?'下载暂不可用':'暂未发布'}}</span></div>
  <p class="release-version" v-if="release.version">版本 {{release.version}}</p>
  <p v-if="release.platform==='windows'" class="download-compatibility"><strong>Windows 10 / 11（64 位）</strong> · 支持自动查找目录 · 适配电脑微信 4.2.0.53</p>
  <p v-else class="download-compatibility"><strong>Android 8.0+（免 Root）</strong> · 支持选择归属用户、勾选媒体一键打包与内置网页播放</p>
  <template v-if="release.url">
   <div v-if="release.platform==='windows'" class="mobile-download-handoff">
    <p>手机或平板可以直接查看与播放，完整文字导出助手须在 Windows 电脑上运行。</p>
    <button class="button primary full" @click="copy('guide',guideUrl)"><Check v-if="copied==='guide'" :size="15"/><Copy v-else :size="15"/>{{copied==='guide'?'已复制页面链接':'复制页面链接，到电脑打开'}}</button>
    <a class="download-guide-link" :href="guideUrl">{{guideUrl}}</a>
   </div>
   <div class="download-actions">
    <a class="button primary full" :href="release.url" target="_blank" rel="noopener noreferrer"><Download :size="16"/>下载{{release.platform==='windows'?' Windows':' Android'}}版</a>
    <button class="button subtle full copy-download" @click="copy(release.platform,release.url)"><Check v-if="copied===release.platform" :size="15"/><Copy v-else :size="15"/>{{copied===release.platform?'已复制下载链接':'复制下载链接'}}</button>
   </div>
   <details class="download-qr-details" :open="release.platform==='android'">
    <summary>查看下载二维码</summary>
    <div class="download-qr"><img v-if="codes[release.platform]" :src="codes[release.platform]" :alt="release.title+'下载二维码'" width="232" height="232"/><div v-else class="qr-placeholder"><QrCode :size="44"/><span>{{codeErrors[release.platform]?'二维码生成失败，请使用下载按钮':'正在生成二维码…'}}</span></div></div>
    <p v-if="isLocalDownload(release.url)" class="download-qr-caption">当前为本机测试链接，手机扫码暂不可用；请在这台电脑点击下载。</p>
    <p v-else class="download-qr-caption">扫码获取{{release.platform==='windows'?' Windows 安装包，仅在电脑运行':' Android 安装包（APK）'}}</p>
   </details>
  </template>
  <div v-else class="download-unreleased"><QrCode :size="46"/><b>{{release.configured?'下载链接暂不可用':'安装包发布后开放下载'}}</b><p>{{release.platform==='windows'?'Windows 导出助手已完成源码升级（v0.2.0），上传安装包并配置 VITE_APP_WINDOWS_URL 后开放直达下载。':'Android 版源码已完成（v0.2.1，支持选择归属用户与筛选媒体），通过 GitHub Actions 构建 APK 并配置 VITE_APP_ANDROID_URL 后开放扫码与直达下载。'}}</p><button class="button subtle full" disabled>暂不可下载</button></div>
  <p class="download-device-note">{{release.platform==='windows'?'下载 ZIP 后完整解压，打开 ShiyuExporter.exe；不要单独移动 EXE。':'如在微信内无法下载，请点击右上角用系统浏览器打开链接安装 APK。完整文字记录请配合微信迁移 + Windows 版导出。'}}</p>
 </article></div>
 <p v-if="copyError" class="error" role="alert">{{copyError}}</p>
 <span class="sr-only" role="status">{{copied==='guide'?'已复制页面链接':copied?'已复制下载链接':''}}</span>
 <section class="panel download-guide"><h2>从导出到播放，只需三步</h2><ol><li><b>选择对应平台的导出助手</b><p>需要完整文字 + 图片/视频/语音：在 Windows 登录电脑微信，打开桌面版点击「一键导出聊天与媒体」。仅整理手机里的微信媒体：在 Android 手机打开拾语 App 一键打包。</p></li><li><b>保留分类媒体目录</b><p>助手会自动生成拾语 JSON，并将图片、视频、语音（WAV）和文件分别整理到 <code>media/images</code>、<code>media/videos</code>、<code>media/voices</code>、<code>media/files</code>。</p></li><li><b>回到拾语网页导入与播放</b><p>先选生成的 JSON 文件，再关联整个导出文件夹，即可在聊天记录与回忆相册中直接预览图片、在线播放视频与语音。</p></li></ol>
 <figure class="export-file-example">
  <figcaption>文件怎么选？<span>导出目录示意，实际 JSON 文件名以导出结果为准</span></figcaption>
  <div><code>聊天记录-001.json</code><span>选到「聊天文件」</span></div>
  <div><code>导出文件夹 / media / {images, videos, voices, files}</code><span>要预览图片并播放视频与语音，请选择整个导出文件夹</span></div>
 </figure><div class="download-guide-footer"><p><ShieldCheck :size="16"/>导入后在浏览器内分析与播放，媒体原文件不会自动上传。</p><button class="button primary" @click="$emit('import')">我已有记录，开始导入<ArrowRight :size="15"/></button></div></section>
</template>
