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
}
const daily={...base,brief:'排队为什么慢？',slides:base.slides.slice(0,3)};
let i=0;
const panels=[['中午排队','快餐店挤满了人。',1,'中午','排队'],['两条队','同样长的队伍，快慢可能不同。',1,'排队','速度'],['谁买得少','结账还要看每个人的购物量。',1,'购物量','结账']];
const d=await plan(daily,{chat:async()=>++i===1?response('回复不规范'):response('<think>x</think>\n```json\n'+JSON.stringify({title:'排队的诀窍',panels})+'\n```')});
assert.equal(i,2);assert.equal(d.provenance.mode,'model');assert.equal(d.slides.length,3);
await assert.rejects(plan(daily,{chat:async()=>response('{"reply":"补充"}')}),{code:'INVALID_STORY'});
const wrong=structuredClone(panels);wrong[1][1]='能节省72分钟';
await assert.rejects(plan(daily,{chat:async()=>response(JSON.stringify({panels:wrong}))}),{code:'INVALID_STORY'});
const other=await plan({...daily,brief:'早餐时间，客人排队。午餐时间，客人打包。晚餐时间，店主收摊。'},{chat:async()=>new Response('',{status:503})});
assert.equal(other.provenance.mode,'extract');
const save=process.env.TAVILY_API_KEY;
try{
  process.env.TAVILY_API_KEY='fixture';
  let calls=0;
  const fetcher=async(url,opts)=>{calls++;assert(!JSON.parse(opts.body).query.includes('信雅达'));return Response.json({results:[{url:'https://example.org/test',content:'超市里排起了队。'}]})};
  const chat=async()=>response(JSON.stringify({panels}));
  await plan(daily,{chat,fetcher});assert.equal(calls,0);
  const fromWeb=await plan({...daily,web:true},{chat,fetcher});
  assert.equal(calls,1);assert.equal(fromWeb.references[0].url,'https://example.org/test');
}finally{if(save)process.env.TAVILY_API_KEY=save;else delete process.env.TAVILY_API_KEY}
console.log('PASS: original 9/12s, intent split, reply-only, JSON repair, ungrounded numbers, extractive route, optional search protocol');
