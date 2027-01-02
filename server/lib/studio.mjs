import {promisify} from 'node:util';
import {imageErrors,coverBrief,plateBrief,logoBrief,generateImage} from './minimax-image.mjs';
import {stripBackdrop} from './logo.mjs';
import {plan,angles} from './story.mjs';
import {copyFile,mkdir,readFile,writeFile,readdir,rename,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {direct,splitRevision,check,validate} from './director.mjs';

const rand=()=>randomBytes(12).toString('hex');
const read=async path=>JSON.parse(await readFile(path,'utf8'));
async function put(path,value){
  const tmp=path+'.'+rand()+'.tmp';
  await writeFile(tmp,JSON.stringify(value));await rename(tmp,path);
}
async function saveCopy(from,to){
  if(from===to)return;
  await copyFile(from,to+'.part');await rename(to+'.part',to);
}
const active=new Map(), locks=new Set(), agents=new Set();
const printWorker=fileURLToPath(new URL('./print-worker.mjs',import.meta.url));
const print=promisify(execFile);
const worker=fileURLToPath(new URL('./film-worker.mjs',import.meta.url));
// Small display copies for slow machines: a 360x640 JPEG cover thumb and a 540x960 preview MP4.
// The full 1080x1920 PNG/MP4 stay for download; the page never decodes them just to show a poster.
const thumbs=new Set(),previews=new Set();
async function makeThumb(png,thumb){
  if(thumbs.has(thumb))return false;
  thumbs.add(thumb);
  try{
    const {loadImage,createCanvas}=await import('@napi-rs/canvas');
    const img=await loadImage(png);
    const c=createCanvas(360,640),x=c.getContext('2d');
    x.drawImage(img,0,0,360,640);
    await writeFile(thumb+'.part',c.toBuffer('image/jpeg',82));await rename(thumb+'.part',thumb);
    return true;
  }catch(e){console.error('[studio] thumb',e.message);return false}
  finally{thumbs.delete(thumb)}
}
function makePreview(src,dest){
  if(previews.has(dest))return;
  previews.add(dest);
  const tmp=dest+'.part.mp4';
  execFile('ffmpeg',['-y','-hide_banner','-loglevel','error','-i',src,'-vf','scale=540:960:flags=bicubic','-c:v','libx264','-preset','veryfast','-crf','28','-pix_fmt','yuv420p','-an','-movflags','+faststart','-threads','1',tmp],{timeout:180000,killSignal:'SIGKILL'},async err=>{
    previews.delete(dest);
    if(err){await rm(tmp,{force:true}).catch(()=>{});console.error('[studio] preview',err.message);return}
    try{await rename(tmp,dest)}catch(e){console.error('[studio] preview',e.message)}
  });
}
// A batch of up to 20 angles runs a few works at once: LLM writing and image generation wait
// on the network, while Hyperframes renders are CPU-bound. Two renders at a time fit the
// 2 vCPU / 3 GB host; everything else can overlap around them.
const MAX_JOBS=Math.max(1,Number(process.env.RAIBBIT_JOBS)||4);
const MAX_OWNER=Math.max(1,Number(process.env.RAIBBIT_OWNER_JOBS)||3);
const RENDER_SLOTS=Math.max(1,Number(process.env.RAIBBIT_RENDER_SLOTS)||2);
let renderActive=0;const renderQueue=[];
function encode(args,job,onEvent){
  const run=()=>new Promise((ok,bad)=>{
    let buf='';
    const child=execFile(process.execPath,[worker,...args],{timeout:420000,killSignal:'SIGKILL',maxBuffer:4*1024*1024},(err)=>err?bad(err):ok());
    const handle=line=>{
      const s=line.trim();if(!s)return;
      if(s.startsWith('@bb ')){
        try{const j=JSON.parse(s.slice(4));if(j&&typeof j.stage==='string')onEvent?.(j.stage,j)}catch{}
        return;
      }
      const v=Number(s);if(Number.isFinite(v))job.progress=v;
    };
    child.stdout.on('data',d=>{buf+=d;let k;while((k=buf.indexOf('\n'))>=0){handle(buf.slice(0,k));buf=buf.slice(k+1)}});
  });
  return new Promise((ok,bad)=>{
    const start=()=>{
      renderActive++;
      run().then(v=>ok(v),e=>bad(e)).finally(()=>{renderActive--;const next=renderQueue.shift();if(next)next()});
    };
    if(renderActive<RENDER_SLOTS)start();else renderQueue.push(start);
  });
}
// "把标题改成'…'" typed into the cover box is a cover-title edit, not just a style hint.
const STYLE_WORDS_RE='(?:科技感|科技风|未来感|科幻|赛博|数字感|数字科技|全息|霓虹|金属感|玻璃感|极简|写实|国潮|水墨|手绘|插画|电影感|杂志感|高级感|冷色|暖色|暗黑|3D|三维|复古|简约|明亮|深色)';
function splitCoverRedraw(text){
  const s=String(text||'').trim();if(!s||!/标题/.test(s))return {title:'',rest:s};
  const quoted=/[“"'「『]([^”"'」』]{2,40})[”"'」』]/.exec(s);
  if(quoted){
    const rest=(s.slice(0,quoted.index)+s.slice(quoted.index+quoted[0].length)).replace(/^\s*(?:把|将)?(?:封面)?(?:大)?标题\s*(?:改成|改为|换成|替换成|变成|写成|用)\s*[：:]?\s*/,'').replace(/^[，,。；;\s]+|[，,。；;\s]+$/g,'');
    return {title:quoted[1],rest};
  }
  const m=/(?:把|将)?(?:封面)?(?:大)?标题\s*(?:改成|改为|换成|替换成|变成|写成|用)\s*[：:]?\s*(.+)$/.exec(s);
  if(!m)return {title:'',rest:s};
  return {title:m[1].replace(/[。.!！]+$/,'').trim(),rest:s.slice(0,m.index).trim()};
}
function coverLines(text){
  const t=String(text||'').replace(/\s+/g,' ').trim(),chars=Array.from(t);
  check(chars.length>=2,'封面标题太短');
  check(chars.length<=24,'封面标题最多 24 字，请缩短');
  if(t.includes('\n')||chars.length<=10)return t;
  const mid=chars.length/2;let best=-1,score=1e9;
  for(let i=2;i<chars.length-2;i++)if('，,：:；;、！!？?。.'.includes(chars[i])){const d=Math.abs(i+1-mid);if(d<score){score=d;best=i}}
  if(best<0||score>mid*.7)return t;
  return chars.slice(0,best+1).join('')+'\n'+chars.slice(best+1).join('');
}
export function studioRoutes({DATA,readBody,sendJson,sendFile,requireUser,currentUser,videoAccess,projects}){
  return async function studio(req,res,url){
    const path=url.pathname.slice('/api/studio-v1'.length);
    // Media streams carry the bearer token in a query parameter: <video>/<audio> tags cannot
    // send Authorization headers, so fetch the whole file through fetch() otherwise.
    const media=path.match(/^\/works\/(film_[a-f0-9]{24})\/(movie|cover|page[1-4])$/);
    if(media){
      const token=url.searchParams.get('token');
      if(token&&!/^[A-Za-z0-9]+$/.test(token))return sendJson(res,401,{error:'请先登录'});
      const u=await currentUser(req,token);
      if(!u)return sendJson(res,401,{error:'请先登录'});
      const base=join(DATA,'studio-v1',u.id);
      let d;try{d=await read(join(base,media[1]+'.json'))}catch{return sendJson(res,404,{error:'找不到作品'})}
      const action=media[2];
      if(action==='movie'){
        if(!d.delivered)return sendJson(res,404,{error:'暂无成片'});
        const full=join(base,media[1]+'.'+d.delivered+'.mp4');
        if(url.searchParams.get('preview')==='1'){
          const pv=join(base,media[1]+'.'+d.delivered+'.preview.mp4');
          if(await stat(pv).catch(()=>null))return sendFile(req,res,pv,'video/mp4','bitboth.mp4','private, max-age=86400');
          makePreview(full,pv);
          // Cold start: never cache the full 1080x1920 fallback under the preview URL,
          // otherwise the browser keeps the big file and never upgrades to the small preview.
          return sendFile(req,res,full,'video/mp4','bitboth.mp4','private, no-store');
        }
        return sendFile(req,res,full,'video/mp4','bitboth.mp4','private, max-age=86400');
      }
      const version=action==='cover'?(d.coverVersion??d.printVersion):d.printVersion;
      if(!version||version!==d.version||(action!=='cover'&&(d.output!=='carousel'||Number(action.at(-1))>d.draft.slides.length)))return sendJson(res,404,{error:'暂无图片'});
      const png=join(base,media[1]+'.'+version+'.'+action+'.png');
      if(action==='cover'&&url.searchParams.get('thumb')==='1'){
        const th=join(base,media[1]+'.'+version+'.cover.thumb.jpg');
        if(await stat(th).catch(()=>null)||await makeThumb(png,th))return sendFile(req,res,th,'image/jpeg','cover.jpg','private, max-age=86400');
      }
      return sendFile(req,res,png,'image/png',action+'.png','private, max-age=86400');
    }
    const u=await requireUser(req),base=join(DATA,'studio-v1',u.id),method=req.method;
    await mkdir(base,{recursive:true});
    const answer=(v,status=200)=>sendJson(res,status,v);
    const body=async()=>{const buf=await readBody(req,160000);try{return JSON.parse(buf)}catch{check(false,'无效请求',400)}};
    const file=id=>join(base,id+'.json');
    const image=id=>join(base,id+'.png');
    const get=async id=>{try{return await read(file(id))}catch(e){if(e.code==='ENOENT')check(false,'找不到作品',404);throw e}};
    const status=d=>({id:d.id,name:d.draft.title||(d.seed?.angle?d.seed.angle+'｜':'')+String(d.seed?.brief||d.draft.brief||'未命名').slice(0,32),savedAt:d.savedAt,slides:d.draft.slides.length,
      coverVersion:d.coverVersion??(d.printVersion||0),coverIssue:d.coverIssue||'',coverModel:d.coverModel||'',plateIssue:d.plateIssue||'',coverRevision:d.coverRevision||0,
      output:d.output||'video',printVersion:d.printVersion||0,coverMode:d.coverMode||'',events:d.events||[],batchId:d.batchId||'',style:d.draft?.style||'',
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
    async function launch(d,writing,enqueue=false,coverOnly=false,redraw=''){
      const video=!d.output||d.output==='video';
      const id=d.id,mp4=v=>join(base,id+'.'+v+'.mp4');
      if(!writing)validate(d.draft);
      for(const v of [d.draft.bg,d.draft.logo,d.draft.reference])if(v)check(/^img_[a-f0-9]{24}$/.test(v)&&await stat(image(v)).catch(()=>null),'请重新上传图片');
      const mine=[...active.values()].filter(j=>j.owner===u.id);
      const busy=()=>[...active.values()].filter(j=>j.phase!=='queued'&&j!==job);
      // A batch may queue up to 20 angles for one account on top of its ordinary work.
      check(active.size<80&&mine.length<40,'已有较多任务在制作，请稍后重试',429);
      if(!coverOnly&&(video?d.delivered:d.printVersion)===d.version&&!writing)return status(d);
      const w={ownerId:u.id,rootId:d.rootId};
      const rights=videoAccess.info(u);
      check(coverOnly||!video||rights.plan==='unlimited'||!rights.trialRoot||rights.trialRoot===d.rootId,'请解锁更多作品或返修首条',402);
      if(writing)for(const key of ['bg','logo','reference'])check(!d.seed[key]||/^img_[a-f0-9]{24}$/.test(d.seed[key]),'无效图片');
      const job={progress:0,owner:u.id,phase:'queued'};
      const events=coverOnly?(d.events||[]).slice(-36):[],start=Date.now();
      function report(stage,values={}){
        const event={stage,elapsed:Date.now()-start,...values};
        events.push(event);
        const level=/FAILED|INVALID/.test(event.code)?'error':/^(?:MODEL_|HTTP_|IMAGE_|NETWORK|TIMEOUT|unavailable|NO_MATCH|DRAFT_RETAINED|FALLBACK|LAYOUT|LEGACY)/.test(event.code)?'warn':'log';
        console[level]('[bitboth]',JSON.stringify({id,version:d.version,...event}));
      }
      d={...d,events};
      report('queued',{code:coverOnly?'redraw':d.output||'video'});
      active.set(id,job);
      try{await put(file(id),d)}catch(e){active.delete(id);throw e}
      let r;
      const input=join(base,id+'.render'),dest=mp4(d.version),tmp=dest+'.part.mp4';
      (async()=>{
        let success=false;
        try{
          // Automatic recovery: transient story/cover/render failures retry up to 3 times with
          // a short backoff, keeping the same version so the user doesn't have to click retry.
          for(let attempt=0;attempt<3;attempt++){
            let retry=false;
            try{
              // Up to MAX_JOBS works run at once (MAX_OWNER per account); the rest wait in queue.
              while(busy().length>=MAX_JOBS||busy().filter(j=>j.owner===u.id).length>=MAX_OWNER)await new Promise(resolve=>setTimeout(resolve,300));
              job.phase=writing?'research':'cover';
              if(writing){
                const next=await plan(d.seed,{phase:v=>job.phase=v,report});
                report('sources',{code:next.provenance.mode,count:next.provenance.used});
                d={...d,draft:next,planned:true,error:'',reason:'',savedAt:new Date().toISOString()};
                await put(file(id),d);
              }
              validate(d.draft);
              job.phase='cover';
              const makePlate=!coverOnly&&d.output!=='cover'&&d.seed?.aiPlate&&d.draft.aiPlate!==false&&!d.draft.bg?'img_'+rand():'';
              const art={...d.draft,output:coverOnly?'cover':d.output||'video',reference:d.draft.reference||d.seed?.reference||'',referenceRole:d.draft.referenceRole||d.seed?.referenceRole||'style',
                artDirection:d.draft.artDirection||d.seed?.artDirection||'',makePlate,redraw};
              const fingerprint=createHash('sha256').update(JSON.stringify([coverBrief(art),art.reference,art.logo])).digest('hex');
              const oldVersion=d.coverVersion??(d.printVersion||0);
              const reuse=!coverOnly&&oldVersion&&fingerprint===d.artFingerprint&&d.coverMode==='MINIMAX'&&
                await stat(join(base,id+'.'+oldVersion+'.cover.png')).catch(()=>null);
              await put(input,{...art,reuse:!!reuse});
              const printed=await print(process.execPath,[printWorker,base,input,join(base,id+'.'+d.version)],{timeout:makePlate?300000:d.output==='carousel'?240000:150000,killSignal:'SIGKILL',maxBuffer:4*1024*1024});
              const result=JSON.parse(printed.stdout);
              if(!coverOnly&&!result.plate)d.plateIssue='';
              if(result.plate){
                report('plate',result.plate);
                if(result.plate.code==='OK')d.draft.bg=makePlate;
                d.plateIssue=imageErrors[result.plate.code]||'';
              }
              const cover=result.cover;
              if(reuse){
                await saveCopy(join(base,id+'.'+oldVersion+'.cover.png'),join(base,id+'.'+d.version+'.cover.png'));
              }
              report('cover',cover);
              if(cover.code==='OK'||cover.code==='REUSED'){
                d={...d,coverVersion:d.version,coverRevision:(d.coverRevision||0)+1,coverMode:'MINIMAX',coverModel:cover.model||d.coverModel,
                  artFingerprint:fingerprint,coverIssue:'',error:'',reason:''};
                if(!video&&!coverOnly||d.output==='cover')d.printVersion=d.version;
              }else{
                d={...d,coverVersion:oldVersion,coverIssue:imageErrors[cover.code]||imageErrors.IMAGE_FAILED};
                if(d.output==='cover'&&oldVersion!==d.version){d.error=d.coverIssue;d.reason=cover.code}
                if(!coverOnly&&d.output==='video')retry=true;
              }
              if(!coverOnly&&d.output==='carousel'){d.printVersion=d.version;report('pages',{code:'OK'});}
              await put(file(id),d);
              if(d.coverVersion===d.version)makeThumb(join(base,id+'.'+d.version+'.cover.png'),join(base,id+'.'+d.version+'.cover.thumb.jpg')).catch(()=>{});
              // A reprint on a delivered video also re-renders the film so its cover frame matches.
              const reprintVideo=coverOnly&&video&&d.delivered===d.version&&!d.coverIssue;
              if(!video||(coverOnly&&!reprintVideo)){if(!retry)break;continue}
              job.phase='rendering';
              r=videoAccess.reserve(u,w);
              check(r.kind!=='payment_required','请解锁更多作品或返修首条',402);
              const coverFile=d.coverVersion===d.version?join(base,id+'.'+d.version+'.cover.png'):'';
              await put(input,{...d.draft,coverFile:coverFile&&await stat(coverFile).catch(()=>null)?coverFile:'',plateAuto:!!makePlate&&d.draft.bg===makePlate});
              await encode([base,input,tmp],job,(stage,values)=>report(stage,values));
              await rename(tmp,dest);
              report('video',{code:'OK'});
              await put(file(id),{...d,delivered:d.version,error:''});
              makePreview(dest,join(base,id+'.'+d.version+'.preview.mp4'));
              success=true;break;
            }catch(e){
              const reason=job.phase==='rendering'?'RENDER_FAILED':job.phase==='cover'?'COVER_FAILED':e.code||'PLAN_FAILED';
              report(job.phase,{code:reason});
              if(e.trace&&!d.delivered&&!d.printVersion)d.draft.provenance=e.trace;
              console.error('[studio]',id,job.phase,reason);
              retry=true;
              if(attempt<2){
                report('retry',{code:'AUTO',attempt:attempt+1,wait:1200*(attempt+1)});
                await new Promise(resolve=>setTimeout(resolve,1200*(attempt+1)));
                continue;
              }
              if(job.phase!=='rendering'){
                await put(file(id),{...d,coverIssue:coverOnly?'重绘中断，原有文件已保留。请检查制作日志。':d.coverIssue,reason,error:coverOnly?d.error:job.phase==='cover'?'图像处理异常，分镜已保存。请查看制作日志后重试。':e.status?e.message:'脚本未生成，请重试。'});
                return;
              }
              await put(file(id),{...d,error:'合成失败，草稿和上次成片已保留。请检查字体、画面和编码服务后重试。'});
            }
            if(!retry)break;
          }
        }finally{
          try{
            if(r?.kind==='trial')videoAccess.conclude(u,{...w,terminal:true,activeJobs:0,hasDeliverable:success},r.ticket,success?'validated_video':'failed');
          }finally{
            active.delete(id);
            await Promise.all([...[input,tmp,...(success&&d.delivered&&d.delivered!==d.version?[mp4(d.delivered),join(base,id+'.'+d.delivered+'.preview.mp4'),join(base,id+'.'+d.delivered+'.cover.thumb.jpg')]:[])].map(f=>rm(f,{force:true})),rm(input+'.proj',{recursive:true,force:true})]);          }
        }
      })().catch(e=>console.error('[studio]',e.message));
      return {...status(d),error:''};
    }
    async function submit({draft,requestId},batchId=''){
      check(typeof requestId==='string'&&/^[a-f0-9]{24}$/.test(requestId),'请刷新后再试');
      const id='film_'+createHash('sha256').update(u.id+'/'+requestId).digest('hex').slice(0,24);
      check(!locks.has(id),'正在提交',409);
      locks.add(id);
      try{
        if(await stat(file(id)).catch(()=>null))return status(await get(id));
        check(typeof draft?.brief==='string'&&draft.brief.trim()&&draft.brief.length<=8000,'请提供选题或原文，最多8000字');
        check(Array.isArray(draft.slides)&&[3,4].includes(draft.slides.length),'请选择三幕或四幕');
        for(const k of ['bg','logo','reference'])check(!draft[k]||/^img_[a-f0-9]{24}$/.test(draft[k]),'图片引用无效');
        const output=['carousel','cover'].includes(draft.output)?draft.output:'video';
        const style=['auto','classic','mini'].includes(draft.style)?draft.style:'auto';
        const seed={...BitFilm.example(draft.slides.length*3),brief:draft.brief.trim(),title:'',source:String(draft.source||'').slice(0,36),url:String(draft.url||'').slice(0,500),
          output,style,aiPlate:draft.aiPlate===true,reference:draft.reference||'',referenceRole:draft.referenceRole==='person'?'person':'style',
          artDirection:String(draft.artDirection||'').trim().slice(0,360),web:draft.web!==false,direction:String(draft.direction||'').slice(0,1000),bg:draft.bg||'',logo:draft.logo||'',angle:String(draft.angle||'').slice(0,24),
          slides:draft.slides.map(()=>({head:'',body:'',a:'',b:'',quote:'',kind:'flow'}))};
        return await launch({id,rootId:id,output,batchId,version:1,draft:seed,seed,history:[],ownerId:u.id,savedAt:new Date().toISOString()},true,!!batchId);
      }finally{locks.delete(id)}
    }
    if(path==='/quick'&&method==='POST')return answer(await submit(await body()),202);
    // One topic in, N distinct reading angles out. Each angle later becomes a work's direction.
    if(path==='/angles'&&method==='POST'){
      const {brief,count,direction}=await body();
      check(typeof brief==='string'&&brief.trim()&&brief.length<=8000,'请提供选题，最多8000字');
      check(!agents.has(u.id),'导演正在处理上一条请求',429);
      agents.add(u.id);
      try{return answer(await angles({brief,count:Math.min(32,Math.max(1,Number(count)||4)),direction:String(direction||'').slice(0,1000)}))}
      finally{agents.delete(u.id)}
    }
    if(path==='/batch'&&method==='POST'){
      const {rows,requestId,draft}=await body();
      check(trial.plan==='unlimited','批量制作需要先解锁，仍可单独试做首条',402);
      // A row is either a topic string or {brief, direction, name} from the angle splitter.
      const rowOk=v=>typeof v==='string'?!!v.trim()&&v.length<=8000:!!v&&typeof v==='object'&&typeof v.brief==='string'&&!!v.brief.trim()&&v.brief.length<=8000;
      check(/^[a-f0-9]{24}$/.test(requestId)&&Array.isArray(rows)&&rows.length>0&&rows.length<=32&&rows.every(rowOk)&&new Set(rows.map(v=>typeof v==='string'?v:v.direction||v.brief)).size===rows.length,'请提供1到32条不重复的选题或角度');
      const items=[];
      for(const [i,row] of rows.entries()){
        const brief=typeof row==='string'?row:row.brief,angle=typeof row==='string'?'':String(row.direction||'').slice(0,1000),name=typeof row==='string'?'':String(row.name||'').slice(0,24);
        const extra=String(draft?.direction||'').trim();
        const direction=[angle,extra].filter(Boolean).join(' 补充要求：').slice(0,1000);
        const key=createHash('sha256').update(requestId+'/'+i).digest('hex').slice(0,24);
        try{items.push(await submit({draft:{...draft,brief,direction,angle:name},requestId:key},requestId))}
        catch(e){items.push({error:e.status?e.message:'提交失败，请稍后重试'})}
      }
      return answer({items},202);
    }
    if(path==='/images'&&method==='GET'){
      const items=(await readdir(base)).filter(x=>/^img_[a-f0-9]{24}\.png$/.test(x)).map(x=>x.slice(0,-4));
      return answer({items});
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
    // Generate a reusable background plate or logo directly into the asset library.
    if(path==='/images/generate'&&method==='POST'){
      const {kind,brief,style}=await body();
      check(['bg','logo'].includes(kind),'请选择生成底图或 Logo');
      check(trial.plan==='unlimited','生成素材需要先解锁',402);
      const topic=String(brief||'').trim().slice(0,240);
      check(kind==='logo'||!!topic,'请填写底图题材');
      const brand=String(style||'').trim().slice(0,24);
      const {loadImage,createCanvas}=await import('@napi-rs/canvas');
      let out;
      try{
        out=await generateImage({prompt:kind==='logo'?logoBrief({brand:brand||'孢子AI',artDirection:topic}):plateBrief({title:topic,artDirection:brand})});
      }catch(e){check(false,e.code&&imageErrors[e.code]?imageErrors[e.code]:'图像生成失败',502)}
      const id='img_'+rand();
      let bytes=out.bytes;
      if(kind==='logo'){
        const cut=stripBackdrop(out.img);
        const cv=createCanvas(cut.canvas.width,cut.canvas.height);cv.getContext('2d').drawImage(cut.canvas,0,0);
        bytes=await cv.encode('png');
      }
      await writeFile(image(id),bytes);
      console.log('[bitboth]',JSON.stringify({id,kind,stage:'asset',code:'OK',model:out.model,ms:out.ms}));
      return answer({id,kind,model:out.model},201);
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
    const m=path.match(/^\/works\/(film_[a-f0-9]{24})(?:\/(render|movie|status|retry|cover|page[1-4]|replan|reprint|breed))?$/);
    check(m,'未知操作',404);
    const [,id,action]=m;
    const mp4=v=>join(base,id+'.'+v+'.mp4');
    if(method==='GET'){
      const d=await get(id);
      if(action==='status')return answer(status(d));
      if(action==='cover'||action?.startsWith('page')){
        const version=action==='cover'?(d.coverVersion??d.printVersion):d.printVersion;
        check(version&&version===d.version&&(action==='cover'||d.output==='carousel'&&Number(action.at(-1))<=d.draft.slides.length),'暂无图片',404);
        return sendFile(req,res,join(base,id+'.'+version+'.'+action+'.png'),'image/png',action+'.png','private, no-store');
      }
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
        for(const f of await readdir(base))if(f.startsWith(id+'.'))await rm(join(base,f),{force:true});return answer({ok:true});
      }
      const payload=await body();
      if(action==='breed'&&method==='POST'){
        check(trial.plan==='unlimited','繁衍需要先解锁，仍可单独返修本条',402);
        const count=Number(payload.count);
        check([1,2,4,8,16,32].includes(count),'请选择 1、2、4、8、16 或 32 条');
        check(d.delivered===d.version||d.printVersion===d.version,'请先完成这条视频再繁衍');
        const parent={title:d.draft.title||'',angle:d.seed?.angle||'',direction:d.seed?.direction||''};
        const topic=String(d.seed?.brief||payload.brief||d.draft.brief||'').trim();
        check(topic,'缺少原始选题，无法繁衍');
        const angleReq=await angles({brief:topic,count,direction:`基于已做好的这条「${parent.title}」，延续它的选题、素材和表达优势，拆出 ${count} 个互不重复的新角度`});
        const list=angleReq.angles.slice(0,count);
        const requestId=String(payload.requestId||'');
        check(/^[a-f0-9]{24}$/.test(requestId),'请刷新后再试');
        const draft={web:payload.web!==false,direction:String(payload.direction||'').slice(0,1000),
          aiPlate:payload.aiPlate===true,artDirection:String(payload.artDirection||'').slice(0,360),
          referenceRole:payload.referenceRole==='person'?'person':'style',style:d.draft.style||'auto',
          bg:d.draft.bg||'',logo:d.draft.logo||'',reference:d.seed?.reference||d.draft.reference||'',
          slides:(d.draft.slides||[]).map(()=>({head:'',body:'',a:'',b:'',quote:'',kind:'flow'}))};
        // angles() returns {title, brief}. Refuse incomplete responses before enqueueing.
        check(list.length===count&&list.every(r=>typeof r?.title==='string'&&r.title.trim()&&typeof r.brief==='string'&&r.brief.trim()),'拆解角度不完整，请重试',502);
        const rows=list.map(({title,brief})=>({brief:topic,direction:'只做这一个角度「'+title+'」：'+brief+' 延续这条作品的选题与前作优势，不要展开其他角度。',name:title}));
        const items=[];
        for(const [i,row] of rows.entries()){
          const key=createHash('sha256').update(requestId+'/breed/'+i).digest('hex').slice(0,24);
          try{items.push(await submit({draft:{...draft,brief:row.brief,direction:row.direction,angle:row.name},requestId:key},requestId))}
          catch(e){items.push({error:e.status?e.message:'提交失败，请稍后重试'})}
        }
        return answer({items,angles:list},202);
      }
      check(payload.version===d.version,'已有更新，请重新打开作品',409);
      if(action==='reprint'&&method==='POST'){
        check(d.delivered===d.version||d.printVersion===d.version||(d.output==='cover'&&d.planned),'请先完成分镜');
        check(Number(payload.coverRevision||0)===(d.coverRevision||0),'封面已更新，请刷新后重试',409);
        let redraw=String(payload.redraw||'').trim().slice(0,360),next=d;
        const parsed=splitCoverRedraw(redraw);
        if(parsed.title){
          const cover=coverLines(parsed.title);
          next={...d,draft:{...d.draft,cover},savedAt:new Date().toISOString()};
          redraw=parsed.rest;
          await put(file(id),next);
        }
        // A single chat instruction may ask for a cover style change without a new title.
        // Keep it in artDirection so coverBrief passes it to the image model on reprint.
        if(redraw&&!/标题/.test(redraw)&&new RegExp(STYLE_WORDS_RE).test(redraw)){
          const style=redraw.replace(/^[，,。；;\s]+|[，,。；;\s]+$/g,'').slice(0,360);
          next={...next,draft:{...next.draft,artDirection:[next.draft.artDirection,style].filter(Boolean).join('；').slice(0,360)},savedAt:new Date().toISOString()};
          await put(file(id),next);
        }
        return answer(await launch(next,false,false,true,redraw),202);
      }
      if(action==='replan'&&method==='POST'){
        check(d.seed?.brief,'仅支持从选题生成的作品');
        const seed={...d.seed,web:true,bg:d.draft.bg,logo:d.draft.logo};
        return answer(await launch({...d,seed,planned:false,error:'',reason:'',version:d.version+1,savedAt:new Date().toISOString()},true),202);
      }
      if(action==='retry'&&method==='POST'){
        check(!d.delivered,'已有成片，请从精修返修',409);
        const writing=!d.planned&&(!d.draft.title||!d.draft.slides.every(s=>s.head&&s.body&&s.quote));
        const seed=d.seed||d.draft;
        check(!writing||typeof seed.brief==='string'&&seed.brief.trim(),'请重新输入选题');
        return answer(await launch({...d,seed,version:d.version+1,reason:'',error:'',savedAt:new Date().toISOString()},writing),202);
      }
      if(!action&&method==='PUT'){
        const {draft,history}=payload;
        if(d.seed&&draft){
          draft.provenance=d.draft.provenance;
          // A revision may add new 作者补充 references; keep them instead of reverting to the old list.
          if(!Array.isArray(draft.references)||!draft.references.length)draft.references=d.draft.references;
          for(const s of Array.isArray(draft.slides)?draft.slides:[]){
            if(!s||!Array.isArray(draft.references))continue;
            const ref=draft.references.find(r=>s.quote&&r.text.includes(s.quote));
            s.refId=ref?.id;s.credit=ref?.name||'手动编辑';
          }
        }
        check(Array.isArray(draft?.slides)&&[3,4].includes(draft.slides.length),'分镜格式错误');
        const next={...d,draft:{...draft,output:d.output||'video'},history,version:d.version+1,error:'',reason:'',savedAt:new Date().toISOString()};
        await put(file(id),next);return answer(status(next));
      }
      check(action==='render'&&method==='POST','操作不支持',405);
      return answer(await launch(d,false),202);
    }finally{locks.delete(id)}
  };
}
