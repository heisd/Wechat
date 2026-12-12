// Chat words for maximum matching. Unknown characters stay together instead of
// being sliced into overlapping pairs; single-character function words split off.
const WORDS = `
周末 今天 明天 昨天 晚上 早上 中午 下午 最近 每天 小时 分钟 以后 之前 刚才 刚刚 马上 现在 时候
一起 什么 怎么 为什么 可以 没有 不是 就是 还是 已经 觉得 知道 真的 好的 谢谢 不客气 对不起 没关系
加油 辛苦 注意 记得 忘记 完成 开始 结束 计划 安排 准备 需要 希望 应该 可能 一定 终于 然后 但是 哈哈
因为 所以 如果 虽然 而且 或者 自己 一下 我们 你们 他们 这个 那个 一个 这里 那里 这样 那样
吃饭 睡觉 工作 学习 见面 出发 回来 出去 回家 上班 下班 加班 休息 运动 跑步 骑车 走路 开车 坐车
旅行 旅游 看展 展览 看电影 听音乐 唱歌 跳舞 拍照 分享 发送 收到 回复 开会 打电话 视频
咖啡 咖啡店 奶茶 早餐 午餐 晚餐 好吃 好喝 很好喝 很好看 好好吃 晚霞 漂亮 好看 可爱 有趣 无聊 吃瓜 旺柴 擦汗
开心 高兴 难过 生气 喜欢 想你 朋友 家人 爸爸 妈妈 孩子 同事 老板 公司 学校 家里 外面 路上 海边
公园 天气 音乐 陪伴 看海 旅行计划 听说 下次 找到 好好 早点 明天见 晚安 早安 再见
雨伞 充电器 清单 相机 接听 其它 其他 设备 对方 取消 拒绝 时长 通话
`.split(/\s+/).filter(Boolean);
const SINGLES = new Set('吃看说听想爱笑喝玩买走睡'.split(''));
const FUNCTION_SINGLES = '的了吧吗呢啊呀哦嗯我你他她它在是有就也都还很太不没要会能把被给和这那个着过得地到来去';
const dict = new Set<string>(WORDS);
for (const char of SINGLES) dict.add(char);
for (const char of FUNCTION_SINGLES) dict.add(char);
const MAX = 8;

function matchAt(text: string, index: number, forward: boolean): number {
 const room = forward ? text.length - index : index;
 const limit = Math.min(MAX, room);
 for (let size = limit; size > 1; size--) {
  const slice = forward ? text.slice(index, index + size) : text.slice(index - size, index);
  if (dict.has(slice)) return size;
 }
 return 1;
}
function scan(text: string, forward: boolean): string[] {
 const out: string[] = [];
 let index = forward ? 0 : text.length;
 while (forward ? index < text.length : index > 0) {
  const size = matchAt(text, index, forward);
  const start = forward ? index : index - size;
  out.push(text.slice(start, start + size));
  index += forward ? size : -size;
 }
 return forward ? out : out.reverse();
}
function mergeUnknown(tokens: string[]): string[] {
 const out: string[] = [];
 let pending = '';
 const flush = () => { if (pending) { out.push(pending); pending = ''; } };
 for (const token of tokens) {
  if (token.length === 1 && !dict.has(token)) pending += token;
  else { flush(); out.push(token); }
 }
 flush();
 return out;
}
function score(tokens: string[]): number {
 let singles = 0, weight = 0;
 for (const token of tokens) {
  if (token.length === 1) singles++;
  weight += token.length * token.length;
 }
 return singles * 100 - weight;
}
export function segmentChinese(text: string): string[] {
 const left = mergeUnknown(scan(text, true));
 const right = mergeUnknown(scan(text, false));
 return score(left) <= score(right) ? left : right;
}
const unicodeSegmenter = typeof Intl.Segmenter === 'function'
 ? new Intl.Segmenter('zh', {granularity:'word'})
 : undefined;

const noise = new Set(`
我们 你们 他们 这个 那个 什么 怎么 为什么 一个 就是 可以 不是 没有 真的 觉得 还是 已经 但是 然后 自己 一下 时候
一起 一起去 分享给 这样 那样 你的 我的 他的 她的 我想
好的 好呀 好吧 哈哈 嘿嘿 嗯嗯 哦哦 收到 知道了 好的好的 好好好 行行行
the and for are was were you your that this with from have has had not but can will would just about
`.split(/\s+/).filter(Boolean));
const identifierNoise = /https?:\/\/[!-~]+|www\.[!-~]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bwxid_[a-z0-9_-]+/gi;
const tokenPattern = /[a-z0-9]+(?:[-+#][a-z0-9]*)*|\p{Script=Han}+/giu;
const reaction = /^(?:[哈嘿呵嗯哦喔啊呀呃唉哇诶欸嘻嘤]|[hH]){2,}$/u;

type Splitter = (value: string) => string[];
function chineseWords(text: string): string[] {
 if (!text) return [];
 if (!unicodeSegmenter) return segmentChinese(text);
 return Array.from(unicodeSegmenter.segment(text), item => item.segment);
}

// Count short, punctuation-delimited Han runs before filtering individual words.
// Only repeated runs become phrases. Each occurrence then casts one vote.
function runs(text: string) {
 return text.normalize('NFKC').toLowerCase().replace(identifierNoise, ' ').matchAll(tokenPattern);
}

export function countKeywords(texts: string[], knownNames: string[], excluded: Set<string>, split: Splitter = chineseWords) {
 const occurrences = new Map<string, number>();
 for (const text of texts) {
  for (const [run] of runs(text)) {
   occurrences.set(run, (occurrences.get(run) ?? 0) + 1);
  }
 }
 const counts = new Map<string, number>();
 const add = (word: string, count: number) => {
  if (word.length > 1 && word.length <= 30 && !noise.has(word) && !reaction.test(word) && !excluded.has(word))
   counts.set(word, (counts.get(word) ?? 0) + count);
 };

 const names = new Map<string, string[]>();
 for (const name of new Set(knownNames)) {
  if (!/^\p{Script=Han}{2,12}$/u.test(name)) continue;
  const bucket = names.get(name[0]!) ?? [];
  bucket.push(name);
  names.set(name[0]!, bucket);
 }
 for (const bucket of names.values()) bucket.sort((a,b) => b.length-a.length);

 const clauses = new Map<string, number>();
 for (const [run, count] of occurrences) {
  if (/^[a-z0-9]/.test(run)) {
   if (/[a-z]/.test(run) && (run.length >= 3 || /[0-9+#]/.test(run))) add(run, count);
   continue;
  }
  // Strip unambiguous conversational particles, preserving questions and negation.
  const last = /[呀啊啦吧]$/u.test(run) ? split(run).pop() : undefined;
  const clause = last && /^[呀啊啦吧]$/u.test(last) ? run.slice(0, -1) : run;
  if (noise.has(run)) continue;
  if (!clause || noise.has(clause) || reaction.test(clause)) continue;
  clauses.set(clause, (clauses.get(clause) ?? 0) + count);
 }
 // Require support from different long clauses before joining adjacent words.
 // Short repeated clauses already have their own exact count.
 const support = new Map<string,number>();
 function candidate(left:string,right?:string) {
  if(!right || left.length<2 || right.length<2 || left.length+right.length>10) return;
  if(noise.has(right) || (noise.has(left) && left!=='一起')) return;
  if(reaction.test(left) || reaction.test(right)) return;
  return left+right;
 }
 for(const clause of clauses.keys()){
  if(clause.length<=10) continue;
  const parts=split(clause);
  const seen=new Set<string>();
  for(let i=0;i<parts.length-1;i++){
   const phrase=candidate(parts[i],parts[i+1]);
   if(phrase) seen.add(phrase);
  }
  for(const phrase of seen) support.set(phrase,(support.get(phrase)??0)+1);
 }
 for (const [clause, count] of clauses) {
  if (count >= 2 && clause.length >= 2 && clause.length <= 10) {
   add(clause, count);
   continue;
  }
  const addWords = (span: string) => {
   const parts = split(span);
   for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const next = parts[i+1];
    const phrase = clause.length>10 && candidate(part,next);
    if(phrase && (support.get(phrase)??0)>=3){
     add(phrase,count);
     i++;
     continue;
    }
    // ICU sometimes splits a monosyllabic action and object into two singles.
    if (part.length === 1 && next?.length === 1 && dict.has(part + next)) {
     add(part + next, count);
     i++;
    } else add(part, count);
   }
  };
  let start = 0;
  for (let i = 0; i < clause.length;) {
   const name = names.get(clause[i]!)?.find(value => clause.startsWith(value, i));
   if (!name) { i++; continue; }
   addWords(clause.slice(start, i));
   add(name, count);
   i += name.length;
   start = i;
  }
  addWords(clause.slice(start));
 }
 return counts;
}
