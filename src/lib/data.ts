import {segmentWords} from './segment';
export type MessageType = 'text' | 'image' | 'audio' | 'file';
export interface Attachment { name?: string; path?: string; size?: number; mimeType?: string; duration?: number }
export interface Message { sender: string; timestamp: string; content: string; type?: MessageType; attachment?: Attachment; transcript?: string; extractedText?: string }
export interface Conversation { id: string; name: string; messages: Message[]; created_at?: string }
export const typeLabels: Record<MessageType, string> = {text:'文字', image:'图片', audio:'语音', file:'文件'};
const aliases: Record<string, MessageType> = {text:'text', image:'image', audio:'audio', voice:'audio', file:'file', '文字':'text', '图片':'image', '语音':'audio', '音频':'audio', '文件':'file', '1':'text', '3':'image', '34':'audio'};
export function messageType(message: Message): MessageType {
 if (message.type) return message.type;
 const match = message.content.trim().match(/^\[(图片|语音|音频|文件)\](?:\s.*)?$/);
 return match ? aliases[match[1]!]! : 'text';
}
const PROTOCOL_TAGS = 'msg|emoji|img|voicemsg|videomsg|video|voipmsg|voipinvitemsg|appmsg|sysmsg|revokemsg|location|wcpayinfo';
const SPECIFIC_TAG = /<(?:emoji|img|voicemsg|videomsg|video|voipmsg|voipinvitemsg|appmsg|sysmsg|revokemsg|location|wcpayinfo)\b|(?:cdnurl|aeskey|inviteid|roomid|roomkey|voicelength|md5|fromusername)\s*=/i;
const LEADING_LABEL = /^(?:\[[^\]\n]{1,30}\]\s*)+/;
const STRUCTURAL_LABEL = /^\[(图片|语音|音频|文件|视频|动画表情|表情|音视频通话|通话|位置|红包|系统消息|撤回|链接|文件\/链接\/卡片)\]\s*/;
// Unambiguous WeChat field names. Ordinary words that also appear as attributes
// (type, room, red, caller, …) are not listed; tag stripping removes those.
const protocolTokens = new Set('voipbubblemsg voipmsg voipinvitemsg inviteid memberid roomid roomkey cdnurl aeskey filekey fromusername tousername idbuffer androidmd5 productid designerid encrypturl externurl thumburl emojiattr voicemsg videomsg appmsg voicelength clientmsgid voiceformat cancelflag endflag forwardflag cdnvideourl cdnthumburl cdnthumbaeskey cdnthumblength playlength attachedtext attachedtextcolor wcpayinfo revokemsg sysmsg s60v3md5 s60v5md5 androidlen externmd5 voiceurl voicemd5 bufid msgtype lensid linkid cdnthumbwidth cdnthumbheight'.split(' '));
function decodeEntities(text: string): string {
 return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, body: string) => {
  const lower = body.toLowerCase();
  if (lower === 'amp') return '&';
  if (lower === 'lt') return '<';
  if (lower === 'gt') return '>';
  if (lower === 'quot') return '"';
  if (lower === 'apos') return "'";
  if (lower === 'nbsp') return ' ';
  const code = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
  return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
 });
}
const MARKUP_TAGS = new Set('msg emoji img voicemsg videomsg video voipmsg voipinvitemsg appmsg sysmsg revokemsg location wcpayinfo title des'.split(' '));
export function stripMarkup(text: string): string {
 const decoded = decodeEntities(text).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').replace(/<!--[\s\S]*?-->/g, ' ');
 let out = '';
 for (let i = 0; i < decoded.length; i++) {
  if (decoded[i] !== '<') { out += decoded[i]; continue; }
  const slash = decoded[i + 1] === '/' ? 1 : 0;
  let j = i + 1 + slash;
  const start = j;
  while (j < decoded.length && /[A-Za-z0-9:_-]/.test(decoded[j]!)) j++;
  if (!MARKUP_TAGS.has(decoded.slice(start, j).toLowerCase())) { out += '<'; continue; }
  const close = decoded.indexOf('>', j);
  if (close < 0) { out += decoded.slice(i); break; }
  out += ' ';
  i = close;
 }
 return out.replace(/\s+/g, ' ').trim();
}
function payloadSpans(text: string): string[] {
 const re = new RegExp('<\\/?(' + PROTOCOL_TAGS + ')\\b[^<>]*?\\/?>', 'gi');
 const spans: string[] = [];
 const stack: {start: number; name: string}[] = [];
 for (const match of text.matchAll(re)) {
  const token = match[0], name = match[1]!.toLowerCase();
  if (token.startsWith('</')) {
   while (stack.length) {
    const open = stack.pop()!;
    if (open.name === name) {
     if (!stack.length) spans.push(text.slice(open.start, match.index! + token.length));
     break;
    }
   }
  } else if (token.endsWith('/>')) { if (!stack.length) spans.push(token); }
  else stack.push({start: match.index!, name});
 }
 const kept = spans.filter(span => SPECIFIC_TAG.test(span));
 if (kept.length) return kept;
 if (SPECIFIC_TAG.test(text)) {
  const residue = stripMarkup(text);
  if (text.length - residue.length > 80 && text.length - residue.length > residue.length * 2) return [text];
 }
 return [];
}
function labelFor(payload: string): string {
 const low = payload.toLowerCase();
 if (low.includes('<emoji')) return '[动画表情]';
 if (low.includes('<img')) return '[图片]';
 if (low.includes('<voicemsg')) return '[语音]';
 if (low.includes('<videomsg') || /<video\b/i.test(payload)) return '[视频]';
 if (low.includes('<voip')) return '[音视频通话]';
 if (low.includes('<location')) return '[位置]';
 if (low.includes('wcpayinfo')) return '[红包]';
 if (low.includes('<revokemsg')) return '[撤回]';
 if (low.includes('<sysmsg')) return '[系统消息]';
 if (low.includes('<appmsg')) return '[文件/链接/卡片]';
 return '[消息]';
}
function tagText(payload: string, tag: string): string {
 const match = payload.match(new RegExp('<' + tag + '\\b[^>]*>(?:\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))</' + tag + '>', 'i'));
 return (match?.[1] ?? match?.[2] ?? '').trim();
}
function descriptiveText(payload: string): string {
 return ['title', 'des'].map(tag => tagText(payload, tag)).filter(value => value && !/^https?:/i.test(value) && !/^[0-9a-f]{16,}$/i.test(value) && value.length <= 500).join(' ');
}
function chineseStatus(payload: string): string {
 const parts = stripMarkup(payload).match(/[\u4e00-\u9fff][\u4e00-\u9fff0-9:：]{0,20}(?:\s*\d{1,2}:\d{2}(?::\d{2})?)?/g) ?? [];
 return [...new Set(parts.map(part => part.trim()).filter(Boolean))].join(' ').slice(0, 40).trim();
}
export function cleanMessageContent(content: string): string {
 const raw = content.trim();
 if (!raw || (!raw.includes('<') && !/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/i.test(raw))) return raw;
 const decoded = /&(?:lt|gt|amp|quot|apos|nbsp|#\d+|#x[\da-f]+);/i.test(raw) ? decodeEntities(raw) : raw;
 if (!decoded.includes('<')) return raw;
 const spans = payloadSpans(decoded);
 if (!spans.length) return raw;
 const payload = spans.join('\n');
 const label = labelFor(payload);
 let outside = decoded;
 for (const span of spans) outside = outside.replace(span, ' ');
 outside = stripMarkup(outside).replace(LEADING_LABEL, '').replace(/^(?:wxid_[\w-]+)\s*[:：]\s*/, '').replace(/\s+/g, ' ').trim();
 if (outside.replace(/^\[|\]$/g, '') === label.slice(1, -1)) outside = '';
 const descriptive = descriptiveText(payload);
 const human = stickerOnly(descriptive || chineseStatus(payload).replace(label.slice(1, -1), '').trim());
 const pieces = [outside, label, human].filter(Boolean);
 return pieces.filter((piece, index) => piece !== pieces[index - 1]).join(' ') || label;
}
const EMOJI_STAMPS = new Set('旺柴 擦汗 吃瓜 社会社会 让我看看 苦涩 裂开 叹气 翻白眼 奸笑 嘿哈 捂脸 机智 皱眉 发呆 撇嘴 得意 流泪 害羞 闭嘴 大哭 尴尬 发怒 调皮 呲牙 惊讶 难过 冷汗 抓狂 偷笑 白眼 傲慢 饥饿 惊恐 流汗 憨笑 奋斗 咒骂 敲打 抠鼻 鼓掌 坏笑 左哼哼 右哼哼 哈欠 鄙视 委屈 快哭了 阴险 亲亲 可怜 飞吻 跳跳 发抖 怄火 转圈 磕头 回头 跳绳 挥手 激动 街舞 献吻 合十 烟花 爆竹 破涕为笑 脸红 失望 无语 天啊 打脸'.split(/\s+/));
function stickerOnly(text: string): string {
 const parts = text.split(/\s+/).filter(Boolean);
 return parts.length && parts.every(part => EMOJI_STAMPS.has(part.replace(/^[\[【]|[\]】]$/g, ''))) ? '' : text;
}
function isEmojiStamp(text: string): boolean {
 const compact = text.replace(/\s+/g, '');
 const bare = compact.replace(/^\[([^\[\]\n]{1,12})\]$/, '$1');
 return EMOJI_STAMPS.has(bare) && (compact === bare || compact === `[${bare}]`);
}
function isSystemOrCallStatus(text: string): boolean {
 const compact = text.replace(/\s+/g, '').replace(/\d{1,2}:\d{2}(?::\d{2})?/g, '');
 if (!compact || compact.length > 24) return false;
 return /通话时长|已在其[它他]设备|对方已取消|对方已拒绝|对方无应答|对方忙线|未接听|已拒绝|已取消|忙线|语音通话|视频通话|通话中断|通话结束|正在通话|已接通/.test(compact);
}
export function messageText(message: Message): string {
 let cleaned = cleanMessageContent(message.content).trim();
 if (messageType(message) !== 'text' && /^\[(图片|语音|音频|文件)\](?:\s.*)?$/.test(cleaned)) cleaned = '';
 else {
  while (STRUCTURAL_LABEL.test(cleaned)) cleaned = cleaned.replace(STRUCTURAL_LABEL, '').trim();
  if (isSystemOrCallStatus(cleaned) || isEmojiStamp(cleaned)) cleaned = '';
 }
 return [cleaned, message.transcript, message.extractedText].filter(Boolean).join('\n');
}
export function searchableText(message: Message): string {
 return [message.sender, cleanMessageContent(message.content), typeLabels[messageType(message)], message.attachment?.name, message.attachment?.path, message.transcript, message.extractedText].filter(Boolean).join('\n').toLowerCase();
}
// Only relative paths identify local attachments. They are never fetched from the network.
export function normalizeMediaPath(path: string): string {
 const normalized = path.replace(/\\/g,'/').replace(/^\.\//,'');
 if (!normalized || normalized.startsWith('/') || /[:\x00-\x1f\x7f?#]/.test(normalized) || normalized.split('/').some(p=>!p || p==='.' || p==='..')) throw Error('附件路径必须为相对路径，不能包含网址或上级目录');
 return normalized;
}
function parseAttachment(value: unknown): Attachment | undefined {
 if (value==null) return undefined;
 if (!value || typeof value!=='object' || Array.isArray(value)) throw Error('attachment 必须是附件对象');
 const item=value as Record<string,unknown>, result: Attachment={};
 for (const key of ['name','path','mimeType'] as const) {
  const v=item[key]; if(v==null)continue;
  if(typeof v!=='string' || !v.trim() || v.length>(key==='path'?1024:key==='name'?255:200))throw Error('附件名称、路径或 MIME 类型无效');
  result[key]=key==='path'?normalizeMediaPath(v):v;
 }
 for (const key of ['size','duration'] as const) {
  const v=item[key];if(v==null)continue;
  if(typeof v!=='number' || !Number.isFinite(v) || v<0 || (key==='size' && (!Number.isSafeInteger(v))))throw Error('附件大小和时长必须是有效的非负数字');
  result[key]=v;
 }
 return result;
}
export function parseRecords(text: string, filename: string): Message[] {
 let rows: Message[] = [];
 if (filename.toLowerCase().endsWith('.json')) {
  const data = JSON.parse(text.replace(/^\uFEFF/, "")); const source = Array.isArray(data) ? data : data?.messages;
  if (!Array.isArray(source)) throw new Error('JSON 需要是消息数组，或包含 messages 数组的对象');
  rows = source.map((m: unknown) => {
   if (!m || typeof m !== 'object') throw new Error('消息必须为对象');
   const item = m as Record<string, unknown>;
   const sender = item.sender ?? item.name, timestamp = item.timestamp ?? item.time;
   const rawType=item.type ?? item.msgType;
   const type=rawType===undefined || !Object.hasOwn(aliases,String(rawType)) ? undefined : aliases[String(rawType)];
   if(rawType!==undefined && !type)throw Error('暂不支持的消息类型：'+String(rawType));
   const content=item.content ?? item.text ?? (type && type!=='text' ? '['+typeLabels[type]+']' : undefined);
   if (typeof sender !== 'string' || typeof timestamp !== 'string' || typeof content !== 'string') throw new Error('sender、timestamp、content 必须是文本');
   const message: Message={sender:sender.trim(),timestamp,content,type};
   message.type=messageType(message);
   if(message.type!=='text' && !content.trim())message.content='['+typeLabels[message.type]+']';
   message.attachment=parseAttachment(item.attachment);
   for(const key of ['transcript','extractedText'] as const){
    const value=item[key];if(value==null)continue;
    if(typeof value!=='string' || value.length>100000)throw Error('转写或提取正文必须为文本，且最多 100,000 字符');
    message[key]=value;
   }
   return message;
  });
 } else {
  let current: Message | undefined;
  for (const line of text.replace(/\r/g, '').split('\n')) {
   const match = line.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T]\d{1,2}:\d{2}(?::\d{2})?)\s+(.+?)[：:]\s?(.*)$/);
   if (match) { current = {timestamp: match[1]!.replace(/\//g, '-'), sender: match[2]!.trim(), content: match[3]!}; rows.push(current); }
   else if (current) current.content += '\n' + line;
  }
 }
 if (!rows.length) throw new Error('没有识别到消息，请查看导入窗口中的格式示例');
 if (rows.length > 50000) throw new Error('单次最多导入 50,000 条消息');
 for (const m of rows) {
  const original = m.content;
  m.content = cleanMessageContent(original);
  if (!m.sender.trim() || m.sender.length > 200 || !m.content.trim() || m.content.length > 100000 || !Number.isFinite(new Date(m.timestamp).getTime())) throw new Error('消息需要有效的发送人、时间和内容；发送人最多 200 字，内容最多 100,000 字符');
  m.timestamp = new Date(m.timestamp).toISOString();
  if (m.content !== original && (m.type === 'text' || m.type === undefined) && /^\[(图片|语音|音频|文件)\]$/.test(m.content)) m.type = undefined;
  m.type=messageType(m);
 }
 return rows.sort((a,b) => new Date(a.timestamp).getTime()-new Date(b.timestamp).getTime());
}
function escapeRegExp(value: string): string {
 return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function participantNames(messages: Message[], extra?: Iterable<string>): string[] {
 const names = new Set<string>();
 const add = (value: string) => {
  const name = value.trim();
  if (name && name !== '未知发送人') names.add(name);
 };
 for (const message of messages) add(message.sender);
 if (extra) for (const name of extra) add(name);
 return [...names].sort((a, b) => b.length - a.length);
}
function labelStripper(names: string[]): (text: string) => string {
 const alt = names.map(escapeRegExp).join('|');
 const prefix = new RegExp('^(?:wxid_[\\w-]+' + (alt ? '|(?:' + alt + ')' : '') + ')\\s*[:：]\\s*');
 const mention = alt ? new RegExp('(?:@|＠)(?:' + alt + ')', 'g') : null;
 const quote = alt ? new RegExp('[「“"]\\s*(?:' + alt + ')\\s*[:：]', 'g') : null;
 return text => text.replace(prefix, '').replace(mention ?? /$^/g, ' ').replace(quote ?? /$^/g, ' ').replace(/[\[【]([^\[\]【】\n]{1,12})[\]】]/g, (all, inner: string) => EMOJI_STAMPS.has(inner) ? ' ' : all);
}
function isSystemNotice(text: string): boolean {
 const compact = text.replace(/\s+/g, '');
 if (!compact || compact.length > 80 || /[，,。！？；;]/.test(compact)) return false;
 return /^(?:[\u4e00-\u9fffA-Za-z0-9_]{0,40})?(?:邀请.+加入了?群聊|通过扫描.+二维码加入了?群聊|加入了?群聊|修改群名为.+|撤回了一条消息|拍了拍.+|你已添加了.+|以上是打招呼的内容|成为新群主|移出了群聊|开启了群聊邀请确认)$/.test(compact);
}
function keywordText(message: Message, stripLabels: (text: string) => string): string {
 let text = messageText(message);
 if (!text || isSystemNotice(text)) return '';
 text = stripLabels(text).trim();
 const compact = text.replace(/\s+/g, '');
 if (!compact || isEmojiStamp(compact) || isSystemOrCallStatus(compact)) return '';
 return text;
}
export function analyze(messages: Message[], knownSenders?: Iterable<string>) {
 const daily = new Map<string, number>(); const people = new Map<string, number>(); const hours = Array(24).fill(0) as number[]; const heat = Array.from({length:7},()=>Array(24).fill(0) as number[]); const words = new Map<string, number>();
 const types: Record<MessageType,number>={text:0,image:0,audio:0,file:0}; let audioSeconds=0,characters=0,derivedCharacters=0;
 const stop = new Set(['我们','你们','这个','那个','今天','什么','一个','就是','可以','不是','没有','真的','觉得','还是','已经','但是','然后','自己','一下','时候','现在','哈哈','好的']);
 const stripLabels = labelStripper(participantNames(messages, knownSenders));
 for (const m of messages) {
  const d = new Date(m.timestamp); const day = [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  daily.set(day,(daily.get(day)||0)+1); people.set(m.sender,(people.get(m.sender)||0)+1); hours[d.getHours()]!++; heat[(d.getDay()+6)%7]![d.getHours()]!++;
  const type=messageType(m);types[type]++;
  if(type==='audio')audioSeconds+=m.attachment?.duration||0;
  const visible=cleanMessageContent(m.content);const text=keywordText(m, stripLabels);characters+=type==='text'?visible.length:0;
  derivedCharacters+=(m.transcript?.length||0)+(m.extractedText?.length||0);
  for (const word of segmentWords(stripMarkup(text))) if (!stop.has(word) && !protocolTokens.has(word)) words.set(word,(words.get(word)||0)+1);
 }
 return {total:messages.length, days:daily.size, participants:[...people].sort((a,b)=>b[1]-a[1]),daily:[...daily].sort((a,b)=>a[0].localeCompare(b[0])),hours,heat,words:[...words].sort((a,b)=>b[1]-a[1]).slice(0,18),peak:hours.indexOf(Math.max(...hours)),characters,derivedCharacters,types,audioSeconds};
}
export function demoConversation(): Conversation {
 const messages: Message[]=[]; let seed=38; const rand=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
 const texts=['周末一起去看展吧，听说新展览很好看','今天的晚霞好漂亮，分享给你','咖啡店找到了，下次一起去','工作终于完成了，晚上吃什么','记得好好吃饭，早点休息呀','哈哈哈这个也太有趣了','旅行计划安排好了，一起去看海','谢谢你的陪伴，明天见','分享一首喜欢的音乐','周末骑车去公园，天气刚刚好'];
 for(let day=0;day<90;day++) { const count=18+Math.floor(rand()*65); for(let j=0;j<count;j++){ const d=new Date(2026,8,1+day,Math.floor(8+rand()*16),Math.floor(rand()*60)); messages.push({sender:rand()>.46?'我':'小满',timestamp:d.toISOString(),content:texts[Math.floor(rand()*texts.length)]!}); } }
 for(let i=0;i<messages.length;i+=61){
  const message=messages[i]!;const type=(['image','audio','file'] as const)[Math.floor(i/61)%3]!;
  message.type=type;message.content='['+typeLabels[type]+']';
  message.attachment=type==='image'?{name:'晚霞.jpg'}:type==='audio'?{name:'周末计划.mp3',duration:12}:{name:'旅行清单.txt'};
  if(type==='audio')message.transcript='周末一起去公园吧，记得带相机。';
  if(type==='file')message.extractedText='旅行清单：相机、雨伞、充电器。';
 }
 return {id:'demo',name:'我和小满',messages:messages.sort((a,b)=>a.timestamp.localeCompare(b.timestamp))};
}
