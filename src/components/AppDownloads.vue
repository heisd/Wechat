<script setup lang="ts">
import {ref,onMounted} from 'vue';
import {Monitor,Smartphone,Download,QrCode,Copy,Check,ArrowRight,ShieldCheck} from 'lucide-vue-next';
import QRCode from 'qrcode';
import {appReleases,isLocalDownload,type AppPlatform} from '../lib/downloads';
defineEmits<{import:[]}>();
const releases=appReleases(import.meta.env,location.origin);
const codes=ref<Partial<Record<AppPlatform,string>>>({}),codeErrors=ref<Partial<Record<AppPlatform,boolean>>>({});
const copied=ref<AppPlatform>(),copyError=ref('');
onMounted(async()=>{
 await Promise.all(releases.filter(release=>release.url).map(async release=>{
  try{codes.value[release.platform]=await QRCode.toDataURL(release.url,{width:232,margin:4,errorCorrectionLevel:'M',color:{dark:'#33273fff',light:'#ffffffff'}});}
  catch{codeErrors.value[release.platform]=true;}
 }));
});
async function copy(platform: AppPlatform,url: string){
 copyError.value='';
 try{await navigator.clipboard.writeText(url);copied.value=platform;}
 catch{copyError.value='复制未成功，请长按或右键下载按钮复制链接。';}
}
</script>
<template>
 <section class="download-intro panel"><span class="download-intro-icon"><Download :size="26"/></span><div><h2>把聊天带到拾语</h2><p>本地导出助手将聊天整理为可导入的记录和附件。选择适合你设备的版本，下载发布后的安装包。</p></div></section>
 <div class="download-grid"><article v-for="release in releases" :key="release.platform" class="panel download-card">
  <div class="download-card-heading"><span class="download-platform-icon"><Monitor v-if="release.platform==='windows'" :size="26"/><Smartphone v-else :size="26"/></span><div><h2>{{release.title}}</h2><p>{{release.platform==='windows'?'在电脑上导出，再导入网页分析':'面向手机的导出入口'}}</p></div><span :class="['release-status',{available:release.url}]">{{release.url?'可下载':release.configured?'下载暂不可用':'暂未发布'}}</span></div>
  <p class="release-version" v-if="release.version">版本 {{release.version}}</p>
  <template v-if="release.url"><div class="download-qr"><img v-if="codes[release.platform]" :src="codes[release.platform]" :alt="release.title+'下载二维码'" width="232" height="232"/><div v-else class="qr-placeholder"><QrCode :size="44"/><span>{{codeErrors[release.platform]?'二维码生成失败，请点击下方下载':'正在生成二维码…'}}</span></div></div><p v-if="isLocalDownload(release.url)" class="download-qr-caption">当前为本机测试链接，手机扫码暂不可用；请在这台电脑点击下载。</p><p v-else class="download-qr-caption">扫码获取{{release.platform==='windows'?' Windows 安装包，需在电脑运行':' Android 安装包'}}</p><a class="button primary full" :href="release.url" target="_blank" rel="noopener noreferrer"><Download :size="16"/>下载{{release.platform==='windows'?' Windows':' Android'}}版</a><button class="button subtle full copy-download" @click="copy(release.platform,release.url)"><Check v-if="copied===release.platform" :size="15"/><Copy v-else :size="15"/>{{copied===release.platform?'已复制下载链接':'复制下载链接'}}</button></template>
  <div v-else class="download-unreleased"><QrCode :size="46"/><b>{{release.configured?'下载链接暂不可用':'安装包发布后开放下载'}}</b><p>{{release.platform==='windows'?'Windows 导出助手正在准备中。':'Android 版暂未发布，目前可先使用 Windows 导出方案。'}}上线后这里会提供下载二维码和直达链接。</p><button class="button subtle full" disabled>暂不可下载</button></div>
  <p class="download-device-note">{{release.platform==='windows'?'请在 Windows 电脑上下载安装包。手机扫码获得的 Windows 文件无法在手机安装。':'如在微信内无法下载，请使用系统浏览器打开下载链接。'}}</p>
 </article></div>
 <p v-if="copyError" class="error" role="alert">{{copyError}}</p>
 <section class="panel download-guide"><h2>从导出到分析，只需三步</h2><ol><li><b>下载并打开助手</b><p>在支持的设备上安装已发布版本，按助手指引选择自己的聊天记录。</p></li><li><b>保存记录和附件</b><p>保留导出目录结构，文字、图片、语音和文件才能正确关联。</p></li><li><b>回到拾语开始分析</b><p>选择 JSON / TXT 记录，再关联附件文件夹，即可查看与搜索。</p></li></ol><div class="download-guide-footer"><p><ShieldCheck :size="16"/>网页附件仅在本机使用，云端保存由你决定。</p><button class="button primary" @click="$emit('import')">我已有记录，开始导入<ArrowRight :size="15"/></button></div></section>
</template>
