// Offline provider for publish-local.sh only. Never route requests carrying real credentials.
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
const {createCanvas}=createRequire(new URL('../server/package.json',import.meta.url))('@napi-rs/canvas');
if(process.env.BITBOTH_IMAGE_KEY!=='local-test-fixture'||process.env.RAIBBIT_HOST!=='127.0.0.1'||process.env.RAIBBIT_AI_KEY)throw Error('local test only');
const original=globalThis.fetch;
globalThis.fetch=async (url,init)=>{
  if(!String(url).includes('/images/'))return original(url,init);
  assert.match(String(url),/^https:\/\/api\.minimaxi\.com\/v1\/images\/(generations|edits)$/);
  assert.equal(init.headers.authorization,'Bearer local-test-fixture');
  const b=JSON.parse(init.body);
  assert.equal(b.model,'MiniMax-H3-Image');
  assert.equal(b.size,'1080x1920');
  assert.equal(b.n,1);
  assert.equal(b.response_format,'b64_json');
  assert.equal(b.output_format,'png');
  if(url.endsWith('edits'))assert.match(b.images[0].image_url,/^data:image\/png;base64,/);
  else assert.equal(b.images,undefined);
  if(b.prompt.includes('QA_REJECT'))return Response.json({data:[{error:{message:'private-failure'}}]});
  const c=createCanvas(1080,1920),ctx=c.getContext('2d');
  ctx.fillStyle='#'+randomBytes(3).toString('hex');ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='white';ctx.font='bold 76px sans-serif';ctx.fillText('LOCAL TEST ONLY',110,950);
  return Response.json({data:[{b64_json:c.toBuffer('image/png').toString('base64')}]});
};
