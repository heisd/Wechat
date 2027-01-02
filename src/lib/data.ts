import {countKeywords} from './segment';
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'file';
export type CallOutcome = 'connected' | 'interrupted' | 'answeredElsewhere' | 'rejected' | 'rejectedElsewhere' | 'declined' | 'cancelled' | 'cancelledByOther' | 'missed' | 'unanswered' | 'busy' | 'invite' | 'other';
export interface CallFact { outcome: CallOutcome; durationSeconds: number | null; roomId?: string; roomType?: 'voice' | 'video'; initiator?: 'me' | 'other' }
export interface Attachment { name?: string; path?: string; size?: number; mimeType?: string; duration?: number }
export interface Message { sender: string; timestamp: string; content: string; type?: MessageType; attachment?: Attachment; transcript?: string; extractedText?: string; call?: CallFact }
export interface Conversation { id: string; name: string; messages: Message[]; created_at?: string }
export const typeLabels: Record<MessageType, string> = {text:'文字', image:'图片', video:'视频', audio:'语音', file:'文件'};
const aliases: Record<string, MessageType> = {text:'text', image:'image', video:'video', audio:'audio', voice:'audio', file:'file', '文字':'text', '图片':'image', '视频':'video', '语音':'audio', '音频':'audio', '文件':'file', '1':'text', '3':'image', '34':'audio', '43':'video'};
export function messageType(message: Message): MessageType {
 if (message.type) return message.type;
 const match = message.content.trim().match(/^\[(图片|视频|语音|音频|文件)\](?:\s.*)?$/);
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
 outside = stripMarkup(outside).replace(/<\?xml\b[^>]*>/gi, ' ').replace(LEADING_LABEL, '').replace(/^(?:wxid_[\w-]+)\s*[:：]\s*/, '').replace(/\s+/g, ' ').trim();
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
 if (messageType(message) !== 'text' && /^\[(图片|视频|语音|音频|文件)\](?:\s.*)?$/.test(cleaned)) cleaned = '';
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
   const storedCall=parseStoredCall(item.call);
   if(storedCall) message.call=storedCall;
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
  const call = mergeCall(extractCall(original), m.call);
  if (call) m.call = call;
  else delete m.call;
  m.content = cleanMessageContent(original);
  if (!m.sender.trim() || m.sender.length > 200 || !m.content.trim() || m.content.length > 100000 || !Number.isFinite(new Date(m.timestamp).getTime())) throw new Error('消息需要有效的发送人、时间和内容；发送人最多 200 字，内容最多 100,000 字符');
  m.timestamp = new Date(m.timestamp).toISOString();
  if (m.content !== original && (m.type === 'text' || m.type === undefined) && /^\[(图片|视频|语音|音频|文件)\]$/.test(m.content)) m.type = undefined;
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
export function storyText(message:Message):string {
 if(message.call||messageType(message)!=='text')return '';
 const text=messageText(message).trim();
 if(text.length<4||text.length>120||isSystemNotice(text))return '';
 if(/https?:|www\.|wxid_|@|[<>]|^\[|^【|\d{7,}|^(?:哈|嗯|呵|嘿|哦|好的|收到|知道了|[！!。…])+$/iu.test(text))return '';
 return /[\p{L}]{2}/u.test(text)?text:'';
}
const CALL_OUTCOME_LIST = ['connected','interrupted','answeredElsewhere','rejected','rejectedElsewhere','declined','cancelled','cancelledByOther','missed','unanswered','busy','invite','other'] as const;
const CALL_OUTCOMES = new Set<string>(CALL_OUTCOME_LIST);
const COUNTED_OUTCOMES: CallOutcome[] = ['connected','interrupted','answeredElsewhere','rejected','rejectedElsewhere','declined','cancelled','cancelledByOther','missed','unanswered','busy','other'];
const CONNECTED_OUTCOMES = new Set<CallOutcome>(['connected','interrupted','answeredElsewhere']);
const OUTCOME_RANK: Record<CallOutcome, number> = {connected:50, interrupted:40, answeredElsewhere:30, rejected:20, rejectedElsewhere:20, declined:20, cancelled:20, cancelledByOther:20, missed:20, unanswered:20, busy:20, other:10, invite:0};
export const callOutcomeLabels: Record<CallOutcome, string> = {connected:'通话时长', interrupted:'通话中断', answeredElsewhere:'已在其它设备接听', rejected:'对方已拒绝', rejectedElsewhere:'已在其它设备拒绝', declined:'已拒绝', cancelled:'已取消', cancelledByOther:'对方已取消', missed:'对方无应答', unanswered:'未应答', busy:'忙线未接听', invite:'通话邀请', other:'其他结果'};
const RECALL_BODY = /^(?:你|"[^"\n]{1,80}"|“[^”\n]{1,80}”)\s*撤回了一条消息$/;
export function isRecallNotice(message: Message): boolean {
 const raw = message.content ?? '';
 if (/<revokemsg\b/i.test(raw) || /type\s*=\s*["']revokemsg["']/i.test(raw)) return true;
 const text = cleanMessageContent(raw).replace(/<\?xml\b[^>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
 if (/^\[撤回\](?:\s|$)/.test(text)) return true;
 const body = text.replace(/^(?:\[[^\]\n]{1,30}\]\s*)+/, '').trim();
 if (/^\[(?:系统消息|撤回)\]/.test(text) && /撤回了一条消息/.test(body) && body.length <= 80) return true;
 return RECALL_BODY.test(body);
}
function parseStoredCall(value: unknown): CallFact | undefined {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
 const item = value as Record<string, unknown>;
 if (typeof item.outcome !== 'string' || !CALL_OUTCOMES.has(item.outcome)) return undefined;
 const fact: CallFact = {outcome: item.outcome as CallOutcome, durationSeconds: null};
 if (typeof item.durationSeconds === 'number' && Number.isFinite(item.durationSeconds) && item.durationSeconds >= 0 && item.durationSeconds <= 7 * 24 * 3600) fact.durationSeconds = item.durationSeconds;
 if (typeof item.roomId === 'string') {
  const roomId = item.roomId.trim();
  if (roomId && roomId !== '0' && roomId.length <= 64 && /^[\w.-]+$/.test(roomId)) fact.roomId = roomId;
 }
 if (item.roomType === 'voice' || item.roomType === 'video') fact.roomType = item.roomType;
 if (item.initiator === 'me' || item.initiator === 'other') fact.initiator = item.initiator;
 return fact;
}
function mergeCall(extracted: CallFact | null, stored?: CallFact): CallFact | undefined {
 if (!extracted && !stored) return undefined;
 if (!extracted) return stored;
 if (!stored) return extracted;
 const merged: CallFact = {outcome: extracted.outcome === 'other' && stored.outcome !== 'other' ? stored.outcome : extracted.outcome, durationSeconds: extracted.durationSeconds ?? stored.durationSeconds};
 const roomId = extracted.roomId || stored.roomId;
 const roomType = extracted.roomType || stored.roomType;
 const initiator = extracted.initiator || stored.initiator;
 if (roomId) merged.roomId = roomId;
 if (roomType) merged.roomType = roomType;
 if (initiator) merged.initiator = initiator;
 return merged;
}
function callStatusText(content: string): string {
 const msg = tagText(content, 'msg');
 if (msg && /[\u4e00-\u9fff]/.test(msg)) return msg.trim();
 return cleanMessageContent(content).replace(/^(?:\[[^\]\n]{1,30}\]\s*)+/, '').trim();
}
function classifyCallStatus(status: string): {outcome: CallOutcome; initiator?: 'me' | 'other'} | null {
 const compact = status.replace(/\s+/g, '');
 if (!compact) return null;
 if (compact.includes('通话时长')) return {outcome:'connected'};
 if (compact.includes('通话中断')) return {outcome:'interrupted'};
 if (/已在其[它他]设备接听/.test(compact)) return {outcome:'answeredElsewhere'};
 if (/已在其[它他]设备拒绝/.test(compact)) return {outcome:'rejectedElsewhere'};
 if (compact.includes('对方已拒绝')) return {outcome:'rejected', initiator:'me'};
 if (compact.includes('对方已取消')) return {outcome:'cancelledByOther', initiator:'other'};
 if (compact.includes('对方无应答') || compact.includes('对方无响应')) return {outcome:'missed', initiator:'me'};
 if (compact.includes('忙线')) return {outcome:'busy'};
 if (compact.includes('未应答') || compact.includes('无应答')) return {outcome:'unanswered'};
 if (compact.includes('已拒绝')) return {outcome:'declined', initiator:'other'};
 if (compact.includes('已取消')) return {outcome:'cancelled', initiator:'me'};
 return null;
}
function clockSeconds(status: string): number | null {
 const match = status.match(/(?:通话时长|通话中断)\s*(\d{1,3}):(\d{2})(?::(\d{2}))?/);
 if (!match) return null;
 const hours = match[3] == null ? 0 : Number(match[1]);
 const minutes = match[3] == null ? Number(match[1]) : Number(match[2]);
 const seconds = match[3] == null ? Number(match[2]) : Number(match[3]);
 if ([hours, minutes, seconds].some(part => !Number.isInteger(part) || part < 0 || (part !== hours && part > 59))) return null;
 const total = hours * 3600 + minutes * 60 + seconds;
 return total <= 7 * 24 * 3600 ? total : null;
}
function roomIdOf(content: string): string | undefined {
 const roomId = (tagText(content, 'roomid') || content.match(/\broomid\s*=\s*"([^"]+)"/i)?.[1] || '').trim();
 return roomId && roomId !== '0' && roomId.length <= 64 && /^[\w.-]+$/.test(roomId) ? roomId : undefined;
}
function roomTypeOf(content: string): 'voice' | 'video' | undefined {
 const value = tagText(content, 'room_type') || tagText(content, 'roomtype');
 if (value === '0') return 'voice';
 if (value === '1') return 'video';
 return undefined;
}
function positiveXmlDuration(content: string): number | null {
 const value = Number(tagText(content, 'duration'));
 return Number.isFinite(value) && value > 0 && value <= 7 * 24 * 3600 ? value : null;
}
function finishCall(classified: {outcome: CallOutcome; initiator?: 'me' | 'other'}, raw: string, status: string): CallFact {
 const fact: CallFact = {outcome: classified.outcome, durationSeconds: null};
 if (classified.initiator) fact.initiator = classified.initiator;
 const roomId = roomIdOf(raw);
 const roomType = roomTypeOf(raw);
 if (roomId) fact.roomId = roomId;
 if (roomType) fact.roomType = roomType;
 if (classified.outcome === 'connected' || classified.outcome === 'interrupted') fact.durationSeconds = clockSeconds(status) ?? positiveXmlDuration(raw);
 return fact;
}
export function extractCall(content: string): CallFact | null {
 const raw = content.trim();
 if (!raw) return null;
 if (/<voipinvitemsg\b/i.test(raw) && !/<voipmsg\b/i.test(raw)) return {outcome:'invite', durationSeconds:null};
 if (!/<voipmsg\b/i.test(raw) && !/^\s*\[(?:音视频通话|通话)\]/.test(raw)) return null;
 const status = callStatusText(raw);
 const classified = classifyCallStatus(status);
 if (!classified) return /<voipmsg\b/i.test(raw) ? finishCall({outcome:'other'}, raw, status) : null;
 return finishCall(classified, raw, status);
}
export interface CallReport {
 total: number; connected: number; unconnected: number; invites: number; folded: number; resultRecords: number;
 outcomes: {outcome: CallOutcome; label: string; count: number; group: 'connected' | 'unconnected'}[];
 placedByMe: number; placedByOther: number; placerUnknown: number;
 durationCount: number; totalDuration: number; medianDuration: number | null; longestDuration: number | null;
 voice: number; video: number; roomUnknown: number;
}
export function formatCallDuration(seconds: number): string {
 const whole = Math.max(0, Math.round(seconds));
 const hours = Math.floor(whole / 3600), minutes = Math.floor((whole % 3600) / 60), secs = whole % 60;
 if (hours) return `${hours}小时${minutes}分${secs}秒`;
 if (minutes) return `${minutes}分${secs}秒`;
 return `${secs}秒`;
}
export function formatCallClock(seconds: number): string {
 const whole = Math.max(0, Math.round(seconds));
 return [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60].map(part => String(part).padStart(2, '0')).join(':');
}
function collapseCalls(group: CallFact[]): CallFact {
 const primary = group.reduce((best, fact) => OUTCOME_RANK[fact.outcome] >= OUTCOME_RANK[best.outcome] ? fact : best);
 const durations = group.map(fact => fact.durationSeconds).filter((value): value is number => value != null);
 const collapsed: CallFact = {outcome: primary.outcome, durationSeconds: durations.length ? Math.max(...durations) : null};
 const roomType = primary.roomType ?? group.find(fact => fact.roomType)?.roomType;
 const initiator = group.find(fact => fact.initiator)?.initiator;
 if (roomType) collapsed.roomType = roomType;
 if (initiator) collapsed.initiator = initiator;
 return collapsed;
}
export function analyzeCalls(messages: Message[]): CallReport {
 const groups = new Map<string, CallFact[]>();
 let invites = 0, resultRecords = 0;
 messages.forEach((message, index) => {
  if (isRecallNotice(message)) return;
  const fact = mergeCall(extractCall(message.content), message.call);
  if (!fact) return;
  if (fact.outcome === 'invite') { invites += 1; return; }
  resultRecords += 1;
  const key = fact.roomId ? 'room:' + fact.roomId : 'row:' + index;
  const group = groups.get(key);
  if (group) group.push(fact);
  else groups.set(key, [fact]);
 });
 const calls = [...groups.values()].map(collapseCalls);
 const counts = new Map<CallOutcome, number>();
 for (const call of calls) counts.set(call.outcome, (counts.get(call.outcome) ?? 0) + 1);
 const durations = calls.map(call => call.durationSeconds).filter((value): value is number => value != null).sort((a, b) => a - b);
 const middle = Math.floor(durations.length / 2);
 const median = !durations.length ? null : durations.length % 2 ? durations[middle]! : (durations[middle - 1]! + durations[middle]!) / 2;
 let voice = 0, video = 0, roomUnknown = 0, placedByMe = 0, placedByOther = 0, placerUnknown = 0, connected = 0;
 for (const call of calls) {
  if (CONNECTED_OUTCOMES.has(call.outcome)) connected += 1;
  if (call.roomType === 'voice') voice += 1;
  else if (call.roomType === 'video') video += 1;
  else roomUnknown += 1;
  if (call.initiator === 'me') placedByMe += 1;
  else if (call.initiator === 'other') placedByOther += 1;
  else placerUnknown += 1;
 }
 return {
  total: calls.length, connected, unconnected: calls.length - connected, invites, folded: resultRecords - calls.length, resultRecords,
  outcomes: COUNTED_OUTCOMES.filter(outcome => counts.get(outcome)).map(outcome => ({outcome, label: callOutcomeLabels[outcome], count: counts.get(outcome)!, group: CONNECTED_OUTCOMES.has(outcome) ? 'connected' as const : 'unconnected' as const})),
  placedByMe, placedByOther, placerUnknown, durationCount: durations.length, totalDuration: durations.reduce((sum, value) => sum + value, 0), medianDuration: median, longestDuration: durations.at(-1) ?? null, voice, video, roomUnknown,
 };
}
export function analyze(messages: Message[], knownSenders?: Iterable<string>) {
 const visible = messages.filter(message => !isRecallNotice(message));
 const daily = new Map<string, number>(); const people = new Map<string, number>(); const hours = Array(24).fill(0) as number[]; const heat = Array.from({length:7},()=>Array(24).fill(0) as number[]); const keywordTexts: string[] = [];
 const types: Record<MessageType,number>={text:0,image:0,video:0,audio:0,file:0}; let audioSeconds=0,videoSeconds=0,characters=0,derivedCharacters=0;
 const names=participantNames(visible, knownSenders);
 const stripLabels=labelStripper(names);
 for (const m of visible) {
  const d = new Date(m.timestamp); const day = [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  daily.set(day,(daily.get(day)||0)+1); people.set(m.sender,(people.get(m.sender)||0)+1); hours[d.getHours()]!++; heat[(d.getDay()+6)%7]![d.getHours()]!++;
  const type=messageType(m);types[type]++;
  if(type==='audio')audioSeconds+=m.attachment?.duration||0;
  if(type==='video')videoSeconds+=m.attachment?.duration||0;
  const shownText=cleanMessageContent(m.content);const text=keywordText(m, stripLabels);characters+=type==='text'?shownText.length:0;
  derivedCharacters+=(m.transcript?.length||0)+(m.extractedText?.length||0);
  if (text) keywordTexts.push(stripMarkup(text));
 }
 const words = countKeywords(keywordTexts, names, protocolTokens);
 return {total:visible.length, days:daily.size, participants:[...people].sort((a,b)=>b[1]-a[1]),daily:[...daily].sort((a,b)=>a[0].localeCompare(b[0])),hours,heat,words:[...words].sort((a,b)=>b[1]-a[1]).slice(0,18),peak:hours.indexOf(Math.max(...hours)),characters,derivedCharacters,types,audioSeconds,videoSeconds};
}
export function demoConversation(): Conversation {
 const messages: Message[]=[]; let seed=38; const rand=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
 const texts=['周末一起去看展吧，听说新展览很好看','今天的晚霞好漂亮，分享给你','咖啡店找到了，下次一起去','工作终于完成了，晚上吃什么','记得好好吃饭，早点休息呀','哈哈哈这个也太有趣了','旅行计划安排好了，一起去看海','谢谢你的陪伴，明天见','分享一首喜欢的音乐','周末骑车去公园，天气刚刚好'];
 for(let day=0;day<90;day++) { const count=18+Math.floor(rand()*65); for(let j=0;j<count;j++){ const d=new Date(2026,8,1+day,Math.floor(8+rand()*16),Math.floor(rand()*60)); messages.push({sender:rand()>.46?'我':'小满',timestamp:d.toISOString(),content:texts[Math.floor(rand()*texts.length)]!}); } }
 for(let i=0;i<messages.length;i+=61){
  const message=messages[i]!;const type=(['image','video','audio','file'] as const)[Math.floor(i/61)%4]!;
  message.type=type;message.content='['+typeLabels[type]+']';
  message.attachment=type==='image'?{name:'晚霞.jpg'}:type==='video'?{name:'日落骑行.mp4',duration:3,mimeType:'video/mp4'}:type==='audio'?{name:'周末计划.mp3',duration:3}:{name:'旅行清单.txt'};
  if(type==='audio')message.transcript='周末一起去公园吧，记得带相机。';
  if(type==='file')message.extractedText='旅行清单：相机、雨伞、充电器。';
 }
 // Keep image, video and voice previews on the first screen, even after chronological sorting.
 const first=Math.min(...messages.map(row=>Date.parse(row.timestamp)));
 for(const [index,type] of ['image','video','audio'].entries()){
  const sample=messages.find(row=>row.type===type)!;
  sample.timestamp=new Date(first-3000+index*1000).toISOString();
 }
 messages.push(
  {sender:'我',timestamp:new Date(2026,10,26,19,12).toISOString(),content:'[音视频通话] 通话时长 08:36',
   call:{roomType:'voice',initiator:'me',outcome:'connected',durationSeconds:516}},
  {sender:'小满',timestamp:new Date(2026,10,28,18,25).toISOString(),content:'[音视频通话] 通话时长 16:20',
   call:{roomType:'video',initiator:'other',outcome:'connected',durationSeconds:980}},
  {sender:'我',timestamp:new Date(2026,10,28,18,50).toISOString(),content:'湖边的晚霞把整片水面染成了金色'},
  {sender:'小满',timestamp:new Date(2026,10,26,19,25).toISOString(),content:'下班路上给你带了刚出炉的栗子蛋糕'},
  {sender:'我',timestamp:new Date(2026,10,23,15,30).toISOString(),content:'今天终于一起骑到了山顶'}
 );
 return {id:'demo',name:'我和小满',messages:messages.sort((a,b)=>a.timestamp.localeCompare(b.timestamp))};
}
