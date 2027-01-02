import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {plan,splitIntent} from '../server/lib/story.mjs';
import {validate} from '../server/lib/director.mjs';
const req=readFileSync(new URL('./film-case.txt',import.meta.url),'utf8').trim();
const base={...BitFilm.example(12),source:'',url:'',brief:req};
const {subject,style}=splitIntent(req);
assert(!subject.includes('信雅达'));assert(style.includes('信雅达'));
const response=content=>Response.json({choices:[{message:{content}}]});
for(const n of [3,4]){
  const d=await plan({...base,slides:base.slides.slice(0,n)},{chat:async()=>response('{"reply":"没有材料"}')});
  assert.equal(validate(d).slides.length,n);assert.equal(d.provenance.mode,'editorial');
  assert(!d.brief.includes('信雅达'));
  assert(d.slides.every(s=>s.body.length>=40&&s.body.length<=170));
  assert(d.slides.some(s=>s.visual),'editorial cards carry visual data');
}
const daily={...base,brief:'排队为什么慢？',slides:base.slides.slice(0,3)};
let i=0;
const P1='中午的写字楼下面，快餐店门口排起了长队。队伍看起来都差不多长，可你前面那队偏偏慢得像停住了，这是为什么？';
const P2='同样长的两条队，快慢可能完全不同。前面的人买得少，收银员几下就结完；有人点了一大堆，后面的人只能慢慢等。';
const P3='所以别只数人头，还要看每个人手里拿多少。结账速度不只取决于队伍长短，更取决于前面的人要买多少东西。';
const panels=[['中午排队',P1,1,'中午','排队'],['两条队',P2,1,'排队','速度'],['谁买得少',P3,1,'购物量','结账']];
const d=await plan(daily,{chat:async()=>++i===1?response('回复不规范'):response('<think>x</think>\n```json\n'+JSON.stringify({title:'排队的诀窍',panels})+'\n```')});
assert.equal(i,2);assert.equal(d.provenance.mode,'model');assert.equal(d.slides.length,3);
// A rule violation is repaired in the full format first, so cover, deck and punch survive.
const full={title:'排队的诀窍',cover:'人少的队，\n怎么更慢？',deck:'先看购物车',tag:'排队观察',slides:panels.map(([head,body,ref,a,b],k)=>({head,body,ref,a,b,punch:['先看人头','再看购物车','结账速度还看货'][k],kind:k?'focus':'contrast'}))};
full.slides[2]={...full.slides[2],role:'判断',hud:'快慢不只看人头，还看购物车',visual:'flow',flow:['看队伍长度','看购物车','看结账速度'],mark:['结账速度'],poll:['先看人头','先看购物车','看运气']};
const broken=structuredClone(full);broken.slides[0].body='午'.repeat(171);
let j=0;
const repaired=await plan(daily,{chat:async()=>++j===1?response(JSON.stringify(broken)):response(JSON.stringify(full))});
assert.equal(j,2);assert.equal(repaired.cover,full.cover);assert.equal(repaired.deck,full.deck);assert.equal(repaired.slides[0].punch,full.slides[0].punch);
assert.equal(repaired.slides[2].visual,'flow');assert.deepEqual(repaired.slides[2].flow,['看队伍长度','看购物车','看结账速度']);assert.deepEqual(repaired.slides[2].mark,['结账速度']);assert.deepEqual(repaired.slides[2].poll,['先看人头','先看购物车','看运气']);assert.equal(repaired.tag,'排队观察');
// Every over-long slide is reported at once, not one per retry.
const broken2=structuredClone(full);broken2.slides[0].body='午'.repeat(171);broken2.slides[1].body='午'.repeat(173);
let k=0,repair='';const events=[];
const allFixed=await plan(daily,{chat:async req=>++k===1?response(JSON.stringify(broken2)):(repair=req.messages.at(-1).content,response(JSON.stringify(full))),report:(stage,values)=>events.push({stage,...values})});
assert.equal(k,2);assert.match(repair,/第1幕正文171字/);assert.match(repair,/第2幕正文173字/);assert.equal(allFixed.cover,full.cover);
// Each rejected turn is recorded with the validator's reason, so the work log explains the retry.
assert(events.some(e=>e.stage==='draft'&&e.code==='REJECTED'&&/正文/.test(e.detail)));assert(events.at(-1).code==='OK');
await assert.rejects(plan(daily,{chat:async()=>response('{"reply":"补充"}')}),{code:'INVALID_STORY'});
const wrong=structuredClone(panels);wrong[1][1]='同样长的两条队，快慢可能完全不同。要是只按人头算，你觉得能节省72分钟，其实还要看购物车。';
await assert.rejects(plan(daily,{chat:async()=>response(JSON.stringify({panels:wrong}))}),{code:'INVALID_STORY'});
// v2 guards: marks must be copied from the slide, visuals are closed sets, style values are checked.
assert.throws(()=>validate({...repaired,slides:repaired.slides.map((s,x)=>x===2?{...s,mark:['并不存在的词']}:s)}),/批注词/);
assert.throws(()=>validate({...repaired,slides:repaired.slides.map((s,x)=>x===2?{...s,visual:'wave'}:s)}),/画面类型不支持/);
assert.throws(()=>validate({...repaired,style:'fancy'}),/画面风格不支持/);
assert.throws(()=>validate({...repaired,slides:repaired.slides.map((s,x)=>x===2?{...s,hud:'马斯克保证已经攻克癌症'}:s)}),/未经证实|转述/);
const v2=validate({...repaired,style:'classic'});
assert.equal(v2.style,'classic');
const other=await plan({...daily,brief:'早餐时间，客人排队。午餐时间，客人打包。晚餐时间，店主收摊。'},{chat:async()=>new Response('',{status:503})});
assert.equal(other.provenance.mode,'extract');
const save=process.env.TAVILY_API_KEY;
try{
  process.env.TAVILY_API_KEY='fixture';
  let calls=0;
  const fetcher=async(url,opts)=>{calls++;assert(!JSON.parse(opts.body).query.includes('信雅达'));return Response.json({results:[{url:'https://example.org/test',content:'超市里排起了队。'}]})};
  const chat=async()=>response(JSON.stringify({panels}));
  await plan({...daily,web:false},{chat,fetcher});assert.equal(calls,0);
  const fromWeb=await plan(daily,{chat,fetcher});
  assert.equal(calls,1);assert.equal(fromWeb.references[0].url,'https://example.org/test');
}finally{if(save)process.env.TAVILY_API_KEY=save;else delete process.env.TAVILY_API_KEY}
console.log('PASS: dense 3/4 scenes, editorial cards, intent split, reply-only, JSON repair, v2 visual data, ungrounded numbers, extractive route, optional search protocol');
