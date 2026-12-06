import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(fs.readFileSync(new URL('../src/lib/data.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const dataUrl='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const {parseRecords,analyze,demoConversation,messageType,searchableText}=await import(dataUrl);
const mediaSource=ts.transpileModule(fs.readFileSync(new URL('../src/lib/media.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace("'./data'",JSON.stringify(dataUrl));
const {createLocalAssets,findLocalAsset,releaseLocalAssets,previewKind}=await import('data:text/javascript;base64,'+Buffer.from(mediaSource).toString('base64'));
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
test('individual file selection matches a path reference when the browser omits directories',()=>{
 const file=new File(['photo'],'photo.png',{type:'image/png'}),assets=createLocalAssets([file]);
 try{assert.equal(findLocalAsset({...base,content:'[图片]',attachment:{path:'media/photo.png'}},assets).file,file);}finally{releaseLocalAssets(assets);}
});
