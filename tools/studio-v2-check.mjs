// Studio v2 end-to-end without paid calls: mock LLM (story + model-written visuals), a temp data dir,
// a real Hyperframes render (auto style) and carousel pages (classic style).
import {createServer} from 'node:http';
import {spawn, execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const ok=(name,cond,extra)=>{if(cond){pass++;console.log('  PASS',name)}else{fail++;console.log('  FAIL',name,extra?JSON.stringify(extra).slice(0,400):'')}};

const story={
  title:'同一条队，换到旁边怎么就更慢了？',
  cover:'换一列，\n怎么就更慢了？',
  deck:'收银台前的隐形差距',
  tag:'排队观察',
  alternatives:['同一条队，换到旁边就慢了？','排队快慢不只看前面几个人','收银台前的慢，是怎么传到你身上的'],
  slides:[
    {head:'换个窗口，\n队伍怎么变慢了？',body:'同一家店、同样长的队，你换到旁边那一列，却像被按了慢放。差别往往不在人数，而在每个人手里拿着什么，以及收银员要扫多少下。',punch:'快慢藏在购物车里',role:'现象',hud:'快慢不在人数，在购物车',visual:'compare',compare:{left:{label:'你在的队',points:['前面只拿了两样']},right:{label:'旁边的队',points:['有人推着满车']}},mark:['慢放'],ref:1},
    {head:'买个面包，\n结账要多久？',body:'有人只买一个面包，扫码、付款，几十秒就能走；有人推着满满一车，一件件扫码、装袋，前面一个人就能把整列队伍拖慢好几分钟。',punch:'前一个人能拖慢整列',role:'原理与数据',hud:'前面一个人，能拖慢一整列',visual:'stats',stats:[{value:'几十秒',label:'买一个面包的结账时间',tag:'常见'},{value:'好几分钟',label:'一车商品拖慢的时间',tag:'常见'}],mark:['一车'],ref:1},
    {head:'同样的队，\n为什么你会选错？',body:'所以只看前面有几个人并不准。你看到的是队伍的长度，收银台真正处理的是商品的数量。选队时忽略购物车，就等于只看了半张成绩单。',punch:'只看人数等于看半张卷',role:'证据与限制',hud:'队伍长度不等于结账速度',visual:'flow',flow:['看前面有几个人','忽略购物车','结账速度不同'],mark:['成绩单'],ref:1},
    {head:'下次排队，\n先看什么？',body:'下次排队，先看购物车：每个人手里拿的东西多不多。大多是便当和饮料，这队通常快；有人推着满车商品，就要多留一点时间。当然，收银员熟练程度也会影响速度。',punch:'先看购物车再选队',role:'判断',hud:'先看购物车，再决定站哪列',visual:'stats',stats:[{value:'三件',label:'快速判断看什么',tag:'经验'},{value:'一眼',label:'扫购物车的时间',tag:'经验'}],mark:['看购物车'],poll:['看人数','看购物车','看运气'],ref:1}
  ]
};
const visuals={slides:[
  {index:1,html:'<div class="tile" style="left:0;top:0;width:450px;height:524px" data-reveal="1"><h4>你在的队</h4><p>前面的人只拿了两样东西</p></div><div class="tile" style="left:502px;top:0;width:450px;height:524px" data-reveal="2"><h4>旁边的队</h4><p>有人推着满满一车商品</p></div><svg viewBox="0 0 952 524" data-reveal="3"><path d="M450 262 H502" stroke="#ffd98a" stroke-width="5" fill="none"/></svg>'},
  {index:2,html:'<div class="stat" style="left:0;top:60px;width:452px;height:200px" data-reveal="1"><div class="l"><span>买一个面包的结账时间</span><small>常见</small></div><div class="n"><span class="v sans">几十秒</span></div></div><div class="stat" style="left:500px;top:60px;width:452px;height:200px" data-reveal="2"><div class="l"><span>一车商品拖慢的时间</span><small>常见</small></div><div class="n"><span class="v sans">好几分钟</span></div></div><div class="callout" style="left:320px;top:330px" data-reveal="3"><b>差别</b><br>商品数量决定扫码时长</div>'},
  {index:3,html:'<div class="row" data-reveal="1"><div class="col tile" style="position:relative;height:160px"><h4>看前面有几个人</h4><p>只看到队伍长度</p></div><div class="col tile" style="position:relative;height:160px"><h4>忽略购物车</h4><p>漏掉商品数量</p></div><div class="col tile" style="position:relative;height:160px"><h4>结账速度不同</h4><p>结果自然选错</p></div></div><div class="callout" style="left:280px;top:360px" data-reveal="2"><b>真正的变量</b><br>收银台要处理的商品数</div>'},
  {index:4,html:'<div class="tile" style="left:0;top:0;width:400px;height:524px" data-reveal="1"><h4>先看购物车</h4><p>手里东西多不多</p><div class="big" style="margin-top:24px;font-size:56px">一眼</div></div><div class="tile" style="left:430px;top:0;width:522px;height:250px" data-reveal="2"><h4>便当和饮料</h4><p>这队通常快</p></div><div class="tile" style="left:430px;top:274px;width:522px;height:250px" data-reveal="3"><h4>满车商品</h4><p>多留一点时间</p></div>'}
]};
let calls={story:0,visuals:0};
const mock=createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);
  const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const sys=body.messages?.[0]?.content||'';
  let answer;
  if(sys.includes('画面设计师')){calls.visuals++;answer=visuals}
  else if(sys.includes('短视频主编')){calls.story++;answer=story}
  else if(sys.includes('检索词')){answer={web:[],terms:[],medical:[]}}
  else answer={reply:'测试桩'};
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:typeof answer==='string'?answer:JSON.stringify(answer)}}]}));
});
await new Promise(r=>mock.listen(0,'127.0.0.1',r));
const mockPort=mock.address().port;
const DATA=mkdtempSync(join(tmpdir(),'rb-v2-'));
const PORT=43000+Math.floor(Math.random()*1500);
const BASE=`http://127.0.0.1:${PORT}`;
const env={...process.env,RAIBBIT_DATA:DATA,PORT:String(PORT),RAIBBIT_HOST:'127.0.0.1',RAIBBIT_CAN_RECONCILE:'1',
  RAIBBIT_AI_KEY:'local-test',RAIBBIT_AI_BASE:`http://127.0.0.1:${mockPort}/v1`,RAIBBIT_AI_MODEL:'DeepSeek-Flash',RAIBBIT_AI_IMG_MODEL:'MiniMax-H3-Image',
  BITBOTH_IMAGE_KEY:'',BITBOTH_IMAGE_REGION:'',TAVILY_API_KEY:''};
const srv=spawn(process.execPath,['server/index.mjs'],{cwd:ROOT,env,stdio:['ignore','pipe','pipe']});
let logs='';srv.stdout.on('data',d=>{logs+=d});srv.stderr.on('data',d=>{logs+=d});
const api=async(path,body,token,method)=>{
  const r=await fetch(BASE+path,{method:method||(body?'POST':'GET'),headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  const ct=r.headers.get('content-type')||'';const data=ct.includes('json')?await r.json():await r.arrayBuffer();
  if(!r.ok)throw Object.assign(Error(data?.error||('HTTP '+r.status)),{status:r.status,data});
  return data;
};
try{
  for(let i=0;i<80;i++){try{if((await fetch(BASE+'/api/health')).ok)break}catch{}await sleep(200)}
  const reg=await api('/api/auth/register',{username:'v2_'+Math.floor(Math.random()*1e6),password:'pass1234'});
  const token=reg.token;ok('registered',!!token);
  const blank={head:'',body:'',a:'',b:'',quote:'',kind:'flow'};
  const rid=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
  const start=async(style,output)=>{
    const d=await api('/api/studio-v1/quick',{requestId:rid(),draft:{brief:'为什么同一条队，换到旁边就慢了？',source:'',url:'',direction:'',output,style,web:false,aiPlate:false,artDirection:'',referenceRole:'style',slides:[blank,blank,blank,blank]}},token);
    return d.id;
  };
  const wait=async(id,test,ms=200000)=>{
    const t0=Date.now();let st;
    while(Date.now()-t0<ms){
      st=await api('/api/studio-v1/works/'+id+'/status',null,token);
      if(st.job){await sleep(1500);continue}
      if(test(st))return st;
      if(st.error||/FAILED/.test(JSON.stringify(st.events?.slice(-3))))return st;
      await sleep(1500);
    }
    return st;
  };
  // 1) auto video
  const id=await start('auto','video');
  const st=await wait(id,s=>s.delivered===s.version);
  ok('auto video delivered',st.delivered===st.version,{err:st.error,reason:st.reason,events:st.events?.slice(-6)});
  ok('compose DIRECT reported',(st.events||[]).some(e=>e.stage==='compose'&&e.code==='DIRECT'&&e.count===4),st.events?.filter(e=>e.stage==='compose'));
  ok('no LAYOUT/FALLBACK events',!(st.events||[]).some(e=>['FALLBACK','LAYOUT','LEGACY'].includes(e.code)),st.events?.filter(e=>e.stage==='compose'));
  const mp4=new Uint8Array(await api('/api/studio-v1/works/'+id+'/movie',null,token));
  const f=join(DATA,'check.mp4');writeFileSync(f,mp4);
  const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',f])).streams[0];
  ok('mp4 1080x1920 h264 15.1s',meta.width===1080&&meta.height===1920&&meta.codec_name==='h264'&&Math.abs(+meta.duration-15.1)<0.2,{w:meta.width,h:meta.height,d:meta.duration,frames:meta.nb_frames});
  ok('story+visuals mocked once each',calls.story>=1&&calls.visuals>=1,calls);
  // 2) classic carousel pages through the new composer
  const id2=await start('classic','carousel');
  const st2=await wait(id2,s=>s.printVersion===s.version&&!s.job);
  ok('carousel pages ready',st2.printVersion===st2.version,{err:st2.error,reason:st2.reason,events:st2.events?.slice(-5)});
  let pages=0;
  for(let i=1;i<=4;i++){
    try{const png=new Uint8Array(await api('/api/studio-v1/works/'+id2+'/page'+i,null,token));const dv=new DataView(png.buffer);if(dv.getUint32(16)===1080&&dv.getUint32(20)===1920&&png.length>20000)pages++}catch(e){console.log('page',i,e.message)}
  }
  ok('4 carousel pages 1080x1920',pages===4,{pages});
  console.log('  summary',pass,'pass',fail,'fail');
}catch(e){fail++;console.error('E2E ERROR',e.stack||e.message);console.log('--- server log tail ---\n'+logs.slice(-2500))}
finally{
  srv.kill();mock.close();
  try{rmSync(DATA,{recursive:true,force:true})}catch{}
  process.exit(fail?1:0);
}
