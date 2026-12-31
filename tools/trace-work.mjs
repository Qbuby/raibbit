// Print only structured stage metadata. Never emit prompts, credentials or raw log lines.
import {readFile} from 'node:fs/promises';
const [file,id]=process.argv.slice(2);
if(!file||!/^film_[a-f0-9]{24}$/.test(id))throw Error('node tools/trace-work.mjs /path/to/server.log film_完整作品号');
let hits=0;
for(const path of [file+'.old',file]){
  const data=await readFile(path,'utf8').catch(e=>{if(e.code==='ENOENT'&&path!==file)return '';throw e});
  for(const line of data.split('\n')){
    const raw=line.split('[bitboth] ')[1];if(!raw)continue;
    let v;try{v=JSON.parse(raw)}catch{continue}
    if(v.id!==id)continue;
    const safe=x=>/^[a-zA-Z0-9_.-]{1,68}$/.test(String(x))?x:'';
    console.log(JSON.stringify({version:+v.version,stage:safe(v.stage),ms:+v.elapsed,provider:v.provider?safe(v.provider):undefined,code:safe(v.code),count:v.count,model:v.model?safe(v.model):undefined,operation:v.op?safe(v.op):undefined,requestMs:v.ms===undefined?undefined:+v.ms}));hits++;
  }
}
if(!hits){console.error('无匹配的分阶段记录。核对作品号、日志轮转和上线版本。');process.exitCode=2}
