import type {Snapshot} from './archive';
import {parseRecords} from './data';
import {mergeRows} from './memories';

export async function readImport(source:File,name:string,previous?:Snapshot){
  if(!/\.(json|txt)$/i.test(source.name))throw Error('请选择 JSON 或 TXT 聊天记录');
  const large=source.size>5*1024*1024;
  if(large&&!source.name.endsWith('.shiyu.json'))throw Error('普通文件不能超过 5 MB');
  if(large&&!(await source.slice(0,100).text()).startsWith('{"format":"shiyu-1",'))throw Error('大文件仅支持拾语导出的备份');
  const text=await source.text();
  const rows=parseRecords(text,source.name);
  const data=/\.json$/i.test(source.name)&&text.trimStart().startsWith('{')?JSON.parse(text.trimStart()):null;
  const restoring=data?.format==='shiyu-1';
  if(large&&!restoring)throw Error('请选择有效的拾语备份');
  if(restoring&&previous)throw Error('恢复备份请取消追加选项');
  const copy:Snapshot={messages:rows,notes:[],hidden:[],name:name.trim().slice(0,100)||source.name.slice(0,100)};
  if(restoring){
   if(typeof data.name!=='string'||!Array.isArray(data.notes)||!Array.isArray(data.hidden)||
    !data.hidden.every((v:unknown)=>typeof v==='string')||
    !data.notes.every((pair:unknown)=>Array.isArray(pair)&&Number.isInteger(pair[0])&&rows[pair[0]]&&typeof pair[1]==='string'))throw Error('备份数据无效');
   if(data.titles!==undefined){
    if(!Array.isArray(data.titles)||!data.titles.every((pair:unknown)=>Array.isArray(pair)&&
      typeof pair[0]==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(pair[0])&&typeof pair[1]==='string'&&pair[1].length<=80))
     throw Error('回忆标题数据无效');
    copy.titles=data.titles;
   }
   copy.notes=data.notes;
   copy.hidden=data.hidden;
   copy.name=data.name;
  }
  if(previous){
   copy.messages=mergeRows(previous.messages,rows);
   copy.name=previous.name;
   copy.hidden=previous.hidden;
   copy.titles=previous.titles;
   const notes=new Map(previous.notes.map(([i,note])=>[previous.messages[i],note]));
   copy.messages.forEach((row,i)=>{
    const note=notes.get(row);
    if(note!==undefined)copy.notes.push([i,note]);
   });
  }
  return {copy,rowCount:rows.length};
}
