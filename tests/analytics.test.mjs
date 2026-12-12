import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const compilerOptions={compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}};
const segmentUrl='data:text/javascript;base64,'+Buffer.from(ts.transpileModule(fs.readFileSync(new URL('../src/lib/segment.ts',import.meta.url),'utf8'),compilerOptions).outputText).toString('base64');
const source=ts.transpileModule(fs.readFileSync(new URL('../src/lib/data.ts',import.meta.url),'utf8'),compilerOptions).outputText.replace("from './segment'",'from '+JSON.stringify(segmentUrl));
const dataUrl='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const {parseRecords,analyze,demoConversation,messageType,searchableText,isRecallNotice,analyzeCalls,formatCallDuration,formatCallClock}=await import(dataUrl);
const mediaSource=ts.transpileModule(fs.readFileSync(new URL('../src/lib/media.ts',import.meta.url),'utf8'),compilerOptions).outputText.replace("from './data'",'from '+JSON.stringify(dataUrl));
const {createLocalAssets,findLocalAsset,releaseLocalAssets,previewKind,mediaFileName,mediaHint,formatDuration}=await import('data:text/javascript;base64,'+Buffer.from(mediaSource).toString('base64'));
test('JSON aliases, sorting and timezone normalization',()=>{const records=parseRecords(JSON.stringify([{name:'小满',time:'2026-11-01T12:00:00+08:00',text:'你好'},{sender:'我',timestamp:'2026-11-01T10:00:00+08:00',content:'周末见'}]),'chat.json');assert.equal(records[0].sender,'我');assert.equal(records[0].timestamp,'2026-11-01T02:00:00.000Z');});
test('TXT multiline and Chinese colon',()=>{const r=parseRecords('2026-11-01 10:00:00 我: 第一行\n第二行\n2026-11-01 10:01:00 小满：收到','chat.txt');assert.equal(r.length,2);assert.equal(r[0].content,'第一行\n第二行');});
test('reject malformed, empty and invalid date records',()=>{for(const input of ['null','[]','[null]','[{"sender":"a","timestamp":"bad","content":"b"}]','[{"sender":"a","timestamp":"2026-11-01","content":{}}]'])assert.throws(()=>parseRecords(input,'chat.json'));});
test('counts, heatmap, participant shares and Unicode remain consistent',()=>{const r=parseRecords(JSON.stringify([{sender:'我',timestamp:'2026-11-01T10:00:00+08:00',content:'咖啡'},{sender:'小满',timestamp:'2026-11-01T11:00:00+08:00',content:'咖啡见'},{sender:'我',timestamp:'2026-11-02T10:00:00+08:00',content:'周末见'}]),'x.json');const a=analyze(r);assert.equal(a.total,3);assert.equal(a.days,2);assert.equal(a.characters,8);assert.equal(a.participants[0][1],2);assert.equal(a.heat.flat().reduce((a,b)=>a+b,0),3);assert.equal(a.hours.reduce((a,b)=>a+b,0),3);assert.equal(a.words.find(w=>w[0]==='咖啡')[1],2);});
test('demo is deterministic and empty analytics is safe',()=>{assert.deepEqual(demoConversation(),demoConversation());assert.equal(analyze([]).total,0);assert.equal(analyze([]).peak,0);});

const base={sender:'我',timestamp:'2026-11-01T10:00:00+08:00'};
test('multimedia import preserves metadata and includes transcript/body in search and keywords',()=>{
 const records=parseRecords(JSON.stringify([
  {...base,content:'周末见'},
  {...base,type:'image',attachment:{name:'晚霞.jpg',path:'media\\晚霞.jpg'},extractedText:'公园'},
  {...base,type:'voice',attachment:{name:'招呼.mp3',duration:12.5,size:1024},transcript:'公园见'},
  {...base,type:'file',content:'',attachment:{name:'清单.txt'},extractedText:'旅行清单'},
 ]),'chat.json');
 assert.deepEqual(records.map(messageType),['text','image','audio','file']);
 assert.equal(records[1].attachment.path,'media/晚霞.jpg');
 const a=analyze(records);assert.deepEqual(a.types,{text:1,image:1,audio:1,file:1});assert.equal(a.total,4);assert.equal(a.characters,3);assert.equal(a.derivedCharacters,9);assert.equal(a.audioSeconds,12.5);
 assert.equal(a.words.find(w=>w[0]==='公园')[1],2);
 for(const excluded of ['图片','语音','文件','晚霞'])assert.equal(a.words.some(w=>w[0]===excluded),false);
 assert.ok(searchableText(records[2]).includes('公园见'));assert.ok(searchableText(records[3]).includes('清单.txt'));
});
test('legacy TXT placeholders classify messages without classifying ordinary sentences',()=>{
 const records=parseRecords('2026-11-01 10:00:00 我: [图片]\n2026-11-01 10:01:00 我: [语音]\n2026-11-01 10:02:00 我: [文件] 清单.txt\n2026-11-01 10:03:00 我: 我发了一张[图片]','chat.txt');
 assert.deepEqual(records.map(messageType),['image','audio','file','text']);assert.equal(analyze(records).types.image,1);
});
test('cloud JSON with nullable optional fields remains importable',()=>{
 const [message]=parseRecords(JSON.stringify([{...base,type:'audio',content:'[语音]',attachment:{path:'media/招呼.mp3',name:null,size:null,mimeType:null,duration:2},transcript:null,extractedText:null}]),'cloud.json');
 assert.deepEqual(message.attachment,{path:'media/招呼.mp3',duration:2});
 assert.equal(parseRecords(JSON.stringify([{...base,msgType:3}]),'chat.json')[0].type,'image');
});
test('rejects unsupported types, unsafe paths and invalid multimedia metadata',()=>{
 for(const extra of [{type:'video'},{type:'constructor'},{type:'__proto__'},{attachment:{path:'../secret.txt'}},{attachment:{path:'https://example.com/a.jpg'}},{attachment:{path:'C:\\chat\\a.jpg'}},{attachment:{size:-1}},{attachment:{size:0.1}},{attachment:{duration:'12'}},{attachment:[]},{transcript:{}},{extractedText:'x'.repeat(100001)}])assert.throws(()=>parseRecords(JSON.stringify([{...base,content:'hi',...extra}]),'chat.json'));
});
function localFile(path,type='text/plain'){
 const file=new File(['fixture'],path.split('/').at(-1),{type});Object.defineProperty(file,'webkitRelativePath',{value:path});return file;
}
test('local attachments match exact paths, folder roots and unique names; ambiguous names stay missing',()=>{
 const files=[localFile('export/media/a.jpg','image/jpeg'),localFile('export/media/b.mp3','audio/mpeg'),localFile('export/one/同名.txt'),localFile('export/two/同名.txt'),localFile('export/drawing.svg','image/svg+xml')];
 const assets=createLocalAssets(files);
 const find=attachment=>findLocalAsset({...base,content:'[文件]',attachment},assets);
 try{
  assert.equal(find({path:'media/a.jpg'}).file,files[0]);assert.equal(find({path:'export/media/a.jpg'}).file,files[0]);assert.equal(find({name:'b.mp3'}).file,files[1]);
  assert.equal(find({name:'同名.txt'}),undefined);assert.equal(find({path:'wrong/a.jpg'}),undefined);assert.equal(find({path:'https://example.com/a.jpg'}),undefined);assert.equal(find({name:'missing.txt'}),undefined);
  assert.equal(previewKind(find({name:'a.jpg'})),'image');assert.equal(previewKind(find({name:'b.mp3'})),'audio');assert.equal(previewKind(find({name:'drawing.svg'})),undefined);
 }finally{releaseLocalAssets(assets);}
});
test('local attachment limits and duplicate paths fail before replacing current selection',()=>{
 assert.throws(()=>createLocalAssets([localFile('same.txt'),localFile('same.txt')]));
 const large=localFile('large.txt');Object.defineProperty(large,'size',{value:51*1024*1024});assert.throws(()=>createLocalAssets([large]));
 const chunk=localFile('part.txt');Object.defineProperty(chunk,'size',{value:50*1024*1024});assert.throws(()=>createLocalAssets(Array(5).fill(chunk)));assert.throws(()=>createLocalAssets(Array(1001).fill(localFile('a.txt'))));
});
test('wechat protocol payloads become placeholders and stay out of the word cloud',()=>{
 const emoji='[动画表情] <msg><emoji fromusername="wxid_a" tousername="wxid_b" type="2" idbuffer="media_0" md5="6794b656ca1341ff9095d454d3215b79" cdnurl="http://wxapp.tc.qq.com/a?x=1&amp;y=2" aeskey="secret" filekey="file" productid=""></emoji></msg>';
 const voip='<msg><voipmsg type="VoIPBubbleMsg"><VoIPBubbleMsg><msg><![CDATA[通话时长 00:12]]></msg><room_type>0</room_type><red_dot>0</red_dot><inviteid>1</inviteid><memberid>2</memberid><roomid>9</roomid><roomkey>8</roomkey><duration>12</duration><timestamp>6</timestamp><identity>me</identity><business>1</business><caller>wxid_a</caller></VoIPBubbleMsg></voipmsg></msg>';
 const image='wxid_friend:\n<msg><img md5="abc" aeskey="k" cdnurl="http://example.com/a&amp;b"/></msg>';
 const voice='<msg><voicemsg voicelength="1000" aeskey="k" voiceformat="4" length="20"/></msg>';
 const video='<msg><videomsg playlength="3" aeskey="k" length="10" cdnvideourl="http://example.com/v"/></msg>';
 const link='<msg><appmsg><type>5</type><title>旅行计划</title><des>一起去看海</des></appmsg></msg>';
 const records=parseRecords(JSON.stringify([
  {...base,content:emoji},
  {...base,content:voip},
  {...base,content:image},
  {...base,content:voice},
  {...base,content:video},
  {...base,content:link},
  {...base,content:'周末一起去看展'},
  {...base,content:'今天的 <b>咖啡</b> 很好喝'},
 ]),'chat.json');
 assert.equal(records[0].content,'[动画表情]');
 assert.equal(records[0].type,'text');
 assert.equal(records[1].content.includes('<'),false);
 assert.match(records[1].content,/^\[音视频通话\]/);
 assert.equal(records[1].content.includes('inviteid'),false);
 assert.equal(records[1].content.includes('通话时长'),true);
 assert.equal(records[2].content,'[图片]');
 assert.equal(records[2].type,'image');
 assert.equal(records[3].content,'[语音]');
 assert.equal(records[3].type,'audio');
 assert.equal(records[4].content,'[视频]');
 assert.equal(records[4].type,'text');
 assert.equal(records[5].content.includes('<'),false);
 assert.equal(records[5].content.includes('旅行计划'),true);
 assert.equal(records[5].content.includes('一起去看海'),true);
 assert.equal(records[6].content,'周末一起去看展');
 assert.equal(records[7].content,'今天的 <b>咖啡</b> 很好喝');
 const cloud=analyze(records);
 for (const junk of ['type','msg','inviteid','memberid','voipbubblemsg','amp','roomid','duration','voipmsg','cdata','roomkey','timestamp','identity','business','caller','aeskey','cdnurl','md5','voicemsg','emoji','filekey','red','dot','room']) assert.equal(cloud.words.some(word=>word[0]===junk),false,junk);
 assert.equal(cloud.words.some(word=>word[0]==='咖啡'),true);
 assert.equal(cloud.words.some(word=>word[0]==='周末'),true);
 assert.equal(cloud.words.some(word=>word[0]==='看展'),true);
 for (const fragment of ['末一','起去','去看','话时','方已','已取','已在','在其','它设','备接','通话','时长','对方','取消','接听']) assert.equal(cloud.words.some(word=>word[0]===fragment),false,fragment);
 assert.ok(cloud.characters<80);
 const dirty=analyze([
  {sender:'我',timestamp:'2026-11-01T02:00:00.000Z',content:emoji,type:'text'},
  {sender:'我',timestamp:'2026-11-01T02:01:00.000Z',content:voip,type:'text'},
  {sender:'我',timestamp:'2026-11-01T02:02:00.000Z',content:'咖啡',type:'text'},
 ]);
 assert.equal(dirty.words.some(word=>word[0]==='咖啡'),true);
 for (const junk of ['inviteid','voipbubblemsg','aeskey','amp','cdata','md5','roomid']) assert.equal(dirty.words.some(word=>word[0]===junk),false,junk);
 assert.equal(dirty.characters,'[动画表情]'.length+'[音视频通话] 通话时长 00:12'.length+'咖啡'.length);
});
test('word cloud uses whole words and skips call status and sticker names',()=>{
 const words=analyze([
  {...base,timestamp:'2026-11-01T02:00:00.000Z',content:'[音视频通话] 通话时长 00:12'},
  {...base,timestamp:'2026-11-01T02:01:00.000Z',content:'对方已取消'},
  {...base,timestamp:'2026-11-01T02:02:00.000Z',content:'已在其它设备接听'},
  {...base,timestamp:'2026-11-01T02:03:00.000Z',content:'[旺柴]'},
  {...base,timestamp:'2026-11-01T02:04:00.000Z',content:'擦汗'},
  {...base,timestamp:'2026-11-01T02:05:00.000Z',content:'周末一起去看展，咖啡很好喝'},
  {...base,timestamp:'2026-11-01T02:06:00.000Z',content:'今天想去吃瓜'},
 ]).words.map(word=>word[0]);
 for (const kept of ['周末','看展','咖啡','吃瓜']) assert.equal(words.includes(kept),true,kept);
 for (const dropped of ['话时','时长','方已','已取','已在','在其','它设','备接','旺柴','擦汗','末一','起去']) assert.equal(words.includes(dropped),false,dropped);
});
test('sticker labels and participant names stay out of the cloud unless typed in a sentence',()=>{
 const people=[
  {sender:'张良雪小号',timestamp:'2026-11-01T02:00:00.000Z',content:'wxid_zhang:\n[旺柴][擦汗][抓狂]'},
  {sender:'李泉延',timestamp:'2026-11-01T02:01:00.000Z',content:'张良雪小号:\n[吃瓜]'},
  {sender:'张良雪小号',timestamp:'2026-11-01T02:02:00.000Z',content:'@李泉延 周末一起去看展'},
  {sender:'李泉延',timestamp:'2026-11-01T02:03:00.000Z',content:'「张良雪小号：在吗」想你'},
  {sender:'张良雪小号',timestamp:'2026-11-01T02:04:00.000Z',content:'张良雪小号邀请李泉延加入了群聊'},
  {sender:'李泉延',timestamp:'2026-11-01T02:05:00.000Z',content:'今天想去吃瓜'},
 ];
 const words=analyze(people).words.map(word=>word[0]);
 for (const kept of ['周末','看展','想你','吃瓜']) assert.equal(words.includes(kept),true,kept);
 for (const dropped of ['旺柴','擦汗','抓狂','张良雪小号','李泉延','wxid']) assert.equal(words.includes(dropped),false,dropped);
 const typed=analyze([{sender:'李泉延',timestamp:'2026-11-01T02:06:00.000Z',content:'我喜欢李泉延'}]).words.map(word=>word[0]);
 assert.equal(typed.includes('李泉延'),true);
 assert.equal(typed.includes('喜欢'),true);
 const stickerOnly=analyze([{sender:'李泉延',timestamp:'2026-11-01T02:01:00.000Z',content:'[吃瓜]'}]).words.map(word=>word[0]);
 const typedSticker=analyze([{sender:'李泉延',timestamp:'2026-11-01T02:05:00.000Z',content:'今天想去吃瓜'}]).words.map(word=>word[0]);
 assert.equal(stickerOnly.includes('吃瓜'),false);
 assert.equal(typedSticker.includes('吃瓜'),true);
 const named=analyze([{sender:'李泉延',timestamp:'2026-11-01T02:08:00.000Z',content:'李泉延'}]).words.map(word=>word[0]);
 assert.equal(named.includes('李泉延'),true);
 const sentence=analyze([{sender:'张良雪小号',timestamp:'2026-11-01T02:09:00.000Z',content:'我撤回了一条消息然后去吃饭'}]).words.map(word=>word[0]);
 assert.equal(sentence.includes('吃饭'),true);
 const brackets=analyze([{sender:'我',timestamp:'2026-11-01T02:10:00.000Z',content:'价格 < 100，周末见'}]).words.map(word=>word[0]);
 assert.equal(brackets.includes('周末'),true);
 const absent=analyze([{sender:'张良雪小号',timestamp:'2026-11-01T02:11:00.000Z',content:'李泉延: 周末见'}],['李泉延']).words.map(word=>word[0]);
 assert.equal(absent.includes('李泉延'),false);
 assert.equal(absent.includes('周末'),true);
 const joined=analyze([{sender:'我',timestamp:'2026-11-01T02:12:00.000Z',content:'李泉延通过扫描二维码加入群聊'}]).words.map(word=>word[0]);
 assert.equal(joined.includes('李泉延'),false);
 const shortName=analyze([{sender:'安',timestamp:'2026-11-01T02:13:00.000Z',content:'安: 周末见'}]).words.map(word=>word[0]);
 assert.equal(shortName.includes('周末'),true);
 assert.equal(shortName.filter(word=>word==='安').length,0);
 const long='<msg><emoji desc="擦汗" '+ 'x'.repeat(2100) +'="1"></emoji></msg>';
 const [sticker]=parseRecords(JSON.stringify([{sender:'张良雪小号',timestamp:'2026-11-01T02:07:00+08:00',content:long}]),'chat.json');
 assert.equal(sticker.content,'[动画表情]');
 assert.equal(analyze([sticker]).words.some(word=>word[0]==='擦汗'),false);
});
test('voice without a file keeps duration and does not invent a missing filename',()=>{
 const voice={...base,timestamp:'2026-11-01T02:00:00.000Z',type:'audio',content:'[语音]',attachment:{duration:5.228}};
 assert.equal(mediaFileName(voice),'');
 assert.equal(formatDuration(5.228),'5.2');
 assert.equal(formatDuration(12.5),'12.5');
 assert.match(mediaHint(voice,false),/本机没有保存这条语音文件/);
 const named={...voice,attachment:{duration:5.2,name:'wxid_a_7.wav',path:'media/000007/wxid_a_7.wav'}};
 assert.equal(mediaFileName(named),'wxid_a_7.wav');
 assert.match(mediaHint(named,false),/附件未关联/);
 assert.equal(mediaHint(named,true),'');
});
test('ordinary words are not removed by the protocol denylist',()=>{
 const words=analyze([{...base,timestamp:'2026-11-01T02:00:00.000Z',content:'the red room is a business caller type with duration timestamp identity and a guitar amp'}]).words.map(word=>word[0]);
 for (const kept of ['red','room','business','caller','type','duration','timestamp','identity','amp']) assert.equal(words.includes(kept),true,kept);
 const leaked=analyze([{...base,timestamp:'2026-11-01T02:00:00.000Z',content:'inviteid roomid voipbubblemsg aeskey cdnurl'}]).words.map(word=>word[0]);
 assert.deepEqual(leaked,[]);
});
function bubble(status, room, roomType='0'){
 return `[音视频通话] <voipmsg type="VoIPBubbleMsg"><VoIPBubbleMsg><msg><![CDATA[${status}]]></msg><room_type>${roomType}</room_type><roomid>${room}</roomid><duration>0</duration></VoIPBubbleMsg></voipmsg>`;
}
test('recall notices stay out of counts, share and the visible record, including raw XML',()=>{
 const records=parseRecords(JSON.stringify([
  {sender:'未知发送人',timestamp:'2026-11-01T12:40:00+08:00',content:'[系统消息] <?xml version="1.0"?><sysmsg type="revokemsg"><revokemsg><content>你撤回了一条消息</content><revoketime>0</revoketime></revokemsg></sysmsg>'},
  {sender:'我',timestamp:'2026-11-01T12:41:00+08:00',content:'[系统消息] 你撤回了一条消息'},
  {sender:'小满',timestamp:'2026-11-01T12:42:00+08:00',content:'[系统消息] "小满" 撤回了一条消息'},
  {sender:'我',timestamp:'2026-11-01T12:43:00+08:00',content:'[系统消息] 以上是打招呼的消息'},
  {sender:'我',timestamp:'2026-11-01T12:44:00+08:00',content:'我撤回了一条消息然后去吃饭'},
  {sender:'我',timestamp:'2026-11-01T12:45:00+08:00',content:'周末见'},
 ]),'chat.json');
 assert.equal(records.filter(isRecallNotice).length,3);
 assert.equal(records[0].content.includes('revokemsg'),false);
 assert.equal(records[0].content.includes('<'),false);
 const stats=analyze(records);
 assert.equal(stats.total,3);
 assert.equal(stats.participants.some(person=>person[0]==='未知发送人'),false);
 assert.equal(stats.participants.some(person=>person[0]==='小满'),false);
 assert.equal(stats.words.some(word=>word[0]==='吃饭'),true);
 assert.equal(stats.words.some(word=>word[0]==='周末'),true);
 assert.equal(isRecallNotice({sender:'我',timestamp:'2026-11-01T02:00:00.000Z',content:'[系统消息] 消息已发出，但被对方拒收了。'}),false);
});
test('calls with the same roomid count once and the longest duration is a single call',()=>{
 const records=parseRecords(JSON.stringify([
  {sender:'小满',timestamp:'2026-11-01T10:00:00+08:00',content:bubble('已在其它设备接听','42')},
  {sender:'我',timestamp:'2026-11-01T10:05:00+08:00',content:bubble('通话时长 01:02:03','42')},
  {sender:'我',timestamp:'2026-11-01T11:00:00+08:00',content:bubble('通话时长 00:05','7')},
  {sender:'我',timestamp:'2026-11-01T12:00:00+08:00',content:bubble('已取消','8')},
  {sender:'小满',timestamp:'2026-11-01T12:10:00+08:00',content:bubble('对方已取消','9')},
  {sender:'小满',timestamp:'2026-11-01T12:20:00+08:00',content:bubble('通话中断 13:49','11')},
  {sender:'我',timestamp:'2026-11-01T12:25:00+08:00',content:bubble('通话时长 00:10','5', '1')},
  {sender:'我',timestamp:'2026-11-01T12:26:00+08:00',content:bubble('通话时长 00:04','5', '1')},
  {sender:'我',timestamp:'2026-11-01T12:30:00+08:00',content:'[音视频通话] <voipinvitemsg><roomid>0</roomid><duration>1720</duration><voiplocalinfo><duration>1720</duration></voiplocalinfo></voipinvitemsg>'},
  {sender:'我',timestamp:'2026-11-01T12:31:00+08:00',content:'[音视频通话] <voipinvitemsg><roomid>0</roomid><duration>35</duration></voipinvitemsg>'},
 ]),'chat.json');
 const report=analyzeCalls(records);
 assert.equal(report.total,6);
 assert.equal(report.folded,2);
 assert.equal(report.invites,2);
 assert.equal(report.connected,4);
 assert.equal(report.unconnected,2);
 assert.equal(report.placedByMe,1);
 assert.equal(report.placedByOther,1);
 assert.equal(report.longestDuration,3723);
 assert.equal(report.totalDuration,3723+5+829+10);
 assert.equal(formatCallDuration(report.longestDuration),'1小时2分3秒');
 assert.equal(formatCallClock(report.longestDuration),'01:02:03');
 assert.equal(report.video,1);
 assert.equal(report.voice,5);
 const kept=records.find(message=>message.call&&message.call.roomId==='42'&&message.call.outcome==='connected');
 assert.equal(kept.content.includes('roomid'),false);
 assert.equal(kept.content.includes('通话时长'),true);
 const again=analyzeCalls(parseRecords(JSON.stringify(records),'cloud.json'));
 assert.equal(again.total,report.total);
 assert.equal(again.folded,report.folded);
 assert.equal(again.longestDuration,3723);
 assert.equal(again.invites,report.invites);
 assert.equal(analyzeCalls([{sender:'我',timestamp:'2026-11-01T02:00:00.000Z',content:'对方已取消'}]).total,0);
 const xmlOnly='<msg><voipmsg type="VoIPBubbleMsg"><VoIPBubbleMsg><msg><![CDATA[通话时长]]></msg><roomid>3</roomid><duration>12</duration></VoIPBubbleMsg></voipmsg></msg>';
 assert.equal(analyzeCalls([{sender:'我',timestamp:'2026-11-01T02:00:00.000Z',content:xmlOnly}]).longestDuration,12);
 const disagreed='<msg><voipmsg type="VoIPBubbleMsg"><VoIPBubbleMsg><msg><![CDATA[通话时长 00:12]]></msg><roomid>4</roomid><duration>99</duration></VoIPBubbleMsg></voipmsg></msg>';
 assert.equal(analyzeCalls([{sender:'我',timestamp:'2026-11-01T02:00:00.000Z',content:disagreed}]).longestDuration,12);
});
test('individual file selection matches a path reference when the browser omits directories',()=>{
 const file=new File(['photo'],'photo.png',{type:'image/png'}),assets=createLocalAssets([file]);
 try{assert.equal(findLocalAsset({...base,content:'[图片]',attachment:{path:'media/photo.png'}},assets).file,file);}finally{releaseLocalAssets(assets);}
});

test('keywords prioritize topics, keep compounds and mixed-script terms, and drop link/ID noise',()=>{
 const rows=[
  '哈哈哈哈，刚刚想去看展览，周末一起喝咖啡',
  '一起去看展吧，分享一下，珍珠奶茶和咖啡店',
  '机器视觉、自然语言处理、机器人课程、校园科技节和 ROS2、X2、Ｃ＋＋',
  '咖啡咖啡 https://example.test/unwanted?q=leaked，邮箱 person@example.test，账号 wxid_fake123',
  '一起，一起，一起，刚刚，分享',
 ].map(content=>({...base,content}));
 const words=new Map(analyze(rows).words);
 for(const kept of ['看展','珍珠奶茶','咖啡店','机器视觉','自然语言处理','机器人课程','校园科技节','ros2','x2','c++']) assert.ok(words.has(kept),kept);
 assert.equal(words.get('看展'),2);
 assert.equal(words.get('咖啡'),3);
 for(const noise of ['一起','一起去','分享','刚刚','哈哈哈哈','https','example','unwanted','leaked','person','wxid','fake123']) assert.ok(!words.has(noise),noise);
 assert.equal(analyze(rows).total,5);
});

test('screenshot demo surfaces concrete topics instead of common speech fillers',()=>{
 const words=new Map(analyze(demoConversation().messages).words);
 for(const kept of ['公园','看展','骑车','晚霞','咖啡店']) assert.ok(words.has(kept),kept);
 for(const noise of ['一起','分享','刚刚','听说','记得']) assert.ok(!words.has(noise),noise);
});

test('fallback segmentation still keeps known phrases and rejects fillers',async()=>{
 const {createKeywordSegmenter,segmentChinese}=await import(segmentUrl);
 const segment=createKeywordSegmenter([],segmentChinese);
 assert.deepEqual(segment('一起去看展，哈哈哈哈，机器人课程和ROS2'),['看展','机器人课程','ros2']);
});
