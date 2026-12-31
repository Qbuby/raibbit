import assert from 'node:assert/strict';
import {direct,validate} from '../server/lib/director.mjs';
import {openVideoAccess} from '../server/store/video-access.mjs';
import {createRequire} from 'node:module';
const {createCanvas}=createRequire(new URL('../server/package.json',import.meta.url))('@napi-rs/canvas');
const draft=BitFilm.example(12);
for(const len of [9,12]){
  const canvas=createCanvas(1080,1920),d=BitFilm.example(len);
  validate(d);
  for(const theme of ['night','paper']){
    d.tone=theme;d.top=20;d.bottom=22;
    for(const kind of Object.keys(BitFilm.kinds)){
      d.slides[0]={...d.slides[0],kind,head:'字'.repeat(24),body:'文'.repeat(54),a:'100',b:'人'};
      BitFilm.draw(canvas,d,1.8);
    }
  }
}
function bad(fn){const d=structuredClone(draft);fn(d);assert.throws(()=>validate(d))}
bad(d=>d.slides[2].quote='虚构引文');
bad(d=>d.slides[2].body='一共700人');
bad(d=>d.slides[2].body='机构与论文信息待补');
bad(d=>d.slides[0].head='过长'.repeat(24));
bad(d=>d.slides[2].body=d.slides[1].body);
bad(d=>d.slides[0].kind='eval');
const test=edits=>direct({draft,scope:2,request:'只改第二幕'},async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({reply:'完成',edits})}}]})}));
assert(!(await test([{index:3,head:'越界'}])).proposal);
assert(!(await test([{index:2,body:'实验涉及300人'}])).proposal);
const good=await test([{index:2,head:'第二幕',rootId:'fake'}]);
assert.equal(good.proposal.slides[1].head,'第二幕');
assert(!good.proposal.slides[1].rootId);
assert.deepEqual(good.proposal.slides[0],draft.slides[0]);
const db=openVideoAccess(':memory:'),u={id:'usr'},w={ownerId:u.id,rootId:'film_demo'};
const r=db.reserve(u,w);db.conclude(u,{...w,activeJobs:0,terminal:true,hasDeliverable:false},r.ticket,'failed');
assert.equal(db.info(u).trialState,'available');
console.log('PASS 9/12s, 2 themes, 15 animations, maximum text, evidence, repeats, scopes, allowlist, failed trial');
