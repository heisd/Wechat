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
  {...base,type:'video',attachment:{name:'日落.mp4',path:'media/videos/日落.mp4',duration:8,mimeType:'video/mp4'}},
  {...base,type:'voice',attachment:{name:'招呼.mp3',duration:12.5,size:1024},transcript:'公园见'},
  {...base,type:'file',content:'',attachment:{name:'清单.txt'},extractedText:'旅行清单'},
 ]),'chat.json');
 assert.deepEqual(records.map(messageType),['text','image','video','audio','file']);
 assert.equal(records[1].attachment.path,'media/晚霞.jpg');
 const a=analyze(records);assert.deepEqual(a.types,{text:1,image:1,video:1,audio:1,file:1});assert.equal(a.total,5);assert.equal(a.characters,3);assert.equal(a.derivedCharacters,9);assert.equal(a.audioSeconds,12.5);assert.equal(a.videoSeconds,8);
 assert.equal(a.words.find(w=>w[0]==='公园')[1],2);
 for(const excluded of ['图片','视频','语音','文件','晚霞'])assert.equal(a.words.some(w=>w[0]===excluded),false);
 assert.ok(searchableText(records[3]).includes('公园见'));assert.ok(searchableText(records[4]).includes('清单.txt'));
});
test('legacy TXT placeholders classify messages without classifying ordinary sentences',()=>{
 const records=parseRecords('2026-11-01 10:00:00 我: [图片]\n2026-11-01 10:01:00 我: [视频]\n2026-11-01 10:02:00 我: [语音]\n2026-11-01 10:03:00 我: [文件] 清单.txt\n2026-11-01 10:04:00 我: 我发了一张[图片]','chat.txt');
 assert.deepEqual(records.map(messageType),['image','video','audio','file','text']);assert.equal(analyze(records).types.image,1);assert.equal(analyze(records).types.video,1);
});
test('cloud JSON with nullable optional fields remains importable',()=>{
 const [message]=parseRecords(JSON.stringify([{...base,type:'audio',content:'[语音]',attachment:{path:'media/招呼.mp3',name:null,size:null,mimeType:null,duration:2},transcript:null,extractedText:null}]),'cloud.json');
 assert.deepEqual(message.attachment,{path:'media/招呼.mp3',duration:2});
 assert.equal(parseRecords(JSON.stringify([{...base,msgType:3}]),'chat.json')[0].type,'image');
 assert.equal(parseRecords(JSON.stringify([{...base,msgType:43}]),'chat.json')[0].type,'video');
});
test('rejects unsupported types, unsafe paths and invalid multimedia metadata',()=>{
 for(const extra of [{type:'unknown'},{type:'constructor'},{type:'__proto__'},{attachment:{path:'../secret.txt'}},{attachment:{path:'https://example.com/a.jpg'}},{attachment:{path:'C:\\chat\\a.jpg'}},{attachment:{size:-1}},{attachment:{size:0.1}},{attachment:{duration:'12'}},{attachment:[]},{transcript:{}},{extractedText:'x'.repeat(100001)}])assert.throws(()=>parseRecords(JSON.stringify([{...base,content:'hi',...extra}]),'chat.json'));
});
function localFile(path,type='text/plain'){
 const file=new File(['fixture'],path.split('/').at(-1),{type});Object.defineProperty(file,'webkitRelativePath',{value:path});return file;
}
test('local attachments match exact paths, folder roots and unique names; ambiguous names stay missing',()=>{
 const files=[localFile('export/media/a.jpg','image/jpeg'),localFile('export/media/b.mp3','audio/mpeg'),localFile('export/media/c.mp4',''),localFile('export/media/d.wav','application/octet-stream'),localFile('export/one/同名.txt'),localFile('export/two/同名.txt'),localFile('export/drawing.svg','image/svg+xml')];
 const assets=createLocalAssets(files);
 const find=attachment=>findLocalAsset({...base,content:'[文件]',attachment},assets);
 try{
  assert.equal(find({path:'media/a.jpg'}).file,files[0]);assert.equal(find({path:'export/media/a.jpg'}).file,files[0]);assert.equal(find({name:'b.mp3'}).file,files[1]);
  assert.equal(find({name:'同名.txt'}),undefined);assert.equal(find({path:'wrong/a.jpg'}),undefined);assert.equal(find({path:'https://example.com/a.jpg'}),undefined);assert.equal(find({name:'missing.txt'}),undefined);
  assert.equal(previewKind(find({name:'a.jpg'})),'image');assert.equal(previewKind(find({name:'b.mp3'})),'audio');assert.equal(previewKind(find({name:'c.mp4'})),'video');assert.equal(previewKind(find({name:'d.wav'})),'audio');assert.equal(previewKind(find({name:'drawing.svg'})),undefined);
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
 assert.equal(records[4].type,'video');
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

function importedWords(lines) {
 const rows=lines.map(content=>({...base,content}));
 return new Map(analyze(parseRecords(JSON.stringify(rows),'fiction.json')).words);
}

test('repeated everyday clauses retain actions, people and time across punctuation',()=>{
 const words=importedWords([
  '周三接妹妹，给外婆寄围巾呀！一起吃饭吧',
  '周三接妹妹。给外婆寄围巾，一起吃饭',
  '嗯嗯，好的，[旺柴]','收到！https://example.test/noise?q=leak',
 ]);
 assert.deepEqual(Object.fromEntries(words),{'周三接妹妹':2,'给外婆寄围巾':2,'一起吃饭':2});
});

test('different actions, questions and negation keep distinct counts',()=>{
 const clauses=['给姐姐送花','给姐姐买花','去河边吗','不去河边','收到明信片','周五去酒吧'];
 const words=importedWords([clauses.join('，'),clauses.join('！'),'收到','哦哦']);
 assert.deepEqual(Object.fromEntries(words),Object.fromEntries(clauses.map(s=>[s,2])));
});

test('counts occurrences without joining emoji, links or adjacent messages',()=>{
 const words=importedWords(['几点集合🙂几点集合','山顶见 https://example.test/hidden 山顶见',
  'ROS2 和 Ｃ＋＋','wxid_fake123','person@example.test']);
 assert.deepEqual(Object.fromEntries(words),{'几点集合':2,'山顶见':2,ros2:1,'c++':1});
});

test('local fallback also learns unseen phrases from the conversation',async()=>{
 const {countKeywords,segmentChinese}=await import(segmentUrl);
 const words=countKeywords(['陪阿姨修风筝','陪阿姨修风筝','好的'],[],new Set(),segmentChinese);
 assert.deepEqual([...words],[['陪阿姨修风筝',2]]);
});

const memorySource=ts.transpileModule(fs.readFileSync(new URL('../src/lib/memories.ts',import.meta.url),'utf8'),compilerOptions).outputText;
const {mergeRows,inRange,trend}=await import('data:text/javascript;base64,'+Buffer.from(memorySource).toString('base64'));

test('recent days are local calendar dates with inclusive custom bounds',()=>{
 const rows=Array.from({length:31},(_,i)=>({timestamp:new Date(2026,2,i+1,12).toISOString()}));
 for(const n of [7,30])assert.deepEqual(inRange(rows,String(n),'',''),rows.slice(-n));
 assert.deepEqual(inRange(rows,'custom','2026-03-09','2026-03-09'),[rows[8]]);
 assert.deepEqual(inRange([],'7','',''),[]);
});

test('incremental imports keep identical repeats, structured fields and old references',()=>{
 const row={sender:'小红',content:'到了',timestamp:'2026-02-11T00:00:00.000Z'};
 const old=[row,{...row}];
 const different={...row,transcript:'门口'};
 const earlier={...row,timestamp:'2026-02-10T23:00:00.000Z'};
 const batch=[earlier,{...row},different];
 const merged=mergeRows(old,batch);
 assert.deepEqual(merged,[earlier,...old,different]);
 assert.equal(merged[1],row);
 assert.deepEqual(mergeRows(merged,batch),merged);
 assert.equal(mergeRows([row],old).length,2);
});

test('trend fills quiet dates and keeps monthly buckets within the actual range',()=>{
 const daily=trend([['2024-02-28',2],['2024-03-01',1]]);
 assert.deepEqual(daily.map(b=>b.total),[2,0,1]);
 const weekly=trend([['2024-01-01',5],['2024-04-01',3]]);
 assert.equal(weekly[0].end,'2024-01-07');
 const monthly=trend([['2024-02-11',2],['2026-04-02',3]]);
 assert.equal(monthly.length,27);
 assert.equal(monthly[1].total,0);
 assert.equal(monthly[1].start,'2024-03-01');
 assert.equal(monthly[0].end,'2024-02-29');
 assert.equal(monthly.at(-1).end,'2026-04-02');
 assert.equal(monthly.reduce((sum,b)=>sum+b.total,0),5);
});

test('different long sentences can share a phrase across varying contexts',()=>{
 const words=importedWords(['下课后我们一起吃饭再去散步','明天下午一起吃饭然后回家','忙完以后一起吃饭顺便逛街']);
 assert.equal(words.get('一起吃饭'),3);
});

test('demo opens on previewable media and includes voice and video calls',()=>{
 const {messages}=demoConversation();
 assert.deepEqual(messages.slice(0,3).map(messageType),['image','video','audio']);
 assert.equal(messages[1].attachment.duration,3);
 assert.equal(messages[2].attachment.duration,3);
 const report=analyzeCalls(messages);
 assert.equal(report.total,2);
 assert.equal(report.voice,1);
 assert.equal(report.video,1);
 assert.equal(report.totalDuration,1496);
 assert.equal(report.longestDuration,980);
});

test('timeline favors saved moments and titles, skips repeated, recalled and system text',async()=>{
 const memoryUrl='data:text/javascript;base64,'+Buffer.from(memorySource).toString('base64');
 const code=ts.transpileModule(fs.readFileSync(new URL('../src/lib/stories.ts',import.meta.url),'utf8'),compilerOptions).outputText
  .replace("from './data'",'from '+JSON.stringify(dataUrl))
  .replace("from './memories'",'from '+JSON.stringify(memoryUrl));
 const {stories}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const rows=['今天去摘草莓了','每天都在等车','每天都在等车','你撤回了一条消息','[音视频通话] 通话时长 08:36','[图片]','周末一起去爬山','https://example.test'].map((content,i)=>({
  sender:'阿禾',content,timestamp:new Date(2026,1,i+1,12).toISOString()
 }));
 const notes=new Map([[rows[6],'山顶看云'],[rows[3],'撤回']]);
 const titles=new Map();
 assert.deepEqual(stories(rows,notes,titles).map(s=>s.title),['山顶看云','今天去摘草莓了','这一天的照片']);
 titles.set('2026-02-01','草莓园');
 assert.equal(stories(rows,notes,titles)[0].title,'草莓园');
 assert.deepEqual(stories([],notes,titles),[]);
});

test('bundled demo files resolve for every media row and contain JPEG, MP4 and MP3 data',async()=>{
 const code=ts.transpileModule(fs.readFileSync(new URL('../src/lib/demoAssets.ts',import.meta.url),'utf8'),compilerOptions).outputText
  .replace("from './media'",'from '+JSON.stringify('data:text/javascript;base64,'+Buffer.from(mediaSource).toString('base64')))
  .replace(/import (\w+) from '\.\.\/assets\/([^']+)';/g,(_,name,path)=>{
   const bytes=fs.readFileSync(new URL('../src/assets/'+path,import.meta.url));
   return 'const '+name+'="data:application/octet-stream;base64,'+bytes.toString('base64')+'";';
  });
 const {demoAssets}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const assets=await demoAssets();
 try{
  const rows=demoConversation().messages.filter(row=>messageType(row)!=='text');
  for(const row of rows)assert.ok(findLocalAsset(row,assets));
  const image=findLocalAsset(rows.find(row=>row.type==='image'),assets);
  const video=findLocalAsset(rows.find(row=>row.type==='video'),assets);
  const audio=findLocalAsset(rows.find(row=>row.type==='audio'),assets);
  assert.equal(previewKind(image),'image');
  assert.equal(previewKind(video),'video');
  assert.equal(previewKind(audio),'audio');
  assert.deepEqual([...new Uint8Array(await image.file.slice(0,2).arrayBuffer())],[255,216]);
  assert.equal(await video.file.slice(4,8).text(),'ftyp');
  assert.equal(await audio.file.slice(0,3).text(),'ID3');
 }finally{releaseLocalAssets(assets);}
});
