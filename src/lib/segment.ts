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

// Protect genuine chat phrases or product terms whose parts are often split by ICU.
// Do not generate adjacent-character guesses or attempt automatic synonym merging.
const chatPhrases = `看展览 看展 吃瓜 吃饭 看电影 听音乐 看海 喝咖啡 喝奶茶 珍珠奶茶 咖啡店
旅行计划 机器人 机器视觉 自然语言处理 人工智能 校园科技节 机器人课程
早上好 晚上好 辛苦了 刚刚好 很好喝 很好看 想你 一起去 骑车去`.split(/\s+/).filter(Boolean);
const canonicalTerms = new Map([['看展览','看展'],['骑车去','骑车'],['喝咖啡','咖啡'],['喝奶茶','奶茶'],['很好喝','好喝'],['很好看','好看']]);
const noise = new Set(`
我们 你们 他们 这个 那个 今天 什么 怎么 为什么 一个 就是 可以 不是 没有 真的 觉得 还是 已经 但是 然后 自己 一下 时候 现在
一起 一起去 一起看 分享 分享给 刚刚 刚才 刚刚好 听说 记得 终于 好好 好了 很好 好看 好喝 好漂亮 有趣 太有趣 早点 这样 那样 这次 那次
你好 您好 早上好 晚上好 好的 好呀 好吧 哈哈 哈哈哈 嘿嘿 嗯嗯 哦哦 收到 知道 知道了 辛苦了 不客气 没关系 对不起 谢谢 你的 我的 他的 她的 我想 找到 下次 漂亮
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

export function createKeywordSegmenter(knownNames: string[] = [], split: Splitter = chineseWords): Splitter {
 // Treat a multi-character participant name typed as part of a message as one term.
 // Sender labels and mentions have already been cleaned by the caller.
 const protectedTerms = [...new Set([...chatPhrases, ...knownNames.map(name=>name.normalize('NFKC')).filter(name=>/^\p{Script=Han}{2,12}$/u.test(name))])];
 const byFirst = new Map<string, string[]>();
 for (const term of protectedTerms) {
  const key=term[0]!;
  const bucket=byFirst.get(key) ?? [];
  bucket.push(term);
  byFirst.set(key,bucket);
 }
 for(const bucket of byFirst.values()) bucket.sort((a,b)=>b.length-a.length);
 return text => {
  const out: string[] = [];
  const add = (source: string) => {
   const word=canonicalTerms.get(source) ?? source;
   if (word.length > 1 && word.length <= 30 && !noise.has(word) && !reaction.test(word)) out.push(word);
  };
  for (const match of text.normalize('NFKC').toLowerCase().replace(identifierNoise,' ').matchAll(tokenPattern)) {
   const token=match[0];
   if (/^[a-z0-9]/.test(token)) {
    if (/[a-z]/.test(token) && (token.length >= 3 || /[0-9+#]/.test(token))) add(token);
    continue;
   }
   let start=0;
   for(let i=0;i<token.length;){
    const term=byFirst.get(token[i]!)?.find(candidate=>token.startsWith(candidate,i));
    if(!term){i++;continue;}
    for(const word of split(token.slice(start,i))) add(word);
    add(term);
    i+=term.length;
    start=i;
   }
   for(const word of split(token.slice(start))) add(word);
  }
  return out;
 };
}
