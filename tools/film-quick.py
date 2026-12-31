import os,secrets,json
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(os.environ['FILM_OUT'])
base='http://127.0.0.1:48705'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],args=['--no-sandbox','--disable-dev-shm-usage'])
 t=b.new_page(viewport={'width':1440,'height':960})
 t.set_default_timeout(6000)
 errors=[];urls=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.on('request',lambda r:urls.append(r.url))
 L=t.locator
 def click(x):L('[data-a="'+x+'"]').first.click()
 try:
  t.goto(base,wait_until='networkidle')
  assert not L('#brief').input_value()
  original=Path('tools/film-case.txt').read_text().strip()
  L('#brief').fill(original); t.screenshot(path=str(out/'home.png'))
  click('start')
  L('[data-mode=register]').click()
  L('#wbAuthUser').fill('qa'+secrets.token_hex(4));L('#wbAuthPass').fill(secrets.token_hex(10))
  with t.expect_response('**/quick',timeout=11000) as job:click('authsubmit')
  info=job.value.json()
  assert job.value.status==202,info
  print('one click accepted',flush=True)
  assert not L('.studioFields').count()
  t.screenshot(path=str(out/'waiting.png'))
  t.reload(wait_until='networkidle');click('works');L('[data-a^=wbopenproj]').first.click()
  L('[data-a=fastDownload]').wait_for(timeout=70000)
  assert not L('.studioFields').count()
  assert not any('/classic' in u for u in urls)
  assert not any('/render' in u for u in urls)
  assert not L('[data-a=fastCover]').count() and '未配置图像服务密钥' in L('.coverCard').inner_text()
  with t.expect_download() as pack:click('fastSet')
  import zipfile
  with zipfile.ZipFile(pack.value.path()) as archive:
   assert 'cover.png' not in archive.namelist() and '封面待生成.txt' in archive.namelist()
  print('PASS no image key: no fabricated cover or download, MP4 available')
  t.screenshot(path=str(out/'result.png'))
  with t.expect_download() as dl:click('fastDownload')
  dl.value.save_as(str(out/'case.mp4'))
  print('automatic result after reload, MP4 without /render or /classic',flush=True)
  t.set_viewport_size({'width':390,'height':844})
  t.screenshot(path=str(out/'mobile.png'))
  assert t.evaluate('document.body.scrollWidth')<=390
  t.set_viewport_size({'width':1440,'height':960})
  click('fastEdit');assert L('[data-field=title]').input_value()
  assert len(L('.filmTabs button').all())==4
  assert not errors,errors
  print('mobile layout and manual opt-in to editing: PASS')
 finally:
  print(errors);print(L('body').inner_text()[-240:]);b.close()
