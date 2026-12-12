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
  try{codes.value[release.platform]=await QRCode.toDataURL(release.url,{width:232,margin:4,errorCorrectionLevel:'M',color:{dark:'#33273fff',light:'#ffffffff'}});}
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
 <section class="download-intro panel"><span class="download-intro-icon"><Download :size="26"/></span><div><h2>把聊天带到拾语</h2><p>本地导出助手将聊天整理为可导入的记录和附件。有导出文件可以直接导入；还没有文件，请先在 Windows 电脑上运行导出助手。</p></div></section>
 <div class="download-grid"><article v-for="release in releases" :key="release.platform" class="panel download-card" :class="{'windows-download':release.platform==='windows'}">
  <div class="download-card-heading"><span class="download-platform-icon"><Monitor v-if="release.platform==='windows'" :size="26"/><Smartphone v-else :size="26"/></span><div><h2>{{release.title}}</h2><p>{{release.platform==='windows'?'在电脑上导出，再导入网页分析':'面向手机的导出入口'}}</p></div><span :class="['release-status',{available:release.url}]">{{release.url?'可下载':release.configured?'下载暂不可用':'暂未发布'}}</span></div>
  <p class="release-version" v-if="release.version">版本 {{release.version}}</p>
  <p v-if="release.platform==='windows'" class="download-compatibility"><strong>Windows 10 / 11（64 位）</strong> · 内测适配目标：电脑微信 4.2.0.53</p>
  <template v-if="release.url">
   <div v-if="release.platform==='windows'" class="mobile-download-handoff">
    <p>手机或平板可以查看报告，但导出助手须在 Windows 电脑上运行。</p>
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
    <p v-else class="download-qr-caption">扫码获取{{release.platform==='windows'?' Windows 安装包，仅在电脑运行':' Android 安装包'}}</p>
   </details>
  </template>
  <div v-else class="download-unreleased"><QrCode :size="46"/><b>{{release.configured?'下载链接暂不可用':'安装包发布后开放下载'}}</b><p>{{release.platform==='windows'?'Windows 导出助手正在准备中。':'Android 版暂未发布，目前可先使用 Windows 导出方案。'}}上线后这里会提供下载二维码和直达链接。</p><button class="button subtle full" disabled>暂不可下载</button></div>
  <p class="download-device-note">{{release.platform==='windows'?'下载 ZIP 后完整解压，打开 ShiyuExporter.exe；不要单独移动 EXE。':'如在微信内无法下载，请使用系统浏览器打开下载链接。'}}</p>
 </article></div>
 <p v-if="copyError" class="error" role="alert">{{copyError}}</p>
 <span class="sr-only" role="status">{{copied==='guide'?'已复制页面链接':copied?'已复制下载链接':''}}</span>
 <section class="panel download-guide"><h2>从导出到分析，只需三步</h2><ol><li><b>下载并打开助手</b><p>在 Windows 登录电脑微信。若历史记录只在手机上，先用微信自身的迁移功能同步到电脑。解压并打开助手，选好会话后点击「导出为拾语格式」。</p></li><li><b>保存记录和附件</b><p>保留导出文件夹结构。助手生成的消息 JSON 是要导入的记录；media 文件夹装的是可选附件。</p></li><li><b>回到拾语开始分析</b><p>先选消息 JSON（也支持符合格式的 TXT）；有媒体时，再选完整导出文件夹。多个 JSON 分卷请分别导入。</p></li></ol>
 <figure class="export-file-example">
  <figcaption>文件怎么选？<span>导出目录示意，实际 JSON 文件名以导出结果为准</span></figcaption>
  <div><code>聊天记录.json</code><span>选到「聊天文件」</span></div>
  <div><code>导出文件夹 / media /</code><span>要看媒体，就选择整个导出文件夹</span></div>
 </figure><div class="download-guide-footer"><p><ShieldCheck :size="16"/>导入后在浏览器内分析，不会自动上传。</p><button class="button primary" @click="$emit('import')">我已有记录，开始导入<ArrowRight :size="15"/></button></div></section>
</template>
