import assert from 'node:assert/strict';
import {plan} from '../server/lib/story.mjs';
import {research} from '../server/lib/research.mjs';
const seed={...BitFilm.example(9),brief:'排队时为什么总觉得慢？',source:'',url:'',web:true};
delete process.env.RAIBBIT_AI_KEY;delete process.env.BITBOTH_REVIEW;
process.env.TAVILY_API_KEY='local-test';
const fetcher=async(url,opt)=>{
  assert.equal(url,'https://api.tavily.com/search');
  assert.equal(JSON.parse(opt.body).query,seed.brief);
  return Response.json({results:[
    {title:'实验',url:'https://example.org/q',content:'在设定的例子里，队伍一样长，每位顾客带的商品数量不同，结账用时不同。'},
    {title:'重复',url:'https://example.org/q',content:'在设定的示例里，队伍一样长'},
    {title:'拒绝',url:'javascript:alert(3)',content:'这段文本不应被接受。'}]});
};
const draft={title:'超市排队，为什么人少的队反而慢？',cover:'排队看人头，靠谱吗？',deck:'结账时瞄一眼购物车',
 slides:['看起来都一样长','有人买了一车','还得看购物量'].map((head,i)=>({head,kind:i?'focus':'contrast',a:'顾客',b:'商品',ref:1,
 punch:['先看人头','再看购物车','结账速度还看货'][i],body:[
  '中午写字楼下的快餐店门口排起长队，两条队看上去差不多长，可前面那队偏偏慢得像停住了。先别急着怪收银员，我们看看队伍里每个人手里拿了什么。',
  '同样长的两条队，快慢可能完全不同。前面的人买得少，收银员几下就结完；有人点了一大堆商品，后面的人只能慢慢等，结账用时被一件件商品拉长。',
  '所以别只数人头，还要看每个人手里拿多少。结账速度不只取决于队伍长短，更取决于前面的人要买多少东西，购物量才是这段等待里最容易被忽略的变量。'
 ][i]}))};
const answer=x=>Response.json({choices:[{message:{content:JSON.stringify(x)}}]});
let n=0;
const d=await plan(seed,{fetcher,chat:async()=>answer(++n===1?draft:{...draft,title:'排队能节省92分钟'})});
assert.equal(n,2);assert.equal(d.title,draft.title);assert.equal(d.provenance.reviewed,false);
assert.equal(d.provenance.used,1);assert.equal(d.provenance.found.length,1);
assert(d.slides.every(s=>s.refId===1));
const revised=await plan(seed,{fetcher,chat:async()=>answer(draft)});assert.equal(revised.provenance.reviewed,true);
let calls=0;
await plan({...seed,web:false},{chat:async()=>answer(draft),fetcher:()=>calls++});assert.equal(calls,0);
const failed=await research('排队',async()=>new Response('',{status:429}));
assert.equal(failed.web,'unavailable');assert(failed.events.some(e=>e.code==='HTTP_429'));
delete process.env.TAVILY_API_KEY;
const empty=await research('排队',async()=>Response.json({query:{search:[]}}));assert.equal(empty.web,'empty');
const fallback=await research('脑机接口',async url=>url.includes('wikipedia')?Response.json({query:{search:[{title:'不相关',snippet:'该结果需被丢弃',pageid:2}]}}):Response.json({resultList:{result:[{doi:'10.123/example',title:'example',abstractText:'The supplied abstract for testing'}]}}));
assert.equal(fallback.refs.length,1);assert.equal(fallback.refs[0].provider,'EuropePMC');
assert(!JSON.stringify(fallback.events).includes('abstract'));
console.log('PASS web off / 429 / empty / keyless article / dedupe / invalid URL / cited sources / revision rejected and retained / valid review');
