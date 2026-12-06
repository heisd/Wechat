export interface Message { sender: string; timestamp: string; content: string }
export interface Conversation { id: string; name: string; messages: Message[]; created_at?: string }
export function parseRecords(text: string, filename: string): Message[] {
 let rows: Message[] = [];
 if (filename.toLowerCase().endsWith('.json')) {
  const data = JSON.parse(text.replace(/^\uFEFF/, "")); const source = Array.isArray(data) ? data : data?.messages;
  if (!Array.isArray(source)) throw new Error('JSON 需要是消息数组，或包含 messages 数组的对象');
  rows = source.map((m: unknown) => {
   if (!m || typeof m !== 'object') throw new Error('消息必须为对象');
   const item = m as Record<string, unknown>;
   const sender = item.sender ?? item.name, timestamp = item.timestamp ?? item.time, content = item.content ?? item.text;
   if (typeof sender !== 'string' || typeof timestamp !== 'string' || typeof content !== 'string') throw new Error('sender、timestamp、content 必须是文本');
   return {sender:sender.trim(),timestamp,content};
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
  if (!m.sender.trim() || m.sender.length > 200 || !m.content.trim() || m.content.length > 100000 || !Number.isFinite(new Date(m.timestamp).getTime())) throw new Error('消息需要有效的发送人、时间和内容；发送人最多 200 字，内容最多 100,000 字符');
  m.timestamp = new Date(m.timestamp).toISOString();
 }
 return rows.sort((a,b) => new Date(a.timestamp).getTime()-new Date(b.timestamp).getTime());
}
export function analyze(messages: Message[]) {
 const daily = new Map<string, number>(); const people = new Map<string, number>(); const hours = Array(24).fill(0) as number[]; const heat = Array.from({length:7},()=>Array(24).fill(0) as number[]); const words = new Map<string, number>();
 const stop = new Set(['我们','你们','这个','那个','今天','什么','一个','就是','可以','不是','没有','真的','觉得','还是','已经','但是','然后','自己','一下','时候','现在','哈哈','好的']);
 for (const m of messages) {
  const d = new Date(m.timestamp); const day = [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  daily.set(day,(daily.get(day)||0)+1); people.set(m.sender,(people.get(m.sender)||0)+1); hours[d.getHours()]!++; heat[(d.getDay()+6)%7]![d.getHours()]!++;
  const tokens = [...m.content.matchAll(/[a-zA-Z]{3,}|[\u4e00-\u9fa5]{2,}/g)].flatMap(m => {
   if (!/[\u4e00-\u9fa5]/.test(m[0])) return [m[0].toLowerCase()];
   // Chinese bigrams provide a deterministic baseline without external NLP services.
   return Array.from({length:m[0].length-1},(_,i)=>m[0].slice(i,i+2));
  });
  for (const word of tokens) if (!stop.has(word)) words.set(word,(words.get(word)||0)+1);
 }
 return {total:messages.length, days:daily.size, participants:[...people].sort((a,b)=>b[1]-a[1]),daily:[...daily].sort((a,b)=>a[0].localeCompare(b[0])),hours,heat,words:[...words].sort((a,b)=>b[1]-a[1]).slice(0,18),peak:hours.indexOf(Math.max(...hours)),characters:messages.reduce((n,m)=>n+m.content.length,0)};
}
export function demoConversation(): Conversation {
 const messages: Message[]=[]; let seed=38; const rand=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
 const texts=['周末一起去看展吧，听说新展览很好看','今天的晚霞好漂亮，分享给你','咖啡店找到了，下次一起去','工作终于完成了，晚上吃什么','记得好好吃饭，早点休息呀','哈哈哈这个也太有趣了','旅行计划安排好了，一起去看海','谢谢你的陪伴，明天见','分享一首喜欢的音乐','周末骑车去公园，天气刚刚好'];
 for(let day=0;day<90;day++) { const count=18+Math.floor(rand()*65); for(let j=0;j<count;j++){ const d=new Date(2026,8,1+day,Math.floor(8+rand()*16),Math.floor(rand()*60)); messages.push({sender:rand()>.46?'我':'小满',timestamp:d.toISOString(),content:texts[Math.floor(rand()*texts.length)]!}); } }
 return {id:'demo',name:'我和小满',messages:messages.sort((a,b)=>a.timestamp.localeCompare(b.timestamp))};
}