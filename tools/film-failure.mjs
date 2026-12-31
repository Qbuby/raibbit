// Use only with a disposable local server with ffmpeg intentionally absent from PATH.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import '../src/film.js';
const b='http://127.0.0.1:48707/api';
const headers={'content-type':'application/json'};
async function call(path,body,expect=200){
  const r=await fetch(b+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
  assert.equal(r.status,expect);return r.json()
}
const {token}=await call('/auth/register',{username:'qa'+randomBytes(5).toString('hex'),password:randomBytes(10).toString('hex')},201);
headers.authorization='Bearer '+token;
const {id,version}=await call('/studio-v1/works',{draft:BitFilm.example(9)},201);
const base='/studio-v1/works/'+id;
await call(base+'/render',{version:4},409);
await call(base+'/render',{version},202);
for(let n=0;n<100;n++){
  const s=await call(base+'/status');
  if(!s.job){assert.ok(s.error);assert.equal(s.delivered,0);break}
  await new Promise(r=>setTimeout(r,100));
}
assert.equal((await call('/video-access')).trialState,'available');
console.log('PASS encoder failure returns trial, stale version rejected, no deliverable');
