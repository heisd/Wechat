import sunset from '../assets/sunset.jpg';
import sunsetVideo from '../assets/sunset.mp4';
import park from '../assets/park.mp3';
import {createLocalAssets} from './media';

async function bundledFile(url:string,name:string,type:string){
 const response=await fetch(url);
 if(!response.ok)throw Error('演示附件加载失败');
 return new File([await response.blob()],name,{type});
}

export async function demoAssets(){
 const files=await Promise.all([
  bundledFile(sunset,'晚霞.jpg','image/jpeg'),
  bundledFile(sunsetVideo,'日落骑行.mp4','video/mp4'),
  bundledFile(park,'周末计划.mp3','audio/mpeg')
 ]);
 files.push(new File(['旅行清单：相机、雨伞、充电器。'],'旅行清单.txt',{type:'text/plain'}));
 return createLocalAssets(files);
}
