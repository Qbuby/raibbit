"""Local UI acceptance. Only point this at the temporary server from publish-local.sh."""
import zipfile
import os,secrets,struct,json,hashlib,time
from pathlib import Path
from playwright.sync_api import sync_playwright
base='http://127.0.0.1:48709'
out=Path(os.environ['RAIBBIT_DATA'])
assert os.environ.get('RAIBBIT_CAN_RECONCILE')=='1' and not os.environ.get('RAIBBIT_AI_KEY')
def png(f):
 data=f.read_bytes()
 assert data[:8]==b'\x89PNG\r\n\x1a\n' and struct.unpack('>II',data[16:24])==(1080,1920)
 return hashlib.sha256(data).hexdigest()
topic='辣椒、薄荷和触觉，2021诺奖的发现。做个视频给普通人看。'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],args=['--no-sandbox','--disable-dev-shm-usage'])
 t=b.new_page(viewport={'width':1440,'height':1000})
 t.set_default_timeout(12000)
 err=[]
 t.on('pageerror',lambda ex:err.append(str(ex)))
 L=t.locator
 def click(a):L('[data-a="'+a+'"]').first.click()
 def post(path,data,auth=None):
  r=t.request.post(base+'/api/'+path,data=data,headers={'Authorization':'Bearer '+auth} if auth else {})
  assert r.ok,(r.status,r.text()[:120])
  return r.json()
 def download(key,name):
  with t.expect_download() as dl:click(key)
  dl.value.save_as(str(out/name))
 def create(m,txt,online=False):
  click('home');click('mode'+str(m))
  L('#brief').fill(txt);L('#fastWeb').set_checked(online)
  assert L('[data-a=start]').inner_text().strip()==['生成视频','生成图文','生成封面'][m]
  with t.expect_response('**/quick') as r:click('start')
  assert r.value.ok,r.value.text()
  L('[data-a=fastCover]').wait_for(timeout=65000)
  assert L('#fastPlayer').count()==(1 if m==0 else 0)
  return r.value.json()['id']
 try:
  reg=lambda:dict(username='qa'+secrets.token_hex(5),password=secrets.token_hex(10))
  assert t.request.get(base+'/api/assets').status==401
  for service in ('chat','image'):
   assert t.request.post(base+'/api/ai/'+service,data={}).status==401
  admin=reg()
  staff=post('auth/register',admin)['token']
  t.goto(base,wait_until='networkidle')
  assert L('#fastWeb').is_checked()
  click('login');L('[data-mode=register]').click()
  a=reg();L('#wbAuthUser').fill(a['username']);L('#wbAuthPass').fill(a['password'])
  with t.expect_response('**/auth/register') as rr:click('authsubmit')
  token=rr.value.json()['token']
  L('[data-a=acct]').wait_for()
  cover=create(2,topic)
  download('fastCover','one.png')
  with t.expect_response('**/reprint') as rr:click('fastVariant')
  assert rr.value.ok,rr.value.text()
  t.wait_for_load_state('networkidle')
  download('fastCover','two.png');assert png(out/'one.png')!=png(out/'two.png')
  L('#redraw').fill('QA_REJECT')
  with t.expect_response('**/reprint') as rr:click('fastVariant')
  assert rr.value.status==202
  L('.coverCard [role=alert]').wait_for()
  assert '保留原图' in L('.coverCard').inner_text()
  download('fastCover','kept.png');assert png(out/'kept.png')==png(out/'two.png')
  click('new');click('mode2')
  L('.extras summary').first.click()
  L('#artDirection').fill('QA_REJECT')
  L('#brief').fill(topic);L('#fastWeb').uncheck()
  with t.expect_response('**/quick') as rr:click('start')
  failed=rr.value.json()['id']
  L('[data-a=fastVariant]').wait_for()
  assert not L('[data-a=fastCover]').count()
  assert t.request.get(base+'/api/studio-v1/works/'+failed+'/cover',headers={'authorization':'Bearer '+token}).status==404
  print('PASS rejected standalone cover has no fake preview or downloadable image')
  click('new');click('assets')
  with t.expect_file_chooser() as fc: click('wbupload')
  fc.value.set_files(str(out/'one.png'))
  L('[data-a^="wbUse:"]').first.click();L('[data-a=fxHomeClear]').wait_for();click('fxHomeClear')
  click('assets');L('[data-a^="wbStyle:"]').first.click()
  click('mode1');L('.extras summary').first.click()
  L('#useReference').check();L('#aiPlate').check()
  carousel=create(1,topic)
  state=t.request.get(base+'/api/studio-v1/works/'+carousel,headers={'authorization':'Bearer '+token}).json()
  assert state['draft']['bg'].startswith('img_')
  assert any(e.get('op')=='edits' for e in state['events'])
  assert any(e.get('stage')=='plate' and e.get('op')=='generations' for e in state['events'])
  print('PASS reference edits and optional generated plate')

  for i in range(1,5):
   with t.expect_response('**/page'+str(i)) as x:click('fastPage'+str(i))
   assert x.value.ok
   download('fastSavePage','page'+str(i)+'.png')
  assert len({png(out/('page'+str(i)+'.png')) for i in range(1,5)})==4
  download('fastSet','pages.zip')
  with zipfile.ZipFile(out/'pages.zip') as z:
   assert z.testzip() is None and '文案.txt' in z.namelist() and len(z.namelist())==7
   assert z.read('page-3.png')==(out/'page3.png').read_bytes()
  print('PASS standalone PNG, redraw and preserve original on rejection, private asset upload/reuse and four distinct carousel pages',flush=True)
  click('home');click('mode0');L('#speed').select_option('9')
  vid=create(0,topic,True)
  t.screenshot(path=str(out/'published.png'))
  download('fastDownload','senses.mp4');download('fastCover','senses.png');png(out/'senses.png')
  download('fastSet','video.zip')
  with zipfile.ZipFile(out/'video.zip') as z:
   assert z.testzip() is None and z.read('video.mp4')==(out/'senses.mp4').read_bytes()
   assert z.read('cover.png')==(out/'senses.png').read_bytes() and b'00:00:09,000' in z.read('要点.srt')
  with t.expect_response('**/reprint') as repaint:click('fastVariant')
  assert repaint.value.status==202
  t.wait_for_load_state('networkidle')
  download('fastDownload','unchanged.mp4')
  assert (out/'unchanged.mp4').read_bytes()==(out/'senses.mp4').read_bytes()
  assert post('video-access/orders',{},token)['trialRoot']==vid
  print('PASS ZIP, CRC, MP4/PNG byte equality, SRT and cover-only redraw preserves MP4 + trial')
  print('PASS 9s sample + standalone PNG',L('.reportLine').inner_text(),flush=True)
  assert t.request.get(base+'/api/studio-v1/works/'+vid+'/cover',headers={'authorization':'Bearer '+staff}).status==404
  with t.expect_response('**/replan') as r:
   t.once('dialog',lambda x:x.accept());click('fastResearch')
  assert r.value.ok
  L('[data-a=fastDownload]').wait_for(timeout=65000)
  assert post('video-access/orders',{},token)['trialRoot']==vid
  code=post('video-access/orders',{},token)['order']['code']
  post('video-access/orders/'+code+'/reported',{},token)
  post('admin/video-access/'+code+'/review',dict(decision='approve',matchedCode=code,amountFen=990,receipt='TESTONLY'+secrets.token_hex(7)),staff)
  print('PASS owner isolation, replan reuses trial, sandbox payment reconciliation',flush=True)
  click('batch');L('#fastWeb').uncheck()
  L('#draft').fill(topic+'\n'+Path('tools/film-case.txt').read_text().strip())
  with t.expect_response('**/batch') as r:click('wbBatchAll')
  items=r.value.json()['items'];assert len(items)==2 and all(v.get('id') for v in items),items
  t.reload(wait_until='networkidle');click('works')
  for item in items:
   for _ in range(100):
    st=t.request.get(base+'/api/studio-v1/works/'+item['id']+'/status',headers={'authorization':'Bearer '+token}).json()
    if not st['job']:break
    time.sleep(.4)
   assert st['delivered']==1,st
  assert t.request.get(base+'/api/admin/logs',headers={'authorization':'Bearer '+token}).status==403
  u=b.new_page(viewport={'width':1440,'height':950})
  u.on('pageerror',lambda ex:err.append(str(ex)))
  u.goto(base,wait_until='networkidle')
  u.locator('[data-a=login]').first.click()
  u.locator('#wbAuthUser').fill(admin['username']);u.locator('#wbAuthPass').fill(admin['password'])
  u.locator('[data-a=authsubmit]').click()
  u.locator('[data-a=wbopenlogs]').first.click()
  u.locator('#logPublish').check()
  u.locator('#logQ').fill(vid)
  u.locator('#logList .logMain').filter(has_text='引用来源').first.wait_for(timeout=6500)
  u.wait_for_load_state('networkidle')
  logs=u.locator('#logList').inner_text()
  assert '封面' in logs and vid in logs and 'GET /api/' not in logs
  with u.expect_download() as dl:u.locator('#logExport').click()
  dl.value.save_as(str(out/'filtered.txt'))
  data=(out/'filtered.txt').read_text()
  assert vid in data and topic not in data and token not in data and staff not in data
  assert all(vid in row for row in data.splitlines())
  print('PASS admin UI login, filter by job, export metadata, non-admin denied, guest asset listing denied')
  assert not err,err
  print('PASS batch 2/2 complete after reload, no page errors')
 finally:
  print('errors',err,'last page',L('body').inner_text()[-180:]);b.close()
