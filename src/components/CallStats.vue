<script setup lang="ts">
import {computed} from 'vue';
import {Phone, PhoneCall, PhoneMissed, Timer} from 'lucide-vue-next';
import {formatCallClock, formatCallDuration, type CallReport} from '../lib/data';
const props=defineProps<{report: CallReport}>();
const connectedOutcomes=computed(()=>props.report.outcomes.filter(item=>item.group==='connected'));
const unconnectedOutcomes=computed(()=>props.report.outcomes.filter(item=>item.group==='unconnected'));
const hasCalls=computed(()=>props.report.total>0||props.report.invites>0);
</script>
<template>
 <div v-if="!hasCalls" class="empty"><Phone :size="40"/><h3>这段对话里还没有通话</h3><p>导入带有音视频通话的记录后，这里会统计打了多少次、接通与否，以及最长的那一通。</p></div>
 <div v-else class="call-layout">
  <div class="stats-grid">
   <article class="stat"><div class="stat-top">通话次数<span class="stat-icon purple"><Phone :size="18"/></span></div><strong>{{report.total.toLocaleString()}}<small>次</small></strong><p><i class="purple-bg"></i>同一次通话只算一次</p></article>
   <article class="stat"><div class="stat-top">已接通<span class="stat-icon green"><PhoneCall :size="18"/></span></div><strong>{{report.connected.toLocaleString()}}<small>次</small></strong><p><i class="green-bg"></i>有时长、中断或其它设备接听</p></article>
   <article class="stat"><div class="stat-top">未接通<span class="stat-icon orange"><PhoneMissed :size="18"/></span></div><strong>{{report.unconnected.toLocaleString()}}<small>次</small></strong><p><i class="orange-bg"></i>取消、拒绝、无应答或忙线</p></article>
   <article class="stat"><div class="stat-top">最长通话<span class="stat-icon pink"><Timer :size="18"/></span></div><strong class="call-duration">{{report.longestDuration==null?'暂无':formatCallClock(report.longestDuration)}}</strong><p><i class="pink-bg"></i>{{report.longestDuration==null?'这些通话没有写下时长':formatCallDuration(report.longestDuration)+' · 单次时长'}}</p></article>
  </div>
  <div class="call-columns">
   <section class="panel"><div class="panel-heading"><div><h2>接通之后</h2><p>合并进同一次通话的「已在其它设备接听」不再单算。</p></div></div><div class="call-list"><div v-for="item in connectedOutcomes" :key="item.outcome"><span>{{item.label}}</span><b>{{item.count.toLocaleString()}} 次</b></div><p v-if="!connectedOutcomes.length" class="call-empty">没有接通的通话。</p></div></section>
   <section class="panel"><div class="panel-heading"><div><h2>没有接通</h2><p>取消、拒绝、无人接听和忙线分开计数。</p></div></div><div class="call-list"><div v-for="item in unconnectedOutcomes" :key="item.outcome"><span>{{item.label}}</span><b>{{item.count.toLocaleString()}} 次</b></div><p v-if="!unconnectedOutcomes.length" class="call-empty">没有未接通的记录。</p></div></section>
   <section class="panel"><div class="panel-heading"><div><h2>谁拨出的</h2><p>只在状态原文写明方向时区分。</p></div></div><div class="call-list"><div><span>我拨出</span><b>{{report.placedByMe.toLocaleString()}} 次</b></div><div><span>对方拨出</span><b>{{report.placedByOther.toLocaleString()}} 次</b></div><div><span>记录没写拨出方</span><b>{{report.placerUnknown.toLocaleString()}} 次</b></div></div><p class="call-footnote">「已取消」「对方已拒绝」「对方无应答」算我拨出；「对方已取消」算对方拨出。通话时长、通话中断和其它设备上的结果没有写是谁打来的。</p></section>
  </div>
  <section class="panel"><div class="panel-heading"><div><h2>通话时长 <span>按单次记录</span></h2><p>合计、中位和最长都来自这一次通话自己的时间，不会把两条记录加在一起。</p></div></div><div class="call-list duration-list"><div><span>写下了时长</span><b>{{report.durationCount.toLocaleString()}} 次</b></div><div><span>合计</span><b>{{report.durationCount?formatCallDuration(report.totalDuration):'暂无'}}</b></div><div><span>中位时长</span><b>{{report.medianDuration==null?'暂无':formatCallDuration(report.medianDuration)}}</b></div><div><span>最长</span><b>{{report.longestDuration==null?'暂无':formatCallDuration(report.longestDuration)+(report.longestDuration==null?'':'（'+formatCallClock(report.longestDuration)+'）')}}</b></div><div><span>语音 / 视频</span><b>{{report.voice.toLocaleString()}} / {{report.video.toLocaleString()}}</b></div></div><p v-if="report.roomUnknown" class="call-footnote">另有 {{report.roomUnknown.toLocaleString()}} 次没有 room_type。0 计为语音，1 计为视频。</p><details class="disclosure-note"><summary><Timer :size="15"/>查看通话去重与时长统计说明</summary><p>聊天记录里仍保留每一条通话状态。这里的 {{report.total.toLocaleString()}} 次来自 {{report.resultRecords.toLocaleString()}} 条结果{{report.folded?'，其中 '+report.folded.toLocaleString()+' 条因同一个 roomid 被并进已有通话':''}}。同一次通话通常先有「已在其它设备接听」，随后又有「通话时长」或「通话中断」，只保留一次，时长取这通自己写下的时间。没有 roomid，或 roomid 为 0，不与其他记录合并。{{report.invites?report.invites.toLocaleString()+' 条 voipinvitemsg 邀请没有通话结果，不计入次数，也不参与最长时长。':''}}时间优先读「通话时长」或「通话中断」后面的数字；那里没写、且 duration 大于 0 时，才用 duration。统计跟随上方选择的时间范围。</p></details></section>
 </div>
</template>
