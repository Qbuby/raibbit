// Use only against a fresh, isolated server with RAIBBIT_AI_KEY empty.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import '../src/film.js';
const root='http://127.0.0.1:48705/api';
const headers={'content-type':'application/json'};
const key=()=>randomBytes(12).toString('hex');
async function call(path,body){
 const r=await fetch(root+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
 const v=await r.json();assert(r.ok,JSON.stringify(v));return v;
}
const account=await call('/auth/register',{username:'qa'+key().slice(0,9),password:key()});
headers.authorization='Bearer '+account.token;
const path='/studio-v1/works/';
async function poll(id){
 for(let n=0;n<140;n++){
   const s=await call(path+id+'/status');
   if(!s.job)return await call(path+id);
   await new Promise(r=>setTimeout(r,500));
 }
 throw Error('timed out');
}
const blank={...BitFilm.example(12),source:'作者提供材料',url:'',brief:'为什么雨后天空有彩虹？',title:'',slides:Array.from({length:4},()=>({kind:'flow',head:'',a:'',b:'',body:'',quote:''}))};
const req={requestId:key(),draft:blank};
const failed=await call('/studio-v1/quick',req);
assert((await poll(failed.id)).error);
assert.equal((await call('/studio-v1/quick',req)).id,failed.id);
assert.equal((await call('/video-access')).trialState,'available');
console.log('PASS provider unavailable: explicit failure, idempotent submission, trial available');
const legacy={...blank,brief:readFileSync(new URL('./film-case.txt',import.meta.url),'utf8').trim()};
const old=await call('/studio-v1/works',{draft:legacy});
const retried=await call(path+old.id+'/retry',{version:old.version});
assert.equal(retried.id,old.id);
const ready=await poll(old.id);
assert.equal(ready.delivered,2,JSON.stringify(ready.error));
assert(ready.draft.title&&ready.draft.slides.every(s=>s.body&&s.quote));
assert.equal((await call('/video-access')).trialRoot,old.id);
console.log('PASS previously saved blank work repaired under original id and delivered, without retyping or changing ownership');
