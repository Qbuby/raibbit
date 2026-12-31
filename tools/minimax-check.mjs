import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {settings,generateImage,coverBrief} from '../server/lib/minimax-image.mjs';
const {createCanvas}=createRequire(new URL('../server/package.json',import.meta.url))('@napi-rs/canvas');
const base='https://api.minimaxi.com/v1';
const env={RAIBBIT_AI_BASE:base,RAIBBIT_AI_KEY:'local-test-chat',BITBOTH_IMAGE_KEY:'local-test-image'};
assert.equal(settings(env).key,env.BITBOTH_IMAGE_KEY);
assert.equal(settings({...env,BITBOTH_IMAGE_KEY:''}).key,env.RAIBBIT_AI_KEY);
for(const RAIBBIT_AI_BASE of ['http://api.minimaxi.com/v1','https://relay.invalid/v1','https://api.minimaxi.com.invalid']){
  assert.throws(()=>settings({RAIBBIT_AI_BASE,RAIBBIT_AI_KEY:'test'}),{code:'IMAGE_CONFIG'});
}
assert.throws(()=>settings({...env,BITBOTH_IMAGE_MODEL:'text'}),{code:'IMAGE_MODEL'});
assert.throws(()=>settings({...env,BITBOTH_IMAGE_KEY:'',BITBOTH_IMAGE_REGION:'io'}),{code:'IMAGE_CONFIG'});
const bytes=createCanvas(1080,1920).toBuffer('image/png');
const small=createCanvas(10,10).toBuffer('image/png');
const prompt=coverBrief({cover:'为什么总选错队？',title:'排队人数',slides:[{a:'人多',b:'人少'}]},'暖色');
assert.match(prompt,/为什么总选错队？/);assert.match(prompt,/暖色/);
for(const reference of [null,bytes]){
  const result=await generateImage({env,prompt,reference,fetcher:async(url,req)=>{
    const b=JSON.parse(req.body);
    assert.equal(req.redirect,'error');assert.equal(req.headers.authorization,'Bearer local-test-image');
    assert.equal(url,base+'/images/'+(reference?'edits':'generations'));
    assert.equal(b.model,'MiniMax-H3-Image');
    assert.equal(b.images?.[0].image_url,reference?'data:image/png;base64,'+bytes.toString('base64'):undefined);
    assert.equal(b.prompt,prompt);
    return Response.json({data:[{b64_json:bytes.toString('base64')}]});
  }});
  assert.deepEqual(result.bytes,bytes);
}
for(const [http,body,code] of [
  [401,{},'IMAGE_AUTH'],[402,{},'IMAGE_QUOTA'],[403,{},'IMAGE_PERMISSION'],[429,{},'IMAGE_RATE'],
  [400,{error:{message:'private-failure'}},'IMAGE_INVALID'],[500,{},'IMAGE_UPSTREAM'],
  [200,{base_resp:{status_code:1008}},'IMAGE_QUOTA'],
  [200,{data:[{error:{message:'private-failure'}}]},'IMAGE_REJECTED'],
  [200,{data:[{b64_json:small.toString('base64')}]},'IMAGE_FORMAT'],[200,{},'IMAGE_FORMAT']
]){
  await assert.rejects(generateImage({env,prompt,fetcher:async()=>Response.json(body,{status:http})}),
    e=>e.code===code&&!/private-failure|local-test/.test(e.message));
}
await assert.rejects(generateImage({env,prompt,reference:small,fetcher:()=>assert.fail()}),{code:'IMAGE_REFERENCE'});
await assert.rejects(generateImage({env,prompt,fetcher:()=>{throw new DOMException('private-failure','TimeoutError')}}),{code:'IMAGE_TIMEOUT'});
process.env.RAIBBIT_AI_BROWSER_FALLBACK='1';process.env.RAIBBIT_AI_KEY='test-never-leak';
const {aiStatus}=await import('../server/lib/ai-proxy.mjs');
assert.equal(aiStatus().browserKey,'');assert.equal(aiStatus().browserFallback,false);
console.log('PASS MiniMax native request, edited reference, exact PNG bytes, configuration, error and credential boundaries (mock)');
