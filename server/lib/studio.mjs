import {plan} from './story.mjs';
import {mkdir,readFile,writeFile,readdir,rename,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {direct,check,validate} from './director.mjs';

const rand=()=>randomBytes(12).toString('hex');
const read=async path=>JSON.parse(await readFile(path,'utf8'));
async function put(path,value){
  const tmp=path+'.'+rand()+'.tmp';
  await writeFile(tmp,JSON.stringify(value));await rename(tmp,path);
}
const active=new Map(), locks=new Set(), agents=new Set();
const worker=fileURLToPath(new URL('./film-worker.mjs',import.meta.url));
function encode(args,job){
  return new Promise((ok,bad)=>{
    const child=execFile(process.execPath,[worker,...args],{timeout:240000,killSignal:'SIGKILL'},(err)=>err?bad(err):ok());
    child.stdout.on('data',s=>{const v=Number(String(s).trim().split('\n').at(-1));if(Number.isFinite(v))job.progress=v});
  });
}
export function studioRoutes({DATA,readBody,sendJson,sendFile,requireUser,videoAccess,projects}){
  return async function studio(req,res,url){
    const u=await requireUser(req),base=join(DATA,'studio-v1',u.id),method=req.method;
    await mkdir(base,{recursive:true});
    const path=url.pathname.slice('/api/studio-v1'.length);
    const answer=(v,status=200)=>sendJson(res,status,v);
    const body=async()=>{const buf=await readBody(req,160000);try{return JSON.parse(buf)}catch{check(false,'无效请求',400)}};
    const file=id=>join(base,id+'.json');
    const image=id=>join(base,id+'.png');
    const get=async id=>{try{return await read(file(id))}catch(e){if(e.code==='ENOENT')check(false,'找不到作品',404);throw e}};
    const status=d=>({id:d.id,name:d.draft.title||String(d.seed?.brief||d.draft.brief||'未命名').slice(0,32),savedAt:d.savedAt,slides:d.draft.slides.length,
      version:d.version,delivered:d.delivered||0,error:d.error||'',job:active.get(d.id)||null,quick:!!d.seed,planned:!!d.planned,reason:d.reason||''});
    const trial=videoAccess.info(u);
    // Recover interrupted native jobs. A committed MP4 has an atomic delivery manifest.
    if(trial.trialState==='reserved'&&/^film_[a-f0-9]{24}$/.test(trial.trialRoot)&&!active.has(trial.trialRoot)&&!locks.has(trial.trialRoot)){
      const id=trial.trialRoot;
      locks.add(id);
      try{
        const old=await get(id),w={rootId:id,ownerId:u.id,activeJobs:0,terminal:true,hasDeliverable:!!old.delivered};
        const a=videoAccess.reserve(u,w);
        if(a.kind==='trial')videoAccess.conclude(u,w,a.ticket,old.delivered?'validated_video':'failed');
      }finally{locks.delete(id)}
    }
    async function launch(d,writing){
      const id=d.id,mp4=v=>join(base,id+'.'+v+'.mp4');
      if(!writing)validate(d.draft);
      for(const v of [d.draft.bg,d.draft.logo])if(v)check(await stat(image(v)).catch(()=>null),'请重新上传图片');
      check(active.size<2&&![...active.values()].some(j=>j.owner===u.id),'正在渲染其他作品，请稍后重试',429);
      if(d.delivered===d.version&&!writing)return status(d);
      const w={ownerId:u.id,rootId:d.rootId};
      const rights=videoAccess.info(u);
      check(rights.plan==='unlimited'||!rights.trialRoot||rights.trialRoot===d.rootId,'请解锁更多作品或返修首条',402);
      const job={progress:0,owner:u.id,phase:writing?'research':'rendering'};
      active.set(id,job);
      try{await put(file(id),d)}catch(e){active.delete(id);throw e}
      let r;
      const input=join(base,id+'.render'),dest=mp4(d.version),tmp=dest+'.part.mp4';
      (async()=>{
        let success=false;
        try{
          if(writing){
            const next=await plan(d.seed,{phase:v=>job.phase=v});
            d={...d,draft:next,planned:true,error:'',reason:'',savedAt:new Date().toISOString()};
            await put(file(id),d);
          }
          validate(d.draft);
          job.phase='rendering';
          r=videoAccess.reserve(u,w);
          check(r.kind!=='payment_required','请解锁更多作品或返修首条',402);
          await put(input,d.draft);
          await encode([base,input,tmp],job);
          await rename(tmp,dest);
          await put(file(id),{...d,delivered:d.version,error:''});
          success=true;
        }catch(e){
          const reason=job.phase==='rendering'?'RENDER_FAILED':e.code||'PLAN_FAILED';
          console.error('[studio]',id,job.phase,reason);
          if(job.phase!=='rendering'){
            await put(file(id),{...d,reason,error:e.status?e.message:'脚本未生成，请重试。'});
            return;
          }
          await put(file(id),{...d,error:'合成失败，草稿和上次成片已保留。请检查字体、画面和编码服务后重试。'});
        }finally{
          try{
            if(r?.kind==='trial')videoAccess.conclude(u,{...w,terminal:true,activeJobs:0,hasDeliverable:success},r.ticket,success?'validated_video':'failed');
          }finally{
            active.delete(id);
            await Promise.all([input,tmp,...(success&&d.delivered?[mp4(d.delivered)]:[])].map(f=>rm(f,{force:true})));
          }
        }
      })().catch(e=>console.error('[studio]',e.message));
      return {...status(d),error:''};
    }
    if(path==='/quick'&&method==='POST'){
      const {draft,requestId}=await body();
      check(typeof requestId==='string'&&/^[a-f0-9]{24}$/.test(requestId),'请刷新后再试');
      const id='film_'+createHash('sha256').update(u.id+'/'+requestId).digest('hex').slice(0,24);
      check(!locks.has(id),'正在提交',409);
      locks.add(id);
      try{
        if(await stat(file(id)).catch(()=>null))return answer(status(await get(id)));
        check(typeof draft?.brief==='string'&&draft.brief.trim()&&draft.brief.length<=8000,'请提供选题或原文，最多8000字');
        check(Array.isArray(draft.slides)&&[3,4].includes(draft.slides.length),'请选择9秒或12秒');
        for(const k of ['bg','logo'])check(!draft[k]||/^img_[a-f0-9]{24}$/.test(draft[k]),'图片引用无效');
        const seed={...BitFilm.example(draft.slides.length*3),brief:draft.brief.trim(),title:'',source:String(draft.source||'').slice(0,36),url:String(draft.url||'').slice(0,500),
          web:draft.web===true,direction:String(draft.direction||'').slice(0,1000),bg:draft.bg||'',logo:draft.logo||'',
          slides:draft.slides.map(()=>({head:'',body:'',a:'',b:'',quote:'',kind:'flow'}))};
        return answer(await launch({id,rootId:id,version:1,draft:seed,seed,history:[],ownerId:u.id,savedAt:new Date().toISOString()},true),202);
      }finally{locks.delete(id)}
    }
    if(path==='/direct'&&method==='POST'){
      check(!agents.has(u.id),'导演正在处理上一条请求',429);agents.add(u.id);
      try{return answer(await direct(await body()))}finally{agents.delete(u.id)}
    }
    if(path==='/images'&&method==='POST'){
      const bytes=await readBody(req,15*1024*1024);
      check(bytes.length>32&&bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&bytes.readUInt32BE(16)<=2560&&bytes.readUInt32BE(20)<=2560,'底图请转为 PNG，长边不超过2560');
      const {loadImage,createCanvas}=await import('@napi-rs/canvas');
      const img=await loadImage(bytes).catch(()=>null);
      check(img?.width&&img?.height,'图片无法解码');
      const cv=createCanvas(img.width,img.height);cv.getContext('2d').drawImage(img,0,0);
      const id='img_'+rand();await writeFile(image(id),await cv.encode('png'));return answer({id},201);
    }
    const im=path.match(/^\/images\/(img_[a-f0-9]{24})$/);
    if(im&&method==='GET')return sendFile(req,res,image(im[1]),'image/png',null,'private, no-store');
    if(path==='/works'&&method==='GET'){
      const items=[];
      for(const f of await readdir(base)){
        if(/^film_[a-f0-9]{24}\.json$/.test(f))items.push(status(await read(join(base,f))));
      }
      // Never infer ownership from the project name or the latest localStorage id.
      for(const p of await projects.list()){
        const old=await projects.get(p.id);
        if(old?.ownerId===u.id)items.push({...p,legacy:true});
      }
      return answer({items:items.sort((a,b)=>b.savedAt.localeCompare(a.savedAt))});
    }
    if(path==='/works'&&method==='POST'){
      const {draft,history,legacyId}=await body();
      const id='film_'+rand();
      let rootId=id;
      if(legacyId){
        const old=await projects.get(legacyId);
        check(old&&old.ownerId===u.id,'无法确认旧工程归属',403);
        if(old.rootId===trial.trialRoot&&/^w_[a-f0-9]{20}$/.test(old.rootId))rootId=old.rootId;
      }
      check(Array.isArray(draft?.slides)&&[3,4].includes(draft.slides.length),'分镜格式错误');
      const d={id,rootId,version:1,draft,history,ownerId:u.id,savedAt:new Date().toISOString()};
      await put(file(id),d);return answer(status(d),201);
    }
    const m=path.match(/^\/works\/(film_[a-f0-9]{24})(?:\/(render|movie|status|retry))?$/);
    check(m,'未知操作',404);
    const [,id,action]=m;
    const mp4=v=>join(base,id+'.'+v+'.mp4');
    if(method==='GET'){
      const d=await get(id);
      if(action==='status')return answer(status(d));
      if(action==='movie'){
        check(d.delivered,'暂无成片',404);
        return sendFile(req,res,mp4(d.delivered),'video/mp4','bitboth.mp4','private, no-store');
      }
      return answer({...status(d),draft:d.draft,history:d.history||[],prompt:d.seed?.brief||'',direction:d.seed?.direction||''});
    }
    check(!locks.has(id)&&!active.has(id),'此作品正在保存或渲染',409);
    locks.add(id);
    try{
      const d=await get(id);
      if(!action&&method==='DELETE'){
        check(videoAccess.info(u).trialRoot!==id||videoAccess.info(u).plan==='unlimited','请保留首条作品，方便继续返修',409);
        await rm(file(id));if(d.delivered)await rm(mp4(d.delivered),{force:true});return answer({ok:true});
      }
      const payload=await body();
      check(payload.version===d.version,'已有更新，请重新打开作品',409);
      if(action==='retry'&&method==='POST'){
        check(!d.delivered,'已有成片，请从精修返修',409);
        const writing=!d.planned&&(!d.draft.title||!d.draft.slides.every(s=>s.head&&s.body&&s.quote));
        const seed=d.seed||d.draft;
        check(!writing||typeof seed.brief==='string'&&seed.brief.trim(),'请重新输入选题');
        return answer(await launch({...d,seed,version:d.version+1,reason:'',error:'',savedAt:new Date().toISOString()},writing),202);
      }
      if(!action&&method==='PUT'){
        const {draft,history}=payload;
        check(Array.isArray(draft?.slides)&&[3,4].includes(draft.slides.length),'分镜格式错误');
        const next={...d,draft,history,version:d.version+1,error:'',reason:'',savedAt:new Date().toISOString()};
        await put(file(id),next);return answer(status(next));
      }
      check(action==='render'&&method==='POST','操作不支持',405);
      return answer(await launch(d,false),202);
    }finally{locks.delete(id)}
  };
}
