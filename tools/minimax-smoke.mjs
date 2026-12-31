// Run from the server shell with credentials injected by the normal deployment process.
import {generateImage,coverBrief,settings,imageErrors} from '../server/lib/minimax-image.mjs';
import {writeFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
try{
  const {base,model}=settings();
  console.log(JSON.stringify({base,model,operation:'generations'}));
  if(process.argv.length===3&&process.argv[2]==='--generate-one'){
    const prompt=coverBrief({title:'超市结账，哪一队更快？',cover:'人少的队，怎么更慢？',slides:[{a:'一辆满满的购物车',b:'三位只买一瓶水的顾客'}]});
    const r=await generateImage({prompt});
    const path=join(await mkdtemp(join(tmpdir(),'bitboth-')),'cover.png');
    await writeFile(path,r.bytes,{mode:0o600,flag:'wx'});
    console.log(JSON.stringify({path,ms:r.ms,size:'1080x1920',bytes:r.bytes.length}));
  }else console.log('仅检查配置，未联网。加 --generate-one 会真实请求一张图片并可能计费。');
}catch(e){
  console.error(Object.hasOwn(imageErrors,e.code)?e.code+' '+imageErrors[e.code]:'无法完成验证，请检查服务环境与文件权限');
  process.exitCode=1;
}
